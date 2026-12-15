import type { Metadata } from "next"

import { BillsPage } from "@/views/bills"

export const metadata: Metadata = { title: "Bills" }

export default function Page() {
  return <BillsPage />
}
