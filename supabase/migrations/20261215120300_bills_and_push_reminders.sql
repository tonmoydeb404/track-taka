-- Recurring bills and the push reminder pipeline.
--
-- Deploy BEFORE updating any client (the client's collections mirror the
-- tables below, camelCase columns, exactly like every other collection).
--
-- Tables:
--   bills            recurring payments; synced 1:1 with the RxDB
--                    collection (camelCase columns, _modified/_deleted,
--                    RLS, realtime, pull index)
--   push_subscriptions  one row per device (endpoint + encryption keys +
--                    per-device secret for notification buttons) —
--                    multi-device by design; server-only, never synced
--
-- Account logos are never stored: they are name-matched against bundled
-- provider marks at render time. The drop below cleans up after a partial
-- run of an earlier draft of this migration that added the column.
--
-- Delivery: the daily cron fans due (bill × device) pairs into the
-- `bill_push` pgmq queue; a per-minute drain delivers via Web Push.
-- pgmq's visibility timeout makes concurrent drains safe and gives free
-- retries; read_ct dead-letters a message after five reads.
--
-- One manual step remains outside migrations: generate VAPID keys and set
-- the Edge Function secrets —
--   npx web-push generate-vapid-keys
--   supabase secrets set VAPID_PUBLIC_KEY=… VAPID_PRIVATE_KEY=… \
--     VAPID_SUBJECT="mailto:you@example.com"
-- The cron jobs below read the project url + service key from Vault; create
-- them once if missing:
--   select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
--   select vault.create_secret('<service-role-key>', 'service_key');

-- ─── account provider logos (never stored) ──────────────────────────────────

alter table public.accounts
  drop column if exists "icon";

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

-- drop-if-exists keeps the re-run safe if a previous attempt created the
-- trigger and failed later in the file (extensions, crons).
drop trigger if exists bills_set_modified on public.bills;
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

-- ─── Supabase Queues (pgmq): the reminder delivery queue ────────────────────
-- The daily fan-out queues one message per (bill × device); the per-minute
-- drain reads batches, delivers the pushes and deletes what is done. pgmq's
-- visibility timeout makes concurrent drains safe and gives free retries —
-- a message whose delivery fails comes back after VT and read_ct counts the
-- attempts, so dead messages dead-letter themselves.

create extension if not exists pgmq;

do $$
begin
  perform pgmq.create('bill_push');
exception
  when duplicate_object then null; -- queue already exists
end;
$$;

-- Thin wrappers so the service-role Edge Functions can work with the queue
-- through the Data API. Service-role only: anon/authenticated are revoked.
create or replace function public.send_push_messages(msgs jsonb[])
returns setof bigint
language sql
as $$
  select pgmq.send_batch('bill_push', msgs);
$$;

create or replace function public.read_push_queue(qty integer, vt integer)
returns setof pgmq.message_record
language sql
as $$
  select pgmq.read('bill_push', vt, qty);
$$;

create or replace function public.delete_push_messages(msg_ids bigint[])
returns setof bigint
language sql
as $$
  select pgmq.delete('bill_push', msg_ids);
$$;

revoke execute on function public.send_push_messages(jsonb[])
  from anon, authenticated, public;
revoke execute on function public.read_push_queue(integer, integer)
  from anon, authenticated, public;
revoke execute on function public.delete_push_messages(bigint[])
  from anon, authenticated, public;
-- The revokes above strip the default PUBLIC grant, which service_role
-- inherited too — grant it back explicitly so the Edge Functions work.
grant execute on function public.send_push_messages(jsonb[]) to service_role;
grant execute on function public.read_push_queue(integer, integer) to service_role;
grant execute on function public.delete_push_messages(bigint[]) to service_role;

-- ─── crons: daily fan-out + per-minute drain ────────────────────────────────
-- 03:00 UTC is 09:00 in Bangladesh (no DST). cron.schedule replaces any job
-- with the same name, so re-running this migration is safe. The drain runs
-- every minute: ~43K invocations/month, far inside the free quota, and its
-- wall-clock work is a small bounded batch.
--
-- Both extensions must exist for the jobs to work: pg_cron schedules, pg_net
-- makes the HTTP calls. Everything before this point is guarded or
-- idempotent, so a partial run (like the one that stopped here before the
-- extensions existed) re-runs cleanly.

create extension if not exists pg_cron;
create extension if not exists pg_net;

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
