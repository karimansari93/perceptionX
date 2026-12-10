# Employer Narrative: the claim test

From 8 December 2026 (Karim). Applies to the US test and to every scan from now on.

## Why

Some lines in a scan are not claims about working at the employer.
- A call to action ("Apply even if you don't tick every box") is something no candidate asks AI about, and AI would never repeat it when describing the employer.
- A legal disclosure ("Pay ranges published in job ads") is the law in a growing number of US states, not the employer's story.

Scoring either as a Gap marks the employer down for something that could not land. Narrative scores only lines that say something true or false about working there.

## The test

A scanned line counts as a claim only if all three hold:

1. **It says something about working there**: a fact, policy, benefit, value or mission. Calls to action, slogans that say nothing about working there, and legal or compliance boilerplate are not claims. That covers pay range disclosures, equal opportunity statements, accommodation lines, and background-check or right-to-work notices. Boasts about what working there is like (creative, innovative, fast-moving) are values and pass, even when worded like a tagline (Karim, 8 December 2026).
2. **AI could repeat it or contradict it** when answering a question a candidate would actually ask about the employer.
3. **It is the employer's own choice**, not something the law requires of every employer in that market.

Judge what the line says, not where it sits:
- A benefit listed in an ad's pay-disclosure section still passes, because the employer chose to offer it.
- The act of disclosing pay ranges fails.
- A promise worded next to an accommodation notice can pass, if it goes beyond the legal requirement and candidates could contradict it.

## What happens to lines that fail

- They go to a "Messaging not scored" list in the client brief, with their "In ads" share and how often AI repeats them. They never count towards alignment.
- A line already loaded as a claim is retired with `narrative_claims.is_active = false`, never deleted, so its matches stay available. Retiring needs Karim's go-ahead in the session that makes the write, and a backup first.
- When a line is retired, the brief says how much the headline moved and why.

## Scan prompt wording (2027 market scans)

Add this to the scan step, after lines are extracted and before they are proposed as claims:

> For each line, apply the claim test before proposing it as a claim. A line is a claim only if (1) it says something about working at {employer}: a fact, policy, benefit, value or mission; (2) an AI assistant could repeat or contradict it when answering a question a job candidate would actually ask about {employer}; and (3) it is {employer}'s own choice, not something the law requires of every employer in {market}. These are not claims: calls to action, slogans that say nothing about working at {employer}, and legal or compliance text (pay range disclosures, equal opportunity statements, accommodation notices, background-check and right-to-work notices). Boasts about what working at {employer} is like (creative, innovative, fast-moving) are values and pass. Judge what the line says, not where it sits: a benefit listed in a pay-disclosure section still passes; the act of disclosing pay does not. Return every line, including the ones that fail, with: outcome (pass or fail), failed_criterion (1, 2 or 3, for fails), reason (one sentence), and claim_type (fact, policy, benefit, value or mission, for passes).

## Rejected-line log

Every line the scan rejects is logged so Karim can review rejections the same way he reviews claims. Until the table in `schema-proposal-claim-type.md` exists, the log is a CSV in the scan folder with these columns:

`employer, market, scan_batch, line_text, source_url, source_type, in_ads_pct, outcome, failed_criterion, reason, claim_type, reviewed_by, reviewed_at`

## Decisions so far (US test)

| Date | Employer | Line | Decision |
|---|---|---|---|
| 2026-12-08 | Ford | Apply even if you don't tick every box | Retired (call to action; Karim) |
| 2026-12-08 | Ford | Pay ranges published in job ads | Retired (legal requirement in many US states; Karim) |
| 2026-12-08 | Netflix | Where creativity meets cutting-edge technology | Kept (Karim): a boast about what working there is like is a value claim, and AI repeats it |
| 2026-12-08 | Netflix | Inclusion is a core Netflix value | Kept (Karim): a stated value AI could contradict |
| 2026-12-08 | Netflix | A meaningful, inclusive interview experience for every candidate | Kept (Karim): a candidate-experience promise with 8 verified contradictions. Its wording sits inside the accommodation paragraph of every ad |
| 2026-12-08 | CSL | Innovation drives the work day in and day out | Kept (Karim): AI treats it as checkable (31 verified contradictions) |

The other 34 claims pass. The what-if figures are in each client's brief (data flag 7) and in the analyst pack of 8 December 2026.
