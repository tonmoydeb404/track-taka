// Daily fan-out for bill reminders: called by Supabase Cron (03:00 UTC /
// 09:00 BST). This function does NOT send pushes — sending in one invocation
// would hit the worker's wall-clock limit at scale. Instead it computes the
// due (bill × device) pairs and inserts one row per push into
// `push_outbox`; the per-minute `push-drain` function delivers them.
//
// Secrets (supabase secrets set): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
// VAPID_SUBJECT (a mailto: address). SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are provided by the platform.

import { createClient } from "jsr:@supabase/supabase-js@2"

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!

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
}

type SubscriptionRow = {
  endpoint: string
  secret: string
  p256dh: string
  auth: string
}

type OutboxRow = {
  user_id: string
  endpoint: string
  secret: string
  p256dh: string
  auth: string
  payload: Record<string, unknown>
  bill_id: string
  period_key: string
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

  const outbox: OutboxRow[] = []
  let dueBills = 0

  for (const bill of (bills ?? []) as BillRow[]) {
    // Same decision as the app's shouldRemindToday: the next unsettled
    // occurrence at or after today must be inside the reminder window.
    const dueDays: number[] = bill.dueDays ?? []
    const paid: string[] = bill.paidPeriods ?? []
    const snoozed = bill.snoozedUntil !== null && bill.snoozedUntil >= today
    if (snoozed) continue

    let periodKey: string | null = null
    let daysUntil = 0
    const sorted = [...dueDays].sort((a, b) => a - b)
    for (const dueDay of sorted) {
      const effective = Math.min(dueDay, clampedLast)
      const dayKey = `${month}-${String(effective).padStart(2, "0")}`
      const key = `${month}:${dueDay}`
      if (paid.includes(key)) continue
      const delta = diffDays(today, dayKey)
      if (delta > bill.remindDaysBefore) continue
      // Negative delta = overdue: it stays in the window and keeps nagging.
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

    // One row per device: each carries that device's keys (for encryption)
    // and secret, so its notification buttons act on its own authority.
    for (const sub of subs) {
      outbox.push({
        user_id: bill.user_id,
        endpoint: sub.endpoint,
        secret: sub.secret,
        p256dh: sub.p256dh,
        auth: sub.auth,
        bill_id: bill.id,
        period_key: periodKey,
        payload: {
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
        },
      })
    }
  }

  // Housekeeping: drops of dead devices already pruned the subscription;
  // here we only clear delivered rows older than a week.
  await admin
    .from("push_outbox")
    .delete()
    .lt("sent_at", new Date(Date.now() - 7 * 86_400_000).toISOString())

  if (outbox.length > 0) {
    const { error } = await admin.from("push_outbox").insert(outbox)
    if (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
      })
    }
  }

  return new Response(JSON.stringify({ dueBills, queued: outbox.length }), {
    headers: { "content-type": "application/json" },
  })
})

function monthOf(dayKey: string): string {
  return dayKey.slice(0, 7)
}
