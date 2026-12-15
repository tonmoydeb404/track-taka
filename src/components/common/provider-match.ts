// Matching account names to provider logos. The registry is code, so a name
// that matches a brand is all it takes: suggestions while typing, an
// auto-attached logo on an exact match, and a render-time fallback for
// accounts created before the picker existed — nothing extra is stored.

import {
  PROVIDER_ICONS,
  type ProviderIconMeta,
} from "./provider-icons.generated"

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

const BY_NORMALIZED_NAME = new Map<string, ProviderIconMeta>()
for (const provider of Object.values(PROVIDER_ICONS)) {
  BY_NORMALIZED_NAME.set(normalize(provider.label), provider)
  BY_NORMALIZED_NAME.set(normalize(provider.id), provider)
  for (const alias of provider.aliases) {
    BY_NORMALIZED_NAME.set(normalize(alias), provider)
  }
}

/**
 * Providers whose label or id contains what is being typed, best first
 * (prefix matches beat substring matches, then shorter names). The exact
 * text being typed is never suggested — an exact match is handled by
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

/** The provider this exact name (or id) refers to, or null. */
export function matchProviderName(name: string): ProviderIconMeta | null {
  const key = normalize(name)
  return BY_NORMALIZED_NAME.get(key) ?? null
}

/**
 * The logo an account shows: the explicitly chosen one, else a name match,
 * else nothing. Stored choices always win — the picker stays honest.
 */
export function resolveProviderIcon(
  icon: string | null | undefined,
  name: string
): string | null {
  if (icon) return icon
  return matchProviderName(name)?.id ?? null
}
