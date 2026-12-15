"use client"

import { useCallback } from "react"
import { HandCoins, SkipForward } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog"
import { useBillActions, useModalParam, useQuickEntryParams } from "@/hooks"
import { useRxQuery, type BillDoc } from "@/lib/db"
import { billStatus, dayKey, formatMoney } from "@/lib/domain"

/**
 * The drawer a bill reminder opens: what is due and how to deal with it.
 * Mounted once by the app shell, so a notification tap lands here from any
 * screen via ?due=<billId>. "Mark as paid" opens the prefilled quick-create
 * (create it, or skip); "Skip for this month" settles the cycle without
 * recording anything. The notification's own "Remind me tomorrow" button
 * never opens this drawer at all — it just snoozes.
 */
export function BillDueSheet() {
  const due = useModalParam("due")
  const quickEntry = useQuickEntryParams()
  const billActions = useBillActions()

  const { data, isLoading } = useRxQuery<BillDoc>(
    useCallback(
      (db) => (due.value ? db.bills.findOne(due.value) : null),
      [due.value]
    )
  )
  const bill = due.value ? (data[0] ?? null) : null
  const status = bill ? billStatus(bill, dayKey(new Date())) : null

  const markAsPaid = () => {
    if (!bill) return
    due.close()
    quickEntry.openAdd("expense", { set: { pay: bill.id } })
  }

  /** Skip: settles the cycle without recording an expense. */
  const skipForThisMonth = async () => {
    if (!bill || !status?.next) return
    try {
      await billActions.settle(bill.id, status.next.month, status.next.dueDay)
      toast("Skipped — no expense recorded for this cycle")
      due.close()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not skip")
    }
  }

  const stateLine = status
    ? status.state === "overdue"
      ? `${-status.daysUntil} day${status.daysUntil === -1 ? "" : "s"} overdue`
      : status.state === "due"
        ? "Due today"
        : status.next
          ? `Due on ${status.next.dayKey}`
          : "Already settled"
    : ""

  return (
    <ResponsiveDialog
      open={due.isOpen}
      onOpenChange={(open) => !open && due.close()}
    >
      <ResponsiveDialogContent
        dialogClassName="sm:max-w-md"
        sheetClassName="sm:max-w-md"
      >
        <ResponsiveDialogHeader className="border-b">
          <ResponsiveDialogTitle className="text-base">
            {bill?.name ?? "Bill reminder"}
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            {isLoading ? "Loading…" : stateLine}
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        {bill ? (
          <ResponsiveDialogBody>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm text-muted-foreground">
                {bill.dueDays.join(" & ")} of every month
              </span>
              <span className="tnum text-2xl font-semibold">
                {formatMoney(bill.amount)}
              </span>
            </div>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Paying records the expense from your saved category and account,
              and marks this cycle settled.
            </p>
          </ResponsiveDialogBody>
        ) : null}

        <ResponsiveDialogFooter className="flex-col gap-2 sm:flex-col">
          <Button
            className="h-12 w-full rounded-xl text-base font-semibold"
            onClick={markAsPaid}
            disabled={!bill}
          >
            <HandCoins aria-hidden="true" />
            Mark as paid
          </Button>
          <Button
            variant="ghost"
            className="w-full text-muted-foreground"
            onClick={() => void skipForThisMonth()}
            disabled={!bill || !status?.next}
          >
            <SkipForward aria-hidden="true" />
            Skip for this month
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
