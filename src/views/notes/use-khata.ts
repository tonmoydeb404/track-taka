"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import {
  useNoteActions,
  useNotes,
  type NoteDraft,
} from "@/hooks/data/use-notes"
import type { NoteDoc } from "@/lib/db"
import { parseMoneyInput } from "@/lib/domain"

/**
 * State for the khata sheet. Typed values live in a local overlay so
 * keystrokes never wait on the database (writes are debounced); the live
 * query stays the source of truth for which rows exist. Overlay entries
 * always start from the saved values, so editing one field never blanks
 * the other. The last row is a local draft that is written to disk only
 * once it has content — so an abandoned sheet never collects empty rows.
 * Recording a row hands it to the quick-entry dialog (see KhataPage);
 * this hook never writes transactions itself.
 */

export type KhataRow = {
  id: string
  note: string
  amount: string
}

/** Sentinel id of the trailing, not-yet-saved row. */
export const DRAFT_ID = "draft"

type RowField = keyof NoteDraft

function toRow(doc: NoteDoc): KhataRow {
  return { id: doc.id, note: doc.note, amount: doc.amount }
}

/** Paisa a row records as, or null while it isn't eligible yet. */
export function eligiblePaisa(row: KhataRow): number | null {
  const paisa = parseMoneyInput(row.amount)
  return paisa !== null && paisa > 0 ? paisa : null
}

/** True when a row holds anything worth keeping. */
export function hasContent(row: KhataRow): boolean {
  return row.note.trim() !== "" || row.amount.trim() !== ""
}

function sameRow(a: KhataRow, b: KhataRow): boolean {
  return a.note === b.note && a.amount === b.amount
}

export function useKhata() {
  const notesQuery = useNotes()
  const { add, patch, remove, clearAll, restore } = useNoteActions()

  const [overlay, setOverlay] = useState<Record<string, KhataRow>>({})
  const overlayRef = useRef<Record<string, KhataRow>>({})
  const draftFlight = useRef<Promise<NoteDoc | null> | null>(null)
  /** The content the in-flight write is saving, for de-duplication. */
  const flightContent = useRef<KhataRow | null>(null)
  /** Mirrors `draftFlight` for the view (the trailing "next row" stays
      visible while a commit is being written). */
  const [isCommitting, setIsCommitting] = useState(false)

  const patchTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const dirtyRows = useRef(new Set<string>())

  /** Overlay is kept in a ref too, so event handlers read fresh values. */
  const setRow = useCallback((id: string, row: KhataRow | null) => {
    const next = { ...overlayRef.current }
    if (row) next[id] = row
    else delete next[id]
    overlayRef.current = next
    setOverlay(next)
  }, [])

  const resetOverlay = useCallback(() => {
    overlayRef.current = {}
    setOverlay({})
  }, [])

  const docs = notesQuery.data

  /** Persisted rows with local edits on top, plus the trailing draft row. */
  const rows = useMemo<KhataRow[]>(
    () => [
      ...docs.map((d) => overlay[d.id] ?? toRow(d)),
      overlay[DRAFT_ID] ?? { id: DRAFT_ID, note: "", amount: "" },
    ],
    [docs, overlay]
  )

  /** Saved values by id, so a first keystroke starts from what is on disk. */
  const docsById = useMemo(() => new Map(docs.map((d) => [d.id, d])), [docs])

  const changeRow = useCallback(
    (id: string, field: RowField, value: string) => {
      // The overlay shadows the saved doc, so a first keystroke on a row
      // must start from that doc's values — seeding from empty strings
      // would blank the other field on screen and in the database.
      const saved = docsById.get(id)
      const base =
        overlayRef.current[id] ??
        (saved ? toRow(saved) : { id, note: "", amount: "" })
      setRow(id, { ...base, [field]: value })
      if (id === DRAFT_ID) return // the draft line is written on commit
      const timers = patchTimers.current
      const pending = timers.get(id)
      if (pending) clearTimeout(pending)
      dirtyRows.current.add(id)
      timers.set(
        id,
        setTimeout(() => {
          timers.delete(id)
          dirtyRows.current.delete(id)
          // Both fields, from the overlay: whichever was typed last, the
          // latest values are what get written.
          const row = overlayRef.current[id]
          if (row) void patch(id, { note: row.note, amount: row.amount })
        }, 250)
      )
    },
    [docsById, patch, setRow]
  )

  // Leaving the page writes pending edits straight away — patched rows and
  // the draft line alike (tapping a nav link never blurs inputs on iOS).
  useEffect(() => {
    const timers = patchTimers.current
    const dirty = dirtyRows.current
    return () => {
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
      for (const id of dirty) {
        const row = overlayRef.current[id]
        if (row) void patch(id, { note: row.note, amount: row.amount })
      }
      dirty.clear()
      // A half-written line is content too — same rule as pagehide.
      const draft = overlayRef.current[DRAFT_ID]
      if (draft && hasContent(draft)) {
        void add({ note: draft.note, amount: draft.amount }).catch(() => {})
      }
    }
  }, [add, patch])

  /**
   * Persists the draft row once it has content and returns the new
   * document (null when there was nothing to save). The row leaves the
   * sheet optimistically so Enter feels instant, and comes back if the
   * write fails. Calls are de-duplicated: while a write is in flight, an
   * identical draft (blur + record firing together) shares that write, and
   * a *changed* draft (the next line typed before the write landed) starts
   * its own, so Enter always saves what is on screen.
   */
  const flushDraft = useCallback((): Promise<NoteDoc | null> => {
    const draft = overlayRef.current[DRAFT_ID]
    if (draftFlight.current) {
      // Same content already being written — share the flight.
      const inFlight = flightContent.current
      if (
        !draft ||
        !hasContent(draft) ||
        (inFlight && sameRow(draft, inFlight))
      ) {
        return draftFlight.current
      }
    } else if (!draft || !hasContent(draft)) {
      return Promise.resolve(null)
    }
    setRow(DRAFT_ID, null)
    setIsCommitting(true)
    const content = { ...draft }
    const flight = (async () => {
      try {
        return await add({ note: content.note, amount: content.amount })
      } catch (error) {
        // Hand the line back — unless a new one is already being written.
        const current = overlayRef.current[DRAFT_ID]
        if (!current || !hasContent(current)) setRow(DRAFT_ID, content)
        throw error
      }
    })()
    // Forget the flight once it settles, or every later commit would be
    // swallowed by this resolved promise and the line would never save.
    const tracked = flight.finally(() => {
      if (draftFlight.current !== tracked) return
      draftFlight.current = null
      flightContent.current = null
      setIsCommitting(false)
    })
    tracked.catch(() => {}) // fire-and-forget callers must not warn globally
    draftFlight.current = tracked
    flightContent.current = content
    return tracked
  }, [add, setRow])

  // Pocketing the phone or switching tabs saves the half-written line too.
  useEffect(() => {
    const stash = () => {
      void flushDraft().catch(() => {})
    }
    const onVisibility = () => {
      if (document.hidden) stash()
    }
    document.addEventListener("visibilitychange", onVisibility)
    window.addEventListener("pagehide", stash)
    return () => {
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("pagehide", stash)
    }
  }, [flushDraft])

  /** Deletes one row (the draft just clears). Returns the undo snapshot. */
  const deleteRow = useCallback(
    async (id: string): Promise<NoteDoc | null> => {
      if (id === DRAFT_ID) {
        setRow(DRAFT_ID, null)
        const flight = draftFlight.current
        if (!flight) return null
        // The line is mid-commit (opening the row menu blurred it into a
        // save), so Delete has to remove the document that write creates.
        const doc = await flight
        return doc ? remove(doc.id) : null
      }
      const pending = patchTimers.current.get(id)
      if (pending) {
        clearTimeout(pending)
        patchTimers.current.delete(id)
      }
      dirtyRows.current.delete(id)
      return remove(id)
    },
    [remove, setRow]
  )

  /**
   * Writes pending edits for a row straight away. Called before a row is
   * handed to the quick-entry dialog, so the pre-fill reads the latest
   * values instead of whatever the debounce hadn't written yet.
   */
  const flushRow = useCallback(
    async (id: string): Promise<void> => {
      const pending = patchTimers.current.get(id)
      if (!pending) return
      clearTimeout(pending)
      patchTimers.current.delete(id)
      dirtyRows.current.delete(id)
      const row = overlayRef.current[id]
      if (row) await patch(id, { note: row.note, amount: row.amount })
    },
    [patch]
  )

  /** Wipes the whole paper; returns snapshots for Undo. */
  const clearPaper = useCallback(async (): Promise<NoteDoc[]> => {
    // A half-written line is content too — save it so Undo brings it back.
    await flushDraft()
    const snapshots = await clearAll()
    resetOverlay()
    return snapshots
  }, [clearAll, flushDraft, resetOverlay])

  const eligible = useMemo(
    () => rows.filter((row) => eligiblePaisa(row) !== null),
    [rows]
  )
  const eligibleTotal = useMemo(
    () => eligible.reduce((sum, row) => sum + (eligiblePaisa(row) ?? 0), 0),
    [eligible]
  )

  return {
    isLoading: notesQuery.isLoading,
    error: notesQuery.error,
    rows,
    changeRow,
    /** True while a draft commit is being written (keeps the next row up). */
    isCommitting,
    flushDraft,
    flushRow,
    deleteRow,
    clearPaper,
    restore,
    eligibleCount: eligible.length,
    eligibleTotal,
  }
}
