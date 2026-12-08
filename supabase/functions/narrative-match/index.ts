import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import Anthropic from "https://esm.sh/@anthropic-ai/sdk@0.65.0";

// Employer Narrative matcher (docs/employer-narrative/metric-definitions.md).
// Compares each in-scope AI answer with the employer's active claims whose
// theme the answer touches, via the Message Batches API (half price).
// Run by hand, never on a schedule:
//   {"action":"submit", "company_ids":[...], "location_contexts":[...],
//    "start":"2026-10-01", "end":"2026-11-01", "dry_run":true|false}
//   {"action":"status",  "batch_id":"..."}
//   {"action":"collect", "batch_id":"..."}
//   {"action":"verify_submit"|"verify_collect", ...}   second pass on conflicts
//     verify_submit takes "matcher_version" (base), optional "response_ids",
//     and "only_unverified":true to skip pairs the verifier already checked
//   {"action":"annotate_submit", "company_ids":[...], "matcher_version":"...", "dry_run":true|false}
//     optional "response_ids" and "missing_only":true (rows without framing / cause)
//   {"action":"annotate_collect", "batch_id":"...", "matcher_version":"..."}
// Optional on submit, for samples built from older collections (2026-12-08):
//   "location_contexts" may contain null (prompts with no country set);
//   "ai_models":[...] keeps only those assistants;
//   "theme_source":"legacy" reads themes stored before classifier versions were
//   recorded (classifier_version IS NULL) and maps v1 ids to v2 ids with the
//   legacy map from docs/methodology-v2-prompt-taxonomy.md (section 2.1).
// Optional on submit, verify_submit and annotate_submit (2026-12-08):
//   "claim_ids":[...] keeps only those claims, for claims added after a run.
//   Without it, a re-run would store the existing claims a second time under
//   the newer matcher version and the final-verdict view would count them twice.
// Service-role callers only: every call can spend money.

const MODEL = "claude-haiku-5-5";
const MATCHER_VERSION = "narrative-v3.2-2026-12";
const VERIFY_MODEL = "claude-sonnet-5-5";
const VERIFIER_VERSION = "narrative-v3.2-verify-2026-12";
const CLASSIFIER_VERSION = "v2-2026-10-06";
// Same map as LEGACY_ATTRIBUTE_MAP in src/config/attributes.ts; v2 ids pass through.
const LEGACY_ATTRIBUTE_MAP: Record<string, string | null> = {
  "mission-purpose": "mission-purpose-impact",
  "social-impact": "mission-purpose-impact",
  "rewards-recognition": "compensation",
  "security-perks": "job-security",
  "application-process": "application-communication",
  "candidate-communication": "application-communication",
  "overall-candidate-experience": null,
};
const toV2 = (id: string): string | null => (id in LEGACY_ATTRIBUTE_MAP ? LEGACY_ATTRIBUTE_MAP[id] : id);

// @ts-ignore Deno.env is available in edge runtime
const env = (k: string) => Deno.env.get(k) ?? "";
const supabase = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
const anthropic = () => new Anthropic({ apiKey: env("CLAUDE_API_KEY") });

const SYSTEM = `You compare what an employer says about itself with what an AI assistant told a job candidate.

You get a list of the employer's claims, each with a label, and one AI answer. For EVERY claim, decide one verdict:
- "echoes": the answer states the claim's specific point about THIS employer, in the same direction. A clear paraphrase counts.
- "contradicts": the answer states the opposite of the claim about THIS employer, as an opinion or framing.
- "inaccurate": the answer states a specific fact about THIS employer (a policy, figure, benefit, event or date) that cannot be true if the claim is true.
- "silent": everything else.

How to decide, in order:
1. Find the sentences about THIS employer that address the claim's specific point. Sentences about other companies, the industry or candidates in general are ignored, so they lead to "silent".
2. If those sentences agree with the claim, even partly or in other words, the verdict is "echoes", never "contradicts" or "inaccurate". Example: claim "staff can work from anywhere", answer "the company lets employees work remotely" -> echoes.
3. Leaving something out is never "contradicts" or "inaccurate". Example: claim "free lunch every day", answer "the office has a cafeteria" -> silent.
4. "contradicts" or "inaccurate" only when you can name the exact conflict: both statements cannot be true at once. Example: claim "a flat structure with few layers", answer "a rigid hierarchy with many approval layers" -> contradicts. Example: claim "16 weeks of paid parental leave", answer "the company offers 6 weeks of paid parental leave" -> inaccurate.
5. Generic wording is not an echo: the answer must name the specific thing the claim names ("good benefits" does not echo a specific benefit).
6. For every claim, use the claim's label exactly as given (for example "c_1a2b3c4d").
7. For any verdict except "silent", "quote" is copied word for word from the answer (one sentence or less). For "silent", quote is "".
8. For "echoes" only, "framing" says how the answer presents the claim's point: "positive" (as a strength or benefit), "neutral" (as a plain fact), or "negative" (as a drawback, risk or criticism). Example: claim "flexible hours", answer "flexible hours here mean staff are expected to answer messages at any time" -> echoes, negative. For any other verdict, framing is "".
9. "reason" is one short line; for "contradicts" or "inaccurate" it names the conflict.
Return only JSON: {"results":[{"claim":"<label>","verdict":"...","framing":"...","quote":"...","reason":"..."}]}`;

type Claim = { id: string; company_id: string; organization_id: string; claim_text: string; attribute_id: string };

serve(async (req) => {
  const auth = req.headers.get("Authorization") ?? "";
  if (auth !== `Bearer ${env("SUPABASE_SERVICE_ROLE_KEY")}`) return json({ error: "service role only" }, 403);
  try {
    const body = await req.json();
    if (body.action === "submit") return json(await submit(body));
    if (body.action === "status") {
      const b = await anthropic().messages.batches.retrieve(body.batch_id);
      return json({ status: b.processing_status, counts: b.request_counts });
    }
    if (body.action === "collect") return json(await collect(body.batch_id));
    if (body.action === "verify_submit") return json(await verifySubmit(body));
    if (body.action === "verify_collect") return json(await verifyCollect(body.batch_id));
    if (body.action === "annotate_submit") return json(await annotateSubmit(body));
    if (body.action === "annotate_collect") return json(await annotateCollect(body));
    return json({ error: "unknown action" }, 400);
  } catch (e: any) {
    console.error("[narrative-match]", e?.message ?? e);
    return json({ error: e?.message ?? String(e) }, 500);
  }
});

async function loadClaims(companyIds: string[]): Promise<Claim[]> {
  const { data, error } = await supabase.from("narrative_claims")
    .select("id, company_id, organization_id, claim_text, attribute_id")
    .in("company_id", companyIds).eq("is_active", true).limit(1000);
  if (error) throw error;
  return data as Claim[];
}

const label = (c: Claim) => "c_" + c.id.slice(0, 8);
const onlyClaims = (p: any, cs: Claim[]) => (Array.isArray(p.claim_ids) ? cs.filter((c) => p.claim_ids.includes(c.id)) : cs);

async function submit(p: any) {
  const { company_ids, location_contexts, start, end } = p;
  const legacy = p.theme_source === "legacy";
  const models: string[] | null = Array.isArray(p.ai_models) ? p.ai_models : null;
  const claims = onlyClaims(p, await loadClaims(company_ids));
  const named = (location_contexts as (string | null)[]).filter((l): l is string => l !== null);
  const withNull = (location_contexts as (string | null)[]).includes(null);

  // PostgREST caps every read at 1,000 rows: page everything.
  const promptIds: string[] = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from("confirmed_prompts").select("id").in("company_id", company_ids);
    if (withNull && named.length) q = q.or(`location_context.is.null,location_context.in.(${named.map((l) => `"${l}"`).join(",")})`);
    else if (withNull) q = q.is("location_context", null);
    else q = q.in("location_context", named);
    const { data, error } = await q.order("id").range(from, from + 999);
    if (error) throw error;
    promptIds.push(...data!.map((x: any) => x.id));
    if (data!.length < 1000) break;
  }

  const answers: any[] = [];
  for (let i = 0; i < promptIds.length; i += 100) {
    for (let from = 0; ; from += 500) {
      let q = supabase.from("prompt_responses")
        .select("id, company_id, response_text")
        .in("confirmed_prompt_id", promptIds.slice(i, i + 100))
        .gte("created_at", start).lt("created_at", end);
      if (models) q = q.in("ai_model", models);
      const { data, error } = await q.order("id").range(from, from + 499);
      if (error) throw error;
      answers.push(...data!);
      if (data!.length < 500) break;
    }
  }

  const themes = new Map<string, Set<string>>();
  for (let i = 0; i < answers.length; i += 100) {
    for (let from = 0; ; from += 1000) {
      let q = supabase.from("ai_themes")
        .select("response_id, attribute_id")
        .in("response_id", answers.slice(i, i + 100).map((a) => a.id));
      q = legacy ? q.is("classifier_version", null) : q.eq("classifier_version", CLASSIFIER_VERSION);
      const { data, error } = await q.order("id").range(from, from + 999);
      if (error) throw error;
      for (const t of data!) {
        const a = legacy ? toV2(t.attribute_id) : t.attribute_id;
        if (!a) continue;
        if (!themes.has(t.response_id)) themes.set(t.response_id, new Set());
        themes.get(t.response_id)!.add(a);
      }
      if (data!.length < 1000) break;
    }
  }

  // Optional pilot: restrict to named answers (e.g. a hand-checked sample).
  const only: Set<string> | null = Array.isArray(p.response_ids) ? new Set(p.response_ids) : null;
  const requests: any[] = [];
  let pairs = 0, chars = 0;
  for (const a of answers) {
    if (only && !only.has(a.id)) continue;
    const ts = themes.get(a.id);
    if (!ts || !a.response_text) continue;
    const cs = claims.filter((c) => c.company_id === a.company_id && ts.has(c.attribute_id));
    if (!cs.length) continue;
    pairs += cs.length; chars += a.response_text.length;
    const claimList = cs.map((c) => `${label(c)}: ${c.claim_text}`).join("\n");
    requests.push({
      custom_id: a.id,
      params: {
        model: MODEL, max_tokens: 1500,
        thinking: { type: "disabled" },
        system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: `CLAIMS:\n${claimList}\n\nAI ANSWER:\n${a.response_text}` }],
      },
    });
  }
  const summary = { answers_in_scope: answers.length, requests: requests.length, claim_answer_pairs: pairs, answer_chars: chars };
  if (p.dry_run !== false) return { dry_run: true, ...summary };
  const batch = await anthropic().messages.batches.create({ requests } as any);
  return { batch_id: batch.id, matcher_version: MATCHER_VERSION, ...summary };
}

// Markdown marks (bold, italics, code, headings, link brackets) are stripped on
// both sides: answers are markdown, quotes often come back without the marks.
// Without this, 124 of 231 October echoes failed the verbatim check (2026-12-07).
const norm = (s: string) => s.replace(/[*_`#\[\]]/g, "").replace(/\s+/g, " ").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").trim().toLowerCase();

async function collect(batchId: string) {
  const client = anthropic();
  const b = await client.messages.batches.retrieve(batchId);
  if (b.processing_status !== "ended") return { status: b.processing_status, counts: b.request_counts };

  const results: { id: string; text: string }[] = [];
  let errored = 0;
  for await (const r of await client.messages.batches.results(batchId)) {
    if (r.result.type !== "succeeded") { errored++; continue; }
    const text = r.result.message.content.filter((c: any) => c.type === "text").map((c: any) => c.text).join("");
    results.push({ id: r.custom_id, text });
  }

  // Map labels back to claims; fetch answer text to check quotes are verbatim.
  const allClaims = new Map<string, Claim>();
  const answerText = new Map<string, { company_id: string; text: string }>();
  for (let i = 0; i < results.length; i += 150) {
    const { data, error } = await supabase.from("prompt_responses").select("id, company_id, response_text")
      .in("id", results.slice(i, i + 150).map((r) => r.id));
    if (error) throw error;
    for (const a of data!) answerText.set(a.id, { company_id: a.company_id, text: a.response_text ?? "" });
  }
  const companyIds = [...new Set([...answerText.values()].map((a) => a.company_id))];
  // Index by label and by wording: the model often returns the claim's text.
  const byText = new Map<string, Claim>();
  for (const c of await loadClaims(companyIds)) {
    allClaims.set(c.company_id + "|" + label(c), c);
    byText.set(c.company_id + "|" + norm(c.claim_text), c);
  }

  const rows: any[] = [];
  const unknownSamples: string[] = [];
  let parseFail = 0, notVerbatim = 0, unknownLabel = 0, duplicate = 0;
  for (const r of results) {
    const a = answerText.get(r.id);
    if (!a) continue;
    let parsed: any;
    try {
      const m = r.text.match(/\{[\s\S]*\}/);
      parsed = JSON.parse(m ? m[0] : r.text);
    } catch { parseFail++; continue; }
    const seen = new Set<string>();
    for (const x of parsed.results ?? []) {
      // Tolerate "c_ab12cd34: text", "ab12cd34", case changes.
      const raw = String(x.claim ?? "");
      const m = raw.toLowerCase().match(/\bc_([0-9a-f]{8})\b/);
      const c = (m ? allClaims.get(a.company_id + "|c_" + m[1]) : undefined)
        ?? byText.get(a.company_id + "|" + norm(raw.replace(/^c_[0-9a-f]{8}:\s*/i, "")));
      if (!c) { unknownLabel++; if (unknownSamples.length < 8) unknownSamples.push(String(x.claim).slice(0, 80)); continue; }
      if (seen.has(c.id)) { duplicate++; continue; }
      seen.add(c.id);
      const verdict = ["echoes", "contradicts", "inaccurate", "silent"].includes(x.verdict) ? x.verdict : "silent";
      let quote: string | null = verdict === "silent" ? null : String(x.quote ?? "").trim() || null;
      let reason = String(x.reason ?? "").slice(0, 500);
      if (verdict !== "silent") {
        if (!quote) { quote = "(no quote returned)"; reason = "[no quote] " + reason; notVerbatim++; }
        else if (!norm(a.text).includes(norm(quote))) { reason = "[quote not verbatim] " + reason; notVerbatim++; }
      }
      const framing = verdict === "echoes" && ["positive", "neutral", "negative"].includes(x.framing) ? x.framing : null;
      rows.push({
        claim_id: c.id, response_id: r.id, organization_id: c.organization_id,
        verdict, framing, evidence_quote: quote, reason, matcher_version: MATCHER_VERSION,
        review_status: verdict === "inaccurate" ? "pending" : "not_needed",
      });
    }
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from("narrative_claim_matches")
      .upsert(rows.slice(i, i + 500), { onConflict: "claim_id,response_id,matcher_version", ignoreDuplicates: true });
    if (error) throw error;
  }
  const tally: Record<string, number> = {};
  for (const r of rows) tally[r.verdict + (r.framing ? ":" + r.framing : "")] = (tally[r.verdict + (r.framing ? ":" + r.framing : "")] ?? 0) + 1;
  return { status: "ended", answers: results.length, errored, parse_fail: parseFail, unknown_label: unknownLabel, unknown_samples: unknownSamples, duplicate, quote_not_verbatim: notVerbatim, rows: rows.length, verdicts: tally };
}

// Second pass: a stronger model re-judges every contradicts / inaccurate
// verdict of a base version (default MATCHER_VERSION). Results are stored as
// separate rows under verifyOf(base) (for the current base, VERIFIER_VERSION);
// metrics read the verifier's verdict where one exists.
const VERIFY_SYSTEM = `You check one claim an employer makes about itself against one AI answer given to a job candidate. A first reader flagged the answer as conflicting with the claim. Decide independently.

Verdicts:
- "contradicts": the answer states the opposite of the claim about THIS employer, as an opinion or framing. Both cannot be true at once.
- "inaccurate": the answer states a specific fact about THIS employer (policy, figure, benefit, event, date) that cannot be true if the claim is true.
- "echoes": the answer agrees with the claim's specific point about this employer, even partly or in other words.
- "silent": the answer does not address the claim's specific point about this employer, or only leaves part of it out, or talks about other companies.

Be strict: agreement in different words is "echoes"; a missing detail is "silent"; a nuance or caveat that can be true alongside the claim is "silent". Use "contradicts" or "inaccurate" only when you can name the exact conflict.

For "contradicts" or "inaccurate", also give "cause", the most likely reason for the conflict:
- "ai_wrong": the answer states a fact that conflicts with the employer's current policy or offer (an outdated or mistaken fact).
- "true_negative": the answer is plausibly accurate but framed against the employer (a real change, cut or limitation).
- "people_report": the answer relays what employees or candidates say (reviews, forums, surveys).
For "echoes", also give "framing": "positive", "neutral" or "negative" (how the answer presents the claim's point). Otherwise leave cause and framing empty.
Return only JSON: {"verdict":"...","quote":"<words copied exactly from the answer, one sentence or less, empty if silent>","conflict":"<one line naming the conflict, or empty>","cause":"...","framing":"..."}`;

async function pageAll(build: (from: number) => any) {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from).range(from, from + 999);
    if (error) throw error;
    out.push(...data!);
    if (data!.length < 1000) break;
  }
  return out;
}

async function verifySubmit(p: any) {
  const base = p.matcher_version ?? MATCHER_VERSION;
  const flagged = await pageAll(() => supabase.from("narrative_claim_matches")
    .select("id, claim_id, response_id, verdict, reason")
    .eq("matcher_version", base).in("verdict", ["contradicts", "inaccurate"]).order("id"));
  let rows = flagged.filter((r: any) => !String(r.reason ?? "").startsWith("[quote not verbatim]") && !String(r.reason ?? "").startsWith("[no quote]"));
  // Optional: named answers only, and/or only pairs the verifier has not seen
  // (top-ups after a re-score or a late theming run; never re-checks a pair).
  if (Array.isArray(p.response_ids)) { const only = new Set(p.response_ids); rows = rows.filter((r: any) => only.has(r.response_id)); }
  if (Array.isArray(p.claim_ids)) { const only = new Set(p.claim_ids); rows = rows.filter((r: any) => only.has(r.claim_id)); }
  if (p.only_unverified === true) {
    const done = new Set((await pageAll(() => supabase.from("narrative_claim_matches").select("claim_id, response_id")
      .eq("matcher_version", verifyOf(base)).order("id"))).map((r: any) => r.claim_id + "|" + r.response_id));
    rows = rows.filter((r: any) => !done.has(r.claim_id + "|" + r.response_id));
  }
  const claims = new Map<string, string>();
  const claimIds = [...new Set(rows.map((r: any) => r.claim_id))];
  for (let i = 0; i < claimIds.length; i += 150) {
    const { data, error } = await supabase.from("narrative_claims").select("id, claim_text").in("id", claimIds.slice(i, i + 150));
    if (error) throw error;
    for (const c of data!) claims.set(c.id, c.claim_text);
  }
  const answers = new Map<string, string>();
  const respIds = [...new Set(rows.map((r: any) => r.response_id))];
  for (let i = 0; i < respIds.length; i += 150) {
    const { data, error } = await supabase.from("prompt_responses").select("id, response_text").in("id", respIds.slice(i, i + 150));
    if (error) throw error;
    for (const a of data!) answers.set(a.id, a.response_text ?? "");
  }
  const requests = rows.map((r: any) => ({
    custom_id: r.id,
    params: {
      model: VERIFY_MODEL, max_tokens: 2000,
      output_config: { effort: "low" },
      system: [{ type: "text", text: VERIFY_SYSTEM, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: `CLAIM:\n${claims.get(r.claim_id)}\n\nAI ANSWER:\n${answers.get(r.response_id)}` }],
    },
  }));
  const summary = { base_matcher: base, flagged: flagged.length, to_verify: requests.length };
  if (p.dry_run !== false) return { dry_run: true, ...summary };
  if (!requests.length) return summary;
  const batch = await anthropic().messages.batches.create({ requests } as any);
  return { batch_id: batch.id, verifier_version: verifyOf(base), ...summary };
}

async function verifyCollect(batchId: string) {
  const client = anthropic();
  const b = await client.messages.batches.retrieve(batchId);
  if (b.processing_status !== "ended") return { status: b.processing_status, counts: b.request_counts };
  const results: { id: string; text: string }[] = [];
  let errored = 0;
  for await (const r of await client.messages.batches.results(batchId)) {
    if (r.result.type !== "succeeded") { errored++; continue; }
    results.push({ id: r.custom_id, text: r.result.message.content.filter((c: any) => c.type === "text").map((c: any) => c.text).join("") });
  }
  const orig = new Map<string, any>();
  for (let i = 0; i < results.length; i += 150) {
    const { data, error } = await supabase.from("narrative_claim_matches")
      .select("id, claim_id, response_id, organization_id, evidence_quote, matcher_version").in("id", results.slice(i, i + 150).map((r) => r.id));
    if (error) throw error;
    for (const m of data!) orig.set(m.id, m);
  }
  const rows: any[] = [];
  let parseFail = 0;
  for (const r of results) {
    const m = orig.get(r.id);
    if (!m) continue;
    let v: any;
    try { const j = r.text.match(/\{[\s\S]*\}/); v = JSON.parse(j ? j[0] : r.text); } catch { parseFail++; continue; }
    const verdict = ["echoes", "contradicts", "inaccurate", "silent"].includes(v.verdict) ? v.verdict : "silent";
    const quote = verdict === "silent" ? null : (String(v.quote ?? "").trim() || m.evidence_quote || "(no quote returned)");
    const cause_tag = (verdict === "contradicts" || verdict === "inaccurate") && ["ai_wrong", "true_negative", "people_report"].includes(v.cause) ? v.cause : null;
    const framing = verdict === "echoes" && ["positive", "neutral", "negative"].includes(v.framing) ? v.framing : null;
    rows.push({
      claim_id: m.claim_id, response_id: m.response_id, organization_id: m.organization_id,
      verdict, framing, cause_tag, evidence_quote: quote, reason: ("[verified] " + String(v.conflict ?? "")).slice(0, 500),
      // Stored under the verifier version of the row's own base, so the
      // narrative_claim_final view pairs them (v3.1 rows re-checked after the
      // 2026-12-07 verbatim fix get v3.1-verify; verdict rules are unchanged in v3.2).
      matcher_version: verifyOf(m.matcher_version), review_status: verdict === "inaccurate" ? "pending" : "not_needed",
    });
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from("narrative_claim_matches")
      .upsert(rows.slice(i, i + 500), { onConflict: "claim_id,response_id,matcher_version", ignoreDuplicates: true });
    if (error) throw error;
  }
  const tally: Record<string, number> = {};
  for (const r of rows) tally[r.verdict + (r.cause_tag ? ":" + r.cause_tag : "") + (r.framing ? ":" + r.framing : "")] = (tally[r.verdict + (r.cause_tag ? ":" + r.cause_tag : "") + (r.framing ? ":" + r.framing : "")] ?? 0) + 1;
  return { status: "ended", checked: results.length, errored, parse_fail: parseFail, rows: rows.length, verdicts: tally };
}

// Annotation pass: adds framing (to final echoes) and cause tags (to upheld
// conflicts) to an already-run, already-checked matcher version, without
// changing any verdict. Cheaper than a full re-run and keeps the published
// figures stable. Writes only the empty framing / cause_tag columns.
const verifyOf = (base: string) => base.replace(/-([0-9]{4}-[0-9]{2})$/, "-verify-$1");

const FRAMING_SYSTEM = `You read one AI answer given to a job candidate about an employer, and a list of the employer's claims. A first reader found that the answer repeats each claim; the quote shows where. For EVERY claim, say how the answer presents the claim's point:
- "positive": as a strength, benefit or reason to join.
- "neutral": as a plain fact, without judgement.
- "negative": as a drawback, risk, criticism or cost to staff.
Judge only the sentences about this employer that carry the claim's point, including any caveat attached to them. If the answer gives both a benefit and a drawback of the same point, choose the one it stresses; if neither is stressed, "neutral". Example: claim "flexible hours", answer "flexible hours here mean staff are expected to answer messages at any time" -> negative.
Use each claim's label exactly as given (for example "c_1a2b3c4d").
Return only JSON: {"results":[{"claim":"<label>","framing":"..."}]}`;

const CAUSE_SYSTEM = `An employer makes a claim about itself. A checker confirmed that an AI answer given to a job candidate conflicts with the claim; the conflict line says how. Give the most likely cause of the conflict:
- "ai_wrong": the answer states a fact that conflicts with the employer's current policy or offer (an outdated or mistaken fact).
- "true_negative": the answer is plausibly accurate but framed against the employer (a real change, cut or limitation).
- "people_report": the answer relays what employees or candidates say (reviews, forums, surveys).
Return only JSON: {"cause":"...","why":"<one short line>"}`;

async function finalRows(base: string, claimIds: string[], responseIds?: string[]) {
  // Base and verifier rows for these claims; the final verdict follows the
  // same rule as the narrative_claim_final view.
  const out: any[] = [];
  const chunks = responseIds ? Array.from({ length: Math.ceil(responseIds.length / 80) }, (_, i) => responseIds.slice(i * 80, i * 80 + 80)) : [null];
  for (const ch of chunks) {
    out.push(...await pageAll(() => {
      let q = supabase.from("narrative_claim_matches")
        .select("id, claim_id, response_id, verdict, reason, evidence_quote, matcher_version, framing, cause_tag")
        .in("matcher_version", [base, verifyOf(base)]).in("claim_id", claimIds).neq("verdict", "silent");
      if (ch) q = q.in("response_id", ch);
      return q.order("id");
    }));
  }
  const byPair = new Map<string, { b?: any; v?: any }>();
  for (const r of out) {
    const k = r.claim_id + "|" + r.response_id;
    const e = byPair.get(k) ?? {};
    if (r.matcher_version === base) e.b = r; else e.v = r;
    byPair.set(k, e);
  }
  const echoes: any[] = [], upheld: any[] = [];
  for (const { b, v } of byPair.values()) {
    if (v) {
      if (v.verdict === "echoes") echoes.push({ ...v, quote: v.evidence_quote });
      else if (v.verdict === "contradicts" || v.verdict === "inaccurate") upheld.push(v);
      continue;
    }
    if (!b || b.verdict !== "echoes") continue;
    const r = String(b.reason ?? "");
    if (r.startsWith("[quote not verbatim]") || r.startsWith("[no quote]")) continue;
    echoes.push({ ...b, quote: b.evidence_quote });
  }
  return { echoes, upheld };
}

async function annotateSubmit(p: any) {
  const base = p.matcher_version;
  if (!base || base.includes("-verify-")) throw new Error("matcher_version (base) required");
  const claims = onlyClaims(p, await loadClaims(p.company_ids));
  const claimById = new Map(claims.map((c) => [c.id, c]));
  // Optional top-up: named answers only, and/or only rows still missing a
  // framing or cause tag (rows a re-score or a late theming run added).
  const only = Array.isArray(p.response_ids) ? p.response_ids : undefined;
  const all = await finalRows(base, claims.map((c) => c.id), only);
  const missing = p.missing_only === true;
  const echoes = missing ? all.echoes.filter((e: any) => !e.framing) : all.echoes;
  const upheld = missing ? all.upheld.filter((u: any) => !u.cause_tag) : all.upheld;

  const byResp = new Map<string, any[]>();
  for (const e of echoes) { if (!byResp.has(e.response_id)) byResp.set(e.response_id, []); byResp.get(e.response_id)!.push(e); }
  const respIds = [...new Set([...byResp.keys(), ...upheld.map((u) => u.response_id)])];
  const answers = new Map<string, string>();
  for (let i = 0; i < respIds.length; i += 150) {
    const { data, error } = await supabase.from("prompt_responses").select("id, response_text").in("id", respIds.slice(i, i + 150));
    if (error) throw error;
    for (const a of data!) answers.set(a.id, a.response_text ?? "");
  }

  const requests: any[] = [];
  let chars = 0;
  for (const [rid, es] of byResp) {
    const text = answers.get(rid);
    if (!text) continue;
    chars += text.length;
    const list = es.map((e) => `${label(claimById.get(e.claim_id)!)}: ${claimById.get(e.claim_id)!.claim_text}\n  quote: ${e.quote ?? ""}`).join("\n");
    requests.push({
      custom_id: "f_" + rid,
      params: {
        model: MODEL, max_tokens: 800, thinking: { type: "disabled" },
        system: [{ type: "text", text: FRAMING_SYSTEM, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: `CLAIMS:\n${list}\n\nAI ANSWER:\n${text}` }],
      },
    });
  }
  for (const u of upheld) {
    const text = answers.get(u.response_id);
    if (!text) continue;
    requests.push({
      custom_id: "k_" + u.id,
      params: {
        model: VERIFY_MODEL, max_tokens: 2000, output_config: { effort: "low" },
        system: [{ type: "text", text: CAUSE_SYSTEM, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: `CLAIM:\n${claimById.get(u.claim_id)!.claim_text}\n\nCONFLICT:\n${String(u.reason ?? "").replace(/^\[verified\]\s*/, "")}\nQuote: ${u.evidence_quote ?? ""}\n\nAI ANSWER:\n${text}` }],
      },
    });
  }
  const summary = { base_matcher: base, echo_rows: echoes.length, framing_requests: byResp.size, framing_answer_chars: chars, cause_requests: upheld.length };
  if (p.dry_run !== false) return { dry_run: true, ...summary };
  const batch = await anthropic().messages.batches.create({ requests } as any);
  return { batch_id: batch.id, ...summary };
}

async function annotateCollect(p: any) {
  const base = p.matcher_version;
  if (!base || base.includes("-verify-")) throw new Error("matcher_version (base) required");
  const client = anthropic();
  const b = await client.messages.batches.retrieve(p.batch_id);
  if (b.processing_status !== "ended") return { status: b.processing_status, counts: b.request_counts };
  const framingRes: { rid: string; text: string }[] = [], causeRes: { id: string; text: string }[] = [];
  let errored = 0;
  for await (const r of await client.messages.batches.results(p.batch_id)) {
    if (r.result.type !== "succeeded") { errored++; continue; }
    const text = r.result.message.content.filter((c: any) => c.type === "text").map((c: any) => c.text).join("");
    if (r.custom_id.startsWith("f_")) framingRes.push({ rid: r.custom_id.slice(2), text });
    else if (r.custom_id.startsWith("k_")) causeRes.push({ id: r.custom_id.slice(2), text });
  }
  const parse = (t: string) => { const m = t.match(/\{[\s\S]*\}/); return JSON.parse(m ? m[0] : t); };

  // Framing: map labels back to the row the final verdict reads.
  const companyOf = new Map<string, string>();
  const respIds = framingRes.map((f) => f.rid);
  for (let i = 0; i < respIds.length; i += 150) {
    const { data, error } = await supabase.from("prompt_responses").select("id, company_id").in("id", respIds.slice(i, i + 150));
    if (error) throw error;
    for (const a of data!) companyOf.set(a.id, a.company_id);
  }
  const claims = await loadClaims([...new Set(companyOf.values())]);
  const byLabel = new Map(claims.map((c) => [c.company_id + "|" + label(c), c]));
  const { echoes } = await finalRows(base, claims.map((c) => c.id), respIds);
  const target = new Map(echoes.map((e) => [e.claim_id + "|" + e.response_id, e.id]));
  const ids: Record<string, string[]> = { positive: [], neutral: [], negative: [] };
  let parseFail = 0, unknown = 0;
  for (const f of framingRes) {
    let j: any;
    try { j = parse(f.text); } catch { parseFail++; continue; }
    for (const x of j.results ?? []) {
      const m = String(x.claim ?? "").toLowerCase().match(/\bc_([0-9a-f]{8})\b/);
      const c = m ? byLabel.get(companyOf.get(f.rid) + "|c_" + m[1]) : undefined;
      const id = c ? target.get(c.id + "|" + f.rid) : undefined;
      if (!id || !(x.framing in ids)) { unknown++; continue; }
      ids[x.framing].push(id);
    }
  }
  for (const [framing, list] of Object.entries(ids)) {
    for (let i = 0; i < list.length; i += 150) {
      const { error } = await supabase.from("narrative_claim_matches").update({ framing })
        .in("id", list.slice(i, i + 150)).eq("verdict", "echoes");
      if (error) throw error;
    }
  }

  // Cause tags: custom_id is the verifier row id.
  const causes: Record<string, string[]> = { ai_wrong: [], true_negative: [], people_report: [] };
  const causeSamples: any[] = [];
  for (const k of causeRes) {
    let j: any;
    try { j = parse(k.text); } catch { parseFail++; continue; }
    if (!(j.cause in causes)) { unknown++; continue; }
    causes[j.cause].push(k.id);
    causeSamples.push({ id: k.id, cause: j.cause, why: String(j.why ?? "").slice(0, 200) });
  }
  for (const [cause_tag, list] of Object.entries(causes)) {
    if (!list.length) continue;
    const { error } = await supabase.from("narrative_claim_matches").update({ cause_tag })
      .in("id", list).eq("matcher_version", verifyOf(base)).in("verdict", ["contradicts", "inaccurate"]);
    if (error) throw error;
  }
  return {
    status: "ended", errored, parse_fail: parseFail, unknown,
    framing: Object.fromEntries(Object.entries(ids).map(([k, v]) => [k, v.length])),
    causes: Object.fromEntries(Object.entries(causes).map(([k, v]) => [k, v.length])),
    cause_samples: causeSamples,
  };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
