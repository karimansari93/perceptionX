// Employer Narrative: the figures behind the Narrative tab.
//
// Mirrors the verified analyst method (docs/employer-narrative/metric-definitions.md
// and the sample method note), so the tab shows the same numbers as the briefs:
//   - Inputs are the final verdicts in narrative_claim_final for the company's
//     active claims, read from the current matcher versions only.
//   - Narrative alignment is built theme by theme (Karim, 8 December 2026): for
//     each theme the company makes claims on, the share of that theme's relevant
//     answers that repeat at least one of its claims; the headline is the
//     average across those themes, each theme counting once.
//   - Claim status: Not enough data under 10 relevant answers; Contradiction when
//     20% or more contradict it and contradictions outnumber repeats; Aligned
//     when 20% or more repeat it (Aligned but negative when its framing sentiment
//     is under 50%); otherwise Gap. Borderline when the 95% Wilson range of the
//     repeated share crosses 20%.
//   - An Inaccurate verdict that was rejected on review counts as silent; one
//     still pending counts in the base but as neither a repeat nor a conflict.
//
// Row-level security does the client gating: a client sees only published
// claims and reviewed conflicts; PerceptionX admins see everything.

/** Base matcher versions the tab reads (the verifier rows are folded in by the view). */
export const NARRATIVE_MATCHER_VERSIONS = ['narrative-v3.1-2026-12', 'narrative-v3.2-2026-12'] as const;

/** Statuses a claim can take, in display order. */
export const NARRATIVE_STATUSES = ['Aligned', 'Aligned but negative', 'Gap', 'Contradiction', 'Not enough data'] as const;
export type NarrativeStatus = (typeof NARRATIVE_STATUSES)[number];

export const ALIGNED_LINE = 20; // % of relevant answers
export const MIN_CLAIM_BASE = 10; // answers
export const THIN_BASE = 30; // answers; below this a figure is directional

export interface NarrativeClaim {
  id: string;
  attribute_id: string;
  claim_text: string;
  source_type?: string | null;
  source_url?: string | null;
  published_at?: string | null;
}

export interface NarrativeVerdictRow {
  claim_id: string;
  response_id: string;
  final_verdict: string; // echoes | silent | contradicts | inaccurate
  framing?: string | null; // positive | neutral | negative
  review_status?: string | null; // not_needed | pending | confirmed | rejected
  evidence_quote?: string | null;
  cause_tag?: string | null;
}

export interface NarrativeResponseMeta {
  id: string;
  ai_model?: string | null;
  prompt_type?: string | null;
  sources?: string[]; // cited domains, only needed for answers that conflict
}

type Outcome = 'echo' | 'contradiction' | 'inaccurate_confirmed' | 'inaccurate_pending' | 'silent';

export function outcomeOf(row: Pick<NarrativeVerdictRow, 'final_verdict' | 'review_status'>): Outcome {
  switch (row.final_verdict) {
    case 'echoes': return 'echo';
    case 'contradicts': return 'contradiction';
    case 'inaccurate':
      if (row.review_status === 'rejected') return 'silent';
      if (row.review_status === 'confirmed') return 'inaccurate_confirmed';
      return 'inaccurate_pending';
    default: return 'silent';
  }
}

/** 95% Wilson score interval for k of n, in percent. */
export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (n <= 0) return [0, 0];
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [(100 * (c - h)) / d, (100 * (c + h)) / d];
}

export interface ClaimResult {
  claim: NarrativeClaim;
  theme: string;
  n: number;
  repeats: number;
  contradictions: number;
  inaccurateConfirmed: number;
  inaccuratePending: number;
  repeated: number; // %
  contradicted: number; // %
  range: [number, number]; // Wilson range of `repeated`
  borderline: boolean;
  status: NarrativeStatus;
  framing: { positive: number; neutral: number; negative: number; labelled: number; sentiment: number | null };
}

export interface ThemeResult {
  theme: string;
  claims: number;
  answers: number;
  alignment: number; // %
}

export interface SegmentResult {
  key: string;
  alignment: number | null; // by-theme average within the segment
  answers: number;
  thinThemes: number;
  themes: number;
}

export interface WrongExample {
  claim: NarrativeClaim;
  theme: string;
  kind: 'Contradiction' | 'Inaccurate';
  quote: string;
  model: string | null;
  sources: string[];
  share: number; // % of the claim's relevant answers that conflict with it
  cause: string | null;
}

export interface NarrativeSummary {
  alignment: number | null; // headline, by theme
  singlePool: number | null; // earlier method, internal comparison only
  answers: number;
  themes: ThemeResult[];
  claims: ClaimResult[];
  statusMix: { status: NarrativeStatus; count: number; share: number }[];
  byModel: SegmentResult[];
  byQuestionType: SegmentResult[];
  wrong: WrongExample[];
  framing: { positive: number; neutral: number; negative: number; labelled: number };
}

/** What the Narrative tab shows for one company. */
export interface NarrativeData {
  claims: NarrativeClaim[];
  publishedClaims: number;
  summary: NarrativeSummary | null;
  models: string[];
  period: { from: string; to: string } | null;
}

const pct = (k: number, n: number) => (n ? (100 * k) / n : 0);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function claimStatus(n: number, rep: number, con: number, repeats: number, contradictions: number, fsent: number | null): NarrativeStatus {
  if (n < MIN_CLAIM_BASE) return 'Not enough data';
  if (con >= ALIGNED_LINE && contradictions > repeats) return 'Contradiction';
  if (rep >= ALIGNED_LINE) return fsent !== null && fsent < 50 ? 'Aligned but negative' : 'Aligned';
  return 'Gap';
}

/**
 * Theme alignment for a set of rows: for each theme, the share of answers
 * (relevant to that theme) that repeat at least one claim on it.
 */
function themeAlignment(rows: { theme: string; response_id: string; echo: boolean }[]): Map<string, { n: number; e: number }> {
  const byPair = new Map<string, { theme: string; echo: boolean }>();
  for (const r of rows) {
    const key = `${r.theme}\u0000${r.response_id}`;
    const prev = byPair.get(key);
    byPair.set(key, { theme: r.theme, echo: (prev?.echo ?? false) || r.echo });
  }
  const out = new Map<string, { n: number; e: number }>();
  for (const { theme, echo } of byPair.values()) {
    const t = out.get(theme) ?? { n: 0, e: 0 };
    t.n += 1;
    if (echo) t.e += 1;
    out.set(theme, t);
  }
  return out;
}

function segment(rows: { theme: string; response_id: string; echo: boolean }[], key: string): SegmentResult {
  const t = themeAlignment(rows);
  const vals = [...t.values()];
  return {
    key,
    alignment: mean(vals.map((v) => pct(v.e, v.n))),
    answers: new Set(rows.map((r) => r.response_id)).size,
    thinThemes: vals.filter((v) => v.n < THIN_BASE).length,
    themes: vals.length,
  };
}

/** Largest-remainder rounding, so shares that should add to 100 do. */
export function roundToHundred(values: number[]): number[] {
  const floors = values.map(Math.floor);
  let rest = 100 - floors.reduce((a, b) => a + b, 0);
  const order = values.map((v, i) => [v - Math.floor(v), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (rest <= 0) break;
    floors[i] += 1;
    rest -= 1;
  }
  return floors;
}

export function summarizeNarrative(
  claims: NarrativeClaim[],
  verdicts: NarrativeVerdictRow[],
  responses: NarrativeResponseMeta[] = [],
): NarrativeSummary {
  const claimById = new Map(claims.map((c) => [c.id, c]));
  const meta = new Map(responses.map((r) => [r.id, r]));
  const rows = verdicts
    .filter((v) => claimById.has(v.claim_id))
    .map((v) => {
      const claim = claimById.get(v.claim_id)!;
      const outcome = outcomeOf(v);
      return { ...v, claim, theme: claim.attribute_id, outcome, echo: outcome === 'echo' };
    });

  // Claims
  const claimResults: ClaimResult[] = claims.map((claim) => {
    const mine = rows.filter((r) => r.claim_id === claim.id);
    const n = mine.length;
    const repeats = mine.filter((r) => r.outcome === 'echo').length;
    const contradictions = mine.filter((r) => r.outcome === 'contradiction').length;
    const inaccurateConfirmed = mine.filter((r) => r.outcome === 'inaccurate_confirmed').length;
    const inaccuratePending = mine.filter((r) => r.outcome === 'inaccurate_pending').length;
    const echoes = mine.filter((r) => r.outcome === 'echo');
    const fp = echoes.filter((r) => r.framing === 'positive').length;
    const fn = echoes.filter((r) => r.framing === 'neutral').length;
    const fg = echoes.filter((r) => r.framing === 'negative').length;
    const labelled = fp + fn + fg;
    const sentiment = fp + fg ? (100 * fp) / (fp + fg) : null;
    const repeated = pct(repeats, n);
    const contradicted = pct(contradictions, n);
    const range = wilson(repeats, n);
    return {
      claim,
      theme: claim.attribute_id,
      n,
      repeats,
      contradictions,
      inaccurateConfirmed,
      inaccuratePending,
      repeated,
      contradicted,
      range,
      borderline: n > 0 && range[0] < ALIGNED_LINE && ALIGNED_LINE < range[1],
      status: claimStatus(n, repeated, contradicted, repeats, contradictions, sentiment),
      framing: {
        positive: pct(fp, labelled),
        neutral: pct(fn, labelled),
        negative: pct(fg, labelled),
        labelled,
        sentiment,
      },
    };
  });

  // Themes and headline
  const themeMap = themeAlignment(rows);
  const themes: ThemeResult[] = [...themeMap.entries()]
    .map(([theme, t]) => ({
      theme,
      claims: claims.filter((c) => c.attribute_id === theme).length,
      answers: t.n,
      alignment: pct(t.e, t.n),
    }))
    .sort((a, b) => b.alignment - a.alignment);
  const alignment = mean(themes.map((t) => t.alignment));

  const answerEcho = new Map<string, boolean>();
  for (const r of rows) answerEcho.set(r.response_id, (answerEcho.get(r.response_id) ?? false) || r.echo);
  const answers = answerEcho.size;
  const singlePool = answers ? pct([...answerEcho.values()].filter(Boolean).length, answers) : null;

  // Status mix (over claims with a base)
  const counted = claimResults.filter((c) => c.n > 0);
  const counts = NARRATIVE_STATUSES.map((s) => counted.filter((c) => c.status === s).length);
  const shares = counted.length ? roundToHundred(counts.map((k) => pct(k, counted.length))) : counts.map(() => 0);
  const statusMix = NARRATIVE_STATUSES.map((status, i) => ({ status, count: counts[i], share: shares[i] })).filter((s) => s.count > 0);

  // Segments
  const segmentBy = (field: 'ai_model' | 'prompt_type') => {
    const groups = new Map<string, typeof rows>();
    for (const r of rows) {
      const k = meta.get(r.response_id)?.[field];
      if (!k) continue;
      const g = groups.get(k);
      if (g) g.push(r);
      else groups.set(k, [r]);
    }
    return [...groups.entries()]
      .map(([k, g]) => segment(g, k))
      .sort((a, b) => (b.alignment ?? -1) - (a.alignment ?? -1));
  };

  // What AI gets wrong: one example per conflicted claim, most conflicted first.
  const wrong: WrongExample[] = claimResults
    .filter((c) => c.contradictions + c.inaccurateConfirmed > 0)
    .sort((a, b) => b.contradicted + pct(b.inaccurateConfirmed, b.n) - (a.contradicted + pct(a.inaccurateConfirmed, a.n)))
    .map((c) => {
      const conflicts = rows.filter(
        (r) => r.claim_id === c.claim.id && (r.outcome === 'contradiction' || r.outcome === 'inaccurate_confirmed') && r.evidence_quote,
      );
      // Prefer an answer that cites sources, then the longest quote (more context).
      conflicts.sort((a, b) =>
        (meta.get(b.response_id)?.sources?.length ? 1 : 0) - (meta.get(a.response_id)?.sources?.length ? 1 : 0)
        || (b.evidence_quote?.length ?? 0) - (a.evidence_quote?.length ?? 0));
      const pick = conflicts[0];
      if (!pick) return null;
      const m = meta.get(pick.response_id);
      return {
        claim: c.claim,
        theme: c.theme,
        kind: pick.outcome === 'inaccurate_confirmed' ? 'Inaccurate' : 'Contradiction',
        quote: cleanQuote(pick.evidence_quote ?? ''),
        model: m?.ai_model ?? null,
        sources: (m?.sources ?? []).slice(0, 4),
        share: pct(c.contradictions + c.inaccurateConfirmed, c.n),
        cause: pick.cause_tag ?? null,
      } satisfies WrongExample;
    })
    .filter((w): w is WrongExample => w !== null);

  // Framing over all repeats
  const echoes = rows.filter((r) => r.outcome === 'echo');
  const fp = echoes.filter((r) => r.framing === 'positive').length;
  const fn = echoes.filter((r) => r.framing === 'neutral').length;
  const fg = echoes.filter((r) => r.framing === 'negative').length;
  const labelled = fp + fn + fg;

  return {
    alignment,
    singlePool,
    answers,
    themes,
    claims: claimResults,
    statusMix,
    byModel: segmentBy('ai_model'),
    byQuestionType: segmentBy('prompt_type'),
    wrong,
    framing: { positive: pct(fp, labelled), neutral: pct(fn, labelled), negative: pct(fg, labelled), labelled },
  };
}

/** Markdown bold and stray asterisks are formatting in the answer, not words. */
export function cleanQuote(q: string): string {
  return q.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
}

/** Registrable-looking host for a cited domain: lower case, no www. or m. prefix. */
export function cleanDomain(d: string | null | undefined): string | null {
  if (!d) return null;
  const host = d.trim().toLowerCase().replace(/^(www|m)\./, '');
  return host || null;
}

/** Where a claim came from, in words a client reads. */
export function sourceLabel(sourceType: string | null | undefined): string {
  switch (sourceType) {
    case 'job_ad': return 'Job ads';
    case 'career_site': return 'Careers site';
    case 'manual': return 'Added by your team';
    default: return 'Your careers content';
  }
}

/** One decimal, half up, as the briefs print figures. */
export function formatPct(x: number | null | undefined, digits = 0): string {
  if (x === null || x === undefined || Number.isNaN(x)) return 'n/a';
  const f = 10 ** digits;
  return `${(Math.round((x + Number.EPSILON) * f) / f).toFixed(digits)}%`;
}

/** Colour band used for alignment tiles (green 60%+, amber 40% to 59%, rose below 40%). */
export function alignmentBand(x: number | null | undefined): 'high' | 'mid' | 'low' | 'none' {
  if (x === null || x === undefined) return 'none';
  if (x >= 60) return 'high';
  if (x >= 40) return 'mid';
  return 'low';
}

const QUESTION_TYPE_LABEL: Record<string, string> = {
  informational: 'Informational',
  experience: 'Experience',
  competitive: 'Competitive',
  discovery: 'Discovery',
};
export function questionTypeLabel(t: string): string {
  return QUESTION_TYPE_LABEL[t] ?? t.replace(/[-_]/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase());
}

/** Launch switch. Until it is on, only PerceptionX admins see the live tab. */
export const NARRATIVE_ENABLED = import.meta.env.VITE_NARRATIVE_ENABLED === 'true';
export const NARRATIVE_LAUNCH_LABEL = 'Early 2027';
