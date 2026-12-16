"use client"

// Web Push plumbing: capability checks, permission + subscription lifecycle
// and the service-worker registration. Delivery is the standard Web Push
// protocol with VAPID keys — no third-party service and nothing to pay for.
//
// iOS only permits push for the PWA once it is installed to the Home Screen
// (iOS 16.4+) — in a browser tab PushManager and Notification don't even
// exist. `pushSupport` therefore reports that install requirement BEFORE
// probing capabilities, so the UI can offer the install path instead of a
// misleading "this browser does not support push notifications".

import { getSupabaseClient, SUPABASE_PROJECT_URL } from "@/lib/auth/client"

const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? ""

export type PushSupport =
  | { supported: true }
  | {
      supported: false
      reason: "insecure" | "no-push" | "no-service-worker" | "ios-install"
    }

/** iOS detection, including iPadOS 13+ reporting itself as a Mac. */
function isIos(): boolean {
  if (typeof navigator === "undefined") return false
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  )
}

/** The app runs as an installed app (Home Screen web app on iOS, a desktop
 * install or standalone Android elsewhere). */
function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    (navigator as { standalone?: boolean }).standalone === true
  )
}

/**
 * getRegistration() resolves null while the registrar is still mid-flight on
 * a first visit. A short bounded wait keeps that race from flipping the UI
 * into a wrong "not supported" state; dev (which never registers a worker)
 * still terminates within ~1.5s.
 */
async function findServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const registration = await navigator.serviceWorker.getRegistration()
    if (registration) return registration
    await new Promise((resolve) => setTimeout(resolve, 300))
  }
  return null
}

export async function pushSupport(): Promise<PushSupport> {
  if (typeof window === "undefined") {
    return { supported: false, reason: "no-push" }
  }
  if (!window.isSecureContext) {
    return { supported: false, reason: "insecure" }
  }
  // iOS gates Web Push behind the installed app: in a tab the push APIs are
  // undefined, so this check must come before the capability probe or the
  // card would say "not supported" instead of offering install.
  if (isIos() && !isStandalone()) {
    return { supported: false, reason: "ios-install" }
  }
  if (
    !VAPID_PUBLIC_KEY ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    return { supported: false, reason: "no-push" }
  }
  try {
    const registration = await findServiceWorker()
    if (!registration) return { supported: false, reason: "no-service-worker" }
  } catch {
    return { supported: false, reason: "no-service-worker" }
  }
  return { supported: true }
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
  const registration = await findServiceWorker()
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

function firstMatch(
  ua: string,
  pairs: ReadonlyArray<readonly [RegExp, string]>
): string | null {
  for (const [pattern, label] of pairs) {
    if (pattern.test(ua)) return label
  }
  return null
}

/** Chromium's User-Agent Client Hints — not in the standard DOM types, and
 * absent on Safari/Firefox (and every iOS browser, which are all WebKit). */
type UADataHints = { model?: string; platformVersion?: string }
type UAData = {
  platform: string
  getHighEntropyValues(hints: string[]): Promise<UADataHints>
}

function browserLabel(ua: string): string {
  // iOS browsers all share WebKit, so their brand tokens (CriOS, …) must be
  // matched before the generic Safari fallback; SamsungBrowser and EdgA/
  // (Edge on Android) carry a Chrome/ token and must match before it too.
  return (
    firstMatch(ua, [
      [/EdgiOS\//, "Edge"],
      [/FxiOS\//, "Firefox"],
      [/CriOS\//, "Chrome"],
      [/EdgA?\//, "Edge"],
      [/SamsungBrowser\//, "Samsung Internet"],
      [/OPR\//, "Opera"],
      [/Firefox\//, "Firefox"],
      [/Chrome\//, "Chrome"],
      [/Safari\//, "Safari"],
    ]) ?? "Browser"
  )
}

/** Windows 11 reports platformVersion ≥ 13 through client hints; Windows 10
 * reports 1.x–12.x. */
function windowsLabel(platformVersion?: string): string {
  const major = Number.parseInt(platformVersion?.split(".")[0] ?? "", 10)
  return Number.isFinite(major) && major >= 13 ? "Windows 11" : "Windows 10"
}

/** Android hands back marketing names ("Pixel 8") or factory codes
 * ("SM-S918B"); give Samsung codes their brand so rows stay readable. */
function modelLabel(model: string): string {
  const trimmed = model.trim()
  if (!trimmed) return "Android"
  if (/^SM-[A-Z]\d{4}[A-Z]?$/i.test(trimmed)) {
    return `Samsung ${trimmed.toUpperCase()}`
  }
  return trimmed
}

/**
 * A short human-readable label for this device, stored with the subscription
 * so Settings → Notifications can tell devices apart. Chromium answers with
 * the real device model (Android) or the Windows edition via high-entropy
 * client hints; everything else falls back to the user agent, where
 * iPhone/iPad is as specific as the platform allows. Two same-browser
 * same-platform devices can still collide — the per-device nickname covers
 * those.
 */
async function deviceLabel(): Promise<string> {
  const ua = navigator.userAgent
  const browser = browserLabel(ua)

  const uaData = (navigator as Navigator & { userAgentData?: UAData })
    .userAgentData
  if (uaData?.getHighEntropyValues) {
    try {
      const hints = await uaData.getHighEntropyValues([
        "model",
        "platformVersion",
      ])
      if (uaData.platform === "Android" && hints.model) {
        return `${browser} · ${modelLabel(hints.model)}`
      }
      if (uaData.platform === "Windows") {
        return `${browser} · ${windowsLabel(hints.platformVersion)}`
      }
      // macOS/Linux expose no model hint — fall through to the UA.
    } catch {
      // Hints denied or failed — fall through to the user agent.
    }
  }

  const platform =
    firstMatch(ua, [
      [/iPhone|iPod/, "iPhone"],
      [/iPad/, "iPad"],
      [/Android/, "Android"],
      [/Windows/, "Windows"],
      [/Macintosh/, "Mac"],
      [/Linux/, "Linux"],
    ]) ??
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1
      ? "iPad" // iPadOS 13+ reports itself as a Mac
      : "Computer")
  return `${browser} · ${platform}`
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
      device_name: await deviceLabel(),
    },
    { onConflict: "endpoint" }
  )

  // First-time grant: deliver a welcome push immediately, so the very first
  // thing the user sees is proof that reminders work end-to-end. Best
  // effort — a missed welcome costs nothing; the first real reminder uses
  // the same subscription anyway. The device's own secret authorizes the
  // call (same pattern as the worker's snooze button).
  if (wasFirstGrant) {
    const projectUrl = SUPABASE_PROJECT_URL
    if (projectUrl) {
      await fetch(`${projectUrl}/functions/v1/bill-action`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ endpoint, secret, action: "welcome" }),
      }).catch(() => {})
    }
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
      device_name: await deviceLabel(),
    })
    .eq("endpoint", sub.endpoint)
}
