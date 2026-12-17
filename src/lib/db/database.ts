import {
  addRxPlugin,
  createRxDatabase,
  type RxCollection,
  type RxDatabase,
} from "rxdb/plugins/core"
import { getRxStorageDexie } from "rxdb/plugins/storage-dexie"
import { wrappedValidateAjvStorage } from "rxdb/plugins/validate-ajv"
import { RxDBMigrationSchemaPlugin } from "rxdb/plugins/migration-schema"

import { lastWriteWins } from "./conflict"
import {
  accountSchema,
  billSchema,
  billSettlementSchema,
  budgetSchema,
  noteSchema,
  settingsSchema,
  transactionSchema,
} from "./schemas"
import {
  DEFAULT_SETTINGS,
  SETTINGS_ID,
  type AccountDoc,
  type BillDoc,
  type BillSettlementDoc,
  type BudgetDoc,
  type NoteDoc,
  type SettingsDoc,
  type TransactionDoc,
} from "./types"

export type AppCollections = {
  accounts: RxCollection<AccountDoc>
  transactions: RxCollection<TransactionDoc>
  budgets: RxCollection<BudgetDoc>
  bills: RxCollection<BillDoc>
  billSettlements: RxCollection<BillSettlementDoc>
  notes: RxCollection<NoteDoc>
  settings: RxCollection<SettingsDoc>
}

export type AppDatabase = RxDatabase<AppCollections>

const DB_NAME =
  process.env.NODE_ENV === "production" ? "track-taka" : "track-taka-dev"

// Keep one instance across React strict-mode double effects and HMR reloads.
const globalRef = globalThis as typeof globalThis & {
  __trackTakaDb?: Promise<AppDatabase>
}

async function create(): Promise<AppDatabase> {
  if (process.env.NODE_ENV !== "production") {
    const { RxDBDevModePlugin, disableWarnings } =
      await import("rxdb/plugins/dev-mode")
    // Must come first: the banner is printed while the plugin initialises.
    disableWarnings()
    addRxPlugin(RxDBDevModePlugin)
  }

  // Runs the migration strategies of collections whose schema version was
  // bumped; blocks their writes until `startMigration()` has finished.
  addRxPlugin(RxDBMigrationSchemaPlugin)

  const storage = wrappedValidateAjvStorage({ storage: getRxStorageDexie() })

  const db = await createRxDatabase<AppCollections>({
    name: DB_NAME,
    storage,
    // Multiple tabs share one database; RxDB elects a leader tab.
    multiInstance: true,
    ignoreDuplicate: process.env.NODE_ENV !== "production",
  })

  // The conflict handler runs when the same document changed on two devices;
  // last-write-wins on updatedAt (see conflict.ts).
  await db.addCollections({
    accounts: {
      schema: accountSchema,
      conflictHandler: lastWriteWins<AccountDoc>(),
      migrationStrategies: {
        // v0 → v1: "person" is a new enum value, so existing docs carry over
        // unchanged; the bump only lets the new schema open the old storage.
        1: (doc: AccountDoc): AccountDoc => doc,
        // v1 → v2: briefly added a stored provider logo id.
        2: (doc: Record<string, unknown>): Record<string, unknown> => ({
          ...doc,
          icon: null,
        }),
        // v2 → v3: logos moved to name-matching at render time.
        3: (doc: Record<string, unknown>): Record<string, unknown> => {
          const rest = { ...doc }
          delete rest.icon
          return rest
        },
      },
    },
    transactions: {
      schema: transactionSchema,
      conflictHandler: lastWriteWins<TransactionDoc>(),
      migrationStrategies: {
        // v0 → v1: older transactions were never a transfer charge.
        1: (doc: Omit<TransactionDoc, "feeForId">): TransactionDoc => ({
          ...doc,
          feeForId: null,
        }),
      },
    },
    budgets: {
      schema: budgetSchema,
      conflictHandler: lastWriteWins<BudgetDoc>(),
      migrationStrategies: {
        // v0 → v1: each per-month budget becomes a plan effective from its own
        // month, so limits carry forward exactly like the old "copy last
        // month" flow. The derived id (categoryId|value) keeps the same value,
        // because only the field name changed.
        1: (doc: { month: string } & Omit<BudgetDoc, "effectiveFrom">) => {
          const { month, ...rest } = doc
          return { ...rest, effectiveFrom: month }
        },
      },
    },
    notes: { schema: noteSchema, conflictHandler: lastWriteWins<NoteDoc>() },
    bills: {
      schema: billSchema,
      conflictHandler: lastWriteWins<BillDoc>(),
      migrationStrategies: {
        // v0 → v1: `dueDays` (an array) became the single `dueDay`. The
        // bump only lets the new schema open the old storage — every stored
        // bill carries exactly one day. Mirrored server side by the
        // bill_single_due_day migration.
        1: (doc: { dueDays: number[] } & Omit<BillDoc, "dueDay">) => {
          const { dueDays, ...rest } = doc
          return { ...rest, dueDay: dueDays[0] ?? 1 }
        },
        // v1 → v2: settlement moved out of the bill into the bill_settlements
        // collection (one row per settled cycle). The stored period keys are
        // dropped here: the cloud never received any (bill updates could not
        // sync while the array existed), so only test settlements on one
        // device are affected and re-marking is one tap. Mirrored server
        // side by the bill_settlements migration.
        2: (doc: { paidPeriods: string[] } & Omit<BillDoc, "paidPeriods">) => {
          const { paidPeriods, ...rest } = doc
          void paidPeriods
          return rest
        },
      },
    },
    billSettlements: {
      schema: billSettlementSchema,
      conflictHandler: lastWriteWins<BillSettlementDoc>(),
    },
    settings: {
      schema: settingsSchema,
      conflictHandler: lastWriteWins<SettingsDoc>(),
      migrationStrategies: {
        // v0 → v1: stamp `onboardedAt` onto the existing settings doc.
        1: (doc: Omit<SettingsDoc, "onboardedAt">): SettingsDoc => ({
          ...doc,
          onboardedAt: null,
        }),
      },
    },
  })

  // Migrate stored data from earlier schema versions (a no-op on fresh
  // installs) before anything reads or writes the collections. Every
  // collection with a migrationStrategies entry must be started here.
  // Multiple tabs (and React StrictMode's double-effect) can race on the
  // same migration; RxDB throws DM1 ("Migration has already run") to the
  // loser of that race, which is exactly the outcome we want — so it is
  // swallowed and the database opens normally.
  type Migratable = {
    getMigrationState(): { startMigration(): Promise<void> }
  }
  async function migrateCollection(collection: Migratable) {
    try {
      await collection.getMigrationState().startMigration()
    } catch (error) {
      const code = (error as { code?: string } | undefined)?.code
      if (code !== "DM1") throw error
    }
  }

  await Promise.all([
    migrateCollection(db.accounts),
    migrateCollection(db.transactions),
    migrateCollection(db.budgets),
    migrateCollection(db.bills),
    migrateCollection(db.settings),
  ])

  // Ask the browser not to evict our data under storage pressure.
  void navigator.storage?.persist?.()

  // The settings document always exists.
  if (!(await db.settings.findOne(SETTINGS_ID).exec())) {
    await db.settings.insert({
      ...DEFAULT_SETTINGS,
      updatedAt: new Date().toISOString(),
    })
  }

  return db
}

/** Browser only. Resolves to the singleton database. */
export function getDatabase(): Promise<AppDatabase> {
  if (typeof window === "undefined") {
    return Promise.reject(
      new Error("The database is only available in the browser")
    )
  }
  globalRef.__trackTakaDb ??= create().catch((error) => {
    globalRef.__trackTakaDb = undefined
    throw error
  })
  return globalRef.__trackTakaDb
}

/**
 * Deletes the whole local database and forgets the cached instance. Used by
 * the account-switch "start fresh" flow: a hard reset never produces
 * soft-deletes, so nothing leaks into the next account's cloud tables.
 * Callers must have stopped sync first; the page should be reloaded
 * afterwards so every provider reopens the fresh database.
 */
export async function resetDatabase(): Promise<void> {
  const existing = globalRef.__trackTakaDb
  globalRef.__trackTakaDb = undefined
  if (existing) {
    const db = await existing
    await db.close()
  }
  if (typeof indexedDB === "undefined") return
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME)
    request.onsuccess = () => resolve()
    request.onerror = () =>
      reject(request.error ?? new Error("Couldn't reset the local database"))
    // Another tab holding the database open must not wedge this forever;
    // the reload right after picks the fresh state up.
    request.onblocked = () => resolve()
  })
}
