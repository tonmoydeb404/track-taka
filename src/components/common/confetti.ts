"use client"

import confetti from "canvas-confetti"

// Celebratory burst when a bill is paid. The `canvas-confetti` package does
// the particle work; this wrapper only encodes our house style (brand
// palette, fires from mid-screen) and respects reduced motion.

const COLORS = [
  "#e2136e",
  "#f6821f",
  "#0d9488",
  "#65a30d",
  "#7e22ce",
  "#0ea5e9",
]

export function fireConfetti(): void {
  if (typeof window === "undefined") return
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return

  confetti({
    particleCount: 90,
    spread: 75,
    startVelocity: 45,
    origin: { x: 0.5, y: 0.6 },
    colors: COLORS,
    disableForReducedMotion: true,
  })
}
