"use client"

import { useSyncExternalStore } from "react"

import {
  getSyncStatusSnapshot,
  subscribeSyncStatus,
  type SyncStatusSnapshot,
} from "@/lib/db"

const OFF: SyncStatusSnapshot = {
  phase: "off",
  error: null,
  errorAt: null,
  lastSyncedAt: null,
}

/** Live state of the cloud replication (off / syncing / synced / error). */
export function useSyncStatus(): SyncStatusSnapshot {
  return useSyncExternalStore(
    subscribeSyncStatus,
    getSyncStatusSnapshot,
    () => OFF
  )
}
