"""Build the white paper's intro-trends charts: injuries, car miles, citations and the Berkeley speeding series.

    python3 tools/street-safety/intro-trends-embed.py            # rebuild from the tracked inputs
    python3 tools/street-safety/intro-trends-embed.py --update   # fetch new months first

Writes scratch/embeds/intro-{core,injuries,vmt,tickets,speeding}/index.html (gitignored). The front page frames
intro-core with ::scratch{block="intro-core"}; `npm run deploy-docs` copies each page to site/data/embeds/<name>.html,
the copy the site publishes (site/src/doc-embeds.mjs). Inputs are tracked in data/extract/enforcement/ (see its
manifest.json); the injuries come from DataSF through lib/sfdata.py. Four compact charts:

  1. People police reported severely hurt or killed a year (DataSF nwes-mmgh), counted
     per person (case_id_pkey, victim_id) with victim_degree_of_injury "Severe Injury" or
     "Fatal Injury", from one cached read (lib/sfdata.py).
  2. Vehicle miles per person per day (SF Environment, March 2026: 2019, 2020, 2021,
     2022 and September 2025) against its 2030 goal.
  3. Police traffic violations and speed camera tickets a month, as each year's average:
     SFPD's monthly Traffic Violation Reports and SFMTA's speed cameras (DataSF d5uh-bk84).
  4. Share of vehicles over the speed limit at the synthetic control (streets without
     cameras) only, redrawn from Figure 7 (printed p. 22, PDF p. 23) of SFMTA's 18-month speed camera report
     (UC Berkeley SafeTREC study).

SFPD counting rule, the 2025 Civil Grand Jury's (Failed Vision, p. 16, Figure 4,
footnote 39, "SFPD, Traffic Violation Reports"): "Total Traffic Violations" in each
monthly report's Grand Total, all stations plus the Traffic Company, leaving out
non-traffic violations. The 2014-vs-2015 reports add a TACT (Tactical) row to the
Grand Total that later reports leave out, so it is subtracted: January to August 2014
and July 2015 (TACT below). Where SFPD published two versions of a 2015 month, the
version without TACT is kept; the dropped version must exceed it by exactly its TACT
row. A version identical to the same month a year earlier is a mislabelled copy (the
January 2018 report's title reads "Jan. 2018 vs Jan. 2018") and is dropped. Any other
month with two versions is their mean. Monthly rows before June 2025 come from SFPD's
PDFs, parsed into data/extract/enforcement/tvr-monthly.json by
tools/street-safety/parse-tvr.py; the HTML pages SFPD has posted since are
parsed here, into data/extract/enforcement/tvr-html-monthly.json with each page's
address and SHA-256. SFPD's own pages and report text are not in this repo.

--update is bounded: it reads SFPD's report listing and fetches only department-wide
pages not already listed in tvr-html-monthly.json, and re-queries DataSF d5uh-bk84 only
when its rowsUpdatedAt has moved. A failed fetch keeps the last good copy.

Quality checks run on every build and stop it, leaving the old embed in place, when
they fail: no missing month from 2014-01 to the latest; each HTML month's eleven types
sum to its total; each dropped TACT version differs by its TACT row; each year's
police total is within 25% of the Jury's Figure 4 bar (the gap is printed for every
year, inside or outside the 250-violation reading tolerance);
the injury series reproduces the values last checked (INJURIES_CHECKED); camera months
are contiguous with no citations before August 2025; the digitized Berkeley series has
values in 0 to 40 percent for at least 95 of its weeks, and its detected phase lines
fall within two weeks of the report's dates.

Layout (Bryan, 2026-11-12): one chart per embed, each in its own doc section, up to 600px wide
("Make each chart twice the size and separate into separate sections"); goals drawn as
horizontal reference lines; one-line titles, no subtitles; one short source line under each
chart.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse, collections, datetime, hashlib, html, json, os, re, statistics, subprocess, sys, tempfile, urllib.request

ROOT = paths.ROOT
import sfdata  # noqa: E402
ENF = os.path.join(ROOT, "data", "extract", "enforcement")
TVR_HTML = os.path.join(ENF, "tvr-html")                       # fetched pages, gitignored
TVR_HTML_ROWS = os.path.join(ENF, "tvr-html-monthly.json")     # the numbers read from them, tracked
TVR_PDF_MONTHS = os.path.join(ENF, "tvr-monthly.json")
CAM_CACHE = os.path.join(ENF, "d5uh-monthly.json")
FIG7_CACHE = os.path.join(ENF, "safetrec-fig7.json")
REPORT_PDF_CANDIDATES = [
    os.path.join(ROOT, ".cache", "enforcement", "sfmta-18-month-report.pdf"),  # downloaded from REPORT_URL, untracked
]
EMBEDS = os.path.join(ROOT, "scratch", "embeds")
# One embed per chart (Bryan, 2026-11-12: "separate into separate sections").
# intro-core is the front page pair: injuries and car miles only (Bryan, 2026-12-03).
BLOCKS = ["intro-core", "intro-injuries", "intro-vmt", "intro-tickets", "intro-speeding"]

SFPD_LIST = "https://www.sanfranciscopolice.org/stay-safe/crime-data/traffic-violation-reports"
SFPD_PAGE = "https://www.sanfranciscopolice.org/department-wide-traffic-violations-issuance-division-and-{n}"
CAM_META = "https://data.sf.gov/api/views/d5uh-bk84.json"
CAM_QUERY = ("https://data.sf.gov/resource/d5uh-bk84.json?$select=date_trunc_ym(date)%20as%20m,"
             "sum(issued_citations)%20as%20c,sum(issued_warnings)%20as%20w&$group=m&$order=m")
REPORT_URL = "https://www.sfmta.com/media/50300/download"
UA = {"User-Agent": "Mozilla/5.0 (sf-works research)"}

MON = {m: i + 1 for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"])}
TYPES = ["red_light", "stop_sign", "ped_row", "speeding", "fty_turning", "cell_phone", "unlicensed",
         "suspended", "ped_off", "bike_off", "other"]
NAMES = ["Red Light", "Stop Sign", "Ped Right of Way", "Speeding", "Failure to Yield w/Turning", "Cell Phone",
         "Unlicensed Driver", "Suspended License", "Ped Offenses", "Bike Offenses", "Other Traffic Violations",
         "Total Traffic Violations", "Focus on the Five Totals", "Non-Traffic Violations"]
KEYS = TYPES + ["total", "f5", "nontraffic"]

# TACT (Tactical) rows in the 2014-vs-2015 reports' Grand Totals, read off the reports in
# data/extract/enforcement/tvr-txt/ (gitignored). 2014-01 to 2014-08 and 2015-07 have no TACT-free version and
# are subtracted; the other 2015 values check the TACT-free version that is kept.
TACT = {"2014-01": 416, "2014-02": 356, "2014-03": 503, "2014-04": 441, "2014-05": 333, "2014-06": 285,
        "2014-07": 345, "2014-08": 312,
        "2015-01": 570, "2015-02": 452, "2015-03": 570, "2015-04": 510, "2015-05": 290, "2015-06": 276,
        "2015-07": 464, "2015-08": 433}
TACT_FILES = {"01-2014 vs 01-2015 by Stations - 1.txt", "27448-Feb 2015 - Traffic Stat.txt",
              "27457-03-2014 vs 03-2015 by Stations - Details.txt (hand)", "27531-04-2014 vs 04-2015 by Stations - 1.txt",
              "27530-05-2014 vs 05-2015 by Stations - 1.txt", "27529-06-2014 vs 06-2015 by Stations - 1.txt",
              "27528-07-2014 vs 07-2015 by Stations - 1.txt", "27527-08-2014 vs 08-2015 by Stations - 1.txt"}
# The Jury's Figure 4 bars (Failed Vision, p. 16), stations plus Traffic Company, in thousands,
# measured off a 600 dpi render of the report's page 16 (2026-11-12).
JURY_FIG4 = {2014: 120.1, 2015: 119.9, 2016: 100.6, 2017: 78.9, 2018: 50.7, 2019: 45.9, 2020: 14.5,
             2021: 10.0, 2022: 4.1, 2023: 5.8, 2024: 15.4}
JURY_TOL = 250        # bar-reading tolerance, violations
JURY_URL = "https://media.api.sf.gov/documents/2025_CGJ_Report_Failed_Vision.pdf#page=16"
VOICE_URL = "https://thevoicesf.org/sfpd-on-track-to-issue-more-traffic-citations-in-2025-but-far-below-past-levels/"

# People severely hurt or killed a year (nwes-mmgh), as last checked on the 2026-10-20 read.
# injuries() recomputes the series and fails when a year moves, so a revision is seen, not absorbed.
INJURIES_CHECKED = {2015: 261, 2016: 307, 2017: 281, 2018: 306, 2019: 336, 2020: 256, 2021: 298,
                    2022: 321, 2023: 261, 2024: 341, 2025: 274}
INJ_SELECT = ("case_id_pkey,victim_id,victim_age,victim_degree_of_injury,victim_role,collision_datetime,"
              "collision_time,tb_latitude,tb_longitude,primary_rd,secondary_rd,intersection,distance,ped_action,street_of_travel,"
              "move_pre_acc,party_type,party_number_ckey,type_of_collision,vz_pcf_code")  # injury-heat-embed.py's, so one cache entry
SEVERE = {"Severe Injury", "Fatal Injury"}
# Vehicle miles per person per day, SF Environment's status sheet (March 2026). The last point is
# September 2025, placed at 2025 + 8/12.
VMT = [[2019, 12.4], [2020, 9.2], [2021, 9.4], [2022, 10.5], [2025 + 8 / 12, 12]]
VMT_URL = "https://www.sfenvironment.org/files/2026-03/Item%2008.%20SF%20CAP%20Update%20Sector%20Goals%20%26%20Current%20Status.pdf"
# Berkeley phases, from the report (printed p. 8, PDF p. 9): "official 60-day warning period lasted from June 6, 2025, to
# August 4, 2025, and the agency began issuing citations on August 5, 2025."
PHASES = ["2025-06-06", "2025-08-05"]


class CheckFailed(Exception):
    pass


def get(url, timeout=60):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def today():
    return datetime.date.today().isoformat()


# ---------------------------------------------------------------- SFPD

def update_sfpd():
    """Fetch department-wide report pages that are listed but not cached. Returns pages added."""
    os.makedirs(TVR_HTML, exist_ok=True)
    known = json.load(open(TVR_HTML_ROWS))["pages"]
    try:
        listing = get(SFPD_LIST).decode("utf-8", "replace")
    except Exception as e:  # keep the last good copy
        print(f"SFPD listing fetch failed, keeping cache: {e}", file=sys.stderr)
        return []
    ns = sorted({int(n or 0) for n in re.findall(r"department-wide-traffic-violations-issuance-division-and(?:-(\d+))?\"", listing)})
    added = []
    for n in ns:
        path = os.path.join(TVR_HTML, "dw.html" if n == 0 else f"dw-{n}.html")
        if os.path.basename(path) in known or os.path.exists(path):
            continue
        url = SFPD_PAGE.format(n=n) if n else SFPD_PAGE.replace("-{n}", "")
        try:
            body = get(url)
        except Exception as e:
            print(f"SFPD page {n} fetch failed, skipped: {e}", file=sys.stderr)
            continue
        if b"Grand Total" not in body:
            print(f"SFPD page {n} has no Grand Total table, not saved", file=sys.stderr)
            continue
        with open(path, "wb") as f:
            f.write(body)
        added.append(os.path.basename(path))
    meta = {"listing_read": today(), "pages": len(ns)}
    with open(os.path.join(ENF, "tvr-listing-read.json"), "w") as f:
        json.dump(meta, f, indent=1, sort_keys=True)
    return added


def months_in(title):
    return ["%s-%02d" % (y, MON[m.lower()[:3]]) for m, y in re.findall(r"([A-Za-z]{3,5})\.?\s*(\d{4})", title)
            if m.lower()[:3] in MON]


def page_url(name):
    n = re.match(r"dw(?:-(\d+))?\.html$", name).group(1)
    return SFPD_PAGE.format(n=n) if n else SFPD_PAGE.replace("-{n}", "")


def read_page(body):
    """Monthly citywide rows from one of SFPD's HTML pages, keyed by YYYY-MM."""
    t = body.decode("utf-8", "replace")
    ms = months_in(re.search(r"<title>(.*?)</title>", t, re.S).group(1))
    seg = t[t.rfind("Grand Total"):]
    seg = re.sub(r"</t[dh]>", "|", seg)
    seg = re.sub(r"</tr>", "\n", seg)
    seg = html.unescape(re.sub("<[^>]+>", "", seg))
    tab = {}
    for line in seg.splitlines():
        parts = [p.strip() for p in line.split("|")]
        if len(parts) >= 3 and parts[0]:
            tab[parts[0]] = parts[1:3]
    return {ym: {k: float(tab[n][j].replace(",", "")) for k, n in zip(KEYS, NAMES)} for j, ym in enumerate(ms)}


def parse_html_pages():
    """Monthly rows from SFPD's HTML pages (June 2025 on), keyed by YYYY-MM. A page fetched here and not yet in
    tvr-html-monthly.json is parsed into it; the rest come from that file, so a fresh clone needs no pages."""
    saved = json.load(open(TVR_HTML_ROWS))
    new = [n for n in sorted(os.listdir(TVR_HTML)) if re.match(r"dw(-\d+)?\.html$", n) and n not in saved["pages"]] \
        if os.path.isdir(TVR_HTML) else []
    for name in new:
        with open(os.path.join(TVR_HTML, name), "rb") as f:
            body = f.read()
        months = read_page(body) if name != "dw.html" else {}  # the unnumbered page has never been read for the chart
        for ym, rec in months.items():
            if sum(rec[k] for k in TYPES) != rec["total"]:
                raise CheckFailed(f"SFPD {ym} ({name}): eleven types sum to {sum(rec[k] for k in TYPES):.0f}, total {rec['total']:.0f}")
        saved["pages"][name] = {"url": page_url(name), "sha256": hashlib.sha256(body).hexdigest(), "months": months}
    if new:
        with open(TVR_HTML_ROWS, "w") as f:
            json.dump(saved, f, indent=1, sort_keys=True)
            f.write("\n")
    rows = {}
    for name in sorted(saved["pages"]):
        for ym, rec in saved["pages"][name]["months"].items():
            rows.setdefault(ym, []).append(dict(rec, src=name))
    return rows


def sfpd_monthly():
    """One record per month: total and speeding, with the version rule from the docstring."""
    raw = json.load(open(TVR_PDF_MONTHS))
    html_rows = parse_html_pages()
    for ym, recs in html_rows.items():
        for r in recs:
            if sum(r[k] for k in TYPES) != r["total"]:
                raise CheckFailed(f"SFPD {ym} ({r['src']}): eleven types sum to {sum(r[k] for k in TYPES):.0f}, total {r['total']:.0f}")
        raw[ym] = recs  # HTML pages supersede any PDF copy of the same month
    out = {}
    for ym in sorted(raw):
        recs = raw[ym]
        prev = raw.get("%d-%s" % (int(ym[:4]) - 1, ym[5:]))
        prev_tot = {r.get("total") for r in prev} if prev else set()
        vers = {}
        for r in recs:
            if r.get("total") is None:
                continue
            vers[r["total"]] = r
        if len(vers) > 1:
            vers = {t: r for t, r in vers.items() if t not in prev_tot} or vers
        if len(vers) > 1:  # a 2015 month in both a TACT report and a later one: keep the TACT-free version
            clean = {t: r for t, r in vers.items() if r.get("src") not in TACT_FILES}
            for t, r in vers.items():
                if t not in clean and clean and min(abs(t - TACT[ym] - c) for c in clean) > 0.5:
                    raise CheckFailed(f"SFPD {ym}: TACT version {t:.0f} minus TACT {TACT[ym]} matches no other version {sorted(clean)}")
            vers = clean or vers
        if len(vers) == 1:
            (t, r), = vers.items()
            if r.get("src") in TACT_FILES:
                if ym not in TACT:
                    raise CheckFailed(f"SFPD {ym}: only version is from a TACT report but no TACT row is recorded")
                vers = {t - TACT[ym]: r}
        tot = statistics.mean(vers)
        sp = [r.get("speeding") for r in vers.values() if r.get("speeding") is not None]  # TACT speeding is 9 to 32 a month, left in
        out[ym] = {"total": tot, "speeding": statistics.mean(sp) if sp else None, "versions": len(vers)}
    # check: no gaps from 2014-01 to the latest month
    y, m = 2014, 1
    last = max(out)
    while "%d-%02d" % (y, m) <= last:
        if "%d-%02d" % (y, m) not in out:
            raise CheckFailed(f"SFPD month {y}-{m:02d} missing")
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return out


def sfpd_years(monthly):
    yrs = {}
    for ym, r in monthly.items():
        d = yrs.setdefault(int(ym[:4]), {"total": 0.0, "speeding": 0.0, "months": 0, "last": ym})
        d["total"] += r["total"]
        d["speeding"] += r["speeding"] or 0
        d["months"] += 1
        d["last"] = max(d["last"], ym)
    # Against the Jury's Figure 4, year by year. A gap is reported, not failed on, unless it is
    # so large (over 25%) that the parse has broken.
    gaps = {}
    for yr, k in sorted(JURY_FIG4.items()):
        ours = yrs[yr]["total"]
        gaps[yr] = ours - k * 1000
        flag = "match" if abs(gaps[yr]) <= JURY_TOL else "GAP"
        print(f"Jury Fig. 4 {yr}: ours {ours:,.0f}, Jury {k * 1000:,.0f}, gap {gaps[yr]:+,.0f} {flag}", file=sys.stderr)
        if abs(gaps[yr]) > 0.25 * k * 1000:
            raise CheckFailed(f"{yr} total {ours:.0f} is more than 25% from the Jury's {k}k: parse broken?")
    return yrs, gaps


def year_ranges(ys):
    """[2015, 2016, 2017, 2018, 2022] -> '2015 to 2018 and 2022'; a two-year run is two items."""
    runs, cur = [], []
    for y in sorted(ys):
        if cur and y != cur[-1] + 1:
            runs.append(cur); cur = []
        cur.append(y)
    if cur:
        runs.append(cur)
    parts = []
    for r in runs:
        parts += [str(y) for y in r] if len(r) <= 2 else [f"{r[0]} to {r[-1]}"]
    return parts[0] if len(parts) == 1 else ", ".join(parts[:-1]) + " and " + parts[-1]


# ---------------------------------------------------------------- injuries

def injuries():
    """People severely hurt or killed a year, 2015 to the last full year, from the cached nwes-mmgh read."""
    V = sfdata.fetch("nwes-mmgh", select=INJ_SELECT, floor=80000)
    people, killed = {}, {}
    for r in V.rows:
        d = r.get("collision_datetime") or ""
        if r.get("victim_degree_of_injury") in SEVERE and len(d) >= 10:
            people[(r["case_id_pkey"], r["victim_id"])] = int(d[:4])
            if r.get("victim_degree_of_injury") == "Fatal Injury":
                killed[(r["case_id_pkey"], r["victim_id"])] = int(d[:4])
    n = collections.Counter(people.values())
    nk = collections.Counter(killed.values())
    last = max(r["collision_datetime"][:10] for r in V.rows if len(r.get("collision_datetime") or "") >= 10)
    last_full = int(last[:4]) - (last[5:] < "12-29")
    series = [[y, n[y]] for y in range(2015, last_full + 1)]
    moved = {y: (INJURIES_CHECKED[y], c) for y, c in series if y in INJURIES_CHECKED and INJURIES_CHECKED[y] != c}
    if moved:
        raise CheckFailed(f"nwes-mmgh severe+fatal counts moved since last checked (year: checked, now): {moved}")
    deaths = [[y, nk[y]] for y, _ in series]
    return series, V.fetched_on.isoformat(), deaths


# ---------------------------------------------------------------- cameras

def update_cameras():
    try:
        meta = json.loads(get(CAM_META))
    except Exception as e:
        print(f"DataSF metadata fetch failed, keeping cache: {e}", file=sys.stderr)
        return False
    stamp = meta.get("rowsUpdatedAt")
    old = json.load(open(CAM_CACHE)) if os.path.exists(CAM_CACHE) else {}
    if old.get("rowsUpdatedAt") == stamp:
        return False
    try:
        rows = json.loads(get(CAM_QUERY))
    except Exception as e:
        print(f"DataSF query failed, keeping cache: {e}", file=sys.stderr)
        return False
    months = {r["m"][:7]: {"citations": int(float(r["c"])), "warnings": int(float(r["w"]))} for r in rows}
    if old.get("months") and len(months) < len(old["months"]):
        print("DataSF returned fewer months than the cache, keeping cache", file=sys.stderr)
        return False
    upd = datetime.datetime.fromtimestamp(stamp, datetime.timezone.utc).date().isoformat()
    with open(CAM_CACHE, "w") as f:
        json.dump({"rowsUpdatedAt": stamp, "rows_updated": upd, "queried": today(), "months": months},
                  f, indent=1, sort_keys=True)
    return True


def camera_years():
    c = json.load(open(CAM_CACHE))
    months = c["months"]
    keys = sorted(months)
    for a, b in zip(keys, keys[1:]):
        ya, ma = int(a[:4]), int(a[5:])
        if (ya + (ma == 12), 1 if ma == 12 else ma + 1) != (int(b[:4]), int(b[5:])):
            raise CheckFailed(f"camera months not contiguous: {a} then {b}")
    if any(months[k]["citations"] for k in keys if k < "2025-08"):
        raise CheckFailed("camera citations before August 2025")
    yrs = {}
    for k in keys:
        if months[k]["citations"] == 0:
            continue  # warnings only
        d = yrs.setdefault(int(k[:4]), {"total": 0, "months": 0, "first": k, "last": k})
        d["total"] += months[k]["citations"]
        d["months"] += 1
        d["last"] = k
    return yrs, c


# ---------------------------------------------------------------- Berkeley (SafeTREC) via SFMTA Figure 7

def digitize_fig7():
    """Weekly share over the limit, camera sites and synthetic control, read off the 18-month report's Figure 7 (printed p. 22, PDF page 23).

    Calibration is from the figure itself: the y gridlines (0 to 30 in steps of 5) and
    the centres of the x category labels (2024 week 14 to 2026 week 8, every 8 categories).
    A point the other line hides takes the other line's value. Precision is about half
    a percentage point; dates are as labelled, to within a week or two.
    """
    pdf = next((p for p in REPORT_PDF_CANDIDATES if os.path.exists(p)), None)
    if pdf is None:
        pdf = REPORT_PDF_CANDIDATES[-1]
        os.makedirs(os.path.dirname(pdf), exist_ok=True)
        with open(pdf, "wb") as f:
            f.write(get(REPORT_URL, timeout=120))
    from PIL import Image  # only needed here
    with tempfile.TemporaryDirectory() as td:
        subprocess.run(["pdftoppm", "-f", "23", "-l", "23", "-r", "600", "-png", pdf, os.path.join(td, "p")],
                       check=True, capture_output=True)
        png = [f for f in os.listdir(td) if f.endswith(".png")][0]
        im = Image.open(os.path.join(td, png)).convert("RGB")
    px = im.load()
    s = 600 / 140
    X0, X1, Y0, Y1 = int(205 * s), int(715 * s), int(935 * s), int(1085 * s)

    # y gridlines at the right edge of the plot
    x = int(700 * s)
    rows = [y for y in range(Y0, Y1 + 30) if 180 < px[x, y][0] < 235 and abs(px[x, y][0] - px[x, y][2]) < 12]
    grid, cur = [], []
    for y in rows:
        if cur and y > cur[-1] + 2:
            grid.append(cur); cur = []
        cur.append(y)
    grid.append(cur)
    gy = [sum(g) / len(g) for g in grid]
    if len(gy) != 7:
        raise CheckFailed(f"Figure 7: found {len(gy)} gridlines, expected 7")
    top, zero = gy[0], gy[-1]
    val = lambda yy: (zero - yy) / ((zero - top) / 30)

    red, blue = {}, {}
    for xx in range(X0, X1):
        ry = [y for y in range(Y0, Y1) if px[xx, y][0] > 200 and px[xx, y][1] < 140 and px[xx, y][2] < 140]
        by = [y for y in range(Y0, Y1) if px[xx, y][2] > 200 and px[xx, y][0] < 150 and px[xx, y][1] < 170]
        if ry: red[xx] = sum(ry) / len(ry)
        if by: blue[xx] = sum(by) / len(by)

    # x category label centres
    ly0, ly1 = int(1089 * s), int(1103 * s)
    cols = [xx for xx in range(X0 - 40, X1 + 40) if any(px[xx, y][0] < 120 for y in range(ly0, ly1))]
    groups, cur = [], []
    for xx in cols:
        if cur and xx > cur[-1] + 25:
            groups.append(cur); cur = []
        cur.append(xx)
    groups.append(cur)
    L = [(g[0] + g[-1]) / 2 for g in groups]
    if len(L) != 13:
        raise CheckFailed(f"Figure 7: found {len(L)} x labels, expected 13")
    sp = (L[-1] - L[0]) / 96
    weeks = [(2024, 14), (2024, 22), (2024, 30), (2024, 38), (2024, 46), (2025, 2), (2025, 10), (2025, 18),
             (2025, 27), (2025, 36), (2025, 44), (2025, 52), (2026, 8)]
    lab = [datetime.date.fromisocalendar(y, w, 1) for y, w in weeks]

    def date_at(i):
        if i >= 96:
            return lab[12] + datetime.timedelta(weeks=i - 96)
        k = i // 8
        return lab[k] + (lab[k + 1] - lab[k]) * ((i - 8 * k) / 8)

    def samp(m, xc):
        v = [m[xx] for xx in range(int(xc) - 3, int(xc) + 4) if xx in m]
        return round(val(sum(v) / len(v)), 1) if v else None

    series, i = [], 0
    right = max(max(red), max(blue))
    while L[0] + i * sp <= right + 2:
        xc = L[0] + i * sp
        t, c = samp(red, xc), samp(blue, xc)
        series.append({"week": date_at(i).isoformat(), "camera": t if t is not None else c, "comparison": c if c is not None else t})
        i += 1

    # The two dashed phase lines: grey dashed pixels in the plot between the lines
    def phase_cols():
        xs = []
        for xx in range(X0, X1):
            dark = sum(1 for y in range(Y0, Y1) if px[xx, y][0] < 170 and abs(px[xx, y][0] - px[xx, y][2]) < 20)
            if dark > 200:
                xs.append(xx)
        out, cur = [], []
        for xx in xs:
            if cur and xx > cur[-1] + 5:
                out.append(sum(cur) / len(cur)); cur = []
            cur.append(xx)
        if cur:
            out.append(sum(cur) / len(cur))
        return out
    ph = phase_cols()
    phases = [date_at(round((p - L[0]) / sp)).isoformat() for p in ph]
    res = {"source_pdf_page": 23, "weeks": series, "phase_lines": phases, "read": today()}
    with open(FIG7_CACHE, "w") as f:
        json.dump(res, f, indent=1, sort_keys=True)
    return res


def fig7():
    res = json.load(open(FIG7_CACHE)) if os.path.exists(FIG7_CACHE) else digitize_fig7()
    good = [w for w in res["weeks"] if w["camera"] is not None and 0 <= w["camera"] <= 40 and 0 <= w["comparison"] <= 40]
    if len(good) < 95:
        raise CheckFailed(f"Figure 7: only {len(good)} usable weeks")
    # The detected dashed lines must sit near the report's own dates; the chart draws the report's.
    det = res.get("phase_lines") or []
    if len(det) != 2 or any(abs((datetime.date.fromisoformat(a) - datetime.date.fromisoformat(b)).days) > 14
                            for a, b in zip(det, PHASES)):
        raise CheckFailed(f"Figure 7: detected phase lines {det} are not within two weeks of {PHASES}")
    return res


# ---------------------------------------------------------------- page

def fmt_k(v):
    return f"{v/1000:.1f}k" if v < 10000 else f"{v/1000:.0f}k" if v >= 100000 else f"{v/1000:.1f}k"


def build(args):
    if args.update:
        added = update_sfpd()
        print("SFPD pages added:", added or "none")
        print("DataSF d5uh-bk84 refreshed:", update_cameras())
    if args.redigitize or not os.path.exists(FIG7_CACHE):
        digitize_fig7()

    monthly = sfpd_monthly()
    py, gaps = sfpd_years(monthly)
    cy, cam = camera_years()
    f7 = fig7()
    inj, inj_read, deaths = injuries()
    listing_read = json.load(open(os.path.join(ENF, "tvr-listing-read.json")))["listing_read"] \
        if os.path.exists(os.path.join(ENF, "tvr-listing-read.json")) else "2026-10-22"

    mname = lambda ym: datetime.date(int(ym[:4]), int(ym[5:]), 1).strftime("%B")
    police = [[y, round(d["total"] / d["months"])] for y, d in sorted(py.items())]
    cams = [[y, round(d["total"] / d["months"])] for y, d in sorted(cy.items())]
    p_last_y = max(py); c_last_y = max(cy); c_first_y = min(cy)
    p_last, c_last, c_first = py[p_last_y], cy[c_last_y], cy[c_first_y]
    part = lambda d, y: f"{mname(d['first'])} to {mname(d['last'])} {y}"
    for d in py.values():
        d.setdefault("first", min(k for k in monthly if k[:4] == d["last"][:4]))
    partials = []
    if c_first["months"] < 12:
        partials.append(f"cameras {part(c_first, c_first_y)}")
    if c_last_y != c_first_y and c_last["months"] < 12:
        partials.append(f"cameras {part(c_last, c_last_y)}")
    if p_last["months"] < 12:
        partials.append(f"police {part(p_last, p_last_y)}")

    weeks = f7["weeks"]
    pre = [w for w in weeks if w["week"] < PHASES[0]]
    base_cam = statistics.mean(w["camera"] for w in pre)
    base_cmp = statistics.mean(w["comparison"] for w in pre)
    tail = weeks[-4:]
    end_cam = statistics.mean(w["camera"] for w in tail)
    end_cmp = statistics.mean(w["comparison"] for w in tail)
    last_week = datetime.date.fromisoformat(weeks[-1]["week"])
    hidden = sum(1 for w in weeks if w["camera"] == w["comparison"])

    data = {
        "inj": inj, "deaths": deaths, "vmt": VMT,
        "police": police, "cams": cams,
        "berk": [[w["week"], w["camera"], w["comparison"]] for w in weeks],
        "phases": PHASES,
        "berkStats": {"baseCam": round(base_cam), "baseCmp": round(base_cmp),
                      "endCam": round(end_cam), "endCmp": round(end_cmp)},
    }
    sp25 = round(py[2025]["speeding"])
    cam_q = cam.get("queried", "2026-11-12")
    cam_upd = cam.get("rows_updated", "")

    # One source line under the whole grid (Bryan, 2026-11-12: "Leave sources off the graphs.
    # Add brief source information at the bottom of the chart ... more detailed 'About this
    # data' goes at the end of the whole doc").
    a = lambda url, text: f"<a href=\"{url}\" target=\"_blank\">{text}</a>"
    tail = " Details at the end of this doc."
    sources = {
        "intro-core": f"Sources: {a('https://data.sfgov.org/d/nwes-mmgh', 'DataSF injuries')} and {a(VMT_URL, 'SF Environment')}.{tail}",
        "intro-injuries": f"Source: {a('https://data.sfgov.org/d/nwes-mmgh', 'DataSF injuries')}.{tail}",
        "intro-vmt": f"Source: {a(VMT_URL, 'SF Environment')}.{tail}",
        "intro-tickets": f"Sources: {a(SFPD_LIST, 'SFPD')} and {a('https://data.sfgov.org/d/d5uh-bk84', 'DataSF speed cameras')}.{tail}",
        "intro-speeding": f"Source: {a(REPORT_URL + '#page=23', 'UC Berkeley via SFMTA')}.{tail}",
    }
    blob = json.dumps(data, separators=(",", ":"))
    for block in BLOCKS:
        page = TEMPLATE.replace("__DATA__", blob).replace("__SOURCES__", sources[block]).replace("__CHART__", block)
        if "__" in page:
            raise CheckFailed("unfilled placeholder")
        out = os.path.join(EMBEDS, block, "index.html")
        os.makedirs(os.path.dirname(out), exist_ok=True)
        old = open(out).read() if os.path.exists(out) else None
        if old != page:
            with open(out, "w") as f:
                f.write(page)
    print(json.dumps({
        "injuries": inj, "police_per_month": police, "camera_per_month": cams,
        "police_year_totals": {k: round(v["total"]) for k, v in sorted(py.items())},
        "jury_gaps": {k: round(v) for k, v in gaps.items()},
        "police_latest_months": p_last["months"], "camera_year_totals": {k: v["total"] for k, v in sorted(cy.items())},
        "berkeley": data["berkStats"], "hidden_weeks": hidden, "last_week": weeks[-1]["week"],
        "speeding_2025": sp25, "camera_rows_updated": cam_upd, "partials": partials,
        # Read dates and spans the page's notes quote.
        "injuries_read": inj_read, "sfpd_listing_read": listing_read, "camera_queried": cam_q,
        "fig7_read": f7["read"], "berkeley_last_month": last_week.strftime("%B %Y"),
    }))


TEMPLATE = r"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Injuries, car miles, enforcement and speeding</title>
<style>
body{margin:0;padding:8px 12px;font:13px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#15181c;background:#fff}
.row{display:grid;gap:12px 28px;justify-content:start}
.t{font-weight:600;font-size:15px;white-space:nowrap;margin-bottom:4px}
svg{display:block;overflow:visible}
p{margin:4px 0 0;color:#59626f;font-size:11.5px}
a{color:#4269d0}
.src{margin:10px 0 0;font-size:11px;color:#59626f}
</style></head><body>
<div class="row" id="row"></div>
<p class="src" id="src">__SOURCES__</p>
<script>
const D = __DATA__;
const num=v=>Number.isInteger(v)?String(v):v.toFixed(1);
const charts = [
  {title:"Killed or severely injured", data:D.inj, second:{data:D.deaths, lab:"Killed"}, fmt:num, ymin:0, labelAll:true},
  {title:"Car miles per person per day", data:D.vmt, goal:{x:2030, y:9.3, lab:"Climate Action Plan goal: 9.3"}, fmt:num, ymin:0, lastLab:"Sep 2025", note:{x:2020, lab:"Pandemic"}, dots:true}
];
const blue="#4269d0", yellow="#efb118", yellowText="#a87800", // label text in the line colour; the yellow darkened to read on white
      grey="#9aa3ad", ink="#15181c", mute="#59626f";
const k=v=>v>=10000?Math.round(v/1000)+"k":(v/1000).toFixed(1)+"k";
function spark(c, w, phShared){
  // Room on the right for the second line's end label ("25 Killed").
  const ml=40, mr=c.second?62:24, mt=14, mb=18;
  const G=c.goal?[[c.goal.x,c.goal.y]]:[];
  const xs=c.data.map(d=>d[0]).concat(G.map(g=>g[0])), x0=c.data[0][0], x1=Math.max(...xs);
  const ys=c.data.map(d=>d[1]).concat(G.map(g=>g[1]));
  const y1=Math.max(...ys)*1.08, y0=c.ymin;
  // Aspect ratio by banking to 45 degrees (Cleveland): pick the plot height that puts
  // the median absolute segment slope, trend plus the dashed path to the goal, at 1.
  const pts2=c.data.concat(G), sl=[];
  for(let i=1;i<pts2.length;i++){const dx=(pts2[i][0]-pts2[i-1][0])/(x1-x0), dy=(pts2[i][1]-pts2[i-1][1])/(y1-y0); if(dx>0&&dy!==0) sl.push(Math.abs(dy/dx));}
  sl.sort((a,b)=>a-b); const med=sl.length?sl[Math.floor(sl.length/2)]:1;
  const pw=w-ml-mr, ph=phShared;
  const h=ph+mt+mb;
  c.banked=pw/med;
  const X=v=>ml+(v-x0)/(x1-x0)*(w-ml-mr), Y=v=>mt+(1-(v-y0)/(y1-y0))*(h-mt-mb);
  // A gap of more than a year has no data behind it: drawn dashed, not as a measured line.
  const seg=[[c.data[0]]];
  for(let i=1;i<c.data.length;i++){ if(c.data[i][0]-c.data[i-1][0]>1.5) seg.push([c.data[i-1]]); seg[seg.length-1].push(c.data[i]); }
  const P=a=>a.map(d=>`${X(d[0]).toFixed(1)},${Y(d[1]).toFixed(1)}`).join(" ");
  const f=c.data[0], l=c.data[c.data.length-1];
  let s=`<svg width="${w}" height="${h}" role="img" aria-label="${c.title}: ${c.fmt(f[1])} in ${f[0]}, ${c.fmt(l[1])} in ${l[0]}${c.goal?", "+c.goal.lab:""}">`;
  s+=`<line x1="${ml}" y1="${Y(0)}" x2="${w-mr}" y2="${Y(0)}" stroke="${mute}" stroke-width="1"/><text x="${ml-6}" y="${Y(0)+3.5}" text-anchor="end" font-size="10" fill="${mute}">0</text>`;
  // Goal as one flat reference line across the whole plot, so the gap from today to the
  // goal reads at a glance (Bryan, 2026-12-03: "just show a horizontal reference line where the goal is").
  if(c.goal) s+=`<line x1="${ml}" y1="${Y(c.goal.y)}" x2="${X(x1)}" y2="${Y(c.goal.y)}" stroke="${grey}" stroke-width="1.2" stroke-dasharray="5,4"/>`;
  // One solid line, with a dot at each year that has a published value, so a gap reads as a
  // long run between dots (Bryan, 2026-12-03: "Can we please use a straight line? And indicate
  // missing years by showing dots at years when we have a published value").
  s+=`<polyline points="${P(c.data)}" fill="none" stroke="${blue}" stroke-width="2"/>`;
  if(c.dots) c.data.forEach(d=>{ s+=`<circle cx="${X(d[0])}" cy="${Y(d[1])}" r="2.5" fill="${blue}"/>`; });
  // Deaths as a second line on the same axis (Bryan, 2026-12-03: "show deaths on the same chart").
  if(c.second){ const S=c.second.data, sf=S[0], sl2=S[S.length-1];
    s+=`<polyline points="${P(S)}" fill="none" stroke="${yellow}" stroke-width="2"/>`;
    S.forEach(d=>{ s+=`<circle cx="${X(d[0])}" cy="${Y(d[1])}" r="2" fill="${yellow}"/>`; });
    // Every middle year of deaths labelled too, above its dot, since the line runs close to the axis
    // (Bryan, 2026-12-04: "Numbers on killed too please").
    if(c.labelAll) S.forEach((d,i)=>{ if(i===0||i===S.length-1) return;
      s+=`<text x="${X(d[0])}" y="${Y(d[1])-6}" text-anchor="middle" font-size="10.5" font-weight="400" fill="${yellowText}">${c.fmt(d[1])}</text>`; });
    s+=`<text x="${X(sf[0])-6}" y="${Y(sf[1])+4}" text-anchor="end" font-size="11.5" font-weight="600" fill="${yellowText}">${c.fmt(sf[1])}</text>`;
    s+=`<text x="${X(sl2[0])+5}" y="${Y(sl2[1])+4}" font-size="11.5" font-weight="600" fill="${yellowText}">${c.fmt(sl2[1])} ${c.second.lab}</text>`; }
  s+=`<circle cx="${X(f[0])}" cy="${Y(f[1])}" r="3" fill="${blue}"/><circle cx="${X(l[0])}" cy="${Y(l[1])}" r="3" fill="${blue}"/>`;
  s+=`<text x="${X(f[0])-6}" y="${Y(f[1])+4}" text-anchor="end" font-size="11.5" font-weight="600" fill="${ink}">${c.fmt(f[1])}</text>`;
  s+=`<text x="${X(l[0])+5}" y="${Y(l[1])-6}" font-size="11.5" font-weight="600" fill="${ink}">${c.fmt(l[1])}</text>`;
  // The goal's label, right-aligned on the goal line, in the first place clear of the data line, its dots and the value
  // and note labels: just above the line, just below it, then the same on two lines, then a step further below at a
  // time. Drawn straight above the line, it ran through the trend where the trend crosses the goal (2026-12-12).
  if(c.goal){
    const glab=`${c.goal.lab} by ${c.goal.x}`, gy=Y(c.goal.y), gx=X(x1), fam='-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif';
    const cx=document.createElement("canvas").getContext("2d"), tw=(t,fs,wt)=>{cx.font=`${wt||400} ${fs}px ${fam}`;return cx.measureText(t).width;};
    // Boxes [x0,y0,x1,y1,pad] already taken: each dot, then the first and last value labels and the note, which keep
    // a word's gap from the label so the two never read as one line.
    const taken=c.data.map(d=>[X(d[0])-3.5,Y(d[1])-3.5,X(d[0])+3.5,Y(d[1])+3.5,1]);
    const wf=tw(c.fmt(f[1]),11.5,600), wl=tw(c.fmt(l[1]),11.5,600);
    taken.push([X(f[0])-6-wf,Y(f[1])-6,X(f[0])-6,Y(f[1])+6,10], [X(l[0])+5,Y(l[1])-18,X(l[0])+5+wl,Y(l[1])-3,10]);
    if(c.note){ const p=c.data.find(d=>d[0]===c.note.x); if(p) taken.push([X(p[0])+4,Y(p[1])+7,X(p[0])+4+tw(c.note.lab,11.5),Y(p[1])+21,10]); }
    const segHits=(b)=>{ // whether the data line passes within 1.5px of box b, tested at 1px steps along each segment
      for(let i=1;i<c.data.length;i++){ const ax=X(c.data[i-1][0]), ay=Y(c.data[i-1][1]), bx=X(c.data[i][0]), by=Y(c.data[i][1]);
        const n=Math.ceil(Math.hypot(bx-ax,by-ay)); for(let k=0;k<=n;k++){ const px=ax+(bx-ax)*k/n, py=ay+(by-ay)*k/n;
          if(px>=b[0]-1.5&&px<=b[2]+1.5&&py>=b[1]-1.5&&py<=b[3]+1.5) return true; } }
      return false; };
    const cut=glab.lastIndexOf(": "), two=cut>0?[glab.slice(0,cut+1), glab.slice(cut+2)]:[glab];
    // A place is its lines and the first line's baseline; clear when no line's box meets the data or a taken box.
    const clear=(lines,y0)=>lines.every((t,i)=>{ const y=y0+14*i, b=[gx-tw(t,12),y-10,gx,y+3];
      return !segHits(b)&&taken.every(o=>o[2]+o[4]<b[0]||o[0]-o[4]>b[2]||o[3]<b[1]||o[1]>b[3]); });
    const tries=[[[glab],gy-6],[[glab],gy+15],[two,gy-6-14*(two.length-1)],[two,gy+15]];
    for(let k=1;k<=6;k++) tries.push([[glab],gy+15+14*k]);
    const [lines,y0]=tries.find(([ls,y])=>clear(ls,y)) ?? tries[0];
    s+=`<text class="goal-label" x="${gx}" y="${y0}" text-anchor="end" font-size="12" fill="${mute}">`+lines.map((t,i)=>`<tspan x="${gx}"${i?' dy="14"':""}>${t}</tspan>`).join("")+`</text>`;
  }
  s+=`<text x="${X(f[0])}" y="${h-2}" text-anchor="middle" font-size="10" fill="${mute}">${f[0]}</text>`;
  s+=`<text x="${X(l[0])}" y="${h-2}" text-anchor="middle" font-size="10" fill="${mute}">${c.lastLab||l[0]}</text>`;
  // Every middle year labelled too, a little lighter than the end labels, so each value reads off the chart
  // (Bryan, 2026-12-04: "add labels for every year in slightly less bold font than the start and end").
  if(c.labelAll) c.data.forEach((d,i)=>{ if(i===0||i===c.data.length-1) return;
    // A dip (lower than the year before) is labelled below its dot so the text clears the line.
    const dip=d[1]<c.data[i-1][1], ly=dip?Y(d[1])+14:Y(d[1])-6;
    s+=`<circle cx="${X(d[0])}" cy="${Y(d[1])}" r="2" fill="${blue}"/><text x="${X(d[0])}" y="${ly}" text-anchor="middle" font-size="10.5" font-weight="400" fill="${ink}">${c.fmt(d[1])}</text>`; });
  // A callout under a named point (Bryan, 2026-12-03: label the pandemic dip).
  if(c.note){ const p=c.data.find(d=>d[0]===c.note.x); if(p) s+=`<text x="${X(p[0])+4}" y="${Y(p[1])+18}" font-size="11.5" fill="${mute}">${c.note.lab}</text>`; }
  if(c.goal) s+=`<text x="${X(c.goal.x)}" y="${h-2}" text-anchor="middle" font-size="10" font-weight="600" fill="${ink}">${c.goal.x}</text>`;
  return s+"</svg>";
}
// Citations a month, each year's average: police and speed cameras on one axis.
function enforce(w, ph){
  const ml=34, mr=92, mt=14, mb=16, h=ph+mt+mb;
  const P=D.police, C=D.cams, x0=P[0][0], x1=Math.max(P[P.length-1][0], C[C.length-1][0]);
  const y1=Math.max(...P.map(d=>d[1]), ...C.map(d=>d[1]))*1.08;
  const X=v=>ml+(v-x0)/(x1-x0)*(w-ml-mr), Y=v=>mt+(1-v/y1)*ph;
  const line=(a,col)=>`<polyline points="${a.map(d=>X(d[0]).toFixed(1)+","+Y(d[1]).toFixed(1)).join(" ")}" fill="none" stroke="${col}" stroke-width="2"/>`+a.map(d=>`<circle cx="${X(d[0])}" cy="${Y(d[1])}" r="2.2" fill="${col}"/>`).join("");
  const pf=P[0], pl=P[P.length-1], cl=C[C.length-1];
  let s=`<svg width="${w}" height="${h}" role="img" aria-label="A month: police violations ${k(pf[1])} in ${pf[0]}, ${k(pl[1])} in ${pl[0]}; speed camera tickets ${k(cl[1])} in ${cl[0]}">`;
  s+=`<line x1="${ml}" y1="${Y(0)}" x2="${w-mr+8}" y2="${Y(0)}" stroke="${mute}"/><text x="${ml-6}" y="${Y(0)+3.5}" text-anchor="end" font-size="10" fill="${mute}">0</text>`;
  s+=line(P,blue)+line(C,yellow);
  s+=`<text x="${X(pf[0])-6}" y="${Y(pf[1])+4}" text-anchor="end" font-size="11.5" font-weight="600" fill="${blue}">${k(pf[1])}</text>`;
  s+=`<text x="${X(cl[0])+7}" y="${Y(cl[1])+4}" font-size="11.5" fill="${yellowText}"><tspan font-weight="600">${k(cl[1])}</tspan> cameras</text>`;
  s+=`<text x="${X(pl[0])+7}" y="${Y(pl[1])+4}" font-size="11.5" fill="${blue}"><tspan font-weight="600">${k(pl[1])}</tspan> police</text>`;
  s+=`<text x="${X(pf[0])}" y="${h-2}" text-anchor="middle" font-size="10" fill="${mute}">${pf[0]}</text>`;
  s+=`<text x="${X(x1)}" y="${h-2}" text-anchor="middle" font-size="10" fill="${mute}">${x1}</text>`;
  // Annotation (Bryan, 2026-11-12): two lines in the police colour, right-aligned on the last
  // year, sitting just above the highest police point or line segment under the text's width.
  const ann=["Police enforcement","still low"], fs=11, lh=13;
  const cx=document.createElement("canvas").getContext("2d"); cx.font=`600 ${fs}px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif`;
  const tw=Math.max(...ann.map(t=>cx.measureText(t).width)), xr=X(x1)-2, xl=xr-tw;
  const inv=px=>x0+(px-ml)/(w-ml-mr)*(x1-x0);
  const pAt=v=>{for(let i=1;i<P.length;i++) if(v<=P[i][0]){const a=P[i-1],b=P[i];return a[1]+(b[1]-a[1])*(v-a[0])/(b[0]-a[0]);} return P[P.length-1][1];};
  const under=[pAt(inv(xl-4)), pAt(inv(xr))].concat(P.filter(d=>X(d[0])>=xl-4&&X(d[0])<=xr+4).map(d=>d[1]));
  const yb=Y(Math.max(...under))-8;
  s+=`<text x="${xr}" y="${yb-lh}" text-anchor="end" font-size="${fs}" font-weight="600" fill="${blue}"><tspan x="${xr}">${ann[0]}</tspan><tspan x="${xr}" dy="${lh}">${ann[1]}</tspan></text>`;
  return s+"</svg>";
}
// Share over the limit, weekly, at the synthetic control only: streets without cameras (SafeTREC
// via SFMTA Fig. 7). Bryan, 2026-11-12: "I care about city-wide metrics, so drop the camera site metric."
function berk(w, ph){
  const ml=34, mr=92, mt=14, mb=16, h=ph+mt+mb;
  const B=D.berk, t=d=>new Date(d+"T00:00:00Z").getTime();
  const x0=t(B[0][0]), x1=t(B[B.length-1][0]), y1=30;
  const X=v=>ml+(t(v)-x0)/(x1-x0)*(w-ml-mr), Y=v=>mt+(1-v/y1)*ph;
  const line=(i,col)=>`<polyline points="${B.map(d=>X(d[0]).toFixed(1)+","+Y(d[i]).toFixed(1)).join(" ")}" fill="none" stroke="${col}" stroke-width="1.6"/>`;
  const S=D.berkStats, last=B[B.length-1];
  let s=`<svg width="${w}" height="${h}" role="img" aria-label="Share of vehicles over the limit on streets without speed cameras: about ${S.baseCmp}% before, about ${S.endCmp}% at the end">`;
  s+=`<line x1="${ml}" y1="${Y(0)}" x2="${w-mr+8}" y2="${Y(0)}" stroke="${mute}"/><text x="${ml-6}" y="${Y(0)+3.5}" text-anchor="end" font-size="10" fill="${mute}">0</text>`;
  D.phases.forEach(p=>{s+=`<line x1="${X(p)}" y1="${mt}" x2="${X(p)}" y2="${Y(0)}" stroke="${grey}" stroke-dasharray="2,3"/>`;});
  s+=line(2,blue);
  s+=`<text x="${ml-6}" y="${Y(S.baseCmp)+4}" text-anchor="end" font-size="11.5" font-weight="600" fill="${ink}">${S.baseCmp}%</text>`;
  s+=`<text x="${X(last[0])+7}" y="${Y(S.endCmp)+4}" font-size="11.5" fill="${ink}">about <tspan font-weight="600">${S.endCmp}%</tspan></text>`;
  s+=`<text x="${X(B[0][0])}" y="${h-2}" text-anchor="middle" font-size="10" fill="${mute}">${B[0][0].slice(0,4)}</text>`;
  s+=`<text x="${X(last[0])}" y="${h-2}" text-anchor="middle" font-size="10" fill="${mute}">${last[0].slice(0,4)}</text>`;
  return s+"</svg>";
}
function card(title, svg, w){const d=document.createElement("div");d.className="card";d.innerHTML=`<div class="t">${title}</div>`+svg;return d;}
const CHART="__CHART__";
function draw(){
  const row=document.getElementById("row"); row.innerHTML="";
  const avail=document.body.clientWidth-24;
  // Twice the earlier 300px card (Bryan, 2026-11-12: "Make each chart twice the size").
  const w=Math.max(300, Math.min(600, avail));
  row.style.gridTemplateColumns=`${w}px`;
  document.getElementById("src").style.maxWidth=w+"px";
  const sp={"intro-injuries":charts[0],"intro-vmt":charts[1]}[CHART];
  if(CHART==="intro-core"){
    // Two charts side by side when they fit at 300px or more each, stacked otherwise.
    const two=avail>=2*300+28, cw=two?Math.min(460,Math.floor((avail-28)/2)):Math.min(600,avail);
    row.style.gridTemplateColumns=two?`${cw}px ${cw}px`:`${cw}px`;
    document.getElementById("src").style.maxWidth=(two?2*cw+28:cw)+"px";
    charts.forEach(c=>row.append(card(c.title, spark(c,cw,170), cw)));
  } else if(sp){
    spark(sp,w,200);
    const ph=Math.max(200, Math.min(300, sp.banked));
    row.append(card(sp.title, spark(sp,w,ph), w));
  } else if(CHART==="intro-tickets") row.append(card("Tickets issued each month by police and speed cameras", enforce(w,240), w));
  else row.append(card("Share over the limit, streets without cameras", berk(w,240), w));
  post();
}
function post(){
  var v=0;Array.prototype.forEach.call(document.body.children,function(c){if(c.tagName!=="SCRIPT"){var b=c.getBoundingClientRect().bottom+window.scrollY;if(b>v)v=b;}});v=Math.ceil(v)+8;
  var block=new URLSearchParams(location.search).get("block")||CHART;
  parent.postMessage({type:"sfworks:height",block:block,height:v},"*");
}
draw(); addEventListener("resize", draw);
</script>
</body></html>
"""


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--update", action="store_true", help="fetch new SFPD pages and camera months first")
    ap.add_argument("--redigitize", action="store_true", help="re-read Figure 7 from the SFMTA PDF")
    args = ap.parse_args()
    try:
        build(args)
    except CheckFailed as e:
        print(f"QUALITY CHECK FAILED, embed not rewritten: {e}", file=sys.stderr)
        sys.exit(1)
