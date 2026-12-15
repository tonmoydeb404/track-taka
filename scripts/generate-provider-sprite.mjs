#!/usr/bin/env node
// Composes the provider logo sprite from the curated 256px set in
// design/provider-icons/256. One image, one precache entry; every account
// logo in the app renders from a cell of this sprite (see provider-match.ts
// for the layout constants).
//
//   node scripts/generate-provider-sprite.mjs
//
// The brand order is read from src/components/common/provider-match.ts so
// the sprite and the code can never drift apart. Pure node — PNG decode and
// re-encode are hand-rolled against the format spec (the sources are all
// non-interlaced 8-bit RGBA or RGB).
//
// The sources ship with wildly different safe-space paddings (marks fill
// anywhere from ~50% to ~85% of their canvas), so before composing, every
// mark is measured (opaque bounding box), rescaled so its longest side fills
// a uniform share of the cell, and re-centered — otherwise the logos render
// at visibly different sizes side by side in the app.

import { readFileSync, writeFileSync } from "node:fs"
import { deflateSync, inflateSync } from "node:zlib"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const SOURCE_DIR = join(root, "design", "provider-icons", "256")
const OUTPUT = join(root, "public", "accounts", "logos-sprite.png")

// ─── brand order from the code (single source of truth) ─────────────────────

const matchSrc = readFileSync(
  join(root, "src", "components", "common", "provider-match.ts"),
  "utf8"
)
const ids = [...matchSrc.matchAll(/id: "([^"]+)"/g)].map((m) => m[1])

/** Source filenames for the 256px set, by provider id. */
const ID_TO_SOURCE = {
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

const idsInCode = ids.filter((id) => id in ID_TO_SOURCE)
const missingSource = idsInCode.filter((id) => !(id in ID_TO_SOURCE))
if (missingSource.length > 0) {
  console.error(
    `generate-provider-sprite: no source file mapped for ${missingSource.join(", ")} — add them to ID_TO_SOURCE`
  )
  process.exit(1)
}

// ─── PNG decode (non-interlaced, 8-bit, RGB/RGBA/gray+) ─────────────────────

function decodePng(path) {
  const data = readFileSync(path)
  let pos = 8
  let w, h, ct
  const idat = []
  while (pos < data.length) {
    const len = data.readUInt32BE(pos)
    const type = data.toString("ascii", pos + 4, pos + 8)
    const chunk = data.subarray(pos + 8, pos + 8 + len)
    if (type === "IHDR") {
      w = chunk.readUInt32BE(0)
      h = chunk.readUInt32BE(4)
      ct = chunk[9] // 6 = RGBA, 2 = RGB, 0 = gray
    } else if (type === "IDAT") {
      idat.push(chunk)
    }
    pos += 12 + len
  }
  const bpp = ct === 6 ? 4 : ct === 2 ? 3 : 1
  const raw = inflateSync(Buffer.concat(idat))
  const stride = w * bpp
  const rows = []
  let prev = Buffer.alloc(stride)
  let i = 0
  for (let y = 0; y < h; y++) {
    const f = raw[i++]
    const line = Buffer.from(raw.subarray(i, i + stride))
    i += stride
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? line[x - bpp] : 0
      const b = prev[x]
      const c = x >= bpp ? prev[x - bpp] : 0
      if (f === 1) line[x] = (line[x] + a) & 255
      else if (f === 2) line[x] = (line[x] + b) & 255
      else if (f === 3) line[x] = (line[x] + ((a + b) >> 1)) & 255
      else if (f === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        line[x] =
          (line[x] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255
      }
    }
    prev = line
    rows.push(line)
  }
  return { w, h, bpp, rows }
}

function toRgba(img) {
  if (img.bpp === 4) return img
  const rows = img.rows.map((line) => {
    const out = Buffer.alloc(img.w * 4)
    for (let x = 0; x < img.w; x++) {
      out[x * 4] = line[x * img.bpp]
      out[x * 4 + 1] = line[x * img.bpp + 1]
      out[x * 4 + 2] = line[x * img.bpp + 2]
      out[x * 4 + 3] = 255
    }
    return out
  })
  return { ...img, bpp: 4, rows }
}

// ─── PNG encode (RGBA, filter 0) ─────────────────────────────────────────────

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const typeBuf = Buffer.from(type, "ascii")
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])))
  return Buffer.concat([len, typeBuf, data, crc])
}

function encodePng(w, h, rgba) {
  const stride = w * 4
  const raw = Buffer.alloc((stride + 1) * h)
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0 // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type: RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ])
}

// ─── normalize (uniform optical size, centered) ──────────────────────────────

/** Opaque bounding box: [x, y, width, height] of pixels with alpha > 16. */
function contentBox(w, h, px) {
  let minX = w, minY = h, maxX = -1, maxY = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (px[(y * w + x) * 4 + 3] > 16) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  if (maxX < 0) throw new Error("fully transparent logo")
  return [minX, minY, maxX - minX + 1, maxY - minY + 1]
}

/**
 * Rescales the mark so its longest side fills `fill` of the cell and
 * centers it, sampling with bilinear filtering in premultiplied alpha
 * (straight-alpha sampling bleeds the transparent black corners into the
 * artwork's edges).
 */
function normalize(img, fill) {
  const { w, h } = img
  const px = Buffer.concat(img.rows)
  const [bx, by, bw, bh] = contentBox(w, h, px)
  const scale = (fill * w) / Math.max(bw, bh)
  const cx = bx + bw / 2
  const cy = by + bh / 2

  // Premultiply before filtering.
  const pm = Buffer.from(px)
  for (let i = 0; i < pm.length; i += 4) {
    const a = pm[i + 3] / 255
    pm[i] *= a
    pm[i + 1] *= a
    pm[i + 2] *= a
  }
  const at = (x, y, c) => {
    const xx = Math.min(w - 1, Math.max(0, x))
    const yy = Math.min(h - 1, Math.max(0, y))
    return pm[(yy * w + xx) * 4 + c]
  }

  const out = Buffer.alloc(w * h * 4)
  for (let oy = 0; oy < h; oy++) {
    for (let ox = 0; ox < w; ox++) {
      const sx = (ox + 0.5 - w / 2) / scale + cx
      const sy = (oy + 0.5 - h / 2) / scale + cy
      const x0 = Math.floor(sx)
      const y0 = Math.floor(sy)
      const fx = sx - x0
      const fy = sy - y0
      const o = (oy * w + ox) * 4
      for (let c = 0; c < 4; c++) {
        const top = at(x0, y0, c) * (1 - fx) + at(x0 + 1, y0, c) * fx
        const bot = at(x0, y0 + 1, c) * (1 - fx) + at(x0 + 1, y0 + 1, c) * fx
        out[o + c] = Math.round(top * (1 - fy) + bot * fy)
      }
      // Unpremultiply back to straight alpha.
      const a = out[o + 3]
      if (a > 0) {
        for (let c = 0; c < 3; c++) {
          out[o + c] = Math.min(255, Math.round((out[o + c] * 255) / a))
        }
      }
    }
  }
  // Rebuild the row views so the compose step copies the normalized pixels.
  const rows = []
  for (let y = 0; y < h; y++) {
    rows.push(out.subarray(y * w * 4, (y + 1) * w * 4))
  }
  return { w, h, bpp: 4, px: out, rows }
}

// ─── compose ─────────────────────────────────────────────────────────────────

const CELL = 256
const COLS = 5
/** Share of the cell the largest logo dimension occupies after normalize. */
const FILL = 0.78
const rows = Math.ceil(idsInCode.length / COLS)

const canvas = Buffer.alloc(CELL * COLS * 4 * (CELL * rows))
let placed = 0
idsInCode.forEach((id, index) => {
  const img = normalize(
    toRgba(decodePng(join(SOURCE_DIR, ID_TO_SOURCE[id]))),
    FILL
  )
  if (img.w !== CELL || img.h !== CELL) {
    console.error(
      `generate-provider-sprite: ${id} source is ${img.w}x${img.h}, expected ${CELL}x${CELL}`
    )
    process.exit(1)
  }
  const col = index % COLS
  const row = Math.floor(index / COLS)
  for (let y = 0; y < CELL; y++) {
    const dstStart = ((row * CELL + y) * (CELL * COLS) + col * CELL) * 4
    img.rows[y].copy(canvas, dstStart, 0, CELL * 4)
  }
  placed += 1
})

const out = encodePng(CELL * COLS, CELL * rows, canvas)
writeFileSync(OUTPUT, out)
console.log(
  `generate-provider-sprite: wrote ${OUTPUT.replace(root + "/", "")} — ${placed} brands, ${CELL * COLS}x${CELL * rows}, ${Math.round(out.length / 1024)}KB`
)
