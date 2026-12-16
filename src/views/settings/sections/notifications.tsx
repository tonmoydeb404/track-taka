"use client"

import { useEffect, useState } from "react"
import {
  BellOff,
  BellRing,
  Download,
  LogIn,
  Pencil,
  Trash2,
} from "lucide-react"
import { format } from "date-fns"
import { toast } from "sonner"

import { showInstallGuide } from "@/components/pwa"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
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
import { getSupabaseClient, isAuthConfigured } from "@/lib/auth/client"
import { useModalParam } from "@/hooks"
import {
  disablePush,
  enablePush,
  getPushSubscription,
  notificationPermission,
  pushSupport,
  refreshPushSubscription,
} from "@/lib/push"

import {
  SettingsActionRow,
  SettingsDetailHeader,
  SettingsGroup,
  SettingsRow,
} from "../components/settings-ui"

type DeviceRow = {
  id: string
  endpoint: string
  device_name: string
  /** User-set, optional — shown instead of the auto label. */
  nickname: string | null
  created_at: string
}

/** Push state on THIS device — the devices list is independent of it, so a
 * browser that can't push (Firefox, a tab on iOS) can still manage the
 * account's other devices. */
type ThisDevice =
  | { kind: "loading" }
  | { kind: "unsupported"; reason: string }
  | { kind: "needs-install" }
  | { kind: "ready"; on: boolean }

const UNSUPPORTED_TEXT: Record<string, string> = {
  insecure: "Reminders need a secure (https) connection.",
  "no-push": "This browser does not support push notifications.",
  "no-service-worker": "Open the installed app once so reminders can turn on.",
}

/**
 * Settings → Notifications. Bill reminders are per device: this page shows
 * the state on this device (enable/disable) and lists every device the
 * account pushes to, with a remove action per row. Removing a device only
 * unsubscribes it from reminders — bills and data are untouched.
 */
export function NotificationsSection() {
  const auth = useAuth()
  const signedIn = auth.status === "signed-in"
  const [device, setDevice] = useState<ThisDevice>({ kind: "loading" })
  const [permission, setPermission] = useState<
    NotificationPermission | "unsupported"
  >("default")
  const [devices, setDevices] = useState<DeviceRow[] | null>(null)
  const [currentEndpoint, setCurrentEndpoint] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const rename = useModalParam("rename-device")
  const deviceToRename = devices?.find((row) => row.id === rename.raw) ?? null

  async function reloadDevices(): Promise<void> {
    const client = getSupabaseClient()
    if (!client) return
    const { data, error } = await client
      .from("push_subscriptions")
      .select("id, endpoint, device_name, nickname, created_at")
      .order("created_at")
    if (error) {
      setDevices(null)
      return
    }
    setDevices((data ?? []) as DeviceRow[])
  }

  useEffect(() => {
    let cancelled = false
    async function load() {
      setDevice({ kind: "loading" })
      setDevices(null)
      setCurrentEndpoint(null)
      setPermission(notificationPermission())
      if (!signedIn) return
      const support = await pushSupport()
      if (cancelled) return
      if (!support.supported) {
        setDevice(
          support.reason === "ios-install"
            ? { kind: "needs-install" }
            : {
                kind: "unsupported",
                reason: UNSUPPORTED_TEXT[support.reason] ?? "",
              }
        )
        await reloadDevices()
        return
      }
      // If the browser re-issued this device's subscription, keep the stored
      // keys (and label) in sync before anything reads them.
      await refreshPushSubscription().catch(() => {})
      const sub = await getPushSubscription()
      if (cancelled) return
      setCurrentEndpoint(sub?.endpoint ?? null)
      setDevice({ kind: "ready", on: Boolean(sub) })
      await reloadDevices()
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [signedIn])

  const turnOn = async () => {
    setBusy(true)
    try {
      await enablePush()
      const sub = await getPushSubscription()
      setCurrentEndpoint(sub?.endpoint ?? null)
      setPermission("granted")
      setDevice({ kind: "ready", on: true })
      await reloadDevices()
    } catch (e) {
      toast.error("Could not enable reminders", {
        description: e instanceof Error ? e.message : undefined,
      })
    } finally {
      setBusy(false)
    }
  }

  const turnOff = async () => {
    setBusy(true)
    try {
      await disablePush()
      setCurrentEndpoint(null)
      setDevice({ kind: "ready", on: false })
      await reloadDevices()
    } catch {
      toast.error("Could not disable reminders")
    } finally {
      setBusy(false)
    }
  }

  const removeDevice = async (row: DeviceRow) => {
    setBusy(true)
    try {
      const client = getSupabaseClient()
      if (!client) return
      if (row.endpoint === currentEndpoint) {
        // This device: unsubscribe the browser too, not just the row.
        await disablePush()
        setCurrentEndpoint(null)
        setDevice({ kind: "ready", on: false })
      } else {
        const { error } = await client
          .from("push_subscriptions")
          .delete()
          .eq("id", row.id)
        if (error) throw new Error(error.message)
      }
      await reloadDevices()
    } catch (e) {
      toast.error("Could not remove the device", {
        description: e instanceof Error ? e.message : undefined,
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <SettingsDetailHeader
        icon={BellRing}
        title="Notifications"
        description="Bill reminders reach every device you enable — turn off the ones you no longer carry."
      />

      {auth.isLoading ? (
        <SettingsGroup>
          <SettingsRow label="Checking session…" />
        </SettingsGroup>
      ) : !signedIn ? (
        <SettingsGroup
          title="Bill reminders"
          note="Reminders are stored with your Track Taka account — one entry per device."
        >
          <SettingsActionRow
            icon={<LogIn className="size-5" aria-hidden="true" />}
            label="Log in with Google"
            description="Sign in to manage which devices get reminders"
            disabled={!isAuthConfigured}
            onClick={() => void auth.signIn()}
          />
        </SettingsGroup>
      ) : (
        <>
          <SettingsGroup title="This device">
            {device.kind === "loading" ? (
              <SettingsRow
                label="Push reminders"
                description="Checking this device…"
              />
            ) : device.kind === "unsupported" ? (
              <SettingsRow label="Push reminders" description={device.reason} />
            ) : device.kind === "needs-install" ? (
              <>
                <SettingsRow
                  label="Push reminders"
                  description="On iPhone, push works only in the installed app — add Track Taka to your Home Screen first."
                />
                <SettingsActionRow
                  icon={<Download className="size-5" aria-hidden="true" />}
                  label="Install app"
                  description="Then enable reminders right here"
                  chevron={false}
                  onClick={() => void showInstallGuide()}
                />
              </>
            ) : (
              <SettingsActionRow
                icon={
                  device.on ? (
                    <BellOff className="size-5" aria-hidden="true" />
                  ) : (
                    <BellRing className="size-5" aria-hidden="true" />
                  )
                }
                label={device.on ? "Turn off reminders" : "Turn on reminders"}
                description={
                  device.on
                    ? "This device receives bill reminders"
                    : permission === "denied"
                      ? "Notifications are blocked for this site — allow them in the browser settings, then try again."
                      : "A daily ping at 9 in the morning when a bill is coming due"
                }
                chevron={false}
                disabled={busy || (permission === "denied" && !device.on)}
                onClick={() => void (device.on ? turnOff() : turnOn())}
              />
            )}
          </SettingsGroup>

          <SettingsGroup
            title="Devices"
            note="Rename a device to tell two similar ones apart. Removing one stops reminders there — your bills and data are untouched."
          >
            {devices === null ? (
              <SettingsRow label="Devices" description="Loading…" />
            ) : devices.length === 0 ? (
              <SettingsRow
                label="No devices yet"
                description="Turn on reminders on any device to add it here."
              />
            ) : (
              devices.map((row) => {
                const title =
                  row.nickname?.trim() || row.device_name || "Device"
                const detail = [
                  row.nickname?.trim() ? row.device_name || null : null,
                  `Added ${format(new Date(row.created_at), "MMM d, yyyy")}`,
                  row.endpoint === currentEndpoint ? "This device" : null,
                ]
                  .filter(Boolean)
                  .join(" · ")
                return (
                  <SettingsRow key={row.id} label={title} description={detail}>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Rename ${title}`}
                      disabled={busy}
                      onClick={() => rename.open(row.id)}
                    >
                      <Pencil
                        className="text-muted-foreground"
                        aria-hidden="true"
                      />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove reminders for ${title}`}
                      disabled={busy}
                      onClick={() => void removeDevice(row)}
                    >
                      <Trash2
                        className="text-muted-foreground"
                        aria-hidden="true"
                      />
                    </Button>
                  </SettingsRow>
                )
              })
            )}
          </SettingsGroup>
        </>
      )}

      <ResponsiveDialog
        mode="dialog"
        open={rename.isOpen}
        onOpenChange={(open) => !open && rename.close()}
      >
        <ResponsiveDialogContent dialogClassName="sm:max-w-md">
          {/* Remounts per open so the input starts from the stored name. */}
          {rename.isOpen && deviceToRename ? (
            <RenameDeviceDialogContent
              key={rename.session}
              device={deviceToRename}
              onClose={rename.close}
              onSaved={reloadDevices}
            />
          ) : null}
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </div>
  )
}

/**
 * Rename one device. The auto label (`device_name`, from client hints / the
 * user agent) stays as the fallback shown in the dialog; saving an empty
 * input clears the nickname and falls back to it.
 */
function RenameDeviceDialogContent({
  device,
  onClose,
  onSaved,
}: {
  device: DeviceRow
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [value, setValue] = useState(device.nickname ?? "")
  const [busy, setBusy] = useState(false)

  const save = async () => {
    setBusy(true)
    try {
      const client = getSupabaseClient()
      if (!client) return
      const { error } = await client
        .from("push_subscriptions")
        .update({ nickname: value.trim() || null })
        .eq("id", device.id)
      if (error) throw new Error(error.message)
      await onSaved()
      onClose()
    } catch (e) {
      toast.error("Could not rename the device", {
        description: e instanceof Error ? e.message : undefined,
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle>Rename device</ResponsiveDialogTitle>
        <ResponsiveDialogDescription>
          {device.device_name || "Device"} · added{" "}
          {format(new Date(device.created_at), "MMM d, yyyy")}
        </ResponsiveDialogDescription>
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <Input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="e.g. Tonmoy's phone"
            maxLength={40}
            autoFocus
          />
          <p className="mt-2 text-sm text-muted-foreground">
            Leave empty to fall back to the automatic name.
          </p>
        </form>
      </ResponsiveDialogBody>
      <ResponsiveDialogFooter>
        <Button variant="outline" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button onClick={() => void save()} disabled={busy}>
          Save
        </Button>
      </ResponsiveDialogFooter>
    </>
  )
}
