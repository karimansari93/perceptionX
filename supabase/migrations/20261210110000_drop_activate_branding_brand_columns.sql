-- Drop the old brand columns from activate_branding (Karim, 2026-12-10).
--
-- Logo, colours and fonts moved to organization_brand in 20261210100000.
-- Before this ran: all 9 rows matched organization_brand exactly, no database
-- function, view, edge function or production bundle read these columns, and
-- the Amplify link functions already read them from organization_brand.
-- activate_branding keeps what is Amplify's own: display name, tagline,
-- blurb, banner, hero image and link subdomain.

alter table public.activate_branding
  drop column logo_url,
  drop column logo_domain,
  drop column primary_color,
  drop column accent_color,
  drop column heading_font,
  drop column body_font,
  drop column heading_font_url,
  drop column body_font_url;
