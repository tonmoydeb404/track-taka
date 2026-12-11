"use client"

import { useEffect, useRef } from "react"
import { useRouter } from "next/navigation"
import { Loader } from "lucide-react"
import { toast } from "sonner"

import { getSupabaseClient } from "@/lib/auth"
import { ROUTES } from "@/lib/routes"

/**
 * OAuth landing page. Google redirects back here with a PKCE `?code=`; the
 * exchange happens explicitly (detectSessionInUrl is off). Navigation after
 * a successful exchange is owned by the AuthProvider, which knows about the
 * post-login target and any pending merge decision.
 */
export default function AuthCallbackPage() {
  const router = useRouter()
  // React strict mode mounts effects twice; the exchange must run once.
  const handled = useRef(false)

  useEffect(() => {
    if (handled.current) return
    handled.current = true

    const client = getSupabaseClient()
    if (!client) {
      router.replace(ROUTES.overview)
      return
    }

    const url = new URL(window.location.href)
    const code = url.searchParams.get("code")
    const oauthError =
      url.searchParams.get("error_description") ?? url.searchParams.get("error")

    async function fail(message: string) {
      toast.error(message)
      router.replace(ROUTES.overview)
    }

    async function run() {
      if (oauthError) {
        await fail("Google sign-in was cancelled or failed.")
        return
      }
      if (!code) {
        // No code in the URL: either the session already exists (revisit) or
        // the redirect was tampered with.
        const { data } = await client!.auth.getSession()
        if (data.session) router.replace(ROUTES.overview)
        else await fail("Sign-in didn't complete. Please try again.")
        return
      }
      try {
        await client!.auth.exchangeCodeForSession(code)
        // Success: the AuthProvider takes over and navigates. If its session
        // event is somehow missed, the fallback below still moves the user on.
        window.setTimeout(() => {
          if (window.location.pathname === "/auth/callback") {
            router.replace(ROUTES.overview)
          }
        }, 4_000)
      } catch {
        await fail("Sign-in didn't complete. Please try again.")
      }
    }

    void run()
  }, [router])

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-background text-foreground">
      <Loader className="size-6 animate-spin text-muted-foreground" />
      <p className="text-sm text-muted-foreground">Signing you in…</p>
    </div>
  )
}
