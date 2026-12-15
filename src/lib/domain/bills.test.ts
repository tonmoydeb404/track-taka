import { describe, expect, it } from "vitest"

import type { BillDoc } from "@/lib/db"
import {
  billDueDayKey,
  billOccurrences,
  billPeriodKey,
  billStatus,
  clampedDueDay,
  shouldRemindToday,
} from "./bills"

const bill = (over: Partial<BillDoc> = {}): BillDoc => ({
  id: "tv",
  name: "TV bill",
  amount: 100_000,
  categoryId: "bills",
  accountId: "bkash",
  dueDays: [5],
  remindDaysBefore: 3,
  active: true,
  paidPeriods: [],
  snoozedUntil: null,
  createdAt: "",
  updatedAt: "",
  ...over,
})

describe("bill dates", () => {
  it("clamps a 31st into short months", () => {
    expect(clampedDueDay("2027-02", 31)).toBe(28)
    expect(clampedDueDay("2028-02", 31)).toBe(29)
    expect(clampedDueDay("2027-04", 31)).toBe(30)
    expect(billDueDayKey("2027-02", 31)).toBe("2027-02-28")
  })

  it("lists occurrences per month with clamped days and settled flags", () => {
    const b = bill({
      dueDays: [5, 25],
      paidPeriods: [billPeriodKey("2027-01", 5)],
    })
    const occurrences = billOccurrences(b, ["2027-01", "2027-02"])
    expect(occurrences.map((o) => [o.dayKey, o.settled])).toEqual([
      ["2027-01-05", true],
      ["2027-01-25", false],
      ["2027-02-05", false],
      ["2027-02-25", false],
    ])
  })
})

describe("billStatus", () => {
  it("counts down inside the reminder window", () => {
    const status = billStatus(bill(), "2027-01-02")
    expect(status.state).toBe("upcoming")
    expect(status.daysUntil).toBe(3)
    expect(status.inReminderWindow).toBe(true)
  })

  it("marks due day and overdue states", () => {
    expect(billStatus(bill(), "2027-01-05").state).toBe("due")
    const overdue = billStatus(bill(), "2027-01-08")
    expect(overdue.state).toBe("overdue")
    expect(overdue.daysUntil).toBe(-3)
    // Overdue still counts as in-window so reminders keep coming.
    expect(overdue.inReminderWindow).toBe(true)
  })

  it("rolls to the next month's occurrence once settled", () => {
    const b = bill({ paidPeriods: [billPeriodKey("2027-01", 5)] })
    const status = billStatus(b, "2027-01-06")
    expect(status.next?.dayKey).toBe("2027-02-05")
    expect(status.daysUntil).toBe(30)
  })

  it("respects the snooze, but only until it passes", () => {
    const b = bill({ snoozedUntil: "2027-01-05" })
    expect(billStatus(b, "2027-01-04").inReminderWindow).toBe(false)
    expect(billStatus(b, "2027-01-05").inReminderWindow).toBe(false)
    expect(billStatus(b, "2027-01-06").inReminderWindow).toBe(true)
  })

  it("handles multi-due-day bills, e.g. the 5th and the 20th", () => {
    const b = bill({
      dueDays: [5, 20],
      paidPeriods: [billPeriodKey("2027-01", 5)],
    })
    const mid = billStatus(b, "2027-01-10")
    expect(mid.next?.dayKey).toBe("2027-01-20")
    expect(mid.inReminderWindow).toBe(false) // 10 days out, window is 3
  })

  it("reports all-settled bills as such", () => {
    const b = bill({
      paidPeriods: [billPeriodKey("2027-01", 5), billPeriodKey("2027-02", 5)],
    })
    expect(billStatus(b, "2027-01-05").settled).toBe(true)
  })
})

describe("shouldRemindToday", () => {
  it("reminds inside the window and nags overdue unpaid bills", () => {
    expect(shouldRemindToday(bill(), "2027-01-02")).toBe(true)
    expect(shouldRemindToday(bill(), "2027-01-05")).toBe(true)
    expect(shouldRemindToday(bill(), "2027-01-10")).toBe(true)
  })

  it("stays quiet outside the window, when snoozed and when inactive", () => {
    expect(shouldRemindToday(bill(), "2027-01-01")).toBe(false)
    expect(
      shouldRemindToday(bill({ snoozedUntil: "2027-01-05" }), "2027-01-03")
    ).toBe(false)
    expect(shouldRemindToday(bill({ active: false }), "2027-01-04")).toBe(false)
    expect(
      shouldRemindToday(
        bill({ paidPeriods: [billPeriodKey("2027-01", 5)] }),
        "2027-01-04"
      )
    ).toBe(false)
  })
})
