create table public.hub_referral_payout_preferences (
  referral_key text not null check (length(referral_key) between 1 and 64),
  referral_state text not null check (referral_state ~ '^([A-Z]{2})?$'),
  method text not null check (method in ('Cash App', 'Zelle', 'Other')),
  destination text not null check (length(btrim(destination)) between 1 and 160),
  primary key (referral_key, referral_state)
);

alter table public.hub_referral_payout_preferences enable row level security;
revoke all on public.hub_referral_payout_preferences from public, anon, authenticated;
grant select, insert, update on public.hub_referral_payout_preferences to authenticated;

create policy "Owners read referral payout preferences"
  on public.hub_referral_payout_preferences for select to authenticated
  using ((select public.is_hub_owner()));

create policy "Owners create referral payout preferences"
  on public.hub_referral_payout_preferences for insert to authenticated
  with check ((select public.is_hub_owner()));

create policy "Owners update referral payout preferences"
  on public.hub_referral_payout_preferences for update to authenticated
  using ((select public.is_hub_owner()))
  with check ((select public.is_hub_owner()));
