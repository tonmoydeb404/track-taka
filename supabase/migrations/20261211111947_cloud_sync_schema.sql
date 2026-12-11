-- Track Taka cloud schema (Supabase / Postgres)
--
-- One table per RxDB collection. The row shape is a contract with the RxDB
-- replication-supabase plugin (rxdb@17.6.0):
--
--   * Document fields are stored under their exact camelCase names, so rows
--     round-trip without any field mapping. Quotes matter in Postgres.
--   * `_modified` (timestamptz) orders the replication pull and its
--     checkpoints. The plugin never sends it: the trigger below sets it
--     server-side on every write.
--   * `_deleted` (boolean) carries RxDB soft deletes. Rows are tombstoned,
--     never hard-deleted, so realtime DELETE events can be ignored.
--   * `user_id` scopes every row to one Google account. It defaults to
--     auth.uid() so clients never send it, and RLS enforces it on reads and
--     writes.
--   * Primary key is (user_id, id): RxDB ids are UUIDs except the single
--     settings document ("main"), which must be unique per user.
--
-- Money is integer paisa and can reach 1e12, beyond int4 range -> bigint.
-- Date/createdAt/updatedAt stay text so the client's ISO strings come back
-- byte-identical (a mismatched format would cause endless fake conflicts).

-- ─── Helper functions ────────────────────────────────────────────────────────

create or replace function public.set_row_modified()
returns trigger
language plpgsql
as $$
begin
  new._modified := now();
  return new;
end;
$$;

-- RxDB derives the budget primary key from categoryId|month (see
-- src/lib/db/schemas.ts). The client never sends it, so the trigger fills it.
create or replace function public.set_budget_id()
returns trigger
language plpgsql
as $$
begin
  new.id := new."categoryId" || '|' || new.month;
  return new;
end;
$$;

-- ─── Tables ──────────────────────────────────────────────────────────────────

create table if not exists public.accounts (
  id               text        not null,
  user_id          uuid        not null default auth.uid()
                               references auth.users (id) on delete cascade,
  name             text        not null,
  type             text        not null,
  color            text        not null,
  "openingBalance" bigint      not null,
  archived         boolean     not null,
  "createdAt"      text        not null,
  "updatedAt"      text        not null,
  _deleted         boolean     not null default false,
  _modified        timestamptz not null default now(),
  primary key (user_id, id)
);

create trigger accounts_set_modified
  before insert or update on public.accounts
  for each row execute function public.set_row_modified();

create table if not exists public.transactions (
  id             text        not null,
  user_id        uuid        not null default auth.uid()
                             references auth.users (id) on delete cascade,
  type           text        not null,
  amount         bigint      not null,
  "categoryId"   text,
  "accountId"    text        not null,
  "toAccountId"  text,
  description    text        not null,
  "date"         text        not null,
  "createdAt"    text        not null,
  "updatedAt"    text        not null,
  _deleted       boolean     not null default false,
  _modified      timestamptz not null default now(),
  primary key (user_id, id)
);

create trigger transactions_set_modified
  before insert or update on public.transactions
  for each row execute function public.set_row_modified();

create table if not exists public.budgets (
  id            text        not null,
  user_id       uuid        not null default auth.uid()
                            references auth.users (id) on delete cascade,
  "categoryId"  text        not null,
  month         text        not null,
  "limit"       bigint      not null,
  "updatedAt"   text        not null,
  _deleted      boolean     not null default false,
  _modified     timestamptz not null default now(),
  primary key (user_id, id)
);

create trigger budgets_set_modified
  before insert or update on public.budgets
  for each row execute function public.set_row_modified();

create trigger budgets_set_id
  before insert or update on public.budgets
  for each row execute function public.set_budget_id();

create table if not exists public.notes (
  id          text        not null,
  user_id     uuid        not null default auth.uid()
                          references auth.users (id) on delete cascade,
  note        text        not null,
  amount      text        not null default '',
  "createdAt" text        not null,
  "updatedAt" text        not null,
  _deleted    boolean     not null default false,
  _modified   timestamptz not null default now(),
  primary key (user_id, id)
);

create trigger notes_set_modified
  before insert or update on public.notes
  for each row execute function public.set_row_modified();

create table if not exists public.settings (
  id             text        not null,
  user_id        uuid        not null default auth.uid()
                             references auth.users (id) on delete cascade,
  "dateFormat"   text        not null,
  "weekStart"    text        not null,
  theme          text        not null,
  "lastBackupAt" text,
  "onboardedAt"  text,
  "schemaVersion" integer    not null,
  "updatedAt"    text        not null,
  _deleted       boolean     not null default false,
  _modified      timestamptz not null default now(),
  primary key (user_id, id)
);

create trigger settings_set_modified
  before insert or update on public.settings
  for each row execute function public.set_row_modified();

-- ─── Row level security ──────────────────────────────────────────────────────

do $$
declare
  t text;
begin
  foreach t in array array['accounts', 'transactions', 'budgets', 'notes', 'settings']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'drop policy if exists owner_full_access on public.%I', t
    );
    execute format(
      'create policy owner_full_access on public.%I
         for all
         using (user_id = auth.uid())
         with check (user_id = auth.uid())',
      t
    );
    execute format(
      'grant select, insert, update, delete on public.%I to authenticated',
      t
    );
  end loop;
end;
$$;

-- ─── Pull index + realtime ───────────────────────────────────────────────────

-- The replication pull orders by _modified with an id tie-breaker, always
-- scoped to the caller's rows by RLS.
create index if not exists accounts_pull_idx on public.accounts (user_id, _modified, id);
create index if not exists transactions_pull_idx on public.transactions (user_id, _modified, id);
create index if not exists budgets_pull_idx on public.budgets (user_id, _modified, id);
create index if not exists notes_pull_idx on public.notes (user_id, _modified, id);
create index if not exists settings_pull_idx on public.settings (user_id, _modified, id);

-- Realtime pushes remote changes to open clients. Adding a table twice
-- raises; skip those.
do $$
declare
  t text;
begin
  foreach t in array array['accounts', 'transactions', 'budgets', 'notes', 'settings']
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
  end loop;
end;
$$;
