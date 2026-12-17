import { describe, expect, it } from "vitest"

import type { BillDoc } from "@/lib/db"
import {
  billDueDayKey,
  billOccurrences,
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
  dueDay: 5,
  remindDaysBefore: 3,
  active: true,
  snoozedUntil: null,
  // Created New Year's Day 2027: the December occurrence never existed.
  createdAt: new Date(2027, 0, 1, 12).toISOString(),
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
    const b = bill({ dueDay: 25 })
    const settled = new Set(["2027-01"])
    const occurrences = billOccurrences(b, ["2027-01", "2027-02"], settled)
    expect(occurrences.map((o) => [o.dayKey, o.settled])).toEqual([
      ["2027-01-25", true],
      ["2027-02-25", false],
    ])
  })

  it("yields exactly one occurrence per month", () => {
    const occurrences = billOccurrences(
      bill({ dueDay: 20 }),
      ["2027-01", "2027-02"],
      new Set()
    )
    expect(occurrences.map((o) => o.dayKey)).toEqual([
      "2027-01-20",
      "2027-02-20",
    ])
  })
})

describe("billStatus", () => {
  it("counts down inside the reminder window", () => {
    const status = billStatus(bill(), "2027-01-02", new Set())
    expect(status.state).toBe("upcoming")
    expect(status.daysUntil).toBe(3)
    expect(status.isReminderDay).toBe(true)
  })

  it("marks due day and overdue states", () => {
    expect(billStatus(bill(), "2027-01-05", new Set()).state).toBe("due")
    const overdue = billStatus(bill(), "2027-01-08", new Set())
    expect(overdue.state).toBe("overdue")
    expect(overdue.daysUntil).toBe(-3)
    // Every overdue day is a reminder day — the nag doesn't stop until the
    // cycle is settled.
    expect(overdue.isReminderDay).toBe(true)
    expect(billStatus(bill(), "2027-01-10", new Set()).isReminderDay).toBe(true)
    expect(billStatus(bill(), "2027-01-20", new Set()).isReminderDay).toBe(true)
  })

  it("rolls to the next month's occurrence once settled", () => {
    const b = bill({ dueDay: 5 })
    const status = billStatus(b, "2027-01-06", new Set(["2026-12", "2027-01"]))
    expect(status.next?.dayKey).toBe("2027-02-05")
    expect(status.daysUntil).toBe(30)
  })

  it("honors the snooze, but the promised tomorrow still pings", () => {
    const b = bill({ snoozedUntil: "2027-01-05" })
    // Quiet through the snooze...
    expect(billStatus(b, "2027-01-03", new Set()).isReminderDay).toBe(false)
    expect(billStatus(b, "2027-01-04", new Set()).isReminderDay).toBe(false)
    // ...but the promised day (the 5th) fires even though the due day fell
    // inside the snooze.
    expect(billStatus(b, "2027-01-05", new Set()).isReminderDay).toBe(true)
    // And the nag resumes the day after the snooze passes.
    expect(billStatus(b, "2027-01-06", new Set()).isReminderDay).toBe(true)
  })

  it("reports all-settled bills as such", () => {
    const b = bill({ dueDay: 5 })
    expect(
      billStatus(b, "2027-01-05", new Set(["2026-12", "2027-01", "2027-02"]))
        .settled
    ).toBe(true)
  })

  it("never flags occurrences that predate the bill's creation", () => {
    // Created on the 8th with a due day of the 5th: the missed 5th is not
    // "overdue" — the bill simply starts from its next occurrence.
    const b = bill({
      createdAt: new Date(2027, 0, 8, 12).toISOString(),
      dueDay: 5,
    })
    const status = billStatus(b, "2027-01-09", new Set())
    expect(status.state).toBe("upcoming")
    expect(status.next?.dayKey).toBe("2027-02-05")
    // Created on the due day itself: today counts.
    const createdToday = bill({
      createdAt: new Date(2027, 0, 5, 12).toISOString(),
      dueDay: 5,
    })
    expect(billStatus(createdToday, "2027-01-05", new Set()).state).toBe("due")
  })

  it("keeps nagging across a month rollover for an unsettled cycle", () => {
    // The December cycle is unsettled: January must not silence it — the
    // alarm stops only when the cycle is paid or skipped.
    const b = bill({
      createdAt: new Date(2026, 11, 1, 12).toISOString(),
    })
    const status = billStatus(b, "2027-01-06", new Set())
    expect(status.state).toBe("overdue")
    expect(status.next?.dayKey).toBe("2026-12-05")
    expect(status.isReminderDay).toBe(true)
  })
})

describe("shouldRemindToday", () => {
  it("nags daily from the lead day through the due day, and every overdue day", () => {
    const settled = new Set<string>()
    // Inside the lead window and the due day itself.
    expect(shouldRemindToday(bill(), "2027-01-02", settled)).toBe(true)
    expect(shouldRemindToday(bill(), "2027-01-03", settled)).toBe(true)
    expect(shouldRemindToday(bill(), "2027-01-04", settled)).toBe(true)
    expect(shouldRemindToday(bill(), "2027-01-05", settled)).toBe(true)
    // Overdue: every single day until paid.
    expect(shouldRemindToday(bill(), "2027-01-08", settled)).toBe(true)
    expect(shouldRemindToday(bill(), "2027-01-10", settled)).toBe(true)
    expect(shouldRemindToday(bill(), "2027-01-20", settled)).toBe(true)
    // Quiet only before the lead window opens.
    expect(shouldRemindToday(bill(), "2027-01-01", settled)).toBe(false)
    expect(shouldRemindToday(bill(), "2026-12-30", settled)).toBe(false)
  })

  it("stops once the cycle is settled", () => {
    expect(
      shouldRemindToday(bill({ dueDay: 5 }), "2027-01-06", new Set(["2027-01"]))
    ).toBe(false)
  })

  it("fires the snooze-promised tomorrow and stays quiet when inactive", () => {
    expect(
      shouldRemindToday(
        bill({ snoozedUntil: "2027-01-03" }),
        "2027-01-03",
        new Set()
      )
    ).toBe(true)
    expect(
      shouldRemindToday(bill({ active: false }), "2027-01-02", new Set())
    ).toBe(false)
  })
})
