"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { useAuth } from "@/lib/auth"
import { getSupabaseClient } from "@/lib/auth/client"
import {
  getLocalDataCounts,
  resetDatabase,
  startSync,
  stopSync,
  type LocalDataCounts,
} from "@/lib/db"
import { ROUTES } from "@/lib/routes"

import { useModalParam } from "@/hooks"
import { Button } from "@/components/ui/button"
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog"

/**
 * Shown right after signing into an account this device hasn't seen while
 * local records exist. The two options are the whole point: either this
 * device's records join the account (the default), or the local copy is
 * hard-reset and the account's cloud data is downloaded instead. Nothing is
 * uploaded or wiped until a button is pressed.
 *
 * Opens via the `?sync-merge=<previous-account|first>` URL param, so the back
 * button closes it — closing without a choice falls back to the safe default
 * (merge).
 */
export function SyncMergeDialog() {
  const merge = useModalParam("sync-merge")
  const decided = useRef(false)
  const wasOpen = useRef(false)

  const chooseMerge = useCallback(async () => {
    decided.current = true
    const client = getSupabaseClient()
    if (!client) return
    try {
      await startSync(client)
      toast.success("Your records will sync to your account")
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Couldn't start syncing"
      )
    }
  }, [])

  // Back-button dismissal falls back to the safe default: merge.
  useEffect(() => {
    if (merge.isOpen) {
      wasOpen.current = true
      return
    }
    if (!wasOpen.current) return
    wasOpen.current = false
    if (!decided.current) void chooseMerge()
  }, [merge.isOpen, chooseMerge])

  return (
    <ResponsiveDialog
      mode="dialog"
      open={merge.isOpen}
      onOpenChange={(open) => !open && merge.close()}
    >
      <ResponsiveDialogContent dialogClassName="sm:max-w-md">
        {/* Remounts per open so counts and the busy flag reset. */}
        {merge.isOpen ? (
          <SyncMergeDialogContent
            key={merge.session}
            previousAccount={merge.value}
            onClose={merge.close}
            onMerge={() => void chooseMerge()}
          />
        ) : null}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

function SyncMergeDialogContent({
  previousAccount,
  onClose,
  onMerge,
}: {
  previousAccount: string | null
  onClose: () => void
  /** Starts the replications; the outer component owns the decision flag. */
  onMerge: () => void
}) {
  const { email, userId } = useAuth()
  const [counts, setCounts] = useState<LocalDataCounts | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    void getLocalDataCounts().then((value) => {
      if (!cancelled) setCounts(value)
    })
    return () => {
      cancelled = true
    }
  }, [])

  async function chooseFresh() {
    setBusy(true)
    try {
      // Replications were never started for this decision, but stop anyway
      // before the hard reset.
      stopSync()
      await resetDatabase()
      // Full reload so every provider reopens the fresh database; the signed
      // session then starts sync and downloads this account's cloud data.
      window.location.assign(ROUTES.overview)
    } catch (error) {
      setBusy(false)
      toast.error(
        error instanceof Error ? error.message : "Couldn't reset this device"
      )
    }
  }

  // "first" = the device never had a signed-in account before.
  const isSwitch = previousAccount !== "first" && previousAccount !== userId

  const summary = counts
    ? [
        counts.transactions > 0
          ? `${counts.transactions} transaction${counts.transactions === 1 ? "" : "s"}`
          : null,
        counts.accounts > 0
          ? `${counts.accounts} account${counts.accounts === 1 ? "" : "s"}`
          : null,
        counts.budgets > 0
          ? `${counts.budgets} budget${counts.budgets === 1 ? "" : "s"}`
          : null,
        counts.notes > 0
          ? `${counts.notes} note${counts.notes === 1 ? "" : "s"}`
          : null,
      ]
        .filter(Boolean)
        .join(", ")
    : null

  return (
    <>
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle>
          Sync this device with {email ?? "your account"}?
        </ResponsiveDialogTitle>
        <ResponsiveDialogDescription>
          {summary ? `This device holds ${summary}. ` : ""}
          {isSwitch ? "It last synced with a different Google account. " : ""}
          Existing records in your account always stay; records that only exist
          here get uploaded when you merge.
        </ResponsiveDialogDescription>
      </ResponsiveDialogHeader>

      <ResponsiveDialogBody className="flex flex-col gap-3">
        <Button
          className="w-full"
          onClick={() => {
            onMerge()
            onClose()
          }}
        >
          Merge &amp; sync
        </Button>
        <Button
          variant="outline"
          className="w-full"
          disabled={busy || !counts}
          onClick={() => void chooseFresh()}
        >
          {busy ? "Resetting…" : "Start fresh with this account"}
        </Button>
        <p className="text-xs text-muted-foreground">
          Starting fresh wipes the local copy on this device, then downloads
          your account&rsquo;s cloud data. Records only on this device would be
          lost — export a backup from Settings &rarr; Data first if unsure.
        </p>
      </ResponsiveDialogBody>
    </>
  )
}
