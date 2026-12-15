// Suggestion pool for anything the person writes twice: khata items and
// transaction descriptions. Pure logic — the hook that gathers entries lives
// in hooks/data, the two surfaces that render choices are view components.

export type SuggestionEntry = {
  /** The text exactly as it was written (the latest spelling wins). */
  text: string
  /** ISO timestamp of the last use, for recency ranking. */
  date: string
}

export type NoteSuggestion = {
  text: string
  /** How many times this text (spelling-insensitive) has been written. */
  uses: number
}

/** Words match regardless of spacing or case: "Rx  fare" finds "rx fare". */
function normalize(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase()
}

/**
 * Distinct earlier texts matching `query`, best first. Prefix matches beat
 * substring matches, then frequency, then recency. The exact text being
 * typed is never suggested back, and an empty query suggests nothing —
 * the list only appears once there is something to narrow down.
 */
export function noteSuggestions(
  entries: SuggestionEntry[],
  query: string,
  limit = 5
): NoteSuggestion[] {
  const needle = normalize(query)
  if (needle === "") return []

  // Collapse every written occurrence into one candidate, keeping the
  // latest spelling and counting the uses for ranking.
  const byText = new Map<string, { text: string; uses: number; date: string }>()
  for (const entry of entries) {
    const key = normalize(entry.text)
    if (key === "") continue
    const known = byText.get(key)
    if (known) {
      known.uses += 1
      if (entry.date > known.date) {
        known.date = entry.date
        known.text = entry.text
      }
    } else {
      byText.set(key, { ...entry, uses: 1 })
    }
  }

  return [...byText.values()]
    .filter(
      (s) => normalize(s.text).includes(needle) && normalize(s.text) !== needle
    )
    .sort((a, b) => {
      const aPrefix = normalize(a.text).startsWith(needle) ? 0 : 1
      const bPrefix = normalize(b.text).startsWith(needle) ? 0 : 1
      return (
        aPrefix - bPrefix ||
        b.uses - a.uses ||
        b.date.localeCompare(a.date) ||
        a.text.localeCompare(b.text)
      )
    })
    .slice(0, limit)
    .map((s) => ({ text: s.text, uses: s.uses }))
}
