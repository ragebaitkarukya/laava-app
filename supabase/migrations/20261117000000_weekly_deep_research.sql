-- Deep research: one in any seven days (owner, 2026-11-17: it uses many requests of the free keys). Every model call
-- of one research run carries the same id (x-laava-turn) with x-laava-kind: research; the first call of a new run is
-- the week's research, the rest of that run is free. When it was last started is kept through deleting the account.
--
-- Also: a job's follow-up requests per counted Ask go from 30 to 60. A deep research ran out of them after about two
-- minutes and was refused as if the month's Asks were used up (owner, 2026-11-17, with 8 of 14 used).

alter table public.usage add column if not exists research_at timestamptz;
alter table public.usage add column if not exists research_turn text;
alter table public.usage add column if not exists research_calls integer not null default 0;
alter table public.usage_by_email add column if not exists research_at timestamptz;

-- p_kind 'research' added: a call of a deep research run (p_turn is the run's id).
drop function if exists public.meter(uuid, text, text);
create or replace function public.meter(p_user uuid, p_kind text, p_turn text default null)
returns table (allowed boolean, used_tasks integer, used_voice integer, resets_at timestamptz, used_messages integer, research_at timestamptz)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  free_tasks constant integer := 14;
  free_voice constant integer := 7;
  follow_per_spend constant integer := 60;
  research_calls_max constant integer := 160;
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
        update public.usage set messages = kept.messages, tasks = kept.tasks, voice = kept.voice where user_id = p_user;
      end if;
      -- This week's deep research is kept through deleting the account, whatever month it is.
      if kept.research_at is not null then
        update public.usage set research_at = kept.research_at where user_id = p_user;
      end if;
    end if;
  end if;
  select * into r from public.usage where user_id = p_user for update;

  -- A new month: everything starts again.
  if r.month <> this_month then
    update public.usage
      set messages = 0, tasks = 0, voice = 0, follow_left = follow_per_spend, month = this_month,
          message_turn = null, sketch_turn = null, counted_turn = null, voice_turn = null, updated_at = now()
      where user_id = p_user returning * into r;
  end if;

  if p_kind in ('message', 'sketch', 'voice') and p_turn is not null and r.counted_turn = p_turn then
    -- This turn is counted already (its reply, its sketch or its 3D model came first): free, with room to work.
    update public.usage set follow_left = follow_per_spend, updated_at = now() where user_id = p_user returning * into r;
    -- Asked as voice, it may be spoken only if it was counted as a voice message.
    ok := p_kind <> 'voice' or r.voice_turn = p_turn;
  elsif p_kind = 'voice' then
    ok := r.voice < free_voice;
    if ok then
      update public.usage set voice = voice + 1, counted_turn = coalesce(p_turn, counted_turn), voice_turn = p_turn, follow_left = follow_per_spend, updated_at = now() where user_id = p_user returning * into r;
    end if;
  elsif p_kind in ('message', 'sketch', 'task') then
    ok := r.tasks < free_tasks;
    if ok then
      update public.usage set tasks = tasks + 1, counted_turn = coalesce(p_turn, counted_turn), follow_left = follow_per_spend, updated_at = now() where user_id = p_user returning * into r;
    end if;
  elsif p_kind = 'research' then
    if p_turn is not null and r.research_turn = p_turn then
      -- More of the deep research already counted: free, up to a ceiling no real run comes near.
      ok := r.research_calls < research_calls_max;
      if ok then
        update public.usage set research_calls = research_calls + 1, updated_at = now() where user_id = p_user returning * into r;
      end if;
    else
      -- A new deep research: one in any seven days (owner, 2026-11-17).
      ok := p_turn is not null and (r.research_at is null or r.research_at <= now() - interval '7 days');
      if ok then
        update public.usage set research_at = now(), research_turn = p_turn, research_calls = 1, updated_at = now() where user_id = p_user returning * into r;
      end if;
    end if;
  elsif p_kind = 'follow' then
    ok := r.follow_left > 0;
    if ok then
      update public.usage set follow_left = follow_left - 1, updated_at = now() where user_id = p_user returning * into r;
    end if;
  end if;

  return query select ok, r.tasks, r.voice, p.ends, r.messages, r.research_at;
end;
$$;
revoke all on function public.meter (uuid, text, text) from public, anon, authenticated;
grant execute on function public.meter (uuid, text, text) to service_role;

-- Kept for a deleted account (as in 20261116010000), now with its voice messages too.
create or replace function public.remember_usage(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  e text;
  p record;
  this_month text;
  r public.usage;
  used_messages integer := 0;
  used_tasks integer := 0;
  used_voice integer := 0;
  research timestamptz;
begin
  select email into e from auth.users where id = p_user;
  if e is null then
    return;
  end if;
  select * into p from public.usage_period(p_user);
  this_month := to_char(p.starts at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS');
  select * into r from public.usage where user_id = p_user;
  if found and r.month = this_month then
    used_messages := r.messages;
    used_tasks := r.tasks;
    used_voice := r.voice;
  end if;
  research := r.research_at;
  insert into public.usage_by_email (email_hash, messages, tasks, voice, research_at, month, first_seen)
  values (public.email_fingerprint(e), used_messages, used_tasks, used_voice, research, to_char(p.ends at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'), public.first_sign_up(p_user))
  on conflict (email_hash) do update set
    messages = case when excluded.month > usage_by_email.month then excluded.messages else greatest(usage_by_email.messages, excluded.messages) end,
    tasks = case when excluded.month > usage_by_email.month then excluded.tasks else greatest(usage_by_email.tasks, excluded.tasks) end,
    voice = case when excluded.month > usage_by_email.month then excluded.voice else greatest(usage_by_email.voice, excluded.voice) end,
    research_at = greatest(usage_by_email.research_at, excluded.research_at),
    month = greatest(usage_by_email.month, excluded.month),
    first_seen = least(usage_by_email.first_seen, excluded.first_seen),
    updated_at = now();
end;
$$;
revoke all on function public.remember_usage (uuid) from public, anon, authenticated;
grant execute on function public.remember_usage (uuid) to service_role;
