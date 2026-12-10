import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Favicon } from '@/components/ui/favicon';
import { registrableDomain } from '@/components/admin/OrgLogo';
import { brandOf, type Company } from '@/contexts/CompanyContext';
import { listOrgBrands } from '@/lib/brand';
import { cn } from '@/lib/utils';

// A company's mark in the dashboard, best first:
//   1. The org's brand logo (Brand tab), for the org's own brand: the company
//      on the brand's logo website, or named like the organization. Netflix
//      gets the uploaded N; Netflix House and Eyeline keep their own marks.
//   2. logo.dev on the company's website (companies.website)
//   3. logo.dev on a guess from the brand name ("Netflix House" -> netflixhouse.com)

export type OrgBrandLogo = { name: string; logo_url: string | null; logo_domain: string | null };
export type Mark = { src?: string; domain: string };

const guessDomain = (name: string) => name.toLowerCase().replace(/\s+/g, '') + '.com';
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Org name and brand logo by org id, for the orgs the viewer belongs to. */
export const useOrgBrandLogos = (orgIds: (string | undefined)[]) => {
  const ids = [...new Set(orgIds.filter((id): id is string => !!id))].sort();
  const { data } = useQuery({
    queryKey: ['org-brand-logos', ids],
    enabled: ids.length > 0,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const [brands, orgs] = await Promise.all([
        listOrgBrands(ids),
        supabase.from('organizations').select('id, name').in('id', ids),
      ]);
      const brandByOrg = new Map(brands.map((b) => [b.org_id, b]));
      return new Map<string, OrgBrandLogo>(
        ((orgs.data ?? []) as { id: string; name: string }[]).map((o) => [
          o.id,
          {
            name: o.name,
            logo_url: brandByOrg.get(o.id)?.logo_url ?? null,
            logo_domain: brandByOrg.get(o.id)?.logo_domain ?? null,
          },
        ]),
      );
    },
  });
  return data;
};

/** The mark for a brand, from any of its company records (country variants share a brand). */
export const markFor = (companies: Company[], orgs?: Map<string, OrgBrandLogo>): Mark => {
  const brand = brandOf(companies[0]);
  const withSite = companies.find((c) => c.website?.trim());
  const domain = withSite ? registrableDomain(withSite.website!) : guessDomain(brand);
  const org = orgs?.get(companies[0].organization_id ?? '');
  if (!org) return { domain };

  const orgDomain = org.logo_domain ? registrableDomain(org.logo_domain) : '';
  const isOrgBrand = (orgDomain !== '' && orgDomain === domain) || sameName(brand, org.name);
  if (!isOrgBrand) return { domain };
  if (org.logo_url) return { src: org.logo_url, domain: orgDomain || domain };
  return { domain: orgDomain || domain };
};

export const CompanyMark = ({ mark, className }: { mark: Mark; className?: string }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [mark.src]);
  if (mark.src && !failed) {
    return (
      <img
        src={mark.src}
        alt=""
        className={cn('h-4 w-4 shrink-0 object-contain', className)}
        onError={() => setFailed(true)}
      />
    );
  }
  return <Favicon domain={mark.domain} size="md" className={cn('shrink-0', className)} />;
};
