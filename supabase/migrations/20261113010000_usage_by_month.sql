-- The free plan is per calendar month (UTC): 17 messages and 17 agent tasks, starting again on the 1st.
-- (The first version counted once for ever; the owner asked for "left per month", 2026-11-13.)

alter table public.usage add column if not exists month text not null default to_char(now() at time zone 'utc', 'YYYY-MM');

drop function if exists public.meter (uuid, text);

-- One atomic step: is this allowed, and if it is, count it.
-- p_kind: 'message' | 'task' | 'follow' | 'peek' (count nothing, just report).
create function public.meter(p_user uuid, p_kind text)
returns table (allowed boolean, used_messages integer, used_tasks integer, resets_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  free_messages constant integer := 17;
  free_tasks constant integer := 17;
  follow_per_spend constant integer := 30;
  this_month constant text := to_char(now() at time zone 'utc', 'YYYY-MM');
  r public.usage;
  ok boolean := true;
begin
  insert into public.usage (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into r from public.usage where user_id = p_user for update;

  -- A new month: everything starts again.
  if r.month <> this_month then
    update public.usage set messages = 0, tasks = 0, follow_left = follow_per_spend, month = this_month, updated_at = now() where user_id = p_user returning * into r;
  end if;

  if p_kind = 'message' then
    ok := r.messages < free_messages;
    if ok then
      update public.usage set messages = messages + 1, follow_left = follow_per_spend, updated_at = now() where user_id = p_user returning * into r;
    end if;
  elsif p_kind = 'task' then
    ok := r.tasks < free_tasks;
    if ok then
      update public.usage set tasks = tasks + 1, follow_left = follow_per_spend, updated_at = now() where user_id = p_user returning * into r;
    end if;
  elsif p_kind = 'follow' then
    ok := r.follow_left > 0;
    if ok then
      update public.usage set follow_left = follow_left - 1, updated_at = now() where user_id = p_user returning * into r;
    end if;
  end if;

  return query select ok, r.messages, r.tasks, (date_trunc('month', now() at time zone 'utc') + interval '1 month') at time zone 'utc';
end;
$$;

revoke all on function public.meter (uuid, text) from public, anon, authenticated;
grant execute on function public.meter (uuid, text) to service_role;
