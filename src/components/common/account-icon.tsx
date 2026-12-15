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

import { PROVIDER_ICONS } from "@/components/common/provider-icons.generated"
import { resolveProviderIcon } from "@/components/common/provider-match"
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
  /** Provider logo id (PROVIDER_ICONS); null/unknown falls back to `name`. */
  icon?: string | null
  /** The account name — a provider match supplies a logo when none stored. */
  name?: string
  color?: string
  className?: string
  size?: number
}

/**
 * Rounded, tinted square holding an account's mark: the chosen provider
 * logo, else a logo matching the account's name, else the generic type
 * glyph. The name fallback means accounts named "bKash" carry their mark
 * without anything being stored.
 */
export function AccountIcon({
  type,
  icon,
  name = "",
  color,
  className,
  size = 16,
}: AccountIconProps) {
  const providerId = resolveProviderIcon(icon, name)
  const provider = providerId ? PROVIDER_ICONS[providerId] : undefined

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
        <provider.Component />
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
