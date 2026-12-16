"use client"

import {
  HandCoins,
  Hourglass,
  MoreVertical,
  Pause,
  Play,
  Trash2,
} from "lucide-react"

import { CategoryIcon } from "@/components/common/category-icon"
import { SwipeActions } from "@/components/common/swipe-actions"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useIsMobile } from "@/hooks"
import type { BillDoc } from "@/lib/db"
import { formatMoney, type BillStatus } from "@/lib/domain"
import { cn } from "@/lib/utils"

import { BILL_STATE_META, dueLabel, ordinal } from "../utils"

interface BillRowProps {
  bill: BillDoc
  status: BillStatus
  onEdit: () => void
  onSettle: () => void
  onSnooze: () => void
  onPauseToggle: () => void
  onDelete: () => void
  className?: string
}

/** One bill: mark, name, cadence line and a status line. Tap to edit. */
export function BillRow({
  bill,
  status,
  onEdit,
  onSettle,
  onSnooze,
  onPauseToggle,
  onDelete,
  className,
}: BillRowProps) {
  const isMobile = useIsMobile()
  const { Icon, className: tone } = BILL_STATE_META[status.state]
  const cadence = bill.dueDays.map(ordinal).join(" & ") + " monthly"

  const row = (
    <div
      className={cn(
        "group relative flex items-center gap-1 px-2 py-3 transition-colors sm:gap-3 sm:px-3",
        className
      )}
    >
      <button
        type="button"
        onClick={onEdit}
        className="flex min-h-14 min-w-0 flex-1 touch-manipulation items-center gap-3 rounded-lg text-left transition-colors select-none hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring active:bg-muted"
        aria-label={`${bill.name}, ${formatMoney(bill.amount)} monthly, ${dueLabel(status)}. Edit`}
      >
        <CategoryIcon
          icon={
            // The bills category mark keeps rows readable; the bill is the
            // subject, not an account, so no provider logo here.
            "receipt"
          }
          className="size-9"
          size={16}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base leading-snug font-medium">
            {bill.name}
            {bill.active ? null : (
              <span className="ml-2 inline-flex translate-y-[-1px] items-center rounded-full bg-muted px-2 py-0.5 align-middle text-[11px] font-medium text-muted-foreground">
                paused
              </span>
            )}
          </span>
          <span className="block truncate text-sm text-muted-foreground">
            {formatMoney(bill.amount)} · {cadence}
          </span>
        </span>
        <span
          className={cn(
            "tnum flex shrink-0 flex-col items-end text-sm font-semibold",
            tone
          )}
        >
          <span className="flex items-center gap-1.5">
            {status.state !== "upcoming" ? (
              <Icon className="size-4" aria-hidden="true" />
            ) : null}
            {dueLabel(status)}
          </span>
          {status.settled ? null : (
            <span className="text-xs font-normal text-muted-foreground">
              {status.next
                ? `${ordinal(status.next.effectiveDay)} of ${status.next.month}`
                : ""}
            </span>
          )}
        </span>
      </button>

      {/* Quick action on the card itself — the one thing this row is for
          while it is unsettled. Opens the prefilled quick-create, which
          settles the cycle on save. */}
      {!status.settled ? (
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0 text-income"
          aria-label={`Mark ${bill.name} paid and record`}
          onClick={onSettle}
        >
          <HandCoins aria-hidden="true" />
        </Button>
      ) : null}

      {isMobile ? null : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="mr-1 shrink-0 text-muted-foreground"
              aria-label={`Actions for ${bill.name}`}
            >
              <MoreVertical aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {!status.settled ? (
              <DropdownMenuItem onSelect={onSettle}>
                <HandCoins aria-hidden="true" />
                Mark paid &amp; record
              </DropdownMenuItem>
            ) : null}
            {!status.settled ? (
              <DropdownMenuItem onSelect={onSnooze}>
                <Hourglass aria-hidden="true" />
                Remind me tomorrow
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={onPauseToggle}>
              {bill.active ? (
                <>
                  <Pause aria-hidden="true" />
                  Pause
                </>
              ) : (
                <>
                  <Play aria-hidden="true" />
                  Resume
                </>
              )}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={onDelete}>
              <Trash2 aria-hidden="true" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )

  if (!isMobile) return row

  // Touch: the same drag pattern as the transactions list — swipe left for
  // every action, so the ⋯ menu is not needed on phones.
  const actions = !bill.active
    ? [
        {
          label: "Resume",
          icon: Play,
          onSelect: onPauseToggle,
          className: "bg-primary text-primary-foreground",
        },
        {
          label: "Delete",
          icon: Trash2,
          onSelect: onDelete,
          className: "bg-destructive text-white",
        },
      ]
    : [
        ...(status.settled
          ? []
          : [
              {
                label: "Mark paid",
                icon: HandCoins,
                onSelect: onSettle,
                className: "bg-primary text-primary-foreground",
              },
              {
                label: "Remind tomorrow",
                icon: Hourglass,
                onSelect: onSnooze,
                className: "bg-secondary text-secondary-foreground",
              },
            ]),
        {
          label: "Pause",
          icon: Pause,
          onSelect: onPauseToggle,
          className: "bg-muted text-foreground",
        },
        {
          label: "Delete",
          icon: Trash2,
          onSelect: onDelete,
          className: "bg-destructive text-white",
        },
      ]

  return <SwipeActions actions={actions}>{row}</SwipeActions>
}
