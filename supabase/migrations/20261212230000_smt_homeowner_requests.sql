-- Smart Meter Texas requests that do not come from a booking.
-- Homeowners can share usage from /usage, and the back office can save an
-- agreement it sent for a lead with no booked call.
-- Safe to run more than once, after 20261022160000_smt.sql.

alter table public.smt_authorizations
  alter column appointment_id drop not null;

alter table public.smt_authorizations
  add column if not exists source text not null default 'booking';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'smt_authorizations_source_check'
  ) then
    alter table public.smt_authorizations
      add constraint smt_authorizations_source_check
      check (source in ('booking', 'homeowner', 'hub'));
  end if;
end $$;

-- SHA-256 of the private link the homeowner keeps to check approval and see usage.
-- The link itself is never stored.
alter table public.smt_authorizations
  add column if not exists status_token_hash text;

create unique index if not exists smt_authorizations_status_token_idx
  on public.smt_authorizations (status_token_hash)
  where status_token_hash is not null;

create index if not exists smt_authorizations_esi_id_idx
  on public.smt_authorizations (esi_id, created_at desc);

comment on table public.smt_authorizations is
  'Customer consent to share Smart Meter Texas usage, from a booking, the /usage page, or the back office. Customers cannot read this table.';
