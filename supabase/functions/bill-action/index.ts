// Headless bill actions from a notification's buttons and the enable flow.
// The service worker POSTs here with the per-device secret that was embedded
// in the push payload — knowing the (endpoint, secret) pair is the only
// authority, so the app never has to open for "Remind me tomorrow".
// `enablePush` also POSTs an auth-less-by-JWT "welcome" here with the same
// device secret, so the first granted permission delivers proof of life.
//
// Body: { endpoint, secret, action: "settle" | "snooze" | "welcome",
//         billId?, periodKey? }   (billId + periodKey required for settle)

import { createClient } from "jsr:@supabase/supabase-js@2"
import { appServer } from "../_shared/vapid.ts"

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!

// The page and the service worker POST here cross-origin with a JSON body,
// so the browser preflights with OPTIONS — answer it and stamp every
// response, or the fetch rejects before this code even runs. Auth is the
// (endpoint, secret) pair below, not the origin, so * is fine.
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type, apikey, authorization",
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "content-type": "application/json" },
  })

const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false },
})

/** Tomorrow in Asia/Dhaka as a YYYY-MM-DD key — snooze through it. */
function dhakaTomorrow(): string {
  const now = new Date()
  now.setUTCDate(now.getUTCDate() + 1)
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
  }).format(now)
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS })
  }
  if (req.method !== "POST") {
    return new Response("method not allowed", { status: 405, headers: CORS })
  }

  let body: {
    endpoint?: string
    secret?: string
    billId?: string
    periodKey?: string
    action?: string
  }
  try {
    body = await req.json()
  } catch {
    return new Response("bad json", { status: 400, headers: CORS })
  }

  const { endpoint, secret, billId, periodKey, action } = body
  if (!endpoint || !secret || !action) {
    return new Response("missing fields", { status: 400, headers: CORS })
  }
  if (action !== "welcome" && action !== "snooze" && action !== "settle") {
    return new Response("unknown action", { status: 400, headers: CORS })
  }
  if (action === "settle" && (!billId || !periodKey)) {
    return new Response("missing bill fields", { status: 400, headers: CORS })
  }

  const { data: sub, error: subError } = await admin
    .from("push_subscriptions")
    .select("secret, p256dh, auth")
    .eq("endpoint", endpoint)
    .single()
  if (subError || !sub || sub.secret !== secret) {
    return new Response("forbidden", { status: 403, headers: CORS })
  }

  // ─── welcome: proof of life right after enabling ────────────────────────
  if (action === "welcome") {
    const subscriber = appServer.subscribe({
      endpoint,
      keys: { p256dh: sub.p256dh, auth: sub.auth },
    })
    try {
      await subscriber.pushTextMessage(
        JSON.stringify({
          title: "Reminders are on 🔔",
          body: "We'll nudge you here before your bills are due.",
          tag: `welcome-${Date.now()}`,
          url: "/dashboard/bills",
        }),
        {}
      )
    } catch {
      // Best effort — the first real reminder uses the same subscription.
    }
    return json({ ok: true, action: "welcome" })
  }

  if (!billId || !periodKey) {
    return new Response("missing bill fields", { status: 400, headers: CORS })
  }

  const { data: bill, error: billError } = await admin
    .from("bills")
    .select("id, user_id, snoozedUntil")
    .eq("id", billId)
    .single()
  if (billError || !bill) {
    return json({ error: "Bill not found" }, 404)
  }

  const now = new Date().toISOString()
  const { error } =
    action === "settle"
      ? // The settlement row is the state reminders read; the id matches the
        // app's derived key (billId|month) so the two converge.
        await admin.from("bill_settlements").upsert({
          id: `${billId}|${periodKey!.split(":")[0]}`,
          user_id: bill.user_id,
          billId: billId,
          month: periodKey!.split(":")[0],
          skipped: false,
          transactionId: null,
          createdAt: now,
          updatedAt: now,
        })
      : await admin
          .from("bills")
          .update({ snoozedUntil: dhakaTomorrow(), updatedAt: now })
          .eq("id", billId)
  if (error) {
    return json({ error: error.message }, 500)
  }
  return json({ ok: true, action })
})
