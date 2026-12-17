"use client"

import { Ellipsis, Plus } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useState } from "react"

import { MoreSheet } from "@/components/layout/more-sheet"
import {
  MOBILE_TABS,
  MORE_ITEMS,
  type NavItem,
} from "@/components/layout/nav-config"
import {
  useBillStatuses,
  useKeyboardOpen,
  useModalParam,
  useQuickEntryParams,
} from "@/hooks"
import { haptic } from "@/lib/haptics"
import { dayKey } from "@/lib/domain"
import { isRouteActive, ROUTES } from "@/lib/routes"
import { cn } from "@/lib/utils"

// Native-feel touch: no selection, no long-press callout, no double-tap zoom delay.
const touch =
  "touch-manipulation select-none [-webkit-touch-callout:none] [-webkit-user-drag:none]"
const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
// Shared by the pill and the Add button so they read as one dock.
const surface =
  "pointer-events-auto border border-border/70 shadow-lg shadow-black/10 dark:shadow-black/40"

/**
 * Floating mobile dock: a detached Add button beside a glass pill of tabs,
 * with a highlight that slides to the active one. Slides away while the
 * keyboard is open.
 */
export function MobileBottomNav() {
  const pathname = usePathname()
  const quickEntry = useQuickEntryParams()
  // `?more=1` in the URL keeps the sheet open, so the back button closes it
  const more = useModalParam("more")
  const keyboardOpen = useKeyboardOpen()

  // Bill statuses for the tab dot. The day key is fixed at mount; crossing
  // midnight just refreshes on the next navigation.
  const [todayKey] = useState(() => dayKey(new Date()))
  const { statuses: billStatuses } = useBillStatuses(todayKey)
  const billsNeedAttention = billStatuses.some(
    (e) => e.status.state === "due" || e.status.state === "overdue"
  )

  const moreActive = MORE_ITEMS.some((item) =>
    isRouteActive(pathname, item.view)
  )

  // Bills lives behind More now, so its attention dot rides the More button.
  const onBills = isRouteActive(pathname, "bills")
  const moreDot = billsNeedAttention && !onBills

  // Position of the highlight: a tab's index, More's slot, or -1 for none.
  const tabCount = MOBILE_TABS.length + 1
  const activeIndex = moreActive
    ? MOBILE_TABS.length
    : MOBILE_TABS.findIndex((item) => isRouteActive(pathname, item.view))

  const tabClass = (active: boolean) =>
    cn(
      "group relative flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-full text-[10px] leading-none transition-colors duration-200 min-[360px]:text-[11px]",
      touch,
      focusRing,
      active
        ? "font-semibold text-primary"
        : "font-medium text-muted-foreground"
    )

  // Active = tinted and heavier stroke (the native "filled" cue); press = shrink.
  // `dot` marks a tab that needs attention, badge-style.
  const tabBody = (
    label: string,
    Icon: NavItem["icon"],
    active: boolean,
    dot = false
  ) => (
    <>
      <span className="relative">
        <Icon
          className="size-[22px] transition-transform duration-150 group-active:scale-90"
          strokeWidth={active ? 2.4 : 1.75}
          aria-hidden="true"
        />
        {dot && (
          <span
            className="absolute -top-0.5 -right-1.5 size-2 rounded-full bg-expense ring-2 ring-card"
            aria-hidden="true"
          />
        )}
      </span>
      <span className="max-w-full truncate">{label}</span>
    </>
  )

  const linkTab = ({ view, label, icon }: NavItem) => {
    const active = isRouteActive(pathname, view)
    return (
      <Link
        key={view}
        href={ROUTES[view]}
        aria-current={active ? "page" : undefined}
        onClick={(e) => {
          // Tapping the current tab scrolls to top, as native tab bars do
          if (active) {
            e.preventDefault()
            window.scrollTo({ top: 0, behavior: "smooth" })
          }
          haptic()
        }}
        className={tabClass(active)}
      >
        {tabBody(label, icon, active)}
      </Link>
    )
  }

  return (
    <>
      <nav
        aria-label="Mobile navigation"
        className={cn(
          // Only the dock itself takes taps; the fade around it lets them
          // through and keeps scrolled content from competing with it.
          "pb-bottomnav-safe pointer-events-none fixed inset-x-0 bottom-0 z-40 bg-linear-to-t from-background from-40% via-background/90 to-transparent px-4 transition-transform duration-200 lg:hidden",
          keyboardOpen && "translate-y-full"
        )}
      >
        <div className="mx-auto flex h-bottomnav max-w-lg items-stretch gap-3">
          <button
            type="button"
            onClick={() => {
              haptic(12)
              quickEntry.openAdd("expense")
            }}
            aria-label="Add transaction"
            className={cn(
              surface,
              "flex size-14 shrink-0 items-center justify-center self-center rounded-full bg-primary text-primary-foreground transition-transform duration-150 active:scale-90",
              touch,
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            )}
          >
            <Plus className="size-7" strokeWidth={2.25} aria-hidden="true" />
          </button>

          <div
            className={cn(
              surface,
              "min-w-0 flex-1 rounded-full bg-card/85 p-1.5 backdrop-blur-xl backdrop-saturate-150"
            )}
          >
            <div className="relative flex h-full items-stretch">
              <span
                aria-hidden="true"
                className={cn(
                  "absolute inset-y-0 left-0 rounded-full bg-primary/12 transition-[translate,opacity] duration-300 ease-out motion-reduce:transition-none dark:bg-primary/20",
                  activeIndex < 0 && "opacity-0"
                )}
                style={{
                  width: `${100 / tabCount}%`,
                  translate: `${Math.max(activeIndex, 0) * 100}% 0`,
                }}
              />
              {MOBILE_TABS.map(linkTab)}

              <button
                type="button"
                onClick={() => {
                  haptic()
                  more.open()
                }}
                aria-expanded={more.isOpen}
                aria-haspopup="dialog"
                aria-current={moreActive ? "page" : undefined}
                aria-label={moreDot ? "More, bills due" : undefined}
                className={tabClass(moreActive)}
              >
                {tabBody("More", Ellipsis, moreActive, moreDot)}
              </button>
            </div>
          </div>
        </div>
      </nav>

      <MoreSheet />
    </>
  )
}
