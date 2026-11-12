-- How much of the free plan each person has used. Counted on the server, by the model route
-- (functions/model), never by the app: the app can only read its own row.
--
-- The free plan is 17 messages and 17 agent tasks, once (not per day). A message that also
-- draws is still one message. Everything else a message or a task needs from a model (the
-- drawing, the agent's later steps, tidying dictation) is "follow" work: free, but only so
-- much of it per message or task, so that nothing can be had without spending one.

create table if not exists public.usage (
  user_id uuid primary key references auth.users (id) on delete cascade,
  messages integer not null default 0,
  tasks integer not null default 0,
  follow_left integer not null default 30,
  updated_at timestamptz not null default now()
);

alter table public.usage enable row level security;

drop policy if exists "people read their own usage" on public.usage;
create policy "people read their own usage" on public.usage for select using (auth.uid() = user_id);

-- One atomic step: is this allowed, and if it is, count it.
-- p_kind: 'message' | 'task' | 'follow' | 'peek' (count nothing, just report).
create or replace function public.meter(p_user uuid, p_kind text)
returns table (allowed boolean, used_messages integer, used_tasks integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  free_messages constant integer := 17;
  free_tasks constant integer := 17;
  follow_per_spend constant integer := 30;
  r public.usage;
  ok boolean := true;
begin
  insert into public.usage (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into r from public.usage where user_id = p_user for update;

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

  return query select ok, r.messages, r.tasks;
end;
$$;

revoke all on function public.meter (uuid, text) from public, anon, authenticated;
grant execute on function public.meter (uuid, text) to service_role;
