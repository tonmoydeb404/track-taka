// Shared VAPID setup for Edge Functions that deliver web push.
//
// Keys come from the environment in either format:
//   - the library's own JWKS: {"publicKey": {kty…}, "privateKey": {…}}
//     (what `deno run jsr:@negrel/webpush/cmd/generate-vapid-keys.ts` emits)
//   - `npx web-push generate-vapid-keys` output (base64url strings)
//
// Secrets: supabase secrets set VAPID_PUBLIC_KEY=… VAPID_PRIVATE_KEY=…
// (or VAPID_JWKS='{"publicKey":…,"privateKey":…}').

import * as webpush from "jsr:@negrel/webpush@0.5.0"

export { webpush }

function decodeBase64Url(value: string): Uint8Array {
  const raw = atob(value.replace(/-/g, "+").replace(/_/g, "/"))
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

function encodeBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")
}

/**
 * `npx web-push generate-vapid-keys` emits base64url strings; the library
 * imports EC JWKS. The public key is the uncompressed P-256 point
 * (0x04 || X || Y), the private key the raw 32-byte d.
 */
function webPushKeysToJwks(publicKeyB64u: string, privateKeyB64u: string) {
  const pub = decodeBase64Url(publicKeyB64u)
  const priv = decodeBase64Url(privateKeyB64u)
  if (pub.length !== 65 || pub[0] !== 0x04) {
    throw new Error("VAPID public key is not an uncompressed P-256 point")
  }
  const x = encodeBase64Url(pub.subarray(1, 33))
  const y = encodeBase64Url(pub.subarray(33, 65))
  return {
    publicKey: {
      kty: "EC",
      crv: "P-256",
      x,
      y,
      ext: true,
    },
    // Deno's importKeyEC validates x/y even when d is present (RFC 7518 §6.1:
    // EC private JWKs carry the public point), so the private JWK needs them.
    privateKey: {
      kty: "EC",
      crv: "P-256",
      x,
      y,
      d: encodeBase64Url(priv),
      ext: true,
    },
  }
}

function vapidJwksFromEnv() {
  const raw = Deno.env.get("VAPID_JWKS")
  if (raw) return JSON.parse(raw)
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY")
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY")
  if (!publicKey || !privateKey) {
    throw new Error(
      "Missing VAPID keys: set VAPID_JWKS or VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY"
    )
  }
  return webPushKeysToJwks(publicKey, privateKey)
}

export const vapidKeys = await webpush.importVapidKeys(vapidJwksFromEnv(), {
  extractable: false,
})

export const appServer = await webpush.ApplicationServer.new({
  contactInformation: Deno.env.get("VAPID_SUBJECT") ?? "mailto:track-taka@app",
  vapidKeys,
})
