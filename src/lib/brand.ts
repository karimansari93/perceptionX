// An organization's brand: logo, colours and fonts (organization_brand, one
// row per org). Edited in the admin Brand tab; read by the dashboard (company
// switcher, org logos) and by Amplify links through their database functions.
//
// Admins read and write every row; an org's own members can read theirs.
// Uploads go to the activate-branding storage bucket (public read, admin write).

import { supabase } from '@/integrations/supabase/client';
import { uploadActivateAsset } from '@/lib/activate/api';

export interface OrgBrand {
  org_id: string;
  logo_url: string | null;
  /** Domain for the logo.dev lookup when no logo is uploaded. */
  logo_domain: string | null;
  primary_color: string;
  accent_color: string;
  /** Name alone -> Google Fonts; name + file -> @font-face. */
  heading_font: string | null;
  body_font: string | null;
  heading_font_url: string | null;
  body_font_url: string | null;
}

export type BrandAssetKind = 'logo' | 'heading-font' | 'body-font';

export const emptyBrand = (orgId: string): OrgBrand => ({
  org_id: orgId,
  logo_url: null,
  logo_domain: null,
  primary_color: '#13274F',
  accent_color: '#DB5E89',
  heading_font: null,
  body_font: null,
  heading_font_url: null,
  body_font_url: null,
});

// organization_brand isn't in the generated Database types yet.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const brandTable = () => (supabase as any).from('organization_brand');

const COLUMNS =
  'org_id, logo_url, logo_domain, primary_color, accent_color, heading_font, body_font, heading_font_url, body_font_url';

export async function getOrgBrand(orgId: string): Promise<OrgBrand | null> {
  const { data, error } = await brandTable().select(COLUMNS).eq('org_id', orgId).maybeSingle();
  if (error) throw error;
  return (data as OrgBrand) ?? null;
}

/** Brands for several orgs at once; orgs the viewer can't read are left out. */
export async function listOrgBrands(orgIds: string[]): Promise<OrgBrand[]> {
  if (orgIds.length === 0) return [];
  const { data, error } = await brandTable().select(COLUMNS).in('org_id', orgIds);
  if (error) throw error;
  return (data as OrgBrand[]) ?? [];
}

export async function saveOrgBrand(brand: OrgBrand): Promise<void> {
  const blank = (v: string | null) => (v && v.trim()) || null;
  const { error } = await brandTable().upsert({
    org_id: brand.org_id,
    logo_url: blank(brand.logo_url),
    logo_domain: blank(brand.logo_domain)?.toLowerCase() ?? null,
    primary_color: brand.primary_color,
    accent_color: brand.accent_color,
    heading_font: blank(brand.heading_font),
    body_font: blank(brand.body_font),
    heading_font_url: blank(brand.heading_font_url),
    body_font_url: blank(brand.body_font_url),
  });
  if (error) throw error;
}

export const uploadBrandAsset = (orgId: string, kind: BrandAssetKind, file: File) =>
  uploadActivateAsset(orgId, kind, file);
