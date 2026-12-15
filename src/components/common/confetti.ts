"use client"

import { animate } from "motion"

// A short celebratory burst when a bill is paid. Imperative on purpose: it
// fires once from save handlers and cleans itself up, so no component has
// to own (or re-render for) confetti state. Skipped for reduced motion.

const COLORS = ["#e2136e", "#f6821f", "#0d9488", "#65a30d", "#7e22ce", "#0ea5e9"]

export function fireConfetti(): void {
  if (typeof window === "undefined") return
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return

  const container = document.createElement("div")
  container.setAttribute("aria-hidden", "true")
  container.style.cssText =
    "position:fixed;inset:0;pointer-events:none;z-index:80;overflow:hidden"
  document.body.appendChild(container)

  const originX = window.innerWidth / 2
  const originY = window.innerHeight * 0.35

  for (let i = 0; i < 48; i++) {
    const el = document.createElement("span")
    const size = 6 + Math.random() * 6
    el.style.cssText = `position:absolute;left:${originX}px;top:${originY}px;width:${size}px;height:${size * 0.6}px;border-radius:2px;background-color:${COLORS[i % COLORS.length]}`
    container.appendChild(el)

    const angle = (Math.PI * 2 * i) / 48 + Math.random() * 0.5
    const distance = 120 + Math.random() * 180
    const dx = Math.cos(angle) * distance
    const dy = Math.sin(angle) * distance * 0.6 + 160

    animate(
      el,
      {
        transform: [
          "translate(0,0) rotate(0deg)",
          `translate(${dx}px, ${dy}px) rotate(${Math.random() * 540 - 270}deg)`,
        ],
        opacity: [1, 1, 0],
      },
      { duration: 0.9 + Math.random() * 0.6, delay: Math.random() * 0.15, ease: "easeOut" }
    )
      .finished.then(() => el.remove())
      .catch(() => {})
  }

  window.setTimeout(() => container.remove(), 1800)
}
