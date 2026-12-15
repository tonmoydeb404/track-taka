<p align="center"><img src="public/brand/logo.svg" alt="Track Taka" width="320"></p>

# Track Taka

A calm, fast, local-first personal finance tracker built for Bangladesh —
bKash, Nagad, cash, bank accounts, ৳ amounts. Record expenses in seconds,
understand where your money goes, get nudged before bills are due.

**Stack**: Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 ·
shadcn/ui (Radix) · RxDB (local-first, Dexie storage) · Supabase (auth, sync,
cron, queues, web push) · Zustand (UI state) · Recharts · Vitest.

## Features

- **Offline-first ledger** — every entry saves to the device instantly
  (IndexedDB via RxDB, integer paisa), then syncs to your Supabase account
  with last-write-wins conflict handling. Works fully offline; sign-in is
  optional.
- **Accounts with provider logos** — cash, mobile money, bank, card, and
  _person_ accounts. 25 bundled Bangladeshi provider marks (bKash, Nagad,
  Rocket, the banks) picked automatically from an account's name, and an
  icon registry generated from Wikimedia/Clearbit by
  `scripts/fetch-provider-icons.mjs`.
- **Quick entry** — amount expressions (`120+80*2`), khata-note handover,
  transfer charges recorded as linked fee expenses, khata/description
  suggestions while you type (keyboard-aware chip bar on mobile).
- **Recurring bills + push reminders** — monthly bills on one or more due
  days, daily reminder at 09:00 BST starting your chosen lead (0–7 days)
  plus one ping the same lead after the due date. Delivered through
  Supabase Queues (pgmq) → Web Push (VAPID, `@negrel/webpush`), multi-device,
  with notification buttons ("Mark as paid", "Remind me tomorrow") that work
  headlessly. A welcome push confirms the first enable.
- **Budgets that keep history** — budget _plans_ with a start month that
  carry forward, an overall monthly budget, and per-category limits.
  Past months always show the limits that governed them.
- **Lending done right** — "person" accounts are receivables: lend/repay are
  transfers, never spending or income, and they stay out of your total
  balance.
- **Khata notes** — jot now, price later, record per row; suggestions from
  your own history as you type.
- **Analytics** — spending trend, category breakdown, budgets snapshot,
  upcoming bills, person balances.
- **Backups & sync safety** — JSON export/import (forward-compatible),
  local-data merge dialog on sign-in, per-collection realtime replication.

## Getting started

```bash
pnpm install
pnpm dev        # http://localhost:3000
```

| Script           | Purpose                                   |
| ---------------- | ----------------------------------------- |
| `pnpm dev`       | Development server                        |
| `pnpm build`     | Production build + SW precache generation |
| `pnpm start`     | Serve the production app                  |
| `pnpm lint`      | ESLint                                    |
| `pnpm typecheck` | TypeScript, no emit                       |
| `pnpm format`    | Prettier                                  |
| `pnpm test`      | Vitest unit tests (domain logic)          |

Utility scripts (all run with `node scripts/<name>.mjs`):

| Script                     | Purpose                                                                         |
| -------------------------- | ------------------------------------------------------------------------------- |
| `generate-sw-precache.mjs` | Regenerates the service worker precache at build                                |
| `fetch-provider-icons.mjs` | Fetches provider logos → generated icon registry                                |
| `generate-vapid-keys.mjs`  | Generates/rotates VAPID keys → `.env.local` + Supabase secrets                  |
| `send-test-push.mjs`       | Local push tester: `node scripts/send-test-push.mjs <userId> [--bill <billId>]` |
| `sync-brand.mjs`           | Syncs brand assets                                                              |
| `release-tag-sync.mjs`     | Keeps release tags in sync                                                      |

## Project structure

Conventions: kebab-case file names, named exports, barrel `index.ts` per module,
feature modules under `views/`.

```
src/
  app/            # Next.js routes (dashboard, auth, landing, /icons, /whats-new)
  components/
    ui/           # shadcn/ui primitives (Radix-based)
    common/       # shared blocks: icons, suggestions, confetti, dialogs…
    layout/       # app shell, sidebars, bottom nav, sync/theme sync
    quick-entry/  # the add/edit transaction sheet (fee field, suggestions)
    transactions/ # rows, type badge, detail sheet, delete cascade
    bills/        # due drawer (notification target)
  views/          # one module per screen: index + components/ + utils
    overview/ transactions/ budgets/ bills/ notes/ analytics/ accounts/
    settings/ landing/ whats-new/ icons/ screenshots/
  lib/
    domain/       # pure business logic: money, dates, calc, bills, validation
    db/           # RxDB schemas, migrations, replication, conflict handling
    auth/         # Supabase client (PKCE Google sign-in)
    push.ts       # Web Push subscription + test helpers
  hooks/          # data + action hooks (RxDB live queries, mutations)
supabase/
  migrations/     # SQL schema + RLS + cron + queues
  functions/      # Edge Functions: bill-reminders, push-drain, bill-action
scripts/          # build/fetch/test automation
public/           # PWA assets + hand-written service worker
```

### Data flow

- **Local-first**: RxDB collections (accounts, transactions, budgets, bills,
  notes, settings) are the source of truth the UI subscribes to. All money is
  integer paisa; derived numbers (balances, budgets, statuses) are computed,
  never stored.
- **Sync**: the replication engine pushes/pulls per collection against
  Supabase tables (camelCase contract, `_modified`/`_deleted`, RLS-scoped),
  with last-write-wins conflict resolution.
- **Reminders pipeline**: a daily cron fans due (bill × device) pairs into a
  pgmq queue; a per-minute drain re-checks settled/snoozed state and delivers
  via Web Push. Buttons on the notification act headlessly through a
  per-device secret.

### Deployment notes

Cloud state lives in `supabase/` — run `supabase db push` for migrations,
`supabase functions deploy <name>` for the Edge Functions, and set the
function secrets (`VAPID_*`, `SERVICE_ROLE_KEY`) once. See the header of
`supabase/migrations/20261215120400_bill_reminder_crons.sql` for the reminder
pipeline's one-time setup (extensions, crons, secrets).

### Design

The approved UI prototype lives in `design/` (archived alongside this app). The
theme — warm off-white surfaces, teal primary, `text-income` / `text-expense`
semantics, tabular figures — is defined in `src/styles/` (see `globals.css`
and `tokens.css`).

### Legacy

The original Vite/React app is archived under `backup/` for reference.
