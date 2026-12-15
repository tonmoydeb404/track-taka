"use client"

import { PiggyBank, TriangleAlert } from "lucide-react"

import { BudgetBar } from "@/components/common/budget-bar"
import { formatMoney, type BudgetStatus } from "@/lib/domain"
import { cn } from "@/lib/utils"

interface BudgetSummaryProps {
  /** The overall plan's progress, when one governs the month. */
  total: BudgetStatus | null
  /** Without an overall plan, the summary shows the category totals. */
  fallbackPlanned: number
  fallbackSpent: number
  /** Sum of the category limits, to compare against the overall plan. */
  categoryPlanned: number
  /** Days left in the month, today included; null when not the current month. */
  daysLeft: number | null
  overCount: number
  /** Shown when category budgets over-commit the overall plan. */
  warning: string | null
  onSetTotal: () => void
  onEditTotal: () => void
  className?: string
}

/** The month's whole plan at a glance: what's left, how much is used, and the daily pace. */
export function BudgetSummary({
  total,
  fallbackPlanned,
  fallbackSpent,
  categoryPlanned,
  daysLeft,
  overCount,
  warning,
  onSetTotal,
  onEditTotal,
  className,
}: BudgetSummaryProps) {
  const planned = total ? total.budget.limit : fallbackPlanned
  const spent = total ? total.spent : fallbackSpent
  const left = planned - spent
  const over = left < 0
  const overCategories = overCount > 0 && total !== null

  let pace: string | null = null
  if (overCategories) {
    pace = `${overCount} ${overCount === 1 ? "budget is" : "budgets are"} over the limit`
  } else if (over) {
    pace = "Over budget"
  } else if (daysLeft !== null && daysLeft > 0) {
    const perDay = formatMoney(Math.floor(left / daysLeft))
    pace =
      daysLeft === 1
        ? `${perDay} to spend today`
        : `About ${perDay} a day for the last ${daysLeft} days`
  }

  return (
    <section
      aria-label="Budget summary"
      className={cn(
        "rounded-xl border bg-card p-5 shadow-xs sm:p-6",
        className
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {total ? "Left of total budget" : "Left to spend"}
        </p>
        {total ? (
          <button
            type="button"
            onClick={onEditTotal}
            className="rounded-md text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Edit
          </button>
        ) : (
          <button
            type="button"
            onClick={onSetTotal}
            className="inline-flex items-center gap-1.5 rounded-md text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <PiggyBank className="size-4" aria-hidden="true" />
            Set total
          </button>
        )}
      </div>
      <p
        className={cn(
          "tnum mt-1 text-3xl font-bold tracking-tight",
          over && "text-expense"
        )}
      >
        {formatMoney(Math.abs(left))}
      </p>

      <BudgetBar
        className="mt-4 h-2.5"
        spent={spent}
        limit={planned}
        label="Share of the plan spent"
      />
      <p className="tnum mt-2 text-sm text-muted-foreground">
        {formatMoney(spent)} of{" "}
        {total ? (
          formatMoney(total.budget.limit)
        ) : (
          <span>
            {formatMoney(fallbackPlanned)} planned
            <span className="text-foreground/60"> in categories</span>
          </span>
        )}
      </p>

      {warning ? (
        <p
          className="mt-4 flex items-start gap-2 rounded-lg bg-warning/10 px-3 py-2.5 text-sm text-warning"
          role="status"
        >
          <TriangleAlert
            className="mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          <span>
            {warning} Categories: {formatMoney(categoryPlanned)} vs total{" "}
            {formatMoney(planned)}.
          </span>
        </p>
      ) : null}

      {pace ? (
        <p
          className={cn(
            "mt-4 rounded-lg bg-muted px-3 py-2.5 text-sm",
            over && "bg-expense/10 text-expense"
          )}
        >
          {pace}
        </p>
      ) : null}
    </section>
  )
}
