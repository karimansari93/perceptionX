// Employer Narrative maths. Synthetic data only: no client claims or answers.
import { describe, expect, it } from 'vitest';
import {
  alignmentBand,
  cleanQuote,
  formatPct,
  outcomeOf,
  roundToHundred,
  sourceLabel,
  summarizeNarrative,
  wilson,
  type NarrativeClaim,
  type NarrativeResponseMeta,
  type NarrativeVerdictRow,
} from './narrative';

const claim = (id: string, theme: string): NarrativeClaim => ({ id, attribute_id: theme, claim_text: `Claim ${id}` });

/** `n` answers for one claim: the first `echo` repeat it, the next `contra` contradict it. */
function rowsFor(claimId: string, n: number, echo: number, contra = 0, prefix = claimId, framing = 'positive'): NarrativeVerdictRow[] {
  return Array.from({ length: n }, (_, i) => ({
    claim_id: claimId,
    response_id: `${prefix}-${i}`,
    final_verdict: i < echo ? 'echoes' : i < echo + contra ? 'contradicts' : 'silent',
    framing: i < echo ? framing : null,
    evidence_quote: i >= echo && i < echo + contra ? `**Quote** ${i}` : null,
  }));
}

describe('outcomeOf', () => {
  it('treats a rejected inaccurate as silent and keeps pending out of the conflicts', () => {
    expect(outcomeOf({ final_verdict: 'echoes' })).toBe('echo');
    expect(outcomeOf({ final_verdict: 'contradicts' })).toBe('contradiction');
    expect(outcomeOf({ final_verdict: 'inaccurate', review_status: 'rejected' })).toBe('silent');
    expect(outcomeOf({ final_verdict: 'inaccurate', review_status: 'pending' })).toBe('inaccurate_pending');
    expect(outcomeOf({ final_verdict: 'inaccurate', review_status: 'confirmed' })).toBe('inaccurate_confirmed');
    expect(outcomeOf({ final_verdict: 'silent' })).toBe('silent');
  });
});

describe('claim status', () => {
  it('needs 10 relevant answers before giving a status', () => {
    const s = summarizeNarrative([claim('a', 'culture')], rowsFor('a', 9, 9));
    expect(s.claims[0].status).toBe('Not enough data');
  });

  it('marks a claim Aligned at 20% repeated, and Gap below it', () => {
    const s = summarizeNarrative(
      [claim('a', 'culture'), claim('b', 'career')],
      [...rowsFor('a', 10, 2), ...rowsFor('b', 10, 1)],
    );
    expect(s.claims.find((c) => c.claim.id === 'a')?.status).toBe('Aligned');
    expect(s.claims.find((c) => c.claim.id === 'b')?.status).toBe('Gap');
  });

  it('marks Aligned but negative when the repeats are mostly framed negatively', () => {
    const s = summarizeNarrative([claim('a', 'culture')], rowsFor('a', 10, 4, 0, 'a', 'negative'));
    expect(s.claims[0].status).toBe('Aligned but negative');
  });

  it('needs contradictions to outnumber repeats for a Contradiction', () => {
    const s = summarizeNarrative(
      [claim('a', 'culture'), claim('b', 'career')],
      [...rowsFor('a', 10, 1, 3), ...rowsFor('b', 10, 3, 3)],
    );
    expect(s.claims.find((c) => c.claim.id === 'a')?.status).toBe('Contradiction');
    expect(s.claims.find((c) => c.claim.id === 'b')?.status).toBe('Aligned');
  });

  it('flags a claim as borderline when its range crosses the 20% line', () => {
    const s = summarizeNarrative([claim('a', 'culture')], rowsFor('a', 20, 5));
    expect(s.claims[0].borderline).toBe(true);
    const sure = summarizeNarrative([claim('a', 'culture')], rowsFor('a', 200, 150));
    expect(sure.claims[0].borderline).toBe(false);
  });
});

describe('headline alignment', () => {
  it('averages themes, counting an answer once per theme', () => {
    // Culture: two claims on the same 10 answers; 4 answers repeat one of them.
    const culture = [
      ...rowsFor('c1', 10, 2, 0, 'r'),
      ...rowsFor('c2', 10, 0, 0, 'r').map((r, i) => (i >= 2 && i < 4 ? { ...r, final_verdict: 'echoes', framing: 'positive' } : r)),
    ];
    // Career: 10 other answers, 1 repeats.
    const career = rowsFor('k1', 10, 1, 0, 'q');
    const s = summarizeNarrative([claim('c1', 'culture'), claim('c2', 'culture'), claim('k1', 'career')], [...culture, ...career]);
    expect(s.themes.find((t) => t.theme === 'culture')).toMatchObject({ answers: 10, alignment: 40 });
    expect(s.themes.find((t) => t.theme === 'career')).toMatchObject({ answers: 10, alignment: 10 });
    expect(s.alignment).toBe(25);
    expect(s.answers).toBe(20);
    expect(s.singlePool).toBe(25);
  });

  it('ignores verdicts for claims that are not loaded (unpublished for clients)', () => {
    const s = summarizeNarrative([claim('a', 'culture')], [...rowsFor('a', 10, 5), ...rowsFor('hidden', 10, 0)]);
    expect(s.answers).toBe(10);
    expect(s.alignment).toBe(50);
  });

  it('splits by assistant and question type from the answer details', () => {
    const rows = rowsFor('a', 10, 4);
    const meta: NarrativeResponseMeta[] = rows.map((r, i) => ({
      id: r.response_id,
      ai_model: i % 2 ? 'model-b' : 'model-a',
      prompt_type: 'experience',
    }));
    const s = summarizeNarrative([claim('a', 'culture')], rows, meta);
    expect(s.byModel.map((m) => [m.key, m.alignment, m.answers])).toEqual([
      ['model-a', 40, 5],
      ['model-b', 40, 5],
    ]);
    expect(s.byQuestionType[0]).toMatchObject({ key: 'experience', alignment: 40, answers: 10, thinThemes: 1 });
  });
});

describe('what AI gets wrong', () => {
  it('shows one example per conflicted claim, most conflicted first, preferring a sourced answer', () => {
    const rowsA = rowsFor('a', 10, 1, 2);
    const rowsB = rowsFor('b', 10, 0, 5);
    const meta: NarrativeResponseMeta[] = [{ id: 'a-2', ai_model: 'model-a', sources: ['example.com'] }];
    const s = summarizeNarrative([claim('a', 'culture'), claim('b', 'career')], [...rowsA, ...rowsB], meta);
    expect(s.wrong.map((w) => [w.claim.id, w.share])).toEqual([
      ['b', 50],
      ['a', 20],
    ]);
    const a = s.wrong.find((w) => w.claim.id === 'a')!;
    expect(a.sources).toEqual(['example.com']);
    expect(a.quote).toBe('Quote 2');
    expect(a.kind).toBe('Contradiction');
  });

  it('shows a confirmed inaccuracy but not a pending one', () => {
    const rows: NarrativeVerdictRow[] = [
      ...rowsFor('a', 10, 3),
      { claim_id: 'a', response_id: 'x1', final_verdict: 'inaccurate', review_status: 'pending', evidence_quote: 'pending' },
    ];
    expect(summarizeNarrative([claim('a', 'culture')], rows).wrong).toHaveLength(0);
    rows[rows.length - 1] = { ...rows[rows.length - 1], review_status: 'confirmed' };
    const s = summarizeNarrative([claim('a', 'culture')], rows);
    expect(s.wrong[0]).toMatchObject({ kind: 'Inaccurate', quote: 'pending' });
  });
});

describe('helpers', () => {
  it('rounds status shares so they add to 100', () => {
    expect(roundToHundred([100 / 3, 100 / 3, 100 / 3])).toEqual([34, 33, 33]);
    expect(roundToHundred([64.3, 35.7]).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('gives a sensible Wilson range', () => {
    const [lo, hi] = wilson(5, 10);
    expect(lo).toBeCloseTo(23.7, 1);
    expect(hi).toBeCloseTo(76.3, 1);
    expect(wilson(0, 0)).toEqual([0, 0]);
  });

  it('formats for client copy', () => {
    expect(formatPct(61.66)).toBe('62%');
    expect(formatPct(null)).toBe('n/a');
    expect(cleanQuote('**Bold** text')).toBe('Bold text');
    expect(sourceLabel('job_ad')).toBe('Job ads');
    expect(alignmentBand(60)).toBe('high');
    expect(alignmentBand(40)).toBe('mid');
    expect(alignmentBand(39.9)).toBe('low');
  });
});

describe('demo company', () => {
  it('is fixed, made up and shows every status a client could see', async () => {
    const { buildDemoNarrative, DEMO_COMPANY_NAME } = await import('./narrativeDemo');
    const a = buildDemoNarrative();
    const b = buildDemoNarrative();
    expect(DEMO_COMPANY_NAME).toBe('Quillmont');
    expect(a.summary?.alignment).toBe(b.summary?.alignment);
    const statuses = new Set(a.summary?.claims.map((c) => c.status));
    for (const s of ['Aligned', 'Aligned but negative', 'Gap', 'Contradiction']) expect(statuses.has(s as never)).toBe(true);
    expect(a.summary?.wrong.length).toBeGreaterThan(0);
    expect(a.summary?.claims.some((c) => c.borderline)).toBe(true);
    expect(a.publishedClaims).toBe(a.claims.length);
  });
});
