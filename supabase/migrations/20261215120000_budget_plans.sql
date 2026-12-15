-- Budgets become plans: a limit plus the month it starts, carrying forward
-- until a newer plan starts. The "__total__" category id holds the overall
-- monthly plan.
--
-- Deploy BEFORE updating any client: old clients push rows shaped for the
-- old schema, and the columns they need must already exist. New clients read
-- rows written by old clients through a pull modifier that translates the
-- old `month` shape, so a short mixed window stays consistent.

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
