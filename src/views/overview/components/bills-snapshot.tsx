import Link from "next/link"
import { BellRing, ChevronRight } from "lucide-react"

import { formatMoney, type BillStatus } from "@/lib/domain"
import { ROUTES } from "@/lib/routes"
import { cn } from "@/lib/utils"

import { dueLabel } from "@/views/bills/utils"

interface BillRow {
  bill: { id: string; name: string; amount: number }
  status: BillStatus
}

interface BillsSnapshotProps {
  className?: string
  /** The next unsettled occurrences, soonest first. */
  rows: BillRow[]
}

/** Home's eye on the recurring payments: what is due and when. */
export function BillsSnapshot({ className, rows }: BillsSnapshotProps) {
  if (rows.length === 0) return null

  return (
    <section
      aria-label="Upcoming bills"
      className={cn(
        "overflow-hidden rounded-xl border bg-card shadow-xs",
        className
      )}
    >
      <header className="flex items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight">
          <BellRing
            className="size-4 text-muted-foreground"
            aria-hidden="true"
          />
          Upcoming bills
        </h2>
        <Link
          href={ROUTES.bills}
          className="inline-flex items-center gap-0.5 rounded-md text-xs font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          All bills
          <ChevronRight className="size-3.5" aria-hidden="true" />
        </Link>
      </header>
      <ul className="divide-y">
        {rows.map(({ bill, status }) => {
          const overdue = status.state === "overdue"
          const dueToday = status.state === "due"
          return (
            <li key={bill.id}>
              <Link
                href={ROUTES.bills}
                className="flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-medium">
                    {bill.name}
                  </span>
                  <span
                    className={cn(
                      "block text-sm",
                      overdue || dueToday
                        ? overdue
                          ? "text-expense"
                          : "text-warning"
                        : "text-muted-foreground"
                    )}
                  >
                    {dueLabel(status)}
                  </span>
                </span>
                <span className="tnum shrink-0 text-base font-semibold">
                  {formatMoney(bill.amount)}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
