"""Build one Employer Narrative preview page for ONE client from that client's
verified data file only (never more than one client per run).
Usage: python3 -I build_sample.py <client_data.json> <out.html>
"""
import json, sys, math, html

D = json.load(open(sys.argv[1]))
OUT = sys.argv[2]
e = html.escape

THEMES = {
    "mission-purpose-impact": "Mission & Impact", "compensation": "Compensation", "company-culture": "Culture",
    "leadership": "Leadership", "job-security": "Job Security", "career-opportunities": "Career Growth",
    "wellbeing-balance": "Wellbeing & Balance", "inclusion": "Inclusion", "innovation": "Innovation",
    "application-communication": "Application", "candidate-feedback": "Candidate Feedback",
    "interview-experience": "Interviews", "onboarding-experience": "Onboarding",
}
MODELS = {"openai": "ChatGPT", "perplexity": "Perplexity", "google-ai-mode": "Google AI Mode",
          "google-ai-overviews": "Google AI Overviews", "claude": "Claude"}
STATUS_COLOR = {"Aligned": "#0CBCB9", "Aligned but negative": "#F2B8CB", "Gap": "#C9CED8", "Contradiction": "#DB5E89", "Inaccurate": "#B23A63", "Not enough data": "#EEF0F4"}

from decimal import Decimal, ROUND_HALF_UP
def pct(v):
    if v is None: return "n/a"
    if 0 < v < 1: return "under 1%"
    return f"{Decimal(str(v)).quantize(Decimal('1'), rounding=ROUND_HALF_UP)}%"

def band(v):
    if v is None: return "#EEF0F4"
    return "#0CBCB9" if v >= 60 else ("#F2B84B" if v >= 40 else "#DB5E89")

# ---------- radar ----------
def radar(axes, series, size=420):
    cx = cy = size / 2
    r = size / 2 - 70
    n = len(axes)
    pts = lambda vals: [(cx + r * (v or 0) / 100 * math.sin(2 * math.pi * i / n),
                         cy - r * (v or 0) / 100 * math.cos(2 * math.pi * i / n)) for i, v in enumerate(vals)]
    out = [f'<svg viewBox="-95 0 {size + 190} {size}" class="radar" role="img" aria-label="Narrative radar">']
    for ring in (25, 50, 75, 100):
        ring_pts = " ".join(f"{cx + r*ring/100*math.sin(2*math.pi*i/n):.1f},{cy - r*ring/100*math.cos(2*math.pi*i/n):.1f}" for i in range(n))
        out.append(f'<polygon points="{ring_pts}" fill="none" stroke="#E3E6EC" stroke-width="1"/>')
    for i, a in enumerate(axes):
        x = cx + (r + 18) * math.sin(2 * math.pi * i / n)
        y = cy - (r + 18) * math.cos(2 * math.pi * i / n)
        anchor = "middle" if abs(x - cx) < 10 else ("start" if x > cx else "end")
        out.append(f'<line x1="{cx}" y1="{cy}" x2="{cx + r*math.sin(2*math.pi*i/n):.1f}" y2="{cy - r*math.cos(2*math.pi*i/n):.1f}" stroke="#E3E6EC"/>')
        out.append(f'<text x="{x:.1f}" y="{y:.1f}" text-anchor="{anchor}" dominant-baseline="middle" class="ax">{e(THEMES[a])}</text>')
    for s in series:
        vals = s["values"]
        p = pts(vals)
        poly = " ".join(f"{x:.1f},{y:.1f}" for x, y in p)
        out.append(f'<polygon points="{poly}" fill="{s["fill"]}" stroke="{s["stroke"]}" stroke-width="{s.get("w", 2)}" stroke-dasharray="{s.get("dash", "")}" class="{s.get("cls", "")}"/>')
        for (x, y), v in zip(p, vals):
            if v is not None:
                out.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="2.6" fill="{s["stroke"]}" class="{s.get("cls", "")}"/>')
    out.append("</svg>")
    return "".join(out)

axes = D["radar"]["axes"]
series = [
    {"values": D["radar"]["claim_emphasis"], "fill": "rgba(19,39,79,0.06)", "stroke": "#13274F", "w": 2.2},
    {"values": D["radar"]["ai_sentiment"], "fill": "rgba(219,94,137,0.08)", "stroke": "#DB5E89", "w": 2.2, "dash": "6 4"},
]
rival_names = list(D["radar"].get("rivals", {}).keys())
for i, name in enumerate(rival_names):
    series.append({"values": D["radar"]["rivals"][name], "fill": "none", "stroke": "#8A94A8", "w": 1.4,
                   "cls": f"rival rival-{i}" + ("" if i == 0 else " hidden")})

# ---------- page ----------
status_mix = D["status_mix"]
# Legend shares rounded by largest remainder so they always add to 100%.
_fl = {k: math.floor(v) for k, v in status_mix.items()}
for k in sorted(status_mix, key=lambda k: status_mix[k] - _fl[k], reverse=True)[:100 - sum(_fl.values())]:
    _fl[k] += 1
mix_label = _fl
claims_by_theme = {}
for c in D["claims"]:
    claims_by_theme.setdefault(c["theme"], []).append(c)

def chip(status):
    fg = "#13274F" if status in ("Gap", "Not enough data", "Aligned but negative") else "#fff"
    return f'<span class="chip" style="background:{STATUS_COLOR[status]};color:{fg}">{e(status)}</span>'

cards = "".join(f'''
  <article class="card">
    <div class="card-top">{chip(c.get("verdict", "Contradiction"))}<span class="theme">{e(THEMES[c["theme"]])}</span></div>
    <p class="says" style="margin-top:10px">You say</p>
    <h4 style="margin-top:0">{e(c["claim"])}</h4>
    <p class="says" style="margin-top:12px">{e(MODELS.get(c["model"], c["model"]))} told a candidate</p>
    <blockquote>&ldquo;{e(c["quote"])}{"" if c["quote"].rstrip().endswith(("\u201d", '"')) else "&rdquo;"}</blockquote>
    <p class="meta">{"Answers on this theme that state it incorrectly" if c.get("verdict") == "Inaccurate" else "Answers on this theme that contradict the claim"}: {pct(c["contra_pct"])}. {e(c.get("evidence", ""))}</p>
    <div class="reads">AI READS{"".join(f'<span class="src">{e(s)}</span>' for s in c["sources"])}</div>
    <button class="fix" disabled title="Creates an action in your Actions dashboard">Fix</button>
  </article>''' for c in D["wrong"])

lens_cells = "".join(f'''<div class="cell" style="background:{band(v["alignment"])}" title="{e(k)}">
  <span class="cell-name">{e(k)}</span><span class="cell-val">{pct(v["alignment"])}</span></div>''' for k, v in D["lens"]["cells"].items())

model_cells = "".join(f'''<div class="m"><span class="m-name">{e(MODELS.get(k, k))}</span>
  <div class="bar"><div style="width:{v:.0f}%"></div></div><span class="m-val">{pct(v)}</span></div>''' for k, v in D["models"].items())

TA = D.get("theme_alignment", {})  # theme -> % of the theme's answers repeating at least one claim on it
def grp_head(t):
    if t not in TA: return f"<h5>{e(THEMES[t])}</h5>"
    return f'<h5>{e(THEMES[t])} <span class="ta">{pct(TA[t])} of answers on this theme repeat one of these claims</span></h5>'

editor = "".join(f'''<section class="grp">{grp_head(t)}{"".join(f"""
  <div class="claim"><div><p>{e(c["claim"])}</p><p class="src-line">{e(c["source_label"])}{" · Close to the 20% line" if c.get("borderline") else ""}</p></div>{chip(c["status"])}</div>""" for c in cs)}</section>'''
                 for t, cs in sorted(claims_by_theme.items(), key=lambda kv: THEMES[kv[0]]))

rival_switch = ""
if rival_names:
    rival_switch = '<div class="switch">Compare with ' + "".join(
        f'<button class="rb{" on" if i == 0 else ""}" data-i="{i}">{e(n)}</button>' for i, n in enumerate(rival_names)) + "</div>"

notes = "".join(f"<li>{e(n)}</li>" for n in D["notes"])

page = f'''<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Employer Narrative preview: {e(D["client"])}</title>
<link href="https://fonts.googleapis.com/css2?family=Geologica:wght@500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600&display=swap" rel="stylesheet">
<style>
:root{{--navy:#13274F;--rose:#DB5E89;--teal:#0CBCB9;--ink:#1E2433;--mute:#6B7387;--line:#E3E6EC;--bg:#F7F8FA}}
*{{box-sizing:border-box}} body{{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 "Plus Jakarta Sans",system-ui,sans-serif}}
h1,h2,h3,h4,h5{{font-family:Geologica,system-ui,sans-serif;color:var(--navy);margin:0}}
.wrap{{max-width:1120px;margin:0 auto;padding:28px 16px 56px}}
.banner{{background:var(--navy);color:#fff;border-radius:14px;padding:14px 18px;font-size:13px;display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}}
.banner b{{color:#fff}} .banner span{{opacity:.85}}
header.top{{display:flex;justify-content:space-between;align-items:flex-end;gap:24px;flex-wrap:wrap;margin:26px 0 18px}}
header.top h1{{font-size:30px}} .scope{{color:var(--mute);font-size:13px;margin-top:4px}}
.kpi{{display:flex;gap:14px;flex-wrap:wrap}}
.k{{background:#fff;border:1px solid var(--line);border-radius:14px;padding:14px 18px;min-width:170px}}
.k .v{{font-family:Geologica;font-size:34px;color:var(--rose);font-weight:700;line-height:1.1}} .k .l{{font-size:12px;color:var(--mute)}}
.mix{{display:flex;height:10px;border-radius:6px;overflow:hidden;margin-top:10px;background:var(--line)}}
.legend-mix{{display:flex;gap:10px;font-size:12px;color:var(--mute);margin-top:6px;flex-wrap:wrap}}
.panel{{background:#fff;border:1px solid var(--line);border-radius:16px;padding:20px;margin-top:16px}}
.panel h3{{font-size:18px}} .sub{{color:var(--mute);font-size:13px;margin:4px 0 14px}}
.grid2{{display:grid;grid-template-columns:1.1fr .9fr;gap:16px}} @media(max-width:860px){{.grid2{{grid-template-columns:1fr}}}}
.radar{{width:100%;max-width:560px;display:block;margin:0 auto}} .ax{{font:600 11px "Plus Jakarta Sans";fill:#4A5368}}
.hidden{{display:none}} .key{{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;color:var(--mute);justify-content:center}}
.key i{{display:inline-block;width:18px;height:0;border-top:2px solid;vertical-align:middle;margin-right:6px}}
.switch{{font-size:12px;color:var(--mute);text-align:center;margin-top:8px}}
.rb{{border:1px solid var(--line);background:#fff;border-radius:999px;padding:3px 10px;margin:0 3px;font:inherit;cursor:pointer}} .rb.on{{border-color:var(--navy);color:var(--navy);font-weight:600}}
.cards{{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px}}
.card{{border:1px solid var(--line);border-radius:14px;padding:16px;position:relative;background:#fff}}
.card-top{{display:flex;gap:8px;align-items:center}} .theme{{font-size:12px;color:var(--mute)}}
.card h4{{font-size:16px;margin:10px 0 2px}} .says{{font-size:11px;color:var(--mute);margin:0 0 10px;text-transform:uppercase;letter-spacing:.06em}}
blockquote{{margin:0;padding:10px 12px;border-left:3px solid var(--rose);background:#FDF4F7;border-radius:6px;font-size:14px}}
.meta{{font-size:12px;color:var(--mute);margin:8px 0}}
.reads{{font-size:10px;letter-spacing:.08em;color:var(--mute);display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:34px}}
.src{{letter-spacing:0;font-size:12px;border:1px solid var(--line);border-radius:999px;padding:2px 9px;color:var(--ink);background:#fff}}
.fix{{position:absolute;right:16px;bottom:14px;background:var(--navy);color:#fff;border:0;border-radius:8px;padding:6px 14px;font:600 13px "Plus Jakarta Sans";opacity:.9}}
.chip{{font-size:11px;font-weight:600;border-radius:999px;padding:2px 9px;white-space:nowrap}}
.lens{{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}}
.cell{{border-radius:10px;padding:10px 12px;color:#13274F;display:flex;flex-direction:column;min-height:70px;justify-content:space-between}}
.cell-name{{font-size:12px;font-weight:600}} .cell-val{{font-family:Geologica;font-size:20px;font-weight:700}}
.m{{display:grid;grid-template-columns:150px 1fr 48px;gap:10px;align-items:center;margin:8px 0;font-size:13px}}
.bar{{height:8px;background:var(--line);border-radius:6px;overflow:hidden}} .bar div{{height:100%;background:var(--teal)}} .m-val{{font-weight:600;text-align:right}}
.grp{{margin-bottom:14px}} .grp h5{{font-size:13px;color:var(--mute);text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px}}
.claim{{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;padding:8px 0;border-top:1px solid var(--line)}}
.claim p{{margin:0;font-size:14px}} .src-line{{font-size:11px!important;color:var(--mute)}}
.ta{{font-weight:400;font-size:12px;color:var(--mute);margin-left:6px}}
.notes{{font-size:12px;color:var(--mute);margin-top:18px}} .notes li{{margin:3px 0}}
footer{{display:flex;justify-content:space-between;font-size:12px;color:var(--mute);margin-top:22px}}
</style></head><body><div class="wrap">
<div class="banner"><span><b>Preview.</b> Employer Narrative is coming to your PerceptionX report from 2027.</span><span>Prepared for {e(D["client"])}</span></div>
<header class="top"><div><h1>Employer Narrative</h1><div class="scope">{e(D["scope"])}</div></div>
<div class="kpi">
  <div class="k"><div class="v">{pct(D["alignment"])}</div><div class="l">{D.get("alignment_label", "Narrative alignment<br>answers that repeat at least one of your claims")}</div></div>
  <div class="k"><div class="l">Your claims, by status</div>
    <div class="mix">{"".join(f'<div style="width:{v}%;background:{STATUS_COLOR[s]}"></div>' for s, v in status_mix.items() if v)}</div>
    <div class="legend-mix">{"".join(f'<span>{e(s)} {mix_label[s]}%</span>' for s, v in status_mix.items() if v)}</div></div>
</div></header>

<div class="grid2">
<section class="panel"><h3>What you say against what AI says</h3>
<p class="sub">{e(D["radar"]["subtitle"])}</p>
{radar(axes, series)}
<div class="key"><span><i style="border-color:#13274F"></i>Your emphasis</span><span><i style="border-color:#DB5E89;border-top-style:dashed"></i>AI sentiment</span>{'<span><i style="border-color:#8A94A8"></i>Market peer sentiment</span>' if rival_names else ''}</div>
{rival_switch}
<p class="sub" style="margin-top:10px">{e(D["radar"]["note"])}</p>
</section>
<section class="panel"><h3>{e(D["lens"]["title"])}</h3><p class="sub">{e(D["lens"]["subtitle"])}</p>
<div class="lens">{lens_cells}</div>
<h3 style="margin-top:22px">By AI assistant</h3><p class="sub">Narrative alignment in each assistant's answers.</p>{model_cells}
</section></div>

<section class="panel"><h3>What AI gets wrong</h3><p class="sub">{e(D["wrong_subtitle"])}</p><div class="cards">{cards}</div></section>

<section class="panel"><h3>Your narrative</h3><p class="sub">{e(D.get("narrative_subtitle", "Drafted by PerceptionX from your careers site and current US job ads. You can edit, remove or add claims at any time."))}</p>{editor}</section>

<ul class="notes">{notes}</ul>
<footer><span>PerceptionX</span><span>perceptionx.ai</span></footer>
</div>
<script>
document.querySelectorAll('.rb').forEach(b=>b.addEventListener('click',()=>{{
  document.querySelectorAll('.rb').forEach(x=>x.classList.remove('on'));b.classList.add('on');
  document.querySelectorAll('.rival').forEach(el=>el.classList.add('hidden'));
  document.querySelectorAll('.rival-'+b.dataset.i).forEach(el=>el.classList.remove('hidden'));
}}));
</script></body></html>'''

assert "—" not in page, "em dash in page"
open(OUT, "w").write(page)
print("wrote", OUT, len(page))
