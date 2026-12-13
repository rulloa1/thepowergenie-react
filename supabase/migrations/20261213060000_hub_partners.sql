-- Partner links: spokespeople, models, creators and businesses sign up at /partners
-- and get /p/<slug> plus a QR code. The slug is also the booking referral tag, so a
-- consult booked from a partner page is saved with hub_appointments.referral_rep = slug.
--
-- Writes and public reads go through the website server (/api/partner) with the
-- service key. Dashboard members can read the list; anon has no access.

create table if not exists public.hub_partners (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null constraint hub_partners_slug_key unique
                 check (slug ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  kind         text not null default 'other'
                 check (kind in ('spokesperson', 'model', 'influencer', 'business', 'other')),
  business_name text check (business_name is null or char_length(btrim(business_name)) between 1 and 80),
  promo_code   text constraint hub_partners_promo_code_key unique
                 check (promo_code is null or promo_code ~ '^[A-Z0-9-]{2,24}$'),
  email        text not null constraint hub_partners_email_key unique
                 check (email = lower(email) and char_length(email) <= 254),
  phone        text not null check (char_length(phone) between 7 and 40),
  status       text not null default 'active' check (status in ('active', 'paused')),
  created_at   timestamptz not null default now()
);

alter table public.hub_partners enable row level security;
revoke all on public.hub_partners from public, anon, authenticated;
grant select on public.hub_partners to authenticated;

drop policy if exists "Members read partners" on public.hub_partners;
create policy "Members read partners"
  on public.hub_partners for select to authenticated
  using ((select public.is_hub_member()));
