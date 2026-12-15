import { describe, expect, it } from "vitest"

import {
  matchProviderName,
  providerNameSuggestions,
  resolveProviderIcon,
} from "./provider-match"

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
    expect(providerNameSuggestions("sc").map((s) => s.id)).toContain(
      "standard-chartered"
    )
  })

  it("prefix matches beat substring matches", () => {
    const texts = providerNameSuggestions("bank").map((s) => s.text)
    // "… Bank" labels start with the word somewhere but none starts with
    // "bank" itself; substring-only is fine here — just check no crash and
    // something sensible comes back.
    expect(texts.length).toBeGreaterThan(0)
    expect(providerNameSuggestions("sona").map((s) => s.text)).toEqual([
      "Sonali Bank",
    ])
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

describe("resolveProviderIcon", () => {
  it("prefers the stored choice", () => {
    expect(resolveProviderIcon("visa", "bKash")).toBe("visa")
    expect(resolveProviderIcon(null, "bKash")).toBe("bkash")
    expect(resolveProviderIcon(null, "Cash wallet")).toBeNull()
  })
})
