"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { useRouter } from "next/navigation"
import type { Session } from "@supabase/supabase-js"
import { toast } from "sonner"

import { getLocalDataCounts, startSync, stopSync } from "@/lib/db"
import { ROUTES } from "@/lib/routes"

import {
  getSupabaseClient,
  isAuthConfigured,
  LAST_ACCOUNT_KEY,
  PENDING_MERGE_KEY,
  POST_LOGIN_KEY,
} from "./client"
import { signInWithGoogle } from "./sign-in"

export type AuthStatus = "loading" | "signed-out" | "signed-in"

type AuthContextValue = {
  status: AuthStatus
  userId: string | null
  email: string | null
  /** Display name from the Google profile, when signed in. */
  name: string | null
  /** Google profile photo, when signed in. */
  avatarUrl: string | null
  /** True while the stored session is being restored on load. */
  isLoading: boolean
  signIn: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue>({
  status: "loading",
  userId: null,
  email: null,
  name: null,
  avatarUrl: null,
  isLoading: true,
  signIn: async () => {},
})

/**
 * Google-only, optional auth. The app works fully signed out; signing in
 * starts cloud replication (see lib/db/replication.ts). Session state comes
 * from supabase-js, which persists it in localStorage so an installed PWA
 * still has a session offline.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter()
  const [status, setStatus] = useState<AuthStatus>("loading")
  const [user, setUser] = useState<{
    id: string
    email: string | null
    name: string | null
    avatarUrl: string | null
  } | null>(null)
  // Deduplicates the sign-in orchestration: getSession() and the auth state
  // change subscription can both report the same session.
  const lastSeenUserId = useRef<string | null>(null)

  /**
   * Runs once per account transition. Sync must start only after the merge
   * decision: starting it before "start fresh" would push wiped tombstones
   * into the new account's cloud tables.
   */
  const handleSignedIn = useCallback(
    async (userId: string) => {
      const client = getSupabaseClient()
      if (!client) return

      const pendingMerge = localStorage.getItem(PENDING_MERGE_KEY) === "1"
      const lastAccount = localStorage.getItem(LAST_ACCOUNT_KEY)
      localStorage.removeItem(PENDING_MERGE_KEY)
      localStorage.setItem(LAST_ACCOUNT_KEY, userId)

      // The redirect target only exists right after an OAuth round-trip;
      // plain reloads of a signed-in session must not navigate anywhere.
      const storedTarget = localStorage.getItem(POST_LOGIN_KEY)
      const isPostOAuth = storedTarget !== null
      if (storedTarget) localStorage.removeItem(POST_LOGIN_KEY)

      const startWith = async () => {
        try {
          await startSync(client)
        } catch (error) {
          console.error("Starting sync failed", error)
        }
        if (isPostOAuth) router.replace(storedTarget ?? ROUTES.overview)
      }

      // Own account again (reload, revisit, sign-out/sign-in): RxDB
      // reconciles both sides by document id, no decision needed.
      if (!pendingMerge || lastAccount === userId) {
        await startWith()
        return
      }

      const counts = await getLocalDataCounts()
      if (counts.total === 0) {
        await startWith()
        return
      }

      // Signing into an account this device hasn't seen while local data
      // exists: the user decides before anything is uploaded or wiped. The
      // SyncMergeDialog (mounted in the app shell) opens via URL param; the
      // param value tells it which account the device synced with last.
      const base = storedTarget ?? ROUTES.overview
      const joiner = base.includes("?") ? "&" : "?"
      const previous = encodeURIComponent(lastAccount ?? "first")
      router.replace(`${base}${joiner}sync-merge=${previous}`)
    },
    [router]
  )

  useEffect(() => {
    const client = getSupabaseClient()
    if (!client) {
      if (!isAuthConfigured) {
        console.warn("Supabase env vars missing — cloud sync is disabled.")
      }
      // Deferred by a tick: the effect body must not setState synchronously.
      // Sign-in surfaces hide themselves while loading, so one extra tick
      // of "loading" is invisible.
      const timer = window.setTimeout(() => setStatus("signed-out"), 0)
      return () => window.clearTimeout(timer)
    }

    let active = true

    function applySession(session: Session | null) {
      const userId = session?.user.id ?? null
      if (userId) {
        // Google identities carry the profile in user_metadata.
        const meta = session?.user.user_metadata ?? {}
        const name =
          (typeof meta.full_name === "string" && meta.full_name) ||
          (typeof meta.name === "string" && meta.name) ||
          null
        const avatarUrl =
          typeof meta.avatar_url === "string" && meta.avatar_url
            ? meta.avatar_url
            : typeof meta.picture === "string" && meta.picture
              ? meta.picture
              : null
        setUser({
          id: userId,
          email: session?.user.email ?? null,
          name,
          avatarUrl,
        })
        setStatus("signed-in")
        if (lastSeenUserId.current !== userId) {
          lastSeenUserId.current = userId
          void handleSignedIn(userId)
        }
      } else {
        lastSeenUserId.current = null
        setUser(null)
        setStatus("signed-out")
        stopSync()
      }
    }

    void client.auth
      .getSession()
      .then(({ data }) => {
        if (active) applySession(data.session)
      })
      .catch(() => {
        if (active) setStatus("signed-out")
      })

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, session) => {
      if (active) applySession(session)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [handleSignedIn])

  const signIn = useCallback(async () => {
    try {
      await signInWithGoogle()
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Couldn't start Google sign-in"
      )
    }
  }, [])

  const value: AuthContextValue = {
    status,
    userId: user?.id ?? null,
    email: user?.email ?? null,
    name: user?.name ?? null,
    avatarUrl: user?.avatarUrl ?? null,
    isLoading: status === "loading",
    signIn,
  }

  return <AuthContext value={value}>{children}</AuthContext>
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext)
}
