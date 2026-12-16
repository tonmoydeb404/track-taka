"use client"

import { useCallback, useMemo } from "react"

import {
  noteSuggestions,
  type NoteSuggestion,
  type SuggestionEntry,
} from "@/lib/domain"

import { useNotes } from "./use-notes"
import { useTransactions } from "./use-transactions"

/**
 * Everything the person has written before — khata items, transaction
 * descriptions, and any extra entries a surface adds (the bill sheet pools
 * its earlier bill names) — as one suggestion pool. Every writing surface
 * ranks against the same history, so a name typed once is offered
 * everywhere afterwards. All local, no queries beyond what the pages
 * already load.
 */
export function useNoteSuggestions(extra?: SuggestionEntry[]) {
  const notes = useNotes()
  const transactions = useTransactions("all")

  const entries = useMemo<SuggestionEntry[]>(
    () => [
      ...notes.data.map((n) => ({ text: n.note, date: n.createdAt })),
      ...transactions.data.flatMap((t) =>
        t.description.trim() === ""
          ? []
          : [{ text: t.description, date: t.date }]
      ),
      ...(extra ?? []),
    ],
    [notes.data, transactions.data, extra]
  )

  const suggest = useCallback(
    (query: string): NoteSuggestion[] => noteSuggestions(entries, query),
    [entries]
  )

  return { suggest }
}
