// Provider brands for account logos: metadata + name matching.
//
// The artwork lives in `public/accounts/<file>` — official marks, curated by
// hand. To add a brand: drop the file there, add one entry to PROVIDERS
// below, done. Matching is spelling-insensitive on the label, id and
// aliases, and the logo renders purely from the account name at render
// time — nothing is stored.

export type Provider = {
  id: string
  label: string
  /** Path under /public — served as /accounts/<file>. */
  file: string
  /** Alternative spellings people type ("dbbl", "ebl"…). */
  aliases: string[]
}

export const PROVIDERS: Provider[] = [
  {
    id: "bkash",
    label: "bKash",
    file: "/accounts/bkash-com-logo.png",
    aliases: [],
  },
  {
    id: "nagad",
    label: "Nagad",
    file: "/accounts/nagad-com-bd-logo.png",
    aliases: [],
  },
  {
    id: "upay",
    label: "Upay",
    file: "/accounts/upaybd-com-logo.png",
    aliases: [],
  },
  {
    id: "rocket",
    label: "Rocket",
    file: "/accounts/rocket-icon.png",
    aliases: ["rocket"],
  },
  {
    id: "dutch-bangla-bank",
    label: "Dutch-Bangla Bank",
    file: "/accounts/dutchbanglabank-com-logo.png",
    aliases: ["dbbl", "dbl"],
  },
  {
    id: "brac-bank",
    label: "BRAC Bank",
    file: "/accounts/bracbank-com-logo.png",
    aliases: ["brac"],
  },
  {
    id: "eastern-bank",
    label: "Eastern Bank",
    file: "/accounts/easternbank-com-logo.png",
    aliases: ["ebl"],
  },
  {
    id: "islami-bank",
    label: "Islami Bank",
    file: "/accounts/islamibankbd-com-logo.png",
    aliases: ["ibbl"],
  },
  {
    id: "sonali-bank",
    label: "Sonali Bank",
    file: "/accounts/sonalibank-com-bd-logo.png",
    aliases: [],
  },
  {
    id: "bank-asia",
    label: "Bank Asia",
    file: "/accounts/bankasia-bd-com-logo.png",
    aliases: [],
  },
  {
    id: "pubali-bank",
    label: "Pubali Bank",
    file: "/accounts/pubalibangla-com-logo.png",
    aliases: [],
  },
  {
    id: "nrb-commercial-bank",
    label: "NRB Commercial Bank",
    file: "/accounts/nrbcommercialbank-com-logo.png",
    aliases: ["nrb"],
  },
  {
    id: "janata-bank",
    label: "Janata Bank",
    file: "/accounts/jb-com-bd-logo.png",
    aliases: ["jb"],
  },
  {
    id: "visa",
    label: "Visa",
    file: "/accounts/visa-com-logo.png",
    aliases: [],
  },
]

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
