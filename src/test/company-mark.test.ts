import { describe, expect, it } from 'vitest';
import { markFor, type OrgBrandLogo } from '@/components/dashboard/CompanyMark';
import type { Company } from '@/contexts/CompanyContext';

const ORG = 'org-1';
const UPLOAD = 'https://example.supabase.co/storage/v1/object/public/activate-branding/org-1/logo.svg';

const company = (name: string, website: string | null, extra: Partial<Company> = {}): Company => ({
  id: `${name}-${website}`,
  name,
  industry: 'Media',
  company_size: null,
  competitors: [],
  settings: {},
  created_at: '',
  updated_at: '',
  created_by: null,
  organization_id: ORG,
  website,
  ...extra,
});

const orgs = (brand: Partial<OrgBrandLogo>) =>
  new Map<string, OrgBrandLogo>([[ORG, { name: 'Netflix', logo_url: UPLOAD, logo_domain: 'netflix.com', ...brand }]]);

describe('markFor', () => {
  it('gives the org brand the uploaded logo', () => {
    expect(markFor([company('Netflix', 'https://www.netflix.com/')], orgs({}))).toEqual({ src: UPLOAD, domain: 'netflix.com' });
  });

  it('finds the website on any country record of a brand', () => {
    const group = [company('Netflix', null, { country: 'TH' }), company('Netflix', 'netflix.com', { country: 'US' })];
    expect(markFor(group, orgs({})).src).toBe(UPLOAD);
  });

  it('matches on the organization name when the brand has no logo website', () => {
    const pepsico = orgs({ name: 'Pepsico', logo_domain: null });
    expect(markFor([company('PepsiCo', null)], pepsico).src).toBe(UPLOAD);
  });

  it('matches on the logo website when the org name differs', () => {
    const ford = orgs({ name: 'Ford Motor Company', logo_domain: 'ford.com' });
    expect(markFor([company('Ford', null)], ford).src).toBe(UPLOAD);
    expect(markFor([company('Lincoln', null)], ford)).toEqual({ domain: 'lincoln.com' });
  });

  it('keeps other companies in the org on their own site', () => {
    expect(markFor([company('Eyeline', 'eyelinestudios.com')], orgs({}))).toEqual({ domain: 'eyelinestudios.com' });
    expect(markFor([company('Netflix House', 'netflixhouse.com')], orgs({}))).toEqual({ domain: 'netflixhouse.com' });
  });

  it('uses the logo website when nothing is uploaded', () => {
    const csl = orgs({ name: 'CSL Behring', logo_url: null, logo_domain: 'www.csl.com' });
    expect(markFor([company('CSL Seqirus', 'csl.com/careers')], csl)).toEqual({ domain: 'csl.com' });
  });

  it('guesses from the brand name only when there is no website', () => {
    expect(markFor([company('Netflix Animation Studios', null)], orgs({}))).toEqual({ domain: 'netflixanimationstudios.com' });
  });

  it('falls back to the website before the brand loads', () => {
    expect(markFor([company('Netflix', 'netflix.com')], undefined)).toEqual({ domain: 'netflix.com' });
  });
});
