# Employer Narrative: schema proposal (not applied)

8 December 2026. **Proposal only.** Schema changes need Karim. Nothing below has been run.

## What it is for

1. Record what kind of claim each line is (`claim_type`), so briefs and the 2027 product can group and check claims by type.
2. Keep every scanned line that fails the claim test, with its reason, so Karim can review rejections the way he reviews claims (`docs/employer-narrative/claim-test.md`).
3. Keep each job-ad snapshot in the database, so the "In ads" shares can be re-checked by query. Today the ads are held as files, which breaks the rule that every figure traces to a Supabase query.

## Recommendation

One recommendation, three parts.

### 1. `claim_type` and a retirement reason on `narrative_claims`

```sql
alter table public.narrative_claims
  add column claim_type text check (claim_type in ('fact','policy','benefit','value','mission')),
  add column retired_reason text,
  add column retired_at timestamptz;
```

- `claim_type` starts empty and is backfilled from the table below; the scan sets it from 2027.
- `is_active` stays the switch for scoring. `retired_reason` and `retired_at` record why and when a claim was switched off.
- Backfill the two Ford lines retired on 8 December 2026 with their reasons.

### 2. A table of every scanned line: `narrative_scan_lines`

A separate table, rather than a status on `narrative_claims`, because a scan produces many more lines than claims. It also keeps the claims table to what is scored, and the review log lives in one place.

```sql
create table public.narrative_scan_lines (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  market text not null,
  scan_batch text not null,
  line_text text not null,
  source_url text,
  source_type text,                 -- career_site | job_ad
  in_ads_pct numeric,
  outcome text not null check (outcome in ('pass','fail')),
  failed_criterion smallint check (failed_criterion in (1,2,3)),
  reason text,
  claim_type text check (claim_type in ('fact','policy','benefit','value','mission')),
  claim_id uuid references public.narrative_claims(id),   -- set when a passing line is loaded as a claim
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.narrative_scan_lines (company_id, scan_batch);
```

### 3. Job-ad snapshots: `narrative_job_ads`

```sql
create table public.narrative_job_ads (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  scan_batch text not null,
  fetched_at timestamptz not null,
  source_system text,               -- e.g. oracle, workday, the employer's own jobs API
  url text,
  title text,
  department text,
  location text,
  description text not null,
  created_at timestamptz not null default now()
);
create index on public.narrative_job_ads (company_id, scan_batch);
```

Size: the US test snapshots are about 1,000 ads (721 + 255 + 47), a few megabytes of text. "In ads" shares then become queries on this table.

## Load and cost

No AI cost. No triggers. Writes are small: one row per claim, per scanned line and per ad. Apply as a committed migration, not by hand.

## Proposed `claim_type` backfill (for Karim to check)

| Employer | Claim | Type |
|---|---|---|
| Ford | Medical, dental and vision coverage from day one | benefit |
| Ford | Family benefits: fertility, surrogacy, adoption and paid parental leave | benefit |
| Ford | Retirement savings with company contributions | benefit |
| Ford | Vehicle discounts and lease programs | benefit |
| Ford | Profit sharing and bonuses for hourly staff | benefit |
| Ford | Tuition assistance to keep learning | benefit |
| Ford | Paid vacation and a generous holiday schedule, including a year-end break | benefit |
| Ford | Paid time off to volunteer in the community | benefit |
| Ford | Choose your path: go deep in one field or move across teams and countries | policy |
| Ford | Hybrid work, with most salaried roles onsite four or more days a week | policy |
| Ford | Shaping the future of transportation: electric, software and smart vehicles | fact |
| Ford | An established global company with more than a century of history | fact |
| Ford | Active employee resource groups and a commitment to a diverse workforce | value |
| Ford | A collaborative culture of people solving real problems together | value |
| Ford | Help people move freely and pursue their dreams | mission |
| Netflix | Personal top-of-market pay | policy |
| Netflix | Choose each year how much pay to take as salary or stock options | policy |
| Netflix | No bonuses: pay is mainly base salary | policy |
| Netflix | Flexible time off for salaried staff, with no set vacation schedule | policy |
| Netflix | The keeper test: managers part ways quickly with people they would not fight to keep | policy |
| Netflix | A meaningful, inclusive interview experience for every candidate | policy |
| Netflix | Comprehensive benefits, including a 401(k) match and family-forming support | benefit |
| Netflix | Paid leave programs, with parental leave set by what you and your child need | benefit |
| Netflix | Mental health support, including free counselling and coaching | benefit |
| Netflix | A dream team of high performers | value |
| Netflix | People over process: freedom and responsibility to make your own decisions | value |
| Netflix | Extraordinary candor: open feedback is part of everyday work | value |
| Netflix | Leaders give context, not control, and decisions sit with an informed captain | value |
| Netflix | Inclusion is a core Netflix value | value |
| Netflix | Where creativity meets cutting-edge technology | value |
| Netflix | Our mission is to entertain the world | mission |
| CSL | Total pay can include incentive compensation and equity on top of base salary | benefit |
| CSL | Hybrid working for many roles | policy |
| CSL | Three scientific platforms: plasma fractionation, recombinant proteins, and cell and gene therapy | fact |
| CSL | A culture of curiosity and empathy | value |
| CSL | Inclusion and belonging are at the core of CSL's mission | value |
| CSL | Innovation drives the work day in and day out | value |
| CSL | Lifesaving therapies for patients in more than 100 countries | mission |
