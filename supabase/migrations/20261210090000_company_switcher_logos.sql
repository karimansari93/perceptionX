-- Company switcher logos (Karim, 2026-12-10).
--
-- 1. Members can read their own org's Activate branding row, so the logo
--    uploaded in Activate shows in the dashboard's company switcher for client
--    users, not only for platform admins. Writes stay admin-only
--    (activate_branding_admin_all). Everything in the row is the client's own
--    branding, which their public Activate page already shows.
create policy activate_branding_member_read on public.activate_branding
  for select to authenticated
  using (
    org_id in (
      select om.organization_id
      from public.organization_members om
      where om.user_id = (select auth.uid())
    )
  );

-- 2. Eyeline's site is eyelinestudios.com; eyeline.com is another business,
--    and logo.dev answers it with a plain "E".
update public.companies
set website = 'eyelinestudios.com'
where id = '4b491ae7-5c7f-4ba7-b237-284f6fc227a4'
  and website = 'eyeline.com';
