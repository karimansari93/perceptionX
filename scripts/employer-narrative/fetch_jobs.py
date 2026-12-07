"""Fetch current US job postings (with full descriptions) from the Ford and
Netflix careers systems. Read-only, sequential, gentle pacing.
Usage: python3 -I fetch_jobs.py <out_dir>
"""
import json, sys, time, urllib.request, urllib.parse, html, re

OUT = sys.argv[1]
UA = {"User-Agent": "Mozilla/5.0 (compatible; research-scan)"}

def get(url):
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=40) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:
            if attempt == 3:
                print("FAIL", url[:120], e, file=sys.stderr)
                return None
            time.sleep(2 * (attempt + 1))

def strip(s):
    s = re.sub(r"<[^>]+>", " ", s or "")
    return re.sub(r"\s+", " ", html.unescape(s)).strip()

def netflix():
    base = "https://explore.jobs.netflix.net/api/apply/v2/jobs"
    jobs, start = [], 0
    while True:
        d = get(f"{base}?domain=netflix.com&location=United%20States&start={start}&num=50")
        if not d or not d.get("positions"):
            break
        jobs += d["positions"]
        start += len(d["positions"])
        if start >= d.get("count", 0):
            break
        time.sleep(0.5)
    out = []
    for p in jobs:
        if "United States" not in (p.get("location") or ""):
            continue
        det = get(f"{base}/{p['id']}?domain=netflix.com") or {}
        out.append({
            "employer": "Netflix", "id": str(p["id"]), "title": p.get("name"),
            "location": p.get("location"), "department": p.get("department"),
            "url": p.get("canonicalPositionUrl"),
            "updated": p.get("t_update"),
            "description": strip(det.get("job_description")),
        })
        time.sleep(0.4)
    return out

def ford():
    base = "https://efds.fa.em5.oraclecloud.com/hcmRestApi/resources/latest"
    us_loc = "300000000425727"
    reqs, offset = [], 0
    while True:
        finder = f"findReqs;siteNumber=CX_1,limit=100,offset={offset},locationId={us_loc},sortBy=POSTING_DATES_DESC"
        d = get(f"{base}/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList&finder={urllib.parse.quote(finder, safe=';=,')}")
        if not d or not d.get("items"):
            break
        batch = d["items"][0].get("requisitionList", [])
        if not batch:
            break
        reqs += batch
        offset += len(batch)
        if offset >= d["items"][0].get("TotalJobsCount", 0):
            break
        time.sleep(0.5)
    out = []
    for r in reqs:
        finder = f'ById;Id="{r["Id"]}",siteNumber=CX_1'
        det = get(f"{base}/recruitingCEJobRequisitionDetails?expand=all&onlyData=true&finder={urllib.parse.quote(finder, safe=';=,')}") or {}
        it = (det.get("items") or [{}])[0]
        desc = " ".join(strip(it.get(k)) for k in ("ExternalDescriptionStr", "ExternalResponsibilitiesStr", "ExternalQualificationsStr", "CorporateDescriptionStr", "OrganizationDescriptionStr") if it.get(k))
        out.append({
            "employer": "Ford", "id": str(r["Id"]), "title": r.get("Title"),
            "location": r.get("PrimaryLocation"), "department": it.get("JobFunction") or r.get("JobFunction"),
            "category": it.get("Category"), "organization": it.get("Organization"),
            "url": f"https://efds.fa.em5.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/{r['Id']}",
            "updated": r.get("PostedDate"),
            "description": desc,
        })
        time.sleep(0.4)
    return out

if __name__ == "__main__":
    which = sys.argv[2] if len(sys.argv) > 2 else "both"
    if which in ("both", "netflix"):
        nf = netflix(); json.dump(nf, open(f"{OUT}/netflix_us_jobs.json", "w"))
        print("netflix", len(nf), "with desc", sum(1 for j in nf if len(j["description"]) > 200))
    if which in ("both", "ford"):
        fd = ford(); json.dump(fd, open(f"{OUT}/ford_us_jobs.json", "w"))
        print("ford", len(fd), "with desc", sum(1 for j in fd if len(j["description"]) > 200))
