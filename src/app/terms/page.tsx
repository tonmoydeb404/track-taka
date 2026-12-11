import type { Metadata } from "next"

import { LegalDocument, LegalSection } from "@/components/common"

export const metadata: Metadata = {
  title: "Terms and conditions",
  description:
    "The terms of use for the Track Taka app and website: accounts, acceptable use, and liability.",
}

export default function TermsPage() {
  return (
    <LegalDocument
      title="Terms and conditions"
      description="The short, plain-language terms of use for Track Taka."
      updated="11 December 2026"
    >
      <LegalSection id="service" title="The service">
        <p>
          Track Taka is a free, open source personal finance tracker that runs
          as a website and an installable app. It helps you record and
          understand your own money: accounts, transactions, budgets and notes.
        </p>
        <p>
          It is a personal record keeping tool. It does not connect to bKash,
          Nagad, any bank or any payment service, and it gives no financial
          advice.
        </p>
      </LegalSection>

      <LegalSection id="accounts" title="Your account">
        <p>
          Sign-in with Google is optional. The app works fully without an
          account; an account only adds cloud sync and multi-device access. You
          are responsible for your Google account and for keeping your backups
          of your own data.
        </p>
        <p>
          If you sign in, you agree that your records are stored in the cloud as
          described in the{" "}
          <a
            href="/privacy"
            className="text-foreground underline underline-offset-4"
          >
            privacy policy
          </a>
          .
        </p>
      </LegalSection>

      <LegalSection id="acceptable-use" title="Acceptable use">
        <p>
          Use Track Taka for your own personal records. Do not use it to store
          unlawful content, attempt to access another user&rsquo;s data, probe
          or overload the service, or resell it as your own hosted product
          without complying with its open source licence.
        </p>
        <p>
          We may suspend accounts or access that put the service or other users
          at risk.
        </p>
      </LegalSection>

      <LegalSection id="availability" title="Availability and changes">
        <p>
          The service is provided as is, without warranty of any kind. Cloud
          features need an internet connection at times; the app keeps working
          offline and syncs later. We may change or discontinue features, and we
          may update these terms; continued use after a change means you accept
          the updated terms.
        </p>
      </LegalSection>

      <LegalSection id="liability" title="Liability">
        <p>
          To the extent permitted by law, Track Taka&rsquo;s authors are not
          liable for lost data or other damages arising from your use of the
          service. Keep backups of your records — the export tool in Settings
          &rarr; Data exists for exactly that.
        </p>
      </LegalSection>

      <LegalSection id="licence" title="Licence and contact">
        <p>
          The app is open source — see the repository linked in the site footer.
          Questions about these terms: tonmoydeb404@gmail.com.
        </p>
      </LegalSection>
    </LegalDocument>
  )
}
