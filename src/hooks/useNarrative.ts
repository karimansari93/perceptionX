// Loads one company's Employer Narrative data for the Narrative tab and turns
// it into the figures the briefs use (src/lib/narrative.ts).
//
// Reads only; row-level security decides what comes back. A client sees
// published claims and reviewed conflicts only; a PerceptionX admin sees
// everything, which is what the pre-launch preview relies on.
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import {
  NARRATIVE_MATCHER_VERSIONS,
  cleanDomain,
  outcomeOf,
  summarizeNarrative,
  type NarrativeClaim,
  type NarrativeResponseMeta,
  type NarrativeSummary,
  type NarrativeVerdictRow,
} from '@/lib/narrative';

const db = supabase as any;
const PAGE = 1000;
const ID_CHUNK = 150; // keeps each `in (...)` filter well inside URL limits

export interface NarrativeData {
  claims: NarrativeClaim[];
  publishedClaims: number;
  summary: NarrativeSummary | null;
  models: string[];
  period: { from: string; to: string } | null;
}

function chunks<T>(xs: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
}

async function loadVerdicts(claimIds: string[]): Promise<NarrativeVerdictRow[]> {
  const rows: NarrativeVerdictRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from('narrative_claim_final')
      .select('claim_id, response_id, final_verdict, framing, review_status, evidence_quote, cause_tag')
      .in('claim_id', claimIds)
      .in('matcher_version', [...NARRATIVE_MATCHER_VERSIONS])
      .order('response_id')
      .order('claim_id')
      .range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...((data ?? []) as NarrativeVerdictRow[]));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

async function loadResponseMeta(responseIds: string[], conflictIds: Set<string>): Promise<{ meta: NarrativeResponseMeta[]; dates: string[] }> {
  const base: { id: string; ai_model: string | null; confirmed_prompt_id: string | null; created_at: string | null }[] = [];
  for (const ids of chunks(responseIds, ID_CHUNK)) {
    const { data, error } = await db
      .from('prompt_responses')
      .select('id, ai_model, confirmed_prompt_id, created_at')
      .in('id', ids);
    if (error) throw error;
    base.push(...(data ?? []));
  }

  const promptIds = [...new Set(base.map((r) => r.confirmed_prompt_id).filter(Boolean))] as string[];
  const promptType = new Map<string, string | null>();
  for (const ids of chunks(promptIds, ID_CHUNK)) {
    const { data, error } = await db.from('confirmed_prompts').select('id, prompt_type').in('id', ids);
    if (error) throw error;
    for (const p of data ?? []) promptType.set(p.id, p.prompt_type ?? null);
  }

  // Cited domains only for the few answers that conflict with a claim.
  const sources = new Map<string, string[]>();
  for (const ids of chunks([...conflictIds], ID_CHUNK)) {
    const { data, error } = await db.from('prompt_responses').select('id, canonical_citations').in('id', ids);
    if (error) throw error;
    for (const r of data ?? []) {
      const list = Array.isArray(r.canonical_citations) ? r.canonical_citations : [];
      const domains: string[] = [];
      for (const c of list) {
        const d = cleanDomain(typeof c === 'string' ? c : c?.domain);
        if (d && !domains.includes(d)) domains.push(d);
      }
      sources.set(r.id, domains);
    }
  }

  return {
    meta: base.map((r) => ({
      id: r.id,
      ai_model: r.ai_model,
      prompt_type: r.confirmed_prompt_id ? promptType.get(r.confirmed_prompt_id) ?? null : null,
      sources: sources.get(r.id),
    })),
    dates: base.map((r) => r.created_at).filter(Boolean) as string[],
  };
}

export async function fetchNarrative(companyId: string): Promise<NarrativeData> {
  const { data: claimRows, error } = await db
    .from('narrative_claims')
    .select('id, attribute_id, claim_text, source_type, source_url, published_at')
    .eq('company_id', companyId)
    .eq('is_active', true);
  if (error) throw error;
  const claims = (claimRows ?? []) as NarrativeClaim[];
  const publishedClaims = claims.filter((c) => c.published_at).length;
  if (!claims.length) return { claims, publishedClaims, summary: null, models: [], period: null };

  const verdicts = await loadVerdicts(claims.map((c) => c.id));
  if (!verdicts.length) return { claims, publishedClaims, summary: null, models: [], period: null };

  const responseIds = [...new Set(verdicts.map((v) => v.response_id))];
  const conflictIds = new Set(
    verdicts
      .filter((v) => {
        const o = outcomeOf(v);
        return o === 'contradiction' || o === 'inaccurate_confirmed';
      })
      .map((v) => v.response_id),
  );
  const { meta, dates } = await loadResponseMeta(responseIds, conflictIds);
  const sorted = [...dates].sort();

  return {
    claims,
    publishedClaims,
    summary: summarizeNarrative(claims, verdicts, meta),
    models: [...new Set(meta.map((m) => m.ai_model).filter(Boolean))] as string[],
    period: sorted.length ? { from: sorted[0], to: sorted[sorted.length - 1] } : null,
  };
}

export function useNarrative(companyId: string | null | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ['narrative', companyId],
    queryFn: () => fetchNarrative(companyId as string),
    enabled: Boolean(companyId) && enabled,
    staleTime: 30 * 60 * 1000,
  });
}
