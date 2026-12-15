// Provider brands for account logos: metadata + name matching.
//
// The artwork lives in `public/accounts/<file>` — official marks, curated by
// hand. To add a brand: drop the file there, add one entry to PROVIDERS
// below, done. Matching is spelling-insensitive on the label, id and
// aliases, and the logo renders purely from the account name at render
// time — nothing is stored.

import type { AccountType } from "@/lib/db"
import type { CSSProperties } from "react"

export type ProviderSeed = {
  id: string
  label: string
  /** Alternative spellings people type ("dbbl", "ebl"…). */
  aliases: string[]
}

/**
 * The sprite layout: one generated image (public/accounts/logos-sprite.png,
 * built by scripts/generate-provider-sprite.mjs from
 * design/provider-icons/256) holds every mark in PROVIDERS order, 256px
 * cells, five per row. One precache entry covers all logos offline.
 */
export const SPRITE = {
  file: "/accounts/logos-sprite.png",
  cell: 256,
  columns: 5,
  width: 1280,
  height: 768,
} as const

export type Provider = ProviderSeed & {
  index: number
  /** Sprite pixel offsets of this brand's cell. */
  x: number
  y: number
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

export const PROVIDERS: Provider[] = SEEDS.map((seed, index) => ({
  ...seed,
  index,
  x: (index % SPRITE.columns) * SPRITE.cell,
  y: Math.floor(index / SPRITE.columns) * SPRITE.cell,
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

/**
 * CSS for rendering a provider's cell from the sprite inside a
 * `boxSize`-px square (the artwork has its own safe space — add no
 * padding). Crisp at every density: the 256px cells downscale, never up.
 */
export function providerLogoStyle(
  provider: Provider,
  boxSize: number
): CSSProperties {
  const scale = boxSize / SPRITE.cell
  return {
    backgroundImage: `url(${SPRITE.file})`,
    backgroundSize: `${SPRITE.width * scale}px ${SPRITE.height * scale}px`,
    backgroundPosition: `-${provider.x * scale}px -${provider.y * scale}px`,
    backgroundRepeat: "no-repeat",
  }
}
