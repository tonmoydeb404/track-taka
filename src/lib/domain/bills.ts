// Recurring-bill date math. Pure so the phone, the server cron and the tests
// all agree on what "due", "in the reminder window" and "this period" mean.
// Bangladesh time has no DST and the cron runs 09:00 BST / 03:00 UTC, so a
// plain UTC date is the same calendar day there at send time.
//
// Settlement is one row per cycle in the bill_settlements collection; these
// functions take the settled months of one bill as a plain set.

import type { BillDoc } from "../db/types"
import { dayKey, daysInMonth, monthKey, type MonthKey } from "./dates"

/** The months of one bill whose cycles are settled ('YYYY-MM'). */
export type SettledMonths = Set<string>

export function parseBillPeriodKey(key: string): {
  month: MonthKey
  dueDay: number
} {
  const [month, day] = key.split(":")
  return { month, dueDay: Number(day) }
}

/** The due day clamped into the month: a 31st lands on Feb 28/29. */
export function clampedDueDay(month: MonthKey, dueDay: number): number {
  return Math.min(dueDay, daysInMonth(month))
}

/** Day key ('YYYY-MM-DD') of a bill's due day in the given month. */
export function billDueDayKey(month: MonthKey, dueDay: number): string {
  return `${month}-${String(clampedDueDay(month, dueDay)).padStart(2, "0")}`
}

export function isPeriodPaid(settled: SettledMonths, month: MonthKey): boolean {
  return settled.has(month)
}

export type BillOccurrence = {
  /** Day key of the occurrence. */
  dayKey: string
  month: MonthKey
  dueDay: number
  /** Clamped day actually used (a 31st due day in April is the 30th). */
  effectiveDay: number
  settled: boolean
}

/**
 * Every occurrence of the bill within `months` (each month and its clamped
 * due day), with its settled flag. Sorted oldest first. Occurrences that
 * fall before the bill was created are skipped entirely: a bill created on
 * the 20th with a due day of the 5th was never due on the 5th — it becomes
 * due from its next occurrence.
 */
export function billOccurrences(
  bill: BillDoc,
  months: MonthKey[],
  settled: SettledMonths
): BillOccurrence[] {
  const createdDay = bill.createdAt ? dayKey(new Date(bill.createdAt)) : null
  const out: BillOccurrence[] = []
  for (const month of months) {
    const dueDay = bill.dueDay
    const effectiveDay = clampedDueDay(month, dueDay)
    const dayKey = billDueDayKey(month, dueDay)
    if (createdDay !== null && dayKey < createdDay) continue
    out.push({
      dayKey,
      month,
      dueDay,
      effectiveDay,
      settled: isPeriodPaid(settled, month),
    })
  }
  return out.sort((a, b) => a.dayKey.localeCompare(b.dayKey))
}

export type BillStatus = {
  /** The next unsettled occurrence at or after `today`. */
  next: BillOccurrence | null
  /** Whole days until `next` (negative when overdue). */
  daysUntil: number
  settled: boolean
  state: "upcoming" | "due" | "overdue"
  /** True when TODAY is one of the bill's scheduled reminder days. */
  isReminderDay: boolean
}

/**
 * Where a bill stands relative to `todayKey` ('YYYY-MM-DD'). Looks across
 * the previous month, `month` and the following one so an end-of-month bill
 * always has a "next" and an unsettled cycle keeps nagging across a month
 * rollover.
 *
 * Reminders nag daily from `remindDaysBefore` days before the due date,
 * through the due date itself, and onward every day while the cycle stays
 * unsettled — paying it (or skipping) is the only silence.
 * `snoozedUntil` suppresses the ping while it is in the future; "remind me
 * tomorrow" still fires on the promised day.
 */
export function billStatus(
  bill: BillDoc,
  todayKey: string,
  settled: SettledMonths,
  remindDaysBeforeOverride?: number
): BillStatus {
  const today = new Date(`${todayKey}T12:00:00`)
  const thisMonth = monthKey(today)
  const months = [prevMonthKey(thisMonth), thisMonth, nextMonthKey(thisMonth)]
  const occurrences = billOccurrences(bill, months, settled)
  const snoozedThrough =
    bill.snoozedUntil !== null && bill.snoozedUntil > todayKey
  const snoozePromisedToday = bill.snoozedUntil === todayKey

  // An unpaid occurrence before today is overdue: it keeps its state.
  const overdue = occurrences.find((o) => o.dayKey < todayKey && !o.settled)
  if (overdue) {
    const daysUntil = diffDays(todayKey, overdue.dayKey)
    return {
      next: overdue,
      daysUntil,
      settled: false,
      state: "overdue",
      // Every overdue day nags until the period is paid or snoozed.
      isReminderDay: !snoozedThrough,
    }
  }

  const next =
    occurrences.find((o) => o.dayKey >= todayKey && !o.settled) ?? null
  if (!next) {
    return {
      next: null,
      daysUntil: Infinity,
      settled: true,
      state: "upcoming",
      isReminderDay: false,
    }
  }

  const daysUntil = diffDays(todayKey, next.dayKey)
  const lead = remindDaysBeforeOverride ?? bill.remindDaysBefore

  return {
    next,
    daysUntil,
    settled: false,
    state: daysUntil === 0 ? "due" : "upcoming",
    // Daily through the lead window up to and including the due day.
    isReminderDay:
      !snoozedThrough && (snoozePromisedToday || daysUntil <= lead),
  }
}

/** Whole days from `fromKey` to `toKey` (negative when `toKey` is past). */
function diffDays(fromKey: string, toKey: string): number {
  return Math.round(
    (new Date(`${toKey}T12:00:00`).getTime() -
      new Date(`${fromKey}T12:00:00`).getTime()) /
      86_400_000
  )
}

function nextMonthKey(month: MonthKey): MonthKey {
  const [y, m] = month.split("-").map(Number)
  return monthKey(new Date(y, m, 1))
}

function prevMonthKey(month: MonthKey): MonthKey {
  const [y, m] = month.split("-").map(Number)
  return monthKey(new Date(y, m - 2, 1))
}

/** True when the bill should nag today — the cron's whole decision. */
export function shouldRemindToday(
  bill: BillDoc,
  todayKey: string,
  settled: SettledMonths
): boolean {
  if (!bill.active) return false
  const status = billStatus(bill, todayKey, settled)
  return !status.settled && status.isReminderDay
}
