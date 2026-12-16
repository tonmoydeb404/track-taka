"use client"

import { cloneElement, useState, type ReactElement } from "react"
import { CalendarDays } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { useIsMobile } from "@/hooks"
import { ordinal } from "@/lib/domain"
import { haptic } from "@/lib/haptics"
import { cn } from "@/lib/utils"

interface DayOfMonthPickerProps {
  /** The chosen day of the month, 1–31. */
  day: number
  onChange: (day: number) => void
  className?: string
}

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1)

/**
 * Pick one day of the month (the bill falls due on it): a 7×5 grid where
 * only one day can be chosen. A popover on desktop, a bottom drawer on
 * phones. Choosing a day applies it.
 */
export function DayOfMonthPicker({
  day,
  onChange,
  className,
}: DayOfMonthPickerProps) {
  const isMobile = useIsMobile()
  const [open, setOpen] = useState(false)

  const trigger: ReactElement<{ onClick?: () => void }> = (
    <Button
      type="button"
      variant="outline"
      className={cn("font-semibold tabular-nums", className)}
      aria-label={`Due day: ${ordinal(day)} of every month. Change due day`}
    >
      <CalendarDays aria-hidden="true" />
      {ordinal(day)} of every month
    </Button>
  )

  const grid = (
    <div className={cn("p-4", !isMobile && "w-80")}>
      <div
        role="radiogroup"
        aria-label="Day of the month"
        className="grid grid-cols-7 gap-1.5"
      >
        {DAYS.map((d) => {
          const selected = d === day
          return (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => {
                haptic()
                onChange(d)
                setOpen(false)
              }}
              className={cn(
                "tnum flex touch-manipulation items-center justify-center rounded-lg text-sm font-medium transition-colors select-none active:scale-95",
                isMobile ? "h-11" : "h-9",
                selected
                  ? "bg-primary text-primary-foreground"
                  : d === new Date().getDate()
                    ? "bg-accent text-accent-foreground hover:bg-accent/70"
                    : "hover:bg-muted"
              )}
            >
              {d}
            </button>
          )
        })}
      </div>
      {day > 28 ? (
        <p className="mt-3 text-xs text-muted-foreground">
          Short months use their last day — the {ordinal(day)} lands on
          February&apos;s 28th (29th in a leap year).
        </p>
      ) : null}
    </div>
  )

  if (isMobile) {
    return (
      <>
        {cloneElement(trigger, { onClick: () => setOpen(true) })}
        <Drawer open={open} onOpenChange={setOpen}>
          <DrawerContent>
            <DrawerHeader className="pb-0">
              <DrawerTitle>Choose due day</DrawerTitle>
              <DrawerDescription className="sr-only">
                Pick the day of the month the bill falls due.
              </DrawerDescription>
            </DrawerHeader>
            {grid}
          </DrawerContent>
        </Drawer>
      </>
    )
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        {grid}
      </PopoverContent>
    </Popover>
  )
}
