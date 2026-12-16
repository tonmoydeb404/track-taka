#!/usr/bin/env node
// Local push test harness — run this on your machine, nothing runs in the
// cloud for you to click.
//
//   node scripts/send-test-push.mjs <userId>              # direct test push
//   node scripts/send-test-push.mjs <userId> --bill <id>  # full pipeline:
//                                                         # queue → drain →
//                                                         # push → drawer
//
// Required environment (picked up from .env.local automatically, or export
// them yourself):
//   NEXT_PUBLIC_SUPABASE_URL      project root URL
//   SERVICE_ROLE_KEY              service role key (bypasses RLS; never ship)
//   VAPID_PUBLIC_KEY              `npx web-push generate-vapid-keys` output
//   VAPID_PRIVATE_KEY             matching private key
//
// What each mode proves:
//   direct    subscription storage + VAPID signing + payload encryption +
//             the service worker (instant)
//   --bill    the whole real pipeline: queue → per-minute drain → push →
//             due drawer → settle (arrives within ~1 minute)

import { readFileSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
// web-push v4 is ESM with named exports only (no default export).
import { sendNotification, setVapidDetails } from "web-push"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")

// ─── env (local .env.local first, then process.env) ─────────────────────────

function loadEnvLocal() {
  try {
    const raw = readFileSync(join(root, ".env.local"), "utf8")
    for (const line of raw.split("\n")) {
      const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line)
      if (match && process.env[match[1]] === undefined) {
        process.env[match[1]] = match[2].replace(/^["']|["']$/g, "")
      }
    }
  } catch {
    // no .env.local — rely on the environment
  }
}
loadEnvLocal()

const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const serviceKey = process.env.SERVICE_ROLE_KEY
const vapidPublic = process.env.VAPID_PUBLIC_KEY
const vapidPrivate = process.env.VAPID_PRIVATE_KEY

const args = process.argv.slice(2)
const userId = args.find((a) => !a.startsWith("--"))
const billIndex = args.indexOf("--bill")
const billId = billIndex !== -1 ? args[billIndex + 1] : null

if (!userId) {
  console.log(
    "usage: node scripts/send-test-push.mjs <userId> [--bill <billId>]"
  )
  process.exit(1)
}
const missing = Object.entries({
  NEXT_PUBLIC_SUPABASE_URL: url,
  SERVICE_ROLE_KEY: serviceKey,
  VAPID_PUBLIC_KEY: vapidPublic,
  VAPID_PRIVATE_KEY: vapidPrivate,
})
  .filter(([, v]) => !v)
  .map(([k]) => k)
if (missing.length > 0) {
  console.error(`Missing env: ${missing.join(", ")}`)
  process.exit(1)
}

// Apple's web.push.apple.com strictly validates the VAPID subject — the
// placeholder default fails there with BadJwtToken, so prefer a real one
// from the environment (same value as the Edge Functions' VAPID_SUBJECT).
setVapidDetails(
  process.env.VAPID_SUBJECT ?? "mailto:track-taka@app",
  vapidPublic,
  vapidPrivate
)

// ─── Supabase helpers (service role — bypasses RLS) ─────────────────────────

async function sb(path, options = {}) {
  const res = await fetch(`${url}/rest/v1/${path}`, {
    ...options,
    headers: {
      apikey: serviceKey,
      authorization: `Bearer ${serviceKey}`,
      "content-type": "application/json",
      ...options.headers,
    },
  })
  if (!res.ok) {
    throw new Error(`${res.status} ${await res.text()}`)
  }
  return res.status === 204 ? null : res.json()
}

const subs = await sb(
  `push_subscriptions?user_id=eq.${userId}&select=endpoint,p256dh,auth,secret`
)
if (subs.length === 0) {
  console.log("This user has no subscribed devices — enable reminders first.")
  process.exit(1)
}
console.log(`Devices subscribed: ${subs.length}`)

// ─── direct test push ────────────────────────────────────────────────────────

if (!billId) {
  const payload = JSON.stringify({
    title: "Test reminder 🔔",
    body: "If you can read this, push works on this device.",
    tag: `test-${Date.now()}`,
    url: "/dashboard/bills",
  })
  let sent = 0
  const pruned = []
  for (const sub of subs) {
    // DB rows are flat; web-push wants { endpoint, keys: { p256dh, auth } }.
    const pushSub = {
      endpoint: sub.endpoint,
      keys: { p256dh: sub.p256dh, auth: sub.auth },
    }
    try {
      await sendNotification(pushSub, payload)
      sent += 1
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410)
        pruned.push(sub.endpoint)
      else
        console.error(
          `  send failed (${sub.endpoint.slice(-12)}):`,
          e.body || e.message
        )
    }
  }
  if (pruned.length > 0) {
    await sb(
      `push_subscriptions?endpoint=in.(${pruned.map(encodeURIComponent).join(",")})`,
      { method: "DELETE" }
    )
  }
  console.log(`Sent ${sent}/${subs.length} test push(es).`)
  process.exit(0)
}

// ─── full pipeline: queue the bill's reminder, let the drain deliver ────────

const bill = (
  await sb(
    `bills?id=eq.${billId}&user_id=eq.${userId}&select=id,name,amount,dueDays,paidPeriods`
  )
)[0]
if (!bill) {
  console.error("Bill not found for this user.")
  process.exit(1)
}

const today = new Date()
const months = [
  `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`,
  (() => {
    const d = new Date(today.getFullYear(), today.getMonth() + 1, 1)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
  })(),
]
let periodKey = null
for (const month of months) {
  for (const dueDay of [...bill.dueDays].sort((a, b) => a - b)) {
    const key = `${month}:${dueDay}`
    if (bill.paidPeriods.includes(key)) continue
    periodKey = key
    break
  }
  if (periodKey) break
}
if (!periodKey) {
  console.log("Every occurrence of this bill is already settled.")
  process.exit(0)
}

const taka = (bill.amount / 100).toLocaleString("en-US")
const msgs = subs.map((sub) => ({
  endpoint: sub.endpoint,
  p256dh: sub.p256dh,
  auth: sub.auth,
  secret: sub.secret,
  bill_id: bill.id,
  period_key: periodKey,
  notification: {
    title: `${bill.name} — test reminder`,
    body: `${taka} taka · settles ${periodKey}. This went through the real queue.`,
    tag: `bill-${bill.id}-${periodKey}-test-${Date.now()}`,
    url: `/dashboard/bills?due=${bill.id}`,
    actions: [
      { action: "paid", title: "Mark as paid" },
      { action: "later", title: "Remind me tomorrow" },
    ],
    act: {
      url: `${url}/functions/v1/bill-action`,
      endpoint: sub.endpoint,
      secret: sub.secret,
      billId: bill.id,
      periodKey,
    },
  },
}))

await sb("rpc/send_push_messages", {
  method: "POST",
  body: JSON.stringify({ msgs }),
})
console.log(
  `Queued ${msgs.length} message(s) for "${bill.name}" (${periodKey}).`,
  `The per-minute drain delivers within a minute.`
)
