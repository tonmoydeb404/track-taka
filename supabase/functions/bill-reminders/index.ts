// Daily bill reminders: called by Supabase Cron (03:00 UTC / 09:00 BST).
//
// For every active bill inside its reminder window and not yet settled for
// the current occurrence, this pushes a Web Push notification to each of the
// user's subscribed devices. Delivery uses the standard Web Push protocol
// with VAPID keys — no third-party push service, nothing metered per send.
//
// Secrets (supabase secrets set): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
// VAPID_SUBJECT (a mailto: address). SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are provided by the platform.
//
// The `web-push` npm package needs Node's crypto and does not run on Deno —
// this function uses @block65/webcrypto-webpush, built on the standard
// Web Crypto API.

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

const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false },
})

/** Today in Asia/Dhaka as a YYYY-MM-DD key (the app stores local day keys). */
function dhakaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
  }).format(new Date())
}

function monthOf(dayKey: string): string {
  return dayKey.slice(0, 7)
}

function daysInMonthOf(dayKey: string): number {
  const [y, m] = dayKey.split("-").map(Number)
  return new Date(y, m, 0).getDate()
}

function diffDays(fromKey: string, toKey: string): number {
  return Math.round(
    (Date.parse(`${toKey}T12:00:00Z`) - Date.parse(`${fromKey}T12:00:00Z`)) /
      86_400_000
  )
}

type BillRow = {
  id: string
  user_id: string
  name: string
  amount: number
  dueDays: number[]
  remindDaysBefore: number
  paidPeriods: string[]
  snoozedUntil: string | null
}

type SubscriptionRow = {
  endpoint: string
  p256dh: string
  auth: string
  secret: string
}

Deno.serve(async () => {
  const today = dhakaToday()
  const month = monthOf(today)
  const clampedLast = daysInMonthOf(today)

  const { data: bills, error: billsError } = await admin
    .from("bills")
    .select(
      "id, user_id, name, amount, dueDays, remindDaysBefore, paidPeriods, snoozedUntil"
    )
    .eq("active", true)
  if (billsError) {
    return new Response(JSON.stringify({ error: billsError.message }), {
      status: 500,
    })
  }

  const { data: subs, error: subsError } = await admin
    .from("push_subscriptions")
    .select("endpoint, p256dh, auth, secret")
  if (subsError) {
    return new Response(JSON.stringify({ error: subsError.message }), {
      status: 500,
    })
  }
  const subsByUser = new Map<string, SubscriptionRow[]>()
  for (const sub of subs as (SubscriptionRow & { user_id: string })[]) {
    const list = subsByUser.get(sub.user_id) ?? []
    list.push(sub)
    subsByUser.set(sub.user_id, list)
  }

  const gone: string[] = []
  let sent = 0
  let dueBills = 0

  for (const bill of (bills ?? []) as BillRow[]) {
    // Same decision as the app's shouldRemindToday: the next unsettled
    // occurrence at or after today must be inside the reminder window.
    const dueDays: number[] = bill.dueDays ?? []
    const paid: string[] = bill.paidPeriods ?? []
    let periodKey: string | null = null
    let daysUntil = 0

    for (const dueDay of dueDays) {
      const effective = Math.min(dueDay, clampedLast)
      const dayKey = `${month}-${String(effective).padStart(2, "0")}`
      const key = `${month}:${dueDay}`
      if (paid.includes(key)) continue
      const delta = diffDays(today, dayKey)
      if (delta < 0) continue // settled check above; a clamped skip
      // Earlier unsettled occurrence first (multi-due-day bills).
      if (delta > bill.remindDaysBefore) continue
      periodKey = key
      daysUntil = delta
      break
    }

    // Nothing due this month — an end-of-month bill's window may start in
    // the previous month's tail; the daily run catches it next month.
    if (!periodKey) {
      if (monthOf(today) === month) continue
    }

    const subs = subsByUser.get(bill.user_id) ?? []
    if (subs.length === 0 || !periodKey) continue
    dueBills += 1

    const when =
      daysUntil === 0
        ? "is due today"
        : daysUntil < 0
          ? `is ${-daysUntil} day${daysUntil === -1 ? "" : "s"} overdue`
          : `is due in ${daysUntil} day${daysUntil === 1 ? "" : "s"}`
    const taka = (bill.amount / 100).toLocaleString("en-US")

    for (const sub of subs) {
      const payload = JSON.stringify({
        title: `${bill.name} ${when}`,
        body: `${taka} taka — pay it now or snooze until tomorrow.`,
        tag: `bill-${bill.id}-${periodKey}`,
        url: `/dashboard/bills?due=${bill.id}`,
        actions: [
          { action: "paid", title: "Already paid" },
          { action: "pay", title: "Pay now" },
          { action: "later", title: "Tomorrow" },
        ],
        act: {
          url: `${SUPABASE_URL}/functions/v1/bill-action`,
          endpoint: sub.endpoint,
          secret: sub.secret,
          billId: bill.id,
          periodKey,
        },
      })

      try {
        const vapid = await generateVapidHeaders({
          endpoint: sub.endpoint,
          publicKey: VAPID_PUBLIC,
          privateKey: VAPID_PRIVATE,
          subject: VAPID_SUBJECT,
        })
        const request = await buildPushPayload({
          payload,
          publicKey: sub.p256dh,
          authenticationSecret: sub.auth,
        })
        const res = await fetch(sub.endpoint, {
          ...request,
          method: "POST",
          headers: { ...request.headers, ...vapid, TTL: "604800" },
        })
        if (res.status === 404 || res.status === 410) gone.push(sub.endpoint)
        else if (res.ok) sent += 1
      } catch {
        gone.push(sub.endpoint)
      }
    }
  }

  for (const endpoint of gone) {
    await admin.from("push_subscriptions").delete().eq("endpoint", endpoint)
  }

  return new Response(JSON.stringify({ dueBills, sent, pruned: gone.length }), {
    headers: { "content-type": "application/json" },
  })
})
