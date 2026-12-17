"use client"

import { useCallback, useMemo } from "react"

import {
  useRxQuery,
  type BillDoc,
  type BillSettlementDoc,
  type QueryResult,
} from "@/lib/db"
import { billStatus, type BillStatus, type SettledMonths } from "@/lib/domain"

/** Every bill, most recently touched last (stable listing order). */
export function useBills(): QueryResult<BillDoc> {
  return useRxQuery<BillDoc>(
    useCallback((db) => db.bills.find({ sort: [{ updatedAt: "asc" }] }), [])
  )
}

/** Every settlement, newest cycle last. Personal scale, so no filtering. */
export function useBillSettlements(): QueryResult<BillSettlementDoc> {
  return useRxQuery<BillSettlementDoc>(
    useCallback((db) => db.billSettlements.find(), [])
  )
}

/**
 * Each bill paired with its current status. Settlement comes from the
 * bill_settlements collection (one row per settled cycle), keyed by bill for
 * the pure date math. Inactive bills are left out.
 */
export function useBillStatuses(todayKey: string) {
  const bills = useBills()
  const settlements = useBillSettlements()
  const statuses = useMemo(() => {
    const settledByBill = new Map<string, SettledMonths>()
    for (const row of settlements.data) {
      let months = settledByBill.get(row.billId)
      if (!months) {
        months = new Set()
        settledByBill.set(row.billId, months)
      }
      months.add(row.month)
    }
    return bills.data
      .filter((bill) => bill.active)
      .map((bill) => ({
        bill,
        status: billStatus(
          bill,
          todayKey,
          settledByBill.get(bill.id) ?? new Set()
        ),
      }))
      .sort((a, b) => a.status.daysUntil - b.status.daysUntil)
  }, [bills.data, settlements.data, todayKey])
  return {
    statuses,
    isLoading: bills.isLoading || settlements.isLoading,
    error: bills.error ?? settlements.error,
  }
}

export type BillWithStatus = BillStatus & { bill: BillDoc }
