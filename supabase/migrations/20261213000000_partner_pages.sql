-- Partner pages: spokespeople, models, creators and businesses get their own
-- personified landing page at /p/<slug>. Each partner has a promo code, an email
-- and a phone number. The website sends the link and a QR code to both.
--
-- Security model
--   * No anon or authenticated access: RLS is on and there are no policies.
--   * Only the website server (service role) inserts a partner and reads one
--     back for the public landing page, so email and phone never leave the server.

create table if not exists public.hub_partners (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$'),
  display_name  text not null check (char_length(display_name) between 2 and 80),
  kind          text not null default 'spokesperson'
                check (kind in ('spokesperson', 'model', 'business', 'creator')),
  business_name text check (char_length(business_name) <= 120),
  promo_code    text not null check (char_length(promo_code) between 2 and 40),
  email         text not null check (char_length(email) <= 254),
  phone         text not null check (char_length(phone) <= 40),
  created_at    timestamptz not null default now()
);
create index if not exists hub_partners_created_idx on public.hub_partners (created_at desc);

alter table public.hub_partners enable row level security;
-- No policies: public reads and writes go through the website server only.

grant select, insert on public.hub_partners to service_role;
