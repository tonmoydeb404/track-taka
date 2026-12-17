import type { RxJsonSchema } from "rxdb/plugins/core"

import type {
  AccountDoc,
  BillDoc,
  BillSettlementDoc,
  BudgetDoc,
  NoteDoc,
  SettingsDoc,
  TransactionDoc,
} from "./types"

// Indexed strings need maxLength; fields used in an index must be required.
const ISO = { type: "string", maxLength: 32 } as const
const ID = { type: "string", maxLength: 64 } as const
const PAISA = {
  type: "integer",
  minimum: 0,
  maximum: 1_000_000_000_000,
} as const

export const accountSchema: RxJsonSchema<AccountDoc> = {
  title: "account",
  // v1: added the "person" account type (money someone holds for the user).
  // v2: added `icon` (provider logo id) — removed again in v3: logos are
  // derived from the account name at render time, nothing is stored.
  // Schema changes need a version bump; database.ts carries the strategies.
  version: 3,
  primaryKey: "id",
  type: "object",
  properties: {
    id: ID,
    name: { type: "string", maxLength: 40 },
    type: {
      type: "string",
      enum: ["cash", "mobile", "bank", "card", "person"],
    },
    color: { type: "string", maxLength: 32 },
    openingBalance: {
      type: "integer",
      minimum: -1_000_000_000_000,
      maximum: 1_000_000_000_000,
    },
    archived: { type: "boolean" },
    createdAt: ISO,
    updatedAt: ISO,
  },
  required: [
    "id",
    "name",
    "type",
    "color",
    "openingBalance",
    "archived",
    "createdAt",
    "updatedAt",
  ],
  indexes: ["createdAt"],
}

export const transactionSchema: RxJsonSchema<TransactionDoc> = {
  title: "transaction",
  // v1: added `feeForId`, linking a transfer's charge expense to its transfer.
  // Schema changes need a version bump; database.ts carries the 0 → 1 strategy.
  version: 1,
  primaryKey: "id",
  type: "object",
  properties: {
    id: ID,
    type: { type: "string", enum: ["expense", "income", "transfer"] },
    amount: { type: "integer", minimum: 1, maximum: 1_000_000_000_000 },
    categoryId: { type: ["string", "null"], maxLength: 32 },
    accountId: ID,
    toAccountId: { type: ["string", "null"], maxLength: 64 },
    feeForId: { type: ["string", "null"], maxLength: 64 },
    description: { type: "string", maxLength: 120 },
    date: ISO,
    createdAt: ISO,
    updatedAt: ISO,
  },
  required: [
    "id",
    "type",
    "amount",
    "categoryId",
    "accountId",
    "toAccountId",
    "feeForId",
    "description",
    "date",
    "createdAt",
    "updatedAt",
  ],
  indexes: ["date", ["accountId", "date"]],
}

export const budgetSchema: RxJsonSchema<BudgetDoc> = {
  title: "budget",
  // v1: budgets became plans — `month` (one row per month) was replaced by
  // `effectiveFrom` (a limit that carries forward until a newer plan exists).
  // One plan per category and effective month: RxDB builds the id from these
  // fields, so two devices creating the same plan converge on one document.
  // Schema changes need a version bump; database.ts carries the 0 → 1 strategy.
  version: 1,
  primaryKey: {
    key: "id",
    fields: ["categoryId", "effectiveFrom"],
    separator: "|",
  },
  type: "object",
  properties: {
    id: { type: "string", maxLength: 64 },
    categoryId: { type: "string", maxLength: 32 },
    effectiveFrom: { type: "string", maxLength: 7 },
    limit: PAISA,
    updatedAt: ISO,
  },
  required: ["id", "categoryId", "effectiveFrom", "limit", "updatedAt"],
  indexes: ["effectiveFrom"],
}

export const noteSchema: RxJsonSchema<NoteDoc> = {
  title: "note",
  version: 0,
  primaryKey: "id",
  type: "object",
  properties: {
    id: ID,
    note: { type: "string", maxLength: 120 },
    // Kept as typed so a half-written expression survives a reload.
    amount: { type: "string", maxLength: 24 },
    createdAt: ISO,
    updatedAt: ISO,
  },
  required: ["id", "note", "amount", "createdAt", "updatedAt"],
  indexes: ["createdAt"],
}

export const billSchema: RxJsonSchema<BillDoc> = {
  title: "bill",
  // v1: `dueDays` (an array, up to ten "split payments") became the single
  // `dueDay`. v2: `paidPeriods` moved out to the bill_settlements collection
  // (one row per settled cycle), so bills carry no array fields. database.ts
  // carries the migration strategies.
  version: 2,
  primaryKey: "id",
  type: "object",
  properties: {
    id: ID,
    name: { type: "string", maxLength: 60 },
    amount: PAISA,
    categoryId: { type: "string", maxLength: 32 },
    accountId: ID,
    dueDay: { type: "integer", minimum: 1, maximum: 31 },
    remindDaysBefore: { type: "integer", minimum: 0, maximum: 14 },
    active: { type: "boolean" },
    snoozedUntil: { type: ["string", "null"], maxLength: 10 },
    createdAt: ISO,
    updatedAt: ISO,
  },
  required: [
    "id",
    "name",
    "amount",
    "categoryId",
    "accountId",
    "dueDay",
    "remindDaysBefore",
    "active",
    "snoozedUntil",
    "createdAt",
    "updatedAt",
  ],
  indexes: ["updatedAt"],
}

export const billSettlementSchema: RxJsonSchema<BillSettlementDoc> = {
  title: "bill-settlement",
  version: 0,
  // Derived: `${billId}|${month}` — a cycle settles once, so two devices
  // writing the same settlement converge on one document (same pattern as
  // the budgets collection).
  primaryKey: {
    key: "id",
    fields: ["billId", "month"],
    separator: "|",
  },
  type: "object",
  properties: {
    id: { type: "string", maxLength: 80 },
    billId: ID,
    month: { type: "string", maxLength: 7 },
    skipped: { type: "boolean" },
    transactionId: { type: ["string", "null"], maxLength: 64 },
    createdAt: ISO,
    updatedAt: ISO,
  },
  required: [
    "id",
    "billId",
    "month",
    "skipped",
    "transactionId",
    "createdAt",
    "updatedAt",
  ],
  indexes: ["billId"],
}

export const settingsSchema: RxJsonSchema<SettingsDoc> = {
  title: "settings",
  // v1: added `onboardedAt`. Any schema change needs a version bump (RxDB
  // stores a hash per collection and refuses to open a changed schema of the
  // same version) — database.ts carries the 0 → 1 migration strategy.
  version: 1,
  primaryKey: "id",
  type: "object",
  properties: {
    id: { type: "string", maxLength: 16 },
    dateFormat: {
      type: "string",
      enum: ["dd MMM yyyy", "dd/MM/yyyy", "MMM dd, yyyy"],
    },
    weekStart: { type: "string", enum: ["saturday", "sunday", "monday"] },
    theme: { type: "string", enum: ["light", "dark", "system"] },
    lastBackupAt: { type: ["string", "null"], maxLength: 32 },
    onboardedAt: { type: ["string", "null"], maxLength: 32 },
    schemaVersion: { type: "integer", minimum: 1, maximum: 1000 },
    updatedAt: ISO,
  },
  required: [
    "id",
    "dateFormat",
    "weekStart",
    "theme",
    "lastBackupAt",
    "onboardedAt",
    "schemaVersion",
    "updatedAt",
  ],
}
