"use client"

import { Check, Eraser, MoreVertical, Trash2 } from "lucide-react"
import * as React from "react"

import { NoteSuggestions } from "@/components/common/note-suggestions"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useKeyboardOpen, useMoneyInput } from "@/hooks"
import {
  formatMoney,
  hasOperator,
  type NoteSuggestion,
  parseMoneyInput,
} from "@/lib/domain"
import { cn } from "@/lib/utils"

import { DRAFT_ID, eligiblePaisa, hasContent, type KhataRow } from "./use-khata"

interface NotePaperProps {
  rows: KhataRow[]
  eligibleCount: number
  eligibleTotal: number
  /** The sheet holds something (drives the Clear button). */
  hasAnyContent: boolean
  /** True while a draft commit is being written (keeps the next row up). */
  isCommitting: boolean
  onChangeRow: (id: string, field: "note" | "amount", value: string) => void
  onDeleteRow: (id: string) => void
  /** Hands a priced row to the quick-entry dialog, pre-filled. */
  onRecordRow: (id: string) => void
  onClear: () => void
  /** Persists the draft row when it has content (blur / Enter). */
  onCommitDraft: () => void
  /** Earlier notes and descriptions matching what is being typed. */
  suggest: (query: string) => NoteSuggestion[]
}

/** Item | Price | ⋯ menu. Fixed widths, so the price keeps its room. */
const COLUMNS =
  "grid-cols-[minmax(0,1fr)_7rem_3rem] sm:grid-cols-[minmax(0,1fr)_9rem_3rem]"
const ROW_HEIGHT = "h-14 sm:h-11"
/** 44px on phones (a thumb), compact on desktop. */
const ACTION =
  "flex size-11 touch-manipulation items-center justify-center rounded-xl text-muted-foreground transition-colors active:bg-accent sm:size-8 sm:rounded-lg sm:hover:bg-accent"
/** The sheet always shows at least this many rows, blank ones included. */
const MIN_ROWS = 9

/**
 * The khata sheet: an edge-to-edge two-column grid — thin rules, a column
 * line between Item and Price, frozen header and total. Built for thumbs:
 * every cell is a big tap target (the whole cell focuses its input), the
 * actions have their own 44px column, and a screenful of blank rows makes
 * it read as a sheet you can just start writing in. Enter walks Item →
 * Price → next row; a fresh row appears under the draft as soon as it has
 * content, so the sheet grows while you type and the last row is always
 * followed by an empty one. Recording is per row: ✓ hands the row to the
 * quick-entry dialog pre-filled; only priced rows offer it.
 */
export function NotePaper({
  rows,
  eligibleCount,
  eligibleTotal,
  hasAnyContent,
  isCommitting,
  onChangeRow,
  onDeleteRow,
  onRecordRow,
  onClear,
  onCommitDraft,
  suggest,
}: NotePaperProps) {
  const noteRefs = React.useRef(new Map<string, HTMLInputElement | null>())
  const priceRefs = React.useRef(new Map<string, HTMLInputElement | null>())
  const keyboardOpen = useKeyboardOpen()

  // Suggestion state for the Item column: which cell is writing, which
  // option the arrow keys point at, and a per-row dismissal (Escape) that
  // the next keystroke lifts.
  const [activeNoteId, setActiveNoteId] = React.useState<string | null>(null)
  const [highlighted, setHighlighted] = React.useState(0)
  const [dismissedFor, setDismissedFor] = React.useState<string | null>(null)

  const focusNote = (id: string) => noteRefs.current.get(id)?.focus()
  const focusPrice = (id: string) => priceRefs.current.get(id)?.focus()

  const draftRow = rows.find((row) => row.id === DRAFT_ID)

  const activeRow =
    activeNoteId !== null ? rows.find((row) => row.id === activeNoteId) : null
  const suggestions =
    activeRow && dismissedFor !== activeRow.id ? suggest(activeRow.note) : []
  const suggestionsOpen = suggestions.length > 0

  /**
   * An empty row right under the draft while it has something in it (or a
   * commit is being written): the sheet grows as you type, so the last row
   * never feels like a wall — tapping or advancing into it commits the
   * draft and drops you into the fresh line it becomes.
   */
  const showNextRow =
    (draftRow !== undefined && hasContent(draftRow)) || isCommitting

  /** Blank rows drawn under the last line so the page reads as a sheet. */
  const fillerCount = Math.max(
    0,
    MIN_ROWS - rows.length - (showNextRow ? 1 : 0)
  )

  /**
   * Enter walks the sheet the way you fill it in: Item → Price → the next
   * row's Item (committing the draft on the way). While suggestions are
   * open the arrows point through them and Enter accepts first — the
   * accepted text lands in the cell, the list empties (it never suggests
   * the exact text), and the next Enter walks on to the price.
   */
  const handleLineKeyDown = (
    row: KhataRow,
    index: number,
    field: "note" | "amount",
    e: React.KeyboardEvent<HTMLInputElement>
  ) => {
    if (field === "note" && activeNoteId === row.id && suggestionsOpen) {
      if (e.key === "ArrowDown") {
        e.preventDefault()
        setHighlighted((h) => Math.min(h + 1, suggestions.length - 1))
        return
      }
      if (e.key === "ArrowUp") {
        e.preventDefault()
        setHighlighted((h) => Math.max(h - 1, 0))
        return
      }
      if (e.key === "Enter") {
        e.preventDefault()
        const picked =
          suggestions[Math.min(highlighted, suggestions.length - 1)]
        if (picked) onChangeRow(row.id, "note", picked.text)
        return
      }
      if (e.key === "Escape") {
        e.preventDefault()
        setDismissedFor(row.id)
        return
      }
    }
    if (e.key !== "Enter") return
    e.preventDefault()
    if (field === "note") {
      focusPrice(row.id)
      return
    }
    if (row.id === DRAFT_ID) {
      onCommitDraft()
      // This input is the next fresh row now — put the caret back on it.
      focusNote(DRAFT_ID)
      return
    }
    const next = rows[index + 1]
    if (next) focusNote(next.id)
  }

  /**
   * Blur commits the draft row — but only when focus truly left the
   * sheet's cells. Touch devices fire blur with a null relatedTarget when
   * a tap moves focus between fields (the keyboard reshuffles), so the
   * element holding focus now is checked too: staying inside the row,
   * landing in any other input, opening the row menu (its portal takes
   * focus), or landing in the suggestion list must not commit.
   */
  const handleDraftBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    const target = (e.relatedTarget as Node | null) ?? document.activeElement
    const line = e.currentTarget.closest("[data-line]")
    if (
      target instanceof HTMLElement &&
      (line?.contains(target) ||
        target.tagName === "INPUT" ||
        target.closest('[role="menu"]') !== null ||
        target.closest("[data-suggestions]") !== null)
    ) {
      return
    }
    onCommitDraft()
  }

  /** Typing in an Item cell: fresh query, fresh highlight, list re-opened. */
  const handleNoteChange = (row: KhataRow, value: string) => {
    onChangeRow(row.id, "note", value)
    setHighlighted(0)
    if (dismissedFor === row.id) setDismissedFor(null)
  }

  /** Tapping the next row saves the draft line and moves into the fresh one. */
  const handleNextRowClick = () => {
    onCommitDraft()
    focusNote(DRAFT_ID)
  }

  // The suggestion band mounts under the active row; make sure it isn't
  // left behind the software keyboard when the row sits low on screen.
  const suggestionsBandRef = React.useRef<HTMLDivElement | null>(null)
  React.useEffect(() => {
    if (suggestionsOpen) {
      suggestionsBandRef.current?.scrollIntoView({ block: "nearest" })
    }
  }, [suggestionsOpen, activeNoteId])

  return (
    <div>
      {/* Column header — frozen, like a sheet's top pane */}
      <div
        className={cn(
          "sticky top-[env(safe-area-inset-top)] z-10 grid h-10 items-center border-y border-border/70",
          COLUMNS,
          "bg-muted/70 text-xs font-medium tracking-wide text-muted-foreground backdrop-blur-md backdrop-saturate-150"
        )}
      >
        <span className="pl-4">Item</span>
        <span className="border-l border-border/70 py-2 pl-3 text-left">
          Price · ৳
        </span>
        <span aria-hidden="true" />
      </div>

      <ol className="divide-y divide-border/60" aria-label="Khata rows">
        {rows.map((row, index) => {
          const isDraft = row.id === DRAFT_ID
          const paisa = parseMoneyInput(row.amount)
          const invalid = row.amount.trim() !== "" && paisa === null
          const eligible = eligiblePaisa(row) !== null
          const expression = paisa !== null && hasOperator(row.amount)
          const name = row.note.trim() || `row ${index + 1}`

          return (
            <li
              key={row.id}
              className="group relative transition-colors focus-within:bg-muted/40"
            >
              <div
                data-line={row.id}
                className={cn("relative grid", ROW_HEIGHT, COLUMNS)}
              >
                <input
                  ref={(el) => {
                    noteRefs.current.set(row.id, el)
                  }}
                  value={row.note}
                  onChange={(e) => handleNoteChange(row, e.target.value)}
                  onKeyDown={(e) => handleLineKeyDown(row, index, "note", e)}
                  onFocus={() => {
                    setActiveNoteId(row.id)
                    setHighlighted(0)
                    setDismissedFor(null)
                  }}
                  onBlur={() => {
                    if (activeNoteId === row.id) setActiveNoteId(null)
                  }}
                  onBlurCapture={isDraft ? handleDraftBlur : undefined}
                  placeholder={isDraft ? "Write an item…" : undefined}
                  aria-label={`Item ${index + 1}`}
                  aria-expanded={
                    activeNoteId === row.id && suggestionsOpen
                      ? true
                      : undefined
                  }
                  aria-autocomplete="list"
                  enterKeyHint="next"
                  maxLength={120}
                  autoComplete="off"
                  spellCheck={false}
                  className="h-full min-w-0 touch-manipulation bg-transparent pl-4 text-base text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground/50"
                />

                {/* A label, so a tap anywhere in the cell lands in the price */}
                <label
                  className={cn(
                    "relative flex h-full min-w-0 touch-manipulation items-center border-l border-border/60 pl-3",
                    invalid && "bg-expense/5"
                  )}
                >
                  <NotePriceInput
                    inputRef={(el) => {
                      priceRefs.current.set(row.id, el)
                    }}
                    value={row.amount}
                    onChange={(next) => onChangeRow(row.id, "amount", next)}
                    onKeyDown={(e) =>
                      handleLineKeyDown(row, index, "amount", e)
                    }
                    onBlur={isDraft ? handleDraftBlur : undefined}
                    ariaLabel={`Price for row ${index + 1}`}
                    invalid={invalid}
                    withResult={expression}
                  />
                  {expression ? (
                    <span
                      aria-hidden="true"
                      className="tnum pointer-events-none absolute bottom-1 left-3 text-[11px] leading-none text-muted-foreground"
                    >
                      = {formatMoney(paisa)}
                    </span>
                  ) : null}
                </label>

                {/* One ⋯ menu per row: a single big tap target, and the item
                    and price keep the room two buttons used to take. Record
                    exists for priced rows only. */}
                <div className="flex items-center justify-center">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label={`Actions for ${name}`}
                        className={ACTION}
                      >
                        <MoreVertical
                          className="size-5 sm:size-4"
                          aria-hidden="true"
                        />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="min-w-40">
                      {eligible ? (
                        <DropdownMenuItem
                          className="text-base sm:text-sm"
                          onSelect={() => onRecordRow(row.id)}
                        >
                          <Check className="text-income" aria-hidden="true" />
                          Record
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuItem
                        variant="destructive"
                        className="text-base sm:text-sm"
                        onSelect={() => onDeleteRow(row.id)}
                      >
                        <Trash2 aria-hidden="true" />
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>

              {/* Earlier items while this cell writes — a band directly
                  under the row, tap one to reuse it */}
              {activeNoteId === row.id && suggestionsOpen ? (
                <div ref={suggestionsBandRef}>
                  <NoteSuggestions
                    suggestions={suggestions}
                    highlightedIndex={highlighted}
                    onSelect={(text) => {
                      onChangeRow(row.id, "note", text)
                      setDismissedFor(row.id)
                    }}
                    className="mx-3 mb-2 sm:mx-4"
                  />
                </div>
              ) : null}
            </li>
          )
        })}

        {/* The next line, shown as soon as the draft holds something: the
            sheet grows while you type instead of after you leave the row. */}
        {showNextRow ? (
          <li aria-hidden="true">
            <button
              type="button"
              tabIndex={-1}
              onClick={handleNextRowClick}
              className={cn(
                "grid w-full touch-manipulation text-left",
                ROW_HEIGHT,
                COLUMNS
              )}
            >
              <span />
              <span className="border-l border-border/60" />
              <span />
            </button>
          </li>
        ) : null}

        {/* Empty sheet rows: purely visual — a tap starts a new line */}
        {Array.from({ length: fillerCount }, (_, i) => (
          <li key={`filler-${i}`} aria-hidden="true">
            <button
              type="button"
              tabIndex={-1}
              onClick={() => focusNote(DRAFT_ID)}
              className={cn(
                "grid w-full touch-manipulation text-left",
                ROW_HEIGHT,
                COLUMNS
              )}
            >
              <span />
              <span className="border-l border-border/60" />
              <span />
            </button>
          </li>
        ))}
      </ol>

      {/* Total row — frozen to the bottom, the way a sheet closes a column */}
      <div
        className={cn(
          "sticky z-10 flex h-12 items-center justify-between gap-2 border-t-2 border-t-border px-3 pt-2 sm:h-11 sm:px-4",
          "bg-background/85 backdrop-blur-md backdrop-saturate-150",
          // The tab bar slides away with the keyboard — drop to the edge.
          keyboardOpen
            ? "bottom-0"
            : "bottom-[calc(var(--spacing-bottomnav)+max(env(safe-area-inset-bottom),0.75rem))] lg:bottom-0"
        )}
      >
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={onClear}
          disabled={!hasAnyContent}
        >
          <Eraser className="size-4" aria-hidden="true" />
          Clear
        </Button>
        <p className="truncate caption-1 text-muted-foreground">
          {eligibleCount > 0
            ? `To record · ${eligibleCount} row${eligibleCount === 1 ? "" : "s"}`
            : "To record"}
        </p>

        <div className="flex shrink-0 items-center gap-2">
          <p className="tnum heading-6" aria-live="polite">
            {formatMoney(eligibleTotal)}
          </p>
        </div>
      </div>
    </div>
  )
}

interface NotePriceInputProps {
  value: string
  onChange: (next: string) => void
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void
  onBlur?: React.FocusEventHandler<HTMLInputElement>
  invalid: boolean
  /** Leaves room under the field for the resolved-total hint. */
  withResult: boolean
  ariaLabel: string
  inputRef: React.Ref<HTMLInputElement>
}

/**
 * Price cell of one khata row. Shows thousands separators while typing
 * ("12500" renders "12,500"); the row keeps the plain sanitized value.
 */
function NotePriceInput({
  value,
  onChange,
  onKeyDown,
  onBlur,
  invalid,
  withResult,
  ariaLabel,
  inputRef,
}: NotePriceInputProps) {
  const { value: display, onChange: handleChange } = useMoneyInput(
    value,
    onChange
  )

  return (
    <input
      ref={inputRef}
      value={display}
      onChange={handleChange}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
      placeholder="—"
      aria-label={ariaLabel}
      inputMode="decimal"
      enterKeyHint="next"
      autoComplete="off"
      spellCheck={false}
      maxLength={24}
      className={cn(
        "tnum h-full min-w-0 flex-1 bg-transparent text-left text-base outline-none placeholder:font-normal placeholder:text-muted-foreground/40",
        withResult && "pb-3",
        invalid ? "text-expense" : "text-foreground"
      )}
    />
  )
}
