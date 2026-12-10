// Narrative tab: how closely AI tells the employer's own story.
//
// Before launch (VITE_NARRATIVE_ENABLED unset) clients see a "Coming soon"
// page with no data; PerceptionX admins see the live view on the selected
// company, with a banner saying so, so the tab can be built and checked on
// real data. Admins previewing as a member see what the client sees.
// Figures come from src/lib/narrative.ts, which mirrors the analyst briefs.
// For demos, admins open ?demo=1 to show Quillmont, a made-up company
// (src/lib/narrativeDemo.ts), so a demo never shows a client's data.
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, BookOpenText, CheckCircle2, Eye, FlaskConical, MessageSquareQuote, Target } from 'lucide-react';
import { useCompany } from '@/contexts/CompanyContext';
import { useIsPlatformAdmin } from '@/lib/platformAdmin';
import { useNarrative, type NarrativeData } from '@/hooks/useNarrative';
import { DEMO_COMPANY_NAME, buildDemoNarrative } from '@/lib/narrativeDemo';
import { getAttributeById } from '@/config/attributes';
import { getLLMDisplayName } from '@/config/llmLogos';
import LLMLogo from '@/components/LLMLogo';
import { Favicon } from '@/components/ui/favicon';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  ALIGNED_LINE,
  NARRATIVE_ENABLED,
  NARRATIVE_LAUNCH_LABEL,
  THIN_BASE,
  alignmentBand,
  formatPct,
  questionTypeLabel,
  sourceLabel,
  type ClaimResult,
  type NarrativeStatus,
  type SegmentResult,
} from '@/lib/narrative';

const MODEL_NAME: Record<string, string> = {
  openai: 'ChatGPT',
  perplexity: 'Perplexity',
  'google-ai-mode': 'Google AI Mode',
  'google-ai-overviews': 'Google AI Overviews',
  claude: 'Claude',
};
const modelName = (m: string | null | undefined) => (m ? MODEL_NAME[m] ?? getLLMDisplayName(m) : 'An AI assistant');
const themeName = (id: string) => getAttributeById(id)?.name ?? id.replace(/-/g, ' ');

const STATUS_STYLE: Record<NarrativeStatus, { chip: string; bar: string }> = {
  Aligned: { chip: 'bg-[#0DBCBA]/[0.12] text-[#087f7e] ring-[#0DBCBA]/30', bar: 'bg-[#0DBCBA]' },
  'Aligned but negative': { chip: 'bg-amber-50 text-amber-700 ring-amber-200', bar: 'bg-amber-400' },
  Gap: { chip: 'bg-gray-100 text-gray-600 ring-gray-200', bar: 'bg-gray-300' },
  Contradiction: { chip: 'bg-[#DB5E89]/10 text-[#b23d67] ring-[#DB5E89]/30', bar: 'bg-[#DB5E89]' },
  'Not enough data': { chip: 'bg-gray-50 text-gray-400 ring-gray-200', bar: 'bg-gray-200' },
};

const BAND_STYLE = {
  high: 'bg-[#0DBCBA]/10 text-[#087f7e] ring-[#0DBCBA]/25',
  mid: 'bg-amber-50 text-amber-800 ring-amber-200',
  low: 'bg-[#DB5E89]/10 text-[#b23d67] ring-[#DB5E89]/25',
  none: 'bg-gray-50 text-gray-400 ring-gray-200',
} as const;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function periodLabel(p: { from: string; to: string } | null): string | null {
  if (!p) return null;
  const a = new Date(p.from);
  const b = new Date(p.to);
  const fa = `${MONTHS[a.getUTCMonth()]} ${a.getUTCFullYear()}`;
  const fb = `${MONTHS[b.getUTCMonth()]} ${b.getUTCFullYear()}`;
  return fa === fb ? fa : `${fa} to ${fb}`;
}

function listInWords(xs: string[]): string {
  if (xs.length <= 1) return xs.join('');
  return `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;
}

export function NarrativeTab() {
  const { isAdmin, loading } = useIsPlatformAdmin();
  const { currentCompany, viewAsMember } = useCompany();
  const live = NARRATIVE_ENABLED || (isAdmin && !viewAsMember);
  const [params, setParams] = useSearchParams();
  // The demo company is for PerceptionX admins only, before and after launch.
  const demo = isAdmin && params.get('demo') === '1';
  const setDemo = (on: boolean) => {
    const next = new URLSearchParams(params);
    if (on) next.set('demo', '1');
    else next.delete('demo');
    setParams(next, { replace: true });
  };

  if (loading) return <NarrativeSkeleton />;
  if (demo) return <NarrativeDemo onExit={() => setDemo(false)} exitTo={currentCompany?.name ?? null} />;
  if (!live) return <NarrativeComingSoon companyName={currentCompany?.name} />;
  return (
    <NarrativeLive
      companyId={currentCompany?.id ?? null}
      companyName={currentCompany?.name ?? 'this company'}
      preview={!NARRATIVE_ENABLED}
      onShowDemo={isAdmin && !viewAsMember ? () => setDemo(true) : undefined}
    />
  );
}

function NarrativeDemo({ onExit, exitTo }: { onExit: () => void; exitTo: string | null }) {
  const data = useMemo(() => buildDemoNarrative(), []);
  return <NarrativeView data={data} companyName={DEMO_COMPANY_NAME} preview={false} demo onExitDemo={onExit} exitTo={exitTo} />;
}

// ---------------------------------------------------------------------------
// Coming soon (clients, until launch)
// ---------------------------------------------------------------------------

const TEASER_FEATURES = [
  {
    icon: Target,
    title: 'Narrative alignment',
    body: 'One score for how much of your employer story AI repeats, built theme by theme.',
  },
  {
    icon: CheckCircle2,
    title: 'Every claim, checked',
    body: 'The claims on your careers site and in your job ads, each marked Aligned, Gap or Contradiction.',
  },
  {
    icon: MessageSquareQuote,
    title: 'What AI gets wrong',
    body: 'The answers that contradict your story, word for word, with the sources AI read.',
  },
];

export function NarrativeComingSoon({ companyName }: { companyName?: string | null }) {
  return (
    <div className="mx-auto flex max-w-4xl flex-col items-center px-2 py-10 text-center sm:py-16">
      <div className="relative mb-6" aria-hidden="true">
        <div className="w-[240px] space-y-2.5 rounded-xl border border-gray-100 bg-gray-50/80 p-4 text-left">
          {[{ w: 78, c: 'bg-[#0DBCBA]/60' }, { w: 58, c: 'bg-[#0DBCBA]/40' }, { w: 34, c: 'bg-gray-300' }, { w: 22, c: 'bg-[#DB5E89]/50' }].map((r, i) => (
            <div key={i} className="flex items-center gap-3">
              <span className="h-2 w-16 rounded-full bg-gray-200" />
              <span className={cn('h-2 rounded-full', r.c)} style={{ width: `${r.w}%` }} />
            </div>
          ))}
        </div>
        <span className="absolute -right-3.5 -top-3.5 flex h-9 w-9 items-center justify-center rounded-full bg-[#DB5E89] text-white shadow-sm ring-2 ring-white">
          <BookOpenText className="h-4 w-4" />
        </span>
      </div>
      <span className="rounded-full bg-[#13274F]/[0.06] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#13274F]">
        Coming soon · {NARRATIVE_LAUNCH_LABEL}
      </span>
      <h1 data-tour="narrative" className="mt-4 font-headline text-2xl font-semibold text-[#13274F] sm:text-3xl">Employer Narrative</h1>
      <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-gray-600 sm:text-base">
        See how closely AI tells your employer story. We read your careers site and job ads, list the claims you make
        about working at {companyName || 'your company'}, and measure how often AI answers to candidates repeat them,
        leave them out or contradict them.
      </p>
      <div className="mt-8 grid w-full gap-3 text-left sm:grid-cols-3">
        {TEASER_FEATURES.map(({ icon: Icon, title, body }) => (
          <div key={title} className="rounded-xl border border-gray-200 bg-white p-4">
            <Icon className="h-5 w-5 text-[#DB5E89]" />
            <p className="mt-3 text-sm font-semibold text-[#13274F]">{title}</p>
            <p className="mt-1 text-[13px] leading-snug text-gray-500">{body}</p>
          </div>
        ))}
      </div>
      <p className="mt-8 text-xs text-gray-400">Your PerceptionX team will walk you through it when it launches.</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Live view
// ---------------------------------------------------------------------------

function Panel({ title, subtitle, children, className }: { title: string; subtitle?: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-xl border border-gray-200 bg-white p-5', className)}>
      <h3 className="text-[15px] font-semibold text-[#13274F]">{title}</h3>
      {subtitle && <p className="mt-0.5 text-xs leading-snug text-gray-500">{subtitle}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function StatusChip({ status }: { status: NarrativeStatus }) {
  return (
    <span className={cn('inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset', STATUS_STYLE[status].chip)}>
      {status}
    </span>
  );
}

function Bar({ label, value, note, icon }: { label: string; value: number | null; note?: string; icon?: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,12.5rem)_1fr_3rem] items-center gap-3 text-[13px]">
      <span className="flex min-w-0 items-center gap-2 text-gray-700">
        {icon}
        <span className="truncate">{label}</span>
        {note && <span className="shrink-0 text-[10px] text-gray-400">{note}</span>}
      </span>
      <span className="h-2 overflow-hidden rounded-full bg-gray-100">
        <span className="block h-full rounded-full bg-[#0DBCBA]" style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%` }} />
      </span>
      <span className="text-right font-semibold tabular-nums text-[#13274F]">{formatPct(value)}</span>
    </div>
  );
}

function thinNote(s: { answers: number }) {
  return s.answers < THIN_BASE ? 'few answers' : undefined;
}

function SegmentTiles({ segments }: { segments: SegmentResult[] }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {segments.map((s) => (
        <div key={s.key} className={cn('rounded-lg px-3 py-2.5 ring-1 ring-inset', BAND_STYLE[alignmentBand(s.alignment)])}>
          <p className="flex items-baseline justify-between gap-2 text-xs font-medium opacity-80">
            {questionTypeLabel(s.key)}
            {thinNote(s) && <span className="text-[10px] font-normal">{thinNote(s)}</span>}
          </p>
          <p className="mt-0.5 text-xl font-semibold tabular-nums">{formatPct(s.alignment)}</p>
        </div>
      ))}
    </div>
  );
}

function NarrativeLive({ companyId, companyName, preview, onShowDemo }: { companyId: string | null; companyName: string; preview: boolean; onShowDemo?: () => void }) {
  const { data, isLoading, error } = useNarrative(companyId, true);
  if (isLoading) return <NarrativeSkeleton />;
  if (error) {
    return (
      <div className="flex flex-col items-center py-16 text-center">
        <AlertTriangle className="h-8 w-8 text-[#DB5E89]" />
        <p className="mt-3 text-sm text-gray-600">The narrative data could not be loaded. Please try again.</p>
      </div>
    );
  }
  return <NarrativeView data={data ?? null} companyName={companyName} preview={preview} onShowDemo={onShowDemo} />;
}

/** The live view, given loaded data. Exported for previews and tests. */
export function NarrativeView({
  data,
  companyName,
  preview,
  demo = false,
  onShowDemo,
  onExitDemo,
  exitTo,
}: {
  data: NarrativeData | null;
  companyName: string;
  preview: boolean;
  /** Made-up company: label every figure as illustrative. */
  demo?: boolean;
  onShowDemo?: () => void;
  onExitDemo?: () => void;
  exitTo?: string | null;
}) {
  const [showAllWrong, setShowAllWrong] = useState(false);

  const byTheme = useMemo(() => {
    const s = data?.summary;
    if (!s) return [];
    const themeAlign = new Map(s.themes.map((t) => [t.theme, t]));
    const groups = new Map<string, ClaimResult[]>();
    for (const c of s.claims) {
      const g = groups.get(c.theme);
      if (g) g.push(c);
      else groups.set(c.theme, [c]);
    }
    return [...groups.entries()]
      .map(([theme, claims]) => ({
        theme,
        alignment: themeAlign.get(theme)?.alignment ?? null,
        claims: [...claims].sort((a, b) => b.repeated - a.repeated),
      }))
      .sort((a, b) => themeName(a.theme).localeCompare(themeName(b.theme)));
  }, [data]);

  const banner = demo ? (
    <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-[#DB5E89]/25 bg-[#DB5E89]/[0.06] px-4 py-3 text-[13px] text-[#13274F]">
      <FlaskConical className="mt-0.5 h-4 w-4 shrink-0 text-[#DB5E89]" />
      <p className="flex-1">
        <span className="font-semibold">Demo company.</span> {companyName} is made up, and every claim, quote and figure
        on this page is illustrative.
      </p>
      {onExitDemo && (
        <button type="button" onClick={onExitDemo} className="shrink-0 text-[13px] font-medium text-[#13274F] underline underline-offset-2 hover:text-[#DB5E89]">
          {exitTo ? `Back to ${exitTo}` : 'Leave the demo'}
        </button>
      )}
    </div>
  ) : preview || onShowDemo ? (
    <div className="mb-4 flex items-start gap-2.5 rounded-lg border border-[#13274F]/15 bg-[#13274F]/[0.04] px-4 py-3 text-[13px] text-[#13274F]">
      <Eye className="mt-0.5 h-4 w-4 shrink-0" />
      <p className="flex-1">
        {preview ? (
          <>
            <span className="font-semibold">Admin preview.</span> Only PerceptionX admins can see this view. Clients see
            Narrative as Coming soon until launch, and after launch they see published claims only
            {data ? ` (${data.publishedClaims} of ${data.claims.length} published for ${companyName})` : ''}.
          </>
        ) : (
          <>
            <span className="font-semibold">Admin.</span> For demos, use the made-up company rather than a client.
          </>
        )}
      </p>
      {onShowDemo && (
        <button type="button" onClick={onShowDemo} className="shrink-0 text-[13px] font-medium text-[#13274F] underline underline-offset-2 hover:text-[#DB5E89]">
          Show the demo company
        </button>
      )}
    </div>
  ) : null;

  const s = data?.summary;
  if (!data || !s) {
    return (
      <div>
        {banner}
        <div className="flex flex-col items-center py-16 text-center">
          <BookOpenText className="h-8 w-8 text-gray-300" />
          <p className="mt-3 font-medium text-[#13274F]">
            {data?.claims.length ? 'Claims are loaded but not yet matched to AI answers' : `No narrative claims for ${companyName} yet`}
          </p>
          <p className="mt-1 max-w-md text-sm text-gray-500">
            The narrative appears once claims are drafted from the careers site and job ads and checked against the latest AI answers.
          </p>
        </div>
      </div>
    );
  }

  const models = data.models.map(modelName);
  // The app header names the selected (real) company, so the demo names its own.
  const scope = [demo && companyName, periodLabel(data.period) && `Answers collected ${periodLabel(data.period)}`, models.length ? listInWords(models) : null].filter(Boolean).join(' · ');
  const wrong = showAllWrong ? s.wrong : s.wrong.slice(0, 3);
  const borderlineCount = s.claims.filter((c) => c.borderline).length;

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      {banner}

      <div>
        <h1 data-tour="narrative" className="font-headline text-2xl font-semibold text-[#13274F]">Employer Narrative</h1>
        {scope && <p className="mt-1 text-xs text-gray-500">{scope}</p>}
      </div>

      {/* Headline and status mix */}
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <section className="rounded-xl border border-gray-200 bg-white p-5">
          <p className="text-4xl font-semibold tabular-nums text-[#DB5E89]">{formatPct(s.alignment)}</p>
          <p className="mt-1 text-sm font-semibold text-[#13274F]">Narrative alignment</p>
          <p className="mt-0.5 text-xs leading-snug text-gray-500">
            For each theme you make claims about, the share of AI answers on that theme that repeat at least one of your
            claims, averaged so each theme counts once.
          </p>
        </section>
        <section className="rounded-xl border border-gray-200 bg-white p-5">
          <p className="text-sm font-semibold text-[#13274F]">Your claims, by status</p>
          <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-gray-100">
            {s.statusMix.map((m) => (
              <span key={m.status} className={STATUS_STYLE[m.status].bar} style={{ width: `${m.share}%` }} title={`${m.status} ${m.share}%`} />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-gray-600">
            {s.statusMix.map((m) => (
              <span key={m.status} className="inline-flex items-center gap-1.5">
                <span className={cn('h-2 w-2 rounded-full', STATUS_STYLE[m.status].bar)} />
                {m.status} <span className="font-semibold text-[#13274F]">{m.share}%</span>
              </span>
            ))}
          </div>
          {borderlineCount > 0 && (
            <p className="mt-3 text-xs text-gray-500">
              {borderlineCount === 1 ? 'One claim sits' : `${borderlineCount} claims sit`} close to the {ALIGNED_LINE}% line and could fall either side of it with a different sample of answers.
            </p>
          )}
        </section>
      </div>

      {/* Themes, question types, assistants */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="By theme" subtitle="Answers on each theme that repeat at least one of your claims on it.">
          <div className="space-y-2.5">
            {s.themes.map((t) => (
              <Bar key={t.theme} label={themeName(t.theme)} value={t.alignment} note={thinNote(t)} />
            ))}
          </div>
        </Panel>
        <div className="space-y-4">
          <Panel title="By question type" subtitle="Green 60% and above, amber 40% to 59%, rose below 40%.">
            <SegmentTiles segments={s.byQuestionType} />
          </Panel>
          <Panel title="By AI assistant">
            <div className="space-y-2.5">
              {s.byModel.map((m) => (
                <Bar key={m.key} label={modelName(m.key)} value={m.alignment} icon={<LLMLogo modelName={m.key} size="sm" />} />
              ))}
            </div>
          </Panel>
        </div>
      </div>

      {/* What AI gets wrong */}
      {s.wrong.length > 0 && (
        <Panel title="What AI gets wrong" subtitle="Answers that contradict your claims, checked by PerceptionX against your own job ads and careers site.">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {wrong.map((w) => (
              <article key={w.claim.id} className="flex flex-col rounded-lg border border-gray-200 p-4">
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-[#DB5E89] px-2 py-0.5 text-[10px] font-semibold text-white">{w.kind}</span>
                  <span className="truncate text-[11px] text-gray-500">{themeName(w.theme)}</span>
                </div>
                <p className="mt-3 text-[10px] font-semibold uppercase tracking-wider text-gray-400">You say</p>
                <p className="mt-0.5 text-[13px] font-semibold leading-snug text-[#13274F]">{w.claim.claim_text}</p>
                <p className="mt-3 text-[10px] font-semibold uppercase tracking-wider text-gray-400">{modelName(w.model)} told a candidate</p>
                <blockquote className="mt-1 rounded-md border-l-2 border-[#DB5E89] bg-[#DB5E89]/[0.05] px-3 py-2 text-[13px] leading-snug text-gray-700">
                  “{w.quote}”
                </blockquote>
                <p className="mt-2 text-[11px] text-gray-500">Answers on this theme that contradict the claim: {formatPct(w.share)}</p>
                {w.sources.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">AI reads</span>
                    {w.sources.map((d) => (
                      <span key={d} className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-white px-2 py-0.5 text-[11px] text-gray-600">
                        <Favicon domain={d} size="sm" />
                        {d}
                      </span>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
          {s.wrong.length > 3 && (
            <Button variant="ghost" size="sm" className="mt-3 text-[#13274F]" onClick={() => setShowAllWrong((v) => !v)}>
              {showAllWrong ? 'Show fewer' : `Show all ${s.wrong.length}`}
            </Button>
          )}
        </Panel>
      )}

      {/* Your narrative */}
      <Panel title="Your narrative" subtitle="Drafted by PerceptionX from your careers site and current job ads.">
        <div className="space-y-5">
          {byTheme.map((g) => (
            <div key={g.theme}>
              <p className="border-b border-gray-100 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                {themeName(g.theme)}
                <span className="ml-2 font-normal normal-case tracking-normal text-gray-400">
                  {formatPct(g.alignment)} of answers on this theme repeat one of these claims
                </span>
              </p>
              <ul className="divide-y divide-gray-100">
                {g.claims.map((c) => (
                  <li key={c.claim.id} className="flex items-start justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-[13px] leading-snug text-gray-800">{c.claim.claim_text}</p>
                      <p className="mt-0.5 text-[11px] text-gray-400">
                        {sourceLabel(c.claim.source_type)}
                        {c.status !== 'Not enough data' && ` · repeated in ${formatPct(c.repeated)} of answers`}
                        {c.contradictions > 0 && ` · contradicted in ${formatPct(c.contradicted)}`}
                        {c.borderline && ` · close to the ${ALIGNED_LINE}% line`}
                      </p>
                    </div>
                    <StatusChip status={c.status} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Panel>

      <ul className="list-disc space-y-1 pl-5 pb-6 text-[11px] leading-snug text-gray-400">
        <li>A claim is Aligned when {ALIGNED_LINE}% or more of the answers on its theme repeat it, a Gap when fewer do, and a Contradiction when {ALIGNED_LINE}% or more contradict it and contradictions outnumber repeats. Aligned but negative means AI mostly presents the claim as a drawback.</li>
        <li>Every contradiction shown was confirmed by a second AI reader. Anything marked inaccurate was also reviewed by PerceptionX.</li>
        <li>“Few answers” marks a figure based on a small number of answers; treat it as a direction rather than a firm result.</li>
      </ul>
    </div>
  );
}

function NarrativeSkeleton() {
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <Skeleton className="h-8 w-64" />
      <div className="grid gap-4 md:grid-cols-2">
        <Skeleton className="h-32 rounded-xl" />
        <Skeleton className="h-32 rounded-xl" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    </div>
  );
}
