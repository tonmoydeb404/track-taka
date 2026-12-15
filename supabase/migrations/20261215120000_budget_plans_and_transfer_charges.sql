-- Budget plans, transfer charges and person accounts.
--
-- Deploy BEFORE updating any client: old clients push rows shaped for the
-- old schema, and the columns they need must already exist. New clients
-- read rows written by old clients through a pull modifier that translates
-- the old budget shape, so a short mixed window stays consistent.
--
-- 1. budgets: `month` (one row per month) became `effectiveFrom` (a limit
--    that carries forward until a newer plan starts). The composite id
--    trigger follows the rename. The "__total__" category id holds the
--    overall monthly plan.
-- 2. transactions: `feeForId` links a transfer's charge expense to its
--    transfer.
-- 3. accounts: `type` gains the value "person" (a receivable). The column is
--    unconstrained text, so no DDL is needed here.

-- ─── budgets → plans ─────────────────────────────────────────────────────────

alter table public.budgets
  rename column "month" to "effectiveFrom";

create or replace function public.set_budget_id()
returns trigger
language plpgsql
as $$
begin
  -- RxDB derives the budget primary key from categoryId|effectiveFrom (see
  -- src/lib/db/schemas.ts). The client never sends it, so the trigger fills it.
  new.id := new."categoryId" || '|' || new."effectiveFrom";
  return new;
end;
$$;

-- ─── transfer charges ────────────────────────────────────────────────────────

alter table public.transactions
  add column if not exists "feeForId" text;
