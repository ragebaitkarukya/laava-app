-- Provider keys whose allowance for the day is spent, shared by every copy of the model route (functions/model),
-- so a copy started fresh does not try them again until the allowance comes back. A key is named by a short
-- fingerprint of it with the model ("3fa1c0d29b7e4410:gemini-3.6-flash"), never by the key itself.
create table if not exists public.key_rest (
  id text primary key,
  until timestamptz not null
);
alter table public.key_rest enable row level security;
-- No policies: only the service role (the route) reads and writes it.
revoke all on public.key_rest from anon, authenticated;
