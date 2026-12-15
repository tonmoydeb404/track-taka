#!/usr/bin/env node
// Normalizes every provider logo in public/accounts so the whole set is
// visually uniform: same canvas, same content proportion, centered.
//
//   node scripts/normalize-provider-logos.mjs
//
// For each PNG/SVG it:
//   1. trims the flat border (white, transparent, or any single-color edge)
//   2. resizes the content to ~208px (80% of the canvas) with high-quality
//      resampling — SVGs are rasterized at high density first
//   3. extends symmetric transparent padding back to 256x256, centered
//
// Run it after dropping in new official files. The sprite regeneration
// (generate-provider-sprite.mjs) composites the normalized marks.

import { readdirSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const dir = join(root, "public", "accounts")

const CONTENT = 208 // px of actual mark inside the 256 canvas
const CANVAS = 256

const files = readdirSync(dir).filter((f) => f.endsWith(".png"))

for (const file of files) {
  const path = join(dir, file)
  try {
    let image
    if (file.endsWith(".svg")) {
      // Rasterize vectors at high density so they stay sharp when scaled.
      image = sharp(join(dir, file), { density: 300 })
    } else {
      image = sharp(path)
    }

    const trimmed = await image.trim({ threshold: 12 }).toBuffer()
    const content = await sharp(trimmed)
      .resize(CONTENT, CONTENT, { fit: "inside" })
      .toBuffer()
    const meta = await sharp(content).metadata()

    const padX = Math.max(0, Math.round((CANVAS - meta.width) / 2))
    const padY = Math.max(0, Math.round((CANVAS - meta.height) / 2))
    await sharp(content)
      .extend({
        top: padY,
        bottom: CANVAS - meta.height - padY,
        left: padX,
        right: CANVAS - meta.width - padX,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png()
      .toFile(path)

    console.log(`✓ ${file} — ${meta.width}x${meta.height} content, centered`)
  } catch (error) {
    console.error(`✗ ${file}:`, error.message)
    process.exitCode = 1
  }
}
