import type {
  AccountDoc,
  BillDoc,
  BillSettlementDoc,
  BudgetDoc,
  NoteDoc,
  SettingsDoc,
  TransactionDoc,
} from "@/lib/db"

export const BACKUP_APP = "track-taka"
export const BACKUP_VERSION = 1

export type BackupFile = {
  app: typeof BACKUP_APP
  version: typeof BACKUP_VERSION
  exportedAt: string
  accounts: AccountDoc[]
  transactions: TransactionDoc[]
  budgets: BudgetDoc[]
  bills?: BillDoc[]
  /** One row per settled bill cycle. Optional: backups made before the
   * bills-rework lack them. */
  billSettlements?: BillSettlementDoc[]
  /** Khata paper rows. Optional: backups made before the khata lack them. */
  notes?: NoteDoc[]
  settings: SettingsDoc[]
}

export type ParsedBackup = Pick<
  BackupFile,
  "accounts" | "transactions" | "budgets"
> & {
  bills: BillDoc[]
  billSettlements: BillSettlementDoc[]
  notes: NoteDoc[]
}

type Row = Record<string, unknown>

const isRow = (v: unknown): v is Row =>
  typeof v === "object" && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === "string" && v !== ""
const isInt = (v: unknown): v is number => Number.isInteger(v)
const isDueDay = (v: unknown): v is number =>
  isInt(v) && (v as number) >= 1 && (v as number) <= 31

function list(file: Row, key: string): Row[] {
  const value = file[key]
  if (!Array.isArray(value)) {
    throw new Error(`This backup is missing its "${key}" list.`)
  }
  value.forEach((row, i) => {
    if (!isRow(row)) throw new Error(`"${key}" entry ${i + 1} isn't valid.`)
  })
  return value as Row[]
}

function check(ok: boolean, key: string, i: number): void {
  if (!ok) throw new Error(`"${key}" entry ${i + 1} has missing or bad fields.`)
}

/** Validates a parsed JSON value; throws an Error with a user-safe message. */
export function parseBackup(raw: unknown): ParsedBackup {
  if (!isRow(raw) || raw.app !== BACKUP_APP) {
    throw new Error("This isn't a Track Taka backup file.")
  }
  if (raw.version !== BACKUP_VERSION) {
    throw new Error(
      "This backup was made by a different version of Track Taka."
    )
  }

  const accounts = list(raw, "accounts")
  accounts.forEach((a, i) =>
    check(
      isStr(a.id) &&
        isStr(a.name) &&
        ["cash", "mobile", "bank", "card", "person"].includes(
          a.type as string
        ) &&
        isStr(a.color) &&
        isInt(a.openingBalance) &&
        typeof a.archived === "boolean" &&
        isStr(a.createdAt) &&
        isStr(a.updatedAt),
      "accounts",
      i
    )
  )

  const transactions = list(raw, "transactions")
  transactions.forEach((t, i) =>
    check(
      isStr(t.id) &&
        ["expense", "income", "transfer"].includes(t.type as string) &&
        isInt(t.amount) &&
        (t.amount as number) > 0 &&
        (t.categoryId === null || isStr(t.categoryId)) &&
        isStr(t.accountId) &&
        (t.toAccountId === null || isStr(t.toAccountId)) &&
        (t.feeForId === null ||
          t.feeForId === undefined ||
          isStr(t.feeForId)) &&
        typeof t.description === "string" &&
        isStr(t.date) &&
        isStr(t.createdAt) &&
        isStr(t.updatedAt),
      "transactions",
      i
    )
  )

  // Backups from before the plan change store budgets with a `month`; both
  // shapes are accepted and normalised to the plan shape (`effectiveFrom`).
  const budgets = list(raw, "budgets")
  budgets.forEach((b, i) =>
    check(
      isStr(b.categoryId) &&
        ((typeof b.effectiveFrom === "string" &&
          /^\d{4}-\d{2}$/.test(b.effectiveFrom)) ||
          (typeof b.month === "string" && /^\d{4}-\d{2}$/.test(b.month))) &&
        isInt(b.limit) &&
        (b.limit as number) >= 0 &&
        isStr(b.updatedAt),
      "budgets",
      i
    )
  )

  const notes = raw.notes === undefined ? [] : list(raw, "notes")
  notes.forEach((n, i) =>
    check(
      isStr(n.id) &&
        typeof n.note === "string" &&
        typeof n.amount === "string" &&
        isStr(n.createdAt) &&
        isStr(n.updatedAt),
      "notes",
      i
    )
  )

  // Bills arrived after the khata: older backups simply lack them.
  const bills = raw.bills === undefined ? [] : list(raw, "bills")
  bills.forEach((b, i) =>
    check(
      isStr(b.id) &&
        isStr(b.name) &&
        isInt(b.amount) &&
        (b.amount as number) > 0 &&
        isStr(b.categoryId) &&
        isStr(b.accountId) &&
        isDueDay(b.dueDay) &&
        isInt(b.remindDaysBefore) &&
        typeof b.active === "boolean" &&
        (b.snoozedUntil === null ||
          b.snoozedUntil === undefined ||
          isStr(b.snoozedUntil)) &&
        isStr(b.createdAt) &&
        isStr(b.updatedAt),
      "bills",
      i
    )
  )

  // Settlements arrived with the bills rework: older backups lack them.
  const billSettlements =
    raw.billSettlements === undefined ? [] : list(raw, "billSettlements")
  billSettlements.forEach((s, i) =>
    check(
      isStr(s.id) &&
        isStr(s.billId) &&
        isStr(s.month) &&
        typeof s.skipped === "boolean" &&
        (s.transactionId === null ||
          s.transactionId === undefined ||
          isStr(s.transactionId)) &&
        isStr(s.createdAt) &&
        isStr(s.updatedAt),
      "billSettlements",
      i
    )
  )

  return {
    accounts: accounts.map((a) => {
      // Logos were never stored; drop the field if an old build wrote one.
      const rest = { ...a }
      delete rest.icon
      return rest
    }) as unknown as AccountDoc[],
    transactions: transactions.map((t) => ({
      ...t,
      feeForId: typeof t.feeForId === "string" ? t.feeForId : null,
      billId: typeof t.billId === "string" ? t.billId : null,
    })) as unknown as TransactionDoc[],
    budgets: budgets.map((b) => {
      // Old backups carry `month`; strip it so only schema fields remain.
      const { month, ...rest } = b
      const effectiveFrom =
        typeof b.effectiveFrom === "string" ? b.effectiveFrom : month
      return {
        ...rest,
        effectiveFrom,
        id: `${b.categoryId}|${effectiveFrom}`,
      }
    }) as unknown as BudgetDoc[],
    bills: bills.map((b) => ({
      ...b,
      snoozedUntil: typeof b.snoozedUntil === "string" ? b.snoozedUntil : null,
    })) as unknown as BillDoc[],
    billSettlements: billSettlements.map((s) => ({
      ...s,
      transactionId:
        typeof s.transactionId === "string" ? s.transactionId : null,
    })) as unknown as BillSettlementDoc[],
    notes: notes as unknown as NoteDoc[],
  }
}
