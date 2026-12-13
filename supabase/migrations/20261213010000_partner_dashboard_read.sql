-- The dashboard lists the partner pages so Horace and Rory can see who signed
-- up and can send a partner their link and QR code again.
--
-- Row-level only: members may read partner rows through the dashboard. The
-- website server still owns every write, and email and phone never reach the
-- public landing page.

drop policy if exists "members read partners" on public.hub_partners;
create policy "members read partners" on public.hub_partners
  for select to authenticated using (public.is_hub_member());

grant select on public.hub_partners to authenticated;
