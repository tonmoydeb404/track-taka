"use client"

import { CloudCog, LogIn, LogOut, UserRound } from "lucide-react"

import { SignOutDialog } from "@/components/auth"
import { SyncStatus } from "@/components/layout/sync-status"
import { useAuth } from "@/lib/auth"
import { isAuthConfigured } from "@/lib/auth/client"
import { useModalParam } from "@/hooks"

import {
  SettingsActionRow,
  SettingsDetailHeader,
  SettingsGroup,
  SettingsRow,
} from "../components/settings-ui"

/**
 * Google account + cloud sync. Sign-in is optional everywhere: signed out
 * this page only offers the upgrade, signed in it manages the account and
 * shows the live sync state. Sign-out asks what to do with the device copy.
 */
export function AccountSection() {
  const auth = useAuth()
  const signOutModal = useModalParam("sign-out")

  return (
    <div className="flex flex-col gap-8">
      <SettingsDetailHeader
        icon={UserRound}
        title="Account"
        description="Sign in to back up your records and use Track Taka on every device."
      />

      {auth.isLoading ? (
        <SettingsGroup>
          <SettingsRow label="Checking session…" />
        </SettingsGroup>
      ) : auth.status === "signed-out" ? (
        <SettingsGroup
          title="Google account"
          note={
            isAuthConfigured
              ? "Nothing leaves this device until you sign in. After signing in, your records sync automatically — including the ones you added while signed out."
              : "Cloud sync isn't set up in this build yet."
          }
        >
          <SettingsActionRow
            icon={<LogIn className="size-5" />}
            label="Log in with Google"
            description="Backs up your data and syncs it across devices"
            disabled={!isAuthConfigured}
            onClick={() => void auth.signIn()}
          />
        </SettingsGroup>
      ) : (
        <>
          <SettingsGroup title="Account">
            <SettingsRow
              label={auth.email ?? "Google account"}
              description="Signed in with Google"
            >
              <UserRound className="size-5" aria-hidden="true" />
            </SettingsRow>
            <SettingsActionRow
              icon={<LogOut className="size-5" />}
              label="Sign out"
              description="Choose what happens to the copy on this device"
              chevron={false}
              onClick={signOutModal.open}
            />
          </SettingsGroup>

          <SettingsGroup
            title="Sync"
            note={
              <>
                Only your Google account can read these records — enforced by
                row-level security on the server. Read the{" "}
                <a
                  href="/privacy"
                  className="underline underline-offset-2 hover:text-foreground"
                >
                  privacy policy
                </a>{" "}
                and the{" "}
                <a
                  href="/terms"
                  className="underline underline-offset-2 hover:text-foreground"
                >
                  terms &amp; conditions
                </a>
                .
              </>
            }
          >
            <SettingsRow
              label="Status"
              description="Keeps running in the background, online or off"
            >
              <SyncStatus />
            </SettingsRow>
            <SettingsRow
              label="Encryption"
              description="Sent over HTTPS; readable only by your account on the server"
            >
              <CloudCog className="size-5" aria-hidden="true" />
            </SettingsRow>
          </SettingsGroup>
        </>
      )}

      <SignOutDialog />
    </div>
  )
}
