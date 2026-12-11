import { getLocalDataCounts } from "@/lib/db"

import { getSupabaseClient, PENDING_MERGE_KEY, POST_LOGIN_KEY } from "./client"

/**
 * Kicks off the Google sign-in round-trip (redirect flow — the page unloads).
 * Before leaving, it remembers where to return to and, when this device
 * already holds data, flags that the account sign-in may need a merge
 * decision afterwards. The /auth/callback page and the AuthProvider pick
 * both flags up once the session is established.
 */
export async function signInWithGoogle(): Promise<void> {
  const client = getSupabaseClient()
  if (!client) {
    throw new Error("Cloud sync isn't set up in this build yet.")
  }

  // Return to the dashboard screen the sign-in was started from. The landing
  // page and other public routes always return to the app itself.
  if (window.location.pathname.startsWith("/dashboard")) {
    localStorage.setItem(
      POST_LOGIN_KEY,
      `${window.location.pathname}${window.location.search}`
    )
  }

  const counts = await getLocalDataCounts()
  if (counts.total > 0) {
    localStorage.setItem(PENDING_MERGE_KEY, "1")
  }

  const { error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${window.location.origin}/auth/callback` },
  })
  if (error) throw error
}
