import type { Metadata } from "next"

import { LegalDocument, LegalSection } from "@/components/common"

export const metadata: Metadata = {
  title: "Privacy policy",
  description:
    "What Track Taka stores on your device, what cloud sync uploads, and who can see it.",
}

export default function PrivacyPage() {
  return (
    <LegalDocument
      title="Privacy policy"
      description="Track Taka is local-first: your records live on your device, and cloud sync is optional."
      updated="11 December 2026"
    >
      <LegalSection id="local" title="On your device">
        <p>
          Track Taka runs entirely in your browser. Accounts, transactions,
          budgets, notes and settings are stored in your browser&rsquo;s own
          storage on the device you use. The app works fully without an account,
          and nothing leaves your device unless you turn on cloud sync.
        </p>
        <p>
          There is no analytics and no tracking on this site or in the app.
          Backups you export are plain files that you keep; importing one reads
          it on your device only.
        </p>
        <p>
          Clearing site data for this address deletes everything the app has
          stored locally. Keep a backup if you want to be able to restore it.
        </p>
      </LegalSection>

      <LegalSection id="cloud" title="Cloud sync (optional)">
        <p>
          If you sign in with Google, your records are synced to our database (a
          managed PostgreSQL service hosted in Sydney, Australia) so you can use
          Track Taka on more than one device and keep a backup in the cloud.
          Synced data includes your accounts, transactions, budgets, notes and
          app settings.
        </p>
        <p>
          Signing in gives us your Google email address and your Google account
          identifier, which are used to tell your data apart from everyone
          else&rsquo;s. We never see your Google password.
        </p>
        <p>
          Records you add while signed out stay on that device only; when you
          sign in, the app asks before uploading them. Signing out stops syncing
          and keeps a copy of your records on the device.
        </p>
      </LegalSection>

      <LegalSection id="access" title="Who can see your data">
        <p>
          Cloud records are protected by database-level row security that only
          allows your own signed-in account to read or write them. Other users
          of the app cannot see your records.
        </p>
        <p>
          The operator of this service can technically access the database for
          maintenance and support. We do not read, analyse or share the contents
          of your records, and we do not sell any data.
        </p>
      </LegalSection>

      <LegalSection id="third-parties" title="Third parties">
        <p>
          Cloud sync uses two processors: Google (sign-in) and Supabase (hosted
          database, auth and realtime delivery). Neither is used for
          advertising. No other third parties receive your data.
        </p>
      </LegalSection>

      <LegalSection id="deletion" title="Deleting your data">
        <p>
          You can stop cloud sync at any time by signing out. Deleting records
          in the app while signed in removes them from your visible data on
          every device and from the cloud copy. To erase everything, use
          Settings &rarr; Data &rarr; Delete all data, or email us and we will
          delete your account and its cloud data.
        </p>
      </LegalSection>

      <LegalSection id="changes" title="Changes to this policy">
        <p>
          If this policy changes meaningfully, the app will point you to the
          updated version. The date above shows when it was last revised.
        </p>
      </LegalSection>
    </LegalDocument>
  )
}
