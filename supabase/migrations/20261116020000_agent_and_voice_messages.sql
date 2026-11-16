-- The free plan is 14 agent messages and 7 voice messages a month (owner, 2026-11-16: "agent messages are 14 a month
-- and voice messages are 7 a month. Voice messages are everything that have agent voice, and agent messages will be
-- like text, 3D, or anything like that"), in place of 30 messages and 10 agent messages. The month is still each
-- person's, from the day their email first signed up (20261116010000).
--
-- One thing the user says counts once: its reply, its sketch and its 3D model share its turn id, and the first of them
-- to reach the meter counts it; the others are free. A reply said aloud (and every teach-mode lesson, which always
-- speaks) is a voice message; everything else is an agent message: a typed reply, a sketch, a 3D model, a background
-- job. The voice route (functions/voice) speaks only for a turn counted as a voice message.
--
-- usage.tasks holds the agent messages (its old name kept), usage.voice the voice messages; usage.messages is no
-- longer counted.

alter table public.usage add column if not exists voice integer not null default 0;
alter table public.usage add column if not exists counted_turn text;
alter table public.usage add column if not exists voice_turn text;
alter table public.usage_by_email add column if not exists voice integer not null default 0;

-- One atomic step: is this allowed, and if it is, count it.
-- p_kind: 'message' (a typed reply) | 'sketch' (a sketch or 3D model that draws) | 'task' (a background job that starts
-- acting) | 'voice' (a reply said aloud) | 'follow' (more work for what was already counted) | 'peek' (count nothing).
drop function if exists public.meter(uuid, text, text);
create or replace function public.meter(p_user uuid, p_kind text, p_turn text default null)
returns table (allowed boolean, used_tasks integer, used_voice integer, resets_at timestamptz, used_messages integer)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  free_tasks constant integer := 14;
  free_voice constant integer := 7;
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
        update public.usage set messages = kept.messages, tasks = kept.tasks, voice = kept.voice where user_id = p_user;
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
  elsif p_kind = 'follow' then
    ok := r.follow_left > 0;
    if ok then
      update public.usage set follow_left = follow_left - 1, updated_at = now() where user_id = p_user returning * into r;
    end if;
  end if;

  return query select ok, r.tasks, r.voice, p.ends, r.messages;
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
  insert into public.usage_by_email (email_hash, messages, tasks, voice, month, first_seen)
  values (public.email_fingerprint(e), used_messages, used_tasks, used_voice, to_char(p.ends at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'), public.first_sign_up(p_user))
  on conflict (email_hash) do update set
    messages = case when excluded.month > usage_by_email.month then excluded.messages else greatest(usage_by_email.messages, excluded.messages) end,
    tasks = case when excluded.month > usage_by_email.month then excluded.tasks else greatest(usage_by_email.tasks, excluded.tasks) end,
    voice = case when excluded.month > usage_by_email.month then excluded.voice else greatest(usage_by_email.voice, excluded.voice) end,
    month = greatest(usage_by_email.month, excluded.month),
    first_seen = least(usage_by_email.first_seen, excluded.first_seen),
    updated_at = now();
end;
$$;
revoke all on function public.remember_usage (uuid) from public, anon, authenticated;
grant execute on function public.remember_usage (uuid) to service_role;
