"use client"

import { useState } from "react"
import Link from "next/link"
import { toast } from "sonner"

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
import { useAccountActions } from "@/hooks"
import { cn } from "@/lib/utils"

import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABELS, PRESET_COLORS } from "@/lib/domain"
import { PROVIDER_ICONS } from "@/components/common/provider-icons.generated"
import {
  matchProviderName,
  providerNameSuggestions,
} from "@/components/common/provider-match"
import { NoteSuggestions } from "@/components/common/note-suggestions"

interface AccountFormState {
  name: string
  type: AccountType
  color: string
  icon: string | null
  openingBalance: string
}

const EMPTY_ACCOUNT_FORM: AccountFormState = {
  name: "",
  type: "cash",
  color: PRESET_COLORS[0],
  icon: null,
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
          icon: editing.icon,
          openingBalance: String(paisaToTaka(editing.openingBalance)),
        }
      : EMPTY_ACCOUNT_FORM
  )
  const [errors, setErrors] = useState<{
    name?: string
    openingBalance?: string
  }>({})

  const isPerson = form.type === "person"

  // Name suggestions from the provider registry: typing "bka" offers
  // "bKash", accepting it names the account canonically and attaches the
  // logo. Typing the full name (or alias) attaches the logo silently.
  const [nameFocused, setNameFocused] = useState(false)
  const [nameHighlighted, setNameHighlighted] = useState(0)
  const [nameDismissed, setNameDismissed] = useState(false)
  const nameSuggestions =
    nameFocused && !nameDismissed ? providerNameSuggestions(form.name) : []

  const changeName = (value: string) => {
    const match = matchProviderName(value)
    setForm((f) => ({
      ...f,
      name: value,
      // An exact provider match lights up the logo; a later manual pick in
      // the Logo section overrides it.
      icon: match ? match.id : f.icon,
    }))
    setNameHighlighted(0)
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
        icon: form.icon,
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
                    setForm((f) => ({
                      ...f,
                      name: picked.text,
                      icon: picked.id,
                    }))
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
                  const provider = Object.values(PROVIDER_ICONS).find(
                    (p) => p.label === text
                  )
                  setForm((f) => ({
                    ...f,
                    name: text,
                    icon: provider?.id ?? f.icon,
                  }))
                  setNameDismissed(true)
                }}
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

          <div className="flex flex-col gap-1.5">
            <Label>Logo</Label>
            <div
              className="grid max-h-40 grid-cols-6 gap-1.5 overflow-y-auto rounded-xl border bg-card p-2 sm:grid-cols-8"
              role="radiogroup"
              aria-label="Provider logo"
            >
              <button
                type="button"
                role="radio"
                aria-checked={form.icon === null}
                aria-label="No logo — generic icon"
                onClick={() => setForm((f) => ({ ...f, icon: null }))}
                className={cn(
                  "flex min-h-11 items-center justify-center rounded-lg border text-xs font-medium transition-colors select-none active:scale-95",
                  form.icon === null
                    ? "border-primary bg-accent ring-1 ring-primary"
                    : "border-border hover:bg-accent"
                )}
              >
                None
              </button>
              {Object.values(PROVIDER_ICONS).map((provider) => {
                const on = form.icon === provider.id
                return (
                  <button
                    key={provider.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={`${provider.label} logo`}
                    title={provider.label}
                    onClick={() =>
                      setForm((f) => ({ ...f, icon: provider.id }))
                    }
                    className={cn(
                      "flex min-h-11 touch-manipulation items-center justify-center rounded-lg border p-1.5 transition-colors select-none active:scale-95",
                      on
                        ? "border-primary bg-accent ring-1 ring-primary"
                        : "border-border hover:bg-accent"
                    )}
                  >
                    <span className="flex h-7 w-full items-center justify-center">
                      <provider.Component />
                    </span>
                  </button>
                )
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              Optional — a provider mark instead of the generic icon.{" "}
              <Link
                href="/icons"
                target="_blank"
                className="text-primary hover:underline"
              >
                See all logos
              </Link>
              . Missing a brand? It can be added to the icon list.
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>Colour</Label>
            <div
              className="flex items-center gap-2"
              role="radiogroup"
              aria-label="Account colour"
            >
              {PRESET_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={form.color === c}
                  aria-label={`Colour ${c}`}
                  onClick={() => setForm((f) => ({ ...f, color: c }))}
                  className={cn(
                    "flex size-9 items-center justify-center rounded-full transition-shadow pointer-coarse:size-11",
                    form.color === c
                      ? "ring-2 ring-ring ring-offset-2 ring-offset-background"
                      : "ring-1 ring-border hover:ring-muted-foreground/50"
                  )}
                >
                  <span
                    className="h-5 w-5 rounded-full"
                    style={{ backgroundColor: c }}
                  />
                </button>
              ))}
            </div>
          </div>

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
