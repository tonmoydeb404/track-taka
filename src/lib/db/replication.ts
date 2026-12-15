import type { SupabaseClient } from "@supabase/supabase-js"
import type { Observable } from "rxjs"
import type { WithDeleted } from "rxdb"
import {
  replicateSupabase,
  type RxSupabaseReplicationState,
} from "rxdb/plugins/replication-supabase"

import { getDatabase } from "./database"
import type {
  AccountDoc,
  BillDoc,
  BudgetDoc,
  NoteDoc,
  SettingsDoc,
  TransactionDoc,
} from "./types"

// ─── Server column stripping ─────────────────────────────────────────────────

type AnyDoc = Record<string, unknown>

/**
 * Pulled rows carry server-side columns that don't exist in the RxDB
 * schemas; they must be stripped before the documents are written into the
 * local collections or schema validation rejects them.
 */
function withoutSyncColumns(doc: AnyDoc): AnyDoc {
  const clone = { ...doc }
  delete clone.user_id
  return clone
}

/**
 * Accounts pulled from rows written before the icon column existed lack the
 * field entirely; default it so the pull validates against the schema even
 * while the SQL migration is pending.
 */
function withoutAccountSyncColumns(doc: AnyDoc): AnyDoc {
  const clone = withoutSyncColumns(doc)
  if (clone.icon === undefined) clone.icon = null
  return clone
}

/**
 * Budgets additionally carry the trigger-derived composite id, and rows
 * written before the plan migration still use the old `month` column name;
 * both are stripped/translated so pulls validate against the local schema.
 */
function withoutBudgetSyncColumns(doc: AnyDoc): AnyDoc {
  const clone = withoutSyncColumns(doc)
  delete clone.id
  if (typeof clone.month === "string") {
    if (clone.effectiveFrom === undefined) clone.effectiveFrom = clone.month
    delete clone.month
  }
  return clone
}

// ─── Sync handles + status ───────────────────────────────────────────────────

type SyncHandle = {
  cancel(): Promise<void>
  active$: Observable<boolean>
  error$: Observable<unknown>
  awaitInitialReplication(): Promise<void>
}

export type SyncPhase = "off" | "syncing" | "synced" | "error"

export type SyncStatusSnapshot = {
  phase: SyncPhase
  /** Last sync error message; null when no failure is pending. */
  error: string | null
}

const OFF_STATUS: SyncStatusSnapshot = { phase: "off", error: null }

let snapshot: SyncStatusSnapshot = OFF_STATUS
const listeners = new Set<() => void>()

function publish(patch: SyncStatusSnapshot) {
  snapshot = patch
  for (const listener of listeners) listener()
}

/** useSyncExternalStore-compatible subscription for the sync status UI. */
export function subscribeSyncStatus(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getSyncStatusSnapshot(): SyncStatusSnapshot {
  return snapshot
}

// ─── Start / stop ────────────────────────────────────────────────────────────

let syncPromise: Promise<void> | null = null
let handles: SyncHandle[] | null = null

/**
 * Starts one replication per collection against the user's Supabase tables.
 * Idempotent: existing replications are kept (RxDB resumes them from the
 * stored checkpoints). All local documents — including everything written
 * before the first sign-in — are treated as pending pushes on the first
 * start, which is how local-only data migrates into the account.
 */
export function startSync(client: SupabaseClient): Promise<void> {
  syncPromise ??= (async () => {
    const db = await getDatabase()

    const states = [
      replicateSupabase({
        replicationIdentifier: "supabase-accounts@v1",
        collection: db.accounts,
        client,
        tableName: "accounts",
        pull: {
          batchSize: 100,
          modifier: (doc) =>
            withoutAccountSyncColumns(doc) as WithDeleted<AccountDoc>,
        },
        push: { batchSize: 20 },
        live: true,
        retryTime: 5_000,
      }),
      replicateSupabase({
        replicationIdentifier: "supabase-transactions@v1",
        collection: db.transactions,
        client,
        tableName: "transactions",
        pull: {
          batchSize: 100,
          modifier: (doc) =>
            withoutSyncColumns(doc) as WithDeleted<TransactionDoc>,
        },
        push: { batchSize: 20 },
        live: true,
        retryTime: 5_000,
      }),
      replicateSupabase({
        replicationIdentifier: "supabase-budgets@v1",
        collection: db.budgets,
        client,
        tableName: "budgets",
        pull: {
          batchSize: 100,
          modifier: (doc) =>
            withoutBudgetSyncColumns(doc) as WithDeleted<BudgetDoc>,
        },
        push: { batchSize: 20 },
        live: true,
        retryTime: 5_000,
      }),
      replicateSupabase({
        replicationIdentifier: "supabase-bills@v1",
        collection: db.bills,
        client,
        tableName: "bills",
        pull: {
          batchSize: 100,
          modifier: (doc) => withoutSyncColumns(doc) as WithDeleted<BillDoc>,
        },
        push: { batchSize: 20 },
        live: true,
        retryTime: 5_000,
      }),
      replicateSupabase({
        replicationIdentifier: "supabase-notes@v1",
        collection: db.notes,
        client,
        tableName: "notes",
        pull: {
          batchSize: 100,
          modifier: (doc) => withoutSyncColumns(doc) as WithDeleted<NoteDoc>,
        },
        push: { batchSize: 20 },
        live: true,
        retryTime: 5_000,
      }),
      replicateSupabase({
        replicationIdentifier: "supabase-settings@v1",
        collection: db.settings,
        client,
        tableName: "settings",
        pull: {
          batchSize: 100,
          modifier: (doc) =>
            withoutSyncColumns(doc) as WithDeleted<SettingsDoc>,
        },
        push: { batchSize: 5 },
        live: true,
        retryTime: 5_000,
      }),
    ]

    handles = states

    // The status only distinguishes "running" and "failed": replication
    // runs in the leader tab only, so follower tabs can't honestly report
    // per-cycle progress anyway. Errors self-heal — RxDB retries every
    // retryTime — and "syncing" shows while a batch cycle is in flight.
    for (const state of states) {
      state.error$.subscribe((error) => {
        const message =
          error instanceof Error ? error.message : String(error ?? "unknown")
        publish({ phase: "error", error: message })
      })
      state.active$.subscribe((active) => {
        if (active) {
          publish({ phase: "syncing", error: null })
        } else if (snapshot.phase === "syncing") {
          publish({ phase: "synced", error: null })
        }
      })
    }
  })()
  return syncPromise
}

/** Stops the replications and realtime channels. Local data stays as-is. */
export function stopSync(): void {
  syncPromise = null
  const current = handles
  handles = null
  publish(OFF_STATUS)
  if (!current) return
  for (const handle of current) {
    void handle.cancel().catch((error) => {
      console.error("Stopping sync failed", error)
    })
  }
}

// ─── Local data inspection (merge decision) ──────────────────────────────────

export type LocalDataCounts = {
  accounts: number
  transactions: number
  budgets: number
  bills: number
  notes: number
  total: number
}

/**
 * How many user records this device holds locally. Used before a sign-in to
 * decide whether the merge dialog is needed and to describe the choice.
 * Loads full documents — datasets here are personal-scale, and this runs
 * once per sign-in.
 */
export async function getLocalDataCounts(): Promise<LocalDataCounts> {
  const db = await getDatabase()
  const [accounts, transactions, budgets, bills, notes] = await Promise.all([
    db.accounts.find().exec(),
    db.transactions.find().exec(),
    db.budgets.find().exec(),
    db.bills.find().exec(),
    db.notes.find().exec(),
  ])
  const counts = {
    accounts: accounts.length,
    transactions: transactions.length,
    budgets: budgets.length,
    bills: bills.length,
    notes: notes.length,
  }
  return {
    ...counts,
    total: Object.values(counts).reduce((sum, n) => sum + n, 0),
  }
}

/** Internal: the concrete replication states, typed for registry consumers. */
export type { RxSupabaseReplicationState }
