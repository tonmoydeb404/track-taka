"use client"

import {
  Cloud,
  CloudCheck,
  CloudOff,
  Loader,
  TriangleAlert,
} from "lucide-react"

import { useAuth } from "@/lib/auth"
import { cn } from "@/lib/utils"

import { useOnline } from "./use-online"
import { useSyncStatus } from "./use-sync-status"

interface SyncStatusProps {
  className?: string
}

/**
 * Honest data-safety indicator. Signed out: everything lives on this device.
 * Signed in: cloud replication is on — offline changes queue locally and
 * sync when the connection returns; errors retry automatically.
 */
export function SyncStatus({ className }: SyncStatusProps) {
  const auth = useAuth()
  const online = useOnline()
  const sync = useSyncStatus()

  if (auth.status !== "signed-in") {
    const Icon = online ? Cloud : CloudOff
    return (
      <div
        className={cn(
          "inline-flex items-center gap-1.5 text-xs text-muted-foreground",
          className
        )}
        role="status"
      >
        <Icon
          className={cn("h-3.5 w-3.5", online ? "text-income" : "text-expense")}
          aria-hidden="true"
        />
        <span>
          {online ? "Saved on this device" : "Offline · saved on this device"}
        </span>
      </div>
    )
  }

  if (!online) {
    return (
      <div
        className={cn(
          "inline-flex items-center gap-1.5 text-xs text-muted-foreground",
          className
        )}
        role="status"
      >
        <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Offline · changes will sync later</span>
      </div>
    )
  }

  if (sync.phase === "error") {
    return (
      <div
        className={cn(
          "inline-flex items-center gap-1.5 text-xs text-expense",
          className
        )}
        role="status"
      >
        <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Sync error · retrying</span>
      </div>
    )
  }

  if (sync.phase === "syncing") {
    return (
      <div
        className={cn(
          "inline-flex items-center gap-1.5 text-xs text-muted-foreground",
          className
        )}
        role="status"
      >
        <Loader className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        <span>Syncing…</span>
      </div>
    )
  }

  return (
    <div
      className={cn(
        "inline-flex items-center gap-1.5 text-xs text-muted-foreground",
        className
      )}
      role="status"
    >
      <CloudCheck className="h-3.5 w-3.5 text-income" aria-hidden="true" />
      <span>Synced</span>
    </div>
  )
}
