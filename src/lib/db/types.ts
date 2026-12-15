// Track Taka: RxDB document types.
// Plain JSON only (ISO strings, integer paisa) so documents replicate cleanly
// to any backend later. `_deleted` and revision fields are managed by RxDB.

export type TransactionType = "expense" | "income" | "transfer"

/** "person" is a receivable account: money someone is holding for the user. */
export type AccountType = "cash" | "mobile" | "bank" | "card" | "person"

export type AccountDoc = {
  id: string
  name: string
  type: AccountType
  color: string
  /** Provider logo id (see PROVIDER_ICONS); null = the generic type icon. */
  icon: string | null
  /** Integer paisa. */
  openingBalance: number
  archived: boolean
  createdAt: string
  updatedAt: string
}

/**
 * A recurring payment (the TV bill, the rent). Monthly on one or more days;
 * reminders arrive daily from `remindDaysBefore` days out until the period
 * is settled or snoozed.
 */
export type BillDoc = {
  id: string
  name: string
  /** Integer paisa, the usual amount the transaction is prefilled with. */
  amount: number
  categoryId: string
  accountId: string
  /** Days of the month it falls due (1–31, clamped to short months). */
  dueDays: number[]
  /** Remind daily starting this many days before each due day. */
  remindDaysBefore: number
  active: boolean
  /** Settled period keys ('YYYY-MM:DD'), newest last, pruned over time. */
  paidPeriods: string[]
  /** Day key ('YYYY-MM-DD') reminders resume after; null = not snoozed. */
  snoozedUntil: string | null
  createdAt: string
  updatedAt: string
}

export type TransactionDoc = {
  id: string
  type: TransactionType
  /** Integer paisa, always > 0. */
  amount: number
  /** Static category id; null for transfers. */
  categoryId: string | null
  accountId: string
  /** Destination account; set only for transfers. */
  toAccountId: string | null
  /** Set on an expense that records a transfer's charge: the transfer's id. */
  feeForId: string | null
  description: string
  /** ISO timestamp of when the transaction happened. */
  date: string
  createdAt: string
  updatedAt: string
}

export type BudgetDoc = {
  /** Derived by RxDB: `${categoryId}|${effectiveFrom}`. */
  id: string
  /** Expense category id, or TOTAL_BUDGET_CATEGORY_ID for the overall plan. */
  categoryId: string
  /** First month ('YYYY-MM') the limit applies to; later months inherit it. */
  effectiveFrom: string
  /** Integer paisa. */
  limit: number
  updatedAt: string
}

export type NoteDoc = {
  id: string
  /** Free text — the item, or anything worth writing down. */
  note: string
  /** The amount exactly as typed ("120+80*2"); "" means not priced yet. */
  amount: string
  createdAt: string
  updatedAt: string
}

export type DateFormat = "dd MMM yyyy" | "dd/MM/yyyy" | "MMM dd, yyyy"
export type WeekStart = "saturday" | "sunday" | "monday"
export type ThemeMode = "light" | "dark" | "system"

export type SettingsDoc = {
  /** Always "main". */
  id: string
  dateFormat: DateFormat
  weekStart: WeekStart
  theme: ThemeMode
  lastBackupAt: string | null
  /** ISO timestamp of when the first-run onboarding dialog was completed. */
  onboardedAt: string | null
  schemaVersion: number
  updatedAt: string
}

export const SETTINGS_ID = "main"

export const DEFAULT_SETTINGS: SettingsDoc = {
  id: SETTINGS_ID,
  dateFormat: "dd MMM yyyy",
  weekStart: "saturday",
  theme: "system",
  lastBackupAt: null,
  onboardedAt: null,
  schemaVersion: 1,
  updatedAt: new Date(0).toISOString(),
}
