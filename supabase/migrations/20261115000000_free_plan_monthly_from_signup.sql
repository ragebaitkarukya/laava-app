-- The free plan is 30 messages and 10 agent messages a month, each person's month starting on the day they signed
-- up (owner, 2026-11-15: "30 text messages and 10 agent messages per month, calculated as per the day of sign-in").
-- usage.month now holds the start of that person's current month (YYYY-MM-DD HH24:MI:SS, UTC); rows still holding
-- a calendar month ('YYYY-MM') start afresh on their next count.
--
-- Also put back what 20261114000000 left out when it rewrote the meter: a new account picks up what its email had
-- already used, so deleting the account and signing up again does not give a fresh allowance.

-- The start and end of a person's current month, counted from when they signed up.
create or replace function public.usage_period(p_user uuid)
returns table (starts timestamptz, ends timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  with anchor as (
    select coalesce((select created_at from auth.users where id = p_user), now()) as at
  ), months as (
    select at, (extract(year from age(now(), at)) * 12 + extract(month from age(now(), at)))::integer as n from anchor
  )
  select at + n * interval '1 month', at + (n + 1) * interval '1 month' from months;
$$;
revoke all on function public.usage_period (uuid) from public, anon, authenticated;
grant execute on function public.usage_period (uuid) to service_role;

-- Kept for a deleted account: the counts and when that month ends (usage_by_email.month holds the end).
create or replace function public.remember_usage(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  p record;
  e text;
  r public.usage;
begin
  select email into e from auth.users where id = p_user;
  if e is null then
    return;
  end if;
  select * into p from public.usage_period(p_user);
  select * into r from public.usage where user_id = p_user;
  if not found or r.month <> to_char(p.starts at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') then
    return;
  end if;
  insert into public.usage_by_email (email_hash, messages, tasks, month)
  values (public.email_fingerprint(e), r.messages, r.tasks, to_char(p.ends at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'))
  on conflict (email_hash) do update set
    messages = greatest(usage_by_email.messages, excluded.messages),
    tasks = greatest(usage_by_email.tasks, excluded.tasks),
    month = greatest(usage_by_email.month, excluded.month),
    updated_at = now();
end;
$$;
revoke all on function public.remember_usage (uuid) from public, anon, authenticated;
grant execute on function public.remember_usage (uuid) to service_role;

-- One atomic step: is this allowed, and if it is, count it.
-- p_kind: 'message' | 'task' | 'sketch' | 'follow' | 'peek' (count nothing, just report).
create or replace function public.meter(p_user uuid, p_kind text, p_turn text default null)
returns table (allowed boolean, used_messages integer, used_tasks integer, resets_at timestamptz)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  free_messages constant integer := 30;
  free_tasks constant integer := 10;
  follow_per_spend constant integer := 30;
  p record;
  this_month text;
  r public.usage;
  kept public.usage_by_email;
  e text;
  ok boolean := true;
begin
  select * into p from public.usage_period(p_user);
  this_month := to_char(p.starts at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS');

  insert into public.usage (user_id, month) values (p_user, this_month) on conflict (user_id) do nothing;
  -- A new row: this person was never counted under this account. Their email may have been, in a month not over.
  if found then
    select email into e from auth.users where id = p_user;
    if e is not null then
      select * into kept from public.usage_by_email where email_hash = public.email_fingerprint(e);
      if found and kept.month ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2} ' and kept.month > to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS') then
        update public.usage set messages = kept.messages, tasks = kept.tasks where user_id = p_user;
      end if;
    end if;
  end if;
  select * into r from public.usage where user_id = p_user for update;

  -- A new month (or a row from before months were counted from sign-up): everything starts again.
  if r.month <> this_month then
    update public.usage set messages = 0, tasks = 0, follow_left = follow_per_spend, month = this_month, message_turn = null, sketch_turn = null, updated_at = now() where user_id = p_user returning * into r;
  end if;

  if p_kind = 'message' then
    if p_turn is not null and r.sketch_turn = p_turn then
      -- This turn was drawn, and the sketch has already taken an agent message for it.
      update public.usage set follow_left = follow_per_spend, updated_at = now() where user_id = p_user returning * into r;
    else
      ok := r.messages < free_messages;
      if ok then
        update public.usage set messages = messages + 1, message_turn = p_turn, follow_left = follow_per_spend, updated_at = now() where user_id = p_user returning * into r;
      end if;
    end if;
  elsif p_kind = 'sketch' then
    if p_turn is not null and r.sketch_turn = p_turn then
      -- Already counted: the same sketch on another model.
      ok := true;
    else
      ok := r.tasks < free_tasks;
      if ok then
        update public.usage
          set tasks = tasks + 1,
              messages = case when p_turn is not null and message_turn = p_turn then greatest(messages - 1, 0) else messages end,
              message_turn = case when p_turn is not null and message_turn = p_turn then null else message_turn end,
              sketch_turn = p_turn,
              follow_left = follow_per_spend,
              updated_at = now()
          where user_id = p_user returning * into r;
      end if;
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

  return query select ok, r.messages, r.tasks, p.ends;
end;
$$;

revoke all on function public.meter (uuid, text, text) from public, anon, authenticated;
grant execute on function public.meter (uuid, text, text) to service_role;
