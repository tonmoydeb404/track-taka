"use client"

import { useMemo } from "react"

import { useDatabase, type BudgetDoc } from "@/lib/db"
import { TOTAL_BUDGET_CATEGORY_ID, getCategory, isMonthKey } from "@/lib/domain"

export function useBudgetActions() {
  const db = useDatabase()

  return useMemo(() => {
    const requireDb = () => {
      if (!db) throw new Error("The database is still opening")
      return db
    }

    return {
      /**
       * Create the plan for a category (or the overall plan) starting at
       * `effectiveFrom`, or change its limit. Months after `effectiveFrom`
       * inherit the new limit; earlier months keep whatever governed them.
       */
      async set(
        categoryId: string,
        effectiveFrom: string,
        limit: number
      ): Promise<void> {
        if (
          categoryId !== TOTAL_BUDGET_CATEGORY_ID &&
          getCategory(categoryId)?.kind !== "expense"
        ) {
          throw new Error("Budgets are for expense categories")
        }
        if (!isMonthKey(effectiveFrom)) throw new Error("Invalid month")
        if (!Number.isInteger(limit) || limit < 1) {
          throw new Error("Limit must be greater than zero")
        }
        await requireDb().budgets.upsert({
          categoryId,
          effectiveFrom,
          limit,
          updatedAt: new Date().toISOString(),
        } as BudgetDoc)
      },

      /** Deletes the plan row starting at `effectiveFrom`. Months it governed
       * fall back to the previous plan (or to having none). */
      async remove(categoryId: string, effectiveFrom: string): Promise<void> {
        const doc = await requireDb()
          .budgets.findOne(`${categoryId}|${effectiveFrom}`)
          .exec()
        await doc?.remove()
      },
    }
  }, [db])
}
