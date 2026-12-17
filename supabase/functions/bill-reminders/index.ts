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
  dueDay: number
  remindDaysBefore: number
  snoozedUntil: string | null
  /** ISO timestamp — occurrences before the bill existed don't exist. */
  createdAt: string
}

type SettlementRow = {
  billId: string
  month: string
}

type SubscriptionRow = {
  endpoint: string
  p256dh: string
  auth: string
}

type QueueMessage = {
  endpoint: string
  p256dh: string
  auth: string
  bill_id: string
  period_key: string
  /** Everything the service worker's showNotification needs. */
  notification: Record<string, unknown>
}

Deno.serve(async (req) => {
  // verify_jwt is disabled for the cron path; the CRON_APIKEY secret the cron
  // sends as its apikey header is the credential instead.
  if (req.headers.get("apikey") !== CRON_APIKEY) {
    return new Response("forbidden", { status: 403 })
  }

  try {
    return await handle()
  } catch (error) {
    console.error("bill-reminders crashed:", error)
    return new Response(
      JSON.stringify({ error: String(error), stack: (error as Error)?.stack }),
      { status: 500, headers: { "content-type": "application/json" } }
    )
  }
})

async function handle(): Promise<Response> {
  const today = dhakaToday()
  const month = monthOf(today)

  const { data: bills, error: billsError } = await admin
    .from("bills")
    .select(
      "id, user_id, name, amount, dueDay, remindDaysBefore, snoozedUntil, createdAt"
    )
    .eq("active", true)
  if (billsError) {
    return new Response(JSON.stringify({ error: billsError.message }), {
      status: 500,
    })
  }

  const { data: settlements, error: settlementsError } = await admin
    .from("bill_settlements")
    .select("billId, month")
  if (settlementsError) {
    return new Response(JSON.stringify({ error: settlementsError.message }), {
      status: 500,
    })
  }
  const settledByBill = new Map<string, Set<string>>()
  for (const s of (settlements ?? []) as SettlementRow[]) {
    let months = settledByBill.get(s.billId)
    if (!months) {
      months = new Set()
      settledByBill.set(s.billId, months)
    }
    months.add(s.month)
  }

  const { data: subs, error: subsError } = await admin
    .from("push_subscriptions")
    .select("user_id, endpoint, p256dh, auth")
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
    // Same decision as the app's shouldRemindToday: a daily alarm from
    // `remindDaysBefore` days before the due date through the due date, and
    // every day after while the cycle stays unsettled — paying it or
    // snoozing ("remind me tomorrow") is the only silence. Looking across
    // the previous, current and next month keeps an unsettled cycle nagging
    // across a month rollover.
    const snoozedThrough =
      bill.snoozedUntil !== null && bill.snoozedUntil > today
    if (snoozedThrough) continue
    const settled = settledByBill.get(bill.id) ?? new Set<string>()

    // Occurrences before the bill was created never existed — a bill added
    // on the 20th with a due day of the 5th is not overdue on creation.
    const createdDay = bill.createdAt ? bill.createdAt.slice(0, 10) : null
    const dueDay = bill.dueDay ?? 1
    const lead = bill.remindDaysBefore

    let periodKey: string | null = null
    let daysUntil = 0
    for (const m of [monthShift(month, -1), month, monthShift(month, 1)]) {
      // A due day past the month's end clamps to its last day (a 31st lands
      // on Feb 28/29) — the same cut as the app's clampedDueDay.
      const effective = Math.min(dueDay, daysInMonthOf(`${m}-01`))
      const dayKey = `${m}-${String(effective).padStart(2, "0")}`
      if (createdDay !== null && dayKey < createdDay) continue
      if (settled.has(m)) continue
      const delta = diffDays(today, dayKey)
      if (delta <= lead) {
        // Overdue (delta < 0, nags daily) or inside the lead window.
        periodKey = `${m}:${dueDay}`
        daysUntil = delta
        break
      }
      // Unsettled but outside the window — later months are only further
      // out, so nothing to remind about today.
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

    // One message per device: each carries that device's keys for payload
    // encryption. No notification actions — iOS doesn't render them, so the
    // reminder is tap-to-open only: the drawer has the same choices.
    for (const sub of subs) {
      messages.push({
        endpoint: sub.endpoint,
        p256dh: sub.p256dh,
        auth: sub.auth,
        bill_id: bill.id,
        period_key: periodKey,
        notification: {
          title: `${bill.name} ${when}`,
          body: `${taka} taka — tap to pay it or snooze.`,
          tag: `bill-${bill.id}-${periodKey}`,
          billId: bill.id,
          // Plain tap: the due drawer with the same choices.
          url: `/dashboard/bills?due=${bill.id}`,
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
}

function monthOf(dayKey: string): string {
  return dayKey.slice(0, 7)
}

/** The month `delta` months away from `month` ('YYYY-MM'), year-safe. */
function monthShift(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number)
  const shifted = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}`
}
