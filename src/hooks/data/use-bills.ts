"use client"

import { useCallback, useMemo } from "react"

import { useRxQuery, type BillDoc, type QueryResult } from "@/lib/db"
import { billStatus, type BillStatus } from "@/lib/domain"

/** Every bill, most recently touched last (stable listing order). */
export function useBills(): QueryResult<BillDoc> {
  return useRxQuery<BillDoc>(
    useCallback((db) => db.bills.find({ sort: [{ updatedAt: "asc" }] }), [])
  )
}

/** Each bill paired with its current status. Inactive bills are left out. */
export function useBillStatuses(todayKey: string) {
  const bills = useBills()
  const statuses = useMemo(
    () =>
      bills.data
        .filter((bill) => bill.active)
        .map((bill) => ({ bill, status: billStatus(bill, todayKey) }))
        .sort((a, b) => a.status.daysUntil - b.status.daysUntil),
    [bills.data, todayKey]
  )
  return { statuses, isLoading: bills.isLoading, error: bills.error }
}

export type BillWithStatus = BillStatus & { bill: BillDoc }
