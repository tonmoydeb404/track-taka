"use client"

import { useMemo } from "react"

import { useDatabase, type BillDoc, type BillSettlementDoc } from "@/lib/db"
import { dayKey, type MonthKey } from "@/lib/domain"

export type BillDraft = {
  name: string
  amount: number
  categoryId: string
  accountId: string
  dueDay: number
  remindDaysBefore: number
}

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

    return {
      async create(draft: BillDraft): Promise<BillDoc> {
        checkDraft(draft)
        const now = new Date().toISOString()
        const doc = await requireDb().bills.insert({
          ...draft,
          name: draft.name.trim(),
          id: crypto.randomUUID(),
          active: true,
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

      /**
       * Marks one cycle settled. The settlement row is the state the
       * reminders and the bills screen read; `transactionId` links a payment
       * to its record so skip rows are distinguishable from paid ones.
       * Deterministic id (billId|month, derived by RxDB) so two devices
       * settling the same cycle converge.
       */
      async settle(
        id: string,
        month: MonthKey,
        opts: { skipped?: boolean; transactionId?: string | null } = {}
      ): Promise<void> {
        const database = requireDb()
        const bill = await database.bills.findOne(id).exec()
        if (!bill) throw new Error("This bill no longer exists")
        const now = new Date().toISOString()
        await database.billSettlements.upsert({
          billId: id,
          month,
          skipped: opts.skipped ?? false,
          transactionId: opts.transactionId ?? null,
          createdAt: now,
          updatedAt: now,
        } as BillSettlementDoc)
        // A settled cycle needs no snooze: the schedule state belongs to the
        // unsettled cycle, and the next one starts fresh.
        if (bill.snoozedUntil !== null) {
          await bill.incrementalPatch({ snoozedUntil: null, updatedAt: now })
        }
      },

      /** Reverts a settle — the Undo path of a bill-paid transaction. */
      async unsettle(id: string, month: MonthKey): Promise<void> {
        const doc = await requireDb()
          .billSettlements.findOne(`${id}|${month}`)
          .exec()
        await doc?.remove()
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
        const database = requireDb()
        const doc = await database.bills.findOne(id).exec()
        if (!doc) return null
        const snapshot = doc.toJSON() as BillDoc
        // The settlements of a dead bill are dead state; they go with it.
        // The payment transactions survive untouched in the ledger, and the
        // bills screen reads their history through the settlements.
        const settlements = await database.billSettlements
          .find({ selector: { billId: id } })
          .exec()
        for (const settlement of settlements) await settlement.remove()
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
