"use client"

import { useState } from "react"
import { format, formatDistanceToNow } from "date-fns"
import {
  Cloud,
  CloudCheck,
  CloudOff,
  Info,
  Loader,
  TriangleAlert,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog"
import { useAuth } from "@/lib/auth"
import { cn } from "@/lib/utils"

import { useOnline } from "./use-online"
import { useSyncStatus } from "./use-sync-status"

/**
 * The info button next to the sync status in Settings, and the responsive
 * dialog it opens: what sync is doing right now, when it last succeeded,
 * and — the part the tiny status line could never show — the actual error
 * when a cycle keeps failing.
 */
export function SyncInfoButton() {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        className="size-8 text-muted-foreground"
        aria-label="Sync details"
        onClick={() => setOpen(true)}
      >
        <Info className="size-4" aria-hidden="true" />
      </Button>

      <ResponsiveDialog
        open={open}
        onOpenChange={setOpen}
        mode="dialog"
        dismissible
      >
        <ResponsiveDialogContent dialogClassName="sm:max-w-md">
          <SyncDetailsBody onDone={() => setOpen(false)} />
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  )
}

function SyncDetailsBody({ onDone }: { onDone: () => void }) {
  const auth = useAuth()
  const online = useOnline()
  const sync = useSyncStatus()
  const signedIn = auth.status === "signed-in"

  const headline = !signedIn
    ? {
        icon: CloudOff,
        tone: "text-muted-foreground",
        title: "Sync is off",
        detail: "Records stay on this device until you sign in with Google.",
      }
    : !online
      ? {
          icon: CloudOff,
          tone: "text-warning",
          title: "Offline — will catch up",
          detail:
            "Everything you add is saved here and syncs when the connection returns.",
        }
      : sync.phase === "error"
        ? {
            icon: TriangleAlert,
            tone: "text-expense",
            title: "Sync problem — retrying",
            detail: "Your changes are safe on this device in the meantime.",
          }
        : sync.phase === "syncing"
          ? {
              icon: Loader,
              tone: "text-muted-foreground",
              title: "Syncing now",
              detail: "Swapping changes with the server.",
            }
          : sync.phase === "synced"
            ? {
                icon: CloudCheck,
                tone: "text-income",
                title: "Synced",
                detail: "This device matches the server.",
              }
            : {
                icon: Cloud,
                tone: "text-muted-foreground",
                title: "Sync is starting",
                detail: "It runs by itself right after sign-in.",
              }
  const HeadlineIcon = headline.icon

  const lastSync = sync.lastSyncedAt
    ? `${formatDistanceToNow(new Date(sync.lastSyncedAt), { addSuffix: true })} · ${format(new Date(sync.lastSyncedAt), "d MMM yyyy, HH:mm")}`
    : "Not yet in this browser"

  const errorSeenAt = sync.errorAt
    ? formatDistanceToNow(new Date(sync.errorAt), { addSuffix: true })
    : null

  return (
    <>
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle>Sync details</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>
          What happens between this device and the server
        </ResponsiveDialogDescription>
      </ResponsiveDialogHeader>

      <ResponsiveDialogBody className="flex flex-col gap-4">
        <div className="flex items-start gap-3 rounded-xl border bg-card px-4 py-3.5">
          <HeadlineIcon
            className={cn("mt-0.5 size-5 shrink-0", headline.tone, {
              "animate-spin": headline.icon === Loader,
            })}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <p className="text-sm font-semibold">{headline.title}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {headline.detail}
            </p>
          </div>
        </div>

        <dl className="flex flex-col gap-3 px-1">
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-sm text-muted-foreground">Last sync</dt>
            <dd className="text-right text-sm font-medium">{lastSync}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-sm text-muted-foreground">Connection</dt>
            <dd className="text-right text-sm font-medium">
              {online ? "Online" : "Offline"}
            </dd>
          </div>
          {signedIn && auth.email ? (
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-sm text-muted-foreground">Signed in as</dt>
              <dd className="max-w-[60%] truncate text-right text-sm font-medium">
                {auth.email}
              </dd>
            </div>
          ) : null}
        </dl>

        {signedIn && sync.phase === "error" && sync.error ? (
          <div className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3.5">
            <p className="text-sm font-semibold text-destructive">
              What went wrong
            </p>
            <p className="mt-1 text-sm break-words text-destructive/90">
              {sync.error}
            </p>
            {errorSeenAt ? (
              <p className="mt-1 text-xs text-muted-foreground">
                Last seen {errorSeenAt}
              </p>
            ) : null}
            <p className="mt-2 text-xs text-muted-foreground">
              Sync retries automatically every few seconds. Nothing is lost —
              anything added while sync fails stays on this device and uploads
              once it works again.
            </p>
          </div>
        ) : null}
      </ResponsiveDialogBody>

      <ResponsiveDialogFooter>
        <Button variant="outline" className="w-full sm:w-auto" onClick={onDone}>
          Close
        </Button>
      </ResponsiveDialogFooter>
    </>
  )
}
