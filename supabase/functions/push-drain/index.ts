// Per-minute drain for the push outbox (Supabase Cron: every minute).
//
// The daily fan-out only queues rows; this function delivers them in small
// batches so the worker's wall-clock limit never becomes the ceiling. Batches
// are claimed atomically (FOR UPDATE SKIP LOCKED), so several drains can run
// at once — capacity scales by frequency and batch size without double-sends.
//
// Before sending, each row re-checks its bill: if another device already
// settled the period (or the bill got snoozed/paused), the row is dropped —
// three devices never wake you for one bill.
//
// Rows retry up to 5 minutes on transient failures; dead endpoints (404/410)
// prune their subscription and the row. Delivered rows are cleaned up by the
// daily fan-out after a week.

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

const BATCH = 100
const CONCURRENCY = 20

const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false },
})

type OutboxRow = {
  id: number
  endpoint: string
  p256dh: string
  auth: string
  payload: Record<string, unknown>
  bill_id: string
  period_key: string
  attempts: number
}

/** Today in Asia/Dhaka as a YYYY-MM-DD key (the app stores local day keys). */
function dhakaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
  }).format(new Date())
}

async function sendOne(row: OutboxRow): Promise<"sent" | "gone" | "retry"> {
  const payload = JSON.stringify(row.payload)
  try {
    const vapid = await generateVapidHeaders({
      endpoint: row.endpoint,
      publicKey: VAPID_PUBLIC,
      privateKey: VAPID_PRIVATE,
      subject: VAPID_SUBJECT,
    })
    const request = await buildPushPayload({
      payload,
      publicKey: row.p256dh,
      authenticationSecret: row.auth,
    })
    const res = await fetch(row.endpoint, {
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
  // Claim a batch atomically: sent_at is set immediately (so a parallel
  // drain never sees these rows) and reset when the row should retry.
  const { data: claimed, error } = await admin.rpc("claim_push_outbox", {
    p_limit: BATCH,
  })
  if (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
    })
  }
  const rows = (claimed ?? []) as OutboxRow[]
  if (rows.length === 0) {
    return new Response(JSON.stringify({ sent: 0, skipped: 0, claimed: 0 }))
  }

  // Re-check the bills this batch touches: settled elsewhere, snoozed or
  // paused means the push would arrive stale.
  const today = dhakaToday()
  const billIds = [...new Set(rows.map((r) => r.bill_id))]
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

  const stale: number[] = []
  const deliverable: OutboxRow[] = []
  for (const row of rows) {
    const bill = billById.get(row.bill_id)
    const staleRow =
      !bill ||
      !bill.active ||
      bill.paidPeriods.includes(row.period_key) ||
      (bill.snoozedUntil !== null && bill.snoozedUntil >= today)
    if (staleRow) stale.push(row.id)
    else deliverable.push(row)
  }

  // Deliver with bounded concurrency.
  const gone: string[] = []
  const retry: number[] = []
  let sent = 0
  let index = 0
  const workers = Array.from(
    { length: Math.min(CONCURRENCY, deliverable.length) },
    async () => {
      while (index < deliverable.length) {
        const row = deliverable[index++]
        const result = await sendOne(row)
        if (result === "sent") sent += 1
        else if (result === "gone") gone.push(row.endpoint)
        else retry.push(row.id)
      }
    }
  )
  await Promise.all(workers)

  if (retry.length > 0) {
    // Room for more attempts: give the rows back to the queue.
    await admin.from("push_outbox").update({ sent_at: null }).in("id", retry)
  }
  if (gone.length > 0) {
    await admin.from("push_subscriptions").delete().in("endpoint", gone)
  }
  // Claimed rows are already marked delivered — stale and gone included.
  void stale

  return new Response(
    JSON.stringify({
      claimed: rows.length,
      sent,
      skipped: stale.length,
      retried: retry.length,
      pruned: gone.length,
    }),
    { headers: { "content-type": "application/json" } }
  )
})
