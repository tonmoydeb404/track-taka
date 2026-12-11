import type { Metadata } from "next"

import { AccountSection } from "@/views/settings"

export const metadata: Metadata = { title: "Account · Settings" }

export default function Page() {
  return <AccountSection />
}
