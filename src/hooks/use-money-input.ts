"use client"

import * as React from "react"
import { flushSync } from "react-dom"

import { formatMoneyExpression, sanitizeMoneyExpression } from "@/lib/domain"

/** Number of 0-9 characters in `text`. */
function countDigits(text: string): number {
  let count = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] >= "0" && text[i] <= "9") count++
  }
  return count
}

/** Index just after the `n`th digit in `text`, or the end of it. */
function caretAfterDigits(text: string, n: number): number {
  let seen = 0
  let i = 0
  while (i < text.length && seen < n) {
    if (text[i] >= "0" && text[i] <= "9") seen++
    i++
  }
  return i
}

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
 * synchronously and re-anchors the caret after the same number of digits.
 * Consequence of grouping: a backspace over a comma is re-inserted on
 * reformat, so it takes a second press to remove the digit before it.
 */
export function useMoneyInput(
  value: string,
  onChange: (next: string) => void
): UseMoneyInputResult {
  const handleChange = React.useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const input = e.currentTarget
      const caret = input.selectionStart ?? input.value.length
      const digits = countDigits(input.value.slice(0, caret))
      flushSync(() => {
        onChange(sanitizeMoneyExpression(input.value))
      })
      // The DOM now shows the formatted value; put the caret back where
      // the digits it was between ended up.
      const pos = caretAfterDigits(input.value, digits)
      input.setSelectionRange(pos, pos)
    },
    [onChange]
  )

  return { value: formatMoneyExpression(value), onChange: handleChange }
}
