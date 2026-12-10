import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { setObservabilityContext } from '@/lib/observability';
import { useAuth } from './AuthContext';
import { readStarredView } from '@/hooks/useStarredView';
import { defaultCompanyFromUser } from '@/hooks/useProfileSetup';
import type { User } from '@supabase/supabase-js';
import { toast } from 'sonner';
import { fetchIsPlatformAdmin } from '@/lib/platformAdmin';

export interface Company {
  id: string;
  name: string;
  industry: string;
  industries?: string[];
  company_size: string | null;
  competitors: string[];
  settings: any;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  is_default?: boolean;
  organization_id?: string;
  country?: string | null;
  /** The company's own site (e.g. eyelinestudios.com); where its logo is looked up. */
  website?: string | null;
}

// The brand a company sits under: settings.brand_name when set, else its own
// name. Lets a differently named entity stand in for one of a brand's
// countries (Ford Business Solutions is Ford > India). The company keeps its
// own name for mention detection; only grouping and the dashboard's brand
// scope read this.
export const brandOf = (company: Pick<Company, 'name' | 'settings'>): string =>
  (typeof company.settings?.brand_name === 'string' && company.settings.brand_name.trim()) ||
  company.name;

export interface CompanyMembership {
  id: string;
  user_id: string;
  company_id: string;
  role: 'owner' | 'admin' | 'member';
  is_default: boolean;
  joined_at: string;
  invited_by: string | null;
  company?: Company;
}

// A client member a platform admin is previewing the dashboard as: their
// default company, saved location and role apply, and nothing writes.
export interface ViewAsMember {
  userId: string;
  name: string;
  role: 'owner' | 'admin' | 'member';
  defaultLocation: string | null;
  defaultCompanyId: string | null;
}

interface CompanyContextType {
  currentCompany: Company | null;
  userCompanies: Company[];
  userMemberships: CompanyMembership[];
  loading: boolean;
  switchCompany: (companyId: string) => Promise<void>;
  refreshCompanies: () => Promise<void>;
  setAsDefaultCompany: (companyId: string) => Promise<void>;
  isOwnerOrAdmin: boolean;
  viewAsOrganization: (orgId: string, member?: ViewAsMember) => Promise<boolean>;
  clearViewAsOrganization: () => Promise<void>;
  viewAsMember: ViewAsMember | null;
}

const VIEW_AS_ORG_KEY = 'px_view_as_org';

export const CompanyContext = createContext<CompanyContextType | undefined>(undefined);

export const useCompany = () => {
  const context = useContext(CompanyContext);
  if (context === undefined) {
    // Return a default value instead of throwing to prevent crashes during initial render
    // This can happen during React's initial render cycle before providers are fully mounted
    console.warn('useCompany called outside CompanyProvider, returning default values');
    return {
      currentCompany: null,
      userCompanies: [],
      userMemberships: [],
      loading: true,
      switchCompany: async () => {},
      refreshCompanies: async () => {},
      setAsDefaultCompany: async () => {},
      isOwnerOrAdmin: false,
      viewAsOrganization: async () => false,
      clearViewAsOrganization: async () => {},
      viewAsMember: null,
    };
  }
  return context;
};


// Pick the company the user will actually land on, BEFORE the first data
// fetch. This mirrors LocationFilter's post-mount reconcile policy (starred
// location first, else prefer the US record; same-name sibling preferred,
// else any company in that location). LocationFilter only mounts after the
// branded loading screen unmounts — so when the initial pick disagreed with
// that policy (e.g. companies[0] was Netflix Indonesia but the landing view
// is the US), the wrong company was fully loaded and painted, then
// LocationFilter switched it: a visible content → skeleton → content flash
// right after login, plus a wasted full dashboard load. Choosing the final
// company here makes the reconcile a no-op.
const pickInitialCompany = (
  companies: Company[],
  user: User | null | undefined,
): Company | null => {
  const userId = user?.id;
  const base = companies.find(c => c.is_default) || companies[0] || null;
  if (!base) return null;

  const baseName = base.name.toLowerCase();
  const inLocation = (location: string) =>
    companies.filter(c => (c.country || 'GLOBAL') === location);
  const preferSameName = (candidates: Company[]) =>
    candidates.find(c => c.name.toLowerCase() === baseName) || candidates[0];

  const starred = readStarredView(userId);

  // Starred views now record the company they were saved on — land there
  // directly so the view restores as (company + location + period), not a
  // location guessed onto whatever company loaded first. Falls through if
  // access to that company was lost.
  if (starred?.companyId) {
    const starredCompany = companies.find(c => c.id === starred.companyId);
    if (starredCompany) return starredCompany;
  }

  // Profile default from first-login setup (mirrored into auth metadata):
  // the brand the user said they work with. The exact row if still
  // accessible, else any row of the same brand; falls through otherwise.
  const preferred = defaultCompanyFromUser(user);
  if (preferred) {
    const preferredCompany =
      companies.find(c => c.id === preferred.id) ||
      (preferred.name
        ? companies.find(c => c.name.trim().toLowerCase() === preferred.name.trim().toLowerCase())
        : undefined);
    if (preferredCompany) return preferredCompany;
  }

  // Legacy starred views (pre-companyId) stored a country code as location;
  // null means Global, which LocationFilter treats the same as "no
  // preference" (it defaults to US). Canonical-key locations ("united
  // states") match no country code and fall back to `base` — the
  // company-entry effect in useDashboardData still applies the location.
  const starredLocation = starred?.location ?? null;
  const targetLocation = starredLocation ?? 'US';

  const candidates = inLocation(targetLocation);
  return candidates.length > 0 ? preferSameName(candidates) : base;
};

export const CompanyProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading: authLoading } = useAuth();
  // Platform admins can open any company; resolved from user_roles via is_admin().
  const [platformAdmin, setPlatformAdmin] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetchIsPlatformAdmin(user?.id).then((v) => {
      if (!cancelled) setPlatformAdmin(v);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);
  // Organization a platform admin is currently viewing the dashboard as.
  // Survives a page refresh (sessionStorage) but never a new tab/session.
  const viewAsOrgRef = useRef<{ userId: string; orgId: string; member?: ViewAsMember } | null>(null);
  if (viewAsOrgRef.current === null) {
    try {
      const raw = sessionStorage.getItem(VIEW_AS_ORG_KEY);
      if (raw) viewAsOrgRef.current = JSON.parse(raw);
    } catch {
      /* storage unavailable: no override */
    }
  }
  const [viewAsMember, setViewAsMember] = useState<ViewAsMember | null>(viewAsOrgRef.current?.member ?? null);
  const [currentCompany, setCurrentCompany] = useState<Company | null>(null);
  const [userCompanies, setUserCompanies] = useState<Company[]>([]);
  const [userMemberships, setUserMemberships] = useState<CompanyMembership[]>([]);
  const [loading, setLoading] = useState(true);

  // Fetch user's companies through organization membership. Also returns the
  // fetched list: the setState below isn't visible to a caller's closure until
  // the next render, and switchCompany needs the fresh list synchronously.
  const fetchUserCompanies = useCallback(async (): Promise<Company[]> => {
    // CRITICAL: Wait for auth to be fully loaded before fetching companies
    // This prevents race conditions where user data is fetched before auth context is ready
    if (authLoading) {
      return [];
    }

    if (!user) {
      // Clear all state immediately when user is null
      setCurrentCompany(null);
      setUserCompanies([]);
      setUserMemberships([]);
      setLoading(false);
      return [];
    }

    try {
      // Clear stale state BEFORE fetching. Without this, if a previous user
      // (especially an admin with every-company access) was just logged in,
      // `userCompanies` would still hold their data while this async fetch
      // runs — exposing other tenants' names/locations in dropdowns during
      // the window. Context consumers see [] instead until the new fetch
      // resolves.
      setCurrentCompany(null);
      setUserCompanies([]);
      setUserMemberships([]);
      setLoading(true);

      // Dashboard company access is org-scoped for everyone, including
      // platform admins. Admins manage every company from /admin; the
      // dashboard only surfaces the orgs they actually belong to.

      // Non-admin users: organization-based access. One nested query pulls
      // memberships → orgs → org companies → company details + industries.
      // This used to be 1 + 3×N sequential round-trips (per organization),
      // which delayed dashboard mount by several seconds on login.
      const orgSelect = `
          id,
          name,
          organization_companies(
            companies(
              id, name, industry, country, website, company_size, competitors, settings, created_at, updated_at, created_by,
              company_industries(industry)
            )
          )
        `;

      // Platform admin "view as organization" (admin demo mode): scope the
      // dashboard to that one organization's companies instead of the admin's
      // own memberships. Only honoured for verified platform admins.
      const viewAsOrgId = viewAsOrgRef.current?.userId === user.id ? viewAsOrgRef.current.orgId : null;
      let orgMemberships: any[] | null = null;
      let orgError: any = null;
      if (viewAsOrgId && (await fetchIsPlatformAdmin(user.id))) {
        const res = await supabase.from('organizations').select(orgSelect).eq('id', viewAsOrgId).maybeSingle();
        orgError = res.error;
        orgMemberships = res.data
          ? [{ organization_id: viewAsOrgId, role: 'admin', is_default: false, organizations: res.data }]
          : [];
      } else {
        const res = await supabase
          .from('organization_members')
          .select(`
          organization_id,
          role,
          is_default,
          organizations!inner(${orgSelect})
        `)
          .eq('user_id', user.id);
        orgMemberships = res.data as any[] | null;
        orgError = res.error;
      }
      // Organization id for dashboard error reports (src/lib/observability.ts).
      setObservabilityContext({ organizationId: (orgMemberships as any)?.[0]?.organization_id ?? null });

      if (orgError) {
        console.error('🔍 Error fetching organization memberships:', orgError);
        throw orgError;
      }

      if (orgMemberships && orgMemberships.length > 0) {
        const companies: Company[] = [];
        const memberships: CompanyMembership[] = [];

        for (const orgMembership of orgMemberships) {
          const org = Array.isArray(orgMembership.organizations)
            ? orgMembership.organizations[0]
            : orgMembership.organizations;
          if (!org) continue;

          const orgCompanies = (org as { organization_companies?: { companies: unknown }[] }).organization_companies ?? [];
          for (const orgCompany of orgCompanies) {
            const companyRow = Array.isArray(orgCompany.companies)
              ? orgCompany.companies[0]
              : orgCompany.companies;
            if (!companyRow) continue;
            const { company_industries: industryRows, ...company } =
              companyRow as Record<string, any> & { company_industries?: { industry: string }[] };

            // company_members retired — role/is_default come from organization_members.
            const isDefault = false;
            const memberRole = orgMembership.role;
            const joinedAt = new Date().toISOString();

            // Secondary industries from company_industries, plus the primary.
            const industriesSet = new Set<string>(
              (industryRows ?? []).map(row => row.industry)
            );
            if (company.industry) {
              industriesSet.add(company.industry);
            }

            const industries = Array.from(industriesSet);

            const companyWithIndustries = {
              ...(company as Company),
              organization_id: org.id,
              is_default: isDefault,
              industries,
              country: company.country ?? null,
            };

            companies.push(companyWithIndustries);

            memberships.push({
              id: `${orgMembership.organization_id}-${company.id}`,
              user_id: user.id,
              company_id: company.id,
              role: memberRole as 'owner' | 'admin' | 'member',
              is_default: isDefault,
              joined_at: joinedAt,
              invited_by: null,
              company: companyWithIndustries
            });
          }
        }

        setUserCompanies(companies);
        setUserMemberships(memberships);

        // Only set current company if none is selected or current company is no longer valid
        setCurrentCompany(prevCurrent => {
          // Previewing as a member: land on their default company.
          const memberDefault = viewAsOrgId && viewAsOrgRef.current?.member?.defaultCompanyId;
          const memberCompany = memberDefault ? companies.find(c => c.id === memberDefault) : undefined;
          if (!prevCurrent) {
            if (memberCompany) return memberCompany;
            // No current company — pick the starred/US landing company so the
            // first dashboard load is for the right company (see pickInitialCompany).
            return pickInitialCompany(companies, user);
          } else {
            // Check if current company is still valid
            const stillValid = companies.find(c => c.id === prevCurrent.id);
            if (stillValid) {
              return prevCurrent;
            } else {
              // Current company no longer valid
              return pickInitialCompany(companies, user);
            }
          }
        });

        return companies;
      } else {
        // No org memberships → user has no access to any company yet.
        // Admin must add them to an organization in the admin panel.
        setCurrentCompany(null);
        setUserCompanies([]);
        setUserMemberships([]);
        return [];
      }

    } catch (error) {
      console.error('Error fetching user companies:', error);
      toast.error('Failed to load companies');
      setCurrentCompany(null);
      setUserCompanies([]);
      setUserMemberships([]);
      return [];
    } finally {
      setLoading(false);
    }
  }, [user]);

  // CRITICAL: Clear state on ANY user identity change — not just logout.
  //
  // Previously this only fired on `!user` (logout). That missed the
  // admin → non-admin account switch case (e.g. karim signs out, rajiv signs
  // in on the same browser): between `user.id` changing and the new fetch
  // resolving, React state still held karim's admin-scoped
  // `userCompanies` — which for admins is EVERY company in the DB. Any
  // consumer reading the context in that window saw cross-tenant data.
  //
  // Fix: every time `user.id` changes, immediately wipe all company state.
  // The fetch effect below will repopulate with the correct user's data.
  const userLoadedRef = useRef<string | null>(null);
  const isInitialLoadRef = useRef(true);

  useEffect(() => {
    if (authLoading) return;

    const currentUserId = user?.id || null;

    // On any transition (logout, login, or user swap), drop state so no
    // rendered consumer can read stale data while the next fetch is pending.
    if (userLoadedRef.current !== currentUserId) {
      setCurrentCompany(null);
      setUserCompanies([]);
      setUserMemberships([]);
      // Reset refs so initial load logic re-runs on next fetch.
      if (!currentUserId) {
        setLoading(false);
        userLoadedRef.current = null;
        isInitialLoadRef.current = true;
      }
    }
  }, [user?.id, authLoading]);

  useEffect(() => {
    // Only fetch if auth is fully loaded and user exists
    if (!authLoading) {
      const currentUserId = user?.id || null;

      // Only fetch if:
      // 1. This is the initial load (isInitialLoadRef.current === true), OR
      // 2. User ID has actually changed (different user logged in)
      if (isInitialLoadRef.current || (currentUserId && userLoadedRef.current !== currentUserId)) {
        isInitialLoadRef.current = false;
        if (currentUserId) {
          userLoadedRef.current = currentUserId;
        }
        fetchUserCompanies();
      }
    }
  }, [fetchUserCompanies, authLoading, user?.id]); // Only depend on user.id, not entire user object

  // First-login setup (ProfileSetupGate) writes the chosen brand into the
  // session's user metadata AFTER the landing company was picked above, and
  // the fetch effect deliberately keys on user.id only — so on that very
  // first visit the dashboard landed on the organisation's default profile
  // instead of the one the person had just chosen, and honoured the choice
  // only from the next sign-in (reliability audit P2-2). Re-run the landing
  // rule whenever the profile default CHANGES; an explicit company switch
  // never touches the metadata, so it is never overridden here.
  const appliedPreferredRef = useRef<string | null>(null);
  const preferred = defaultCompanyFromUser(user);
  const preferredKey = preferred ? `${preferred.id}|${preferred.name}` : null;
  useEffect(() => {
    if (userCompanies.length === 0) return; // nothing to land on yet; re-runs when companies arrive
    if (preferredKey === appliedPreferredRef.current) return;
    appliedPreferredRef.current = preferredKey;
    if (!preferredKey) return;
    const landing = pickInitialCompany(userCompanies, user);
    setCurrentCompany(prev => (landing && prev?.id !== landing.id ? landing : prev));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preferredKey, userCompanies]);

  const switchCompany = useCallback(async (companyId: string) => {
    let company = userCompanies.find(c => c.id === companyId);

    // If company not found in current list, refresh companies first. Search
    // the returned fresh list, not `userCompanies` — this closure's copy stays
    // stale until the next render, and fetchUserCompanies already runs the
    // full nested org query, so no per-org fallback queries are needed.
    if (!company) {
      const freshCompanies = await fetchUserCompanies();
      company = freshCompanies.find(c => c.id === companyId);

      // Admins can switch to companies outside their own org memberships
      // (e.g. from /admin) — fetch the row directly. Industries and the org
      // link ride the same query instead of two follow-up round-trips.
      if (!company && user && (await fetchIsPlatformAdmin(user.id))) {
        const { data: companyData } = await supabase
          .from('companies')
          .select('id, name, industry, country, website, company_size, competitors, settings, created_at, updated_at, created_by, company_industries(industry), organization_companies(organization_id)')
          .eq('id', companyId)
          .single();

        if (companyData) {
          const { company_industries: industryRows, organization_companies: orgLinks, ...companyRow } =
            companyData as Record<string, any> & {
              company_industries?: { industry: string }[];
              organization_companies?: { organization_id: string }[];
            };

          const industries = new Set<string>();
          if (companyRow.industry) industries.add(companyRow.industry);
          (industryRows ?? []).forEach(row => industries.add(row.industry));

          company = {
            ...(companyRow as Company),
            organization_id: orgLinks?.[0]?.organization_id,
            is_default: false,
            industries: Array.from(industries),
            country: null
          };
        }
      }
    }

    if (company) {
      setCurrentCompany(company);
    } else {
      console.error('🔍 Company not found after refresh:', companyId);
      console.error('🔍 Available companies:', userCompanies.map(c => c.id));
      toast.error('Company not found');
    }
  }, [userCompanies, fetchUserCompanies, user?.id]);

  const setViewAs = (value: { userId: string; orgId: string; member?: ViewAsMember } | null) => {
    viewAsOrgRef.current = value;
    setViewAsMember(value?.member ?? null);
    try {
      if (value) sessionStorage.setItem(VIEW_AS_ORG_KEY, JSON.stringify(value));
      else sessionStorage.removeItem(VIEW_AS_ORG_KEY);
    } catch {
      /* storage unavailable: override lasts until reload */
    }
  };

  // Platform admins: load the dashboard as a whole organization. The company
  // dropdown then lists that organization's companies. Returns false if the
  // organization has no companies (nothing is changed in that case).
  const viewAsOrganization = useCallback(async (orgId: string, member?: ViewAsMember): Promise<boolean> => {
    if (!user) return false;
    const previous = viewAsOrgRef.current;
    setViewAs({ userId: user.id, orgId, member });
    const companies = await fetchUserCompanies();
    if (companies.length === 0) {
      setViewAs(previous);
      await fetchUserCompanies();
      return false;
    }
    const target = (member?.defaultCompanyId && companies.find(c => c.id === member.defaultCompanyId))
      || companies.find(c => c.country === 'US') || companies[0];
    setCurrentCompany(target);
    return true;
  }, [user, fetchUserCompanies]);

  // Back to the admin's own organizations (called when returning to /admin).
  const clearViewAsOrganization = useCallback(async () => {
    if (!viewAsOrgRef.current) return;
    setViewAs(null);
    await fetchUserCompanies();
  }, [fetchUserCompanies]);

  const refreshCompanies = useCallback(async () => {
    await fetchUserCompanies();
  }, [fetchUserCompanies]);

  const setAsDefaultCompany = useCallback(async (companyId: string) => {
    // Per-user default-company tracking has been retired along with
    // company_members. Switching company is handled via switchCompany;
    // there's no persisted default. Keep this as a no-op so existing
    // call sites don't break.
    const company = userCompanies.find(c => c.id === companyId);
    if (!company) {
      toast.error('Company not found');
      return;
    }
  }, [userCompanies]);

  const isOwnerOrAdmin = useMemo(() => {
    // Previewing as a member: their role, not the admin's.
    if (viewAsMember) return viewAsMember.role === 'owner' || viewAsMember.role === 'admin';
    // Admins always have admin access
    if (user && platformAdmin) {
      return true;
    }
    if (!currentCompany) return false;
    const membership = userMemberships.find(m => m.company_id === currentCompany.id);
    return membership?.role === 'owner' || membership?.role === 'admin';
  }, [currentCompany, userMemberships, user, platformAdmin, viewAsMember]);

  // Memoized (all members are state or useCallback/useMemo values) so a
  // provider render doesn't hand every useCompany consumer a fresh object —
  // and a re-render — when nothing company-related changed.
  const value: CompanyContextType = useMemo(() => ({
    currentCompany,
    userCompanies,
    userMemberships,
    loading,
    switchCompany,
    refreshCompanies,
    setAsDefaultCompany,
    isOwnerOrAdmin,
    viewAsOrganization,
    clearViewAsOrganization,
    viewAsMember,
  }), [
    viewAsMember,
    viewAsOrganization,
    clearViewAsOrganization,
    currentCompany,
    userCompanies,
    userMemberships,
    loading,
    switchCompany,
    refreshCompanies,
    setAsDefaultCompany,
    isOwnerOrAdmin
  ]);

  return (
    <CompanyContext.Provider value={value}>
      {children}
    </CompanyContext.Provider>
  );
};