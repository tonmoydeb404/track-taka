"use client"

import * as React from "react"
import { flushSync } from "react-dom"

import {
  caretInExpression,
  countExpressionChars,
  formatMoneyExpression,
  sanitizeMoneyExpression,
} from "@/lib/domain"

interface UseMoneyInputResult {
  /** Formatted display string ("12,500") for the input's value. */
  value: string
  /** Event handler for the input's onChange. */
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void
}

/**
 * Amount field that shows thousands separators while typing — "12500"
 * renders as "12,500" — while state keeps the plain sanitized expression
 * ("12500"), so parsing and inline math are untouched. Commas typed or
 * pasted are dropped, as sanitizeMoneyExpression already did.
 *
 * Inserting a separator shifts the caret and React resets it whenever a
 * controlled value changes, so the change handler flushes the commit
 * synchronously and re-anchors the caret after the same surviving
 * characters — digits, operators and dots alike, so a just-typed "." or
 * "+" keeps receiving the next keystroke. When the sanitized value equals
 * the current state React skips the commit, leaving the raw text in the
 * field; that case is synced here by hand. Consequence of grouping: a
 * backspace over a comma is re-inserted on reformat, so it takes a second
 * press to remove the digit before it.
 */
export function useMoneyInput(
  value: string,
  onChange: (next: string) => void
): UseMoneyInputResult {
  const handleChange = React.useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const input = e.currentTarget
      const caret = input.selectionStart ?? input.value.length
      const kept = countExpressionChars(input.value, caret)
      const next = sanitizeMoneyExpression(input.value)
      flushSync(() => {
        onChange(next)
      })
      const display = formatMoneyExpression(next)
      // React skipped the commit (same value): the field still shows the
      // raw text, including anything sanitize dropped — restore the
      // formatted display ourselves before anchoring the caret.
      if (input.value !== display) input.value = display
      const pos = caretInExpression(input.value, kept)
      input.setSelectionRange(pos, pos)
    },
    [onChange]
  )

  return { value: formatMoneyExpression(value), onChange: handleChange }
}
