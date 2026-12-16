import type { Metadata } from "next"

import { NotificationsSection } from "@/views/settings"

export const metadata: Metadata = { title: "Notifications · Settings" }

export default function Page() {
  return <NotificationsSection />
}
