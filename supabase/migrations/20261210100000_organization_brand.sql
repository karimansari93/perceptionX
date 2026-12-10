-- Organization brand (Karim, 2026-12-10): logo, colours and fonts belong to
-- the organization, not to Amplify. One row per org, edited in the admin
-- Brand tab, read by the dashboard (company switcher, org logos) and by the
-- Amplify link functions. activate_branding keeps only what is Amplify's own
-- (display name, tagline, blurb, banner, hero image, link subdomain).
--
-- The brand columns stay on activate_branding, unused, until live Amplify
-- links are confirmed on this table; dropping them is a separate step.

create table public.organization_brand (
  org_id uuid primary key references public.organizations(id) on delete cascade,
  logo_url text,
  -- Domain for the logo.dev lookup when no logo is uploaded.
  logo_domain text,
  primary_color text not null default '#13274F',
  accent_color text not null default '#F59E0B',
  -- Font name alone -> Google Fonts; name + file -> @font-face.
  heading_font text,
  body_font text,
  heading_font_url text,
  body_font_url text,
  updated_at timestamptz not null default now()
);

create trigger organization_brand_touch
  before update on public.organization_brand
  for each row execute function public.intake_touch_updated_at();

alter table public.organization_brand enable row level security;

create policy organization_brand_admin_all on public.organization_brand
  for all using (public.is_admin()) with check (public.is_admin());

-- An org's own members see its brand (the dashboard shows their logo).
create policy organization_brand_member_read on public.organization_brand
  for select to authenticated
  using (public.is_org_member(org_id));

-- Carry over what is set today: Amplify branding, then the old org logo.
insert into public.organization_brand
  (org_id, logo_url, logo_domain, primary_color, accent_color,
   heading_font, body_font, heading_font_url, body_font_url)
select b.org_id, coalesce(b.logo_url, o.logo_url), b.logo_domain,
       b.primary_color, b.accent_color,
       b.heading_font, b.body_font, b.heading_font_url, b.body_font_url
from public.activate_branding b
join public.organizations o on o.id = b.org_id;

insert into public.organization_brand (org_id, logo_url)
select o.id, o.logo_url
from public.organizations o
where o.logo_url is not null
  and not exists (select 1 from public.organization_brand ob where ob.org_id = o.id);

-- The dashboard reads the logo from organization_brand now, so members no
-- longer need to read Amplify's table (added in 20261210090000).
drop policy if exists activate_branding_member_read on public.activate_branding;

-- Amplify links: logo, colours and fonts from the org brand; display name,
-- tagline, blurb, banner and hero stay Amplify's.
create or replace function public.activate_get_by_token(p_token text, p_session_id uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_link public.activate_links; v_branding public.activate_branding;
  v_brand public.organization_brand;
  v_org public.organizations; v_entities jsonb;
  v_entity_names text[];
begin
  -- Single uniform failure: unknown, revoked and expired are one answer.
  select * into v_link from public.activate_links
  where token = p_token and revoked_at is null and (expires_at is null or expires_at > now());
  if v_link.id is null then return jsonb_build_object('error','not_found'); end if;

  select * into v_org from public.organizations where id = v_link.org_id;
  select * into v_branding from public.activate_branding where org_id = v_link.org_id;
  select * into v_brand from public.organization_brand where org_id = v_link.org_id;
  select entity_names into v_entity_names
  from public.activate_org_settings where org_id = v_link.org_id;
  if p_session_id is not null
     and not exists (select 1 from public.activate_link_events
       where link_id = v_link.id and session_id = p_session_id and event_type = 'open')
     and (select count(*) from public.activate_link_events
          where link_id = v_link.id and occurred_at > now() - interval '1 hour') < 5000
  then insert into public.activate_link_events (link_id, session_id, event_type)
       values (v_link.id, p_session_id, 'open'); end if;
  with ent as (
    select c.id, c.name from public.organization_companies oc
    join public.companies c on c.id = oc.company_id
    where oc.organization_id = v_link.org_id
      and (v_entity_names is null or c.name = any(v_entity_names))),
  em as (select distinct on (e.name, amm.market_code) e.name, amm.market_code, e.id
    from ent e join public.confirmed_prompts cp on cp.company_id = e.id
    join public.activate_market_map amm on amm.org_id = v_link.org_id
      and amm.location_context = cp.location_context
    order by e.name, amm.market_code, e.id)
  select coalesce(jsonb_agg(row order by row->>'name'), '[]'::jsonb) into v_entities
  from (select jsonb_build_object('id',(array_agg(e.id order by e.id))[1],'name',e.name,
          'markets', coalesce((select jsonb_object_agg(em.market_code, em.id) from em where em.name = e.name),'{}'::jsonb)) as row
        from ent e group by e.name) x;
  return jsonb_build_object(
    'org', jsonb_build_object(
      'display_name', coalesce(v_branding.display_name, v_org.name),
      'tagline', v_branding.tagline, 'blurb', v_branding.blurb,
      'logo_url', coalesce(v_brand.logo_url, v_org.logo_url),
      'logo_domain', v_brand.logo_domain, 'banner_url', v_branding.banner_url,
      'hero_image_url', v_branding.hero_image_url,
      'heading_font', v_brand.heading_font, 'body_font', v_brand.body_font,
      'heading_font_url', v_brand.heading_font_url, 'body_font_url', v_brand.body_font_url,
      'primary_color', coalesce(v_brand.primary_color,'#13274F'),
      'accent_color', coalesce(v_brand.accent_color,'#F59E0B')),
    'audience', v_link.audience,
    'prefill_market_code', v_link.prefill_market_code,
    'prefill_entity_company_id', v_link.prefill_entity_company_id,
    'entities', v_entities,
    'job_functions', coalesce((
      select jsonb_agg(f.job_function_context order by f.n desc)
      from (
        select cp.job_function_context, count(*) n
        from public.confirmed_prompts cp
        join public.organization_companies oc
          on oc.company_id = cp.company_id and oc.organization_id = v_link.org_id
        join public.companies c
          on c.id = cp.company_id
        where cp.is_active and coalesce(trim(cp.job_function_context),'') <> ''
          and (v_entity_names is null or c.name = any(v_entity_names))
        group by 1 order by 2 desc limit 24
      ) f), '[]'::jsonb),
    'coverage', coalesce((select jsonb_object_agg(mc.market_code, mc.people_pct)
      from public.activate_market_coverage mc where mc.org_id = v_link.org_id), '{}'::jsonb),
    'routes', coalesce((select jsonb_agg(jsonb_build_object(
        'market_code', r.market_code,'tier', r.tier,'channel', r.channel,'platform', r.platform,
        'destination_url', r.destination_url,'write_url', r.write_url,
        'rationale_stat', r.rationale_stat,'fit_note', r.fit_note,'is_local', r.is_local,
        'action_label', r.action_label,'is_listen_only', r.is_listen_only,
        'audience_functions', r.audience_functions,'audience_seniority', r.audience_seniority,
        'rank', r.rank,'use_direct_link', r.use_direct_link,'entity_company_id', r.entity_company_id)
      order by r.market_code nulls last, r.rank)
      from public.activate_routes r where r.org_id = v_link.org_id and r.active), '[]'::jsonb),
    'highlights', coalesce((select jsonb_agg(jsonb_build_object(
        'market_code', h.market_code,'platform', h.platform,'url', h.url,
        'label', h.label,'citations', h.citations,'rank', h.rank,
        'audience', h.audience,'job_functions', h.job_functions) order by h.rank)
      from public.activate_route_highlights h where h.org_id = v_link.org_id), '[]'::jsonb),
    'themes', coalesce((select jsonb_agg(jsonb_build_object(
        'market_code', t.market_code,'theme', t.theme,'detail', t.detail,'rank', t.rank) order by t.rank)
      from public.activate_market_themes t where t.org_id = v_link.org_id), '[]'::jsonb));
end $function$;

create or replace function public.activate_preview_by_token(p_token text)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select coalesce(
    (
      select jsonb_build_object(
        'display_name', coalesce(b.display_name, o.name),
        'tagline', b.tagline,
        'logo_url', coalesce(ob.logo_url, o.logo_url),
        'logo_domain', ob.logo_domain,
        'primary_color', coalesce(ob.primary_color, '#13274F'),
        'accent_color', coalesce(ob.accent_color, '#F59E0B'),
        'link_subdomain', b.link_subdomain
      )
      from public.activate_links l
      join public.organizations o on o.id = l.org_id
      left join public.activate_branding b on b.org_id = l.org_id
      left join public.organization_brand ob on ob.org_id = l.org_id
      where l.token = p_token
        and l.revoked_at is null
        and (l.expires_at is null or l.expires_at > now())
    ),
    jsonb_build_object('error', 'not_found')
  );
$function$;
