"use client"

import { useEffect, useState } from "react"
import { BellOff, BellRing, Download, Loader2, LogIn } from "lucide-react"

import { showInstallGuide } from "@/components/pwa"
import { Button } from "@/components/ui/button"
import { useAuth } from "@/lib/auth"
import { getSupabaseClient, isAuthConfigured } from "@/lib/auth/client"
import {
  disablePush,
  enablePush,
  getPushSubscription,
  notificationPermission,
  pushSupport,
  refreshPushSubscription,
} from "@/lib/push"
import { cn } from "@/lib/utils"

type Phase =
  | { kind: "loading" }
  | { kind: "unsupported"; reason: string }
  | { kind: "needs-install" }
  | { kind: "off" }
  | { kind: "on" }
  | { kind: "busy" }
  | { kind: "error"; message: string }

const REASON_TEXT: Record<string, string> = {
  insecure: "Reminders need a secure (https) connection.",
  "no-push": "This browser does not support push notifications.",
  "no-service-worker": "Open the installed app once so reminders can turn on.",
}

/**
 * The push toggle for bill reminders. Requires a signed-in account (the
 * subscription is stored against it) and requests permission on a tap
 * (never on load), then subscribes this device for the daily cron.
 * On iOS the push APIs only exist in the installed Home Screen app, so the
 * card routes through the install guide first.
 */
export function RemindersCard({ className }: { className?: string }) {
  const auth = useAuth()
  const signedOut = auth.status !== "signed-in"
  const [phase, setPhase] = useState<Phase>({ kind: "loading" })
  const [permission, setPermission] = useState<
    NotificationPermission | "unsupported"
  >("default")
  const [deviceCount, setDeviceCount] = useState<number | null>(null)

  /** Each device keeps its own row, so phones and desktops both ping. */
  const refreshDeviceCount = async (cancelled = false) => {
    const client = getSupabaseClient()
    if (!client) return
    const { count } = await client
      .from("push_subscriptions")
      .select("*", { count: "exact", head: true })
    if (!cancelled) setDeviceCount(count ?? null)
  }

  useEffect(() => {
    let cancelled = false
    async function load() {
      const support = await pushSupport()
      if (cancelled) return
      setPermission(notificationPermission())
      if (!support.supported) {
        if (support.reason === "ios-install") {
          // iOS in a tab: install first, then enabling works directly in
          // the installed app.
          setPhase({ kind: "needs-install" })
        } else {
          setPhase({
            kind: "unsupported",
            reason: REASON_TEXT[support.reason] ?? "",
          })
        }
        return
      }
      if (signedOut) {
        setPhase({ kind: "off" })
        return
      }
      // If the browser re-issued this device's subscription, keep the
      // stored keys in sync before anything reads them.
      await refreshPushSubscription().catch(() => {})
      const sub = await getPushSubscription()
      if (cancelled) return
      setPhase(sub ? { kind: "on" } : { kind: "off" })
      await refreshDeviceCount(cancelled)
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [signedOut])

  const enable = async () => {
    setPhase({ kind: "busy" })
    try {
      await enablePush()
      setPhase({ kind: "on" })
      setPermission("granted")
      await refreshDeviceCount()
    } catch (e) {
      // enablePush throws with user-safe messages (sign-in requirement,
      // denied permission) — they must reach the user, not disappear.
      setPhase({
        kind: "error",
        message: e instanceof Error ? e.message : "Could not enable reminders",
      })
    }
  }

  const disable = async () => {
    setPhase({ kind: "busy" })
    try {
      await disablePush()
      setPhase({ kind: "off" })
      setPermission("default")
      setDeviceCount((n) => (n === null ? null : Math.max(0, n - 1)))
    } catch {
      setPhase({ kind: "on" })
    }
  }

  return (
    <section
      aria-label="Bill reminders"
      className={cn("rounded-xl border bg-card p-5 shadow-xs", className)}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
            <BellRing
              className="size-4 text-muted-foreground"
              aria-hidden="true"
            />
            Push reminders
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            A daily ping at 9 in the morning when a bill is coming due.
          </p>
        </div>
        {signedOut ? (
          <Button
            variant="outline"
            size="sm"
            disabled={!isAuthConfigured}
            onClick={() => void auth.signIn()}
          >
            <LogIn aria-hidden="true" />
            Sign in
          </Button>
        ) : phase.kind === "loading" || phase.kind === "busy" ? (
          <Loader2
            className="mt-1 size-4 shrink-0 animate-spin text-muted-foreground"
            aria-hidden="true"
          />
        ) : phase.kind === "on" ? (
          <Button variant="outline" size="sm" onClick={() => void disable()}>
            <BellOff aria-hidden="true" />
            Turn off
          </Button>
        ) : phase.kind === "off" || phase.kind === "error" ? (
          <Button size="sm" onClick={() => void enable()}>
            <BellRing aria-hidden="true" />
            Enable
          </Button>
        ) : null}
      </div>

      {signedOut ? (
        <p className="mt-3 rounded-lg bg-muted px-3 py-2.5 text-sm text-muted-foreground">
          Reminders live in your Track Taka account —{" "}
          {isAuthConfigured
            ? "sign in with Google to enable them."
            : "sign in once cloud sync is set up."}
        </p>
      ) : null}
      {phase.kind === "error" ? (
        <p
          className="mt-3 rounded-lg bg-expense/10 px-3 py-2.5 text-sm text-expense"
          role="alert"
        >
          {phase.message}
        </p>
      ) : null}
      {phase.kind === "unsupported" ? (
        <p className="mt-3 rounded-lg bg-muted px-3 py-2.5 text-sm text-muted-foreground">
          {phase.reason}
        </p>
      ) : null}
      {phase.kind === "needs-install" ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-muted px-3 py-2.5 text-sm text-muted-foreground">
          <span>
            On iPhone, reminders need the app installed: add Track Taka to your
            Home Screen, then come back here to enable them.
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void showInstallGuide()}
          >
            <Download aria-hidden="true" />
            Install app
          </Button>
        </div>
      ) : null}
      {phase.kind === "off" && permission === "denied" ? (
        <p className="mt-3 rounded-lg bg-expense/10 px-3 py-2.5 text-sm text-expense">
          Notifications are blocked for this site — allow them in the browser
          settings, then enable again.
        </p>
      ) : null}
      {phase.kind === "on" ? (
        <p className="mt-3 rounded-lg bg-income/10 px-3 py-2.5 text-sm text-foreground">
          Reminders are on for this device.
          {deviceCount !== null && deviceCount > 1
            ? ` ${deviceCount} devices receive reminders — enable on any other device to add it.`
            : " Enable on your other devices to remind them too."}
        </p>
      ) : null}
    </section>
  )
}
