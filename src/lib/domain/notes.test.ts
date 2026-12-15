import { describe, expect, it } from "vitest"

import { noteSuggestions, type SuggestionEntry } from "./notes"

const entry = (text: string, day: number): SuggestionEntry => ({
  text,
  date: new Date(2026, 9, day, 12).toISOString(),
})

const history = [
  entry("breakfast", 1),
  entry("breakfast", 2),
  entry("breakfast", 3),
  entry("bus fare", 3),
  entry("Bus Fare", 4),
  entry("lunch at office", 4),
  entry("grocery", 5),
]

describe("noteSuggestions", () => {
  it("suggests prefix matches first, frequency second, recency last", () => {
    const result = noteSuggestions(history, "break")
    expect(result).toEqual([{ text: "breakfast", uses: 3 }])
    // "bus fare" and "Break Fare" merge; two uses beat one.
    expect(noteSuggestions(history, "bus")).toEqual([
      { text: "Bus Fare", uses: 2 },
    ])
  })

  it("falls back to substring matches", () => {
    expect(noteSuggestions(history, "office")).toEqual([
      { text: "lunch at office", uses: 1 },
    ])
  })

  it("never suggests the exact text being typed", () => {
    expect(noteSuggestions(history, "breakfast")).toEqual([])
    expect(noteSuggestions(history, "Breakfast ")).toEqual([])
  })

  it("keeps the latest spelling of a repeated text", () => {
    expect(noteSuggestions(history, "fare")[0].text).toBe("Bus Fare")
  })

  it("returns nothing for an empty query", () => {
    expect(noteSuggestions(history, "")).toEqual([])
    expect(noteSuggestions(history, "   ")).toEqual([])
  })

  it("caps the list at the limit", () => {
    const many = ["tea", "tea", "toast", "taxi", "tissues", "torch"].map(
      (text, i) => entry(text, i + 1)
    )
    expect(noteSuggestions(many, "t").map((s) => s.text)).toHaveLength(5)
    // Frequency, not order, decides what survives the cap.
    expect(noteSuggestions(many, "t")[0]).toEqual({ text: "tea", uses: 2 })
  })

  it("ignores blank entries", () => {
    expect(noteSuggestions([entry("", 1), entry("  ", 2)], "a")).toEqual([])
  })
})
