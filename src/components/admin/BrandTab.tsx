// Admin surface for an organization's brand: logo, colours and fonts. One
// place for them, used by the dashboard (company switcher, org logos), Amplify
// links and anything else that shows the client's brand.

import { useCallback, useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getFavicon } from '@/utils/citationUtils';
import {
  BrandAssetKind,
  OrgBrand,
  emptyBrand,
  getOrgBrand,
  saveOrgBrand,
  uploadBrandAsset,
} from '@/lib/brand';
import { registrableDomain } from './OrgLogo';

const validHex = (v: string) => /^#[0-9a-fA-F]{6}$/.test(v);

const FILE_INPUT =
  'cursor-pointer file:mr-2 file:cursor-pointer file:rounded file:border-0 file:bg-muted file:px-2 file:py-1 file:text-xs';

export const BrandTab = ({ organizationId, orgName }: { organizationId: string; orgName: string }) => {
  const [form, setForm] = useState<OrgBrand>(emptyBrand(organizationId));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [uploading, setUploading] = useState<BrandAssetKind | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setForm((await getOrgBrand(organizationId)) ?? emptyBrand(organizationId));
      setDirty(false);
    } catch {
      toast.error('Could not load the brand');
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  useEffect(() => {
    load();
  }, [load]);

  const set = (patch: Partial<OrgBrand>) => {
    setForm((f) => ({ ...f, ...patch }));
    setDirty(true);
  };

  const upload = async (kind: BrandAssetKind, file: File | undefined) => {
    if (!file) return;
    setUploading(kind);
    try {
      const url = await uploadBrandAsset(organizationId, kind, file);
      set(
        kind === 'logo' ? { logo_url: url }
        : kind === 'heading-font' ? { heading_font_url: url }
        : { body_font_url: url },
      );
      toast.success('Uploaded. Press Save to use it.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setUploading(null);
    }
  };

  const save = async () => {
    if (!validHex(form.primary_color) || !validHex(form.accent_color)) {
      toast.error('Colours must be 6-digit hex values like #003D6B');
      return;
    }
    setSaving(true);
    try {
      await saveOrgBrand(form);
      toast.success('Brand saved');
      await load();
    } catch {
      toast.error('Could not save the brand');
    } finally {
      setSaving(false);
    }
  };

  const logoDomain = form.logo_domain?.trim() ? registrableDomain(form.logo_domain) : '';
  const logoSrc = form.logo_url || (logoDomain ? getFavicon(logoDomain, 128) : '');

  if (loading) return <p className="text-sm text-muted-foreground">Loading…</p>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Brand</h2>
          <p className="text-sm text-muted-foreground">
            The client's logo, colours and fonts. The dashboard and Amplify links use them, so set
            them once here.
          </p>
        </div>
        <Button size="sm" onClick={save} disabled={saving || !dirty}>
          {saving ? 'Saving…' : 'Save brand'}
        </Button>
      </div>

      {/* Preview on the brand canvas */}
      <div
        className="flex items-center gap-4 rounded-lg p-5"
        style={{
          background: validHex(form.primary_color) && validHex(form.accent_color)
            ? `radial-gradient(120% 120% at 15% 0%, ${form.accent_color}, transparent 65%), ${form.primary_color}`
            : '#13274F',
        }}
      >
        {form.heading_font_url && (
          <style>{`@font-face{font-family:'brand-preview-heading';src:url('${form.heading_font_url}');font-weight:100 900;}`}</style>
        )}
        <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-2">
          {logoSrc ? (
            <img src={logoSrc} alt="" className="h-full w-full object-contain" />
          ) : (
            <span className="text-lg font-semibold text-[#13274F]">{orgName.charAt(0)}</span>
          )}
        </span>
        <p
          className="text-xl font-bold text-white"
          style={{
            fontFamily: form.heading_font_url
              ? `'brand-preview-heading', sans-serif`
              : form.heading_font
                ? `'${form.heading_font}', sans-serif`
                : undefined,
          }}
        >
          {orgName}
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="brand-logo">Logo</Label>
          <div className="flex items-center gap-2">
            {form.logo_url && (
              <img
                src={form.logo_url}
                alt=""
                className="h-9 w-9 shrink-0 rounded-md border bg-white object-contain p-0.5"
              />
            )}
            <Input
              id="brand-logo"
              type="file"
              accept="image/*"
              disabled={uploading === 'logo'}
              onChange={(e) => upload('logo', e.target.files?.[0])}
              className={FILE_INPUT}
            />
            {form.logo_url && (
              <Button variant="ghost" size="sm" onClick={() => set({ logo_url: null })} title="Remove logo">
                <Trash2 className="h-4 w-4 text-muted-foreground" />
              </Button>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {uploading === 'logo'
              ? 'Uploading…'
              : form.logo_url
                ? 'The uploaded logo is used everywhere. A square mark or symbol reads best at small sizes.'
                : logoDomain
                  ? `No upload, so the logo.dev mark for ${logoDomain} is used.`
                  : 'No logo, so initials are shown.'}
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="brand-domain">Logo website</Label>
          <Input
            id="brand-domain"
            value={form.logo_domain ?? ''}
            onChange={(e) => set({ logo_domain: e.target.value || null })}
            placeholder="e.g. netflix.com"
          />
          <p className="text-[11px] text-muted-foreground">
            Used to look up a logo when none is uploaded. In the dashboard, the company on this
            website (or named like the organization) shows this logo.
          </p>
        </div>

        {(
          [
            ['primary_color', 'Primary colour'],
            ['accent_color', 'Accent colour'],
          ] as const
        ).map(([key, label]) => (
          <div key={key} className="space-y-1.5">
            <Label htmlFor={`brand-${key}`}>{label}</Label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label={`${label} picker`}
                value={validHex(form[key]) ? form[key] : '#000000'}
                onChange={(e) => set({ [key]: e.target.value } as Partial<OrgBrand>)}
                className="h-9 w-12 cursor-pointer rounded border bg-transparent p-0.5"
              />
              <Input
                id={`brand-${key}`}
                value={form[key]}
                onChange={(e) => set({ [key]: e.target.value } as Partial<OrgBrand>)}
                className="font-mono"
              />
            </div>
          </div>
        ))}

        {(
          [
            ['heading_font', 'heading-font', 'heading_font_url', 'Heading font', 'Where are you based?', 700],
            ['body_font', 'body-font', 'body_font_url', 'Body font', "Two questions, and we'll show you where to share.", 400],
          ] as const
        ).map(([nameKey, kind, urlKey, label, sample, weight]) => (
          <div key={nameKey} className="space-y-1.5">
            <Label htmlFor={`brand-${nameKey}`}>{label}</Label>
            {form[urlKey] ? (
              <div className="rounded-lg border bg-muted/30 p-3">
                <style>{`@font-face{font-family:'brand-preview-${kind}';src:url('${form[urlKey]}');font-weight:100 900;}`}</style>
                <p
                  className="text-lg leading-snug"
                  style={{ fontFamily: `'brand-preview-${kind}', sans-serif`, fontWeight: weight }}
                >
                  {sample}
                </p>
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-[11px] text-muted-foreground">Uploaded font file.</span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => set({ [urlKey]: null } as Partial<OrgBrand>)}
                    title="Remove this font"
                  >
                    <Trash2 className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <Input
                  id={`brand-${nameKey}`}
                  type="file"
                  accept=".woff2,.woff,.ttf,.otf"
                  disabled={uploading === kind}
                  onChange={(e) => upload(kind, e.target.files?.[0])}
                  className={FILE_INPUT}
                />
                <Input
                  aria-label={`${label}: or a Google Fonts name`}
                  value={form[nameKey] ?? ''}
                  onChange={(e) => set({ [nameKey]: e.target.value || null } as Partial<OrgBrand>)}
                  placeholder="Or type a Google Fonts name, e.g. Inter"
                />
                <p className="text-[11px] text-muted-foreground">
                  {uploading === kind ? 'Uploading…' : 'Blank uses the PerceptionX default.'}
                </p>
              </>
            )}
          </div>
        ))}
      </div>

      <p className="text-xs text-muted-foreground">
        Font files (WOFF2, WOFF, TTF, OTF) are served from a public address, so check the client's
        licence allows that. Text on brand colours switches between white and navy for contrast.
      </p>
    </div>
  );
};
