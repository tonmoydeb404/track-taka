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
 * Everything the person has written before — khata items and transaction
 * descriptions — as one suggestion pool. Both writing surfaces (the khata
 * sheet's Item column and the quick-entry Note field) rank against the same
 * history, so a name typed once is offered everywhere afterwards. All local,
 * no queries beyond what the pages already load.
 */
export function useNoteSuggestions() {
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
    ],
    [notes.data, transactions.data]
  )

  const suggest = useCallback(
    (query: string): NoteSuggestion[] => noteSuggestions(entries, query),
    [entries]
  )

  return { suggest }
}
