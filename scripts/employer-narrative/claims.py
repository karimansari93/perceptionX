"""Draft US claims for Ford and Netflix, with how often current US job ads make
each claim (regex evidence). Career-site-only claims have no job pattern.
Every line also carries the claim test (docs/employer-narrative/claim-test.md):
lines in NOT_SCORED failed it and are reported as "messaging not scored".
Usage: python3 -I claims.py <scan_dir>
"""
import json, re, sys, collections

S = sys.argv[1]
CS = "career_site"

CLAIMS = {
 "Ford": [
  ("compensation", "Pay ranges published in job ads", r"ranges? from \$|salary grade|pay range", "https://www.careers.ford.com/search-jobs", "job_ad"),
  ("compensation", "Medical, dental and vision coverage from day one", r"immediate (medical|access to best-in-class)|day one|zero-cost|provided at no cost", "https://www.careers.ford.com/benefits", CS),
  ("compensation", "Family benefits: fertility, surrogacy, adoption and paid parental leave", r"fertility|surrogacy|adoption|parental leave", "https://www.careers.ford.com/benefits", CS),
  ("compensation", "Retirement savings with company contributions", r"401\(k\)|tesphe|retirement", "https://www.careers.ford.com/benefits", CS),
  ("compensation", "Vehicle discounts and lease programs", r"vehicle discount|vehicle purchase|lease program", "https://www.careers.ford.com/benefits", CS),
  ("compensation", "Profit sharing and bonuses for hourly staff", r"profit sharing", "https://www.careers.ford.com/search-jobs", "job_ad"),
  ("career-opportunities", "Tuition assistance to keep learning", r"tuition", "https://www.careers.ford.com/benefits", CS),
  ("career-opportunities", "Choose your path: go deep in one field or move across teams and countries", r"deep dive into what you love|benefit of choice|span the globe", "https://www.careers.ford.com/search-jobs", "job_ad"),
  ("wellbeing-balance", "Paid vacation and a generous holiday schedule, including a year-end break", r"year-end|generous schedule of paid|generous vacation|paid holidays|vacation time", "https://www.careers.ford.com/benefits", CS),
  ("wellbeing-balance", "Hybrid work, with most salaried roles onsite four or more days a week", r"hybrid|onsite four or more days", "https://www.careers.ford.com/search-jobs", "job_ad"),
  ("mission-purpose-impact", "Help people move freely and pursue their dreams", r"move freely|free to move|freedom of movement|pursue their dreams", "https://www.careers.ford.com/search-jobs", "job_ad"),
  ("mission-purpose-impact", "Paid time off to volunteer in the community", r"community service|volunteer|philanthrop|give back", "https://www.careers.ford.com/people-culture", CS),
  ("innovation", "Shaping the future of transportation: electric, software and smart vehicles", r"future of (mobility|transportation)|electric vehicle|\bEVs?\b|smart vehicles|software-defined", "https://www.careers.ford.com/", CS),
  ("inclusion", "Active employee resource groups and a commitment to a diverse workforce", r"employee resource groups", "https://www.careers.ford.com/people-culture", CS),
  # "collaborat" also matches job duties ("collaborate with suppliers"), which overstates
  # this claim (about 59% against about 13% on a strict match, 2026-12-08). Not changed yet.
  ("company-culture", "A collaborative culture of people solving real problems together", r"collaborat|team of doers|better world -- together|part of something bigger", "https://www.careers.ford.com/people-culture", CS),
  ("job-security", "An established global company with more than a century of history", r"established global company|we made history|more than a century|legacy", "https://www.careers.ford.com/", CS),
  ("application-communication", "Apply even if you don't tick every box", r"may not check every box", "https://www.careers.ford.com/search-jobs", "job_ad"),
 ],
 "Netflix": [
  ("compensation", "Personal top-of-market pay", r"top of (their personal )?market|top-of-market", "https://jobs.netflix.com/work-life-philosophy", CS),
  ("compensation", "Choose each year how much pay to take as salary or stock options", r"salary versus stock|stock option", "https://jobs.netflix.com/work-life-philosophy", CS),
  ("compensation", "Pay is salary only, with no bonuses", r"do not have bonuses|solely of an annual salary", "https://explore.jobs.netflix.net/careers", "job_ad"),
  ("compensation", "Comprehensive benefits, including a 401(k) match and family-forming support", r"comprehensive benefits|401\(k\)|family-forming|family forming", "https://jobs.netflix.com/work-life-philosophy", CS),
  ("wellbeing-balance", "Flexible time off for salaried staff, with no set vacation schedule", r"flexible time off|take vacation", "https://jobs.netflix.com/work-life-philosophy", CS),
  ("wellbeing-balance", "Paid leave programs, with parental leave set by what you and your child need", r"parental leave|paid leave of absence", "https://jobs.netflix.com/work-life-philosophy", CS),
  ("wellbeing-balance", "Mental health support, including free counselling and coaching", r"mental health", "https://jobs.netflix.com/work-life-philosophy", CS),
  ("company-culture", "A dream team of high performers", r"dream team|high perform", "https://jobs.netflix.com/culture", CS),
  ("company-culture", "People over process: freedom and responsibility to make your own decisions", r"people over process|freedom and responsibility|freedom to make|context,? not control", "https://jobs.netflix.com/culture", CS),
  ("company-culture", "Extraordinary candor: open feedback is part of everyday work", r"\bcandor\b|\bcandid\b|open feedback", "https://jobs.netflix.com/culture", CS),
  ("job-security", "The keeper test: managers part ways quickly with people they would not fight to keep", r"keeper test", "https://jobs.netflix.com/culture", CS),
  ("leadership", "Leaders give context, not control, and decisions sit with an informed captain", r"context,? not control|informed captain", "https://jobs.netflix.com/culture", CS),
  ("inclusion", "Inclusion is a core Netflix value", r"inclusion is a netflix value|diversity and inclusion", "https://jobs.netflix.com/inclusion", CS),
  ("mission-purpose-impact", "Our mission is to entertain the world", r"entertain the world", "https://jobs.netflix.com/culture", CS),
  ("innovation", "Where creativity meets cutting-edge technology", r"cutting-edge technology|creativity,? intuition", "https://explore.jobs.netflix.net/careers", "job_ad"),
  ("interview-experience", "A meaningful, inclusive interview experience for every candidate", r"meaningful interview experience", "https://explore.jobs.netflix.net/careers", "job_ad"),
 ],
}

# Claim test, 2026-12-08 (Karim). Lines that fail are kept here with the criterion
# they fail (1 says something about working there, 2 AI could repeat or contradict it,
# 3 the employer's own choice) and are never scored. In Supabase they are is_active=false.
NOT_SCORED = {
 ("Ford", "Pay ranges published in job ads"): (3, "Pay range disclosure is a legal requirement in a growing number of US states, not Ford's own choice."),
 ("Ford", "Apply even if you don't tick every box"): (1, "A call to action to apply; it says nothing about working at Ford that AI could repeat."),
}

# Careers-system department -> our tracked job_function_context (US prompts).
FUNC_MAP = {
 "Ford": {
  "PD Operations and Quality": "Product Development, Operations and Quality", "Quality": "Product Development, Operations and Quality",
  "Manufacturing": "Manufacturing", "Manufacturing Engineering": "Manufacturing",
  "Enterprise Technology": "Enterprise Technology", "Marketing & Sales": "Marketing & Sales",
  "Research and Advance Engineering": "Research and Advance Engineering", "Supply Chain": "Supply Chain",
  "Finance": "Finance", "Ford Credit Services": "Finance", "Global Data Insight & Analytics": "Global Data Insight & Analytics",
  "Human Resources": "Human Resources", "Communications": "Communications", "Ford Customer Service": "Customer Experience",
 },
 "Netflix": {
  "Engineering": "Product & Technology", "Data & Insights": "Product & Technology", "Product Management": "Product & Technology",
  "Engineering Operations": "Product & Technology", "Program Management": "Product & Technology",
  "Marketing": "Marketing", "Advertising": "Marketing",
  "Netflix Games Studio": "Content & Production", "Games": "Content & Production", "Inkubator": "Content & Production",
 },
}

def main():
    files = {"Ford": "ford_us_jobs.json", "Netflix": "netflix_us_jobs.json"}
    out = []
    for emp, rows in CLAIMS.items():
        jobs = [j for j in json.load(open(f"{S}/{files[emp]}")) if len(j["description"]) > 200]
        byf = collections.defaultdict(list)
        for j in jobs:
            f = FUNC_MAP[emp].get(j.get("department") or "")
            if f: byf[f].append(j)
        for theme, text, pat, url, stype in rows:
            rx = re.compile(pat, re.I)
            hit = lambda j: bool(rx.search(j["description"]))
            pct = round(100 * sum(map(hit, jobs)) / len(jobs))
            fpct = {f: round(100 * sum(map(hit, js)) / len(js)) for f, js in byf.items() if len(js) >= 10}
            crit, why = NOT_SCORED.get((emp, text), (None, None))
            out.append({"employer": emp, "attribute_id": theme, "claim_text": text,
                        "source_url": url, "source_type": stype,
                        "scored": crit is None, "failed_criterion": crit, "not_scored_reason": why,
                        "job_ads_pct": pct, "job_ads_pct_by_function": fpct, "jobs_scanned": len(jobs)})
    json.dump(out, open(f"{S}/draft_claims.json", "w"), indent=1)
    for c in out:
        flag = "" if c["scored"] else "  [not scored]"
        print(f'{c["employer"]:8} {c["attribute_id"]:26} {c["job_ads_pct"]:>3}% | {c["claim_text"]}{flag}')
    print({e: next(c["jobs_scanned"] for c in out if c["employer"] == e) for e in files})
    for e in files:
        print(e, "functions with >=10 jobs:", sorted(next(c for c in out if c["employer"] == e)["job_ads_pct_by_function"]))

main()
