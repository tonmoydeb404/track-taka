"use client"

import { useCallback, useMemo } from "react"

import { useRxQuery, type BudgetDoc, type QueryResult } from "@/lib/db"
import { budgetStatuses, totalBudgetStatus, type MonthKey } from "@/lib/domain"

import { useTransactions } from "./use-transactions"

/**
 * Every budget plan, earliest first. Plans carry forward, so the rows that
 * govern a month are resolved with `effectiveBudgets` (see lib/domain/calc).
 */
export function useBudgets(): QueryResult<BudgetDoc> {
  return useRxQuery<BudgetDoc>(
    useCallback(
      (db) => db.budgets.find({ sort: [{ effectiveFrom: "asc" }] }),
      []
    )
  )
}

/**
 * Each category budget governing `month` with its spending progress, plus the
 * overall plan's progress (null when no overall plan is in force).
 */
export function useBudgetProgress(month: MonthKey) {
  const budgets = useBudgets()
  const transactions = useTransactions(month)

  const statuses = useMemo(
    () => budgetStatuses(budgets.data, transactions.data, month),
    [budgets.data, transactions.data, month]
  )
  const total = useMemo(
    () => totalBudgetStatus(budgets.data, transactions.data, month),
    [budgets.data, transactions.data, month]
  )
  return {
    statuses,
    total,
    isLoading: budgets.isLoading || transactions.isLoading,
    error: budgets.error ?? transactions.error,
  }
}
