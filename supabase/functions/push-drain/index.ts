// Per-minute drain for the bill_push queue (Supabase Cron: every minute).
//
// The daily fan-out only queues messages; this function delivers them in
// batches. pgmq semantics do the heavy lifting:
//
//   read(queue, vt, qty)  → up to `qty` messages, invisible to other drains
//                           for `vt` seconds (no double-sends, ever)
//   delete(msg_ids)       → on success (or when a message is dead)
//   read_ct               → pgmq counts reads; a message that came back 5+
//                           times is dead-lettered (endpoint pruned)
//
// Before sending, each message re-checks its bill: if another device already
// settled the period (or the bill got snoozed/paused), it is dropped — three
// devices never wake you for one bill.
//
// Supabase Queues is available on every plan; delivery through the browser
// push services is free, so the only metered thing here is invocations
// (~43K/month for the per-minute schedule, inside the 500K free quota).

import { createClient } from "jsr:@supabase/supabase-js@2"
import {
  buildPushPayload,
  generateVapidHeaders,
} from "npm:@block65/webcrypto-webpush@3"

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
const VAPID_PUBLIC = Deno.env.get("VAPID_PUBLIC_KEY")!
const VAPID_PRIVATE = Deno.env.get("VAPID_PRIVATE_KEY")!
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "mailto:track-taka@app"

const QUEUE = "bill_push"
/** Hidden from other drains for 5 minutes while a batch is in flight. */
const VISIBILITY_SECONDS = 300
const BATCH = 100
const CONCURRENCY = 20
/** A message read this many times is dead — drop it, prune its endpoint. */
const MAX_READS = 5

const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false },
})

type QueueMessage = {
  msg_id: number
  read_ct: number
  message: {
    endpoint: string
    p256dh: string
    auth: string
    bill_id: string
    period_key: string
    notification: Record<string, unknown>
  }
}

/** Today in Asia/Dhaka as a YYYY-MM-DD key (the app stores local day keys). */
function dhakaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
  }).format(new Date())
}

async function sendOne(
  msg: QueueMessage["message"],
  p256dh: string,
  auth: string
): Promise<"sent" | "gone" | "retry"> {
  const payload = JSON.stringify(msg.notification)
  try {
    const vapid = await generateVapidHeaders({
      endpoint: msg.endpoint,
      publicKey: VAPID_PUBLIC,
      privateKey: VAPID_PRIVATE,
      subject: VAPID_SUBJECT,
    })
    const request = await buildPushPayload({
      payload,
      publicKey: p256dh,
      authenticationSecret: auth,
    })
    const res = await fetch(msg.endpoint, {
      ...request,
      method: "POST",
      headers: { ...request.headers, ...vapid, TTL: "604800" },
    })
    if (res.status === 404 || res.status === 410) return "gone"
    return res.ok ? "sent" : "retry"
  } catch {
    return "retry"
  }
}

Deno.serve(async () => {
  // Claim a batch: read messages hide from other drains for `vt` seconds.
  const { data: claimed, error } = await admin.rpc("read_push_queue", {
    qty: BATCH,
    vt: VISIBILITY_SECONDS,
  })
  if (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
    })
  }
  const messages = (claimed ?? []) as QueueMessage[]
  if (messages.length === 0) {
    return new Response(JSON.stringify({ sent: 0, skipped: 0, dead: 0 }))
  }

  const deadIds = messages
    .filter((m) => m.read_ct >= MAX_READS)
    .map((m) => m.msg_id)
  const goneEndpoints = messages
    .filter((m) => m.read_ct >= MAX_READS)
    .map((m) => m.message.endpoint)
  const alive = messages.filter((m) => m.read_ct < MAX_READS)
  const retriedIds: number[] = []

  // Re-check the bills this batch touches: settled elsewhere, snoozed or
  // paused means the push would arrive stale.
  const today = dhakaToday()
  const billIds = [...new Set(alive.map((m) => m.message.bill_id))]
  const { data: billRows } = await admin
    .from("bills")
    .select("id, paidPeriods, snoozedUntil, active")
    .in("id", billIds)
  const billById = new Map(
    (billRows ?? []).map((b) => [
      b.id,
      {
        paidPeriods: (b.paidPeriods as string[]) ?? [],
        snoozedUntil: b.snoozedUntil as string | null,
        active: b.active as boolean,
      },
    ])
  )

  const skippedIds: number[] = []
  const deliverable: QueueMessage[] = []
  for (const msg of alive) {
    const bill = billById.get(msg.message.bill_id)
    const stale =
      !bill ||
      !bill.active ||
      bill.paidPeriods.includes(msg.message.period_key) ||
      (bill.snoozedUntil !== null && bill.snoozedUntil >= today)
    if (stale) skippedIds.push(msg.msg_id)
    else deliverable.push(msg)
  }

  // Deliver with bounded concurrency.
  const deleteIds = [...deadIds, ...skippedIds]
  const goneEndpoints: string[] = []
  let sent = 0
  let index = 0
  const workers = Array.from(
    { length: Math.min(CONCURRENCY, deliverable.length) },
    async () => {
      while (index < deliverable.length) {
        const msg = deliverable[index++]
        const result = await sendOne(
          msg.message,
          msg.message.p256dh,
          msg.message.auth
        )
        if (result === "sent") sent += 1
        else if (result === "gone") {
          goneEndpoints.push(msg.message.endpoint)
          deleteIds.push(msg.msg_id)
        } else {
          // Left on the queue — the visibility timeout brings it back for
          // the next drain, and read_ct eventually dead-letters it.
          retriedIds.push(msg.msg_id)
        }
      }
    }
  )
  await Promise.all(workers)

  if (deleteIds.length > 0) {
    await admin.rpc("delete_push_messages", { msg_ids: deleteIds })
  }
  if (goneEndpoints.length > 0) {
    await admin
      .from("push_subscriptions")
      .delete()
      .in("endpoint", goneEndpoints)
  }
  void retriedIds

  return new Response(
    JSON.stringify({
      claimed: messages.length,
      sent,
      skipped: skippedIds.length,
      dead: deadIds.length,
      retried: retriedIds.length,
      pruned: goneEndpoints.length,
    }),
    { headers: { "content-type": "application/json" } }
  )
})
