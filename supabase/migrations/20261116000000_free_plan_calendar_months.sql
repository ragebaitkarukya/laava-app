-- The free plan's month is the calendar month again, the same for everyone: it starts on the 1st at 00:00 UTC
-- (owner, 2026-11-16: "It doesn't matter when the user first signed in… It will carry like a normal month").
-- Only the period changes: meter() and remember_usage() take their dates from usage_period(), so they follow.
-- usage.month keeps its 'YYYY-MM-DD HH24:MI:SS' form; rows holding a sign-up date start afresh once, on their next count.

create or replace function public.usage_period(p_user uuid)
returns table (starts timestamptz, ends timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select m at time zone 'utc', (m + interval '1 month') at time zone 'utc'
  from (select date_trunc('month', now() at time zone 'utc') as m) as this_month;
$$;
revoke all on function public.usage_period (uuid) from public, anon, authenticated;
grant execute on function public.usage_period (uuid) to service_role;
