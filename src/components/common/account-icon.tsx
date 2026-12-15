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

import Image from "next/image"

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
  /** The account name — a provider match supplies the official logo. */
  name?: string
  /** The square box the logo renders into. */
  boxSize?: number
  color?: string
  className?: string
  size?: number
}

/**
 * Rounded, tinted square holding an account's mark: the official provider
 * logo when the account's name matches a known brand (bKash, BRAC Bank…),
 * the generic type glyph otherwise. The logo is the brand's normalized
 * 256px file fitted with object-contain — no extra padding (safe space is
 * baked into the artwork) — and is purely derived from the name at render
 * time. Nothing is stored.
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
          "inline-flex shrink-0 overflow-hidden rounded-lg border bg-white",
          className
        )}
        style={{
          width: boxSize,
          height: boxSize,
          borderColor: color ? `${color}30` : undefined,
        }}
        title={provider.label}
        aria-hidden="true"
      >
        <Image
          src={provider.file}
          alt=""
          width={boxSize}
          height={boxSize}
          unoptimized
          draggable={false}
          className="h-full w-full object-contain"
        />
      </span>
    )
  }

  const Icon = ACCOUNT_ICONS[type] ?? Wallet

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-lg border",
        className
      )}
      style={{
        width: boxSize,
        height: boxSize,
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
