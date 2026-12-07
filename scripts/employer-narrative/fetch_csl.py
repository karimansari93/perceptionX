"""Fetch current US CSL job postings (Behring, Seqirus, Vifor; Plasma out of
scope) with full descriptions from CSL's Workday site. Sequential, paced.
Usage: python3 -I fetch_csl.py <out_dir>
"""
import json, sys, time, urllib.request, html, re

OUT = sys.argv[1]
BASE = "https://csl.wd1.myworkdayjobs.com/wday/cxs/csl/CSL_External"
US = "bc33aa3152ec42d4995f4791a106ed09"
BUSINESSES = {
    "CSL Behring": "7868fe86a7031000c4f7ff0061ac0000",
    "CSL Seqirus": "7868fe86a7031000c4f7ff0061ac0001",
    "CSL Vifor": "7868fe86a7031000c4f7ff9a62a50001",
}
H = {"User-Agent": "Mozilla/5.0", "Content-Type": "application/json", "Accept": "application/json"}

def req(url, body=None):
    last = None
    for attempt in range(8):
        try:
            data = json.dumps(body).encode() if body is not None else None
            r = urllib.request.Request(url, data=data, headers=H, method="POST" if body is not None else "GET")
            with urllib.request.urlopen(r, timeout=40) as resp:
                time.sleep(4)
                return json.loads(resp.read().decode())
        except Exception as e:
            last = e
            print("retry", attempt, str(e)[:60], flush=True)
            time.sleep(60)
    print("FAIL", url[:100], last, file=sys.stderr)
    return None

def strip(s):
    s = re.sub(r"<[^>]+>", " ", s or "")
    return re.sub(r"\s+", " ", html.unescape(s)).strip()

import os
time.sleep(int(os.environ.get("COOL", "0")))
out = []
ONLY = [b for b in os.environ.get("ONLY", "").split(",") if b]
for biz, fid in BUSINESSES.items():
    if ONLY and biz not in ONLY:
        continue
    offset = 0
    while True:
        d = req(f"{BASE}/jobs", {"appliedFacets": {"locationCountry": [US], "CF_EEB_Company_grouping_on_job_posting_Extended": [fid]},
                                 "limit": 20, "offset": offset, "searchText": ""})
        if not d or not d.get("jobPostings"):
            break
        for p in d["jobPostings"]:
            det = req(f"{BASE}{p['externalPath']}") or {}
            info = det.get("jobPostingInfo", {})
            out.append({"employer": biz, "id": p["externalPath"].split("_")[-1], "title": p.get("title"),
                        "location": info.get("location") or p.get("locationsText"),
                        "department": (p.get("bulletFields") or [None, None, None])[2] if len(p.get("bulletFields") or []) > 2 else None,
                        "url": "https://csl.wd1.myworkdayjobs.com/CSL_External" + p["externalPath"],
                        "updated": info.get("startDate") or p.get("postedOn"),
                        "description": strip(info.get("jobDescription"))})
            json.dump(out, open(f"{OUT}/csl_us_jobs_{os.environ.get('TAG', 'all')}.json", "w"))
            print("saved", len(out), biz, flush=True)
        offset += len(d["jobPostings"])
        if offset >= d.get("total", 0):
            break
        time.sleep(1.5)

json.dump(out, open(f"{OUT}/csl_us_jobs_{os.environ.get('TAG', 'all')}.json", "w"))
import collections
print(len(out), collections.Counter(j["employer"] for j in out), "with desc", sum(len(j["description"]) > 200 for j in out))
