"use client"

import { useCallback, useState } from "react"
import { toast } from "sonner"

import { getSupabaseClient } from "@/lib/auth/client"
import { resetDatabase, stopSync } from "@/lib/db"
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
 * Asks what to do with the local copy before signing out. Either choice
 * leaves the cloud data alone: "keep" simply stops syncing, "delete" hard
 * resets this device (a soft-delete wipe would push tombstones into the
 * account's cloud tables). Closing the dialog without a choice cancels.
 *
 * Opens via the `?sign-out` URL param, so the back button dismisses it.
 */
export function SignOutDialog() {
  const signOut = useModalParam("sign-out")

  return (
    <ResponsiveDialog
      mode="dialog"
      open={signOut.isOpen}
      onOpenChange={(open) => !open && signOut.close()}
    >
      <ResponsiveDialogContent dialogClassName="sm:max-w-md">
        {/* Remounts per open so the busy flag resets. */}
        {signOut.isOpen ? (
          <SignOutDialogContent key={signOut.session} onClose={signOut.close} />
        ) : null}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

function SignOutDialogContent({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(false)

  const keepAndSignOut = useCallback(async () => {
    const client = getSupabaseClient()
    if (!client) return
    try {
      await client.auth.signOut()
      toast.success("Signed out — your records stay on this device")
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Couldn't sign out right now"
      )
    }
  }, [])

  const deleteAndSignOut = useCallback(async () => {
    setBusy(true)
    try {
      // Stop sync first, then hard-reset: the reset must not race the
      // replications, and it produces no soft-deletes, so the account's
      // cloud copy stays intact.
      stopSync()
      await resetDatabase()
      const client = getSupabaseClient()
      await client?.auth.signOut()
      // Full reload reopens a fresh empty database; onboarding runs again.
      window.location.assign(ROUTES.overview)
    } catch (error) {
      setBusy(false)
      toast.error(
        error instanceof Error ? error.message : "Couldn't finish signing out"
      )
    }
  }, [])

  return (
    <>
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle>Log out of Track Taka?</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>
          Your records stay in your Google account in the cloud either way. This
          only decides what happens to the copy on this device.
        </ResponsiveDialogDescription>
      </ResponsiveDialogHeader>

      <ResponsiveDialogBody className="flex flex-col gap-3">
        <Button
          className="w-full"
          disabled={busy}
          onClick={() => {
            void keepAndSignOut()
            onClose()
          }}
        >
          Keep &amp; log out
        </Button>
        <Button
          variant="destructive"
          className="w-full"
          disabled={busy}
          onClick={() => void deleteAndSignOut()}
        >
          {busy ? "Deleting…" : "Delete & log out"}
        </Button>
        <p className="text-xs text-muted-foreground">
          Delete wipes this device&rsquo;s copy — nothing else. Sign back in any
          time to pull everything down from the cloud again.
        </p>
      </ResponsiveDialogBody>
    </>
  )
}
