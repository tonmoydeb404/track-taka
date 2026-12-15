#!/usr/bin/env node
// Normalizes every provider logo into public/accounts/<provider-id>.png so
// the whole set renders at a uniform optical size: same canvas, same
// content proportion, centered.
//
//   node scripts/normalize-provider-logos.mjs
//
// Masters are the trimmed official marks in design/provider-icons/256/
// (curated by hand — drop a new official file there to add a brand). The
// id → master-file mapping below is explicit on purpose: the previous
// sprite pipeline matched files by name prefix and silently drifted from
// the shipped sprite. The ids are cross-checked against PROVIDERS in
// src/components/common/provider-match.ts so the two can never diverge.
//
// For each mark it:
//   1. trims the transparent border
//   2. resizes the content to fit inside 208px (uniform maximum dimension,
//      aspect preserved) with high-quality resampling
//   3. extends symmetric transparent padding back to 256x256, centered
//      (the diagonal bKash/Rocket marks are centered on their alpha
//      centroid instead — bbox-centering leaves their visual mass visibly
//      off-center — clamped to a minimum edge margin)
//
// Runtime rendering is plain <Image> + object-contain (see account-icon.tsx);
// there is no sprite anymore — the safe space is baked into these files.

import { readFileSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const srcDir = join(root, "design", "provider-icons", "256")
const outDir = join(root, "public", "accounts")

const CONTENT = 208 // px of actual mark inside the 256 canvas
const CANVAS = 256
const MIN_MARGIN = 12 // px — closest content may sit to a canvas edge

/**
 * Per-brand content sizes where the uniform 208 crowds the mark: Upay's
 * shapes fill the corners of their bounding box, so it gets extra air.
 */
const CONTENT_OVERRIDES = { upay: 176 }

/** Marks optically aligned by alpha centroid rather than bounding box. */
const CENTROID_CENTERED = new Set(["bkash", "rocket"])

/** Alpha-weighted centroid of a PNG buffer, in its own pixel coordinates. */
async function alphaCentroid(buffer) {
  const { data, info } = await sharp(buffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  let weight = 0
  let x = 0
  let y = 0
  for (let row = 0; row < info.height; row++) {
    for (let col = 0; col < info.width; col++) {
      const alpha = data[(row * info.width + col) * info.channels + 3]
      weight += alpha
      x += col * alpha
      y += row * alpha
    }
  }
  return { x: x / weight, y: y / weight }
}

/** Provider id → master file in design/provider-icons/256/. */
const SOURCE_FILES = {
  bkash: "bkash-com-logo.png",
  nagad: "nagad-com-bd-logo.png",
  upay: "upaybd-com-logo.png",
  rocket: "rocket-icon.png",
  "dutch-bangla-bank": "dutchbanglabank-com-logo.png",
  "brac-bank": "bracbank-com-logo.png",
  "eastern-bank": "easternbank-com-logo.png",
  "islami-bank": "islamibankbd-com-logo.png",
  "sonali-bank": "sonalibank-com-bd-logo.png",
  "bank-asia": "bankasia-bd-com-logo.png",
  "pubali-bank": "pubalibangla-com-logo.png",
  "nrb-commercial-bank": "nrbcommercialbank-com-logo.png",
  "janata-bank": "jb-com-bd-logo.png",
  visa: "visa-com-logo.png",
}

// The ids above must be exactly the PROVIDERS ids in provider-match.ts.
const matchSrc = readFileSync(
  join(root, "src", "components", "common", "provider-match.ts"),
  "utf8"
)
const providerIds = [...matchSrc.matchAll(/id: "([^"]+)"/g)].map((m) => m[1])
const missing = providerIds.filter((id) => !(id in SOURCE_FILES))
const extra = Object.keys(SOURCE_FILES).filter((id) => !providerIds.includes(id))
if (missing.length > 0 || extra.length > 0 || providerIds.length === 0) {
  console.error(
    `✗ SOURCE_FILES drifted from PROVIDERS — missing: [${missing.join(", ")}], extra: [${extra.join(", ")}]`
  )
  process.exit(1)
}

for (const [id, file] of Object.entries(SOURCE_FILES)) {
  const src = join(srcDir, file)
  const out = join(outDir, `${id}.png`)
  try {
    const contentSize = CONTENT_OVERRIDES[id] ?? CONTENT
    const trimmed = await sharp(src).trim({ threshold: 12 }).toBuffer()
    const content = await sharp(trimmed)
      .resize(contentSize, contentSize, { fit: "inside", kernel: "lanczos3" })
      .toBuffer()
    const meta = await sharp(content).metadata()

    let padX = Math.round((CANVAS - meta.width) / 2)
    let padY = Math.round((CANVAS - meta.height) / 2)
    if (CENTROID_CENTERED.has(id)) {
      const centroid = await alphaCentroid(content)
      const clamp = (value, size) =>
        Math.min(Math.max(value, MIN_MARGIN), CANVAS - size - MIN_MARGIN)
      padX = clamp(Math.round(padX + (meta.width / 2 - centroid.x)), meta.width)
      padY = clamp(Math.round(padY + (meta.height / 2 - centroid.y)), meta.height)
    }
    await sharp(content)
      .extend({
        top: padY,
        bottom: CANVAS - meta.height - padY,
        left: padX,
        right: CANVAS - meta.width - padX,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png({ compressionLevel: 9, adaptiveFiltering: true })
      .toFile(out)

    const alignment = CENTROID_CENTERED.has(id)
      ? `centroid-centered (pad ${padX},${padY})`
      : "centered"
    console.log(`✓ ${id}.png — ${meta.width}x${meta.height} content, ${alignment}`)
  } catch (error) {
    console.error(`✗ ${id} (${file}):`, error.message)
    process.exitCode = 1
  }
}
