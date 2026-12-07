# Narrative: assumptions review (7 December 2026)

**Internal. Founders and analyst only.** Covers Ford, Netflix and CSL (excluding CSL Seqirus), United States, October 2026, matcher `narrative-v3.1-2026-12`. Every figure comes from read-only queries run on 7 December 2026 (no AI spend), except where marked. Nothing in the database was changed by this review.

Karim asked us to leave no stone unturned. This is every assumption the Narrative figures rest on, what we tested, what we found, and what we still do not know.

## 1. Bottom line

1. **The headline figures hold, and they are slightly conservative.** Three effects each push alignment down a little; none pushes it up. A quote-matching bug, repeats on topics we did not check, and a small set of never-themed answers together are worth roughly +1 to +3 points per client. No claim changes status because of any of them.
2. **Seven of the 40 claim statuses are within sampling noise of the 20% line.** They should be presented as borderline, not as firm Aligned or Gap.
3. **Ford's October collection has no Claude answers; Netflix and CSL do.** Claude repeats claims least, so Ford's figure is not on the same footing as the other two, and a trend breaks if Claude is added to Ford later.
4. **CSL's alignment leans on one generic claim.** Without "Hybrid working for many roles" it falls from 42.7% to 34.8%. Ford's barely moves without its top claim (58.5% to 57.5%).
5. **Own-site lift survives every check we can run without an experiment** (inside each assistant, inside each answer-length band). It is still a correlation.
6. **We cannot yet say how stable answers are from run to run.** No prompt was answered twice by the same assistant in October.

## 2. Decisions for Karim (one recommendation each)

| # | Decision | Recommendation | Cost and load |
|---|---|---|---|
| A | The 7 Inaccurate answers | Confirm 4, reject 3. Rule: an answer is Inaccurate only when the fact it states rules the claim out; a range that includes the real figure is not. Detail in section 4. | None |
| B | Re-score October with the quote fix before reports go out | Yes. It is free, it corrects a measured bug, and it moves alignment to Ford 59.7%, CSL 43.4%, Netflix 82.3% (from 58.5%, 42.7%, 81.7%). No status changes. Needs a small data update (124 rows, backed up first) and a regeneration of the brief figures. | No AI spend; a few light queries |
| C | Theme the 124 answers that name the employer but were never themed (Ford 110) | Yes, in the same refresh as B. They are missing from Narrative and probably from Ford's other theme figures too. | Under 150 answers through `theme-batch` plus matching: a few cents |
| D | Borderline statuses | Mark the 7 claims whose 95% range crosses 20% as borderline in the briefs; in client copy, avoid calling them firmly Aligned or Gap. | None |
| E | Ford without Claude | Report Ford as it is this round (Ford's figure is not compared with other clients anyway); add Claude to Ford's collection from the next cycle so trends stay clean. | Collection cost for Claude on Ford's prompts: to be quoted |
| F | 2027 method: check every claim against every answer that names the employer, not only on-topic answers | Yes for 2027. Report reach overall and on-topic. | Roughly 2 to 3 times today's matching cost (today under $1 for three clients); quote before the first run |
| G | Stability test: ask a sample of prompts a second time | Yes, once, before the first 2027 report: about 100 prompts on all assistants. | Collection cost: to be quoted |

## 3. Assumptions, tests and findings

### What the employer says (claims)

| Assumption | Test | Finding | Risk | Next step |
|---|---|---|---|---|
| The careers site and current US job ads capture the employer's narrative | Not testable from data | CSL rests on 40 CSL Behring ads only (careers sites block automated reading; no CSL Vifor ads). No newsroom, LinkedIn, review-site employer profiles or benefits portals for anyone. | High for CSL, medium otherwise | 2027 onboarding: client confirms and adds claims (`client_input`, `manual` source types now exist) |
| The employer's claim is the current truth (the basis for Inaccurate) | Checked Ford's office policy against public reporting | Holds: Ford moved salaried staff from three office days (hybrid since April 2022) to four from 1 September 2025 (Reuters, Fortune). Answers saying three days in October 2026 are 13 months out of date. | Low for factual claims; higher for aspirational ones ("innovation drives the work day"), where Aligned means repeated, not true | Record a start date on factual claims so Inaccurate can say "out of date since" |
| Claim wording does not drive results | Seen in the v2 to v3 rework | Wording matters: the reworded Netflix bonus claim changed results; specific claims are easier to repeat and to contradict, generic ones ("curiosity and empathy") are rarely repeated. | Medium: wording is our editorial choice | Freeze wording per client per period; every change logged (`original_text` keeps the old wording) |
| Group claims apply to every business (CSL) | Not testable | CSL-wide claims were applied to CSL Vifor without Vifor ads | Medium for CSL Vifor | Ask CSL to confirm, or show Vifor separately as directional |
| Claims scanned in November apply to October answers | Not testable | One to two months apart; AI lags far more than that (Ford: 13 months) | Low | None this round |

### Which answers count (relevance)

| Assumption | Test | Finding | Risk | Next step |
|---|---|---|---|---|
| An answer is relevant to a claim only when it is tagged with the claim's theme | Keyword search for distinctive claims in all October US answers, against what the matcher checked | The theme gate misses many on-claim mentions. Of 312 answers naming Netflix's keeper test, only 156 were checked against it. Unchecked share: tuition 43%, flexible time off 32%, three scientific platforms 29%; vehicle discounts, retirement, stock options and Ford's office policy 5% to 10%. Headline effect is small (upper bound: Ford 59.1%, CSL 43.2%, Netflix 84.4%); per-claim reach is understated. | Medium for per-claim reach, low for headlines | Decision F |
| Every answer that names the employer was themed | Counted answers with no themes and no "none found" stamp | 1,353 of 7,344 answers have no themes. 1,229 do not mention the employer at all (discovery questions; correctly left out). 124 name the employer but were never themed: Ford 110 (3.7% of Ford's answers), CSL 13, Netflix 1. | Low for Narrative, possibly wider for Ford's other theme figures | Decision C; add an unthemed-answer check to `docs/RUNBOOK_AFTER_COLLECTION.md` |
| The scope is exactly US, October | Checked location spellings and collection cycle | Clean: only "United States" and "the United States" exist for these companies, both included; all 7,344 answers belong to the October cycle | None | None |

### The matcher

| Assumption | Test | Finding | Risk | Next step |
|---|---|---|---|---|
| Repeats it finds are real (precision) | Hand-checks, 3 December | Repeats 39 of 42 right; upheld contradictions 27 of 30 | Low | Re-check on each new matcher version |
| It does not miss repeats (recall) | New: read 12 answers judged silent that contain the claim's keyword | 9 correct (about General Motors or Toyota, or generic), 3 missed. For distinctive claims, the matcher catches roughly nine in ten repeats it is shown. | Low | Larger recall sample with the next run |
| A repeat needs a word-for-word quote | New: re-ran the quote check with markdown stripped | **Bug.** 231 repeats were dropped as not word for word; 124 of them match once bold, italics and brackets are ignored. Fixed in code (`narrative-match`, 7 December); deploys with the next merge. October not yet re-scored. | Low (understates alignment by up to 1.2 points) | Decision B |
| Conflicts the first reader missed do not matter | Not tested | The stronger second reader only sees conflicts the first reader flagged. Missed conflicts are invisible. | Unknown, probably low | Read a sample of silent verdicts on conflict-prone claims next run |
| Repeats do not need a second reader | Precision 93% | Acceptable | Low | None |

### Statuses and thresholds

| Assumption | Test | Finding | Risk | Next step |
|---|---|---|---|---|
| 20% separates Aligned from Gap | 95% ranges per claim | 7 of 40 statuses could flip on noise: Netflix mental health support (15.1%, range 11.0% to 20.4%) and paid leave (16.9%, 12.6% to 22.3%), both Gap; Ford tuition (20.9%, 18.3% to 23.8%) and century of history (22.3%, 18.2% to 26.9%), CSL incentive pay (21.5%, 18.6% to 24.7%) and lifesaving therapies (22.3%, 19.5% to 25.3%), Netflix comprehensive benefits (21.9%, 18.0% to 26.4%), all Aligned | Medium | Decision D |
| Each answer is an independent sample | Structure of the data | Not quite: each prompt goes to five assistants, and prompts cluster by function. True uncertainty is wider than the ranges above (headline ranges are about ±2 to ±3 points before this adjustment). | Medium | Treat ranges as a floor |
| Framing labels are right | Hand-check, 7 December | Positive and neutral right on all 13 sampled; negative about two thirds right (over-called on plain descriptions). Both Aligned but negative calls hold with that error removed. | Low for the two calls | Require at least 10 answers that take a side before a framing status (all current Aligned claims have 21 or more) |

### Comparisons and what drives the numbers

| Assumption | Test | Finding | Risk | Next step |
|---|---|---|---|---|
| Every client has the same assistant mix | Answers per assistant per client | **No.** Ford has no Claude answers in October; Netflix and CSL do. On the four shared assistants: Ford 58.5%, CSL 44.8%, Netflix 85.5%. Google AI Overviews also has fewer answers (not every question triggers one). | Medium for trends | Decision E |
| Alignment reflects the whole narrative | Alignment without each client's most-repeated claim | CSL depends on one generic claim (42.7% to 34.8% without hybrid working); Ford is broad (58.5% to 57.5% without day-one healthcare); Netflix 81.7% to 78.9% without people over process | Medium for CSL's story | Say this in CSL's report: the score is carried by a claim every employer makes |
| Own-site lift is not an artefact of which assistant cites careers pages | Lift inside each assistant | Holds in all 14 client and assistant pairs | Low | None |
| Own-site lift is not just longer answers | Lift inside answer-length thirds (all clients pooled, internal) | Holds in each: 58.0% vs 38.0%, 62.1% vs 43.8%, 66.2% vs 48.2%. Longer answers repeat more either way. | Low | Still correlation: only a before and after test (a client updates a page, we re-measure) proves cause |
| Conflicts are spread evenly across assistants | Upheld conflicts per assistant (pooled, internal only) | Google AI Overviews 2.2% and Claude 2.5% of relevant answers carry an upheld conflict, against 1.0% for Google AI Mode and 0.5% to 0.6% for ChatGPT and Perplexity. All 7 Inaccurate answers come from Google's two assistants. | Internal insight; never an assistant-named finding in client copy | Watch next cycle |
| Answers are stable from run to run | Looked for prompts answered twice | None in October: untested | Unknown | Decision G |

## 4. The 7 Inaccurate answers (decision A)

| Client | What AI said | Our read | Recommendation |
|---|---|---|---|
| Netflix | "Netflix famously pays "top of market" cash compensation rather than a mix of base salary and complex stock options" | States there is no stock option choice; Netflix's careers site says employees choose each year | Confirm |
| Netflix | "Netflix typically pays 100% cash at the top of the market." | Same | Confirm |
| Ford | "a hybrid work model (typically a stable 3-days-in, 2-days-remote structure)" for corporate, planning and supply chain roles | Ford's policy before September 2025 | Confirm |
| Ford | "a flexible hybrid work model for engineering and research roles, typically requiring 3 days in-person" | Same, out of date | Confirm |
| Ford | "typically requiring 3 to 4 days onsite per week depending on the specific team" | Understates but includes four | Reject (not Inaccurate) |
| Ford | "Most corporate finance roles ... operate on a hybrid schedule (onsite 3–4 days weekly)" | Same | Reject |
| Ford | "some data professionals express frustration with recent management pushes for stricter in-office requirements (such as 2-4 days a week)" | Relays employee frustration about the push, not a statement of policy | Reject |

If confirmed: Ford's hybrid claim shows 0.3% of relevant answers stating it incorrectly (was "0.7%, pending"); Netflix's stock option claim 0.5%. Both stay small, specific and fixable.

## 5. What we are still wondering

- **Does Aligned mean distinctive?** Generic benefits claims (healthcare, tuition, retirement) are probably said of peers too; Ford's answers credit tuition assistance to General Motors and Toyota as well. Aligned on a claim every employer makes is weak praise. Testing it means matching peers' answers against the client's claims (cost decision already open on peers).
- **Is Aligned but negative a problem or a filter?** Netflix's keeper test is meant to sound demanding. Candidates hearing "job insecurity" may be the intended effect. The report should frame it as a choice for Netflix, not a failure.
- **Does fixing the source fix the answer, and how fast?** Ford's office policy changed 13 months before these answers and some assistants still say three days, citing review sites and job boards rather than Ford's pages. Month-by-month re-matching would show the lag.
- **Does our question set favour some claims?** Claims on themes our prompts rarely touch get fewer chances to be repeated. The rate per relevant answer controls for this, but small themes give noisy rates.
- **Should every claim weigh the same?** Alignment counts an answer once if it repeats any claim, so easy, generic claims can carry the score (CSL). A claim-weighted version would reward breadth.
- **Which assistants matter most to candidates?** All assistants count equally today. Weighting by real candidate use would change the headline.
- **How much of the conflict comes from employees rather than AI?** 77% of upheld conflicts relay what employees or candidates write. For most clients the lever is review sites and employee voice, not correcting AI.

## 6. Decisions and outcome (Karim, 7 December 2026)

Karim approved A to D in session ("go on all four"). E (Claude for Ford) is parked: Karim, 7 December, "forget about claude for ford right now". F and G stay open for the 2027 plan.

| # | Decision | What was done | Outcome |
|---|---|---|---|
| A | Inaccurate review | Backup `backup_20261207_narrative_inaccurate_review` (7 rows), then `review_status` set: 4 confirmed, 3 rejected (reviewer Karim). Rejected answers count as not mentioned. | Ford hybrid claim: 0.3% of relevant answers state it incorrectly (two answers giving the three-day policy). Netflix stock option claim: 0.5%. |
| B | Re-score with the quote fix | Backup `backup_20261207_narrative_verbatim_rescore` (267 v3.1 rows marked "quote not verbatim"). 145 pass with formatting ignored and were relabelled `[verbatim on recheck 2026-12-07]`: 139 echoes (124 in scope, 15 CSL Seqirus) and 6 contradicts. The 6 contradicts went to the second reader (`msgbatch_01KNMsvw4Pk3dS13eyC76aKA`): 1 upheld (Netflix interview), 1 Inaccurate (Netflix no-bonus: rejected by Karim the same day, it relays self-reported pay data), 2 became echoes, 2 silent. | Alignment Ford 59.5% (forecast 59.7%), Netflix 82.3%, CSL 43.4%. No status change. |
| C | Theme the never-themed answers | 124 answers queued as `narrative-unthemed-2026-12-07` in `theme_batch_items` (batch-only theming, classifier v2-2026-10-06); `competitor_themes` for them backed up first (`backup_20261207_narrative_unthemed_competitor_themes`, 145 rows). 35 came back with themes (Ford 28 of 110, CSL 7 of 13, Netflix 0 of 1). 33 of those became relevant to a claim and were matched with v3.2 (`msgbatch_015q6Hz5tHNLQEnoviCmu9Y9`: 96 checks, 29 echoes, no conflicts). | Relevant answers: Ford 2,491 to 2,517, CSL 1,944 to 1,951. **89 answers that name the employer still have no themes**: a classifier recall gap, not fixable without a classifier version bump, the reference check and Karim's sign-off. |
| D | Borderline marks | Wilson 95% range per claim on the new figures. | Still 7 of 40: Ford century of history and tuition (Aligned); Netflix comprehensive benefits (Aligned), paid leave and mental health (Gap); CSL lifesaving therapies and incentive pay (Aligned). Marked in briefs, CSVs and previews. |

Framing for the restored and new repeats was added the same day (`msgbatch_01T9TodoRfCN1M4X2D5zwc2j`, 199 requests). Unlabelled repeats are now about 1% (CSL 4%). AI spend for all of this: pennies, inside the $5 test approval.

Updated figures for section 3 above:
- Four shared assistants (no Claude): Ford 59.5%, CSL 45.5%, Netflix 86.0%.
- Without each client's most-repeated claim: Ford 54.5% (the collaborative-culture claim is now the most repeated; earlier the test removed day-one healthcare), CSL 35.4% (hybrid working), Netflix 79.2% (people over process). Ford is less broad than the earlier test suggested: one claim carries about five points.
- Aligned but negative is unchanged: Ford hybrid work (framing sentiment 19.0%) and Netflix keeper test (3.5%).

## Sources (public reporting used above)

- Reuters via Investing.com, "Ford calls majority of workforce back to office four days a week": https://ng.investing.com/news/stock-market-news/ford-calls-majority-of-workforce-back-to-office-four-days-a-week--reuters-93CH-1982043
- Fortune, 8 October 2025: https://fortune.com/2025/10/08/ford-employees-threatened-for-skipping-office-rto-hybrid-days
