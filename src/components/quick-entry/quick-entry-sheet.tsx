"use client"

import * as React from "react"
import { useCallback, useMemo } from "react"
import { CalendarIcon, ClockIcon } from "lucide-react"
import { toast } from "sonner"

import { AccountDialog } from "@/components/accounts"
import { fireConfetti } from "@/components/common/confetti"
import { NoteSuggestions } from "@/components/common/note-suggestions"
import { AccountPicker } from "@/components/quick-entry/account-picker"
import { OperatorKeys } from "@/components/common/operator-keys"
import { AmountInput } from "@/components/quick-entry/amount-input"
import { CategoryPicker } from "@/components/quick-entry/category-picker"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
  useAccounts,
  useBillActions,
  useFeeForTransaction,
  useIsMobile,
  useMoneyInput,
  useNoteActions,
  useNoteSuggestions,
  useQuickEntryParams,
  useTransaction,
  useTransactionActions,
} from "@/hooks"
import {
  useRxQuery,
  type AccountDoc,
  type BillDoc,
  type BillSettlementDoc,
  type NoteDoc,
  type TransactionDoc,
  type TransactionType,
} from "@/lib/db"
import {
  billStatus,
  categoriesFor,
  dayKey,
  formatDate,
  formatMoney,
  formatTime,
  paisaToTaka,
  parseMoneyInput,
  sanitizeMoneyExpression,
} from "@/lib/domain"
import { cn } from "@/lib/utils"

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** 48 half-hour slots: 12:00 AM … 11:30 PM */
const TIME_SLOTS: string[] = (() => {
  const slots: string[] = []
  const d = new Date(2000, 0, 1)
  for (let i = 0; i < 48; i++) {
    d.setHours(0, i * 30, 0, 0)
    slots.push(
      d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    )
  }
  return slots
})()

function slotIndexFromDate(d: Date): number {
  return d.getHours() * 2 + (d.getMinutes() >= 30 ? 1 : 0)
}

/** Keep the time-of-day when the calendar day changes. */
function mergeDay(day: Date, current: Date): Date {
  const next = new Date(day)
  next.setHours(current.getHours(), current.getMinutes(), 0, 0)
  return next
}

function savedToastLabel(
  type: TransactionType,
  amount: number,
  description: string
): string {
  const tail = description ? ` · ${description}` : ""
  if (type === "income") return `Income saved: ${formatMoney(amount)}${tail}`
  if (type === "transfer")
    return `Transfer saved: ${formatMoney(amount)}${tail}`
  return `Expense saved: ${formatMoney(amount)}${tail}`
}

/** Default description for a transfer's charge expense. */
function chargeLabel(
  transfer: { accountId: string; toAccountId: string | null },
  accounts: AccountDoc[]
): string {
  const from = accounts.find((a) => a.id === transfer.accountId)?.name
  const to = accounts.find((a) => a.id === transfer.toAccountId)?.name
  const leg = from && to ? `${from} → ${to}` : undefined
  return leg ? `Transfer charge · ${leg}` : "Transfer charge"
}

/** Initial form values, resolved from the loaded accounts/transaction. */
function initialFormState(
  type: TransactionType,
  tx: TransactionDoc | null,
  accounts: AccountDoc[],
  /** A khata row the new transaction starts from. */
  prefill: NoteDoc | null,
  /** The charge linked to `tx`, when editing a transfer that has one. */
  fee: TransactionDoc | null,
  /** A recurring bill being paid — the entry starts from its defaults. */
  bill: BillDoc | null
) {
  if (tx) {
    return {
      type: tx.type,
      amount: String(paisaToTaka(tx.amount)),
      categoryId: tx.categoryId,
      accountId: tx.accountId,
      toAccountId: tx.toAccountId,
      fee: fee ? String(paisaToTaka(fee.amount)) : "",
      description: tx.description,
      date: new Date(tx.date),
    }
  }

  if (bill) {
    return {
      type: "expense" as TransactionType,
      amount: String(paisaToTaka(bill.amount)),
      categoryId: bill.categoryId,
      // Bills no longer pin an account: if the bill has none stored, leave
      // the picker empty so paying always asks which account to use.
      accountId: bill.accountId || null,
      toAccountId: null,
      fee: "",
      description: bill.name,
      date: new Date(),
    }
  }

  const catKind = type === "income" ? "income" : "expense"
  const first = accounts[0]
  const second = accounts.find((a) => a.id !== first?.id)
  const base = {
    type,
    amount: "",
    categoryId: categoriesFor(catKind)[0]?.id ?? null,
    accountId: first?.id ?? null,
    toAccountId: second?.id ?? first?.id ?? null,
    fee: "",
    description: "",
    date: new Date(),
  }
  if (!prefill) return base
  // Hand-over from a khata row: its text and amount become the draft, and
  // the date is the day the row was written — recording often happens days
  // later, but the transaction belongs to the day of the purchase.
  return {
    ...base,
    type: "expense" as TransactionType,
    amount: prefill.amount,
    description: prefill.note,
    categoryId: categoriesFor("expense")[0]?.id ?? null,
    date: new Date(prefill.createdAt),
  }
}

// ---------------------------------------------------------------------------
// QuickEntrySheet
// ---------------------------------------------------------------------------

/**
 * The core add/edit transaction sheet. The open state lives in the URL
 * (`?add=<type>` / `?edit=<txId>`), so it can be rendered once at the app
 * root, the back button closes it, and any entry can be deep-linked. The form
 * itself remounts on every open session (see `session`), which resets its
 * state without effects.
 */
export function QuickEntrySheet() {
  const entry = useQuickEntryParams()
  const [addingAccount, setAddingAccount] = React.useState(false)

  return (
    <>
      <ResponsiveDialog
        open={entry.isOpen}
        onOpenChange={(o) => !o && entry.close()}
      >
        <ResponsiveDialogContent
          className="flex flex-col"
          drawerClassName="h-[92dvh] data-[vaul-drawer-direction=bottom]:max-h-[92dvh] data-[vaul-drawer-direction=bottom]:rounded-t-2xl"
          sheetClassName="sm:max-w-md sm:rounded-l-2xl"
        >
          <ResponsiveDialogHeader className="gap-1 pb-3 text-left">
            <ResponsiveDialogTitle>
              {entry.editingTxId ? "Edit transaction" : "Quick entry"}
            </ResponsiveDialogTitle>
            <ResponsiveDialogDescription className="text-xs">
              Saved on this device instantly
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>

          <QuickEntryForm
            key={entry.session}
            editingTxId={entry.editingTxId}
            initialType={entry.type}
            fromNoteId={entry.fromNoteId}
            onCreateAccount={() => setAddingAccount(true)}
          />
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      {/* Sibling of the quick-entry sheet, not inside it: the transaction
          form opens this when the device has no account to record on. The
          key remounts it per open so a half-filled form never survives a
          close without saving. */}
      <AccountDialog
        key={String(addingAccount)}
        open={addingAccount}
        editing={null}
        onOpenChange={setAddingAccount}
      />
    </>
  )
}

interface QuickEntryFormProps {
  editingTxId: string | null
  initialType: TransactionType
  /** Khata row to start from, when recording from the sheet. */
  fromNoteId: string | null
  /** Opens the sibling account dialog when the device has no account. */
  onCreateAccount: () => void
}

/** Waits for accounts (and the transaction, and the khata row) first. */
function QuickEntryForm({
  editingTxId,
  initialType,
  fromNoteId,
  onCreateAccount,
}: QuickEntryFormProps) {
  const entry = useQuickEntryParams()
  const accountsQuery = useAccounts()
  const { transaction, isLoading: txLoading } = useTransaction(editingTxId)
  const { fee: existingFee, isLoading: feeLoading } = useFeeForTransaction(
    transaction?.type === "transfer" ? transaction.id : null
  )
  const billId = entry.billId
  const billQuery = useRxQuery<BillDoc>(
    useCallback((db) => (billId ? db.bills.findOne(billId) : null), [billId])
  )
  const prefillQuery = useRxQuery<NoteDoc>(
    useCallback(
      (db) => (fromNoteId ? db.notes.findOne(fromNoteId) : null),
      [fromNoteId]
    )
  )

  if (
    accountsQuery.isLoading ||
    txLoading ||
    feeLoading ||
    (billId !== null && billQuery.isLoading) ||
    (fromNoteId !== null && prefillQuery.isLoading)
  ) {
    return (
      <ResponsiveDialogBody>
        <p className="text-sm text-muted-foreground" role="status">
          Loading…
        </p>
      </ResponsiveDialogBody>
    )
  }

  if (editingTxId && !transaction) {
    return (
      <ResponsiveDialogBody>
        <p className="text-sm text-muted-foreground" role="alert">
          This transaction no longer exists.
        </p>
      </ResponsiveDialogBody>
    )
  }

  if (accountsQuery.data.length === 0) {
    // The sibling account dialog opens on top; once an account exists the
    // live query flips and the transaction form takes over, khata pre-fill
    // intact.
    return (
      <ResponsiveDialogBody className="flex flex-col items-start gap-3">
        <p className="text-sm text-muted-foreground">
          Create an account first, then you can record transactions.
        </p>
        <Button onClick={onCreateAccount}>Create an account</Button>
      </ResponsiveDialogBody>
    )
  }

  return (
    <QuickEntryFields
      editingTx={transaction}
      initialType={initialType}
      accounts={accountsQuery.data}
      prefill={prefillQuery.data[0] ?? null}
      fromNoteId={fromNoteId}
      existingFee={existingFee}
      bill={billId ? (billQuery.data[0] ?? null) : null}
    />
  )
}

interface QuickEntryFieldsProps {
  editingTx: TransactionDoc | null
  initialType: TransactionType
  accounts: AccountDoc[]
  prefill: NoteDoc | null
  fromNoteId: string | null
  /** The charge linked to `editingTx`, when editing a transfer with one. */
  existingFee: TransactionDoc | null
  /** A recurring bill being paid — settles on save, confetti on success. */
  bill: BillDoc | null
}

function QuickEntryFields({
  editingTx,
  initialType,
  accounts,
  prefill,
  fromNoteId,
  existingFee,
  bill,
}: QuickEntryFieldsProps) {
  const entry = useQuickEntryParams()
  const { create, update, remove, setTransferFee, restore } =
    useTransactionActions()
  const { settle, unsettle } = useBillActions()
  const { remove: removeNote } = useNoteActions()
  const isMobile = useIsMobile()
  const editing = Boolean(editingTx)

  // The bill's settled cycles: what billStatus reads to know which month is
  // next (and therefore which cycle this payment settles).
  const settlementsQuery = useRxQuery<BillSettlementDoc>(
    useCallback(
      (db) =>
        bill
          ? db.billSettlements.find({ selector: { billId: bill.id } })
          : null,
      [bill]
    )
  )
  const settledMonths = useMemo(
    () => new Set(settlementsQuery.data.map((s) => s.month)),
    [settlementsQuery.data]
  )

  const initial = React.useState(() =>
    initialFormState(
      initialType,
      editingTx,
      accounts,
      prefill,
      existingFee,
      bill
    )
  )[0]

  const [type, setType] = React.useState<TransactionType>(initial.type)
  const [amount, setAmount] = React.useState(initial.amount)
  const [categoryId, setCategoryId] = React.useState<string | null>(
    initial.categoryId
  )
  const [accountId, setAccountId] = React.useState<string | null>(
    initial.accountId
  )
  const [toAccountId, setToAccountId] = React.useState<string | null>(
    initial.toAccountId
  )
  const [fee, setFee] = React.useState(initial.fee)
  const feeInput = useMoneyInput(fee, setFee)
  const [description, setDescription] = React.useState(initial.description)
  const [date, setDate] = React.useState<Date>(initial.date)
  const [submitted, setSubmitted] = React.useState(false)

  // Note suggestions from the khata + earlier descriptions.
  const { suggest } = useNoteSuggestions()
  const [noteFocused, setNoteFocused] = React.useState(false)
  const [noteHighlighted, setNoteHighlighted] = React.useState(0)
  const [noteDismissed, setNoteDismissed] = React.useState(false)
  const noteSuggestionsOpen = noteFocused && !noteDismissed
  const noteSuggestions = noteSuggestionsOpen ? suggest(description) : []

  // The chip band mounts under the field; keep it out from behind the
  // software keyboard when the field sits low in the sheet.
  const noteSuggestionsRef = React.useRef<HTMLDivElement | null>(null)
  React.useEffect(() => {
    if (noteSuggestionsOpen) {
      noteSuggestionsRef.current?.scrollIntoView({ block: "nearest" })
    }
  }, [noteSuggestionsOpen])

  const submitLockRef = React.useRef(false) // double-submit lock
  const amountInputRef = React.useRef<HTMLInputElement>(null)

  // Auto-focus the amount on desktop (pointer devices); skip on touch so the
  // keyboard doesn't cover the sheet on phones.
  React.useEffect(() => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(pointer: fine)").matches
    ) {
      const timer = window.setTimeout(
        () => amountInputRef.current?.focus(),
        220
      )
      return () => window.clearTimeout(timer)
    }
  }, [])

  // Transfers must never have the same account on both sides. Instead of an
  // effect, derive the effective destination: if the current pick collides
  // with the source, fall back to the first other account.
  const effectiveToAccountId = React.useMemo(() => {
    if (type !== "transfer") return toAccountId
    if (toAccountId && toAccountId !== accountId) return toAccountId
    const other =
      accounts.find((a) => a.id !== accountId) ?? accounts[1] ?? accounts[0]
    return other?.id ?? null
  }, [type, toAccountId, accountId, accounts])

  const amountValue = parseMoneyInput(amount) ?? 0
  const amountValid = amountValue > 0
  const accountsValid =
    type !== "transfer" ||
    Boolean(
      accountId && effectiveToAccountId && accountId !== effectiveToAccountId
    )
  // Empty (or zero) means "no charge"; a parseable value must be positive.
  const feeValue = fee.trim() === "" ? 0 : (parseMoneyInput(fee) ?? -1)
  const feeValid = feeValue >= 0
  // An account is part of validity: paying a bill can start with the picker
  // deliberately empty, and save must wait until one is chosen.
  const canSave = amountValid && accountsValid && feeValid && Boolean(accountId)

  const handleTypeChange = (next: string) => {
    if (!next || next === type) return
    const nextType = next as TransactionType
    setType(nextType)
    setSubmitted(false)
    if (nextType === "transfer") {
      if (!toAccountId || toAccountId === accountId) {
        const other =
          accounts.find((a) => a.id !== accountId) ?? accounts[1] ?? accounts[0]
        setToAccountId(other?.id ?? null)
      }
    } else {
      const kind = nextType === "income" ? "income" : "expense"
      const options = categoriesFor(kind)
      if (!options.some((c) => c.id === categoryId)) {
        setCategoryId(options[0]?.id ?? null)
      }
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitted(true)
    if (submitLockRef.current) return
    if (!canSave || !accountId) return
    submitLockRef.current = true

    const draft = {
      type,
      amount: amountValue,
      categoryId: type === "transfer" ? null : categoryId,
      accountId,
      toAccountId: type === "transfer" ? effectiveToAccountId : null,
      description: description.trim(),
      date: date.toISOString(),
    }
    // Only a transfer can carry a charge; it is an expense on the source
    // account, linked back to the transfer.
    const wantsFee = type === "transfer" && feeValue > 0

    try {
      if (editingTx) {
        const before = editingTx
        const beforeFee = existingFee
        await update(editingTx.id, draft)
        // Reconcile the charge with the (possibly changed) fee input, and
        // keep it on the transfer's new date/source account. A transfer
        // converted to an expense/income loses its charge — the undo below
        // puts it back. `feeAfter` stays null when the charge was removed,
        // so undo restores the original via `restore`, not `update`.
        let feeAfter: TransactionDoc | null = null
        if (type === "transfer") {
          feeAfter = await setTransferFee(
            {
              id: editingTx.id,
              accountId: draft.accountId,
              date: draft.date,
              description: draft.description,
            },
            wantsFee ? feeValue : 0,
            chargeLabel(
              { accountId, toAccountId: effectiveToAccountId },
              accounts
            )
          )
        } else if (existingFee) {
          await remove(existingFee.id)
        }
        entry.close()
        toast("Transaction updated", {
          action: {
            label: "Undo",
            onClick: async () => {
              try {
                await update(before.id, {
                  type: before.type,
                  amount: before.amount,
                  categoryId: before.categoryId,
                  accountId: before.accountId,
                  toAccountId: before.toAccountId,
                  description: before.description,
                  date: before.date,
                })
                // Undo the charge to exactly what it was before the edit.
                if (!beforeFee) {
                  if (feeAfter) await remove(feeAfter.id)
                } else if (feeAfter) {
                  await update(feeAfter.id, {
                    type: "expense",
                    amount: beforeFee.amount,
                    categoryId: beforeFee.categoryId,
                    accountId: beforeFee.accountId,
                    toAccountId: null,
                    feeForId: beforeFee.feeForId,
                    description: beforeFee.description,
                    date: beforeFee.date,
                  })
                } else {
                  await restore(beforeFee)
                }
                toast("Change reverted")
              } catch (err) {
                toast.error(
                  err instanceof Error ? err.message : "Could not undo"
                )
              }
            },
          },
        })
        return
      }

      const tx = await create(draft)
      let createdFee: TransactionDoc | null = null
      if (wantsFee) {
        createdFee = await setTransferFee(
          tx,
          feeValue,
          chargeLabel(tx, accounts)
        )
      }
      // Paying a recurring bill: mark this cycle settled and celebrate. The
      // settlement row carries the transaction link, so the bills screen can
      // show which payment settled which cycle.
      let settledMonth: string | null = null
      if (bill) {
        const status = billStatus(bill, dayKey(new Date()), settledMonths)
        if (status.next) {
          settledMonth = status.next.month
          await settle(bill.id, settledMonth, { transactionId: tx.id })
        }
      }
      // The khata row was handed over — clear it off the sheet. If this
      // fails, the row simply stays and can be recorded again.
      if (fromNoteId) {
        void removeNote(fromNoteId).catch(() => {})
      }
      entry.close()
      if (bill) {
        fireConfetti()
        toast(`${bill.name} paid: ${formatMoney(amountValue)}`, {
          action: {
            label: "Undo",
            onClick: async () => {
              try {
                // The charge goes first so the link never dangles.
                if (createdFee) await remove(createdFee.id)
                await remove(tx.id)
                if (bill && settledMonth) {
                  await unsettle(bill.id, settledMonth)
                }
                toast("Transaction removed")
              } catch (err) {
                toast.error(
                  err instanceof Error ? err.message : "Could not undo"
                )
              }
            },
          },
        })
        return
      }
      toast(savedToastLabel(type, amountValue, description.trim()), {
        action: {
          label: "Undo",
          onClick: async () => {
            try {
              // The charge goes first so the link never dangles.
              if (createdFee) await remove(createdFee.id)
              await remove(tx.id)
              toast("Transaction removed")
            } catch (err) {
              toast.error(err instanceof Error ? err.message : "Could not undo")
            }
          },
        },
      })
    } catch (err) {
      submitLockRef.current = false
      toast.error(err instanceof Error ? err.message : "Could not save")
    }
  }

  const saveLabel = editing
    ? "Save changes"
    : bill && type === "expense"
      ? `Pay ${bill.name}`
      : type === "expense"
        ? "Save expense"
        : type === "income"
          ? "Save income"
          : "Save transfer"

  return (
    <>
      <ResponsiveDialogBody className="flex flex-col gap-5">
        <form
          id="quick-entry-form"
          onSubmit={handleSubmit}
          className="flex flex-col gap-5"
        >
          {/* 1. Type */}
          <div>
            <Label className="sr-only">Transaction type</Label>
            <ToggleGroup
              type="single"
              value={type}
              onValueChange={handleTypeChange}
              variant="outline"
              className="w-full gap-1.5 rounded-xl shadow-none"
            >
              <ToggleGroupItem
                value="expense"
                className="flex-1 rounded-lg border-l first:rounded-l-lg last:rounded-r-lg data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[variant=outline]:border-l"
              >
                Expense
              </ToggleGroupItem>
              <ToggleGroupItem
                value="income"
                className="flex-1 rounded-lg border-l first:rounded-l-lg last:rounded-r-lg data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[variant=outline]:border-l"
              >
                Income
              </ToggleGroupItem>
              <ToggleGroupItem
                value="transfer"
                className="flex-1 rounded-lg border-l first:rounded-l-lg last:rounded-r-lg data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[variant=outline]:border-l"
              >
                Transfer
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          {/* 2. Amount */}
          <div className="space-y-1">
            <Label
              htmlFor="qe-amount"
              className="text-xs font-medium text-muted-foreground"
            >
              Amount
            </Label>
            <div
              className={cn(
                "rounded-xl border bg-background py-2",
                submitted && !amountValid ? "border-expense" : "border-input"
              )}
            >
              <AmountInput
                id="qe-amount"
                inputRef={amountInputRef}
                value={amount}
                onChange={(v) => {
                  setAmount(v)
                  if (v) setSubmitted(false)
                }}
                invalid={submitted && !amountValid}
              />
            </div>
            {isMobile ? (
              <OperatorKeys
                onInsert={(text) => {
                  setAmount(sanitizeMoneyExpression(amount + text))
                  setSubmitted(false)
                }}
              />
            ) : null}
            {submitted && !amountValid && (
              <p className="text-xs text-expense" role="alert">
                Enter an amount
              </p>
            )}
          </div>

          {/* 3. Category — hidden for transfers */}
          {type !== "transfer" && (
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">
                Category
              </Label>
              <CategoryPicker
                type={type === "income" ? "income" : "expense"}
                value={categoryId}
                onChange={setCategoryId}
              />
            </div>
          )}

          {/* 4. Account(s) */}
          {type === "transfer" ? (
            <div className="space-y-3">
              <AccountPicker
                label="From"
                value={accountId}
                onChange={setAccountId}
                excludeAccountId={effectiveToAccountId}
              />
              {submitted && !accountsValid && (
                <p className="text-xs text-expense" role="alert">
                  Choose two different accounts
                </p>
              )}
              {accounts.find((a) => a.id === accountId)?.type === "person" ? (
                <p className="text-xs text-muted-foreground">
                  Repayment from{" "}
                  {accounts.find((a) => a.id === accountId)?.name}, counted as
                  money coming back, not income.
                </p>
              ) : null}
              <AccountPicker
                label="To"
                value={effectiveToAccountId}
                onChange={setToAccountId}
                excludeAccountId={accountId}
              />
              {accounts.find((a) => a.id === effectiveToAccountId)?.type ===
              "person" ? (
                <p className="text-xs text-muted-foreground">
                  Lending to{" "}
                  {accounts.find((a) => a.id === effectiveToAccountId)?.name}.
                  It leaves your balance but is not spending.
                </p>
              ) : null}
            </div>
          ) : (
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">
                Account
              </Label>
              <AccountPicker value={accountId} onChange={setAccountId} />
            </div>
          )}

          {/* 4b. Transfer charge — an expense on the source account, linked
                 back to this transfer. */}
          {type === "transfer" ? (
            <div className="space-y-1.5">
              <Label htmlFor="qe-fee">
                Charge / fee <span className="font-normal">(optional)</span>
              </Label>
              <div className="relative">
                <span
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground"
                  aria-hidden="true"
                >
                  ৳
                </span>
                <Input
                  id="qe-fee"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={feeInput.value}
                  onChange={feeInput.onChange}
                  placeholder="0"
                  aria-invalid={submitted && !feeValid}
                  className="pl-8"
                />
              </div>
              {submitted && !feeValid ? (
                <p className="text-xs text-expense" role="alert">
                  Enter a valid charge, or leave it empty.
                </p>
              ) : feeValue > 0 ? (
                <p className="tnum text-xs text-muted-foreground">
                  {formatMoney(amountValue + feeValue)} leaves the account you
                  send from; saved as a Fees expense linked to this transfer.
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  e.g. the bKash send-money charge, so balances stay exact.
                </p>
              )}
            </div>
          ) : null}

          {/* 5. Description */}
          <div className="space-y-1.5">
            <Label
              htmlFor="qe-note"
              className="text-xs font-medium text-muted-foreground"
            >
              Note <span className="font-normal">(optional)</span>
            </Label>
            <div className="relative">
              <Input
                id="qe-note"
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value)
                  setNoteHighlighted(0)
                  if (noteDismissed) setNoteDismissed(false)
                }}
                onFocus={() => {
                  setNoteFocused(true)
                  setNoteHighlighted(0)
                  setNoteDismissed(false)
                }}
                onBlur={() => setNoteFocused(false)}
                onKeyDown={(e) => {
                  if (noteFocused && noteSuggestions.length > 0) {
                    if (e.key === "ArrowDown") {
                      e.preventDefault()
                      setNoteHighlighted((h) =>
                        Math.min(h + 1, noteSuggestions.length - 1)
                      )
                      return
                    }
                    if (e.key === "ArrowUp") {
                      e.preventDefault()
                      setNoteHighlighted((h) => Math.max(h - 1, 0))
                      return
                    }
                    if (e.key === "Enter") {
                      // Accept instead of submitting the form; the next
                      // Enter (list now empty) saves as before.
                      e.preventDefault()
                      const picked =
                        noteSuggestions[
                          Math.min(noteHighlighted, noteSuggestions.length - 1)
                        ]
                      if (picked) setDescription(picked.text)
                      return
                    }
                    if (e.key === "Escape") {
                      e.preventDefault()
                      setNoteDismissed(true)
                      return
                    }
                  }
                }}
                placeholder="e.g. Lunch at office"
                maxLength={120}
                aria-autocomplete="list"
                aria-expanded={
                  noteFocused && noteSuggestions.length > 0 ? true : undefined
                }
              />
              {noteFocused && noteSuggestions.length > 0 ? (
                <div ref={noteSuggestionsRef}>
                  <NoteSuggestions
                    suggestions={noteSuggestions}
                    highlightedIndex={noteHighlighted}
                    onSelect={(text) => {
                      setDescription(text)
                      setNoteDismissed(true)
                    }}
                    className="mt-2"
                  />
                </div>
              ) : null}
            </div>
          </div>

          {/* 6. Date & time */}
          <div className="flex gap-2">
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 flex-1 justify-start font-normal"
                >
                  <CalendarIcon
                    className="h-4 w-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                  {formatDate(date.toISOString())}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="single"
                  selected={date}
                  onSelect={(day) =>
                    day && setDate((prev) => mergeDay(day, prev))
                  }
                />
              </PopoverContent>
            </Popover>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11 flex-1 justify-start font-normal"
                >
                  <ClockIcon
                    className="h-4 w-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                  {formatTime(date.toISOString())}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-64 p-2" align="end">
                <div
                  role="listbox"
                  aria-label="Time"
                  className="grid max-h-64 grid-cols-3 gap-1 overflow-y-auto"
                >
                  {TIME_SLOTS.map((slot, i) => (
                    <button
                      key={slot}
                      type="button"
                      role="option"
                      aria-selected={slotIndexFromDate(date) === i}
                      onClick={() =>
                        setDate((prev) => {
                          const next = new Date(prev)
                          next.setHours(Math.floor(i / 2), (i % 2) * 30, 0, 0)
                          return next
                        })
                      }
                      className={cn(
                        "min-h-9 rounded-md px-1 text-xs tabular-nums transition-colors hover:bg-accent",
                        slotIndexFromDate(date) === i &&
                          "bg-primary text-primary-foreground hover:bg-primary"
                      )}
                    >
                      {slot}
                    </button>
                  ))}
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </form>
      </ResponsiveDialogBody>

      {/* Sticky save — submits the form via its id. When paying a bill the
          entry is prefilled; dropping it is the due drawer's Skip, not a
          second one here. */}
      <ResponsiveDialogFooter className="flex-col gap-2 sm:flex-row">
        <Button
          type="submit"
          form="quick-entry-form"
          disabled={!canSave}
          className="h-12 w-full rounded-xl text-base font-semibold"
        >
          {saveLabel}
          {!editing && amountValid ? ` · ${formatMoney(amountValue)}` : ""}
        </Button>
      </ResponsiveDialogFooter>
    </>
  )
}
