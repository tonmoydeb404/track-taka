-- Device labels for push subscriptions.
--
-- Settings → Notifications lists every device that receives bill reminders.
-- Two columns:
--
--   device_name  auto label captured client-side at enable time and
--                refreshed whenever the client re-syncs its subscription
--                keys ("Chrome · Pixel 8" via client hints, "Safari · iPhone"
--                from the user agent). '' renders as "Device".
--   nickname     user-set, optional — shown instead of the auto label, so
--                two same-browser same-platform devices ("Chrome · Windows
--                11" twice) can be told apart. Never touched by the client's
--                automatic refresh.
--
-- Fully idempotent — safe to re-run whether or not either column landed.
-- (Recovered verbatim from the applied remote migration; the file was
-- missing from the repo after an out-of-band apply.)

alter table public.push_subscriptions
  add column if not exists device_name text not null default '';

alter table public.push_subscriptions
  add column if not exists nickname text;
