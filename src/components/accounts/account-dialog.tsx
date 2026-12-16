"use client"

import { useState } from "react"
import { toast } from "sonner"

import { AccountIcon } from "@/components/common/account-icon"
import { ExpressionHint } from "@/components/common/expression-hint"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog"
import type { AccountDoc, AccountType } from "@/lib/db"
import {
  paisaToTaka,
  parseMoneyInput,
  sanitizeMoneyExpression,
} from "@/lib/domain"
import { cn } from "@/lib/utils"
import { useAccountActions } from "@/hooks"

import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABELS, PRESET_COLORS } from "@/lib/domain"
import {
  matchProviderName,
  providerAccountType,
  providerNameSuggestions,
} from "@/components/common/provider-match"
import { NoteSuggestions } from "@/components/common/note-suggestions"

interface AccountFormState {
  name: string
  type: AccountType
  color: string
  openingBalance: string
}

const EMPTY_ACCOUNT_FORM: AccountFormState = {
  name: "",
  type: "cash",
  color: PRESET_COLORS[0],
  openingBalance: "0",
}

interface AccountDialogProps {
  open: boolean
  editing: AccountDoc | null
  onOpenChange: (open: boolean) => void
}

/** Add/edit account dialog. The parent remounts it per open (via key), so the
 * form initialises fresh from `editing` without effects. */
export function AccountDialog({
  open,
  editing,
  onOpenChange,
}: AccountDialogProps) {
  const { create, update } = useAccountActions()
  const [saving, setSaving] = useState(false)

  const [form, setForm] = useState<AccountFormState>(() =>
    editing
      ? {
          name: editing.name,
          type: editing.type,
          color: editing.color,
          openingBalance: String(paisaToTaka(editing.openingBalance)),
        }
      : EMPTY_ACCOUNT_FORM
  )
  const [errors, setErrors] = useState<{
    name?: string
    openingBalance?: string
  }>({})

  const isPerson = form.type === "person"

  // An exact provider match supplies the official logo and replaces the
  // colour picker — the mark's own colours take over from a chosen tint.
  const provider = matchProviderName(form.name)

  // Name suggestions from the provider registry: typing "bka" offers
  // "bKash", accepting it names the account canonically and attaches the
  // logo. Typing the full name (or alias) attaches the logo silently.
  const [nameFocused, setNameFocused] = useState(false)
  const [nameHighlighted, setNameHighlighted] = useState(0)
  const [nameDismissed, setNameDismissed] = useState(false)
  const nameSuggestions =
    nameFocused && !nameDismissed ? providerNameSuggestions(form.name) : []

  // A name that exactly matches a provider (typed fully or picked from the
  // suggestions) snaps the type along — bKash is mobile money, BRAC Bank is
  // a bank. Only name changes apply it, so a manual type choice sticks
  // until the name matches something else.
  const applyName = (value: string) => {
    const provider = matchProviderName(value)
    setForm((f) => ({
      ...f,
      name: value,
      type: provider ? providerAccountType(provider) : f.type,
    }))
    setNameHighlighted(0)
  }

  const changeName = (value: string) => {
    applyName(value)
    if (nameDismissed) setNameDismissed(false)
  }

  const save = async () => {
    const nextErrors: typeof errors = {}
    const name = form.name.trim()
    if (!name) nextErrors.name = "Give this account a name."
    const openingBalance = parseMoneyInput(form.openingBalance)
    if (openingBalance === null) {
      nextErrors.openingBalance = "Enter a valid amount, 0 or more."
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0 || openingBalance === null) return

    setSaving(true)
    try {
      const values = {
        name,
        type: form.type,
        color: form.color,
        openingBalance,
      }
      if (editing) {
        await update(editing.id, values)
        toast.success(`“${name}” updated`)
      } else {
        await create(values)
        toast.success(`“${name}” added`)
      }
      onOpenChange(false)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the account")
    } finally {
      setSaving(false)
    }
  }

  return (
    // Always a centred Radix dialog — never the vaul drawer. This dialog is
    // opened on top of other drawers (quick entry), and stacked vaul drawers
    // break pointer handling on iOS.
    <ResponsiveDialog mode="dialog" open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent
        dialogClassName="sm:max-w-md"
        sheetClassName="sm:max-w-md"
      >
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>
            {editing ? "Edit account" : "Add account"}
          </ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            {editing
              ? "Update the name, type, colour or opening balance."
              : "Wallets, mobile money, bank accounts — they all live here."}
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <ResponsiveDialogBody className="flex flex-col gap-4">
          <div className="relative flex flex-col gap-1.5">
            <Label htmlFor="account-name">Name</Label>
            <Input
              id="account-name"
              placeholder={isPerson ? "e.g. Rakib" : "e.g. bKash, Cash wallet"}
              value={form.name}
              onChange={(e) => changeName(e.target.value)}
              onFocus={() => {
                setNameFocused(true)
                setNameHighlighted(0)
                setNameDismissed(false)
              }}
              onBlur={() => setNameFocused(false)}
              onKeyDown={(e) => {
                if (!nameFocused || nameSuggestions.length === 0) return
                if (e.key === "ArrowDown") {
                  e.preventDefault()
                  setNameHighlighted((h) =>
                    Math.min(h + 1, nameSuggestions.length - 1)
                  )
                } else if (e.key === "ArrowUp") {
                  e.preventDefault()
                  setNameHighlighted((h) => Math.max(h - 1, 0))
                } else if (e.key === "Enter") {
                  e.preventDefault()
                  const picked =
                    nameSuggestions[
                      Math.min(nameHighlighted, nameSuggestions.length - 1)
                    ]
                  if (picked) {
                    applyName(picked.text)
                    setNameDismissed(true)
                  }
                } else if (e.key === "Escape") {
                  e.preventDefault()
                  setNameDismissed(true)
                }
              }}
              aria-invalid={!!errors.name}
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
                  applyName(text)
                  setNameDismissed(true)
                }}
                className="mt-2"
              />
            ) : null}
            {errors.name ? (
              <p className="text-xs text-destructive">{errors.name}</p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="account-type">Type</Label>
            <Select
              value={form.type}
              onValueChange={(v) =>
                setForm((f) => ({ ...f, type: v as AccountType }))
              }
            >
              <SelectTrigger id="account-type" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ACCOUNT_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {ACCOUNT_TYPE_LABELS[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {isPerson ? (
              <p className="text-xs text-muted-foreground">
                Money someone is holding for you. Lend with a transfer to them,
                record repayments as transfers back — it never counts as
                spending or income, and stays out of your total balance.
              </p>
            ) : null}
          </div>

          {provider ? (
            <div className="flex flex-col gap-1.5">
              <Label id="account-logo-label">Logo</Label>
              <div className="flex min-h-9 items-center gap-3">
                <AccountIcon type={form.type} name={form.name} />
                <p className="text-sm text-muted-foreground">
                  {provider.label} — matched from the name
                </p>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <Label id="account-color-label">Color</Label>
              <div
                role="radiogroup"
                aria-labelledby="account-color-label"
                className="flex flex-wrap gap-2"
              >
                {PRESET_COLORS.map((color) => {
                  const on = color === form.color
                  return (
                    <button
                      key={color}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      aria-label={color}
                      onClick={() => setForm((f) => ({ ...f, color }))}
                      className={cn(
                        "size-7 rounded-full border transition-transform select-none active:scale-95",
                        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                        on
                          ? "ring-2 ring-ring ring-offset-2 ring-offset-background"
                          : ""
                      )}
                      style={{ backgroundColor: color }}
                    />
                  )
                })}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="account-balance">Opening balance</Label>
            <div className="relative">
              <span
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground"
                aria-hidden="true"
              >
                ৳
              </span>
              <Input
                id="account-balance"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={form.openingBalance}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    openingBalance: sanitizeMoneyExpression(e.target.value),
                  }))
                }
                aria-invalid={!!errors.openingBalance}
                className="pl-8"
              />
            </div>
            <ExpressionHint value={form.openingBalance} />
            {errors.openingBalance ? (
              <p className="text-xs text-destructive">
                {errors.openingBalance}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                {isPerson
                  ? "What they are holding right now — money they owe you — before any tracked activity."
                  : "What the account holds right now, before any tracked activity."}
              </p>
            )}
          </div>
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
            onClick={save}
            disabled={saving}
          >
            {editing ? "Save changes" : "Add account"}
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}
