"use client"

import {
  Banknote,
  CreditCard,
  Landmark,
  Smartphone,
  User,
  Wallet,
  type LucideIcon,
} from "lucide-react"

import {
  matchProviderName,
  providerLogoStyle,
} from "@/components/common/provider-match"
import { cn } from "@/lib/utils"

/** Registry of account-type icons. Keys match `AccountType` values. */
export const ACCOUNT_ICONS: Record<string, LucideIcon> = {
  cash: Banknote,
  mobile: Smartphone,
  bank: Landmark,
  card: CreditCard,
  person: User,
}

interface AccountIconProps {
  type: string
  /** The account name — a provider match supplies the official logo. */
  name?: string
  /** The square box the logo renders into (sprite scale follows it). */
  boxSize?: number
  color?: string
  className?: string
  size?: number
}

/**
 * Rounded, tinted square holding an account's mark: the official provider
 * logo when the account's name matches a known brand (bKash, BRAC Bank…),
 * the generic type glyph otherwise. The logo renders from a cell of the
 * provider sprite — no padding (safe space is baked into the artwork) — and
 * is purely derived from the name at render time. Nothing is stored.
 *
 * Provider logos sit on white in every theme: the marks are drawn for a
 * light backing (dark navy and green emblems vanish on dark cards).
 */
export function AccountIcon({
  type,
  name = "",
  boxSize = 36,
  color,
  className,
  size = 16,
}: AccountIconProps) {
  const provider = matchProviderName(name)

  if (provider) {
    return (
      <span
        className={cn(
          "inline-flex shrink-0 overflow-hidden rounded-lg border",
          className
        )}
        style={{
          ...providerLogoStyle(provider, boxSize),
          backgroundColor: "#ffffff",
          width: boxSize,
          height: boxSize,
          borderColor: color ? `${color}30` : undefined,
        }}
        title={provider.label}
        aria-hidden="true"
      />
    )
  }

  const Icon = ACCOUNT_ICONS[type] ?? Wallet

  return (
    <span
      className={cn(
        "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
        className
      )}
      style={{
        backgroundColor: color ? `${color}14` : undefined,
        borderColor: color ? `${color}30` : undefined,
      }}
      aria-hidden="true"
    >
      <Icon
        size={size}
        strokeWidth={2}
        style={{ color: color ?? "currentColor" }}
      />
    </span>
  )
}
