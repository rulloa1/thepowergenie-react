-- Smart Meter Texas: homeowner self-serve requests from /usage.
-- Safe to run more than once, after 20261022160000_smt.sql.
--
-- A homeowner can ask for their own usage without booking a call, so a
-- request no longer needs an appointment. The browser never reads these
-- tables. It holds a random status token, and the server keeps only its
-- SHA-256 hash here.

alter table public.smt_authorizations
  alter column appointment_id drop not null;

alter table public.smt_authorizations
  add column if not exists source text not null default 'booking';

alter table public.smt_authorizations
  drop constraint if exists smt_authorizations_source_check;

alter table public.smt_authorizations
  add constraint smt_authorizations_source_check
  check (source in ('booking', 'homeowner', 'hub'));

alter table public.smt_authorizations
  add column if not exists status_token_hash text;

alter table public.smt_authorizations
  add column if not exists monthly_synced_at timestamptz;

create unique index if not exists smt_authorizations_status_token_hash_idx
  on public.smt_authorizations (status_token_hash)
  where status_token_hash is not null;

create index if not exists smt_authorizations_esi_id_idx
  on public.smt_authorizations (esi_id, created_at desc);

create index if not exists smt_usage_monthly_authorization_idx
  on public.smt_usage_monthly (authorization_id, period_start desc);

comment on column public.smt_authorizations.source is
  'Where the request came from: booking (/book), homeowner (/usage), or hub (dashboard lookup).';
comment on column public.smt_authorizations.status_token_hash is
  'SHA-256 of the random token the homeowner''s browser uses to check status on /usage. The token itself is never stored.';
comment on column public.smt_authorizations.monthly_synced_at is
  'When 12 months of monthly usage was last pulled from Smart Meter Texas for this request.';
