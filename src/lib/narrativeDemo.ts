// Demo company for the Narrative tab (Karim, 2026-12-08: "use a made up
// company for demos"). Quillmont is invented, and so is every claim, quote
// and figure here, so a demo never shows a client's data. The rows run
// through the same summarizeNarrative as real data, so the page behaves
// exactly as it will for a client. The page labels the figures as
// illustrative; never put them in a report or public content as findings.
import {
  summarizeNarrative,
  type NarrativeClaim,
  type NarrativeData,
  type NarrativeResponseMeta,
  type NarrativeVerdictRow,
} from './narrative';

export const DEMO_COMPANY_NAME = 'Quillmont';

interface DemoClaim {
  id: string;
  theme: string;
  text: string;
  source: 'career_site' | 'job_ad';
  /** Chance an answer on the theme repeats the claim, before assistant and question mix. */
  echo: number;
  /** Chance an answer on the theme contradicts it. */
  contra?: number;
  /** Share of repeats framed as a drawback. */
  negative?: number;
  /** Contradicting answers, word for word, with the sites those answers cited. */
  quotes?: { text: string; sources: string[] }[];
}

// Answers relevant to each theme (theme sizes differ, as in real collections).
const THEME_ANSWERS: Record<string, number> = {
  'mission-purpose-impact': 150,
  'company-culture': 120,
  compensation: 90,
  'wellbeing-balance': 80,
  'career-opportunities': 64,
  inclusion: 34,
  innovation: 24,
};

const CLAIMS: DemoClaim[] = [
  { id: 'q1', theme: 'mission-purpose-impact', text: 'Making money simple for small businesses everywhere', source: 'career_site', echo: 0.62 },
  { id: 'q2', theme: 'mission-purpose-impact', text: 'Every employee gives two paid volunteering days a year', source: 'career_site', echo: 0.09 },
  { id: 'q3', theme: 'company-culture', text: 'Small teams with real ownership, shipping every week', source: 'career_site', echo: 0.44 },
  {
    id: 'q4', theme: 'company-culture', text: 'A calm, no-heroics culture with sustainable deadlines', source: 'career_site', echo: 0.07, contra: 0.26,
    quotes: [
      { text: 'Reviews describe a "move fast" environment where crunch before launches is common and on-call rotations can be demanding.', sources: ['glassdoor.com', 'reddit.com', 'teamblind.com'] },
      { text: 'Several employees mention long hours around product releases.', sources: ['indeed.com', 'glassdoor.com'] },
    ],
  },
  { id: 'q5', theme: 'compensation', text: 'Equity for every employee, from day one', source: 'job_ad', echo: 0.3, negative: 0.65 },
  {
    id: 'q6', theme: 'compensation', text: 'Pay in the top quarter of the market', source: 'career_site', echo: 0.12, contra: 0.08,
    quotes: [{ text: 'Base salaries are reported to sit slightly below larger fintech competitors, with equity making up the difference.', sources: ['levels.fyi', 'glassdoor.com'] }],
  },
  { id: 'q7', theme: 'wellbeing-balance', text: 'Remote-first, with no required office days', source: 'job_ad', echo: 0.52 },
  {
    id: 'q8', theme: 'wellbeing-balance', text: '16 weeks of fully paid parental leave', source: 'career_site', echo: 0.15, contra: 0.05,
    quotes: [{ text: 'Parental leave is listed at around 12 weeks, which is in line with the industry average.', sources: ['comparably.com', 'indeed.com'] }],
  },
  { id: 'q9', theme: 'career-opportunities', text: 'Clear promotion paths, with reviews twice a year', source: 'career_site', echo: 0.3 },
  { id: 'q10', theme: 'career-opportunities', text: 'A yearly learning budget for every employee', source: 'career_site', echo: 0.1 },
  { id: 'q11', theme: 'inclusion', text: 'Employee resource groups with their own budgets', source: 'career_site', echo: 0.42 },
  { id: 'q12', theme: 'innovation', text: 'Engineers spend a tenth of their time on projects they choose', source: 'job_ad', echo: 0.5 },
];

const MODELS = ['openai', 'perplexity', 'google-ai-mode', 'google-ai-overviews'] as const;
const MODEL_FACTOR: Record<string, number> = { openai: 1, perplexity: 1.08, 'google-ai-mode': 0.82, 'google-ai-overviews': 1.12 };
const QUESTION_TYPES: [string, number][] = [['experience', 0.45], ['competitive', 0.3], ['informational', 0.17], ['discovery', 0.08]];
const TYPE_FACTOR: Record<string, number> = { experience: 1.1, competitive: 1, informational: 1.15, discovery: 0.35 };

/** Small seeded generator, so the demo shows the same figures every time. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildDemoNarrative(): NarrativeData {
  const rand = mulberry32(20261208);
  const claims: NarrativeClaim[] = CLAIMS.map((c) => ({
    id: c.id,
    attribute_id: c.theme,
    claim_text: c.text,
    source_type: c.source,
    source_url: null,
    published_at: '2026-12-01T00:00:00Z',
  }));

  const responses: NarrativeResponseMeta[] = [];
  const verdicts: NarrativeVerdictRow[] = [];
  for (const [theme, n] of Object.entries(THEME_ANSWERS)) {
    const onTheme = CLAIMS.filter((c) => c.theme === theme);
    for (let i = 0; i < n; i++) {
      const id = `${theme}-${i}`;
      const model = MODELS[Math.floor(rand() * MODELS.length)];
      let u = rand();
      let type = QUESTION_TYPES[0][0];
      for (const [t, w] of QUESTION_TYPES) {
        if (u < w) { type = t; break; }
        u -= w;
      }
      const meta: NarrativeResponseMeta = { id, ai_model: model, prompt_type: type };
      responses.push(meta);
      const lift = MODEL_FACTOR[model] * TYPE_FACTOR[type];
      for (const c of onTheme) {
        const r = rand();
        const pEcho = Math.min(0.95, c.echo * lift);
        const pContra = c.contra ?? 0;
        if (r < pEcho) {
          const f = rand();
          verdicts.push({ claim_id: c.id, response_id: id, final_verdict: 'echoes', framing: f < (c.negative ?? 0.03) ? 'negative' : f > 0.95 ? 'neutral' : 'positive' });
        } else if (r < pEcho + pContra) {
          const q = c.quotes?.[Math.floor(rand() * (c.quotes?.length ?? 1))];
          if (q) meta.sources = q.sources;
          verdicts.push({ claim_id: c.id, response_id: id, final_verdict: 'contradicts', evidence_quote: q?.text ?? null, cause_tag: 'people_report' });
        } else {
          verdicts.push({ claim_id: c.id, response_id: id, final_verdict: 'silent' });
        }
      }
    }
  }

  return {
    claims,
    publishedClaims: claims.length,
    summary: summarizeNarrative(claims, verdicts, responses),
    models: [...MODELS],
    period: { from: '2026-11-02T00:00:00Z', to: '2026-11-27T00:00:00Z' },
  };
}
