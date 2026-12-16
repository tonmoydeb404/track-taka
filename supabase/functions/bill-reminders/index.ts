// Daily fan-out for bill reminders: called by Supabase Cron (03:00 UTC /
// 09:00 BST). This function does NOT send pushes — sending in one invocation
// would hit the worker's wall-clock limit at scale. Instead it computes the
// due (bill × device) pairs and pushes one message per push onto the
// `bill_push` Supabase Queue (pgmq); the per-minute `push-drain` function
// delivers them.
//
// Secrets (supabase secrets set): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
// VAPID_SUBJECT (a mailto: address). SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are provided by the platform.

import { createClient } from "jsr:@supabase/supabase-js@2"

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
// The credential the cron sends as its apikey header. The platform-injected
// SUPABASE_SERVICE_ROLE_KEY is opaque (not exposed by the management API), so
// the crons use this explicit secret instead: legacy service-role JWT.
const CRON_APIKEY = Deno.env.get("CRON_APIKEY") ?? SERVICE_ROLE

const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false },
})

/** Today in Asia/Dhaka as a YYYY-MM-DD key (the app stores local day keys). */
function dhakaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
  }).format(new Date())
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
  /** ISO timestamp — occurrences before the bill existed don't exist. */
  createdAt: string
}

type SubscriptionRow = {
  endpoint: string
  secret: string
  p256dh: string
  auth: string
}

type QueueMessage = {
  endpoint: string
  p256dh: string
  auth: string
  secret: string
  bill_id: string
  period_key: string
  /** Everything the service worker's showNotification needs, plus act. */
  notification: Record<string, unknown>
}

Deno.serve(async (req) => {
  // verify_jwt is disabled for the cron path; the CRON_APIKEY secret the cron
  // sends as its apikey header is the credential instead.
  if (req.headers.get("apikey") !== CRON_APIKEY) {
    return new Response("forbidden", { status: 403 })
  }

  const today = dhakaToday()
  const month = monthOf(today)
  const clampedLast = daysInMonthOf(today)

  const { data: bills, error: billsError } = await admin
    .from("bills")
    .select(
      "id, user_id, name, amount, dueDays, remindDaysBefore, paidPeriods, snoozedUntil, createdAt"
    )
    .eq("active", true)
  if (billsError) {
    return new Response(JSON.stringify({ error: billsError.message }), {
      status: 500,
    })
  }

  const { data: subs, error: subsError } = await admin
    .from("push_subscriptions")
    .select("user_id, endpoint, secret, p256dh, auth")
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

  const messages: QueueMessage[] = []
  let dueBills = 0

  for (const bill of (bills ?? []) as BillRow[]) {
    // Same decision as the app's shouldRemindToday — sparse cadence: the
    // lead day before, the due day itself, and the lead day after (overdue).
    // Never a daily nag.
    const dueDays: number[] = bill.dueDays ?? []
    const paid: string[] = bill.paidPeriods ?? []
    const snoozedThrough =
      bill.snoozedUntil !== null && bill.snoozedUntil > today
    const snoozePromisedToday = bill.snoozedUntil === today
    if (snoozedThrough) continue

    let periodKey: string | null = null
    let daysUntil = 0
    const sorted = [...dueDays].sort((a, b) => a - b)
    // Occurrences before the bill was created never existed — a bill added
    // on the 20th with a due day of the 5th is not overdue on creation.
    const createdDay = bill.createdAt ? bill.createdAt.slice(0, 10) : null
    for (const dueDay of sorted) {
      const effective = Math.min(dueDay, clampedLast)
      const dayKey = `${month}-${String(effective).padStart(2, "0")}`
      const key = `${month}:${dueDay}`
      if (paid.includes(key)) continue
      if (createdDay !== null && dayKey < createdDay) continue
      const delta = diffDays(today, dayKey)
      const scheduled =
        delta === 0 ||
        delta === bill.remindDaysBefore ||
        delta === -bill.remindDaysBefore
      if (!scheduled && !snoozePromisedToday) continue
      periodKey = key
      daysUntil = delta
      break
    }

    const subs = subsByUser.get(bill.user_id) ?? []
    if (!periodKey || subs.length === 0) continue
    dueBills += 1

    const when =
      daysUntil === 0
        ? "is due today"
        : daysUntil < 0
          ? `is ${-daysUntil} day${daysUntil === -1 ? "" : "s"} overdue`
          : `is due in ${daysUntil} day${daysUntil === 1 ? "" : "s"}`
    const taka = (bill.amount / 100).toLocaleString("en-US")

    // One message per device: each carries that device's keys (for payload
    // encryption) and secret, so its notification buttons act on their own
    // authority.
    for (const sub of subs) {
      messages.push({
        endpoint: sub.endpoint,
        p256dh: sub.p256dh,
        auth: sub.auth,
        secret: sub.secret,
        bill_id: bill.id,
        period_key: periodKey,
        notification: {
          title: `${bill.name} ${when}`,
          body: `${taka} taka — pay it now or snooze until tomorrow.`,
          tag: `bill-${bill.id}-${periodKey}`,
          billId: bill.id,
          // Plain tap: the due drawer with the same choices.
          url: `/dashboard/bills?due=${bill.id}`,
          // "Mark as paid" opens the prefilled quick-create; the user then
          // creates the record or skips.
          payUrl: `/dashboard/bills?add=expense&pay=${bill.id}`,
          actions: [
            { action: "paid", title: "Mark as paid" },
            { action: "later", title: "Remind me tomorrow" },
          ],
          act: {
            url: `${SUPABASE_URL}/functions/v1/bill-action`,
            endpoint: sub.endpoint,
            secret: sub.secret,
            billId: bill.id,
            periodKey,
          },
        },
      })
    }
  }

  if (messages.length > 0) {
    const { error } = await admin.rpc("send_push_messages", {
      msgs: messages,
    })
    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
      })
    }
  }

  return new Response(JSON.stringify({ dueBills, queued: messages.length }), {
    headers: { "content-type": "application/json" },
  })
})

function monthOf(dayKey: string): string {
  return dayKey.slice(0, 7)
}
