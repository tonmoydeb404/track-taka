import { createClient, type SupabaseClient } from "@supabase/supabase-js"

// Public keys by design: the anon key ships in the client bundle and access
// is scoped by row level security on the server. Never put the service-role
// key here.
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

/** False until .env.local carries the Supabase project keys. */
export const isAuthConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)

/** Project root URL (https://<ref>.supabase.co) — used for function calls. */
export const SUPABASE_PROJECT_URL = SUPABASE_URL

let client: SupabaseClient | null = null

/**
 * Browser-only Supabase singleton. Returns null when the project keys are
 * missing, so every sign-in surface can degrade with a hint instead of
 * crashing the app.
 *
 * detectSessionInUrl is off on purpose: the /auth/callback page exchanges
 * the PKCE code explicitly, which keeps the OAuth round-trip deterministic
 * (no race between the implicit exchange and the page's own handling).
 */
export function getSupabaseClient(): SupabaseClient | null {
  if (typeof window === "undefined") return null
  if (!isAuthConfigured) return null
  client ??= createClient(SUPABASE_URL as string, SUPABASE_ANON_KEY as string, {
    auth: {
      flowType: "pkce",
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  })
  return client
}

// localStorage flags that carry sign-in state across the OAuth redirect
// (the page unloads during Google sign-in, so in-memory state is lost).

/** Google user id of the account last signed in on this device. */
export const LAST_ACCOUNT_KEY = "track-taka:last-account"
/** Set before the redirect when local data may need a merge decision. */
export const PENDING_MERGE_KEY = "track-taka:pending-merge"
/** Where to send the browser after the /auth/callback exchange. */
export const POST_LOGIN_KEY = "track-taka:post-login"
