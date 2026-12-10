// Admin surface for Amplify (formerly Activate; the link router) — spec: docs/ACTIVATE_LINK_ROUTER.md
//  - mint tokenized links (label + audience + optional prefills). Links do not
//    expire — each one has an on/off switch instead, so a link already printed
//    or sitting in an email footer can be paused and brought back on the same
//    token rather than reminted
//  - per-link funnel (declaration is the top; opens are bot-soft) with the
//    k-anonymity floor enforced server-side — below 5 declared sessions the
//    breakdowns arrive suppressed
//  - read-only routes overview; route curation stays manual (SQL), on purpose

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Link2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { platformName } from '@/pages/Activate';
import {
  ActivateAdminRoute,
  ActivateAudience,
  ActivateAssetKind,
  ActivateBrandingRow,
  ActivateLink,
  ActivateLinkStats,
  activateLinkFor,
  countryName,
  createActivateLink,
  getActivateBranding,
  getActivateLinkStats,
  listActivateLinks,
  listActivateRoutes,
  saveActivateBranding,
  setActivateLinkEnabled,
  uploadActivateAsset,
} from '@/lib/activate/api';
import { OrgBrand, getOrgBrand } from '@/lib/brand';

interface OrgOption {
  id: string;
  name: string;
}

interface EntityOption {
  id: string;
  name: string;
}

const AUDIENCES: ActivateAudience[] = ['employee', 'candidate', 'alumni'];

type ActivateTabProps = {
  /** When set (inside OrgWorkspace), the tab is fixed to this org and hides its picker. */
  organizationId?: string;
};

export const ActivateTab = ({ organizationId }: ActivateTabProps = {}) => {
  const [orgs, setOrgs] = useState<OrgOption[]>([]);
  const [orgId, setOrgId] = useState<string>(organizationId ?? '');
  const [branding, setBranding] = useState<ActivateBrandingRow | null>(null);
  const [brand, setBrand] = useState<OrgBrand | null>(null);
  const [links, setLinks] = useState<ActivateLink[]>([]);
  const [stats, setStats] = useState<Record<string, ActivateLinkStats>>({});
  const [routes, setRoutes] = useState<ActivateAdminRoute[]>([]);
  const [entities, setEntities] = useState<EntityOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  useEffect(() => {
    if (organizationId) return;
    (async () => {
      const { data } = await supabase.from('organizations').select('id, name').order('name');
      setOrgs(data ?? []);
      if (data?.length === 1) setOrgId(data[0].id);
    })();
  }, []);

  const refresh = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    try {
      const [orgBranding, orgBrand, orgLinks, orgStats, orgRoutes, entityRows] =
        await Promise.all([
          getActivateBranding(orgId),
          getOrgBrand(orgId),
          listActivateLinks(orgId),
          getActivateLinkStats(orgId),
          listActivateRoutes(orgId),
          supabase
            .from('organization_companies')
            .select('companies(id, name)')
            .eq('organization_id', orgId),
        ]);
      setBranding(orgBranding);
      setBrand(orgBrand);
      setLinks(orgLinks);
      setStats(Object.fromEntries(orgStats.map((s) => [s.link_id, s])));
      setRoutes(orgRoutes);
      setEntities(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ((entityRows.data ?? []) as any[])
          .map((r) => r.companies)
          .filter(Boolean)
          .sort((a: EntityOption, b: EntityOption) => a.name.localeCompare(b.name)),
      );
    } catch (e) {
      toast.error('Could not load Amplify data');
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const entityName = useMemo(
    () => Object.fromEntries(entities.map((e) => [e.id, e.name])),
    [entities],
  );

  const copyLink = async (link: ActivateLink) => {
    await navigator.clipboard.writeText(activateLinkFor(link.token, branding?.link_subdomain));
    toast.success('Amplify link copied');
  };

  const setEnabled = async (link: ActivateLink, enabled: boolean) => {
    // Optimistic: the switch is the control, so it has to move on the click and
    // not a round-trip later. refresh() reconciles, and a throw puts it back.
    setLinks((prev) =>
      prev.map((l) =>
        l.id === link.id ? { ...l, revoked_at: enabled ? null : new Date().toISOString() } : l,
      ),
    );
    try {
      await setActivateLinkEnabled(link.id, enabled);
      toast.success(
        enabled
          ? `"${link.label}" is live again — every copy of it works`
          : `"${link.label}" is off — the page now shows a friendly dead-end`,
      );
    } catch {
      toast.error(enabled ? 'Could not turn the link on' : 'Could not turn the link off');
    } finally {
      refresh();
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-semibold">Amplify</h2>
          <p className="text-sm text-muted-foreground">
            Shareable links that route employees and candidates to the platforms feeding AI
            answers in their market. Send to whole cohorts — hand-picked recipients bias the
            corpus we measure.
          </p>
        </div>
        {!organizationId && (
        <Select value={orgId} onValueChange={setOrgId}>
          <SelectTrigger className="w-56">
            <SelectValue placeholder="Select organization" />
          </SelectTrigger>
          <SelectContent>
            {orgs.map((o) => (
              <SelectItem key={o.id} value={o.id}>
                {o.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        )}
      </div>

      {!orgId ? (
        <p className="text-sm text-muted-foreground">Pick an organization to get started.</p>
      ) : (
        <>
          {/* Branding */}
          <BrandingCard
            orgId={orgId}
            orgName={orgs.find((o) => o.id === orgId)?.name ?? ''}
            branding={branding}
            brand={brand}
            onSaved={refresh}
          />

          {/* Links */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Links</h3>
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <Link2 className="h-4 w-4 mr-1.5" />
                New link
              </Button>
            </div>
            {loading && links.length === 0 ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : links.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No links yet.
              </p>
            ) : (
              <div className="rounded-lg border divide-y">
                {links.map((link) => (
                  <LinkRow
                    key={link.id}
                    link={link}
                    stats={stats[link.id]}
                    entityName={entityName}
                    onCopy={() => copyLink(link)}
                    onSetEnabled={(enabled) => setEnabled(link, enabled)}
                  />
                ))}
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              Links never expire. Switch one off to pause it, and back on to restart it on the same
              address. "Opened" includes email-scanner bots, so "picked a country" is the number to
              trust. Until 5 people have picked a country, only totals are shown, to protect
              privacy.
            </p>
          </div>

          {/* Routes overview */}
          <RoutesOverview routes={routes} entityName={entityName} />
        </>
      )}

      <CreateLinkDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        orgId={orgId}
        entities={entities}
        markets={[...new Set(routes.filter((r) => r.market_code).map((r) => r.market_code!))]}
        onCreated={(link) => {
          setCreateOpen(false);
          refresh();
          navigator.clipboard.writeText(activateLinkFor(link.token, branding?.link_subdomain)).then(
            () => toast.success('Link created and copied to clipboard'),
            () => toast.success('Link created'),
          );
        }}
      />
    </div>
  );
};

/**
 * What is Amplify's own on the recipient page: display name, tagline, blurb,
 * banner, hero photo and link subdomain. Logo, colours and fonts are the
 * organization's brand (Brand tab). Changes are live on every open link as
 * soon as they're saved.
 */
function BrandingCard({
  orgId,
  orgName,
  branding,
  brand,
  onSaved,
}: {
  orgId: string;
  orgName: string;
  branding: ActivateBrandingRow | null;
  brand: OrgBrand | null;
  onSaved: () => void;
}) {
  const empty: ActivateBrandingRow = {
    org_id: orgId,
    display_name: orgName,
    tagline: null,
    blurb: null,
    banner_url: null,
  };
  // The page canvas comes from the org brand (same defaults as the link functions).
  const primary = brand?.primary_color ?? '#13274F';
  const accent = brand?.accent_color ?? '#F59E0B';
  const [form, setForm] = useState<ActivateBrandingRow>(branding ?? empty);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<ActivateAssetKind | null>(null);
  const [open, setOpen] = useState(false);

  // Re-sync when the org (or freshly loaded branding) changes.
  useEffect(() => {
    setForm(branding ?? empty);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branding, orgId]);

  const set = (patch: Partial<ActivateBrandingRow>) => setForm((f) => ({ ...f, ...patch }));

  /** Upload straight to storage and drop the public URL into the form. */
  const upload = async (kind: ActivateAssetKind, file: File | undefined) => {
    if (!file) return;
    setUploading(kind);
    try {
      const url = await uploadActivateAsset(orgId, kind, file);
      const patch: Partial<ActivateBrandingRow> =
        kind === 'banner' ? { banner_url: url } : { hero_image_url: url };
      set(patch);
      toast.success('Uploaded. Press Save to put it on the link.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setUploading(null);
    }
  };

  const save = async () => {
    if (!form.display_name.trim()) {
      toast.error('Display name is required');
      return;
    }
    setSaving(true);
    try {
      await saveActivateBranding({ ...form, display_name: form.display_name.trim() });
      toast.success('Saved. Live on every open link.');
      onSaved();
    } catch {
      toast.error('Could not save the Amplify page');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-lg border">
      <button
        className="flex w-full items-center justify-between p-4 text-left"
        onClick={() => setOpen((o) => !o)}
      >
        <div className="flex items-center gap-3">
          {/* Live swatch of the recipient-page canvas */}
          <span
            className="flex h-10 w-16 items-center justify-center rounded-md text-xs font-bold text-white"
            style={{
              background: `radial-gradient(120% 120% at 15% 0%, ${accent}, transparent 65%), ${primary}`,
            }}
          >
            {form.display_name.charAt(0)}
          </span>
          <div>
            <p className="text-sm font-semibold">Amplify page</p>
            <p className="text-xs text-muted-foreground">
              {form.display_name}
              {form.tagline ? ` · ${form.tagline}` : ''}. Logo, colours and fonts come from the
              Brand tab.
            </p>
          </div>
        </div>
        <span className="text-xs text-muted-foreground">{open ? 'Hide' : 'Edit'}</span>
      </button>

      {open && (
        <div className="space-y-3 border-t p-4">
          <div className="space-y-1.5">
            <Label htmlFor="b-name">Display name</Label>
            <Input
              id="b-name"
              value={form.display_name}
              onChange={(e) => set({ display_name: e.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="b-subdomain">Link subdomain</Label>
            <div className="flex items-center gap-1.5 text-sm">
              <span className="text-muted-foreground">https://</span>
              <Input
                id="b-subdomain"
                className="max-w-[12rem]"
                placeholder="csl"
                value={form.link_subdomain ?? ''}
                onChange={(e) =>
                  set({ link_subdomain: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })
                }
              />
              <span className="text-muted-foreground">.perceptionx.ai/&lt;code&gt;</span>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Copied links use this private address once it is set. The subdomain must also be
              added to the site's domains in Netlify. Leave empty for app.perceptionx.ai/amplify/
              links.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="b-tagline">Tagline</Label>
            <Input
              id="b-tagline"
              value={form.tagline ?? ''}
              onChange={(e) => set({ tagline: e.target.value || null })}
              placeholder="e.g. Global biotech · 32,000 people · 35 countries"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="b-hero">Hero photo (optional)</Label>
            <div className="flex items-center gap-2">
              <Input
                id="b-hero"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={uploading === 'hero'}
                onChange={(e) => upload('hero', e.target.files?.[0])}
                className="cursor-pointer file:mr-2 file:cursor-pointer file:rounded file:border-0 file:bg-muted file:px-2 file:py-1 file:text-xs"
              />
              {form.hero_image_url && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => set({ hero_image_url: null })}
                  title="Remove hero photo"
                >
                  <Trash2 className="h-4 w-4 text-muted-foreground" />
                </Button>
              )}
            </div>
            {uploading === 'hero' && (
              <p className="text-[11px] text-muted-foreground">Uploading…</p>
            )}
            {form.hero_image_url ? (
              <div
                className="relative h-28 overflow-hidden rounded-lg border"
                style={{ background: primary }}
              >
                {/* Same treatment as the page: greyscale photo, brand colour through it. */}
                <img
                  src={form.hero_image_url}
                  alt=""
                  className="absolute inset-0 h-full w-full object-cover"
                  style={{ filter: 'grayscale(1) contrast(1.05)', mixBlendMode: 'luminosity', opacity: 0.34 }}
                />
                <div
                  className="absolute inset-0"
                  style={{
                    background: `linear-gradient(to bottom, transparent 35%, ${primary})`,
                  }}
                />
                <p className="absolute bottom-1.5 w-full text-center text-[11px] text-white/80">
                  Preview: toned into the brand colours on the page
                </p>
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                A photo of the client's people or workplace. Landscape JPG or WebP, 2 MB max. It is
                toned into the brand colours so text always stays readable.
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="b-banner">Campaign banner (optional)</Label>
            <div className="flex items-center gap-2">
              <Input
                id="b-banner"
                type="file"
                accept="image/*"
                disabled={uploading === 'banner'}
                onChange={(e) => upload('banner', e.target.files?.[0])}
                className="cursor-pointer file:mr-2 file:cursor-pointer file:rounded file:border-0 file:bg-muted file:px-2 file:py-1 file:text-xs"
              />
              {form.banner_url && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => set({ banner_url: null })}
                  title="Remove banner"
                >
                  <Trash2 className="h-4 w-4 text-muted-foreground" />
                </Button>
              )}
            </div>
            {uploading === 'banner' && (
              <p className="text-[11px] text-muted-foreground">Uploading…</p>
            )}
            {form.banner_url && (
              <div className="rounded-lg border bg-muted/30 p-2">
                <img
                  src={form.banner_url}
                  alt=""
                  className="mx-auto max-h-20 w-full rounded object-contain"
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                />
                <p className="mt-1.5 text-center text-[11px] text-muted-foreground">
                  Preview — any aspect ratio; wide strips (roughly 6:1) sit best.
                </p>
              </div>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="b-blurb">Blurb (one sentence on the welcome screen)</Label>
            <Input
              id="b-blurb"
              value={form.blurb ?? ''}
              onChange={(e) => set({ blurb: e.target.value || null })}
              placeholder="Two questions, and we'll show you…"
            />
          </div>
          <div className="flex justify-end">
            <Button size="sm" onClick={save} disabled={saving}>
              Save Amplify page
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function LinkRow({
  link,
  stats,
  entityName,
  onCopy,
  onSetEnabled,
}: {
  link: ActivateLink;
  stats: ActivateLinkStats | undefined;
  entityName: Record<string, string>;
  onCopy: () => void;
  onSetEnabled: (enabled: boolean) => void;
}) {
  // Links minted since the switch landed carry no expiry at all; the expired
  // state survives only for anything minted with an explicit end date.
  const expired = link.expires_at !== null && new Date(link.expires_at) < new Date();
  const on = !link.revoked_at;
  const status = !on ? 'off' : expired ? 'expired' : 'live';
  return (
    <div className="p-3.5 flex flex-wrap items-center gap-3">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-medium">{link.label}</span>
          {link.audience && (
            <Badge variant="outline" className="text-xs capitalize">
              {link.audience}
            </Badge>
          )}
          <Badge
            className={
              status === 'live'
                ? 'bg-emerald-100 text-emerald-700'
                : status === 'expired'
                  ? 'bg-slate-100 text-slate-600'
                  : 'bg-slate-200 text-slate-700'
            }
          >
            {status}
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground mt-0.5">
          {link.prefill_market_code ? `Prefilled ${countryName(link.prefill_market_code)}` : 'No market prefill'}
          {link.prefill_entity_company_id
            ? ` · ${entityName[link.prefill_entity_company_id] ?? 'entity'}`
            : ''}
          {link.expires_at
            ? ` · expires ${new Date(link.expires_at).toLocaleDateString()}`
            : ' · no expiry'}
        </p>
        {stats && (
          <p className="text-xs mt-1">
            <span className="text-muted-foreground">{stats.open_sessions} opened · </span>
            <span className="font-medium">{stats.declared_sessions} picked a country</span>
            <span className="text-muted-foreground">
              {' '}· {stats.click_sessions} clicked through
            </span>
            {stats.suppressed ? (
              <Badge variant="outline" className="ml-2 text-[10px]">
                too few to break down yet
              </Badge>
            ) : (
              <>
                {stats.markets && Object.keys(stats.markets).length > 0 && (
                  <span className="text-muted-foreground">
                    {' '}·{' '}
                    {Object.entries(stats.markets)
                      .sort((a, b) => b[1] - a[1])
                      .map(([code, n]) => `${countryName(code)} ${n}`)
                      .join(', ')}
                  </span>
                )}
                {stats.platforms && Object.keys(stats.platforms).length > 0 && (
                  <span className="text-muted-foreground">
                    {' '}·{' '}
                    {Object.entries(stats.platforms)
                      .sort((a, b) => b[1] - a[1])
                      .map(([platform, n]) => `${platform} ${n}`)
                      .join(', ')}
                  </span>
                )}
              </>
            )}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2.5">
        <Button variant="ghost" size="sm" onClick={onCopy} title="Copy link">
          <Copy className="h-4 w-4" />
        </Button>
        <Switch
          checked={on}
          onCheckedChange={onSetEnabled}
          aria-label={on ? `Turn "${link.label}" off` : `Turn "${link.label}" on`}
          title={on ? 'Turn the link off' : 'Turn the link back on'}
        />
      </div>
    </div>
  );
}

function RoutesOverview({
  routes,
  entityName,
}: {
  routes: ActivateAdminRoute[];
  entityName: Record<string, string>;
}) {
  const byMarket = useMemo(() => {
    const groups = new Map<string, ActivateAdminRoute[]>();
    for (const r of routes) {
      const key = r.market_code ?? 'global';
      groups.set(key, [...(groups.get(key) ?? []), r]);
    }
    return [...groups.entries()].sort(([a], [b]) =>
      a === 'global' ? 1 : b === 'global' ? -1 : a.localeCompare(b),
    );
  }, [routes]);

  if (routes.length === 0) return null;

  const marketLabel = (tier: number) =>
    tier === 1 ? 'Measured' : tier === 2 ? 'Known platforms' : 'Everywhere else';
  const groups: { channel: string; title: string }[] = [
    { channel: 'review', title: 'Reviews' },
    { channel: 'forum', title: 'Forums' },
    { channel: 'social', title: 'Social' },
  ];

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-semibold">Where each country is sent</h3>
        <p className="text-xs text-muted-foreground mt-0.5">
          After a recipient picks their country, these are the platforms they see, in order. Any
          country not listed here sees the "Everywhere else" platforms.
        </p>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {byMarket.map(([market, rows]) => (
          <div key={market} className="rounded-lg border p-3.5">
            <div className="flex items-center gap-2 mb-2.5">
              <span className="text-sm font-medium">
                {market === 'global' ? 'Everywhere else' : countryName(market)}
              </span>
              {market !== 'global' && (
                <Badge variant="outline" className="text-[10px]">
                  {marketLabel(rows[0].tier)}
                </Badge>
              )}
            </div>
            <div className="space-y-2">
              {groups.map(({ channel, title }) => {
                const inGroup = rows.filter((r) => r.channel === channel);
                if (inGroup.length === 0) return null;
                return (
                  <div key={channel}>
                    <p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-0.5">
                      {title}
                    </p>
                    <p className="text-xs leading-relaxed">
                      {inGroup.map((r, i) => (
                        <span key={r.id}>
                          {i > 0 && <span className="text-muted-foreground"> · </span>}
                          <span className={r.active ? '' : 'text-muted-foreground line-through'}>
                            {platformName(r.platform)}
                          </span>
                          {r.entity_company_id && (
                            <span className="text-muted-foreground">
                              {' '}({entityName[r.entity_company_id] ?? 'entity'})
                            </span>
                          )}
                          {!r.active && <span className="text-muted-foreground"> (off)</span>}
                        </span>
                      ))}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Routes are set up by hand in the database, not from this screen.
      </p>
    </div>
  );
}

function CreateLinkDialog({
  open,
  onOpenChange,
  orgId,
  entities,
  markets,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId: string;
  entities: EntityOption[];
  markets: string[];
  onCreated: (link: ActivateLink) => void;
}) {
  const [label, setLabel] = useState('');
  const [audience, setAudience] = useState<string>('none');
  const [prefillMarket, setPrefillMarket] = useState<string>('none');
  const [prefillEntity, setPrefillEntity] = useState<string>('none');
  const [saving, setSaving] = useState(false);

  const create = async () => {
    setSaving(true);
    try {
      const link = await createActivateLink({
        orgId,
        label: label.trim(),
        audience: audience === 'none' ? null : (audience as ActivateAudience),
        prefillMarketCode: prefillMarket === 'none' ? null : prefillMarket,
        prefillEntityCompanyId: prefillEntity === 'none' ? null : prefillEntity,
      });
      setLabel('');
      setAudience('none');
      setPrefillMarket('none');
      setPrefillEntity('none');
      onCreated(link);
    } catch (e) {
      const message = e instanceof Error ? e.message : '';
      toast.error(message ? `Could not create the link: ${message}` : 'Could not create the link');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New Amplify link</DialogTitle>
          <DialogDescription>
            Label links by cohort ("DE plasma ops"), not by person — per-person links turn the
            funnel into individual monitoring, which the k-anonymity floor is there to prevent.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="link-label">Cohort label</Label>
            <Input
              id="link-label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. AU commercial team"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Audience (optional)</Label>
            <Select value={audience} onValueChange={setAudience}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Not set</SelectItem>
                {AUDIENCES.map((a) => (
                  <SelectItem key={a} value={a} className="capitalize">
                    {a}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Prefill market (optional)</Label>
              <Select value={prefillMarket} onValueChange={setPrefillMarket}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Recipient chooses</SelectItem>
                  {markets.map((code) => (
                    <SelectItem key={code} value={code}>
                      {countryName(code)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Prefill entity (optional)</Label>
              <Select value={prefillEntity} onValueChange={setPrefillEntity}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Recipient chooses</SelectItem>
                  {entities.map((e) => (
                    <SelectItem key={e.id} value={e.id}>
                      {e.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Prefills skip the questions but stay visible and overridable on the page — the
            recipient's declared value is always what routes.
          </p>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={saving || label.trim().length === 0} onClick={create}>
            Create link
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
