-- The free plan's month counts from the day this email FIRST signed up, again (owner, 2026-11-16, taking back the
-- calendar month of 20261116000000: "it will be counting when the first day your user first signed in on our app").
-- His worry: people deleting the account and signing up again to get more. Signing out never changed anything (same
-- account); deleting and coming back kept the counts but started the month on the new account's sign-up day. Now the
-- first day is kept too: usage_by_email.first_seen (under the email's one-way fingerprint, as before), and the month
-- starts from the earlier of it and the account's own sign-up.

alter table public.usage_by_email add column if not exists first_seen timestamptz;

-- The day this person first signed up: this account's, or an earlier account's with the same email. Null: no account.
create or replace function public.first_sign_up(p_user uuid)
returns timestamptz
language sql
stable
security definer
set search_path = public, extensions
as $$
  select least(u.created_at, k.first_seen)
  from auth.users u
  left join public.usage_by_email k on k.email_hash = public.email_fingerprint(u.email)
  where u.id = p_user;
$$;
revoke all on function public.first_sign_up (uuid) from public, anon, authenticated;
grant execute on function public.first_sign_up (uuid) to service_role;

-- The start and end of a person's current month, counted from their first sign-up.
create or replace function public.usage_period(p_user uuid)
returns table (starts timestamptz, ends timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  with anchor as (
    select coalesce(public.first_sign_up(p_user), now()) as at
  ), months as (
    select at, (extract(year from age(now(), at)) * 12 + extract(month from age(now(), at)))::integer as n from anchor
  )
  select at + n * interval '1 month', at + (n + 1) * interval '1 month' from months;
$$;
revoke all on function public.usage_period (uuid) from public, anon, authenticated;
grant execute on function public.usage_period (uuid) to service_role;

-- Called by functions/account just before an account is deleted. Keeps, under the email's fingerprint, the first
-- sign-up day (always) and this month's counts (usage_by_email.month holds when this month ends). A month that has
-- ended gives way to the new one; within the same month the larger counts stay.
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
  end if;
  insert into public.usage_by_email (email_hash, messages, tasks, month, first_seen)
  values (public.email_fingerprint(e), used_messages, used_tasks, to_char(p.ends at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS'), public.first_sign_up(p_user))
  on conflict (email_hash) do update set
    messages = case when excluded.month > usage_by_email.month then excluded.messages else greatest(usage_by_email.messages, excluded.messages) end,
    tasks = case when excluded.month > usage_by_email.month then excluded.tasks else greatest(usage_by_email.tasks, excluded.tasks) end,
    month = greatest(usage_by_email.month, excluded.month),
    first_seen = least(usage_by_email.first_seen, excluded.first_seen),
    updated_at = now();
end;
$$;
revoke all on function public.remember_usage (uuid) from public, anon, authenticated;
grant execute on function public.remember_usage (uuid) to service_role;
