-- Recurring bills and the push infrastructure behind their reminders.
--
-- Deploy BEFORE updating any client (the client's bills collection mirrors
-- the table below, camelCase columns, exactly like every other collection).
--
-- One manual step remains outside migrations: generate VAPID keys and set
-- the Edge Function secrets —
--   npx web-push generate-vapid-keys
--   supabase secrets set VAPID_PUBLIC_KEY=… VAPID_PRIVATE_KEY=… \
--     VAPID_SUBJECT="mailto:you@example.com"
-- The cron job below reads the project url + service key from Vault; create
-- them once if missing:
--   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
--   select vault.create_secret('<service-role-key>', 'service_key');

-- ─── bills ───────────────────────────────────────────────────────────────────

create table if not exists public.bills (
  id                  text        not null,
  user_id             uuid        not null default auth.uid()
                                  references auth.users (id) on delete cascade,
  name                text        not null,
  amount              bigint      not null,
  "categoryId"        text        not null,
  "accountId"         text        not null,
  "dueDays"           jsonb       not null default '[]'::jsonb,
  "remindDaysBefore"  integer     not null default 3,
  active              boolean     not null default true,
  "paidPeriods"       jsonb       not null default '[]'::jsonb,
  "snoozedUntil"      text,
  "createdAt"         text        not null,
  "updatedAt"         text        not null,
  _deleted            boolean     not null default false,
  _modified           timestamptz not null default now(),
  primary key (user_id, id)
);

create trigger bills_set_modified
  before insert or update on public.bills
  for each row execute function public.set_row_modified();

create index if not exists bills_pull_idx on public.bills (user_id, _modified, id);

-- ─── push subscriptions (server-only; never synced to the client) ───────────

create table if not exists public.push_subscriptions (
  id         uuid        not null default gen_random_uuid() primary key,
  user_id    uuid        not null references auth.users (id) on delete cascade,
  endpoint   text        not null unique,
  p256dh     text        not null default '',
  auth       text        not null default '',
  secret     text        not null default '',
  created_at timestamptz not null default now()
);

alter table public.push_subscriptions enable row level security;

drop policy if exists owner_manage_subscriptions on public.push_subscriptions;
create policy owner_manage_subscriptions on public.push_subscriptions
  for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id);

-- ─── push outbox (fan-out → drain queue; server-only) ───────────────────────
-- The daily cron queues one row per (bill × device); the per-minute drain
-- delivers in small batches. Claiming uses SKIP LOCKED, so concurrent drains
-- scale horizontally without double-sends. Rows carry the subscription's
-- encryption keys, since delivery happens well after the fan-out.

create table if not exists public.push_outbox (
  id          bigint      not null generated always as identity primary key,
  user_id     uuid        not null,
  endpoint    text        not null,
  secret      text        not null default '',
  p256dh      text        not null default '',
  auth        text        not null default '',
  payload     jsonb       not null,
  bill_id     text        not null,
  period_key  text        not null,
  attempts    integer     not null default 0,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz
);

-- Server-only table: RLS on, no policies — only the service role (the Edge
-- Functions) can touch it.
alter table public.push_outbox enable row level security;

create index if not exists push_outbox_pending_idx
  on public.push_outbox (created_at)
  where sent_at is null;
create index if not exists push_outbox_bill_idx
  on public.push_outbox (bill_id);

-- Atomic batch claim for the drain: mark rows delivered and hand them back.
create or replace function public.claim_push_outbox(p_limit integer)
returns setof public.push_outbox
language sql
as $$
  update public.push_outbox
  set sent_at = now(), attempts = attempts + 1
  where id in (
    select id from public.push_outbox
    where sent_at is null and attempts < 5
    order by created_at
    limit p_limit
    for update skip locked
  )
  returning *;
$$;

-- ─── crons: daily fan-out + per-minute drain ────────────────────────────────
-- 03:00 UTC is 09:00 in Bangladesh (no DST). cron.schedule replaces any job
-- with the same name, so re-running this migration is safe. The drain runs
-- every minute: ~43K invocations/month, far inside the free quota, and its
-- wall-clock work is a small bounded batch.

select cron.schedule(
  'send-due-bill-reminders',
  '0 3 * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
           || '/functions/v1/bill-reminders',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'service_key')
    ),
    body := '{}'::jsonb
  ) as request_id;
  $$
);

select cron.schedule(
  'drain-push-outbox',
  '* * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
           || '/functions/v1/push-drain',
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'service_key')
    ),
    body := '{}'::jsonb
  ) as request_id;
  $$
);

-- ─── realtime ────────────────────────────────────────────────────────────────

do $$
begin
  begin
    execute format('alter publication supabase_realtime add table public.bills');
  exception
    when duplicate_object then null;
    when undefined_object then null;
  end;
end;
$$;

-- ─── RLS + grants ────────────────────────────────────────────────────────────

alter table public.bills enable row level security;

drop policy if exists owner_full_access on public.bills;
create policy owner_full_access on public.bills
  for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select, insert, update, delete on public.bills to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
