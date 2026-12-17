"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { CircleCheck, HandCoins, SkipForward } from "lucide-react"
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
import { useRxQuery, type BillDoc, type BillSettlementDoc } from "@/lib/db"
import { billStatus, dayKey, formatMoney, ordinal } from "@/lib/domain"

/**
 * The drawer a bill reminder opens: what is due and how to deal with it.
 * Mounted once by the app shell, so a notification tap lands here from any
 * screen via ?due=<billId>. "Mark as paid" opens the prefilled quick-create
 * over this drawer — the drawer stays underneath and, once the entry is
 * created and the cycle settles, flips to a payment-done state with a single
 * Okay. "Skip for this month" settles the cycle without recording anything.
 *
 * When a push arrives while the app is open and visible, the service worker
 * skips the system notification and posts a message instead; this component
 * listens for it and opens the drawer in place.
 */
export function BillDueSheet() {
  const due = useModalParam("due")
  const quickEntry = useQuickEntryParams()
  const billActions = useBillActions()

  // The modal param object is recreated per render; the worker-message
  // listener reads it through a ref so it subscribes exactly once. (Ref
  // mutation happens in an effect — never during render.)
  const dueRef = useRef(due)
  useEffect(() => {
    dueRef.current = due
  }, [due])

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.serviceWorker) return
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; billId?: string } | null
      if (data?.type === "bill-reminder" && data.billId) {
        dueRef.current.open(data.billId)
      }
    }
    navigator.serviceWorker.addEventListener("message", onMessage)
    return () => {
      navigator.serviceWorker.removeEventListener("message", onMessage)
    }
  }, [])

  const { data, isLoading } = useRxQuery<BillDoc>(
    useCallback(
      (db) => (due.value ? db.bills.findOne(due.value) : null),
      [due.value]
    )
  )
  const settlementsQuery = useRxQuery<BillSettlementDoc>(
    useCallback(
      (db) =>
        due.value
          ? db.billSettlements.find({ selector: { billId: due.value } })
          : null,
      [due.value]
    )
  )
  const bill = due.value ? (data[0] ?? null) : null
  const status = bill
    ? billStatus(
        bill,
        dayKey(new Date()),
        new Set(settlementsQuery.data.map((s) => s.month))
      )
    : null

  // The cycle this drawer is talking about, keyed to the drawer session so a
  // reopen always starts fresh. It freezes while settled: paying (or the
  // quick-create settling) moves `status.next` to the next month, but the
  // drawer keeps talking about the cycle it opened for and flips to its
  // payment-done state.
  const [shownPeriod, setShownPeriod] = useState<{
    session: number
    billId: string
    month: string
  } | null>(null)
  const openMonth =
    bill && status?.next && !status.settled ? status.next.month : null
  // Render-phase bookkeeping: one cycle per drawer session (adjusting state
  // during render is the React-sanctioned derived-state pattern).
  let effectiveShown = shownPeriod
  if (shownPeriod?.session !== due.session) {
    // New drawer session: forget the previous cycle until the data names one.
    effectiveShown = null
    if (bill && openMonth) {
      setShownPeriod({
        session: due.session,
        billId: bill.id,
        month: openMonth,
      })
    }
  }
  const paid =
    bill !== null &&
    effectiveShown !== null &&
    effectiveShown.billId === bill.id &&
    settlementsQuery.data.some(
      (s) => s.billId === bill.id && s.month === effectiveShown.month
    )

  const markAsPaid = () => {
    if (!bill) return
    // The drawer stays open underneath; the quick-create runs on top. Once
    // it settles the cycle, the drawer flips to its payment-done state.
    quickEntry.openAdd("expense", { set: { pay: bill.id } })
  }

  /** Skip: settles the cycle without recording an expense. */
  const skipForThisMonth = async () => {
    if (!bill || !status?.next) return
    // Close first — settling would flip the drawer into its payment-done
    // state, and a skip deserves a toast, not a celebration.
    due.close()
    try {
      await billActions.settle(bill.id, status.next.month, { skipped: true })
      toast("Skipped. No expense recorded for this cycle")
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

  // A reminder can outlive its bill (deleted after the cron queued the
  // push) — say so instead of showing a hollow drawer.
  const missing = !isLoading && !bill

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
            {isLoading
              ? "Loading…"
              : missing
                ? "This bill no longer exists."
                : paid
                  ? "Payment recorded"
                  : stateLine}
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        {bill && paid ? (
          <ResponsiveDialogBody>
            <div className="flex items-center gap-3 py-1">
              <CircleCheck
                aria-hidden="true"
                className="size-9 shrink-0 text-primary"
                strokeWidth={1.75}
              />
              <div className="min-w-0">
                <p className="text-sm font-medium">Your payment is done 🎉</p>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {formatMoney(bill.amount)} settled. Reminders stay quiet until
                  this cycle is over.
                </p>
              </div>
            </div>
          </ResponsiveDialogBody>
        ) : bill ? (
          <ResponsiveDialogBody>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm text-muted-foreground">
                {ordinal(bill.dueDay)} of every month
              </span>
              <span className="tnum text-2xl font-semibold">
                {formatMoney(bill.amount)}
              </span>
            </div>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Paying prefills the amount and category. Pick the account there,
              and this cycle is marked settled.
            </p>
          </ResponsiveDialogBody>
        ) : null}

        <ResponsiveDialogFooter className="flex-col gap-2 sm:flex-col">
          {bill && paid ? (
            <Button
              className="h-12 w-full rounded-xl text-base font-semibold"
              onClick={() => due.close()}
            >
              Okay
            </Button>
          ) : (
            <>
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
            </>
          )}
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
