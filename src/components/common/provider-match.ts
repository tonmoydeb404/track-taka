// Provider brands for account logos: metadata + name matching.
//
// The artwork lives in `public/accounts/<id>.png` — official marks,
// normalized to a uniform optical size from the masters in
// design/provider-icons/256/ by scripts/normalize-provider-logos.mjs.
// To add a brand: drop the master there, add one entry to PROVIDERS below
// (and to the script's source map), run the script. Matching is
// spelling-insensitive on the label, id and aliases, and the logo renders
// purely from the account name at render time — nothing is stored.

import type { AccountType } from "@/lib/db"

export type ProviderSeed = {
  id: string
  label: string
  /** Alternative spellings people type ("dbbl", "ebl"…). */
  aliases: string[]
}

export type Provider = ProviderSeed & {
  /** Normalised artwork in `public/` (256x256, safe space baked in). */
  file: string
}

const SEEDS: ProviderSeed[] = [
  { id: "bkash", label: "bKash", aliases: [] },
  { id: "nagad", label: "Nagad", aliases: [] },
  { id: "upay", label: "Upay", aliases: [] },
  { id: "rocket", label: "Rocket", aliases: ["rocket"] },
  {
    id: "dutch-bangla-bank",
    label: "Dutch-Bangla Bank",
    aliases: ["dbbl", "dbl"],
  },
  { id: "brac-bank", label: "BRAC Bank", aliases: ["brac"] },
  { id: "eastern-bank", label: "Eastern Bank", aliases: ["ebl"] },
  { id: "islami-bank", label: "Islami Bank", aliases: ["ibbl"] },
  { id: "sonali-bank", label: "Sonali Bank", aliases: [] },
  { id: "bank-asia", label: "Bank Asia", aliases: [] },
  { id: "pubali-bank", label: "Pubali Bank", aliases: [] },
  {
    id: "nrb-commercial-bank",
    label: "NRB Commercial Bank",
    aliases: ["nrb"],
  },
  { id: "janata-bank", label: "Janata Bank", aliases: ["jb"] },
  { id: "visa", label: "Visa", aliases: [] },
]

export const PROVIDERS: Provider[] = SEEDS.map((seed) => ({
  ...seed,
  file: `/accounts/${seed.id}.png`,
}))

export type ProviderNameSuggestion = {
  /** The canonical label — accepting it also names the account properly. */
  text: string
  /** Present so the shared suggestions dropdown can render this directly. */
  uses: number
  id: string
}

const normalize = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, " ")

const BY_NORMALIZED_NAME = new Map<string, Provider>()
for (const provider of PROVIDERS) {
  BY_NORMALIZED_NAME.set(normalize(provider.label), provider)
  BY_NORMALIZED_NAME.set(normalize(provider.id), provider)
  for (const alias of provider.aliases) {
    BY_NORMALIZED_NAME.set(normalize(alias), provider)
  }
}

/**
 * Providers whose label, id or alias contains what is being typed, best
 * first (prefix matches beat substring matches, then shorter names). The
 * exact text being typed is never suggested — an exact match is handled by
 * `matchProviderName` instead.
 */
export function providerNameSuggestions(
  query: string,
  limit = 5
): ProviderNameSuggestion[] {
  const needle = normalize(query)
  if (needle === "") return []

  return [...BY_NORMALIZED_NAME.entries()]
    .filter(([key]) => key.includes(needle) && key !== needle)
    .sort((a, b) => {
      const aPrefix = a[0].startsWith(needle) ? 0 : 1
      const bPrefix = b[0].startsWith(needle) ? 0 : 1
      return (
        aPrefix - bPrefix ||
        a[1].label.length - b[1].label.length ||
        a[1].label.localeCompare(b[1].label)
      )
    })
    .slice(0, limit)
    .map(([, provider]) => ({
      text: provider.label,
      uses: 0,
      id: provider.id,
    }))
}

/** The provider this exact name (or id/alias) refers to, or null. */
export function matchProviderName(name: string): Provider | null {
  const key = normalize(name)
  return BY_NORMALIZED_NAME.get(key) ?? null
}

/** The account type a provider belongs to: banks → bank, Visa → card, the rest are mobile money. */
export function providerAccountType(provider: Provider): AccountType {
  if (provider.id.endsWith("-bank")) return "bank"
  if (provider.id === "visa") return "card"
  return "mobile"
}

