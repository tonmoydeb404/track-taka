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

import { matchProviderName } from "@/components/common/provider-match"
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
  /** The account name — a provider match supplies the logo. */
  name?: string
  color?: string
  className?: string
  size?: number
}

/**
 * Rounded, tinted square holding an account's mark: a provider logo when
 * the account's name matches a known brand (bKash, BRAC Bank…), the
 * generic type glyph otherwise. Purely derived from the name — nothing
 * is stored.
 */
export function AccountIcon({
  type,
  name = "",
  color,
  className,
  size = 16,
}: AccountIconProps) {
  const provider = matchProviderName(name)

  if (provider) {
    return (
      <span
        className={cn(
          "inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-background p-1",
          className
        )}
        style={{
          borderColor: color ? `${color}30` : undefined,
        }}
        title={provider.label}
        aria-hidden="true"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- tiny
            bundled brand mark; next/image adds no value at icon sizes */}
        <img
          src={provider.file}
          alt=""
          className="h-full w-full object-contain"
          loading="lazy"
        />
      </span>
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
