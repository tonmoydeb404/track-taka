"use client"

import { useMemo, useState } from "react"
import { Trash2 } from "lucide-react"

import { ExpressionHint } from "@/components/common/expression-hint"
import { NoteSuggestions } from "@/components/common/note-suggestions"
import { CategoryPicker } from "@/components/quick-entry/category-picker"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog"
import { useBills, useNoteSuggestions } from "@/hooks"
import type { BillDoc } from "@/lib/db"
import {
  EXPENSE_CATEGORIES,
  paisaToTaka,
  parseMoneyInput,
  sanitizeMoneyExpression,
  type SuggestionEntry,
} from "@/lib/domain"
import { cn } from "@/lib/utils"

import { ordinal } from "../utils"

interface BillSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Set to edit that bill; null to create. */
  editing: BillDoc | null
  onSave: (draft: {
    name: string
    amount: number
    categoryId: string
    /** Left out on purpose: paying picks the account at pay time. */
    accountId?: string
    dueDays: number[]
    remindDaysBefore: number
  }) => void
  onRemove: () => void
  onPauseToggle: () => void
}

const REMIND_OPTIONS = [
  { value: 0, label: "On the day" },
  { value: 1, label: "1 day before" },
  { value: 3, label: "3 days before" },
  { value: 5, label: "5 days before" },
  { value: 7, label: "7 days before" },
]

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1)

/**
 * Create or edit one recurring bill. Remount per open (the parent changes
 * the key) so the form starts fresh from `editing`.
 */
export function BillSheet({
  open,
  onOpenChange,
  editing,
  onSave,
  onRemove,
  onPauseToggle,
}: BillSheetProps) {
  const [name, setName] = useState(editing?.name ?? "")
  const [amount, setAmount] = useState(
    editing ? String(paisaToTaka(editing.amount)) : ""
  )
  const [categoryId, setCategoryId] = useState(
    editing?.categoryId ?? EXPENSE_CATEGORIES[2]?.id ?? "bills"
  )
  const [dueDays, setDueDays] = useState<number[]>(editing?.dueDays ?? [1])
  const [remindDaysBefore, setRemindDaysBefore] = useState(
    editing?.remindDaysBefore ?? 3
  )
  const [touched, setTouched] = useState(false)

  // Name suggestions: earlier bills plus everything already suggested
  // elsewhere (khata items, transaction descriptions).
  const billsQuery = useBills()
  const billEntries = useMemo<SuggestionEntry[]>(
    () =>
      billsQuery.data.flatMap((b) =>
        b.name.trim() === ""
          ? []
          : [{ text: b.name, date: b.updatedAt }]
      ),
    [billsQuery.data]
  )
  const { suggest: suggestNames } = useNoteSuggestions(billEntries)
  const [nameFocused, setNameFocused] = useState(false)
  const [nameHighlighted, setNameHighlighted] = useState(0)
  const [nameDismissed, setNameDismissed] = useState(false)
  const nameSuggestions =
    nameFocused && !nameDismissed ? suggestNames(name) : []

  const parsedAmount = parseMoneyInput(amount)
  const amountValid = parsedAmount !== null && parsedAmount > 0
  const valid = name.trim() !== "" && amountValid && dueDays.length > 0

  const dueDaysLabel = useMemo(
    () =>
      [...dueDays]
        .sort((a, b) => a - b)
        .map(ordinal)
        .join(" & "),
    [dueDays]
  )

  const toggleDay = (day: number) =>
    setDueDays((days) =>
      days.includes(day)
        ? days.length > 1
          ? days.filter((d) => d !== day)
          : days
        : [...days, day]
    )

  const submit = () => {
    setTouched(true)
    if (!valid || parsedAmount === null) return
    onSave({
      name: name.trim(),
      amount: parsedAmount,
      categoryId,
      dueDays: [...dueDays].sort((a, b) => a - b),
      remindDaysBefore,
    })
  }

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent
        dialogClassName="sm:max-w-md"
        sheetClassName="sm:max-w-md"
        drawerClassName="max-h-[92dvh] overflow-y-auto"
      >
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>
            {editing ? "Edit bill" : "New recurring bill"}
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Monthly on the days you choose, with a reminder before each one.
            Paying asks which account to use.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <ResponsiveDialogBody className="flex flex-col gap-5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="bill-name">Name</Label>
            <Input
              id="bill-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value)
                setNameHighlighted(0)
                if (nameDismissed) setNameDismissed(false)
              }}
              onFocus={() => {
                setNameFocused(true)
                setNameHighlighted(0)
                setNameDismissed(false)
              }}
              onBlur={() => setNameFocused(false)}
              onKeyDown={(e) => {
                if (nameFocused && nameSuggestions.length > 0) {
                  if (e.key === "ArrowDown") {
                    e.preventDefault()
                    setNameHighlighted((h) =>
                      Math.min(h + 1, nameSuggestions.length - 1)
                    )
                    return
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault()
                    setNameHighlighted((h) => Math.max(h - 1, 0))
                    return
                  }
                  if (e.key === "Enter") {
                    // Accept instead of losing the pick; the list empties
                    // (it never suggests the exact text) so nothing loops.
                    e.preventDefault()
                    const picked =
                      nameSuggestions[
                        Math.min(nameHighlighted, nameSuggestions.length - 1)
                      ]
                    if (picked) setName(picked.text)
                    return
                  }
                  if (e.key === "Escape") {
                    e.preventDefault()
                    setNameDismissed(true)
                    return
                  }
                }
              }}
              placeholder="e.g. TV bill, House rent"
              maxLength={60}
              aria-invalid={touched && name.trim() === ""}
              aria-autocomplete="list"
              aria-expanded={
                nameFocused && nameSuggestions.length > 0 ? true : undefined
              }
            />
            {nameFocused && nameSuggestions.length > 0 ? (
              <NoteSuggestions
                suggestions={nameSuggestions}
                highlightedIndex={nameHighlighted}
                onSelect={(text) => {
                  setName(text)
                  setNameDismissed(true)
                }}
                className="mt-2"
              />
            ) : null}
            {touched && name.trim() === "" ? (
              <p className="text-xs text-destructive" role="alert">
                Give the bill a name.
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="bill-amount">Amount</Label>
            <div className="relative">
              <span
                className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-xl text-muted-foreground"
                aria-hidden="true"
              >
                ৳
              </span>
              <Input
                id="bill-amount"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={amount}
                onChange={(e) =>
                  setAmount(sanitizeMoneyExpression(e.target.value))
                }
                placeholder="0"
                aria-invalid={touched && !amountValid}
                className="h-14 pl-10 text-2xl font-semibold tabular-nums pointer-coarse:h-14"
              />
            </div>
            <ExpressionHint value={amount} />
            {touched && !amountValid ? (
              <p className="text-sm text-destructive" role="alert">
                Enter an amount above 0.
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label className="text-xs font-medium text-muted-foreground">
              Category
            </Label>
            <CategoryPicker
              type="expense"
              value={categoryId}
              onChange={setCategoryId}
            />
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="text-xs font-medium text-muted-foreground">
              Due on
            </legend>
            <div className="grid grid-cols-7 gap-1.5">
              {DAYS.map((day) => {
                const on = dueDays.includes(day)
                return (
                  <button
                    key={day}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => toggleDay(day)}
                    className={cn(
                      "tnum flex min-h-10 touch-manipulation items-center justify-center rounded-lg border text-sm font-medium transition-colors select-none active:scale-95",
                      on
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card hover:bg-accent"
                    )}
                  >
                    {day}
                  </button>
                )
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              Every month on {dueDaysLabel}
              {dueDays.some((d) => d > 28)
                ? " (late months use their last day)"
                : ""}
              . Pick two days for split payments.
            </p>
          </fieldset>

          <div className="flex flex-col gap-1.5">
            <Label className="text-xs font-medium text-muted-foreground">
              Remind me
            </Label>
            <div className="flex flex-wrap gap-1.5">
              {REMIND_OPTIONS.map((option) => {
                const on = remindDaysBefore === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setRemindDaysBefore(option.value)}
                    className={cn(
                      "min-h-10 touch-manipulation rounded-full border px-3.5 text-sm font-medium transition-colors select-none active:scale-95",
                      on
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card hover:bg-accent"
                    )}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              Daily from then until it is paid or you snooze it.
            </p>
          </div>

          {editing ? (
            <div className="flex flex-col gap-2">
              <Button
                variant="outline"
                className="w-full"
                onClick={onPauseToggle}
              >
                {editing.active ? "Pause this bill" : "Resume this bill"}
              </Button>
              <Button
                variant="ghost"
                className="w-full text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={onRemove}
              >
                <Trash2 aria-hidden="true" />
                Delete bill
              </Button>
            </div>
          ) : null}
        </ResponsiveDialogBody>

        <ResponsiveDialogFooter>
          <Button
            variant="outline"
            className="flex-1 sm:flex-none"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            className="flex-1 sm:flex-none"
            onClick={submit}
            disabled={!valid}
          >
            {editing ? "Save changes" : "Add bill"}
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
