"use client"

import { useMemo } from "react"
import { BellRing, Plus } from "lucide-react"
import { toast } from "sonner"

import { useConfirm } from "@/components/common/confirm-dialog"
import { EmptyState } from "@/components/common/empty-state"
import { PageHeader } from "@/components/common/page-header"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  useBillActions,
  useBillStatuses,
  useBills,
  useModalParam,
  useTransactionActions,
} from "@/hooks"
import { dayKey, type BillStatus } from "@/lib/domain"
import { queueBillReminderTest } from "@/lib/push"

import { BillRow } from "./components/bill-row"
import { BillSheet } from "./components/bill-sheet"
import { RemindersCard } from "./components/reminders-card"

/** The bill sheet's modal param: ?bill=new creates, ?bill=<id> edits. */
function useBillModal() {
  return useModalParam("bill")
}

/**
 * Recurring bills: the monthly payments worth a reminder — a ledger of each
 * bill with its next occurrence. Notifications tap into the flow through the
 * due drawer mounted by the app shell.
 */
export function BillsPage() {
  const todayKey = dayKey(new Date())
  const { statuses, isLoading, error } = useBillStatuses(todayKey)
  const billsQuery = useBills()
  const billActions = useBillActions()
  const { create } = useTransactionActions()
  const confirm = useConfirm()

  // The sheet lives in the URL: ?bill=new creates, ?bill=<id> edits.
  const modal = useBillModal()
  const editing = useMemo(
    () => billsQuery.data.find((b) => b.id === modal.value) ?? null,
    [billsQuery.data, modal.value]
  )

  const active = statuses
  const paused = billsQuery.data.filter((b) => !b.active)
  const settledCount = statuses.filter((s) => s.status.settled).length

  async function save(draft: {
    name: string
    amount: number
    categoryId: string
    accountId: string
    dueDays: number[]
    remindDaysBefore: number
  }) {
    try {
      if (editing) {
        await billActions.update(editing.id, draft)
        toast.success("Bill updated")
      } else {
        await billActions.create(draft)
        toast.success("Bill added — it will remind you before the due day")
      }
      modal.close()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the bill")
    }
  }

  /** Mark paid + record the expense from the bill's own defaults. */
  async function settle(
    bill: (typeof statuses)[number]["bill"],
    status: BillStatus
  ) {
    if (!status.next) return
    try {
      await create({
        type: "expense",
        amount: bill.amount,
        categoryId: bill.categoryId,
        accountId: bill.accountId,
        toAccountId: null,
        description: bill.name,
        date: new Date().toISOString(),
      })
      await billActions.settle(bill.id, status.next.month, status.next.dueDay)
      toast.success(`${bill.name} recorded — see you next month`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not mark it paid")
    }
  }

  async function snooze(bill: (typeof statuses)[number]["bill"]) {
    try {
      await billActions.snooze(bill.id)
      toast("Snoozed — reminders resume tomorrow")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not snooze")
    }
  }

  async function remove(bill: (typeof statuses)[number]["bill"]) {
    const ok = await confirm({
      title: "Delete this bill?",
      description: `“${bill.name}” will stop reminding. Recorded transactions stay.`,
      confirmLabel: "Delete",
      destructive: true,
    })
    if (!ok) return
    try {
      await billActions.remove(bill.id)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not delete the bill")
    }
  }

  async function pauseToggle(bill: (typeof statuses)[number]["bill"]) {
    try {
      await billActions.setActive(bill.id, !bill.active)
      toast.success(`“${bill.name}” ${bill.active ? "paused" : "resumed"}`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update the bill")
    }
  }

  const renderRow = (entry: {
    bill: (typeof statuses)[number]["bill"]
    status: BillStatus
  }) => (
    <BillRow
      key={entry.bill.id}
      bill={entry.bill}
      status={entry.status}
      onEdit={() => modal.open(entry.bill.id)}
      onSettle={() => void settle(entry.bill, entry.status)}
      onSnooze={() => void snooze(entry.bill)}
      onPauseToggle={() => void pauseToggle(entry.bill)}
      onDelete={() => void remove(entry.bill)}
      onTest={() =>
        void queueBillReminderTest(entry.bill.id)
          .then(() =>
            toast("Queued — the notification arrives within a minute")
          )
          .catch((e: unknown) =>
            toast.error(
              e instanceof Error ? e.message : "Could not queue the test"
            )
          )
      }
    />
  )

  const overdue = active.filter((e) => e.status.state === "overdue")
  const due = active.filter((e) => e.status.state === "due")
  const upcoming = active.filter((e) => e.status.state === "upcoming")

  return (
    <div className="page-stack">
      <PageHeader
        title="Bills"
        subtitle={
          active.length > 0
            ? `${active.length} active · ${settledCount} settled this cycle`
            : "Recurring payments"
        }
        actions={
          <Button onClick={() => modal.open("new")}>
            <Plus aria-hidden="true" />
            New bill
          </Button>
        }
      />

      {error ? (
        <EmptyState
          icon={BellRing}
          title="Could not load bills"
          description={error.message}
        />
      ) : isLoading ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      ) : active.length === 0 && paused.length === 0 ? (
        <EmptyState
          icon={BellRing}
          title="No recurring bills yet"
          description="Rent, subscriptions, the TV bill — add anything you pay every month and Track Taka will remind you before it is due."
          action={
            <Button onClick={() => modal.open("new")}>
              <Plus aria-hidden="true" />
              Add your first bill
            </Button>
          }
        />
      ) : (
        <>
          {overdue.length > 0 ? (
            <section
              aria-label="Overdue"
              className="overflow-hidden rounded-xl border bg-card shadow-xs"
            >
              <h2 className="border-b bg-expense/5 px-4 py-2.5 text-sm font-medium text-expense">
                Overdue
              </h2>
              <div className="divide-y">{overdue.map(renderRow)}</div>
            </section>
          ) : null}

          {due.length > 0 ? (
            <section
              aria-label="Due today"
              className="overflow-hidden rounded-xl border bg-card shadow-xs"
            >
              <h2 className="border-b bg-warning/5 px-4 py-2.5 text-sm font-medium text-warning">
                Due today
              </h2>
              <div className="divide-y">{due.map(renderRow)}</div>
            </section>
          ) : null}

          {upcoming.length > 0 ? (
            <section
              aria-label="Upcoming"
              className="overflow-hidden rounded-xl border bg-card shadow-xs"
            >
              <h2 className="border-b px-4 py-2.5 text-sm font-medium text-muted-foreground">
                Upcoming
              </h2>
              <div className="divide-y">{upcoming.map(renderRow)}</div>
            </section>
          ) : null}

          <RemindersCard />

          {paused.length > 0 ? (
            <section
              aria-label="Paused"
              className="overflow-hidden rounded-xl border bg-card shadow-xs"
            >
              <h2 className="border-b px-4 py-2.5 text-sm font-medium text-muted-foreground">
                Paused
              </h2>
              <div className="divide-y">
                {paused.map((bill) => (
                  <BillRow
                    key={bill.id}
                    bill={bill}
                    status={{
                      next: null,
                      daysUntil: Infinity,
                      settled: true,
                      state: "upcoming",
                      isReminderDay: false,
                    }}
                    onEdit={() => modal.open(bill.id)}
                    onSettle={() => {}}
                    onSnooze={() => {}}
                    onPauseToggle={() => void pauseToggle(bill)}
                    onDelete={() => void remove(bill)}
                  />
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}

      <BillSheet
        key={`${modal.session}-${editing?.id ?? "new"}`}
        open={modal.isOpen}
        onOpenChange={(open) => !open && modal.close()}
        editing={editing}
        onSave={save}
        onRemove={async () => {
          if (editing) await remove(editing)
        }}
        onPauseToggle={async () => {
          if (editing) await pauseToggle(editing)
        }}
      />
    </div>
  )
}
