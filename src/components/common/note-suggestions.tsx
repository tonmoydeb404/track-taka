"use client"

import { useId } from "react"

import { type NoteSuggestion } from "@/lib/domain"
import { cn } from "@/lib/utils"

interface NoteSuggestionsProps {
  suggestions: NoteSuggestion[]
  /** Index of the keyboard-highlighted suggestion. */
  highlightedIndex: number
  onSelect: (text: string) => void
  /** Visible caption above the chips; also the listbox's accessible name. */
  label?: string
  className?: string
}

/**
 * Suggestions for a text field that offers earlier notes, descriptions or
 * names (khata Item cells, quick-entry Note, account and bill names).
 *
 * Renders in flow, directly under the field it belongs to: a small
 * "Suggestions" caption above tappable chips, so the choices visibly
 * attach to that field instead of floating over the page or the keyboard.
 * The band fades in growing out from under the field, chips cascade in
 * behind it (reduced-motion users get the instant version via the global
 * guard). Chips are never focusable — a tap fills the field while focus
 * stays in it (the input's arrow keys drive the highlight, combo-box
 * style).
 */
export function NoteSuggestions({
  suggestions,
  highlightedIndex,
  onSelect,
  label = "Suggestions",
  className,
}: NoteSuggestionsProps) {
  const listId = useId()

  if (suggestions.length === 0) return null

  return (
    <div
      id={listId}
      role="listbox"
      data-suggestions=""
      aria-label={label}
      className={cn(
        // Grow out from under the field instead of popping in.
        "flex flex-col gap-1.5 rounded-xl bg-muted/40 px-3 py-2.5 animate-in fade-in slide-in-from-top-1 duration-150 ease-out",
        className
      )}
    >
      <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </span>
      <div className="flex flex-wrap gap-1.5">
        {suggestions.map((suggestion, index) => (
          <button
            key={suggestion.text}
            id={`${listId}-o${index}`}
            role="option"
            aria-selected={index === highlightedIndex}
            type="button"
            tabIndex={-1}
            // preventDefault keeps focus in the field: no blur, no keyboard
            // dismissal, the draft line keeps its place.
            onPointerDown={(e: React.PointerEvent) => e.preventDefault()}
            onMouseDown={(e: React.MouseEvent) => e.preventDefault()}
            onClick={() => onSelect(suggestion.text)}
            title={
              suggestion.uses > 1
                ? `Used ${suggestion.uses} times`
                : undefined
            }
            style={{
              animationDelay: `${index * 25}ms`,
              animationFillMode: "backwards",
            }}
            className={cn(
              "flex min-h-8 max-w-full touch-manipulation items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium transition-colors select-none active:scale-95 animate-in fade-in zoom-in-95 duration-150 ease-out",
              index === highlightedIndex
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card hover:bg-accent"
            )}
          >
            <span className="min-w-0 truncate">{suggestion.text}</span>
            {suggestion.uses > 1 ? (
              <span
                className="tnum shrink-0 text-xs opacity-70"
                aria-label={`used ${suggestion.uses} times`}
              >
                ×{suggestion.uses}
              </span>
            ) : null}
          </button>
        ))}
      </div>
    </div>
  )
}
