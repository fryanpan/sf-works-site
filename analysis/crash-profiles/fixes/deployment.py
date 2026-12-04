#!/usr/bin/env python3
"""How far SF has already deployed each crash fix: the share of the places it could go where SF has it today, with a Widespread / Trial / Not used tag.

    python3 analysis/crash-profiles/fixes/deployment.py            # cached reads; writes fixes/deployment.json
    python3 analysis/crash-profiles/fixes/deployment.py --refresh  # re-read every source first

Bryan, on the Stacking Fixes mock (2026-12-02): "highlight the ones that SFMTA already uses (ones that are in
widespread use across more than 10% of the city measured by intersection or segment vs. ones in trial use) -- or
have some continuous measure of whether how broadly it's been deployed up to the capacity we might deploy it."

OUTPUT  fixes/deployment.json, {fix_id: {unit, eligible, deployed, share, tag, eligibility_rule, source, read, note}}
  for every fix id in who-decides.json (the run stops if one is missing or extra).
  unit       what one place is (intersections, signalized intersections, block miles, schools, ...).
  eligible   how many such places the fix could reasonably go: SFMTA's own count or criterion where one exists,
             otherwise the place class reach.json already prices the fix on, and the rule says which.
  deployed   how many of them SF has today, from an inventory. null where none exists.
  share      deployed / eligible, 3 decimals. null with no inventory.
  tag        "Widespread" (share over 0.10), "Trial" (in use, 0.10 or under), "Not used in SF" (none), null where
             no inventory says which, "Not counted by place" for citywide programs, laws and fleets, which carry
             has: true / false / null (null = not checked) instead of a share.
  read       the date the inventory was read (the cache entry's own date, never today's).
  qualifier  what kind of figure the share is, where it isn't a plain count: "upper bound", "floor", "proxy" (a
             nearby inventory stands in) or "SFMTA's statement" (no count; the tag rests on SFMTA's words). The
             explorer prints it beside the tag. QUALIFIER below holds them, each matching the entry's note.
  posted20   for the two 20 mph laws not in effect: tag "Not in effect" and the share of surface miles already
             posted 20 mph or less, which the explorer labels as that.

SOURCES (each cached under SCRATCH: the FIX_DEPLOY_CACHE environment variable, default the checkout's
    scratch/runs/fix-deployment-2026-12-02, which holds the 2026-12-02 reads; scratch/ is not tracked, so a
    worktree points the variable at the main checkout's copy)
  DataSF, through lib/sfdata.py: abhw-ffzx and bp3t-bd4t (traffic calming, block and intersection), c5wg-gcqb
    (traffic circles), vtn2-q8ky (painted safety zones), k6qg-djmi (bikeway point features), hkz3-itiu (Slow
    Streets), jmdm-q43s (crossing guard schools), 7e7j-59qk (schools), 3t7b-gebn (speed limits, school zones),
    3psu-pn9h (centerline nodes), g9zy-srvv (continental crosswalks), d5uh-bk84 (speed cameras), uzmr-g2uc
    (red-light camera citations).
  SFMTA ArcGIS (services.sfmta.com), newer than the DataSF copies: Traffic/traffic/MapServer/7 (MTA.signals),
    /6 (MTA.signs, the Sign Shop's live inventory), Bicycle/bicycle/MapServer/0 (MTA.bikewaynetwork, with the
    BARRIER field DataSF drops), Traffic/traffic/MapServer/11 (MTA.vehiclerestrictions).
  Repo inputs: site/data/street-roles/streets.json (block class, length, posted mph, Biking and Rolling Plan
    code), out/crash-augment/profiles/fix-reach.json (place counts and the 2024 HIN's blocks), fixes/corridor-
    miles.json (built transit lanes on the 16 frequent lines), data/muni-ewt/optimizer/bus_bulbs.csv.
  PUBLISHED below: figures SFMTA or SFCTA print where no inventory exists (LPIs, daylighting, scrambles,
    left-turn calming, countdowns, walk speed), each with its page and read date.

COUNTING RULES. An intersection is a centerline node (3psu-pn9h f_node_cnn / t_node_cnn of active blocks). A
  signal is an MTA.signals row of type SIGNAL or CALTRANS; its CNN is the node. A sign's CNN is its node when the
  sign stands at an intersection. Miles are streets.json block lengths, a divided street's two carriageways each
  counted (the street lane's own rule), so a share is miles over miles of the same kind.

One-off analysis for the fix explorer: no page reads it on a schedule yet, so the incremental-updater rule does
not apply. Standard library only; a second run with the caches held writes the same bytes.
"""
import argparse
import collections
import csv
import datetime as dt
import hashlib
import json
import math
import os
import sys
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
sys.path.insert(0, ROOT)
from lib import sfdata  # noqa: E402

OUT = os.path.join(HERE, "deployment.json")
DEFAULT_CACHE = os.path.join(ROOT, "scratch", "runs", "fix-deployment-2026-12-02")
SCRATCH = os.environ.get("FIX_DEPLOY_CACHE") or DEFAULT_CACHE
STREETS = os.path.join(ROOT, "site", "data", "street-roles", "streets.json")
REACH = os.path.join(ROOT, "out", "crash-augment", "profiles", "fix-reach.json")
CORRIDOR = os.path.join(HERE, "corridor-miles.json")
WHO = os.path.join(HERE, "who-decides.json")
BULBS = os.path.join(ROOT, "data", "muni-ewt", "optimizer", "bus_bulbs.csv")
ARCGIS = "https://services.sfmta.com/arcgis/rest/services/"
MILE = 5280.0
# BARRIER values that separate a Class IV lane continuously and in hard material; posts, parking and spot concrete
# islands don't count.
HARD = {"CONCRETE", "CURB", "SIDEWALK LEVEL", "K-RAIL", "BUS LANE CURB"}
WIDESPREAD = 0.10
REFRESH = False
# What kind of figure a share is where its note says it isn't a plain count; the note gives the reason.
QUALIFIER = {
    "all-way-stop-conversion": "floor", "bus-stop-boarding-islands": "upper bound", "countdown-signals": "SFMTA's statement",
    "daylighting-hardened": "proxy", "door-zone-buffer": "upper bound", "exclusive-pedestrian-phase": "floor",
    "leading-pedestrian-interval": "upper bound", "median-refuge-island": "floor", "muni-corridor-package": "proxy",
    "no-turn-on-red": "upper bound", "parking-removal-near-junctions-and-on-bike-routes": "proxy",
    "raised-crosswalk-or-intersection": "floor", "red-transit-lanes": "upper bound", "setback-stop-line-and-bike-box": "floor",
    "single-colored-bike-crossing": "floor", "speed-feedback-signs": "floor", "split-phase-bike-signal": "upper bound",
    "vertical-calming-residential": "floor",
}
NOT_IN_EFFECT = ("citywide-default-20mph", "twenty-mph-every-street-state-law")  # laws not yet passed

# Figures an agency prints where no inventory exists. Each was opened on its read date.
A11Y = ("SFMTA, Accessibility Strategy Needs Assessment 2024, 1.2 Accessible Pedestrian Signals, "
        "https://sfmta.com/accessibility-strategy-needs-assessment-2024/streets-capital-projects/12-accessible-pedestrian-signals")
SAFER = ("SFMTA blog, Building Safer Streets for Everyone: New Data on Our Progress Citywide, 2026-03-19, "
         "https://www.sfmta.com/blog/building-safer-streets-everyone-new-data-our-progress-citywide")
PUBLISHED = {
    "signals_1292": {"value": 1292, "quote": "The SFMTA currently operates 1,292 traffic signals",
                     "src": A11Y, "read": "2026-12-02"},
    "lpi_81": {"value": 0.81, "quote": "Of these 1,292 traffic signals, 81% have either a leading pedestrian interval (LPI) for one or more crosswalks or else have no conflicts between pedestrians and turning vehicle traffic",
               "src": A11Y, "read": "2026-12-02"},
    "walk_92": {"value": 0.92, "quote": "Of the 1,292 traffic signals the SFMTA operates, 92% currently meet the walk speed 3.0 standard",
                "src": A11Y, "read": "2026-12-02"},
    "countdown": {"value": None, "quote": "Nearly all of San Francisco's 1,292 signalized intersections have pedestrian countdown signals.",
                  "src": A11Y, "read": "2026-12-02"},
    "daylight_65": {"value": 0.65, "quote": "As of May 2026, we have completed daylighting at 65% of citywide intersections",
                    "src": "SFMTA, Daylighting, https://www.sfmta.com/getting-around/daylighting", "read": "2026-12-02"},
    "scramble_16": {"value": 16, "quote": "SFMTA has converted eleven intersections in this dense neighborhood [the Tenderloin] into pedestrian scrambles; and names Clay and Kearny, Stockton and Sacramento, and Montgomery at Bush, California and Pine in Chinatown and the Financial District",
                    "src": "SFMTA, Pedestrian Scramble, https://www.sfmta.com/getting-around/walk/pedestrian-improvements-toolkit/pedestrian-scramble (undated)",
                    "read": "2026-12-02"},
    "left_turn_35": {"value": 35, "quote": "SFMTA has completed the installation of left turn traffic calming at 35 high priority locations",
                     "src": "SFCTA blog, 2026-01-28, https://www.sfcta.org/blogs/left-turn-traffic-calming-treatments-installed-35-high-priority-locations",
                     "read": "2026-12-02"},
    "hin_925": {"value": 925, "quote": "Making upgrades at 925 intersections to increase safety on the High Injury Network",
                "src": SAFER, "read": "2026-12-02"},
    "q4_2025": {"value": {"daylighting red zones": 441, "speed humps": 88, "continental crosswalks": 33, "pedestrian safety zones": 11},
                "quote": "441 daylighting red zones installed; 88 speed humps placed across the city; 33 continental crosswalks created; 11 pedestrian safety zones established (October to December 2025)",
                "src": SAFER, "read": "2026-12-02"},
    "tsp_500": {"value": [500, 600], "quote": "about 500 of a goal of about 600 bus-route intersections are equipped",
                "src": "SFCTA Resolution 25-22, Prop L TSP allocation, https://www.sfcta.org/sites/default/files/2025-02/R25-22%20Prop%20L%20TSP%20and%20Bayview%20Allocations%20Nov.pdf, as research/sources/sfmta-traffic-signals.md reads it",
                "read": "2026-11-10"},
    "school_street_1": {"value": 1, "quote": "One daily School Street (Elm Street, Tenderloin Community School, since 2021)",
                        "src": "fix-map.json sf_now, from the school lane's research [secondary -- verify]", "read": "2026-11-28"},
}


def pub_tag(key):
    p = PUBLISHED[key]
    return "%s [primary — read %s]" % (p["src"], p["read"])


def ds(fxf, **kw):
    r = sfdata.fetch(fxf, cache_dir=os.path.join(SCRATCH, "socrata"), refresh=REFRESH, **kw)
    return r.rows, r.fetched_on.isoformat(), "https://data.sfgov.org/d/%s [DataSF %s — queried %s]" % (fxf, fxf, r.fetched_on.isoformat())


def arcgis(layer, where="1=1", fields="*", order="OBJECTID"):
    """Every row of an SFMTA ArcGIS layer, attributes only, paged and cached with its read date."""
    key = hashlib.sha1(("%s|%s|%s" % (layer, where, fields)).encode()).hexdigest()[:12]
    path = os.path.join(SCRATCH, "arcgis", "%s-%s.json" % (layer.replace("/", "_"), key))
    if os.path.exists(path) and not REFRESH:
        blob = json.load(open(path))
        return blob["rows"], blob["read"]
    rows, off = [], 0
    while True:
        q = urllib.parse.urlencode({"where": where, "outFields": fields, "returnGeometry": "false", "f": "json",
                                    "orderByFields": order, "resultOffset": off, "resultRecordCount": 1000})
        d = json.load(urllib.request.urlopen(ARCGIS + layer + "/query", q.encode(), timeout=180))
        if "error" in d:
            raise RuntimeError("%s: %s" % (layer, d["error"]))
        got = [f["attributes"] for f in d.get("features", [])]
        rows += got
        if not got or (not d.get("exceededTransferLimit") and len(got) < 1000):
            break
        off += len(got)
    n = json.load(urllib.request.urlopen(ARCGIS + layer + "/query?" + urllib.parse.urlencode(
        {"where": where, "returnCountOnly": "true", "f": "json"}), timeout=120))["count"]
    if n != len(rows):
        raise RuntimeError("%s: read %d rows of %d" % (layer, len(rows), n))
    read = dt.date.today().isoformat()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    json.dump({"layer": layer, "where": where, "read": read, "rows": rows}, open(path, "w"))
    return rows, read


def agtag(layer, read):
    return "SFMTA ArcGIS %s%s [primary — read %s]" % (ARCGIS, layer, read)


def norm(x):
    """A CNN as a plain integer string: the sources write 3084000, 3084000.0 and '3084000'."""
    try:
        return str(int(float(x)))
    except (TypeError, ValueError):
        return None


def frac(a, b):
    return None if a is None or not b else round(a / b, 3)


def tag_of(share, deployed):
    if deployed == 0:
        return "Not used in SF"
    if share is None:
        return None
    return "Widespread" if share > WIDESPREAD else "Trial"


def place(unit, eligible, deployed, rule, source, read, note="", tag=None, share=None):
    if share is None:
        share = frac(deployed, eligible)
    e = {"unit": unit, "eligible": eligible, "deployed": deployed, "share": share,
         "tag": tag if tag is not None else tag_of(share, deployed),
         "eligibility_rule": rule, "source": source, "read": read}
    if note:
        e["note"] = note
    return e


def none_known(unit, eligible, rule, why, read, source="", tag=None):
    """A place-based fix with no inventory: share null, and the reason in one line."""
    e = place(unit, eligible, None, rule, source or "no inventory", read, why, tag=tag)
    e["share"] = None
    return e


def program(has, why, source="", read=""):
    return {"unit": "citywide program, law or fleet", "eligible": None, "deployed": None, "share": None,
            "tag": "Not counted by place", "has": has, "eligibility_rule": "not counted by place",
            "source": source or "fix-map.json sf_now (the lane research)", "read": read or "2026-11-28", "note": why}


def main():
    global REFRESH
    ap = argparse.ArgumentParser()
    ap.add_argument("--refresh", action="store_true")
    REFRESH = ap.parse_args().refresh

    who = json.load(open(WHO))["fixes"]
    reach = json.load(open(REACH))
    U = reach["units"]
    S = json.load(open(STREETS))["blocks"]
    S["cnn"] = [norm(c) for c in S["cnn"]]
    nb = len(S["cnn"])
    hin_blocks = {norm(c) for c in reach["place_blocks"]["hin"]}
    reach_read = "2026-11-25"

    def u(name):
        return U[name]["value"]

    # ---- centerline nodes
    cl, cl_read, cl_tag = ds("3psu-pn9h", select="cnn,classcode,f_node_cnn,t_node_cnn,active", floor=15000)
    ends = {}
    nodes_of_class = collections.defaultdict(set)
    deg = collections.Counter()
    for r in cl:
        if str(r.get("active")).lower() not in ("true", "1"):
            continue
        a, b = norm(r.get("f_node_cnn")), norm(r.get("t_node_cnn"))
        ends[norm(r["cnn"])] = (a, b)
        for n in (a, b):
            if n:
                nodes_of_class[str(r.get("classcode"))].add(n)
                deg[n] += 1
    art_nodes = nodes_of_class["2"] | nodes_of_class["3"]

    def nodes_of(cnns):
        out = set()
        for c in cnns:
            for n in ends.get(norm(c), ()):
                if n:
                    out.add(n)
        return out
    hin_nodes = nodes_of(hin_blocks)

    # ---- signals and beacons
    sig, sig_read = arcgis("Traffic/traffic/MapServer/7", fields="CNN,TYPE,RLCAM,PED_SIGNAL,APS")
    sig_tag = agtag("Traffic/traffic/MapServer/7", sig_read)
    types = collections.Counter(r["TYPE"] for r in sig)
    signals = {norm(r["CNN"]) for r in sig if r["TYPE"] in ("SIGNAL", "CALTRANS") and r["CNN"]}
    sig_rows = sum(1 for r in sig if r["TYPE"] in ("SIGNAL", "CALTRANS"))
    rlcam = {norm(r["CNN"]) for r in sig if str(r.get("RLCAM") or "").strip().upper().startswith("YES")}
    rrfb = sum(1 for r in sig if r["TYPE"] == "BEACON - RRFB")
    hawk = sum(1 for r in sig if r["TYPE"] == "CALTRANS - HAWK")
    radar = [norm(r["CNN"]) for r in sig if r["TYPE"] == "RADAR SPEED SIGN"]

    # ---- signs
    sg, sg_read = arcgis("Traffic/traffic/MapServer/6",
                         where="(SIGN_CODE LIKE 'R13A%' OR SIGN_CODE LIKE 'R10-11%' OR SIGN_CODE LIKE 'R3-2.%' OR SIGN_CODE LIKE 'R3-18%' OR SIGN_CODE LIKE 'R3-3.%') AND STATUS_CODE IN ('IS','In Service')",
                         fields="OBJECTID_1,SIGN_CODE,LEGEND,CNN", order="OBJECTID_1")
    sg_tag = agtag("Traffic/traffic/MapServer/6", sg_read)
    ntor = {norm(r["CNN"]) for r in sg if (r["SIGN_CODE"] or "").startswith(("R13A", "R10-11"))
            and "LEFT" not in (r["LEGEND"] or "").upper()}
    noleft = {norm(r["CNN"]) for r in sg if (r["SIGN_CODE"] or "").startswith(("R3-2.", "R3-18", "R3-3."))
              and "LEFT" in (r["LEGEND"] or "").upper() + ("LEFT" if (r["SIGN_CODE"] or "").startswith("R3-3.") else "")}

    # ---- bikeways (SFMTA's own layer, with BARRIER)
    bw, bw_read = arcgis("Bicycle/bicycle/MapServer/0", fields="OBJECTID,CNN,FACILITY_T,BARRIER,BUFFERED,RAISED,LENGTH_FT,SYMBOLOGY")
    bw_tag = agtag("Bicycle/bicycle/MapServer/0", bw_read)
    cls_of = collections.defaultdict(set)
    curb_cnn, posts_cnn = set(), set()
    c2_ft = c2_buf_ft = 0.0
    for r in bw:
        c, f = norm(r["CNN"]), (r["FACILITY_T"] or "").upper()
        cls_of[f].add(c)
        bar = (r.get("BARRIER") or "").upper()
        if f == "CLASS IV":
            parts = {x.strip() for x in bar.replace(":", ";").split(";")}
            if parts & HARD or (r.get("RAISED") or "").upper() == "YES":
                curb_cnn.add(c)
            else:
                posts_cnn.add(c)
        if f == "CLASS II":
            ft = float(r.get("LENGTH_FT") or 0)
            c2_ft += ft
            if (r.get("BUFFERED") or "").upper() == "YES":
                c2_buf_ft += ft
    barrier_counts = collections.Counter((r.get("BARRIER") or "").strip().upper() or "unrecorded" for r in bw if (r["FACILITY_T"] or "").upper() == "CLASS IV")
    n_hard = sum(1 for r in bw if (r["FACILITY_T"] or "").upper() == "CLASS IV" and (
        {x.strip() for x in (r.get("BARRIER") or "").upper().replace(":", ";").split(";")} & HARD or (r.get("RAISED") or "").upper() == "YES"))
    sep_cnn = cls_of["CLASS IV"] | cls_of["CLASS I"]
    bike_nodes_sig = nodes_of(cls_of["CLASS I"] | cls_of["CLASS II"] | cls_of["CLASS IV"]) & signals
    c4_nodes_sig = nodes_of(cls_of["CLASS IV"]) & signals

    pts, pts_read, pts_tag = ds("k6qg-djmi", floor=400)
    pt = collections.defaultdict(set)   # distinct locations: the node CNN, or the street pair where the row has none
    for r in pts:
        loc = norm(r.get("cnn")) or "|".join(sorted(((r.get("street1") or "").upper(), (r.get("street2") or "").upper())))
        pt[(r.get("descript") or "").upper()].add(loc)

    # ---- streets.json block miles
    def miles(pred):
        return round(sum(S["ft"][i] for i in range(nb) if pred(i)) / MILE, 1)
    walk = lambda i: str(S["role"][i]) == "3"  # noqa: E731
    res = lambda i: str(S["cls"][i]) == "5" and not walk(i)  # noqa: E731
    surface = lambda i: str(S["cls"][i]) in ("2", "3", "4", "5") and not walk(i)  # noqa: E731

    # ---- traffic calming
    mid, mid_read, mid_tag = ds("abhw-ffzx", floor=1000)
    vert = ("SPEED HUMP", "SPEED CUSHION", "LUMP SPEED CUSHION", "SPEED TABLE", "SPEED BUMP")
    done = [r for r in mid if r.get("current_status") == "Complete"]
    humped = {norm(r["cnn"]) for r in done if any(v in (r.get("tc_measure") or "").upper() for v in vert)}
    areawide = {norm(r["cnn"]) for r in done if (r.get("program") or "").startswith("Areawide")
                and any(v in (r.get("tc_measure") or "").upper() for v in vert)}
    q4_humps = sum(int(r["units"]) for r in mid if any(v in (r.get("tc_measure") or "").upper() for v in vert)
                   and str(r.get("install_yr")) == "2025" and str(r.get("install_mo")) in ("10", "11", "12")
                   and str(r.get("units") or "").isdigit())
    ix, ix_read, ix_tag = ds("bp3t-bd4t", floor=300)
    ixd = [r for r in ix if (r.get("current_status") or "").lower() == "complete"]

    def ix_cnn(*kinds):
        return {norm(r["cnn"]) for r in ixd if r.get("tc_measure") in kinds and r.get("cnn")}
    raised_x = ix_cnn("Raised Crosswalk")
    islands = ix_cnn("Ped Refuge Island", "Traffic Island", "Median Extension") & art_nodes
    circ, circ_read, circ_tag = ds("c5wg-gcqb", floor=30)
    circles = ({norm(r["cnn"]) for r in circ if r.get("cnn") and "Not Built" not in str(r.get("notes"))} | ix_cnn("Traffic Circle"))

    psz, psz_read, psz_tag = ds("vtn2-q8ky", floor=250)
    psz_hin = {norm(r["cnn"]) for r in psz} & hin_nodes
    q4_psz = sum(1 for r in psz if str(r.get("install_da") or "").isdigit()
                 and dt.datetime.fromtimestamp(int(r["install_da"]) / 1000, dt.timezone.utc).strftime("%Y-%m") in ("2025-10", "2025-11", "2025-12"))

    # ---- crosswalks
    cw, cw_read, cw_tag = ds("g9zy-srvv", select="cnn,continental,nodelayer", floor=9000)
    cw_ix = [r for r in cw if r.get("nodelayer") == "INTERSECTIONS"]
    cw_yes = sum(1 for r in cw_ix if r.get("continental") == "YES")

    # ---- Slow Streets
    ss, ss_read, ss_tag = ds("hkz3-itiu", floor=200)
    ss_cnn = {norm(r["cnn"]) for r in ss if r.get("status") == "Implemented"}
    ss_mi = miles(lambda i: S["cnn"][i] in ss_cnn and not walk(i))

    # ---- schools and school zones
    sch, sch_read, sch_tag = ds("7e7j-59qk", select="cds_code,school,status,entity_type,latitude,longitude", floor=200)
    schools = []   # fix-reach.py's rule: active, not preschool, a readable point (redacted points drop out)
    for r in sch:
        if r.get("status") != "Active" or r.get("entity_type") == "Preschool":
            continue
        try:
            schools.append((float(r["latitude"]), float(r["longitude"])))
        except (KeyError, TypeError, ValueError):
            continue
    sl, sl_read, sl_tag = ds("3t7b-gebn", select="cnn,speedlimit,schoolzone,shape", floor=15000)
    zone_pts = []
    for r in sl:
        if str(r.get("schoolzone")).upper() == "YES" and r.get("shape"):
            for line in r["shape"]["coordinates"]:
                zone_pts += [(p[1], p[0]) for p in line]
    kx, ky = 364000 * math.cos(math.radians(37.76)), 364000.0  # feet a degree

    def near_zone(lat, lon, ft=500.0):
        return any(abs(lat - a) * ky < ft and abs(lon - b) * kx < ft and math.hypot((lat - a) * ky, (lon - b) * kx) <= ft
                   for a, b in zone_pts)
    sch_zoned = sum(1 for la, lo in schools if near_zone(la, lo))

    guards, g_read, g_tag = ds("jmdm-q43s", floor=90)

    # ---- cameras
    cam, cam_read, cam_tag = ds("d5uh-bk84", select="site_id,location", floor=50)
    cam_sites = len({r["site_id"] for r in cam})
    rl, rl_read, rl_tag = ds("uzmr-g2uc", floor=300)
    rl_ix = len({r["intersection"] for r in rl})

    # ---- trucks
    vr, vr_read = arcgis("Traffic/traffic/MapServer/11", fields="OBJECTID")

    # ---- Muni
    cm = json.load(open(CORRIDOR))
    lane_built = round(cm["street_miles_shared_once"] - cm["unbuilt_street_miles_shared_once"], 2)
    with open(BULBS) as f:
        bulbs = list(csv.DictReader(f))
    islands_stops = sum(1 for r in bulbs if r["kind"] == "island")

    # ---- speed limits on streets.json blocks
    hin_mi = miles(lambda i: S["cnn"][i] in hin_blocks and not walk(i))
    hin20_mi = miles(lambda i: S["cnn"][i] in hin_blocks and not walk(i) and S["mph"][i] <= 20)
    res_mi = miles(res)
    res20_mi = miles(lambda i: res(i) and S["mph"][i] <= 20)
    surf_mi = miles(surface)
    surf20_mi = miles(lambda i: surface(i) and S["mph"][i] <= 20)
    # SFMTA's residential calming criterion, as a search summary of its program pages gives it: "a local residential
    # street ... Generally these are two-lane streets with fewer than 7,500 vehicles per day" [web search — verify].
    # Volume isn't on every block, so the rule here is residential and two lanes or fewer in all.
    hump_ok = lambda i: res(i) and S["lanes"][i] <= 2  # noqa: E731
    hump_ok_mi = miles(hump_ok)
    hump_mi = miles(lambda i: hump_ok(i) and S["cnn"][i] in humped)
    areawide_mi = miles(lambda i: hump_ok(i) and S["cnn"][i] in areawide)
    planS = lambda i: S["plan"][i] == "S" and not walk(i)  # noqa: E731
    planS_mi = miles(planS)
    curb_mi = miles(lambda i: planS(i) and S["cnn"][i] in curb_cnn)
    posts_mi = miles(lambda i: planS(i) and S["cnn"][i] in (posts_cnn | curb_cnn))
    plan_any = lambda i: S["plan"][i] in ("S", "P", "C", "H", "L") and not walk(i)  # noqa: E731
    plan_mi = miles(plan_any)
    plan_built_mi = miles(lambda i: plan_any(i) and (S["cnn"][i] in sep_cnn or S["cnn"][i] in ss_cnn))
    radar_hin = sum(1 for c in radar if c in hin_nodes or c in hin_blocks)   # a radar sign's CNN is a block or a node
    ltn_res = u("ltn_cell_residential_miles")
    st_read = "2026-11-27"
    st_src = "site/data/street-roles/streets.json (DataSF 3psu-pn9h and 3t7b-gebn, read 2026-11-25; Biking and Rolling Plan North Star trace)"

    P = {}
    sigrule = "every signalized intersection, MTA.signals type SIGNAL or CALTRANS; SFMTA's own count is 1,292"
    # ---------------- signals
    P["leading-pedestrian-interval"] = place(
        "signalized intersections", PUBLISHED["signals_1292"]["value"], round(0.81 * 1292),
        sigrule + " (an LPI is a signal phase, so it can go at any signal)", pub_tag("lpi_81"), "2026-12-02",
        "SFMTA's 81% counts signals with an LPI or with no turning conflict, so it is an upper bound on LPIs.")
    P["exclusive-pedestrian-phase"] = place(
        "signalized intersections", 1292, 16, sigrule, pub_tag("scramble_16"), "2026-12-02",
        "A floor: 11 Tenderloin scrambles plus 5 named in Chinatown and the Financial District; SFMTA publishes no citywide list.")
    P["countdown-signals"] = none_known(
        "signalized intersections", 1292, sigrule,
        "No per-signal count; SFMTA says 'Nearly all' signals have countdowns, so the tag is Widespread on SFMTA's word.",
        "2026-12-02", pub_tag("countdown"), tag="Widespread")
    P["longer-crossing-time-older-pedestrians"] = place(
        "signalized intersections", 1292, round(0.92 * 1292), sigrule, pub_tag("walk_92"), "2026-12-02",
        "SFMTA times 92% of its signals to a 3.0 ft/s walk speed, slower than the MUTCD's 3.5, citywide rather than only where older people walk.")
    for fid, why in (("all-red-clearance", "SFMTA publishes no all-red time by signal."),
                     ("yellow-change-interval-standard", "SFMTA publishes no yellow time by signal; SF ran 4.0 s yellows at 25 mph in 2019, above the state minimum (red-light note)."),
                     ("citywide-signal-retiming-safe-speed", "No inventory of signals retimed to a lower progression speed; Franklin Street (2024) and some corridors only."),
                     ("dilemma-zone-detection", "MTA.signals' DETECTION field lists transit and emergency detection, not dilemma-zone loops."),
                     ("protected-left-turn-phase", "SFMTA publishes no count of protected versus permissive left-turn approaches."),
                     ("signal-head-visibility", "No published inventory of backplates or extra heads."),
                     ("shorter-pedestrian-waits", "No published cycle length by signal."),
                     ("no-late-night-signal-flash", "Whether SF signals flash at night is not in MTA.signals."),
                     ("leading-bike-interval", "No inventory of leading bike intervals; the bikeway point layer lists bike signals but not their phasing.")):
        P[fid] = none_known("signalized intersections", len(signals), sigrule, why, sig_read, sig_tag)
    P["no-turn-on-red"] = place(
        "signalized intersections", len(signals), len(ntor & signals), sigrule + "; reach.json prices the fix at every signal",
        sg_tag, sg_read,
        "A signal counts when any approach has an in-service no-right-on-red sign, so this overstates approaches and misses signs installed since the Sign Shop's last edit.")
    P["new-traffic-signal"] = place(
        "intersections an arterial or major street meets", u("arterial_intersections"), u("signalized_arterial_intersections"),
        "every intersection an arterial or major street meets (3psu-pn9h); a signal on a local corner is not the fix's place",
        "https://data.sfgov.org/d/3psu-pn9h, https://data.sfgov.org/d/ybh5-27n2 " + U["signalized_arterial_intersections"]["tag"] + " via fix-reach.json", reach_read)
    P["red-light-cameras"] = place(
        "signalized intersections on the 2024 High Injury Network", u("hin_signalized_corners"), rl_ix,
        "every HIN corner with a signal (reach.json's place for the fix)", rl_tag, rl_read,
        "Intersections with citations in uzmr-g2uc; SFMTA's own lists give %d to 24, still under 3%% of HIN signals." % len(rlcam))
    P["muni-signal-priority"] = place(
        "signalized intersections on bus routes", 600, 500, "SFMTA's own goal of about 600 bus-route intersections",
        pub_tag("tsp_500"), "2026-11-10",
        "MTA.signals flags TSP at 486 signals; SFCTA's figure is used because the layer predates later installs.")
    P["systemic-hin-intersection-program"] = place(
        "intersections on the 2024 High Injury Network", u("hin_corners"), PUBLISHED["hin_925"]["value"],
        "every intersection at an end of a 2024 HIN block (reach.json)", pub_tag("hin_925"), "2026-12-02",
        "SFMTA's 925 is its own count of HIN intersections upgraded, mostly crosswalk, signal lens and limit-line work, over our 1,846 HIN corners; the two counts may not use the same intersection list.")
    # ---------------- bike signals and intersections
    bsig = "signalized intersections where a Class I, II or IV bikeway block meets (MTA.bikewaynetwork x MTA.signals)"
    P["split-phase-bike-signal"] = place("signalized intersections on bikeways", len(bike_nodes_sig), len(pt["BIKE SIGNAL"]), bsig, pts_tag, pts_read,
                                         "Distinct BIKE SIGNAL locations in DataSF k6qg-djmi; whether each runs a fully split phase is not recorded, so this is an upper bound.")
    P["setback-stop-line-and-bike-box"] = place("signalized intersections on bikeways", len(bike_nodes_sig), len(pt["BIKE BOX"]), bsig, pts_tag, pts_read,
                                                "Bike boxes only; set-back stop lines without a box are not inventoried.")
    P["single-colored-bike-crossing"] = place("signalized intersections on bikeways", len(bike_nodes_sig), len(pt["CROSSBIKE"]), bsig, pts_tag, pts_read,
                                              "CROSSBIKE points in k6qg-djmi; green conflict paint without a crossbike point is not counted.")
    P["protected-intersection"] = place("signalized intersections on separated bikeways", len(c4_nodes_sig), len(pt["PROTECTED INTERSECTION"]),
                                        "signalized intersections where a Class IV block meets", pts_tag, pts_read,
                                        "PROTECTED INTERSECTION locations (9th and Division, and eight on Valencia); %d more locations have a single PROTECTED CORNER." % len(pt["PROTECTED CORNER"] - pt["PROTECTED INTERSECTION"]))
    P["truncated-cycle-track"] = none_known("signalized intersections on separated bikeways", len(c4_nodes_sig), "signalized intersections where a Class IV block meets",
                                            "No truncated-track inventory; k6qg-djmi lists %d MIXING ZONE nodes, a different design." % len(pt["MIXING ZONE"]), pts_read, pts_tag)
    P["two-way-track-crossing-redesign"] = none_known("side-street crossings of two-way tracks", None, "every side street a two-way track crosses [inference — mine]",
                                                      "MTA.bikewaynetwork does not mark two-way tracks or their crossings.", bw_read, bw_tag)
    # ---------------- stops and corners
    P["all-way-stop-conversion"] = place(
        "stop-controlled intersections", u("stop_controlled_intersections"), u("all_way_stops"),
        "every unsignalized intersection with at least one stop sign; the fix converts the two-way ones", "https://data.sfgov.org/d/4542-gpa3 " + U["all_way_stops"]["tag"] + " via out/crash-augment/profiles/fix-reach.json", "2026-11-26",
        "All-way stops are a floor: one-way streets need no sign on their outgoing side, so some all-way stops read as partial.")
    P["mini-roundabout-traffic-circle"] = place(
        "local unsignalized intersections", u("local_unsignalized_intersections"), len(circles),
        "every intersection where only residential streets meet, with no signal (reach.json)", "%s; %s" % (circ_tag, ix_tag), circ_read,
        "Traffic circles in c5wg-gcqb (not built left out) and bp3t-bd4t, by node; a few may sit on collectors.")
    P["roundabout-conversion"] = none_known("unsignalized arterial intersections", u("unsignalized_arterial_intersections"), "every arterial intersection with no signal (reach.json)",
                                            "No list of full roundabouts; SF's 36 traffic circles are mini circles on local streets, and none is known on an arterial.", reach_read)
    P["separated-path-roundabout"] = none_known("unsignalized arterial intersections", u("unsignalized_arterial_intersections"), "every arterial intersection with no signal (reach.json)",
                                                "No inventory; no roundabout with an outside bike path is known in SF.", reach_read)
    P["stop-warning-beacons"] = none_known("stop-controlled intersections", u("stop_controlled_intersections"), "every intersection with a stop sign",
                                           "No inventory of stop-ahead markings; MTA.signals lists %d BEACON and %d FLASHER rows without saying which guard a stop." % (types["BEACON"], types["FLASHER"]), sig_read, sig_tag)
    P["raised-crosswalk-or-intersection"] = place(
        "unsignalized intersections", u("unsignalized_intersections"), len(raised_x),
        "every intersection with no signal (reach.json)", ix_tag, ix_read,
        "Raised crosswalks in the intersection calming layer only; ones built in corridor projects outside the calming program are missing, so this is a floor.")
    P["raised-side-street-crossing"] = none_known("unsignalized arterial intersections", u("unsignalized_arterial_intersections"), "side streets meeting an arterial with no signal (reach.json)",
                                                  "No inventory, and not a standard SF treatment that the lane research found.", reach_read)
    P["high-visibility-crosswalk"] = place(
        "intersections", len(cw_ix), cw_yes, "every node SFMTA's own crosswalk layer lists as an intersection (nodelayer INTERSECTIONS)", cw_tag, cw_read,
        "An intersection counts with at least one continental crosswalk on any leg; the DataSF copy's data_as_of is 2023-07-27, so later markings are missing.")
    P["rectangular-rapid-flashing-beacon"] = place(
        "uncontrolled intersections", u("uncontrolled_intersections"), rrfb, "every intersection with no signal and no stop sign (reach.json)", sig_tag, sig_read,
        "BEACON - RRFB rows in MTA.signals; some sit at midblock crossings, which the denominator does not count.")
    P["pedestrian-hybrid-beacon"] = place(
        "unsignalized arterial intersections", u("unsignalized_arterial_intersections"), hawk, "every arterial intersection with no signal (reach.json)", sig_tag, sig_read,
        "CALTRANS - HAWK rows in MTA.signals.")
    P["median-refuge-island"] = place(
        "intersections an arterial or major street meets", len(art_nodes), len(islands),
        "every node an arterial or major block ends at (3psu-pn9h)", ix_tag, ix_read,
        "Islands, refuges and median extensions in the calming layer at arterial nodes; islands built in corridor projects are not inventoried, so this is a floor.")
    P["curbed-median"] = none_known("arterial intersections", u("arterial_intersections"), "every arterial intersection (reach.json)", "No median inventory.", reach_read)
    P["left-turn-lane-channelisation"] = none_known("arterial intersections", u("arterial_intersections"), "every arterial intersection (reach.json)", "No inventory of curbed versus painted left pockets.", reach_read)
    P["left-turn-calming-hardened-centerline"] = place(
        "arterial intersections", u("arterial_intersections"), PUBLISHED["left_turn_35"]["value"], "every arterial intersection (reach.json's place for the fix)",
        pub_tag("left_turn_35"), "2026-12-02",
        "35 locations are SFMTA's own count; bp3t-bd4t lists %d centerline-hardening and left-turn calming rows." % len(ix_cnn("Centerline Hardening w/Rubber Humps", "Left Turn Traffic Calming")))
    P["left-turn-restrictions"] = place(
        "intersections an arterial or major street meets", len(art_nodes), len(noleft & art_nodes), "every node an arterial or major block ends at (3psu-pn9h)", sg_tag, sg_read,
        "A node counts with any in-service no-left sign (R3-2, R3-18, R3-3), including bans on one approach only or at certain hours.")
    P["curb-extension-tighter-corner"] = none_known("corners on the 2024 HIN", u("hin_corners"), "every HIN intersection (reach.json)",
                                                    "SFMTA publishes no bulb-out inventory; painted safety zones (%d) are the painted form, counted under daylighting-hardened." % len(psz), reach_read)
    P["daylighting-hardened"] = place(
        "intersections on the 2024 High Injury Network", len(hin_nodes), len(psz_hin), "every node at an end of a 2024 HIN block", psz_tag, psz_read,
        "Painted safety zones (paint and posts at the corner) are the nearest inventory [inference — mine that they stand for hardened daylighting]; concrete bulbs are not inventoried.")
    P["citywide-daylighting-every-corner"] = place(
        "intersections", u("intersections"), None, "every intersection (SFMTA's denominator is unstated; ours is 7,431 nodes)", pub_tag("daylight_65"), "2026-12-02",
        "SFMTA's own share of intersections with painted red curbs, not counting posts.", share=0.65, tag="Widespread")
    P["parking-removal-near-junctions-and-on-bike-routes"] = place(
        "intersections", u("intersections"), None, "every intersection (SFMTA's denominator is unstated)", pub_tag("daylight_65"), "2026-12-02",
        "The corner half only, as SFMTA's 65% daylit; parking removal along door-zone bike lanes is not inventoried.", share=0.65, tag="Widespread")
    for fid, unit, why in (("midblock-pedestrian-signal", "midblock crossings", "No count of midblock crossing sites (reach.json not_placed)."),
                           ("crossing-guardrail", "crossings", "No inventory; rare in SF."),
                           ("grade-separated-crossing", "crossings", "No count of crossings that would need a bridge."),
                           ("high-friction-surface", "hill and curve blocks", "No inventory; not found in SF programs."),
                           ("slip-lane-removal", "slip lanes", "No city dataset of slip lanes (DataSF catalog, 2026-11-25)."),
                           ("fixed-object-removal-breakaway", "curbside objects", "No inventory."),
                           ("back-in-angle-parking-and-driveway-design", "angle-parking blocks", "No inventory of back-in angle parking.")):
        P[fid] = none_known(unit, None, "no count of eligible places", why, reach_read)
    # ---------------- corridors and blocks
    P["lane-reduction-road-diet"] = none_known("arterial and collector miles with 2 lanes a direction", u("two_lane_arterial_collector_miles"),
                                               "reach.json's two_lane_arterial_collector_miles", "No dataset marks streets that had a lane removed.", reach_read)
    P["lane-narrowing-same-lanes"] = none_known("arterial and collector miles", u("arterial_collector_miles"), "reach.json", "Lane widths are not inventoried.", reach_read)
    P["corridor-traffic-calming-through-roads"] = none_known("single-lane HIN miles", u("hin_single_lane_miles"), "reach.json",
                                                             "No block list of quick-build corridors; SFMTA did 34 HIN quick-build projects 2018 to 2024 (lane research).", reach_read)
    P["curb-protected-bike-lane"] = place(
        "planned separated-bikeway miles", planS_mi, curb_mi, "blocks the Biking and Rolling Plan's North Star map marks Separated (streets.json plan S)", bw_tag + "; " + st_src, bw_read,
        "%d separated-lane segments have a concrete curb, K-rail or raised lane, and %d have only posts, parking or spot islands." % (n_hard, sum(barrier_counts.values()) - n_hard))
    P["quick-build-separated-lane"] = place(
        "planned separated-bikeway miles", planS_mi, posts_mi, "blocks the North Star map marks Separated", bw_tag + "; " + st_src, bw_read,
        "Any Class IV on the block, posts, parking or concrete, since a curb-protected lane already exceeds the quick-build.")
    P["door-zone-buffer"] = place(
        "Class II bike lane feet", round(c2_ft), round(c2_buf_ft), "every painted (Class II) bike lane segment, MTA.bikewaynetwork", bw_tag, bw_read,
        "BUFFERED = YES; the layer does not say which side the buffer is on.")
    P["connected-network-plan"] = place(
        "planned North Star network miles", plan_mi, plan_built_mi, "blocks on the North Star map (Separated, Path, Car-free, Shared, Shared L3)", bw_tag + "; " + ss_tag + "; " + st_src, bw_read,
        "Planned blocks with a separated bikeway, path or Slow Street today, which still fall in about 215 unconnected pieces [secondary — verify].")
    P["vertical-calming-residential"] = place(
        "residential street miles, two lanes or fewer", hump_ok_mi, hump_mi,
        "residential (class 5) blocks with two lanes or fewer in all, after SFMTA's 'local residential street ... two-lane streets with fewer than 7,500 vehicles per day' (sfmta.com/calming, as a search summary quotes it) [web search — verify]; the volume and speeding tests are not applied",
        mid_tag + "; " + st_src, mid_read,
        "Blocks with a completed hump, cushion, table or bump; the layer runs behind SFMTA's own counts (%d against 88 humps in late 2025)." % q4_humps)
    P["area-wide-engineered-20mph-zones"] = place(
        "residential street miles, two lanes or fewer", hump_ok_mi, areawide_mi, "residential blocks with two lanes or fewer in all (the hump criterion; a zone treats every such block in an area)", mid_tag + "; " + st_src, mid_read,
        "Blocks calmed under SFMTA's Areawide and Areawide Pilot programs only; block-by-block application humps are counted under vertical-calming-residential.")
    P["slow-streets-network"] = place(
        "residential miles inside candidate low-traffic cells", ltn_res, ss_mi, "residential miles inside reach.json's candidate cells [inference — mine]", ss_tag, ss_read,
        "Implemented Slow Street blocks in hkz3-itiu, last edited January 2024; Slow Streets removed or added since are not reflected.")
    P["ltn-cell-program-citywide"] = place(
        "candidate low-traffic cells", u("ltn_cells"), 0, "reach.json's candidate cells of at least 0.5 miles [inference — mine]", "fix-map.json sf_now (lane research)", "2026-11-28",
        "No cell is filtered as a whole; Page Street and Slow Streets are corridor filters.")
    P["ltn-cells-calmed-bike-corridors"] = place(
        "candidate low-traffic cells", u("ltn_cells"), 0, "reach.json's candidate cells of at least 0.5 miles, the LTN cell program's cells [inference — mine]", "fix-map.json sf_now (lane research)", "2026-11-28",
        "No cell is filtered as a whole, so no cell has calmed bike corridors through it either.")
    P["local-access-main-streets"] = place("local-role main-street miles", u("local_main_miles"), 0,
                    "reach.json's local_main_miles: main-street blocks the Street Roles map gives the local role, District 3",
                    "site/data/street-roles/streets.json", "2026-12-03",
                    "None is access-only today; car-free Market Street east of 10th (2020) is SF's one main street closed to through cars.")
    P["superblock-and-car-free-centre-program"] = place("superblocks", None, 0, "no SF count of superblock-sized areas", "fix-map.json sf_now (lane research)", "2026-11-28",
                                                        "None; car-free JFK Drive and the Great Highway are park roads.", share=0.0)
    P["school-streets-citywide-program"] = place(
        "schools", len(schools), 1, "every active school but preschools (DataSF 7e7j-59qk)", PUBLISHED["school_street_1"]["src"], "2026-11-28",
        "Elm Street at Tenderloin Community School, daily since 2021.")
    P["school-zone-measures"] = place(
        "schools", len(schools), sch_zoned, "every active school but preschools (DataSF 7e7j-59qk)", sl_tag + "; " + sch_tag, sl_read,
        "A school counts with a block flagged schoolzone YES in 3t7b-gebn within 500 ft of its point; Safe Routes and School Streets are not counted here.")
    P["school-crossing-guards"] = place(
        "schools", len(schools), len(guards), "every active school but preschools", g_tag, g_read,
        "DataSF jmdm-q43s lists %d schools served by guards, data as of 2017; SFMTA's undated page says about 97." % len(guards))
    # ---------------- speed limits and cameras
    P["lower-speed-limits"] = place("2024 HIN miles", hin_mi, hin20_mi, "every 2024 HIN block (reach.json's place)", sl_tag + "; " + st_src, st_read,
                                    "Blocks posted 20 mph or less under AB 43.")
    P["neighbourhood-signed-20mph-zones"] = place("residential street miles", res_mi, res20_mi, "every residential block", st_src, st_read,
                                                  "Residential blocks posted 20 mph or less, nearly all in the Tenderloin zone (2021).")
    for fid, why in (("citywide-default-20mph", "No citywide default exists; this is the share of surface miles already posted 20 mph or less."),
                     ("twenty-mph-every-street-state-law", "No state law; this is the share of surface miles already posted 20 mph or less.")):
        P[fid] = place("surface street miles", surf_mi, surf20_mi, "every active surface street block", st_src, st_read, why)
    P["fixed-speed-cameras"] = place(
        "2024 HIN miles", u("hin_miles"), u("speed_camera_corridor_miles"), "every HIN mile (AB 645 limits sites to safety corridors and school zones)", cam_tag, cam_read,
        "Miles around SF's 33 camera locations (%d cameras), the most AB 645 allows." % cam_sites)
    P["citywide-speed-camera-network"] = place(
        "arterial and collector miles", u("arterial_collector_miles"), u("speed_camera_corridor_miles"), "every arterial, major and collector mile (reach.json)", cam_tag, cam_read,
        "Camera corridor miles over the streets a dense network would cover.")
    P["rotating-mobile-camera-coverage"] = place("camera-eligible miles", u("hin_miles"), 0, "HIN miles", "fix-map.json sf_now", "2026-11-28", "No mobile or rotating cameras.")
    P["section-control-corridor-cameras"] = place("arterial miles", u("arterial_miles"), 0, "every arterial mile (reach.json)", "fix-map.json sf_now", "2026-11-28", "Not used; AB 645 does not appear to allow point-to-point timing.")
    P["speed-feedback-signs"] = place(
        "sign sites on the 2024 HIN", round(2 * u("hin_miles")), radar_hin, "two sites a HIN mile, reach.json's pricing assumption [inference — mine]", sig_tag, sig_read,
        "RADAR SPEED SIGN rows in MTA.signals on HIN blocks or at HIN nodes (%d citywide); radar signs from the calming program are not located by node." % len(radar))
    # ---------------- transit
    P["red-transit-lanes"] = place(
        "street miles of the 16 frequent bus lines", cm["street_miles_shared_once"], lane_built, "fixes/corridor-miles.json", "fixes/corridor-miles.json (DataSF tzh6-6j82, 2021 layer)", "2026-11-10",
        "Built transit lanes of any colour on the frequent lines; the 2021 layer's red flag is too stale to split red from not.")
    P["muni-corridor-package"] = place(
        "street miles of the 16 frequent bus lines", cm["street_miles_shared_once"], lane_built, "fixes/corridor-miles.json", "fixes/corridor-miles.json (DataSF tzh6-6j82, 2021 layer)", "2026-11-10",
        "Transit lanes stand for the package; bulbs and signal priority built since are not netted out.")
    P["bus-stop-boarding-islands"] = place(
        "Muni stops", 3260, islands_stops, "every Muni stop row in DataSF i28k-bkz6 (3,260)", "data/muni-ewt/optimizer/bus_bulbs.csv (DataSF i28k-bkz6 — queried 2026-11-16)", "2026-11-16",
        "Boarding islands of any kind; most are rail platforms, and only Folsom's and 8th Street's are floating stops with a bike lane behind.")
    P["street-lighting-upgrade"] = none_known("dark HIN miles", None, "HIN blocks with night crashes (reach.json's place)",
                                              "No streetlight inventory by block was read; SFPUC owns most streetlights.", "2026-11-28")
    P["rail-track-crossings"] = none_known("rail track crossings", None, "no count", "No inventory of track crossing treatments.", "2026-11-28")
    P["passenger-loading-zones"] = none_known("blocks", None, "no eligibility count", "SFMTA's Digital Curb holds 2,038 passenger and general loading zones (research/sources/sfmta-curb-zones.md, read 2026-11-16), but no count of the places one belongs.", "2026-11-16", "SFMTA Digital Curb")
    P["one-way-to-two-way-conversion"] = none_known("one-way street miles", None, "no count", "No record of conversions; MTA.oneway_streets lists today's one-way streets only.", "2026-11-28")
    P["heavy-truck-street-and-time-limits"] = program(True, "MTA.vehiclerestrictions holds %d restricted street segments (truck weight limits on named streets)." % len(vr),
                                                      agtag("Traffic/traffic/MapServer/11", vr_read), vr_read)
    # ---------------- programs, laws and fleets
    progs = {
        "aeb-fleet-and-mandate": (False, "Federal FMVSS 127 requires AEB on new light vehicles from September 2029; no City fleet rule found."),
        "alcohol-tax-increase": (False, "No local alcohol tax; state law."),
        "area-cordon-congestion-charge": (False, "Studied by SFCTA 2019-2021, not adopted; needs state authority."),
        "automated-vehicle-fleets": (True, "Waymo runs driverless ride-hail in SF under CPUC and DMV permits [model knowledge — verify]."),
        "bac-limit-0-05": (False, "California's limit is 0.08."),
        "bar-hours-outlets-and-server-rules": (True, "State law holds a 2 a.m. cutoff [model knowledge — verify]; outlet limits not checked."),
        "bike-lane-parking-cameras": (None, "State authority for bike-lane cameras not checked [unretrieved — verify]."),
        "bike-running-lights": (None, "Not checked [unretrieved — verify]."),
        "blind-spot-and-lane-keeping-assist": (False, "Not required in the US."),
        "camera-enforced-filters-state-law": (False, "Not allowed in California."),
        "child-restraint-distribution-and-inspection": (True, "SF DPH and SFFD run car seat checks [model knowledge — verify]."),
        "circulation-plan-sectors": (False, "None; Market Street east of 10th is car-free, a single street."),
        "citywide-per-mile-charge": (False, "No charge exists."),
        "civil-red-light-penalty-opt-in": (False, "No sign SF has opted into SB 720."),
        "community-area-safety-plans": (True, "SFCTA and SFMTA Community-Based Transportation Plans and NTIP studies."),
        "delivery-and-ride-hail-fleet-rules": (False, "No SF safety condition on these fleets found."),
        "demand-based-parking-pricing": (True, "SFMTA runs demand-responsive meter pricing citywide [secondary — verify]."),
        "direct-vision-standard-trucks": (False, "No SF direct vision rule found [unretrieved — verify]."),
        "door-awareness-education": (None, "Not checked [unretrieved — verify]."),
        "double-parking-and-loading-enforcement": (True, "SFMTA parking enforcement and forward-facing transit-lane cameras [model knowledge — verify]."),
        "dui-checkpoints-and-limits": (True, "SFPD ran about four checkpoints in 2025 on OTS grants."),
        "electronic-stability-control": (True, "Required on new US light vehicles since model year 2012 [model knowledge — verify]."),
        "failure-to-yield-cameras": (False, "Not authorized in California [model knowledge — verify]."),
        "fleet-purchasing-safety-rating-rule": (None, "SF fleet purchasing rules not checked."),
        "helmet-promotion": (None, "Not checked [unretrieved — verify]."),
        "ignition-interlocks-all-offenders": (False, "Required for repeat and injury DUI only (SB 1046); first offenders discretionary."),
        "in-vehicle-impairment-detection": (False, "NHTSA has no proposed rule."),
        "income-scaled-speeding-fines": (False, "California fines are flat by offence."),
        "isa-city-fleet": (False, "No SF fleet ISA pilot found [web search — verify]."),
        "isa-for-repeat-speeders": (False, "No limiter consequence in California."),
        "isa-new-vehicles-mandate": (False, "No federal standard; SB 961 vetoed in 2024."),
        "jaywalking-law-and-crossing-network": (True, "The legal half is in place statewide (Freedom to Walk Act, AB 2147) [model knowledge — verify]; the crossings half is not counted."),
        "late-night-transit": (True, "Muni runs an Owl network."),
        "left-turn-safety-campaign": (True, "'Safety: It's Your Turn' ran with six community groups."),
        "lift-camera-cap": (False, "AB 645's cap of 33 systems still binds SF."),
        "mass-media-with-dui-enforcement": (None, "Not found whether SF runs paid DUI media."),
        "micromobility-speed-and-night-limits": (None, "Permit speed caps not checked."),
        "mode-shift-safety-in-numbers": (True, "A city goal (25% per-capita VMT cut by 2030), not a funded program."),
        "motorcycle-abs-and-protective-gear": (False, "No US ABS mandate; California has a universal helmet law [model knowledge — verify]."),
        "muni-frequency-10pct": (False, "No 10% increase funded."),
        "municipal-fleet-bus-safety-standard": (None, "SFMTA bus specs not checked."),
        "older-driver-signs-and-licensing": (True, "The licensing half: DMV in-office renewal with a vision test from 70 [model knowledge — verify]; signs not counted."),
        "parking-cash-out-enforced": (False, "State law requires cash-out; SF has no enforcement ordinance."),
        "pedestrian-education": (True, "Vision Zero education ($0.6M) and Safe Routes non-infrastructure ($7.2M) in the FY27-31 plan."),
        "pedestrian-protecting-front-ends": (False, "NHTSA proposed a standard in 2024; not final as checked."),
        "phone-detection-cameras": (False, "Not legal in California [model knowledge — verify]."),
        "police-speed-enforcement": (True, "SFPD made 5,008 speeding stops in 2024 and 2025."),
        "post-crash-care-ems-and-trauma": (True, "ZSFG is SF's Level 1 trauma center; SFFD runs EMS [model knowledge — verify]."),
        "publicized-sobriety-checkpoints": (True, "Four checkpoints and two saturation patrols in 2025."),
        "random-breath-testing": (False, "Not done in California."),
        "rear-visibility": (True, "Rear cameras federally required on new light vehicles since 2018 [model knowledge — verify]."),
        "ride-hail-and-safe-ride-home": (True, "Ride-hail is widespread in SF; no subsidised safe-ride-home program found."),
        "rpp-permit-price-increase": (False, "RPP costs $224 a year; no increase adopted."),
        "safe-passing-enforcement": (None, "Not checked [unretrieved — verify]."),
        "safe-streets-for-seniors-program": (False, "No senior focus-area program by that name."),
        "seat-belt-enforcement-rear-seat": (True, "California's primary belt law covers all seats [model knowledge — verify]."),
        "sideshow-and-street-racing-countermeasures": (True, "Botts dots and posts at some sideshow sites [model knowledge — verify]."),
        "speed-awareness-courses": (False, "AB 645 camera tickets carry no course option [model knowledge — verify]."),
        "stop-and-turn-cameras": (False, "Not authorized for stop signs; one red-light camera (Market and Octavia) enforces a turn ban."),
        "stop-as-yield-at-red-lights": (False, "No California law."),
        "stop-as-yield-law": (False, "No California law; vetoed in 2022."),
        "street-hierarchy-through-network": (False, "No plan says which streets may carry through traffic."),
        "surface-hazard-repair": (True, "Public Works repairs potholes on request [model knowledge — verify]; no bike-route program found."),
        "truck-side-guards": (None, "Not checked [unretrieved — verify]."),
        "twenty-four-seven-sobriety": (False, "No 24/7 program in California."),
        "usage-based-insurance-telematics": (False, "Not a City program."),
        "vehicle-exit-warning": (None, "Not checked [unretrieved — verify]."),
        "vehicle-weight-pricing": (False, "No weight-based fee in SF."),
        "yield-enforcement-and-education": (True, "SFPD Focus on the Five and Vision Zero education [model knowledge — verify]."),
    }
    for fid, (has, why) in progs.items():
        P[fid] = program(has, why)

    missing, extra = sorted(set(who) - set(P)), sorted(set(P) - set(who))
    if missing or extra:
        sys.exit("fix ids out of step with who-decides.json: missing %s, extra %s" % (missing, extra))
    for fid, e in P.items():
        if e["share"] is not None and not 0 <= e["share"] <= 1:
            sys.exit("%s: share %s out of range" % (fid, e["share"]))

    for fid, q in QUALIFIER.items():
        if fid not in P or P[fid]["tag"] not in ("Widespread", "Trial"):
            sys.exit("%s: a qualifier needs a Widespread or Trial tag" % fid)
        P[fid]["qualifier"] = q
    for fid in NOT_IN_EFFECT:
        P[fid]["posted20"] = P[fid]["share"]
        P[fid]["tag"] = "Not in effect"
    out = {k: P[k] for k in sorted(P)}
    with open(OUT, "w") as f:
        json.dump(out, f, indent=1, ensure_ascii=False, sort_keys=False)
        f.write("\n")

    checks = {
        "signals in MTA.signals (SIGNAL+CALTRANS rows / distinct nodes) vs SFMTA's 1,292": (sig_rows, len(signals)),
        "speed hump units installed Oct-Dec 2025 in abhw-ffzx vs SFMTA's 88": q4_humps,
        "painted safety zones installed Oct-Dec 2025 in vtn2-q8ky vs SFMTA's 11": q4_psz,
        "speed camera site ids vs SFMTA's 33 locations (56 cameras)": cam_sites,
        "red-light camera intersections with citations vs SFMTA's 18": rl_ix,
        "MTA.signals RLCAM YES nodes": len(rlcam),
        "schools / within 500 ft of a school-zone block": (len(schools), sch_zoned),
    }
    for k, v in checks.items():
        print("%-80s %s" % (k, v))
    tags = collections.Counter(e["tag"] for e in out.values())
    print("tags:", dict(tags))


if __name__ == "__main__":
    main()
