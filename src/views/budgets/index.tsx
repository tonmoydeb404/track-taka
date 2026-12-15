"use client"

import { useMemo, useState } from "react"
import { PiggyBank, Plus } from "lucide-react"
import { toast } from "sonner"

import { useConfirm } from "@/components/common/confirm-dialog"
import { EmptyState } from "@/components/common/empty-state"
import { MonthPicker } from "@/components/common/month-picker"
import { PageHeader } from "@/components/common/page-header"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  useBudgetActions,
  useBudgetProgress,
  useDateRange,
  useModalParam,
  useSelectedMonth,
  useTransactions,
} from "@/hooks"
import type { BudgetDoc } from "@/lib/db"
import {
  addMonths,
  categoryTotals,
  EXPENSE_CATEGORIES,
  getCategory,
  monthLabel,
  TOTAL_BUDGET_CATEGORY_ID,
} from "@/lib/domain"

import { BudgetRow } from "./components/budget-row"
import { BudgetSheet } from "./components/budget-sheet"
import { BudgetSummary } from "./components/budget-summary"
import { UnbudgetedSpending } from "./components/unbudgeted-spending"
import { daysLeftInMonth } from "./utils"

/**
 * Monthly budgets as plans: a limit plus the month it starts, carrying
 * forward until a newer plan changes it. That keeps history — every past
 * month resolves to the plan that governed it. The overall plan lives at the
 * top; category budgets sit below. Layout: phone is one column (summary,
 * list, unbudgeted); lg+ puts the list on the left and the summary beside it.
 */
export function BudgetsPage() {
  const budgetActions = useBudgetActions()
  const confirm = useConfirm()

  const { setMonth, maxAhead } = useSelectedMonth()
  // Follows the app-wide date range: a range picked elsewhere lands on the
  // month it ends in. Choosing a month here resets the range to that month.
  const { month } = useDateRange()
  const [now] = useState(() => new Date())
  const prevMonth = addMonths(month, -1)

  const {
    statuses,
    total: totalStatus,
    isLoading,
    error,
  } = useBudgetProgress(month)
  const monthTx = useTransactions(month)
  const prevTx = useTransactions(prevMonth)

  // The budget sheet is part of the URL: `?budget=new` creates (with an
  // optional `?category=<id>` preset — the overall plan uses
  // `?category=__total__`) and `?budget=<planId>` edits. The back button
  // closes it and each state can be linked directly.
  const budget = useModalParam("budget")
  const category = useModalParam("category")
  const openSheet = (
    editingBudget: BudgetDoc | null,
    preset: string | null = null
  ) => {
    if (editingBudget) budget.open(editingBudget.id)
    else budget.open("new", preset ? { set: { category: preset } } : undefined)
  }
  // Stay mounted while closing so the exit animation can play
  const closeSheet = () => budget.close({ clear: ["category"] })
  // Resolved from the URL: the plan being edited (the value lingers through
  // the close navigation so the exit animation keeps its data) and the
  // category preset for a fresh one. The preset uses the live value so a
  // leftover link can't preselect a category.
  const editing =
    statuses.find((s) => s.budget.id === budget.value)?.budget ??
    (totalStatus?.budget.id === budget.value ? totalStatus.budget : null)
  const presetCategoryId = budget.value === "new" ? category.raw : null
  const totalMode =
    (editing?.categoryId ?? presetCategoryId) === TOTAL_BUDGET_CATEGORY_ID

  const taken = useMemo(
    () => new Set(statuses.map((s) => s.budget.categoryId)),
    [statuses]
  )
  const lastMonthSpent = useMemo(
    () =>
      new Map(
        categoryTotals(prevTx.data, "expense").map((t) => [
          t.categoryId,
          t.total,
        ])
      ),
    [prevTx.data]
  )
  const unbudgeted = useMemo(
    () =>
      categoryTotals(monthTx.data, "expense").filter(
        (t) => !taken.has(t.categoryId)
      ),
    [monthTx.data, taken]
  )

  // Without an overall plan the summary falls back to the category totals.
  const categoryPlanned = statuses.reduce((sum, s) => sum + s.budget.limit, 0)
  const categorySpent = statuses.reduce((sum, s) => sum + s.spent, 0)
  const overCount = statuses.filter((s) => s.state === "over").length
  const overTotalWarning =
    totalStatus && categoryPlanned > totalStatus.budget.limit
      ? `Category budgets add up to more than your total — you are over-committed by the difference.`
      : null
  const canAdd = EXPENSE_CATEGORIES.some((c) => !taken.has(c.id))

  async function save(input: {
    categoryId: string
    limit: number
    effectiveFrom: string
  }) {
    try {
      await budgetActions.set(
        input.categoryId,
        input.effectiveFrom,
        input.limit
      )
      toast.success(editing ? "Budget updated" : "Budget created")
      closeSheet()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the budget")
    }
  }

  async function remove(b: BudgetDoc): Promise<boolean> {
    const name =
      b.categoryId === TOTAL_BUDGET_CATEGORY_ID
        ? "total"
        : (getCategory(b.categoryId)?.name ?? "this")
    const ok = await confirm({
      title: "Remove this budget?",
      description: `The ${name} limit that started in ${monthLabel(b.effectiveFrom)} will be removed. Months it governed fall back to the previous limit. Your spending stays in your history.`,
      confirmLabel: "Remove",
      destructive: true,
    })
    if (!ok) return false
    try {
      await budgetActions.remove(b.categoryId, b.effectiveFrom)
    } catch (e) {
      toast.error(
        e instanceof Error ? e.message : "Could not remove the budget"
      )
      return false
    }
    toast("Budget removed", {
      action: {
        label: "Undo",
        onClick: () =>
          void budgetActions
            .set(b.categoryId, b.effectiveFrom, b.limit)
            .catch((e: unknown) =>
              toast.error(e instanceof Error ? e.message : "Could not undo")
            ),
      },
    })
    return true
  }

  const subtitle =
    statuses.length > 0
      ? `${statuses.length} ${statuses.length === 1 ? "budget" : "budgets"} · ${monthLabel(month)}`
      : monthLabel(month)

  return (
    <div className="page-stack">
      <PageHeader
        title="Budgets"
        subtitle={subtitle}
        actions={
          <>
            <MonthPicker
              month={month}
              onChange={setMonth}
              maxAhead={maxAhead}
            />
            <Button
              className="max-md:hidden"
              onClick={() => openSheet(null, TOTAL_BUDGET_CATEGORY_ID)}
              disabled={totalStatus !== null}
            >
              <PiggyBank aria-hidden="true" />
              Set total
            </Button>
            <Button onClick={() => openSheet(null)} disabled={!canAdd}>
              <Plus aria-hidden="true" />
              New budget
            </Button>
          </>
        }
      />

      {error ? (
        <EmptyState
          icon={PiggyBank}
          title="Could not load budgets"
          description={error.message}
        />
      ) : isLoading ? (
        <div className="grid gap-6 lg:grid-cols-5" aria-busy="true">
          <Skeleton className="h-64 rounded-xl lg:col-span-3" />
          <Skeleton className="h-48 rounded-xl lg:col-span-2" />
        </div>
      ) : statuses.length === 0 && !totalStatus ? (
        <EmptyState
          icon={PiggyBank}
          title="No budgets yet"
          description={`Set a total monthly limit for ${monthLabel(month)}, or limits for the categories you want to keep an eye on. Budgets carry forward until you change them, so history stays honest.`}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button onClick={() => openSheet(null, TOTAL_BUDGET_CATEGORY_ID)}>
                <PiggyBank aria-hidden="true" />
                Set a total budget
              </Button>
              <Button variant="outline" onClick={() => openSheet(null)}>
                <Plus aria-hidden="true" />
                Budget a category
              </Button>
            </div>
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-5 lg:items-start">
          <BudgetSummary
            className="lg:col-span-2 lg:col-start-4 lg:row-start-1"
            total={totalStatus}
            fallbackPlanned={categoryPlanned}
            fallbackSpent={categorySpent}
            categoryPlanned={categoryPlanned}
            daysLeft={daysLeftInMonth(month, now)}
            overCount={overCount}
            warning={overTotalWarning}
            onSetTotal={() => openSheet(null, TOTAL_BUDGET_CATEGORY_ID)}
            onEditTotal={() => totalStatus && openSheet(totalStatus.budget)}
          />

          <section
            aria-label="Budgets"
            className="overflow-hidden rounded-xl border bg-card shadow-xs lg:col-span-3 lg:col-start-1 lg:row-span-2 lg:row-start-1"
          >
            {statuses.length > 0 ? (
              <ul className="divide-y">
                {statuses.map((status) => (
                  <li key={status.budget.id}>
                    <BudgetRow
                      status={status}
                      category={getCategory(status.budget.categoryId)}
                      onEdit={() => openSheet(status.budget)}
                      onRemove={() => void remove(status.budget)}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="border-b border-dashed px-5 py-8 text-center text-sm text-muted-foreground">
                No category budgets for {monthLabel(month)}. Your total budget
                is watching the whole month.
              </p>
            )}
            {canAdd ? (
              <button
                type="button"
                onClick={() => openSheet(null)}
                className="flex min-h-14 w-full touch-manipulation items-center justify-center gap-2 border-t text-base font-medium text-primary transition-colors select-none hover:bg-muted/50 active:bg-muted md:hidden"
              >
                <Plus className="size-5" aria-hidden="true" />
                New budget
              </button>
            ) : null}
          </section>

          <UnbudgetedSpending
            className="lg:col-span-2 lg:col-start-4 lg:row-start-2"
            rows={unbudgeted}
            onSetBudget={(categoryId) => {
              if (getCategory(categoryId)) openSheet(null, categoryId)
            }}
          />
        </div>
      )}

      <BudgetSheet
        key={budget.session}
        open={budget.isOpen}
        onOpenChange={(o) => !o && closeSheet()}
        month={month}
        maxAhead={maxAhead}
        totalMode={totalMode}
        editing={editing}
        presetCategoryId={presetCategoryId}
        categories={[...EXPENSE_CATEGORIES]}
        takenCategoryIds={taken}
        lastMonthSpent={lastMonthSpent}
        onSave={save}
        onRemove={async () => {
          if (editing && (await remove(editing))) closeSheet()
        }}
      />
    </div>
  )
}
