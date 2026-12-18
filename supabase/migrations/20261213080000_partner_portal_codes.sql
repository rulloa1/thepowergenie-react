-- Partner portal sign-in: a partner asks for a six-digit code by email or text at
-- /partners/portal, then trades it for a signed session cookie set by the website
-- server. Partners never become Supabase auth users, so no hub policy can reach them.
--
-- Only the website server (service key) touches this table. Codes are stored as
-- SHA-256 hashes, expire after ten minutes and allow five wrong guesses.

create table if not exists public.hub_partner_login_codes (
  id          uuid primary key default gen_random_uuid(),
  partner_id  uuid not null references public.hub_partners (id) on delete cascade,
  code_hash   text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  channel     text not null check (channel in ('email', 'sms')),
  attempts    smallint not null default 0 check (attempts between 0 and 5),
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);

create index if not exists hub_partner_login_codes_partner_idx
  on public.hub_partner_login_codes (partner_id, created_at desc);

alter table public.hub_partner_login_codes enable row level security;
revoke all on public.hub_partner_login_codes from public, anon, authenticated;

-- Partner pages tag bookings with the slug; the portal counts them by it.
create index if not exists hub_appointments_referral_rep_idx
  on public.hub_appointments (lower(referral_rep));
create index if not exists hub_referral_qualifications_rep_idx
  on public.hub_referral_qualifications (lower(rep));

-- Partners may sign in with the phone they typed at sign-up, in any format.
alter table public.hub_partners
  add column if not exists phone_key text generated always as (
    case when char_length(regexp_replace(phone, '\D', '', 'g')) = 10
      then '1' || regexp_replace(phone, '\D', '', 'g')
      else regexp_replace(phone, '\D', '', 'g')
    end
  ) stored;
create index if not exists hub_partners_phone_key_idx on public.hub_partners (phone_key);

-- Private dashboard links (/partners/portal#key=...) work with no email or SMS provider.
-- The key is an HMAC of the partner id and this version, computed by the website server;
-- nothing secret is stored. Bump the version to cancel a partner's old link.
alter table public.hub_partners
  add column if not exists dashboard_key_version smallint not null default 1
    check (dashboard_key_version between 1 and 32000);

-- Checks a sign-in code and records the outcome in one locked step, so concurrent
-- requests cannot share a code or slip past the five-attempt limit.
create or replace function public.partner_claim_login_code(p_partner uuid, p_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.hub_partner_login_codes%rowtype;
begin
  select * into c
    from public.hub_partner_login_codes
   where partner_id = p_partner and used_at is null and expires_at > now()
   order by created_at desc
   limit 1
   for update;
  if not found or c.attempts >= 5 then
    return false;
  end if;
  if c.code_hash = p_hash then
    update public.hub_partner_login_codes set used_at = now() where id = c.id;
    return true;
  end if;
  update public.hub_partner_login_codes set attempts = attempts + 1 where id = c.id;
  return false;
end;
$$;

-- All-time totals for one partner's page, counted in the database so no row limit applies.
create or replace function public.partner_portal_stats(p_slug text)
returns table (consults bigint, upcoming_week bigint, qualified_homes bigint, credits_cents bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*) from public.hub_appointments a
      where lower(a.referral_rep) = lower(p_slug) and a.status <> 'cancelled'),
    (select count(*) from public.hub_appointments a
      where lower(a.referral_rep) = lower(p_slug) and a.status <> 'cancelled'
        and a.starts_at > now() and a.starts_at <= now() + interval '7 days'),
    (select count(*) from public.hub_referral_qualifications q where lower(q.rep) = lower(p_slug)),
    (select coalesce(sum(q.rep_credit_cents), 0) from public.hub_referral_qualifications q where lower(q.rep) = lower(p_slug));
$$;

revoke all on function public.partner_claim_login_code(uuid, text) from public, anon, authenticated;
revoke all on function public.partner_portal_stats(text) from public, anon, authenticated;
grant execute on function public.partner_claim_login_code(uuid, text) to service_role;
grant execute on function public.partner_portal_stats(text) to service_role;
