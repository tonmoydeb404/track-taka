-- Bills fall due on a single day of the month. The old "dueDays" jsonb
-- array becomes the integer "dueDay" — the same cut as the client's RxDB
-- v0 → v1 migration (database.ts) — so the 1:1 sync keeps working.
--
-- Deploy BEFORE releasing the client update that writes "dueDay", and
-- redeploy the bill-reminders function (it now selects "dueDay") after
-- this runs.

alter table public.bills add column if not exists "dueDay" integer;

-- First day of the old array.
update public.bills
set "dueDay" = ("dueDays" ->> 0)::int
where "dueDay" is null;

alter table public.bills
  alter column "dueDay" set not null,
  alter column "dueDay" set default 1;

alter table public.bills drop constraint if exists bills_due_day_range;
alter table public.bills
  add constraint bills_due_day_range check ("dueDay" between 1 and 31);

alter table public.bills drop column if exists "dueDays";
