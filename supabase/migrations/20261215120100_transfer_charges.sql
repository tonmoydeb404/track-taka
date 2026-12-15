-- Transfer charges: `feeForId` links a transfer's charge expense to its
-- transfer, so the two render as one unit in the UI.
--
-- Deploy BEFORE updating any client that writes charges. Accounts needing no
-- DDL here: the `type` column is unconstrained text, so the "person" value
-- (see the budget-plans..people commits) works without a migration.

alter table public.transactions
  add column if not exists "feeForId" text;
