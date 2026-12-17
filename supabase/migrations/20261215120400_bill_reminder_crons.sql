-- Completes the bill reminder pipeline: enables the extensions the previous
-- migration needed, schedules the crons, and finishes everything that lives
-- after the point where that migration halted (realtime for bills, RLS and
-- grants). Also cleans up the provider-logo column that the earlier draft
-- added before logos moved to name-matching.
--
-- Fully idempotent — safe to run whether or not the previous migration's
-- statements persisted. If `supabase db push` refuses because it recorded
-- 20261215120300 as applied, mark it reverted first:
--   supabase migration repair --status reverted 20261215120300
--
-- Secrets (once): supabase secrets set VAPID_PUBLIC_KEY=… VAPID_PRIVATE_KEY=…
-- and the Vault entries project_url / service_key that the crons read.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Re-assert the bills trigger: it exists if the earlier run persisted past
-- the tables, and is created fresh if that run rolled back.
drop trigger if exists bills_set_modified on public.bills;
create trigger bills_set_modified
  before insert or update on public.bills
  for each row execute function public.set_row_modified();

-- The queue wrappers were revoked from PUBLIC by the earlier migration;
-- grant the service role back explicitly so the Edge Functions can call them.
grant execute on function public.send_push_messages(jsonb[]) to service_role;
grant execute on function public.read_push_queue(integer, integer) to service_role;
grant execute on function public.delete_push_messages(bigint[]) to service_role;

-- Provider logos are name-matched at render time, never stored.
alter table public.accounts
  drop column if exists "icon";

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
    body := '{}'::jsonb,
    -- The default 5s once died on a DNS lookup alone; the whole day's alarm
    -- hangs on this one call, so give the TLS+DNS path room.
    timeout_milliseconds := 15000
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
    body := '{}'::jsonb,
    timeout_milliseconds := 15000
  ) as request_id;
  $$
);
