# Employer Narrative: metric definitions (proposed, for Karim)

Status: tables applied 2026-11-19 (Karim approved in-session; `supabase/migrations/20261119090000_employer_narrative_claims.sql`). Matching job approved at about $0.60, not yet run (waiting on claims). Aligned threshold still to confirm. Scope for the first test: United States only, Ford (Ford + Ford Credit) and Netflix, **October 2026 collection only** (Karim, 2026-11-19). No July data, so the samples show no trend arrow; the header shows the October figure alone.

## 1. What the US test has to work with (verified 2026-11-19)

| | Ford US | Netflix US |
|---|---|---|
| Market spelling in `confirmed_prompts.location_context` | `United States` | `the United States` |
| Job functions | 11 + no-function prompts | 3 (Content & Production, Product & Technology, Marketing) + no-function prompts |
| Assistants | ChatGPT, Perplexity, Google AI Mode, Google AI Overviews (no Claude) | the same four plus Claude |
| October answers | 3,263 | 1,018 |
| July answers | 2,877 | 1,009 |
| Theme version, October | all `v2-2026-10-06` | all `v2-2026-10-06` |
| Theme version, July | all `v2-2026-10-06` | mostly unversioned (NULL) |
| Rival themes stored, October | yes (roughly a third to a half of answers per assistant) | yes (roughly a third to a half) |
| Rival themes stored, July | yes | almost none |

Consequences:
- July is out of scope for this test (Karim, 2026-11-19), so no trend and no re-theming of Netflix July. The July rows above are kept for reference only.
- **The market x function grid is one row in a US-only test.** For the samples it becomes a function strip: Ford 11 cells, Netflix 3.

## 2. Definitions

Shared scope for every query: the client's companies (data-model scoping), `location_context` in the claim's market, the period's `created_at` window, themes on `classifier_version = 'v2-2026-10-06'` only.

**Relevant answer (for a claim).** An answer in the claim's company, market and function (NULL on the claim = all) that has at least one theme with the claim's `attribute_id`. Answers that never touch the theme are not counted for that claim. Known limit: an answer that echoes a claim but was themed under a different attribute is missed. I'll measure how often this happens on a sample before sign-off.

**Matcher verdict (per claim x relevant answer).** Claude Haiku 5.5 reads the full answer and the claim and returns one of:
- `echoes`: the answer states the claim or a clear equivalent
- `contradicts`: the answer says the opposite, as opinion or framing
- `inaccurate`: the answer states a specific fact (policy, number, event, date) that conflicts with the dated claim
- `silent`: the answer touches the theme but not this claim

It must return a verbatim quote for anything but `silent`. Every `inaccurate` starts as `pending` and only reaches a client after we confirm it.

**Narrative alignment % (headline, by theme; from 8 December 2026, pending Karim's sign-off).** Claims are grouped by the theme they sit on (`narrative_claims.attribute_id`). For each theme the employer makes at least one active claim on, theme alignment = the share of that theme's relevant answers that repeat at least one of the employer's claims on the theme. The headline is the plain average of theme alignment across those themes, each theme counting once however many claims or answers it has. Themes with no claim are listed in the brief with their share of answers and sentiment, never scored. Splits (assistant, function, business) use the same average inside each cell; a theme with fewer than 30 answers in a cell is flagged.

Why: under the single pool, a theme with many claims (Ford's 5 compensation claims, Netflix's 5 culture claims) gives an answer more chances to repeat something and so weighs more in the headline. By theme, each claimed theme counts once and individual claims are still scored one by one.

```sql
-- per period; add pr.ai_model / cp.job_function_context to the grouping for the splits
with f as (
  select c.attribute_id as theme, f.response_id,
         (case when f.final_verdict = 'inaccurate' and f.review_status = 'rejected' then 'silent'
               else f.final_verdict end) = 'echoes' as echoed
  from narrative_claim_final f
  join narrative_claims c on c.id = f.claim_id and c.is_active
  where c.company_id = any(:company_ids)
    and f.matcher_version = any(:matcher_versions)   -- narrative-v3.1-2026-12 and narrative-v3.2-2026-12 read together
), per_answer as (
  select theme, response_id, bool_or(echoed) as echoed from f group by 1, 2
), per_theme as (
  select theme, count(*) as answers,
         100.0 * count(*) filter (where echoed) / count(*) as theme_alignment_pct
  from per_answer group by 1
)
select round(avg(theme_alignment_pct), 1) as narrative_alignment_pct,
       count(*) as claimed_themes, min(answers) as smallest_theme_base
from per_theme;
```

**Breadth check (by theme).** The same average with the employer's most repeated claim's echoes removed, theme bases unchanged. A theme whose only claim is that claim drops to 0%.

**Single-pool alignment % (the headline until 7 December 2026; shown for comparison only).** Of the answers relevant to at least one active claim, the share with at least one `echoes` verdict.

```sql
select round(100.0 * count(*) filter (where echoed) / nullif(count(*),0), 1) as single_pool_alignment_pct
from (
  select f.response_id,
         bool_or((case when f.final_verdict = 'inaccurate' and f.review_status = 'rejected' then 'silent'
                       else f.final_verdict end) = 'echoes') as echoed
  from narrative_claim_final f
  join narrative_claims c on c.id = f.claim_id and c.is_active
  where c.company_id = any(:company_ids)
    and f.matcher_version = any(:matcher_versions)
  group by f.response_id
) a;
```

**Claim test (from 8 December 2026).** Only lines that pass the three-part test in `claim-test.md` are scored. Lines that fail are listed as "Messaging not scored" in the brief and retired with `is_active = false` if already loaded.

**Claim status (one per claim per period).** Proposed rule, thresholds are Karim's call:

| Status | Rule (checked in this order) |
|---|---|
| Not enough data | fewer than 10 relevant answers (shown greyed, never coloured) |
| Inaccurate | at least one confirmed `inaccurate` verdict |
| Contradiction | `contradicts` on 20% or more of relevant answers, and more often than `echoes` |
| Aligned | `echoes` on 20% or more of relevant answers |
| Gap | everything else |

I propose 20% rather than "most answers" because AI rarely repeats a specific employer claim. Under a majority rule, almost every claim would come out as a Gap. I'll show the spread at 10%, 20% and 30% on the real Ford and Netflix data before we fix the number.

**Status mix %.** Share of active claims in each status, excluding Not enough data, with the excluded share stated beside it.

**Per assistant / per function.** The same two metrics, filtered to `pr.ai_model` or `cp.job_function_context`.

**Radar.**
- Solid (what the employer says): each theme's share of the employer's active claims, scaled so the largest theme = 100. This shows emphasis, not quality.
- Dashed (what AI says): theme sentiment, using the standard v2 formula (positive / (positive + negative), neutral excluded).
- Faint (one rival): the same sentiment formula on `competitor_themes` for that rival, same scope.

The two lines use different scales. The legend must say so, or readers will read the gap between the lines as a score.

**Rival choice.** The 3 employers with the most US answers carrying `competitor_themes` rows in the period. They are market peers that AI names alongside the client, so they may appear in that client's sample. Never another PerceptionX client's data.

## 3. Cost and load (quote before running)

Matching job, Claude Haiku 5.5 via Message Batches (half price: $0.05 / $0.25 per million input / output tokens):

| Run | Answers (upper bound) | Answer text | Estimated cost |
|---|---|---|---|
| October, both clients | 4,281 | about 11.2M characters | about $0.60 |

Assumptions: about 4 characters per token, about 1,000 tokens of instructions and claims per request, about 250 output tokens. Only relevant answers are sent, so the real count is lower. I'll re-quote once the claims are loaded and stop if the per-request size grows past this. The job is over 1,000 answers, so it needs Karim's approval.

Load: reads only US answers in the October window. It writes only to the two new tables, which have no triggers and feed no materialized views. Run in Dubai working hours with a time limit per step.

## 4. Run log

| Date (UTC) | Step | Detail |
|---|---|---|
| 2026-11-23 | Claims loaded | 33 claims (Ford 17 on company `10b51b2d…`, Netflix 16 on `55637e9a…`), scan batches `scan-2026-11-19-ford-us` / `scan-2026-11-19-netflix-us`. Ford Credit's 272 US answers left out: the claims are Ford Motor Company's. |
| 2026-11-23 | Matching submitted | `narrative-match`, matcher `narrative-v1-2026-11`, Claude Haiku 5.5 via Message Batches. Batch `msgbatch_01NDWt5xQqHETyR75T6HPdNj`: 4,009 answers in scope, 3,268 requests, 15,691 claim-answer checks, 8.8M characters. Estimate about $0.45. |
| 2026-11-23 | Matching collected | 3,268 of 3,268 requests succeeded; 15,671 of 15,691 checks stored (5 replies unparseable). First collect stored only 7,044 because the model often returned claim wording instead of the label; fixed in `narrative-match` and re-collected at no cost. 144 non-silent verdicts carry a quote that is not verbatim and are excluded from all figures. |
| 2026-11-23 | First read (provisional) | Narrative alignment: Ford 57.3%, Netflix 80.7%. Spot check shows the v1 matcher is too lenient on "echoes" (counts "robust healthcare" as echoing "coverage from day one") and too quick to call "contradicts"/"inaccurate" when an answer only leaves part of a claim out. Not client-ready; proposed v2 prompt and re-run. |
| 2026-12-03 | Matcher v2 run (Ford, Netflix) | Batch `msgbatch_01NToxqkaKGUh5CTn5k82Ewe`. Hand-check of 60: echoes 26/30, contradicts 15/20, inaccurate 1/10; the v2 prompt's own example primed the Netflix bonus claim. Superseded. |
| 2026-12-03 | v3 pilot | 96 answers, `msgbatch_01G2CUHG4aNy3f7VhkDJH6RP`. Echo errors fixed; Haiku still weak on contradictions. Netflix claim "Pay is salary only, with no bonuses" reworded to "No bonuses: pay is mainly base salary" (original kept in `original_text`): the old wording conflicted with Netflix's own stock-option choice. |
| 2026-12-03 | CSL claims loaded | 26 claims, scan batch `scan-2026-12-03-csl-us`, from 47 current US ads (CSL Behring 40, CSL Seqirus 7; CSL Plasma out of scope). CSL careers pages block automated reads (Vercel check, 429) and the Workday site rate-limits, so no careers-page or benefits claims; no Vifor US ads retrieved. CSL-wide claims apply to all four companies. |
| 2026-12-03 | Matcher v3.1 full run | All three clients, US, October. Batch `msgbatch_015hYwW2doQAkWiE8GogiR4w`: 8,897 answers in scope, 6,127 requests, 22,190 checks. Then a verify pass: Claude Sonnet 5.5 re-judges every contradicts/inaccurate verdict, stored as `narrative-v3.1-verify-2026-12`. Metrics use the verifier's verdict where one exists. |
| 2026-12-03 | v3.1 collected and verified | 22,168 checks stored. Verify pass (`msgbatch_017iRpBghdQAWchXTiixkfSN`, Claude Sonnet 5.5): of 459 flagged conflicts, 71 contradicts and 7 inaccurate upheld, 114 became echoes, 267 silent. Hand-checks: echoes 39/42, upheld contradictions 27/30. Unverified conflicts never count. |
| 2026-12-03 | Sample figures (US, Oct 2026) | Narrative alignment: Ford 58.5%, Netflix 81.7%, CSL 47.4%. No claim reaches Contradiction at the 20% threshold. Samples built per client with `scripts/employer-narrative/build_sample.py` from separate data files kept outside the repo. Estimated AI spend for the test: about $3.10 of the $5 approved. |
| 2026-12-04 | Owned domains completed (Karim request) | Inserts only into `company_owned_domains`. Netflix: its 23 domains (previously on the DE record only) copied to the other 15 Netflix records, 345 rows. CSL: 50 domains added to each of the 4 CSL records, 200 rows (Workday job site, benefits portal, CSL Behring, CSL Seqirus and CSL Vifor country sites, CSL Plasma sites). Left out as ownership unclear: csl-group.com, cslships.com, csl.li, csl.lu, csl.de, csl-ltd.com, csl-uk.com, csltrials.com and vendor-hosted pages. Verified: Netflix 23 domains on all 16 records, CSL 51 on all 4, no duplicates. |
| 2026-12-07 | Narrative 2027 schema (Karim approved in-session) | Migration `20261207090000_narrative_2027_framing_cause_scope.sql`: `framing` and `cause_tag` on matches; `scope` (core / local), `source_quote`, `source_language` and a `manual` source type on claims; view `narrative_claim_final` holds the final-verdict rule (security invoker). Verified: the view reproduces Ford 58.5%, Netflix 81.7% and the 459 verified rows. |
| 2026-12-07 | CSL Seqirus out of CSL scope (Karim) | CSL brief, preview and analyst pack regenerated on CSL Behring, CSL Vifor and CSL Limited only: narrative alignment 42.7% (the 4 December 47.4% included Seqirus and is withdrawn). |
| 2026-12-07 | Statuses: Aligned but negative (Karim) | Threshold 50%: an Aligned claim whose repeats are mostly framed negatively shows as "Aligned but negative"; 40% to 60% is flagged as mixed. Inaccurate shows as a badge on the claim, not as a status. |
| 2026-12-07 | Matcher v3.2 deployed, not run | `narrative-match` v3.2 asks the first reader for framing on every echo and the verifier for a cause tag on every upheld conflict. For future runs; the October figures stay on v3.1. A full v3.2 re-run of October was sized at 5,213 requests, 19,968 checks (about $2.10) and not run. |
| 2026-12-07 | Annotation pass on v3.1 submitted | Cheaper route (about $0.45): adds framing to the 6,360 final echoes (2,918 answers, Claude Haiku 5.5) and a cause tag to the 64 upheld conflicts (Claude Sonnet 5.5), Ford, Netflix and CSL excluding Seqirus. No verdict changes, so every published figure stays the same. Batch `msgbatch_01LY1JP96KofocZSmqcifKVS`. Writes only the empty `framing` / `cause_tag` columns; no triggers or refreshes. Estimated AI spend for the test after this: about $3.55 of $5. |
| 2026-12-07 | Annotation pass collected | 2,982 of 2,982 requests succeeded. Framing stored on 6,222 of 6,360 final echoes (positive 4,555, neutral 1,192, negative 475; 138 unusable labels left empty, CSL 6% of its repeats). Cause tags on all 64 upheld conflicts: people_report 49, ai_wrong 8, true_negative 7. Verified: final echoes still 6,360 and upheld still 64, so every published figure is unchanged. |
| 2026-12-07 | Aligned but negative at 50% (framing basis) | Framing sentiment = positive / (positive + negative) per claim. Two Aligned claims fall under 50%: Netflix keeper test 3.7%, Ford hybrid work 19.4%; none in the 40% to 60% mixed band; CSL lowest 87.0%. Framing replaces the earlier theme-sentiment basis, which scored the answer's mood on the whole theme (Ford "century of history" 47.9% on theme sentiment, 96.4% on framing). Hand-check: positive and neutral 13/13 from quotes; negative about two thirds right on 16 read in context (over-called on plain descriptions); both calls hold with that error removed. Cause reasons read for all 64: 62 consistent, 2 Ford pay-range items better read as true_negative. Added as section 10 of each client brief. |
| 2026-12-07 | Assumptions review (no AI spend) | `docs/employer-narrative/assumptions-review-2026-12-07.md`. Found the quote-check bug (fixed in `narrative-match`), 124 in-scope answers naming the employer that were never themed, and 7 borderline statuses. Karim approved decisions A to D in session. |
| 2026-12-07 | Inaccurate review (Karim) | Backup `backup_20261207_narrative_inaccurate_review` (7 rows). 4 confirmed (Ford three-day policy 2, Netflix no stock option choice 2), 3 rejected (ranges that include four days; employee frustration). Rule: Inaccurate only when the stated fact rules the claim out. `narrative_claim_final` metrics count rejected as silent. |
| 2026-12-07 | Re-score with the quote fix | Backup `backup_20261207_narrative_verbatim_rescore` (267 v3.1 rows marked "quote not verbatim"). 145 pass with formatting ignored and were relabelled `[verbatim on recheck 2026-12-07]`: 139 echoes (124 in scope) and 6 contradicts. Verify top-up `msgbatch_01KNMsvw4Pk3dS13eyC76aKA` (Claude Sonnet 5.5, 6 requests, stored as v3.1-verify): 1 contradicts upheld, 1 inaccurate pending, 2 echoes, 2 silent. |
| 2026-12-07 | Late theming | 124 answers queued as `narrative-unthemed-2026-12-07` through `theme-batch` (classifier v2-2026-10-06; batches `msgbatch_011mGrKpyX2M6yNdVCgRkHhV`, `msgbatch_0137NJpewHQjbdRezq9BXSXS`, `msgbatch_01EV2YhaKpcJwogjTEsYCM5V`, `msgbatch_01MvwfsDzykUnWjNiBniLPWN`, `msgbatch_01SJ8Tn3KKNFBBbdZ1sZh7En`). `competitor_themes` backed up first (145 rows). 35 gained themes (Ford 28, CSL 7, Netflix 0); 89 that name the employer got none (classifier recall gap, needs a classifier decision). |
| 2026-12-07 | Matching for the newly themed answers | `narrative-match` v3.2, `response_ids` filter, batch `msgbatch_015q6Hz5tHNLQEnoviCmu9Y9`: 33 requests, 96 checks, 29 echoes, no conflicts. Stored as `narrative-v3.2-2026-12`; metrics read v3.1 and v3.2 base rows together (no pair under both). Framing top-up for restored and new repeats `msgbatch_01T9TodoRfCN1M4X2D5zwc2j` (199 requests). |
| 2026-12-07 | Refreshed figures (US, Oct 2026) | Narrative alignment: Ford 59.5%, Netflix 82.3%, CSL 43.4% (excluding Seqirus). No status changes. 7 borderline claims (Wilson 95% range crosses 20%) marked in briefs and previews (`build_sample.py` takes an optional `borderline` flag). Unlabelled framing about 1%. One new Inaccurate (Netflix no-bonus claim) found; Karim rejected it the same day (next row). AI spend today: pennies; total for the test within the $5 approval. |
| 2026-12-07 | Netflix Inaccurate rejected; stuck theme items closed (Karim) | Backups `backup_20261207b_narrative_inaccurate_netflix` (1 row) and `backup_20261207_theme_batch_stuck_live` (2 rows). The no-bonus Inaccurate set to rejected (it relays self-reported pay data); no verified Inaccurate is pending. Two `live` Ford Business Solutions items in `theme_batch_items` marked failed: their answers no longer exist, so every retry by `theme-batch-tick` hit a foreign-key error. No figure changes except the Netflix no-bonus claim's contradicted cell, now 0%. |
| 2026-12-08 | Claim test adopted (Karim) | Three-part test (says something about working there; AI could repeat or contradict it; the employer's own choice). Written up in `docs/employer-narrative/claim-test.md`; failing lines go to a "Messaging not scored" list. Scan prompt wording and the rejected-line log for the 2027 scans are in the same file. Schema for `claim_type` and rejected lines proposed in `schema-proposal-claim-type.md`, not applied. |
| 2026-12-08 | Two Ford claims retired (Karim approved in-session) | Backup `backup_20261208_narrative_ford_retired_claims` (2 rows). "Apply even if you don't tick every box" (call to action) and "Pay ranges published in job ads" (legal requirement in many US states) set `is_active = false`; nothing deleted, their matches kept. Ford now has 15 active claims. Verified: 15 active, the 2 rows inactive, match rows unchanged. |
| 2026-12-08 | Headline by theme (pending Karim's sign-off) | Narrative alignment by theme: Ford 49.9%, Netflix 60.5%, CSL 31.1% (excluding Seqirus). Single-pool on the same claims, for comparison: Ford 70.5%, Netflix 82.3%, CSL 43.4%. Ford with all 17 claims by theme: 44.7%, so the retirement adds 5.2 points by theme against 11.0 on the single pool. Theme sections (themes, sentiment, peers) unchanged by the retirement. |
| 2026-12-08 | Claim-test what-ifs (no writes; Karim kept all three) | Netflix "Where creativity meets cutting-edge technology": without it 60.6% by theme, 81.0% single-pool; kept (a boast about what working there is like counts as a value). Netflix "Inclusion is a core Netflix value": without it 58.1% / 81.0%; kept. CSL "Innovation drives the work day in and day out": without it 30.6% / 40.0%; kept. No claims retired for Netflix or CSL. Figures in each brief's data flag 7. |
| 2026-12-08 | "In ads" corrections | Ford employee resource groups claim: the share in ads counted the equal opportunity line; corrected to 84% (`claims.py` pattern narrowed to "employee resource groups"). Ford collaborative culture (59%) is inflated by "collaborate" in job duties, about 13% on a strict match; flagged in the brief, not changed. Ad snapshots are files, not Supabase rows; table proposed in `schema-proposal-claim-type.md`. |
| 2026-12-08 | GoFundMe and PepsiCo sample claims loaded | Samples from older collections (Karim). GoFundMe (`60be0418…`): 11 claims from the careers site and 20 current US ads; 7 lines failed the claim test (legal text, calls to action). PepsiCo (`19a134db…`): 13 claims from pepsicojobs.com and 470 current US ads (219 merchandiser); 6 lines failed, including the "game changers" slogan. |
| 2026-12-08 | Matching on older collections | `narrative-match` with no-country prompts, an assistant filter and legacy themes. GoFundMe `msgbatch_01NvZe6kc6csGVxqCLHeW617` (March 2026, 206 requests, 809 checks); PepsiCo `msgbatch_019T4xs1pRjfGn7yP3wmeofK` (September 2026, US Merchandising, 164 requests, 681 checks, 680 stored: 1 unusable label). Verify `msgbatch_01SS37A6jSGhNEVTA21xcvDM` (59 requests): 38 contradictions upheld, 1 Inaccurate pending (GoFundMe work model), 20 overturned. Framing and cause tags complete from the same run. |
| 2026-12-08 | Sample figures (pending Karim's sign-off) | By theme: GoFundMe 61.7% (single-pool 76.7%), PepsiCo 44.9% (61.0%). PepsiCo "Consistent schedules with set start times" is a Contradiction (29.9% contradicted, range 20.2% to 41.7%). Older themes mapped with the legacy map, so theme sentiment is directional. Briefs, CSVs and previews built from data files kept outside the repo. |
| 2026-12-08 | CSL careers-site claims loaded (Karim approved in-session) | Backup `backup_20261208_narrative_csl_claims_before_careers` first. 15 claims from the careers pages Karim read in a normal browser on 8 December (the 3 December scan was blocked), stored once per in-scope business (CSL Behring, CSL Limited, CSL Vifor; CSL Seqirus excluded): 45 rows, `source_type` career_site, `found_on` 2026-12-08, scope local, exact page text in `source_quote`. Origin stored as `scanned` because the table does not allow "manual"; provenance in `scan_batch` `scan-2026-12-08-csl-careers-manual-browser`. All 15 pass the claim test. A 16th (an employer list from 2024) not loaded: no current listing confirmed. Verified: 45 active rows; CSL 71 active. |
| 2026-12-08 | "In ads" for the CSL careers claims | Measured against the 40 CSL Behring US ads (strict patterns): 0% for 14 claims, 5% for the values claim (2 of 40). A rotational leadership role in one ad is not counted as an early careers program. Existing claims keep their figures. The ads and the careers site list different values and different country counts (100+ against 120+). |
| 2026-12-08 | CSL claim 2 reworded (Karim approved in-session) | Backup `backup_20261208_narrative_csl_claim2_before_edit` (3 rows). "apprenticeships" removed from the early careers claim: the page text names internships, co-ops, dual-student and rotational programs only. RLS turned on for this backup and for the Ford retired-claims backup. |
| 2026-12-08 | Matching the CSL careers claims (Karim approved, about $1.90; stop and re-quote above $2.50) | `narrative-match` version 13 adds an optional `claim_ids` filter so only the new claims run; a plain run would store the existing claims a second time under v3.2 and the view would count them twice. Matcher v3.2 (verdict rules word for word as v3.1; framing in the same pass). Batch `msgbatch_01BjFyRcjMFV8AeHB7K81o3N`: 3,335 answers in scope, 2,354 requests, 11,636 checks, 6.5M characters. |
| 2026-12-08 | CSL careers claims: matching collected | Batch `msgbatch_01BjFyRcjMFV8AeHB7K81o3N`: all 2,354 requests succeeded; 11,621 checks stored. 2 answers failed to parse and were re-sent as a top-up (`msgbatch_014g83VyLx3Nrfpgq9UoMnAe`, `response_ids` plus `claim_ids`): 13 checks, no conflicts. 38 quotes not found word for word, counted as silent by the final-verdict view. Two claim-answer pairs missing (early careers: 903 of 905 answers). |
| 2026-12-08 | CSL careers claims: second reader | `msgbatch_01XEBxj1abWDeJN4AgKaBJdG` (v3.2-verify, `claim_ids` filter, so only CSL's 195 new contradiction verdicts): 119 upheld (causes: 80 relay employees, 38 plausibly accurate, 1 AI error), 71 overturned to silent, 5 to repeats. No Inaccurate upheld; nothing waits for Karim's review. Spend within the approved quote (second reader ran on 195 answers against about 440 expected). |
| 2026-12-08 | CSL brief version 5 (pending Karim's sign-off) | 22 claims on 10 themes. By theme 33.4% (version 4: 31.1% on 7 claims and 6 themes); the 6 earlier themes now average 38.5%, the 4 new ones 25.9% (leadership 2.2%). The version 4 claims alone still reproduce 31.1%. Single-pool 62.1%, no longer comparable with version 4. Aligned 10 of 22 (3 borderline), Gap 12, no Contradiction, no Aligned but negative. Breadth check without the values claim: 31.9%. By business: CSL Behring 36.3%, CSL Limited 31.0%, CSL Vifor 31.0%. Brief and CSV kept outside the repo. |
| 2026-12-08 | CSL careers pages: AI readability check (Karim asked; internal only) | Scan step 6. One request per page per identity, 3 s apart, no retries (49). The pages sit behind a Vercel security checkpoint: browser control, ChatGPT-User, OAI-SearchBot, PerplexityBot and Googlebot identities got the checkpoint (429); Claude-User and Claude-SearchBot got the full pages with every claim's text in the server HTML. Not conclusive for the real fetchers, which the checkpoint verifies by network address. October citations show the pages are reached: careers pages cited in 53.3% of Perplexity's CSL answers, 27.4% of ChatGPT's, 15.8% and 13.9% of the two Google assistants', 8.7% of Claude's. No access issue to raise; checkpoint is a watch item. |
| 2026-12-08 | CSL preview and analyst pack, fifth update | CSL preview rebuilt from the version 5 figures (22 claims, 10-theme radar, three verified contradictions); renderer unchanged. Pack `EmployerNarrative_AnalystPack_2026-12-08_update5`: CSL brief v5, claims CSV, preview, screenshots, careers-site claims source file, refreshed run log and README. Ford and Netflix unchanged. Kept outside the repo (client data). |
| 2026-12-09 | CSL careers claims: hand-check of matcher v3.2 | Fixed random order (md5 of response and claim ids). Repeats: 4 per new claim, 60 read: 50 clear, 6 loose but defensible, 4 wrong (93% right counting loose, as in the v3.1 check). Upheld contradictions: 30 of 119, stratified by claim: 24 clear, 3 loose, 3 wrong (90%). Errors cluster in two Gap claims, read further (16 each): think boldly 5 clear, 8 loose (general innovation praise), 3 wrong; pay for performance 7 clear, 3 loose, 6 wrong (recognition and favouritism complaints matched as repeats). What-if without both claims' repeats: headline 33.4% to 32.7%, culture 32.8% to 30.1%, innovation 46.2% to 41.5%; no status changes. Other 13 new claims: 51 of 52 repeats right. Recorded as CSL brief data flag 8; figures unchanged. |
| 2026-12-09 | PepsiCo sample: hand-read of the schedules claim | All 20 upheld contradictions and 17 repeats read. Contradictions 17 clear, 2 loose, 1 wrong. Repeats 5 clear, 3 loose, 9 wrong (4 describe erratic schedules and are really contradictions; 5 are off topic). Contradiction status firmer than stored (about 34% contradicted against 12% repeated); correcting the 9 would move the wellbeing theme from 28.4% to 14.9% and the sample headline from 44.9% to 43.2%. Stored verdicts unchanged pending Karim. Cause: negative mentions filed as repeats with negative framing (12 of PepsiCo's 13 negatively framed repeats are on this claim; GoFundMe 4 of 316). Candidate fix for the next matcher version: send negatively framed repeats to the second reader. CSL findings 5 and 7 annotated in the brief for the same reason. |
| 2026-12-09 | GoFundMe sample: Inaccurate review | Karim confirmed the one pending Inaccurate answer (work model, remote-first against today's three-day office requirement). Row `2c03289b` on `narrative-v3.2-verify-2026-12` set to confirmed, reviewed_by and reviewed_at set; backup in `backup_20261209_narrative_gofundme_inaccurate_review`. Verified through the final-verdict view: GoFundMe now has 316 repeats, 8 verified contradictions and 1 confirmed Inaccurate; nothing pending. Headline unchanged. |
