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
// Delivery uses @negrel/webpush — the Deno-native Web Push library built on
// the standard Web Crypto API (RFC 8291 payload encryption, RFC 8292 VAPID
// signing). The Node `web-push` package cannot run here (it needs Node's
// legacy crypto), which is why this exists.
//
// VAPID keys come from the environment, in either format:
//   - the library's own JWKS:   {"publicKey": {kty…}, "privateKey": {…}}
//   - `npx web-push generate-vapid-keys` output (base64url strings)
// Supabase Queues is available on every plan; delivery through the browser
// push services is free, so the only metered thing here is invocations
// (~43K/month for the per-minute schedule, inside the 500K free quota).

import * as webpush from "jsr:@negrel/webpush@0.5.0"
import { createClient } from "jsr:@supabase/supabase-js@2"

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
// The credential the cron sends as its apikey header. The platform-injected
// SUPABASE_SERVICE_ROLE_KEY is opaque (not exposed by the management API), so
// the crons use this explicit secret instead: legacy service-role JWT.
const CRON_APIKEY = Deno.env.get("CRON_APIKEY") ?? SERVICE_ROLE
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") ?? "mailto:track-taka@app"

const VISIBILITY_SECONDS = 300
const BATCH = 100
const CONCURRENCY = 20
/** A message read this many times is dead — drop it, prune its endpoint. */
const MAX_READS = 5

const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false },
})

// ─── VAPID keys ──────────────────────────────────────────────────────────────

function decodeBase64Url(value: string): Uint8Array {
  const raw = atob(value.replace(/-/g, "+").replace(/_/g, "/"))
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

function encodeBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")
}

/**
 * `npx web-push generate-vapid-keys` emits base64url strings; the library
 * imports EC JWKS. The public key is the uncompressed P-256 point
 * (0x04 || X || Y), the private key the raw 32-byte d.
 */
function webPushKeysToJwks(publicKeyB64u: string, privateKeyB64u: string) {
  const pub = decodeBase64Url(publicKeyB64u)
  const priv = decodeBase64Url(privateKeyB64u)
  if (pub.length !== 65 || pub[0] !== 0x04) {
    throw new Error("VAPID public key is not an uncompressed P-256 point")
  }
  const x = encodeBase64Url(pub.subarray(1, 33))
  const y = encodeBase64Url(pub.subarray(33, 65))
  return {
    publicKey: {
      kty: "EC",
      crv: "P-256",
      x,
      y,
      ext: true,
    },
    // Deno's importKeyEC validates x/y even when d is present (RFC 7518 §6.1:
    // EC private JWKs carry the public point), so the private JWK needs them.
    privateKey: {
      kty: "EC",
      crv: "P-256",
      x,
      y,
      d: encodeBase64Url(priv),
      ext: true,
    },
  }
}

function vapidJwksFromEnv() {
  const raw = Deno.env.get("VAPID_JWKS")
  if (raw) return JSON.parse(raw)
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY")
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY")
  if (!publicKey || !privateKey) {
    throw new Error(
      "Missing VAPID keys: set VAPID_JWKS or VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY"
    )
  }
  return webPushKeysToJwks(publicKey, privateKey)
}

const vapidKeys = await webpush.importVapidKeys(vapidJwksFromEnv(), {
  extractable: false,
})
const appServer = await webpush.ApplicationServer.new({
  contactInformation: VAPID_SUBJECT,
  vapidKeys,
})

// ─── Queue processing ────────────────────────────────────────────────────────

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

async function sendOne(msg: QueueMessage): Promise<"sent" | "gone" | "retry"> {
  const subscriber = appServer.subscribe({
    endpoint: msg.message.endpoint,
    keys: { p256dh: msg.message.p256dh, auth: msg.message.auth },
  })
  try {
    await subscriber.pushTextMessage(
      JSON.stringify(msg.message.notification),
      {}
    )
    return "sent"
  } catch (error) {
    if (
      error instanceof webpush.PushMessageError &&
      (error.response.status === 404 || error.response.status === 410)
    ) {
      return "gone"
    }
    return "retry"
  }
}

Deno.serve(async (req) => {
  // verify_jwt is disabled for the cron path; the service-key apikey header
  // the cron sends is the credential instead.
  if (req.headers.get("apikey") !== CRON_APIKEY) {
    return new Response("forbidden", { status: 403 })
  }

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
  const alive = messages.filter((m) => m.read_ct < MAX_READS)
  const retriedIds: number[] = []

  // Re-check the bills this batch touches: settled elsewhere, snoozed or
  // paused means the push would arrive stale.
  const today = dhakaToday()
  const billIds = [...new Set(alive.map((m) => m.message.bill_id))]
  const { data: billRows } = await admin
    .from("bills")
    .select("id, snoozedUntil, active")
    .in("id", billIds)
  const billById = new Map(
    (billRows ?? []).map((b) => [
      b.id,
      {
        snoozedUntil: b.snoozedUntil as string | null,
        active: b.active as boolean,
      },
    ])
  )
  // The settlements of those bills: a queued push for a cycle that got
  // settled meanwhile must not fire.
  const { data: settlementRows } = await admin
    .from("bill_settlements")
    .select("billId, month")
    .in("billId", billIds)
  const settledCycles = new Set(
    (settlementRows ?? []).map((s) => `${s.billId}|${s.month}`)
  )

  const skippedIds: number[] = []
  const deliverable: QueueMessage[] = []
  for (const msg of alive) {
    const bill = billById.get(msg.message.bill_id)
    // The queue's period key is 'YYYY-MM:DD'; settlement is per month.
    const month = msg.message.period_key.split(":")[0]
    const stale =
      !bill ||
      !bill.active ||
      settledCycles.has(`${msg.message.bill_id}|${month}`) ||
      (bill.snoozedUntil !== null && bill.snoozedUntil > today)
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
        const result = await sendOne(msg)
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
