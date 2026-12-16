"use client"

import { useMemo } from "react"

import { useDatabase, type BillDoc } from "@/lib/db"
import { billPeriodKey, dayKey, type MonthKey } from "@/lib/domain"

export type BillDraft = {
  name: string
  amount: number
  categoryId: string
  accountId: string
  dueDay: number
  remindDaysBefore: number
}

const MAX_PERIODS = 60

function checkDraft(draft: BillDraft) {
  if (draft.name.trim() === "") throw new Error("Give the bill a name")
  if (!Number.isInteger(draft.amount) || draft.amount < 1) {
    throw new Error("Amount must be greater than zero")
  }
  if (
    !Number.isInteger(draft.dueDay) ||
    draft.dueDay < 1 ||
    draft.dueDay > 31
  ) {
    throw new Error("Pick a due day between 1 and 31")
  }
}

/** Create, edit, settle and snooze recurring bills. */
export function useBillActions() {
  const db = useDatabase()

  return useMemo(() => {
    const requireDb = () => {
      if (!db) throw new Error("The database is still opening")
      return db
    }

    const settlePeriods = async (
      id: string,
      periods: string[]
    ): Promise<void> => {
      const doc = await requireDb().bills.findOne(id).exec()
      if (!doc) throw new Error("This bill no longer exists")
      await doc.incrementalPatch({
        paidPeriods: periods,
        snoozedUntil: null,
        updatedAt: new Date().toISOString(),
      })
    }

    return {
      async create(draft: BillDraft): Promise<BillDoc> {
        checkDraft(draft)
        const now = new Date().toISOString()
        const doc = await requireDb().bills.insert({
          ...draft,
          name: draft.name.trim(),
          id: crypto.randomUUID(),
          active: true,
          paidPeriods: [],
          snoozedUntil: null,
          createdAt: now,
          updatedAt: now,
        })
        return doc.toJSON() as BillDoc
      },

      async update(id: string, draft: BillDraft): Promise<void> {
        checkDraft(draft)
        const doc = await requireDb().bills.findOne(id).exec()
        if (!doc) throw new Error("This bill no longer exists")
        await doc.patch({
          ...draft,
          name: draft.name.trim(),
          updatedAt: new Date().toISOString(),
        })
      },

      async setActive(id: string, active: boolean): Promise<void> {
        const doc = await requireDb().bills.findOne(id).exec()
        if (!doc) throw new Error("This bill no longer exists")
        await doc.patch({ active, updatedAt: new Date().toISOString() })
      },

      /** Marks a bill's occurrence settled; the record is created separately. */
      async settle(id: string, month: MonthKey, dueDay: number): Promise<void> {
        const doc = await requireDb().bills.findOne(id).exec()
        if (!doc) throw new Error("This bill no longer exists")
        const key = billPeriodKey(month, dueDay)
        const paidPeriods = doc.paidPeriods.includes(key)
          ? doc.paidPeriods
          : [...doc.paidPeriods, key].slice(-MAX_PERIODS)
        await settlePeriods(id, paidPeriods)
      },

      /** Reverts a settle — the Undo path of a bill-paid transaction. */
      async unsettle(
        id: string,
        month: MonthKey,
        dueDay: number
      ): Promise<void> {
        const doc = await requireDb().bills.findOne(id).exec()
        if (!doc) throw new Error("This bill no longer exists")
        const key = billPeriodKey(month, dueDay)
        await settlePeriods(
          id,
          doc.paidPeriods.filter((p) => p !== key)
        )
      },

      /** Marks a bill settled directly by period key (server callback path). */
      async settlePeriodKey(id: string, periodKey: string): Promise<void> {
        const doc = await requireDb().bills.findOne(id).exec()
        if (!doc) throw new Error("This bill no longer exists")
        const paidPeriods = doc.paidPeriods.includes(periodKey)
          ? doc.paidPeriods
          : [...doc.paidPeriods, periodKey].slice(-MAX_PERIODS)
        await settlePeriods(id, paidPeriods)
      },

      /** "Remind me later": quiet through tomorrow, then it nags again. */
      async snooze(id: string): Promise<void> {
        const doc = await requireDb().bills.findOne(id).exec()
        if (!doc) throw new Error("This bill no longer exists")
        const tomorrow = new Date()
        tomorrow.setDate(tomorrow.getDate() + 1)
        await doc.incrementalPatch({
          snoozedUntil: dayKey(tomorrow),
          updatedAt: new Date().toISOString(),
        })
      },

      /** Returns the removed document so the caller can offer Undo. */
      async remove(id: string): Promise<BillDoc | null> {
        const doc = await requireDb().bills.findOne(id).exec()
        if (!doc) return null
        const snapshot = doc.toJSON() as BillDoc
        await doc.remove()
        return snapshot
      },

      /** Put back a document returned by `remove`, with its original id. */
      async restore(snapshot: BillDoc): Promise<void> {
        await requireDb().bills.upsert({
          ...snapshot,
          updatedAt: new Date().toISOString(),
        })
      },
    }
  }, [db])
}
