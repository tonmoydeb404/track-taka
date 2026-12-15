#!/usr/bin/env node
// Composites the provider sprite from the normalized marks in
// public/accounts (one 256px cell per brand, in PROVIDERS order — the brand
// list is parsed from provider-match.ts so the sprite and the code can
// never drift). Composite + resize run through sharp, so there is no
// hand-rolled PNG codec here.
//
//   node scripts/generate-provider-sprite.mjs
//
// The sprite is the only logo file the app ships and precaches: every
// account logo renders from a cell of it (see provider-match.ts).

import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import sharp from "sharp"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const matchSrc = readFileSync(
  join(root, "src", "components", "common", "provider-match.ts"),
  "utf8"
)

const CELL = 256
const COLS = 5

// Brand ids in PROVIDERS order.
const ids = [...matchSrc.matchAll(/id: "([^"]+)"/g)].map((m) => m[1])

const dir = join(root, "public", "accounts")
const rows = Math.ceil(ids.length / COLS)
const canvas = sharp({
  create: {
    width: CELL * COLS,
    height: CELL * rows,
    channels: 4,
    background: { r: 0, g: 0, b: 0, alpha: 0 },
  },
})

const composites = []
for (const id of ids) {
  const candidates = readdirSync(dir).filter((f) => f.startsWith(`${id}.`))
  if (candidates.length === 0) {
    console.error(`✗ ${id}: no normalized file in public/accounts (run normalize-provider-logos first)`)
    process.exit(1)
  }
  composites.push({
    input: join(dir, candidates[0]),
    left: (composites.length % COLS) * CELL,
    top: Math.floor(composites.length / COLS) * CELL,
  })
}

await canvas
  .composite(composites)
  .png({ compressionLevel: 9 })
  .toFile(join(dir, "public", "accounts", "logos-sprite.png"))

console.log(
  `generate-provider-sprite: ${composites.length} brands → public/accounts/logos-sprite.png`
)
