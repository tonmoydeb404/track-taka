"use client"

import { useEffect, useId, useState } from "react"

import { useIsMobile } from "@/hooks"
import { type NoteSuggestion } from "@/lib/domain"
import { cn } from "@/lib/utils"

/**
 * The gap between the bottom of the layout viewport and the bottom of the
 * visible viewport — i.e. exactly where the software keyboard sits on
 * mobile. 0 when there is no keyboard (or no visualViewport API).
 */
function useKeyboardGap(): number {
  const [gap, setGap] = useState(0)

  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const update = () =>
      setGap(
        Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop)))
      )
    update()
    vv.addEventListener("resize", update)
    vv.addEventListener("scroll", update)
    window.addEventListener("resize", update)
    return () => {
      vv.removeEventListener("resize", update)
      vv.removeEventListener("scroll", update)
      window.removeEventListener("resize", update)
    }
  }, [])

  return gap
}

interface NoteSuggestionsProps {
  suggestions: NoteSuggestion[]
  /** Index of the keyboard-highlighted suggestion. */
  highlightedIndex: number
  onSelect: (text: string) => void
  className?: string
}

/**
 * Suggestions for a text field that offers earlier notes and transaction
 * descriptions (khata Item cells, quick-entry Note, account names).
 *
 * Desktop: a dropdown under the field — a small combo box.
 * Mobile: a chip row pinned to the top edge of the software keyboard
 * (anchored via visualViewport), so the keyboard can never cover it and a
 * tap fills the field without closing the keyboard. Both variants keep
 * focus in the field — options are never focusable.
 */
export function NoteSuggestions({
  suggestions,
  highlightedIndex,
  onSelect,
  className,
}: NoteSuggestionsProps) {
  const listId = useId()
  const isMobile = useIsMobile()
  const keyboardGap = useKeyboardGap()

  if (suggestions.length === 0) return null

  const optionProps = (suggestion: NoteSuggestion, index: number) => ({
    id: `${listId}-o${index}`,
    role: "option" as const,
    "aria-selected": index === highlightedIndex,
    tabIndex: -1,
    // preventDefault keeps focus in the field: no blur, no keyboard
    // dismissal, the draft line keeps its place.
    onPointerDown: (e: React.PointerEvent) => e.preventDefault(),
    onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
    onClick: () => onSelect(suggestion.text),
  })

  if (isMobile) {
    return (
      <div
        role="listbox"
        data-suggestions=""
        aria-label="Earlier notes"
        className={cn("fixed inset-x-0 z-[60]", className)}
        style={{ bottom: keyboardGap }}
      >
        <div className="flex gap-2 overflow-x-auto border-y bg-popover/95 px-3 py-2 shadow-md backdrop-blur">
          {suggestions.map((suggestion, index) => (
            <button
              key={suggestion.text}
              type="button"
              {...optionProps(suggestion, index)}
              className={cn(
                "shrink-0 touch-manipulation rounded-full border bg-card px-3.5 py-2 text-sm font-medium transition-colors select-none active:scale-95",
                index === highlightedIndex
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border hover:bg-accent"
              )}
            >
              {suggestion.text}
            </button>
          ))}
        </div>
      </div>
    )
  }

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
            onPointerDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onSelect(suggestion.text)}
            className={cn(
              "flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left text-sm transition-colors select-none hover:bg-accent",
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
