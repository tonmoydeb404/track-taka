import { describe, expect, it } from "vitest"

import { matchProviderName, providerNameSuggestions } from "./provider-match"

describe("providerNameSuggestions", () => {
  it("matches labels regardless of case, spacing and hyphens", () => {
    // Typing the full name is an exact match, not a suggestion.
    expect(providerNameSuggestions("bkash")).toEqual([])
    expect(providerNameSuggestions("bka").map((s) => s.text)).toContain("bKash")
    expect(providerNameSuggestions("BRAC").map((s) => s.text)).toContain(
      "BRAC Bank"
    )
  })

  it("matches by id, alias and the canonical label", () => {
    const result = providerNameSuggestions("dbb")
    expect(result.map((s) => s.id)).toContain("dutch-bangla-bank")
    expect(result[0]?.text).toBe("Dutch-Bangla Bank")
  })

  it("prefix matches beat substring matches", () => {
    const texts = providerNameSuggestions("sona").map((s) => s.text)
    expect(texts).toEqual(["Sonali Bank"])
  })

  it("never suggests the exact text being typed", () => {
    expect(providerNameSuggestions("bKash")).toEqual([])
    expect(providerNameSuggestions("  bkash ")).toEqual([])
  })

  it("returns nothing for an empty query", () => {
    expect(providerNameSuggestions("")).toEqual([])
  })
})

describe("matchProviderName", () => {
  it("resolves an exact name to its provider", () => {
    expect(matchProviderName("bkash")?.id).toBe("bkash")
    expect(matchProviderName("Dutch-Bangla Bank")?.id).toBe("dutch-bangla-bank")
    expect(matchProviderName("  nagad ")?.id).toBe("nagad")
    expect(matchProviderName("dbbl")?.id).toBe("dutch-bangla-bank")
  })

  it("returns null for anything that is not a provider", () => {
    expect(matchProviderName("Cash wallet")).toBeNull()
    expect(matchProviderName("bKash savings")).toBeNull()
    expect(matchProviderName("")).toBeNull()
  })
})
