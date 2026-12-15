"use client"

// Web Push plumbing: capability checks, permission + subscription lifecycle
// and the service-worker registration. Delivery is the standard Web Push
// protocol with VAPID keys — no third-party service and nothing to pay for.
//
// iOS only permits push for the PWA once it is installed to the Home Screen
// (iOS 16.4+); `pushSupport` reports that so the UI can explain it instead
// of failing mysteriously.

import { getSupabaseClient } from "@/lib/auth/client"

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""

export type PushSupport =
  | { supported: true; iosNeedsInstall: boolean }
  | { supported: false; reason: "insecure" | "no-push" | "no-service-worker" }

/** iOS detection for the install-to-home-screen hint. */
function isIos(): boolean {
  if (typeof navigator === "undefined") return false
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  )
}

export async function pushSupport(): Promise<PushSupport> {
  if (typeof window === "undefined") {
    return { supported: false, reason: "no-push" }
  }
  if (
    !VAPID_PUBLIC_KEY ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    return { supported: false, reason: "no-push" }
  }
  if (!window.isSecureContext) {
    return { supported: false, reason: "insecure" }
  }
  try {
    const registration = await navigator.serviceWorker.getRegistration()
    if (!registration) return { supported: false, reason: "no-service-worker" }
  } catch {
    return { supported: false, reason: "no-service-worker" }
  }
  const installed =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as { standalone?: boolean }).standalone === true
  return {
    supported: true,
    iosNeedsInstall: isIos() && !installed,
  }
}

/** Current permission without prompting. */
export function notificationPermission():
  NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported"
  }
  return Notification.permission
}

/** The active subscription on this device, or null. */
export async function getPushSubscription(): Promise<PushSubscriptionJSON | null> {
  const registration = await navigator.serviceWorker.getRegistration()
  const sub = (await registration?.pushManager.getSubscription()) ?? null
  return sub ? sub.toJSON() : null
}

async function serviceWorkerReady(): Promise<ServiceWorkerRegistration> {
  const registration = await navigator.serviceWorker.getRegistration()
  if (!registration) {
    throw new Error("The app is still registering its service worker")
  }
  return registration
}

function vapidApplicationServerKey(): Uint8Array<ArrayBuffer> {
  const raw = atob(VAPID_PUBLIC_KEY.replace(/-/g, "+").replace(/_/g, "/"))
  const key = new Uint8Array(new ArrayBuffer(raw.length))
  for (let i = 0; i < raw.length; i++) key[i] = raw.charCodeAt(i)
  return key
}

/**
 * Asks for permission (must be a user gesture), subscribes this device and
 * stores the subscription — with a per-device secret the service worker
 * later presents when acting on notification buttons.
 */
export async function enablePush(): Promise<void> {
  // Capture before prompting: a *first* grant earns the welcome push.
  const permissionBefore = notificationPermission()
  const permission = await Notification.requestPermission()
  if (permission !== "granted") {
    throw new Error("Notification permission was not granted")
  }
  const registration = await serviceWorkerReady()
  const existing = await registration.pushManager.getSubscription()
  const sub =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: vapidApplicationServerKey(),
    }))

  const wasFirstGrant = permissionBefore === "default"

  const client = getSupabaseClient()
  if (!client) throw new Error("Sign in first to receive bill reminders")
  const { data: userData } = await client.auth.getUser()
  const userId = userData?.user?.id
  if (!userId) throw new Error("Sign in first to receive bill reminders")

  const json = sub.toJSON()
  const endpoint = json.endpoint
  if (!endpoint) throw new Error("The subscription has no endpoint")
  // A random secret the service worker quotes when acting on buttons —
  // knowing it is enough to settle/snooze that one device's bills.
  const secret = crypto.randomUUID()

  await client.from("push_subscriptions").upsert(
    {
      user_id: userId,
      endpoint,
      p256dh: String(json.keys?.p256dh ?? ""),
      auth: String(json.keys?.auth ?? ""),
      secret,
    },
    { onConflict: "endpoint" }
  )

  // First-time grant: deliver a welcome push immediately, so the very first
  // thing the user sees is proof that reminders work end-to-end. Best
  // effort — a missed welcome costs nothing; the first real reminder uses
  // the same subscription anyway.
  if (wasFirstGrant) {
    await client.functions
      .invoke("push-test", { body: { action: "welcome", endpoint } })
      .catch(() => {})
  }
}

/** Subscribes out and deletes the row. */
export async function disablePush(): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration()
  const sub = await registration?.pushManager.getSubscription()
  const endpoint = sub?.endpoint
  await sub?.unsubscribe()
  const client = getSupabaseClient()
  if (client && endpoint) {
    await client.from("push_subscriptions").delete().eq("endpoint", endpoint)
  }
}

/** Called from the page on load so a refreshed subscription stays current. */
export async function refreshPushSubscription(): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration()
  const sub = await registration?.pushManager.getSubscription()
  if (!sub) return
  const client = getSupabaseClient()
  if (!client) return
  await client
    .from("push_subscriptions")
    .update({
      p256dh: String(sub.toJSON().keys?.p256dh ?? ""),
      auth: String(sub.toJSON().keys?.auth ?? ""),
    })
    .eq("endpoint", sub.endpoint)
}

/** Direct test push to this user's devices (proves delivery works). */
export async function sendTestPush(): Promise<void> {
  const client = getSupabaseClient()
  if (!client) throw new Error("Sign in first to receive bill reminders")
  const { error } = await client.functions.invoke("push-test", {
    body: { action: "send" },
  })
  if (error) throw await functionsErrorToMessage(error)
}

/** Queues a bill's reminder through the real pipeline (queue → drain → push). */
export async function queueBillReminderTest(billId: string): Promise<void> {
  const client = getSupabaseClient()
  if (!client) throw new Error("Sign in first to receive bill reminders")
  const { error } = await client.functions.invoke("push-test", {
    body: { action: "queue-bill", billId },
  })
  if (error) throw await functionsErrorToMessage(error)
}

/** FunctionsHttpError bodies carry our user-safe {error} messages. */
async function functionsErrorToMessage(
  error: Error & { context?: Response }
): Promise<Error> {
  try {
    const body = (await error.context?.json()) as { error?: string } | null
    if (body?.error) return new Error(body.error)
  } catch {
    // fall through to the generic message
  }
  return new Error(error.message || "Could not run the test")
}
