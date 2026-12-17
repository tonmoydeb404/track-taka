-- Bill settlement becomes rows: one per settled cycle.
--
-- This replaces the bills' "paidPeriods" jsonb array, which the RxDB
-- replication could never update: the plugin's optimistic-concurrency query
-- throws on array fields, so every bill UPDATE silently failed to sync and
-- reminders kept firing after a payment. Settlement rows also carry
-- "transactionId", so the bills screen can show which payment settled which
-- cycle without touching the transactions table.
--
-- The bills."paidPeriods" column stays for now: app versions still in the
-- wild write it on settle. New clients never populate it. Any non-empty
-- arrays are backfilled into settlements (in practice there are none — the
-- array never synced).

-- The settlements FK references bills(id); the table's primary key is
-- (user_id, id), so the id needs its own unique index to be referenceable.
create unique index if not exists bills_id_uidx on public.bills (id);

create table if not exists public.bill_settlements (
  id               text        not null,
  user_id          uuid        not null default auth.uid()
                               references auth.users (id) on delete cascade,
  "billId"         text        not null
                               references public.bills (id) on delete cascade,
  month            text        not null,
  skipped          boolean     not null default false,
  "transactionId"  text,
  "createdAt"      text        not null,
  "updatedAt"      text        not null,
  _deleted         boolean     not null default false,
  _modified        timestamptz not null default now(),
  primary key (user_id, id)
);

create trigger bill_settlements_set_modified
  before insert or update on public.bill_settlements
  for each row execute function public.set_row_modified();

alter table public.bill_settlements enable row level security;

drop policy if exists owner_full_access on public.bill_settlements;
create policy owner_full_access on public.bill_settlements
  for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select, insert, update, delete on public.bill_settlements to authenticated;

-- The reminder Edge Functions run as service_role (the cron's apikey); they
-- read settlements for the staleness checks and write them on the callback
-- path, so they need the same grant the bills table got earlier.
grant select, insert, update, delete on public.bill_settlements to service_role;

create index if not exists bill_settlements_pull_idx
  on public.bill_settlements (user_id, _modified, id);
create index if not exists bill_settlements_bill_idx
  on public.bill_settlements (user_id, "billId");

do $$
begin
  begin
    execute format(
      'alter publication supabase_realtime add table public.bill_settlements'
    );
  exception
    when duplicate_object then null;
    when undefined_object then null;
  end;
end;
$$;

-- Backfill: legacy array keys ('YYYY-MM:DD') become settlement rows. The
-- derived id matches the client's (billId|month), so devices converge on
-- the same row instead of duplicating it.
insert into public.bill_settlements
  (id, user_id, "billId", month, skipped, "transactionId", "createdAt", "updatedAt")
select
  b.id || '|' || split_part(p.key, ':', 1),
  b.user_id,
  b.id,
  split_part(p.key, ':', 1),
  false,
  null,
  b."updatedAt",
  b."updatedAt"
from public.bills b,
     lateral jsonb_array_elements_text(
       case when jsonb_typeof(b."paidPeriods") = 'array' then b."paidPeriods"
            else '[]'::jsonb end
     ) as p(key)
where jsonb_typeof(b."paidPeriods") = 'array'
  and jsonb_array_length(b."paidPeriods") > 0
on conflict (user_id, id) do nothing;
