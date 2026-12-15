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
    expect(status.isReminderDay).toBe(true)
  })

  it("marks due day and overdue states", () => {
    expect(billStatus(bill(), "2027-01-05").state).toBe("due")
    const overdue = billStatus(bill(), "2027-01-08")
    expect(overdue.state).toBe("overdue")
    expect(overdue.daysUntil).toBe(-3)
    // The overdue ping lands exactly `lead` days past the due date.
    expect(overdue.isReminderDay).toBe(true)
  })

  it("rolls to the next month's occurrence once settled", () => {
    const b = bill({ paidPeriods: [billPeriodKey("2027-01", 5)] })
    const status = billStatus(b, "2027-01-06")
    expect(status.next?.dayKey).toBe("2027-02-05")
    expect(status.daysUntil).toBe(30)
  })

  it("honors the snooze, but the promised tomorrow still pings", () => {
    const b = bill({ snoozedUntil: "2027-01-05" })
    // Quiet through the snooze...
    expect(billStatus(b, "2027-01-03").isReminderDay).toBe(false)
    expect(billStatus(b, "2027-01-04").isReminderDay).toBe(false)
    // ...but the promised day (the 5th) fires even though the due day fell
    // inside the snooze.
    expect(billStatus(b, "2027-01-05").isReminderDay).toBe(true)
    expect(billStatus(b, "2027-01-06").isReminderDay).toBe(false)
  })

  it("handles multi-due-day bills, e.g. the 5th and the 20th", () => {
    const b = bill({
      dueDays: [5, 20],
      paidPeriods: [billPeriodKey("2027-01", 5)],
    })
    const mid = billStatus(b, "2027-01-10")
    expect(mid.next?.dayKey).toBe("2027-01-20")
    expect(mid.isReminderDay).toBe(false) // 10 days out, lead is 3
    expect(billStatus(b, "2027-01-17").isReminderDay).toBe(true)
  })

  it("reports all-settled bills as such", () => {
    const b = bill({
      paidPeriods: [billPeriodKey("2027-01", 5), billPeriodKey("2027-02", 5)],
    })
    expect(billStatus(b, "2027-01-05").settled).toBe(true)
  })

  it("never flags occurrences that predate the bill's creation", () => {
    // Created on the 8th with a due day of the 5th: the missed 5th is not
    // "overdue" — the bill simply starts from its next occurrence.
    const b = bill({
      createdAt: new Date(2027, 0, 8, 12).toISOString(),
      dueDays: [5],
      paidPeriods: [],
    })
    const status = billStatus(b, "2027-01-09")
    expect(status.state).toBe("upcoming")
    expect(status.next?.dayKey).toBe("2027-02-05")
    // Created on the due day itself: today counts.
    const createdToday = bill({
      createdAt: new Date(2027, 0, 5, 12).toISOString(),
      dueDays: [5],
    })
    expect(billStatus(createdToday, "2027-01-05").state).toBe("due")
  })
})

describe("shouldRemindToday", () => {
  it("pings the lead day, the due day and the lead day overdue — not daily", () => {
    expect(shouldRemindToday(bill(), "2027-01-02")).toBe(true)
    expect(shouldRemindToday(bill(), "2027-01-05")).toBe(true)
    expect(shouldRemindToday(bill(), "2027-01-08")).toBe(true)
    // The quiet days in between and beyond.
    expect(shouldRemindToday(bill(), "2027-01-03")).toBe(false)
    expect(shouldRemindToday(bill(), "2027-01-04")).toBe(false)
    expect(shouldRemindToday(bill(), "2027-01-10")).toBe(false)
  })

  it("fires the snooze-promised tomorrow and stays quiet when inactive", () => {
    expect(
      shouldRemindToday(bill({ snoozedUntil: "2027-01-03" }), "2027-01-03")
    ).toBe(true)
    expect(shouldRemindToday(bill({ active: false }), "2027-01-02")).toBe(false)
    expect(
      shouldRemindToday(
        bill({ paidPeriods: [billPeriodKey("2027-01", 5)] }),
        "2027-01-02"
      )
    ).toBe(false)
  })
})
