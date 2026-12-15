// Push test harness: lets the signed-in user exercise the whole reminder
// pipeline on demand instead of waiting for the daily cron.
//
// POST { action: "send" }                  → test push to this user's devices
//                                            right now (direct delivery —
//                                            proves subscription storage,
//                                            VAPID signing and the worker)
// POST { action: "queue-bill", billId }    → force-queue that bill's reminder
//                                            onto the real queue; the drain
//                                            delivers within a minute. Tests
//                                            queue → drain → encryption →
//                                            notification buttons → drawer
// POST { action: "status" }                → counts: devices, active bills
//
// JWT verification stays ON for this function, so only the signed-in owner
// can reach their own devices — no service key involved.

import { createClient } from "jsr:@supabase/supabase-js@2"
import { appServer } from "../_shared/vapid.ts"

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!

const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
  auth: { persistSession: false },
})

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
  notification: Record<string, unknown>
}

/** Today in Asia/Dhaka as a YYYY-MM-DD key (the app stores local day keys). */
function todayKey(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
  }).format(new Date())
}

function nextMonth(month: string): string {
  const [y, m] = month.split("-").map(Number)
  const d = new Date(y, m, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`
}

Deno.serve(async (req) => {
  const authHeader = req.headers.get("Authorization") ?? ""
  if (!authHeader) return new Response("missing auth", { status: 401 })

  const { data: userData, error: userError } = await admin.auth.getUser(
    authHeader.replace(/^Bearer\s+/i, "")
  )
  if (userError || !userData?.user) {
    return new Response("invalid token", { status: 401 })
  }
  const userId = userData.user.id

  let body: { action?: string; billId?: string; endpoint?: string } = {}
  try {
    body = await req.json()
  } catch {
    body = { action: "status" }
  }
  const action = body.action ?? "status"

  // Welcome pushes fire once per device right after enabling — no cooldown.
  // Everything else (send / queue-bill) is rate limited to one per minute
  // per user so the test harness can never burn the function quota.
  if (action !== "welcome") {
    const { data: allowed } = await admin.rpc("claim_push_test", {
      p_user_id: userId,
      p_cooldown_seconds: 60,
    })
    if (!allowed) {
      return new Response(
        JSON.stringify({
          error:
            "Easy — one test per minute. The real reminders are on schedule.",
        }),
        { status: 429, headers: { "content-type": "application/json" } }
      )
    }
  }

  // ─── welcome push: proof of life right after enabling ────────────────────
  if (action === "welcome") {
    const endpoint = body.endpoint
    const sub = (subs ?? []).find((s) => s.endpoint === endpoint)
    if (!sub) {
      return new Response(JSON.stringify({ ok: false }), {
        headers: { "content-type": "application/json" },
      })
    }
    const subscriber = appServer.subscribe({
      endpoint: sub.endpoint,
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
      // Best effort — if it fails now, the first real reminder will land
      // through the same subscription anyway.
    }
    return new Response(JSON.stringify({ ok: true }), {
      headers: { "content-type": "application/json" },
    })
  }

  const { data: subs } = await admin
    .from("push_subscriptions")
    .select("endpoint, secret, p256dh, auth")
    .eq("user_id", userId)

  if (action === "status") {
    const { count: activeBills } = await admin
      .from("bills")
      .select("*", { count: "exact", head: true })
      .eq("user_id", userId)
      .eq("active", true)
    return new Response(
      JSON.stringify({
        devices: subs?.length ?? 0,
        activeBills: activeBills ?? 0,
      }),
      { headers: { "content-type": "application/json" } }
    )
  }

  if (!subs || subs.length === 0) {
    return new Response(
      JSON.stringify({
        error: "No devices subscribed — enable reminders first",
      }),
      { status: 400, headers: { "content-type": "application/json" } }
    )
  }

  // ─── direct test push (instant; not through the queue) ──────────────────
  if (action === "send") {
    let sent = 0
    const pruned: string[] = []
    for (const sub of subs as SubscriptionRow[]) {
      const subscriber = appServer.subscribe({
        endpoint: sub.endpoint,
        keys: { p256dh: sub.p256dh, auth: sub.auth },
      })
      try {
        await subscriber.pushTextMessage(
          JSON.stringify({
            title: "Test reminder 🔔",
            body: "If you can read this, push works on this device.",
            tag: `test-${Date.now()}`,
            url: "/dashboard/bills",
          }),
          {}
        )
        sent += 1
      } catch (error) {
        const status = (error as { response?: Response }).response?.status
        if (status === 404 || status === 410) pruned.push(sub.endpoint)
      }
    }
    if (pruned.length > 0) {
      await admin.from("push_subscriptions").delete().in("endpoint", pruned)
    }
    return new Response(JSON.stringify({ sent, pruned: pruned.length }), {
      headers: { "content-type": "application/json" },
    })
  }

  // ─── force-queue one bill's reminder through the real pipeline ──────────
  if (action === "queue-bill") {
    const billId = body.billId
    if (!billId) {
      return new Response(JSON.stringify({ error: "billId required" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      })
    }
    const { data: bill } = await admin
      .from("bills")
      .select("id, user_id, name, amount, dueDays, paidPeriods, active")
      .eq("id", billId)
      .eq("user_id", userId)
      .single()
    if (!bill || !bill.active) {
      return new Response(JSON.stringify({ error: "bill not found" }), {
        status: 404,
        headers: { "content-type": "application/json" },
      })
    }

    const today = todayKey()
    const dueDays: number[] = bill.dueDays ?? []
    const paid: string[] = bill.paidPeriods ?? []
    // Next unsettled occurrence regardless of the reminder window — this is
    // a test, so the ping goes out even off-schedule.
    let periodKey: string | null = null
    let effective = 1
    const months = [today.slice(0, 7), nextMonth(today.slice(0, 7))]
    for (const month of months) {
      const [y, m] = month.split("-").map(Number)
      const last = new Date(y, m, 0).getDate()
      for (const dueDay of [...dueDays].sort((a, b) => a - b)) {
        const day = Math.min(dueDay, last)
        const key = `${month}:${dueDay}`
        if (paid.includes(key)) continue
        periodKey = key
        effective = day
        break
      }
      if (periodKey) break
    }
    if (!periodKey) {
      return new Response(
        JSON.stringify({ error: "Every occurrence is already settled" }),
        { status: 400, headers: { "content-type": "application/json" } }
      )
    }

    const taka = (bill.amount / 100).toLocaleString("en-US")
    const queueMessages: QueueMessage[] = (
      subs as (SubscriptionRow & { p256dh: string; auth: string })[]
    ).map((sub) => ({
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
        billId: bill.id,
        url: `/dashboard/bills?due=${bill.id}`,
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
    }))

    const { error: sendError } = await admin.rpc("send_push_messages", {
      msgs: queueMessages,
    })
    if (sendError) {
      return new Response(JSON.stringify({ error: sendError.message }), {
        status: 500,
      })
    }
    void effective
    return new Response(
      JSON.stringify({
        queued: queueMessages.length,
        periodKey,
        note: "The per-minute drain delivers within a minute",
      }),
      { headers: { "content-type": "application/json" } }
    )
  }

  return new Response(JSON.stringify({ error: "unknown action" }), {
    status: 400,
    headers: { "content-type": "application/json" },
  })
})
