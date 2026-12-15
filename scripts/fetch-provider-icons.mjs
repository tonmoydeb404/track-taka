#!/usr/bin/env node
// Fetch provider logos and generate the committed icon registry.
//
//   node scripts/fetch-provider-icons.mjs
//
// For every brand in provider-icons.json the script tries, in order:
//   1. the Wikimedia Commons file named in `wiki`,
//   2. a Commons search for "<label> logo" restricted to vector drawings,
//   3. the full-colour Clearbit mark for the domain (raster),
//   4. the Google favicon for the domain (raster, small).
// SVGs are sanitised (scripts, handlers, external references and embedded
// rasters are stripped) and emitted as inline components; rasters are
// embedded as data URIs. The generated file is committed, so the app never
// fetches anything at runtime. Re-run to add brands or refresh artwork;
// failures are reported but never break previously working brands.

import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const manifest = JSON.parse(
  readFileSync(join(root, "scripts", "provider-icons.json"), "utf8")
)
const { output, limits } = manifest

const UA = "track-taka-icon-fetch/1.0 (personal finance app; contact: repo)"

async function fetchBuffer(url, tries = 3) {
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": UA, Accept: "*/*" },
        redirect: "follow",
      })
      if (res.status === 429 || res.status === 503) {
        // Wikimedia throttles bursts — back off and try again.
        await sleep(5000 * attempt)
        continue
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return Buffer.from(await res.arrayBuffer())
    } catch (e) {
      if (attempt === tries) throw e
      await sleep(2000)
    }
  }
  throw new Error("unreachable")
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Wikimedia asks for a breathing room between API hits. */
async function politely(fn) {
  await sleep(1200)
  return fn()
}

async function fetchText(url) {
  return (await fetchBuffer(url)).toString("utf8")
}

// ─── SVG hygiene ─────────────────────────────────────────────────────────────

function sanitizeSvg(raw) {
  let s = raw
  s = s.replace(/<\?xml[\s\S]*?\?>/gi, "")
  s = s.replace(/<!DOCTYPE[\s\S]*?>/gi, "")
  s = s.replace(/<!--[\s\S]*?-->/g, "")
  s = s.replace(/<(metadata|script|title|desc|image)\b[\s\S]*?<\/\1>/gi, "")
  s = s.replace(/<(metadata|script|image)\b[^>]*\/>/gi, "")
  s = s.replace(/\son\w+\s*=\s*"[^"]*"/gi, "")
  s = s.replace(/\son\w+\s*=\s*'[^']*'/gi, "")
  s = s.replace(/\s(xlink:href|href)\s*=\s*"(https?:|\/\/)[^"]*"/gi, "")
  s = s.replace(/\sstyle\s*=\s*"[^"]*(url\(|expression)[^"]*"/gi, "")
  return s.trim()
}

function svgViewBox(svg) {
  const declared = /viewBox\s*=\s*"([^"]+)"/i.exec(svg)
  if (declared) return declared[1]
  const w = /\swidth\s*=\s*"([\d.]+)/i.exec(svg)?.[1]
  const h = /\sheight\s*=\s*"([\d.]+)/i.exec(svg)?.[1]
  return w && h ? `0 0 ${w} ${h}` : null
}

function pascal(brand) {
  return (
    brand
      .split(/[^a-zA-Z0-9]+/)
      .filter(Boolean)
      .map((part) => part[0].toUpperCase() + part.slice(1))
      .join("") + "Logo"
  )
}

// ─── Sources ─────────────────────────────────────────────────────────────────

async function fromCommonsFile(file) {
  const url = `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(
    file.replace(/^File:/, "")
  )}`
  const svg = await politely(() => fetchText(url))
  if (!/<svg[\s>]/i.test(svg)) throw new Error("not an SVG")
  return svg
}

async function searchCommons(brand) {
  const query = `${brand.wiki ?? brand.label} logo filetype:drawing`
  const api = `https://commons.wikimedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    query
  )}&srnamespace=6&srlimit=8&format=json`
  const data = JSON.parse(await politely(() => fetchText(api)))
  const hits = data?.query?.search ?? []
  const avoid = (brand.avoid ?? []).map((t) => t.toLowerCase())
  const candidates = hits
    .map((h) => h.title)
    .filter((title) => /\.svg$/i.test(title))
    .filter(
      (title) =>
        !avoid.some((t) => title.toLowerCase().includes(t)) &&
        !/icon|monogram|sign|symbol|flag|map/i.test(title)
    )
  for (const title of candidates) {
    try {
      return await fromCommonsFile(title)
    } catch {
      // try the next search hit
    }
  }
  throw new Error("no usable Commons result")
}

/**
 * The article's lead image on English Wikipedia: most Bangladeshi banks keep
 * their logo as the page image. A thumbnail keeps the size predictable.
 */
async function fromWikipedia(brand) {
  const api = `https://en.wikipedia.org/w/api.php?action=query&prop=pageimages&titles=${encodeURIComponent(
    brand.article ?? brand.label
  )}&pithumbsize=${limits.rasterSize}&format=json&redirects=1`
  const data = JSON.parse(await politely(() => fetchText(api)))
  const page = Object.values(data?.query?.pages ?? {})[0]
  const thumb = page?.thumbnail?.source
  if (!thumb) throw new Error("no page image")
  const buf = await fetchBuffer(thumb)
  if (buf.length < 500) throw new Error("page image too small")
  return { buf, mime: sniffMime(buf) }
}

async function fromDuckDuckGo(brand) {
  const buf = await fetchBuffer(
    `https://icons.duckduckgo.com/ip3/${brand.domain}.ico`
  )
  if (buf.length < 200) throw new Error("ddg icon too small")
  return { buf, mime: sniffMime(buf) }
}

async function fromFavicon(brand) {
  const buf = await fetchBuffer(
    `https://www.google.com/s2/favicons?domain=${brand.domain}&sz=${limits.rasterSize}`
  )
  if (buf.length < 500) throw new Error("favicon too small")
  return { buf, mime: sniffMime(buf) }
}

/** Sources lie about formats; the bytes never do. */
function sniffMime(buf) {
  if (buf[0] === 0x89 && buf[1] === 0x50) return "image/png"
  if (buf[0] === 0xff && buf[1] === 0xd8) return "image/jpeg"
  if (buf.subarray(0, 4).toString() === "RIFF") return "image/webp"
  if (buf.subarray(0, 3).toString() === "GIF") return "image/gif"
  return "image/png"
}

// ─── Recovery from the previous run ──────────────────────────────────────────

/**
 * Throttled sources fail per-run at random; a brand that succeeded once
 * should not vanish from the registry just because today's fetch got 429'd.
 * This reads the committed output and hands back the previous art when a
 * brand is already there — fresh fetches always take priority.
 */
function fromExisting(brand) {
  let current
  try {
    current = readFileSync(join(root, output), "utf8")
  } catch {
    throw new Error("no previous output")
  }
  // The committed file may have been reformatted (prettier drops the quotes
  // around registry keys), so accept both shapes.
  if (!new RegExp(`"?${brand.id}"?:\\s*\\{`).test(current)) {
    throw new Error("brand not in previous output")
  }
  const name = pascal(brand.id)
  const match = new RegExp(
    `const ${name}_(SVG|PNG) =\\s*("(?:[^"\\\\]|\\\\.)*")`
  ).exec(current)
  if (!match) throw new Error("art not found in previous output")
  if (match[1] === "SVG") {
    const svg = sanitizeSvg(JSON.parse(match[2]))
    if (!svgViewBox(svg)) throw new Error("previous svg unusable")
    return { kind: "svg", svg }
  }
  const dataUri = JSON.parse(match[2])
  const mime = /^data:([^;]+);/.exec(dataUri)?.[1]
  if (!mime) throw new Error("previous raster unusable")
  return {
    kind: "raster",
    mime,
    source: "previous run",
    buf: Buffer.from(dataUri.split(";base64,")[1] ?? "", "base64"),
  }
}

// ─── Generation ──────────────────────────────────────────────────────────────

function componentFor(brand, art) {
  const name = pascal(brand.id)
  if (art.kind === "svg") {
    return {
      source: "commons",
      code: `const ${name}_SVG = ${JSON.stringify(art.svg)}

function ${name}() {
  return (
    <span
      className="block h-full w-full [&>svg]:h-full [&>svg]:w-full"
      dangerouslySetInnerHTML={{ __html: ${name}_SVG }}
    />
  )
}`,
    }
  }
  const dataUri = `data:${art.mime};base64,${art.buf.toString("base64")}`
  return {
    source: art.source,
    code: `const ${name}_PNG = ${JSON.stringify(dataUri)}

function ${name}() {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- tiny embedded brand mark
    <img src={${name}_PNG} alt="" className="h-full w-full object-contain" />
  )
}`,
  }
}

const pascalFor = (brand) => pascal(brand.id)

console.log(`Fetching ${manifest.brands.length} provider logos…`)
const entries = []
const failures = []

for (const brand of manifest.brands) {
  let art = null
  let source = null
  const attempts = []

  // 1. named Commons file
  if (brand.wiki) {
    try {
      const svg = sanitizeSvg(await fromCommonsFile(brand.wiki))
      if (svg.length > limits.maxSvgBytes) throw new Error("svg too large")
      if (!svgViewBox(svg)) throw new Error("no viewBox and no size")
      art = { kind: "svg", svg }
      source = `commons:${brand.wiki}`
    } catch (e) {
      attempts.push(`commons:${e.message}`)
    }
  }

  // 2. Commons search
  if (!art) {
    try {
      const svg = sanitizeSvg(await searchCommons(brand))
      if (svg.length > limits.maxSvgBytes) throw new Error("svg too large")
      if (!svgViewBox(svg)) throw new Error("no viewBox and no size")
      art = { kind: "svg", svg }
      source = "commons:search"
    } catch (e) {
      attempts.push(`search:${e.message}`)
    }
  }

  // 3. whatever the committed file already had — better a good mark from a
  //    previous run than a 1KB favicon fetched fresh
  if (!art) {
    try {
      art = fromExisting(brand)
      source = art.source ?? "previous run"
    } catch (e) {
      attempts.push(`previous:${e.message}`)
    }
  }

  // 4. article page image and favicon rasters
  if (!art) {
    for (const [name, fn] of [
      ["wikipedia", fromWikipedia],
      ["ddg", fromDuckDuckGo],
      ["favicon", fromFavicon],
    ]) {
      try {
        const raster = await fn(brand)
        if (raster.buf.length > limits.maxRasterBytes)
          throw new Error("raster too large")
        art = { kind: "raster", ...raster, source: name }
        source = `${name}:${brand.domain}`
        break
      } catch (e) {
        attempts.push(`${name}:${e.message}`)
      }
    }
  }

  if (!art) {
    failures.push({ brand, attempts })
    console.log(`✗ ${brand.id.padEnd(20)} ${attempts.join("; ")}`)
    continue
  }

  const { code } = componentFor(brand, art)
  entries.push({ brand, code, source, kind: art.kind })
  console.log(
    `✓ ${brand.id.padEnd(20)} ${source} (${art.kind === "svg" ? "svg" : `${Math.round((art.buf?.length ?? 0) / 1024)}KB png`})`
  )
}

// ─── Emit ────────────────────────────────────────────────────────────────────

const header = `// Generated by scripts/fetch-provider-icons.mjs from
// scripts/provider-icons.json — do not edit by hand; re-run the script.
// Brand logos are trademarks of their respective owners, included for
// nominative identification inside the user's own account records.

import type { ReactElement } from "react"

export type ProviderIconMeta = {
  id: string
  label: string
  /** Alternative spellings people type ("dbbl", "scb"…), lowercase-agnostic. */
  aliases: string[]
  /** True when the artwork is a sanitised vector, false for a raster mark. */
  vector: boolean
  /** Renders inside the account icon box; fills whatever box it gets. */
  Component: () => ReactElement
}
`

const body = entries.map((e) => e.code).join("\n\n")

const registry = `export const PROVIDER_ICONS: Record<string, ProviderIconMeta> = {
${entries
  .map(
    (e) =>
      `  ${JSON.stringify(e.brand.id)}: { id: ${JSON.stringify(
        e.brand.id
      )}, label: ${JSON.stringify(e.brand.label)}, aliases: ${JSON.stringify(
        e.brand.aliases ?? []
      )}, vector: ${e.kind === "svg"}, Component: ${pascalFor(e.brand)} },`
  )
  .join("\n")}
}
`

const doc = entries.length
  ? `// Sources (${entries.length} brands):\n${entries
      .map((e) => `//   ${e.brand.id.padEnd(20)} ${e.source}`)
      .join("\n")}\n\n${header}\n${body}\n\n${registry}`
  : `${header}\nexport const PROVIDER_ICONS: Record<string, ProviderIconMeta> = {}\n`

const outPath = join(root, output)
writeFileSync(outPath, doc)
console.log(
  `\nWrote ${output} with ${entries.length} brands (${
    entries.filter((e) => e.kind === "svg").length
  } svg, ${entries.filter((e) => e.kind === "raster").length} raster).`
)
if (failures.length > 0) {
  console.log(
    `Failed (${failures.length}): ${failures.map((f) => f.brand.id).join(", ")}`
  )
}
