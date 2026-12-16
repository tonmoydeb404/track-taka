import {
  ArrowLeftRight,
  BellRing,
  ChartColumn,
  House,
  NotebookPen,
  PiggyBank,
  Settings2,
  Wallet,
} from "lucide-react"

import type { View } from "@/lib/routes"

export interface NavItem {
  view: View
  label: string
  icon: typeof House
}

const OVERVIEW: NavItem = { view: "overview", label: "Overview", icon: House }
const TRANSACTIONS: NavItem = {
  view: "transactions",
  label: "Transactions",
  icon: ArrowLeftRight,
}
const NOTE: NavItem = { view: "notes", label: "Khata", icon: NotebookPen }
const BUDGETS: NavItem = { view: "budgets", label: "Budgets", icon: PiggyBank }
const BILLS: NavItem = { view: "bills", label: "Bills", icon: BellRing }
const ANALYTICS: NavItem = {
  view: "analytics",
  label: "Analytics",
  icon: ChartColumn,
}
const ACCOUNTS: NavItem = { view: "accounts", label: "Accounts", icon: Wallet }
export const SETTINGS: NavItem = {
  view: "settings",
  label: "Settings",
  icon: Settings2,
}

/** Desktop rail: daily use first, then upkeep. Settings is pinned separately. */
export const NAV_GROUPS: NavItem[][] = [
  [OVERVIEW, TRANSACTIONS, NOTE, BUDGETS, ANALYTICS],
  [ACCOUNTS, BILLS],
]

/** Mobile dock: only three tabs (plus More), so each has room to breathe
 * beside the Add button. Accounts and Budgets stay reachable from More and
 * from their summaries on Home. */
export const MOBILE_TABS: NavItem[] = [
  { ...OVERVIEW, label: "Home" },
  { ...TRANSACTIONS, label: "History" },
  BILLS,
]

/** Everything else lives behind "More" on mobile. */
export const MORE_ITEMS: NavItem[] = [
  ACCOUNTS,
  BUDGETS,
  NOTE,
  ANALYTICS,
  SETTINGS,
]
