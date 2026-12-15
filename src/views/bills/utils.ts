import {
  CircleCheck,
  CircleX,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react"

import { friendlyDay, type BillStatus } from "@/lib/domain"

export type { BillStatus }

/** Icon + text per bill state so state is never conveyed by color alone. */
export const BILL_STATE_META: Record<
  BillStatus["state"],
  { Icon: LucideIcon; className: string }
> = {
  upcoming: { Icon: CircleCheck, className: "text-muted-foreground" },
  due: { Icon: TriangleAlert, className: "text-warning" },
  overdue: { Icon: CircleX, className: "text-expense" },
}

/**
 * One line about the next occurrence: "Due today", "In 3 days · Jan 5",
 * "4 days overdue", or the settled note.
 */
export function dueLabel(status: BillStatus): string {
  if (status.settled || !status.next) return "All settled"
  if (status.state === "overdue") {
    return `${-status.daysUntil} day${status.daysUntil === -1 ? "" : "s"} overdue`
  }
  if (status.state === "due") return "Due today"
  return `In ${status.daysUntil} day${status.daysUntil === 1 ? "" : "s"} · ${friendlyDay(`${status.next.dayKey}T12:00:00`)}`
}

/** The day-of-month suffix used in the bill list: 1st, 22nd. */
export function ordinal(day: number): string {
  const mod10 = day % 10
  const mod100 = day % 100
  if (mod10 === 1 && mod100 !== 11) return `${day}st`
  if (mod10 === 2 && mod100 !== 12) return `${day}nd`
  if (mod10 === 3 && mod100 !== 13) return `${day}rd`
  return `${day}th`
}
