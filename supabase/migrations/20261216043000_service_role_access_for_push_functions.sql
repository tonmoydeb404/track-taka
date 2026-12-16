-- Fix the service-role access the bill-reminder Edge Functions need:
--
-- 1. bills / push_subscriptions were granted to `authenticated` only; the
--    functions' service-role admin clients got "permission denied for table".
-- 2. The pgmq queue wrappers are SECURITY INVOKER, so RPC calls from the
--    service role died with "permission denied for schema pgmq". Make them
--    SECURITY DEFINER (they run as their owner, postgres, which owns pgmq);
--    execute stays restricted to service_role from 20261215120300.

grant select, insert, update, delete on public.bills to service_role;
grant select, insert, update, delete on public.push_subscriptions to service_role;

alter function public.send_push_messages(jsonb[]) security definer;
alter function public.read_push_queue(integer, integer) security definer;
alter function public.delete_push_messages(bigint[]) security definer;
