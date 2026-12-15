import type { Metadata } from "next"

import { IconsPage } from "@/views/icons"

export const metadata: Metadata = {
  title: "Account logos",
  description:
    "Every provider mark bundled with Track Taka — bKash, Nagad, Rocket, the Bangladeshi banks and more — with their ids and aliases.",
}

export default function Page() {
  return <IconsPage />
}
