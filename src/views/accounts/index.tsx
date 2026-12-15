"use client"

import { useMemo, useState } from "react"
import {
  Archive,
  ArchiveRestore,
  ArrowLeftRight,
  BanknoteArrowUp,
  ChevronRight,
  EllipsisVertical,
  PenLine,
  Plus,
  Trash2,
  Users,
  Wallet,
} from "lucide-react"
import { toast } from "sonner"

import { AccountIcon } from "@/components/common/account-icon"
import { ConfirmDialog } from "@/components/common/confirm-dialog"
import { EmptyState } from "@/components/common/empty-state"
import { PageHeader } from "@/components/common/page-header"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  useAccountActions,
  useAccountBalances,
  useAccounts,
  useModalParam,
  useTransactions,
} from "@/hooks"
import type { AccountDoc } from "@/lib/db"
import { formatBalance, formatMoney, isPersonAccount } from "@/lib/domain"

import { AccountDialog } from "@/components/accounts"
import { AccountSheet } from "./components/account-sheet"
import { TransferDialog } from "./components/transfer-dialog"
import { ACCOUNT_TYPE_LABELS } from "./utils"

/** What a person account's balance means, in the user's words. */
function personBalanceLabel(balance: number): string {
  if (balance > 0) return `Owes you ${formatMoney(balance)}`
  if (balance < 0) return `You owe ${formatMoney(-balance)}`
  return "Settled up"
}

interface AccountListItemProps {
  account: AccountDoc
  balance: number
  onOpen: () => void
  onEdit: () => void
  onTransfer: () => void
  onLend: () => void
  onArchive: () => void
  onRestore: () => void
  onDelete: () => void
  /** The account has transaction history, so it can only be archived. */
  hasHistory: boolean
}

/** One card row, shared by the accounts list and the People section. */
function AccountListItem({
  account,
  balance,
  onOpen,
  onEdit,
  onTransfer,
  onLend,
  onArchive,
  onRestore,
  onDelete,
  hasHistory,
}: AccountListItemProps) {
  const person = isPersonAccount(account)
  const subtitle = person
    ? personBalanceLabel(balance)
    : ACCOUNT_TYPE_LABELS[account.type]
  return (
    <li className="relative flex items-center sm:rounded-xl sm:border sm:bg-card sm:shadow-xs">
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-[4.5rem] min-w-0 flex-1 touch-manipulation items-center gap-3 py-3.5 pr-1 pl-5 text-left transition-colors select-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring active:bg-muted sm:min-h-0 sm:flex-col sm:items-start sm:gap-5 sm:rounded-xl sm:p-5"
        aria-label={`${account.name}, ${ACCOUNT_TYPE_LABELS[account.type]}, balance ${formatBalance(balance)}. View history`}
      >
        <span className="flex min-w-0 flex-1 items-center gap-3 sm:w-full sm:flex-none">
          <AccountIcon
            type={account.type}
            icon={account.icon}
            name={account.name}
            color={account.color}
            size={18}
          />
          <span className="min-w-0">
            <span className="block truncate text-base font-medium">
              {account.name}
            </span>
            <span className="block text-sm text-muted-foreground">
              {subtitle}
              {account.archived ? " · Archived" : ""}
            </span>
          </span>
        </span>
        <span className="tnum shrink-0 text-base font-semibold sm:text-2xl sm:font-bold sm:tracking-tight">
          {formatBalance(balance)}
        </span>
      </button>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="mr-1 shrink-0 text-muted-foreground sm:absolute sm:top-2 sm:right-2 sm:mr-0"
            aria-label={`More actions for ${account.name}`}
          >
            <EllipsisVertical aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={onEdit}>
            <PenLine aria-hidden="true" />
            Edit
          </DropdownMenuItem>
          {person ? (
            <DropdownMenuItem onClick={onLend}>
              <BanknoteArrowUp aria-hidden="true" />
              Lend / settle up
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={onTransfer}>
              <ArrowLeftRight aria-hidden="true" />
              Transfer from here
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          {account.archived ? (
            <DropdownMenuItem onClick={onRestore}>
              <ArchiveRestore aria-hidden="true" />
              Restore
            </DropdownMenuItem>
          ) : hasHistory ? (
            <DropdownMenuItem onClick={onArchive}>
              <Archive aria-hidden="true" />
              Archive
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem variant="destructive" onClick={onDelete}>
              <Trash2 aria-hidden="true" />
              Delete
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  )
}

/** Account management: cards, add/edit, transfers and per-account history. */
export function AccountsPage() {
  const { data: allAccounts, isLoading: accountsLoading } = useAccounts({
    includeArchived: true,
  })
  const { balances, total, lentOut } = useAccountBalances()
  const { data: transactions } = useTransactions("all")
  const { remove, setArchived } = useAccountActions()

  // Every sheet/dialog on this page lives in the URL, so the back button
  // closes them and each one can be linked directly:
  //   ?account=<id>       history for one account
  //   ?new-account=new    create dialog
  //   ?edit-account=<id>  edit dialog
  //   ?transfer=<id|new>  transfer dialog, optionally preset to one account
  const detail = useModalParam("account")
  const createDialog = useModalParam("new-account")
  const editDialog = useModalParam("edit-account")
  const transfer = useModalParam("transfer")

  const [showArchived, setShowArchived] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<AccountDoc | null>(null)

  const sheetAccount = allAccounts.find((a) => a.id === detail.value) ?? null
  const editingAccount =
    allAccounts.find((a) => a.id === editDialog.value) ?? null
  const activeAccounts = useMemo(
    () => allAccounts.filter((a) => !a.archived),
    [allAccounts]
  )
  const archivedAccounts = useMemo(
    () => allAccounts.filter((a) => a.archived),
    [allAccounts]
  )
  const yourAccounts = useMemo(
    () => activeAccounts.filter((a) => !isPersonAccount(a)),
    [activeAccounts]
  )
  const people = useMemo(
    () => activeAccounts.filter((a) => isPersonAccount(a)),
    [activeAccounts]
  )
  const archivedPeople = useMemo(
    () => archivedAccounts.filter((a) => isPersonAccount(a)),
    [archivedAccounts]
  )
  const accounts = showArchived
    ? yourAccounts.concat(archivedAccounts.filter((a) => !isPersonAccount(a)))
    : yourAccounts
  const usedIds = useMemo(() => {
    const ids = new Set<string>()
    for (const t of transactions) {
      ids.add(t.accountId)
      if (t.toAccountId) ids.add(t.toAccountId)
    }
    return ids
  }, [transactions])

  const toggleArchived = async (account: AccountDoc, archived: boolean) => {
    try {
      await setArchived(account.id, archived)
      toast.success(`“${account.name}” ${archived ? "archived" : "restored"}`)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update account")
    }
  }

  const openAdd = () => createDialog.open("new")
  const openEdit = (account: AccountDoc) => editDialog.open(account.id)
  const openTransfer = (fromId?: string) => transfer.open(fromId ?? "new")
  // Lending goes from the first own account to the person, so the dialog
  // presets only the destination. "to:<id>" marks a destination preset.
  const openLend = (personId: string) => transfer.open(`to:${personId}`)
  const transferParam = transfer.isOpen ? (transfer.raw ?? "new") : null

  const listItemProps = (account: AccountDoc) => ({
    account,
    balance: balances.get(account.id) ?? 0,
    onOpen: () => detail.open(account.id),
    onEdit: () => openEdit(account),
    onTransfer: () => openTransfer(account.id),
    onLend: () => openLend(account.id),
    onArchive: () => void toggleArchived(account, true),
    onRestore: () => void toggleArchived(account, false),
    onDelete: () => setDeleteTarget(account),
    hasHistory: usedIds.has(account.id),
  })

  return (
    <div className="page-stack">
      <PageHeader
        title="Accounts"
        subtitle={`${formatBalance(total)} across ${yourAccounts.length} account${yourAccounts.length === 1 ? "" : "s"}`}
        actions={
          <>
            <Button
              variant="outline"
              className="max-sm:hidden"
              onClick={() => openTransfer()}
              disabled={activeAccounts.length < 2}
            >
              <ArrowLeftRight aria-hidden="true" />
              New transfer
            </Button>
            <Button onClick={openAdd}>
              <Plus aria-hidden="true" />
              Add account
            </Button>
          </>
        }
      />

      {accountsLoading ? (
        <div className="flex flex-col gap-3" aria-busy="true">
          <Skeleton className="h-[4.5rem] w-full rounded-xl" />
          <Skeleton className="h-[4.5rem] w-full rounded-xl" />
        </div>
      ) : allAccounts.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="Create your first account"
          description="Add your cash wallet, mobile money or bank account to start tracking."
          action={
            <Button onClick={openAdd}>
              <Plus aria-hidden="true" />
              Create your first account
            </Button>
          }
        />
      ) : (
        <>
          <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-xs sm:grid sm:grid-cols-2 sm:gap-4 sm:divide-y-0 sm:overflow-visible sm:rounded-none sm:border-0 sm:bg-transparent sm:shadow-none xl:grid-cols-3">
            {accounts.map((account) => (
              <AccountListItem key={account.id} {...listItemProps(account)} />
            ))}
          </ul>

          {people.length > 0 || (showArchived && archivedPeople.length > 0) ? (
            <section
              aria-label="People"
              className="overflow-hidden rounded-xl border bg-card shadow-xs"
            >
              <header className="flex items-baseline justify-between gap-3 px-5 pt-4 pb-2">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
                    <Users
                      className="size-4 text-muted-foreground"
                      aria-hidden="true"
                    />
                    People
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    Money you lent and expect back — not spending
                  </p>
                </div>
                <p
                  className="tnum text-base font-semibold"
                  aria-label="Total lent out"
                >
                  {lentOut >= 0
                    ? `${formatMoney(lentOut)} lent`
                    : `You owe ${formatMoney(-lentOut)}`}
                </p>
              </header>
              <ul className="divide-y">
                {people.map((person) => (
                  <AccountListItem key={person.id} {...listItemProps(person)} />
                ))}
                {showArchived
                  ? archivedPeople.map((person) => (
                      <AccountListItem
                        key={person.id}
                        {...listItemProps(person)}
                      />
                    ))
                  : null}
              </ul>
            </section>
          ) : null}

          {/* Phone: transfer lives here; from sm it is a header action */}
          <Button
            variant="outline"
            className="w-full justify-between sm:hidden"
            onClick={() => openTransfer()}
            disabled={activeAccounts.length < 2}
          >
            <span className="flex items-center gap-2">
              <ArrowLeftRight aria-hidden="true" />
              Transfer between accounts
            </span>
            <ChevronRight
              className="text-muted-foreground"
              aria-hidden="true"
            />
          </Button>
        </>
      )}

      {!accountsLoading && archivedAccounts.length > 0 ? (
        <Button
          variant="ghost"
          className="self-start text-muted-foreground"
          onClick={() => setShowArchived((v) => !v)}
          aria-pressed={showArchived}
        >
          <Archive aria-hidden="true" />
          {showArchived
            ? "Hide archived"
            : `Show archived (${archivedAccounts.length})`}
        </Button>
      ) : null}

      <AccountDialog
        key={`account-dialog-${createDialog.session}-${editDialog.session}-${editingAccount?.id ?? "new"}`}
        open={createDialog.isOpen || editDialog.isOpen}
        // editDialog.value lingers through the close for the exit animation,
        // so editingAccount stays set — but the create flow must mount with
        // no account, or it prefills (and would update!) the last edited one.
        editing={createDialog.isOpen ? null : editingAccount}
        onOpenChange={(open) => {
          if (!open) {
            if (createDialog.isOpen) createDialog.close()
            else editDialog.close()
          }
        }}
      />

      <TransferDialog
        key={`transfer-dialog-${transfer.session}`}
        open={transfer.isOpen}
        presetFromId={
          transferParam &&
          !transferParam.startsWith("to:") &&
          transferParam !== "new"
            ? transferParam
            : null
        }
        presetToId={
          transferParam?.startsWith("to:") ? transferParam.slice(3) : null
        }
        onOpenChange={(open) => !open && transfer.close()}
      />

      {/* `open` follows the live param while the account lingers through the
          close navigation, so the exit animation keeps its content. */}
      <AccountSheet
        account={sheetAccount}
        open={detail.isOpen}
        onOpenChange={(open) => !open && detail.close()}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title={`Delete “${deleteTarget?.name ?? ""}”?`}
        description="This account has no transactions, so it is removed completely. This cannot be undone."
        confirmLabel="Delete account"
        destructive
        onConfirm={async () => {
          if (!deleteTarget) return
          try {
            await remove(deleteTarget.id)
            toast.success(`“${deleteTarget.name}” deleted`)
          } catch (e) {
            toast.error(
              e instanceof Error ? e.message : "Could not delete the account"
            )
          }
        }}
      />
    </div>
  )
}
