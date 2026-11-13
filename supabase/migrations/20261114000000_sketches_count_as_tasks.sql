-- A SlipPad sketch costs one agent task, and the message it answered then costs nothing (owner, 2026-11-14:
-- "generating sketches will be counted in agent messages"; a reply that only marks the screen is a message).
--
-- The app sends one id per turn (what the user said) with the chat reply and with its sketch; this keeps, per
-- user, the turn whose reply was last counted as a message and the turn last counted as a sketch, so a turn is
-- one task when it is drawn and one message when it is not, whichever of the two requests comes first, and a
-- sketch tried again on another model (the same turn) is not counted twice.
--
-- Backward compatible: meter(p_user, p_kind) as the router before this one calls it still works (p_turn null).

alter table public.usage add column if not exists message_turn text;
alter table public.usage add column if not exists sketch_turn text;

drop function if exists public.meter (uuid, text);

-- One atomic step: is this allowed, and if it is, count it.
-- p_kind: 'message' | 'task' | 'sketch' | 'follow' | 'peek' (count nothing, just report).
create function public.meter(p_user uuid, p_kind text, p_turn text default null)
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
    update public.usage set messages = 0, tasks = 0, follow_left = follow_per_spend, month = this_month, message_turn = null, sketch_turn = null, updated_at = now() where user_id = p_user returning * into r;
  end if;

  if p_kind = 'message' then
    if p_turn is not null and r.sketch_turn = p_turn then
      -- This turn was drawn, and the sketch has already taken a task for it.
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

  return query select ok, r.messages, r.tasks, (date_trunc('month', now() at time zone 'utc') + interval '1 month') at time zone 'utc';
end;
$$;

revoke all on function public.meter (uuid, text, text) from public, anon, authenticated;
grant execute on function public.meter (uuid, text, text) to service_role;
