-- What an email address has used of this month's free plan outlives the account (owner, 2026-11-13): deleting the
-- account and signing in again with the same email continues from what was left, it does not start a new plan.
--
-- Only a one-way fingerprint of the email is kept (SHA-256 of it, with a fixed prefix), never the email itself,
-- with the month and the two counts. Nothing else about a deleted account is kept. The rows are reachable only
-- by the server (row level security on, and no policy for anyone).

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.usage_by_email (
  email_hash text primary key,
  messages integer not null default 0,
  tasks integer not null default 0,
  month text not null,
  updated_at timestamptz not null default now()
);
alter table public.usage_by_email enable row level security;

create or replace function public.email_fingerprint(p_email text)
returns text
language sql
immutable
set search_path = public, extensions
as $$
  select encode(extensions.digest('asklaava-usage:' || lower(trim(p_email)), 'sha256'), 'hex')
$$;
revoke all on function public.email_fingerprint (text) from public, anon, authenticated;
grant execute on function public.email_fingerprint (text) to service_role;

-- Called by functions/account just before an account is deleted: keeps this month's counts under the email's
-- fingerprint (the larger, if the same email was deleted before this month).
create or replace function public.remember_usage(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  this_month constant text := to_char(now() at time zone 'utc', 'YYYY-MM');
  e text;
  r public.usage;
begin
  select email into e from auth.users where id = p_user;
  if e is null then
    return;
  end if;
  select * into r from public.usage where user_id = p_user;
  if not found or r.month <> this_month then
    return;
  end if;
  insert into public.usage_by_email (email_hash, messages, tasks, month)
  values (public.email_fingerprint(e), r.messages, r.tasks, this_month)
  on conflict (email_hash) do update set
    messages = case when usage_by_email.month = excluded.month then greatest(usage_by_email.messages, excluded.messages) else excluded.messages end,
    tasks = case when usage_by_email.month = excluded.month then greatest(usage_by_email.tasks, excluded.tasks) else excluded.tasks end,
    month = excluded.month,
    updated_at = now();
end;
$$;
revoke all on function public.remember_usage (uuid) from public, anon, authenticated;
grant execute on function public.remember_usage (uuid) to service_role;

-- The meter, as before, except that a person's first count picks up what their email already used this month.
create or replace function public.meter(p_user uuid, p_kind text)
returns table (allowed boolean, used_messages integer, used_tasks integer, resets_at timestamptz)
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  free_messages constant integer := 17;
  free_tasks constant integer := 17;
  follow_per_spend constant integer := 30;
  this_month constant text := to_char(now() at time zone 'utc', 'YYYY-MM');
  r public.usage;
  kept public.usage_by_email;
  e text;
  ok boolean := true;
begin
  insert into public.usage (user_id) values (p_user) on conflict (user_id) do nothing;
  -- A new row: this person was never counted under this account. Their email may have been, this month.
  if found then
    select email into e from auth.users where id = p_user;
    if e is not null then
      select * into kept from public.usage_by_email where email_hash = public.email_fingerprint(e) and month = this_month;
      if found then
        update public.usage set messages = kept.messages, tasks = kept.tasks, month = this_month, updated_at = now() where user_id = p_user;
      end if;
    end if;
  end if;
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
