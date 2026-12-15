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
  if (req.method !== "POST") {
    return new Response("method not allowed", { status: 405 })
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
    return new Response("bad json", { status: 400 })
  }

  const { endpoint, secret, billId, periodKey, action } = body
  if (!endpoint || !secret || !action) {
    return new Response("missing fields", { status: 400 })
  }
  if (action !== "welcome" && action !== "snooze" && action !== "settle") {
    return new Response("unknown action", { status: 400 })
  }
  if (action === "settle" && (!billId || !periodKey)) {
    return new Response("missing bill fields", { status: 400 })
  }

  const { data: sub, error: subError } = await admin
    .from("push_subscriptions")
    .select("secret, p256dh, auth")
    .eq("endpoint", endpoint)
    .single()
  if (subError || !sub || sub.secret !== secret) {
    return new Response("forbidden", { status: 403 })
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
    return new Response(JSON.stringify({ ok: true, action: "welcome" }), {
      headers: { "content-type": "application/json" },
    })
  }

  if (!billId || !periodKey) {
    return new Response("missing bill fields", { status: 400 })
  }

  const { data: bill, error: billError } = await admin
    .from("bills")
    .select("paidPeriods, snoozedUntil")
    .eq("id", billId)
    .single()
  if (billError || !bill) {
    return new Response("bill not found", { status: 404 })
  }

  const now = new Date().toISOString()
  const patch =
    action === "settle"
      ? {
          paidPeriods: [...((bill.paidPeriods as string[]) ?? []), periodKey],
          snoozedUntil: null,
          updatedAt: now,
        }
      : {
          snoozedUntil: dhakaTomorrow(),
          updatedAt: now,
        }

  const { error } = await admin.from("bills").update(patch).eq("id", billId)
  if (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
    })
  }
  return new Response(JSON.stringify({ ok: true, action }), {
    headers: { "content-type": "application/json" },
  })
})
