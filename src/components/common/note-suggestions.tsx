"use client"

import { useId } from "react"

import { type NoteSuggestion } from "@/lib/domain"
import { cn } from "@/lib/utils"

interface NoteSuggestionsProps {
  suggestions: NoteSuggestion[]
  /** Index of the keyboard-highlighted suggestion. */
  highlightedIndex: number
  onSelect: (text: string) => void
  className?: string
}

/**
 * The dropdown under a text field that offers earlier notes and transaction
 * descriptions. Rendered by the khata sheet's Item cells and the quick-entry
 * Note field. Options are not focusable: the owning input keeps focus and
 * walks the list with arrow keys, so the mobile keyboard never closes and —
 * on the khata sheet — the draft-commit-on-blur logic never misfires.
 */
export function NoteSuggestions({
  suggestions,
  highlightedIndex,
  onSelect,
  className,
}: NoteSuggestionsProps) {
  const listId = useId()

  if (suggestions.length === 0) return null

  return (
    <ul
      id={listId}
      role="listbox"
      data-suggestions=""
      aria-label="Earlier notes"
      className={cn(
        "absolute top-full right-0 left-0 z-20 mt-0.5 max-h-56 overflow-y-auto rounded-xl border bg-popover py-1 shadow-md",
        className
      )}
    >
      {suggestions.map((suggestion, index) => (
        <li
          key={suggestion.text}
          id={`${listId}-o${index}`}
          role="option"
          aria-selected={index === highlightedIndex}
        >
          <button
            type="button"
            tabIndex={-1}
            // preventDefault keeps focus in the field: no blur, no keyboard
            // dismissal, the draft line keeps its place.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onSelect(suggestion.text)}
            className={cn(
              "flex w-full touch-manipulation items-center justify-between gap-3 px-3.5 py-2.5 text-left text-base transition-colors select-none hover:bg-accent sm:py-2 sm:text-sm",
              index === highlightedIndex && "bg-accent"
            )}
          >
            <span className="min-w-0 truncate">{suggestion.text}</span>
            {suggestion.uses > 1 ? (
              <span
                className="tnum shrink-0 text-xs text-muted-foreground"
                aria-label={`used ${suggestion.uses} times`}
              >
                ×{suggestion.uses}
              </span>
            ) : null}
          </button>
        </li>
      ))}
    </ul>
  )
}
