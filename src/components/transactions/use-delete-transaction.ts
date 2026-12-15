"use client"

import { useCallback } from "react"
import { toast } from "sonner"

import { useConfirm } from "@/components/common/confirm-dialog"
import { useDatabase } from "@/lib/db"
import type { TransactionDoc } from "@/lib/db"
import { formatMoney, getCategory } from "@/lib/domain"

import { useTransactionActions } from "@/hooks"

/**
 * Delete a transaction the same way everywhere: confirm, delete, then offer
 * Undo. A transfer's linked charge (or the transfer behind a charge) is
 * deleted with it, as one unit. Resolves `true` if it was deleted, `false` if
 * the user backed out.
 */
export function useDeleteTransaction() {
  const confirm = useConfirm()
  const db = useDatabase()
  const { remove, restore } = useTransactionActions()

  return useCallback(
    async (tx: TransactionDoc): Promise<boolean> => {
      const name =
        tx.description ||
        getCategory(tx.categoryId)?.name ||
        (tx.type === "transfer" ? "Transfer" : "Transaction")

      // A transfer and its charge go together: find the linked document so
      // both can be confirmed, removed and undone in one step.
      let linkedFee: TransactionDoc | null = null
      let feeOf: TransactionDoc | null = null
      if (db) {
        if (tx.type === "transfer") {
          const doc = await db.transactions
            .findOne({ selector: { feeForId: tx.id } })
            .exec()
          linkedFee = doc ? (doc.toJSON() as TransactionDoc) : null
        } else if (tx.feeForId) {
          const doc = await db.transactions.findOne(tx.feeForId).exec()
          feeOf = doc ? (doc.toJSON() as TransactionDoc) : null
        }
      }

      const linked = linkedFee
        ? ` Its ${formatMoney(linkedFee.amount)} charge will be removed too.`
        : feeOf
          ? ` It is the charge for “${feeOf.description || "a transfer"}” (${formatMoney(feeOf.amount)}), which stays.`
          : ""

      const ok = await confirm({
        title: "Delete this transaction?",
        description: `“${name}” (${formatMoney(tx.amount)}) will be removed from your history and your balances will update.${linked}`,
        confirmLabel: "Delete",
        destructive: true,
      })
      if (!ok) return false

      // The charge goes first so the link never dangles.
      const snapshots: TransactionDoc[] = []
      try {
        if (linkedFee) {
          const feeSnapshot = await remove(linkedFee.id)
          if (feeSnapshot) snapshots.push(feeSnapshot)
        }
        const snapshot = await remove(tx.id)
        if (!snapshot) return false
        snapshots.push(snapshot)
        toast("Transaction deleted", {
          action: {
            label: "Undo",
            onClick: async () => {
              try {
                for (const snap of [...snapshots].reverse()) {
                  await restore(snap)
                }
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "Could not undo")
              }
            },
          },
        })
        return true
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Could not delete")
        return false
      }
    },
    [confirm, db, remove, restore]
  )
}
