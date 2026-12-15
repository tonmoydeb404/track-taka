#!/usr/bin/env node
// Generate VAPID keys for bill reminder pushes, write them to .env.local,
// and push them to the linked Supabase project's Edge Function secrets.
//
//   node scripts/generate-vapid-keys.mjs             # create if missing
//   node scripts/generate-vapid-keys.mjs --force     # regenerate (invalidates
//                                                    # existing subscriptions!)
//   node scripts/generate-vapid-keys.mjs --no-push   # write .env.local only
//   --subject "mailto:you@example.com"               # optional contact info
//
// Keys are written to three env names: NEXT_PUBLIC_VAPID_PUBLIC_KEY (the
// client), VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY (the local test script and
// the Edge Functions). Only those three lines are ever touched in
// .env.local — everything else is left exactly as it is.
//
// Requires the Supabase CLI to be linked (`pnpm supabase login` +
// `pnpm supabase link --project-ref <ref>`) for the secrets push.

import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { generateVAPIDKeys } from "web-push"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const envPath = join(root, ".env.local")
const linkMarker = join(root, "supabase", ".temp", "project-ref")

const args = process.argv.slice(2)
const force = args.includes("--force")
const noPush = args.includes("--no-push")
const subjectIndex = args.indexOf("--subject")
const subject = subjectIndex !== -1 ? args[subjectIndex + 1] : undefined

/** Env keys this script owns — anything else in .env.local is untouched. */
const MANAGED = [
  "NEXT_PUBLIC_VAPID_PUBLIC_KEY",
  "VAPID_PUBLIC_KEY",
  "VAPID_PRIVATE_KEY",
]

function readEnvLines() {
  if (!existsSync(envPath)) return []
  return readFileSync(envPath, "utf8").split("\n")
}

function valueOf(lines, key) {
  const line = lines.find((l) => l.startsWith(`${key}=`))
  return line ? line.slice(key.length + 1).trim() : undefined
}

function writeEnvLines(lines, values) {
  let next = [...lines]
  for (const key of MANAGED) {
    const index = next.findIndex((l) => l.startsWith(`${key}=`))
    const entry = `${key}=${values[key]}`
    if (index !== -1) next[index] = entry
    else next.push(entry)
  }
  writeFileSync(envPath, next.join("\n").replace(/\n*$/, "\n"))
}

// ─── generate ────────────────────────────────────────────────────────────────

const lines = readEnvLines()
const existingPublic = valueOf(lines, "NEXT_PUBLIC_VAPID_PUBLIC_KEY")

if (existingPublic && !force) {
  console.log("VAPID keys already exist in .env.local — keeping them.")
  console.log("Run with --force to regenerate (this invalidates every")
  console.log("existing push subscription: users must re-enable).")
} else {
  if (existingPublic) {
    console.log("⚠️  REGENERATING VAPID keys — every existing push")
    console.log("   subscription stops working until users re-enable")
    console.log("   reminders on each device.")
  }
  var generated = generateVAPIDKeys()
}

const values = {
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: generated?.publicKey ?? existingPublic,
  VAPID_PUBLIC_KEY: generated?.publicKey ?? existingPublic,
  VAPID_PRIVATE_KEY:
    generated?.privateKey ?? valueOf(lines, "VAPID_PRIVATE_KEY"),
}

if (!values.NEXT_PUBLIC_VAPID_PUBLIC_KEY || !values.VAPID_PRIVATE_KEY) {
  console.error("Nothing to write — no existing keys and generation failed.")
  process.exit(1)
}

writeEnvLines(lines, values)
console.log(`Wrote ${envPath.replace(root + "/", "")}:`)
for (const key of MANAGED) {
  const value = values[key]
  const shown =
    key === "VAPID_PRIVATE_KEY"
      ? `${value.slice(0, 6)}…${value.slice(-4)}`
      : value
  console.log(`  ${key}=${shown}`)
}

// ─── push to Supabase Edge Function secrets ─────────────────────────────────

if (noPush) {
  console.log("\nSkipping secrets push (--no-push).")
  process.exit(0)
}

if (!existsSync(linkMarker)) {
  console.log("\nSupabase CLI is not linked to a project — secrets not pushed.")
  console.log(
    "Run: pnpm supabase login && pnpm supabase link --project-ref <ref>"
  )
  console.log("Then re-run this script (without --no-push).")
  process.exit(1)
}

const secretArgs = [
  "supabase",
  "secrets",
  "set",
  `VAPID_PUBLIC_KEY=${values.VAPID_PUBLIC_KEY}`,
  `VAPID_PRIVATE_KEY=${values.VAPID_PRIVATE_KEY}`,
  ...(subject ? [`VAPID_SUBJECT=${subject}`] : []),
]
const result = spawnSync("pnpm", secretArgs, { stdio: "inherit", cwd: root })
if (result.status !== 0) {
  console.error("\nSecrets push failed — check the CLI output above.")
  process.exit(result.status ?? 1)
}

console.log("\nPushed to Supabase Edge Function secrets.")
if (generated) {
  console.log(
    "If the reminder functions were already deployed, redeploy them so the"
  )
  console.log(
    "new keys are picked up: pnpm supabase functions deploy push-drain"
  )
  console.log("(bill-action needs no keys; bill-reminders only queues)")
}
