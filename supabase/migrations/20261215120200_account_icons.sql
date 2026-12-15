-- Account provider icons: `icon` holds a PROVIDER_ICONS id ("bkash",
-- "dutch-bangla-bank", …), null = the generic type icon.
--
-- Deploy BEFORE updating any client. The client also defaults missing icons
-- to null on pull, so a short mixed window stays consistent either way.

alter table public.accounts
  add column if not exists "icon" text;
