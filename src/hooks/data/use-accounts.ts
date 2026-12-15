"use client"

import { useCallback, useMemo } from "react"

import { useRxQuery, type AccountDoc, type QueryResult } from "@/lib/db"
import { accountBalances, isPersonAccount } from "@/lib/domain"

import { useTransactions } from "./use-transactions"

/** Live accounts, oldest first. Archived ones are left out unless asked for. */
export function useAccounts(opts?: {
  includeArchived?: boolean
}): QueryResult<AccountDoc> {
  const includeArchived = opts?.includeArchived ?? false
  return useRxQuery<AccountDoc>(
    useCallback(
      (db) =>
        db.accounts.find({
          selector: includeArchived ? {} : { archived: false },
          sort: [{ createdAt: "asc" }],
        }),
      [includeArchived]
    )
  )
}

/**
 * Current balance of every account (archived included), derived from the
 * opening balance and all transactions, so it can never drift.
 *
 * Person accounts are receivables — money someone else is holding — so they
 * never count toward the total; their sum comes back separately as `lentOut`.
 */
export function useAccountBalances() {
  const accounts = useAccounts({ includeArchived: true })
  const transactions = useTransactions("all")

  const balances = useMemo(
    () => accountBalances(accounts.data, transactions.data),
    [accounts.data, transactions.data]
  )
  const { total, lentOut } = useMemo(() => {
    let total = 0
    let lentOut = 0
    for (const account of accounts.data) {
      if (account.archived) continue
      const balance = balances.get(account.id) ?? 0
      if (isPersonAccount(account)) lentOut += balance
      else total += balance
    }
    return { total, lentOut }
  }, [accounts.data, balances])

  return {
    /** Balance by account id (person accounts included). */
    balances,
    /** Sum over non-archived accounts that are not person accounts. */
    total,
    /** Sum over non-archived person accounts: what people hold for you. */
    lentOut,
    isLoading: accounts.isLoading || transactions.isLoading,
    error: accounts.error ?? transactions.error,
  }
}
