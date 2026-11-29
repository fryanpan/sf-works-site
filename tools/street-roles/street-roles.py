#!/usr/bin/env python3
"""The Street Roles Map's data: a role for every San Francisco street block (through, local, bike or walk), its bike level of traffic stress today and with the roles and the Biking and Rolling Plan network built, and how many SF residents' short commutes are connected at stress level 2 or better each way.

    python3 tools/street-roles/street-roles.py prepare --lodes <ca_od_main_JT00_2023.csv.gz>
    python3 tools/street-roles/street-roles.py route        # on the VM: tools/street-roles/street-roles-vm.sh
    python3 tools/street-roles/street-roles.py check        # the quality checks alone

prepare writes site/data/street-roles/streets.json (blocks, roles, stress inputs, geometry) and
site/data/street-roles/commutes.json (block groups, where each meets the street network, commuters between them).
route adds each commute pair's shortest distance on every street (the yardstick for detour) to commutes.json and
writes the default figures to out/street-roles/summary.json. The page recomputes the "with the network" figure in
the browser when a reader changes a street's role, with the same rules (site/src/street-roles.mjs), and
tools/street-roles/parity.mjs checks the two agree on the default roles.

INPUTS, all held copies read by the scripts named, none refetched here except the lane layer on a cold cache:
  DataSF 3psu-pn9h   street centerlines, active rows: CNN, street name, end node CNNs, classcode, layer, line.
  DataSF 3t7b-gebn   posted speed limits by CNN. 0 is the 25 mph default, 99 a freeway (read as 45 here).
  SFMTA MTA.CTA_trafficlanes  LANES_OP by CNN, through pipeline/crash-augment/street/street_sources.py. On a
                     two-way street the count reads as one direction (street_fields.py), so a two-way block's
                     total is twice it. A block with no count, or 0, takes 1 a direction.
  SFMTA Bike Comfort Index, 2023 draft  data/extract/sfmta-bci/scores.json: lts_ft and lts_tf, 1 to 4. A block's
                     stress is the higher direction's, as analysis/crash-profiles/crash-profiles.py reads it.
  Bikeways today     site/data/bike-history/components.json (the extended bikeway data: SFMTA's layer plus
                     the work only its project pages report). A block with a Class I path, a Class IV separated
                     lane or a Slow Street is stress 1 today, as School Trips counts it.
  The plan network   site/data/north-star/traced.geojson, the 2025 Biking and Rolling Plan's North Star map
                     traced onto CNNs, with the plan's facility per block.
  Muni streets       data/muni-streets/blocks.json, blocks a Muni route runs along.
  Census blocks      data/extract/census-blocks/2020.json, each 2020 block's interior point.
  LODES 8 OD 2023    lehd.ces.census.gov/data/lodes/LODES8/ca/od/ca_od_main_JT00_2023.csv.gz, all jobs (S000),
                     home and work block both in San Francisco, summed to block group pairs. Passed as --lodes.

ROLES, the default, in this order (ROLE_RULES below carries the sentence the page shows for each):
  walk     a pedestrian street (layer STREETS_PEDESTRI, as the centerlines spell it): stairways and paths. Not ridden
           in the stress network. The page draws them as local streets and offers no role change.
  through  a major, arterial or collector street in the city's classification (classcode 2, 3 or 4), unless the plan routes
           bikes on it without a separated bikeway, which makes it a bike street. "Separated" is the plan's own
           group: "Separated facilities are those that provide some kind of vertical separation between people
           biking and rolling and cars" (Biking and Rolling Plan, March 2025, printed pp. 74-75), and its
           Separated, Car-free and Shared-use Path facilities are that group. Shared, Shared L3 and Undecided
           are not.
  bike     any other block on the plan's network.
  local    every other surface street: residential streets (5).
  A block listed in car-free.json (closed to private cars, such as the Upper Great Highway since Prop K) is read as a
  residential street ("carfree"), so it is never through and never shadows a parallel street.
  Road tunnels (classcode 5 rows named "... TUNL": Broadway's Robert C Levy Tunnel and the Stockton Street tunnel) are
  read as arterials, so they are through ("tunnel") unless the plan rule makes them bike streets. Then
  thin_parallel makes a through block local ("par") where a busier through street runs parallel within 700 ft,
  unless that leaves a block newly over a quarter mile from a through street or splits the through network; blocks
  meeting a freeway or ramp corner (classcode 1 or 6, or RAMP in the name) stay through. streets.json "parallel"
  lists each street thinned, the feet made local and the street that shadowed it, and each street kept and why.
  Collectors are through so that through streets sit closer together: with arterials alone (classcode 2 and 3), 47% of the other
  ridden street miles (local and bike) lie more than a quarter mile along the street network from a through street;
  with collectors, 14% (summary.json local_far_arterials_only and local_far_from_through). What stays far includes
  Treasure Island, the Presidio and hilltop streets such as Twin Peaks Blvd.
Freeways (1), ramps (6) and class 0 rows (paper, private and unaccepted streets) are left out.

STRESS WITH THE NETWORK, by role (stress_with below), with Mekuria, Furth and Nixon's Table 4 for mixed traffic
(MTI Report 11-19, 2012, mixed() below) read at each block's posted speed and lanes. The table's lower value needs
fewer than 3 lanes and low traffic, and "LTS 2 can be achieved with mixed traffic only on streets with one lane per
direction" (p. 21):
  through  today's stress, or 1 where the plan puts a separated bikeway on the block.
  local    the table with low traffic, since we assume a local street's filters keep through drivers off it
           [inference -- mine]. A two-lane 25 mph street is 1, a 30 mph one 2, and two lanes a direction 3 or more.
  bike     a separated plan facility 1. Shared, off a Muni line and one lane a direction, a Slow Street with
           filters, 1 (the plan calls its Level I and II shared streets "All Ages and Abilities"). Other Shared, and
           Shared L3 ("manage motor vehicle speed not volume"), the table without the low-traffic value. Undecided as
           a local street.
  walk     not ridden.
A block is never rated worse than today. A block the Bike Comfort Index leaves unrated takes the table today, with
the low-traffic value on residential streets, as the report does in San Jose.

CONNECTED, Mekuria, Furth and Nixon's own definition (MTI Report 11-19, p. 14): a trip is connected at stress k
when a path using only blocks of stress k or less is less than 25% longer than the shortest path on every
street, or less than 1,760 ft longer. Trips counted: jobs held by SF residents in SF (LODES counts jobs, so a
person with two jobs counts twice), whose home and work block groups differ and whose shortest path on every
street is half a mile to a 30-minute e-bike ride (TRIP_MAX_FT, 6.8 miles). The report's own window is 0.5 to 6
miles ("not more than six miles ... not less than 0.5 miles", p. 3); we keep its floor and set the ceiling by time.
A block group's trips start at the street corner nearest its residents' centre (2020 block populations) and end at
the corner nearest its jobs' centre (LODES work blocks), as the report attaches demand to one point per zone
[inference -- mine]. The street network is two-way for bikes, and crossings are not rated, as the Bike Comfort
Index rates blocks, not crossings, so both figures are the upper end of what the method gives.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import collections
import csv
import gzip
import heapq
import json
import math
import os

from lib import stable  # noqa: E402

ROOT = paths.ROOT
SITE_DATA = os.path.join(ROOT, "site", "data", "street-roles")
STREETS = os.path.join(SITE_DATA, "streets.json")
COMMUTES = os.path.join(SITE_DATA, "commutes.json")
OUT = os.path.join(ROOT, "out", "street-roles")
SUMMARY = os.path.join(OUT, "summary.json")
BCI = os.path.join(ROOT, "data", "extract", "sfmta-bci", "scores.json")
COMPONENTS = os.path.join(ROOT, "site", "data", "bike-history", "components.json")
TRACED = os.path.join(ROOT, "site", "data", "north-star", "traced.geojson")
MUNI = os.path.join(ROOT, "data", "muni-streets", "blocks.json")
BLOCKS = os.path.join(ROOT, "data", "extract", "census-blocks", "2020.json")
CAR_FREE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "car-free.json")

CENTERLINE_SELECT = "cnn,streetname,f_st,t_st,f_node_cnn,t_node_cnn,classcode,layer,oneway,analysis_neighborhood,line"
SF = "06075"
FT_PER_M = 3.28084
MILE = 5280
# A commute is in reach when its shortest route takes 30 minutes or less (Bryan, 2026-11-28: "Anything within a
# 30 minute ebike ride is fine"). E-bike: 21.9 km/h, the average over route sections of e-bikes assisted to 25 km/h
# in ETH Zurich's GPS study of 17,000 rides (Maurer et al., Journal of Cycling and Micromobility Research, 2025, as
# swissinfo.ch reported it on 2025-07-25) [secondary -- verify]. Door to door every bike type was slower, and the
# report gives no grade adjustment, so this is a flat speed and the reach is the upper end. The method's half-mile
# floor stays: under it the 1,760 ft allowance makes every trip connected.
EBIKE_FT_PER_MIN = 21.9 * 1000 * FT_PER_M / 60
TRIP_MIN_FT, TRIP_MAX_FT = 0.5 * MILE, round(30 * EBIKE_FT_PER_MIN)
DETOUR_RATIO, DETOUR_FT = 1.25, 1760
LOW = 2                     # the stat's stress level: LTS 2, "tolerated by the mainstream adult population"
SEPARATED = ("Separated", "Car-free", "Shared-use Path")
# The plan's facility per block, as one letter the page reads.
PLAN_CODE = {"Separated": "S", "Car-free": "C", "Shared-use Path": "P", "Shared": "H", "Shared L3": "L", "Undecided": "U"}
ROLES = ("through", "local", "bike", "walk")
# Why the default rule gave a block its role, the sentence its card shows.
ROLE_RULES = {
    "art": "An arterial or major street in the city's street classification, so it carries through traffic.",
    "col": "A collector street in the city's street classification, so it carries through traffic. Collectors space "
           "through streets closer, so drivers don't cross a neighborhood on local streets.",
    "art-sep": "A main street in the city's street classification, where the Biking and Rolling Plan puts a separated "
               "bikeway. It carries through traffic, with bikes kept apart.",
    "art-brp": "A main street in the city's street classification, but the Biking and Rolling Plan routes bikes on it "
               "without a separated bikeway, so we make it a bike street.",
    "brp": "On the Biking and Rolling Plan's North Star network.",
    "loc": "A residential street in the city's street classification, so it serves local trips.",
    "walk": "A stairway or path for people on foot. It shows as a local street and isn't ridden.",
    "tunnel": "A road tunnel. There's no other way through the hill, so it carries through traffic.",
    "carfree": "Closed to private cars, so it carries no through traffic, though the city's street classification "
               "still lists it as a main street.",
    "par": "A main street in the city's street classification, but a busier parallel through street runs within a "
           "block, so this one serves local trips.",
}
# Parallel thinning (Bryan, 2026-11-28: "do we really need adjacent through streets like at Hyde and both adjacent
# streets?"; "O'Farrell doesn't need to be if Geary is a through street"; "every big street in Soma is a through
# street. That seems unnecessary."). A through block is shadowed when a through block of a busier street runs within
# PAR_NEAR_FT of its midpoint, within PAR_BEARING degrees of its direction, without sharing a corner. 700 ft covers
# a SoMa block (Mission to Howard is about 630 ft between centerlines) and Hyde to Larkin (about 480 ft).
PAR_NEAR_FT, PAR_BEARING = 700, 20
# Classcodes that carry through traffic: 2 major, 3 arterial, 4 collector.
THROUGH_CLASSES = ("2", "3", "4")
# Walking trips: commutes whose shortest route takes 30 minutes or less at 270 ft a minute, Fruin's average
# unimpeded walking speed, as NYC DCP's Pedestrian Level of Service Study, Phase I (2006), Appendix A, p. 91
# quotes it [secondary -- verify]. Bryan, 2026-11-28: "use 30 minute walk at average walking pace".
WALK_FT_PER_MIN = 270
WALK_MAX_FT = 30 * WALK_FT_PER_MIN
SURFACE = {"2", "3", "4", "5"}


def haversine_ft(a, b):
    la1, la2 = math.radians(a[1]), math.radians(b[1])
    dla, dlo = la2 - la1, math.radians(b[0] - a[0])
    h = math.sin(dla / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin(dlo / 2) ** 2
    return 2 * 6371008.8 * math.asin(math.sqrt(h)) * FT_PER_M


def mixed(mph, total, per_dir, low):
    """Mekuria, Furth and Nixon, Table 4, mixed traffic. Up to 25 mph: 2-3 lanes LTS 1 (the lower value) or 2, 4-5
    lanes 3, 6+ 4. 30 mph: 2-3 lanes 2 or 3, 4+ 4. 35+ mph: 4. The lower value only with fewer than 3 lanes and low
    traffic (the table's note), and "LTS 2 can be achieved with mixed traffic only on streets with one lane per
    direction" (p. 21), so 2 or more lanes a direction is at least 3."""
    if mph > 30 or total >= 6:
        return 4
    if total >= 4:
        return 3 if mph <= 25 else 4
    lower = low and total < 3
    v = (1 if lower else 2) if mph <= 25 else (2 if lower else 3)
    return max(v, 3) if per_dir >= 2 else v


def stress_with(role, b):
    """A block's stress with the roles and the plan network built (module docstring, STRESS WITH THE NETWORK).
    b: {"t": today's stress, "l": total lanes, "d": lanes a direction, "s": posted mph, "p": plan code or "",
    "m": 1 on a Muni line}. None: not ridden."""
    t, p = b["t"], b["p"]
    sep = p in ("S", "C", "P")
    if role == "walk":
        return None
    if role == "through":
        return 1 if sep else t
    if role == "bike" and p and p != "U":
        if sep:
            v = 1
        elif p == "H" and not b["m"] and b["d"] < 2:
            v = 1
        else:
            v = mixed(b["s"], b["l"], b["d"], False)
    else:
        v = mixed(b["s"], b["l"], b["d"], True)
    return min(t, v)


def walk_stress(role, b, network):
    """The traffic beside a walking route, on the same 1 to 4 scale: Table 4's mixed-traffic rating from speed and
    lanes, with no credit for a bike facility, which doesn't change the traffic beside a sidewalk. Today no street gets
    the light-traffic value. With the network a local street gets it (its filters keep through drivers off), and a
    plan Shared street off a Muni line with one lane a direction is 1, a Slow Street with filters. Undecided plan
    streets are as local streets. Stairways and paths are 1. b as for stress_with. [inference -- mine]"""
    if role == "walk":
        return 1
    base = mixed(b["s"], b["l"], b["d"], False)
    if not network:
        return base
    p = b["p"]
    if role == "local" or (role == "bike" and p == "U"):
        return min(base, mixed(b["s"], b["l"], b["d"], True))
    if role == "bike" and p == "H" and not b["m"] and b["d"] < 2:
        return 1
    return base


def default_role(cls, layer, plan):
    if layer.startswith("STREETS_PEDESTRI"):
        return "walk", "walk"
    main = cls in THROUGH_CLASSES
    if plan:
        if main:
            return ("through", "art-sep") if plan in SEPARATED else ("bike", "art-brp")
        return "bike", "brp"
    if main:
        return "through", "art" if cls in ("2", "3") else "col"
    return "local", "loc"


def through_far(cols, thr, ridden):
    """The set of ridden non-through blocks whose nearer end is more than a quarter mile along ridden streets from a
    through block's corner."""
    adj = collections.defaultdict(list)
    for i in ridden:
        adj[cols["a"][i]].append((cols["b"][i], cols["ft"][i]))
        adj[cols["b"][i]].append((cols["a"][i], cols["ft"][i]))
    h = sorted({n for i in ridden if thr[i] for n in (cols["a"][i], cols["b"][i])})
    h = [(0, n) for n in h]
    dist = {}
    while h:
        d, u = heapq.heappop(h)
        if u in dist:
            continue
        dist[u] = d
        for v, w in adj[u]:
            if v not in dist:
                heapq.heappush(h, (d + w, v))
    return {i for i in ridden if not thr[i]
            and min(dist.get(cols["a"][i], 1e12), dist.get(cols["b"][i], 1e12)) > MILE / 4}


def through_parts(cols, thr, n, keep):
    """Connected pieces of the through network that hold a block of a street other than n, or a block in keep."""
    par = {}

    def find(x):
        par.setdefault(x, x)
        while par[x] != x:
            par[x] = par[par[x]]
            x = par[x]
        return x
    for i, t in enumerate(thr):
        if t:
            u, v = find(cols["a"][i]), find(cols["b"][i])
            if u != v:
                par[u] = v
    return find, {find(cols["a"][i]) for i, t in enumerate(thr) if t and (cols["name"][i] != n or i in keep)}


def thin_parallel(cols, runs, ramp_nodes):
    """Make a through block local ("par") where a busier parallel through street runs within a block of it.

    Streets are taken least busy first: lower classcode, then fewer lanes, then fewer through feet. A street's
    shadowed blocks go local only if that leaves no ridden block newly more than a quarter mile from a through
    street and doesn't split the rest of the through network into more pieces; otherwise the street keeps them.
    What is left of a demoted street touching no other through street goes too, on the same spacing test. Tunnels
    and blocks meeting a freeway or ramp corner are never demoted. Returns {street: (feet made local, the busier
    street that shadowed it)}, and {street: reason kept} for the streets that kept their blocks."""
    n = len(cols["cnn"])
    through, walk = ROLES.index("through"), ROLES.index("walk")
    ridden = [i for i in range(n) if cols["role"][i] != walk]
    thr = [cols["role"][i] == through for i in range(n)]
    name = cols["name"]
    keep = {i for i in range(n) if thr[i] and (cols["why"][i] == "tunnel" or "RAMP" in name[i].upper()
                                               or cols["a"][i] in ramp_nodes or cols["b"][i] in ramp_nodes)}
    lat0 = 37.76
    fx, fy = 364000 * math.cos(math.radians(lat0)), 364000
    pts = [[((p[0] + 122.44) * fx, (p[1] - lat0) * fy) for p in run] for run in runs]
    mid = [((q[0][0] + q[-1][0]) / 2, (q[0][1] + q[-1][1]) / 2) for q in pts]
    bear = [math.degrees(math.atan2(q[-1][1] - q[0][1], q[-1][0] - q[0][0])) % 180 for q in pts]

    def seg_ft(p, q):
        best = 1e18
        for a, b in zip(q, q[1:]):
            vx, vy = b[0] - a[0], b[1] - a[1]
            l2 = vx * vx + vy * vy
            t = 0 if l2 == 0 else max(0, min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2))
            best = min(best, math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy))
        return best

    rank = {}
    for i in range(n):
        if thr[i]:
            c, l, f = rank.get(name[i], (-99, 0, 0))
            rank[name[i]] = (max(c, -cols["cls"][i]), max(l, cols["lanes"][i]), f + cols["ft"][i])
    cell = PAR_NEAR_FT
    grid = collections.defaultdict(list)
    for i in range(n):
        if thr[i]:
            grid[(int(mid[i][0] // cell), int(mid[i][1] // cell))].append(i)
    shadow = {}
    for i in range(n):
        if not thr[i] or i in keep:
            continue
        gx, gy = int(mid[i][0] // cell), int(mid[i][1] // cell)
        best = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for j in grid[(gx + dx, gy + dy)]:
                    if name[j] == name[i] or rank[name[j]] <= rank[name[i]]:
                        continue
                    db = abs(bear[i] - bear[j])
                    if min(db, 180 - db) > PAR_BEARING:
                        continue
                    if {cols["a"][j], cols["b"][j]} & {cols["a"][i], cols["b"][i]}:
                        continue
                    if seg_ft(mid[i], pts[j]) <= PAR_NEAR_FT and (best is None or rank[name[j]] > rank[best]):
                        best = name[j]
        if best:
            shadow[i] = best
    by = collections.defaultdict(list)
    for i in sorted(shadow):
        by[name[i]].append(i)
    far = through_far(cols, thr, ridden)
    demoted, kept = {}, {}
    for st in sorted(by, key=lambda x: (rank[x], x)):
        blocks = by[st]
        before = len(through_parts(cols, thr, st, keep)[1])
        for i in blocks:
            thr[i] = False
        far1 = through_far(cols, thr, ridden)
        split = len(through_parts(cols, thr, st, keep)[1]) > before
        if far1 - far or split:
            for i in blocks:
                thr[i] = True
            kept[st] = "spacing" if far1 - far else "connectivity"
            continue
        far = far1
        find, other = through_parts(cols, thr, st, keep)
        stub = [i for i in range(n) if thr[i] and name[i] == st and i not in keep and find(cols["a"][i]) not in other]
        for i in stub:
            thr[i] = False
        far2 = through_far(cols, thr, ridden)
        if far2 - far:
            for i in stub:
                thr[i] = True
            stub = []
        else:
            far = far2
        by_whom = collections.Counter(shadow[i] for i in blocks).most_common()
        demoted[st] = (sum(cols["ft"][i] for i in blocks + stub), min(by_whom, key=lambda x: (-x[1], x[0]))[0])
        for i in blocks + stub:
            cols["role"][i] = ROLES.index("local")
            cols["why"][i] = "par"
    return {"demoted": {k: list(v) for k, v in sorted(demoted.items())}, "kept": dict(sorted(kept.items()))}


def encode_runs(runs):
    """Lines as {n: points per run, d: offsets in 1e-5 degrees}, as site/src/maplibre.mjs encodeRuns writes them
    (tol 0), so the page decodes them with sfMap.decode."""
    n, d = [], []
    cx = cy = 0
    for run in runs:
        pts = []
        for c in run:
            p = (int(round(c[0] * 1e5)), int(round(c[1] * 1e5)))
            if not pts or pts[-1] != p:
                pts.append(p)
        n.append(len(pts))
        for x, y in pts:
            d += [x - cx, y - cy]
            cx, cy = x, y
    return {"n": n, "d": d}


# ---- prepare ------------------------------------------------------------------------------------------------------

def centerlines():
    import sfdata  # lib/, on the path paths puts there
    r = sfdata.fetch("3psu-pn9h", select=CENTERLINE_SELECT, where="active='true'", floor=15000)
    return r.rows, r.fetched_on.isoformat()


def speed_limits():
    import sfdata
    r = sfdata.fetch("3t7b-gebn", floor=15000)
    out = {}
    for row in r.rows:
        c = str(row.get("cnn") or "").split(".")[0]
        try:
            v = int(float(row.get("speedlimit") or 0))
        except ValueError:
            continue
        # 99 marks a freeway with no limit. On a surface block (ramps the centerlines class as streets) it reads as
        # 45 mph, the highest posted limit in the layer, so the table rates it 4 [inference -- mine].
        out[c] = max(out.get(c, 0), 25 if v == 0 else 45 if v == 99 else v)
    return out, r.fetched_on.isoformat()


def lanes():
    sys.path.insert(0, os.path.join(ROOT, "pipeline", "crash-augment", "street"))
    import street_sources
    src = street_sources._arcgis("lanes", False)
    out = {}
    for f in src.rows:
        a = f.get("attributes", f)
        c = str(a.get("CNN") or "").split(".")[0]
        v = a.get("LANES_OP")
        if c and v is not None:
            out[c] = max(out.get(c, 0), int(v))
    return out, src.read_on


def bci():
    d = json.load(open(BCI, encoding="utf-8"))
    out = {}
    for r in d["records"]:
        v = [x for x in (r.get("lts_ft"), r.get("lts_tf")) if x]
        if v:
            out[str(r["cnn"]).split(".")[0]] = max(int(x) for x in v)
    return out, d["fetched_on"]


def all_ages_today():
    """CNNs with a Class I path, a Class IV separated lane or a Slow Street in the latest year of the extended data."""
    d = json.load(open(COMPONENTS, encoding="utf-8"))
    out = set()
    for k, v in d["blocks"].items():
        if set(v.get("m", {})) & {"1", "4"} or v.get("s") is not None:
            out.add(str(k).split(".")[0])
    return out, d["year"]


def plan_blocks():
    d = json.load(open(TRACED, encoding="utf-8"))
    out = {}
    rank = {f: i for i, f in enumerate(("Separated", "Car-free", "Shared-use Path", "Shared L3", "Shared", "Undecided"))}
    for f in d["features"]:
        p = f["properties"]
        c, fac = str(p["cnn"]), p["facility"]
        if fac not in PLAN_CODE:
            continue
        # A block the trace gave two facilities keeps the more separated one.
        if c not in out or rank[fac] < rank[out[c]]:
            out[c] = fac
    return out


def read_lodes(path):
    """({(home bg, work bg): jobs}, SF-to-SF jobs, {work block: jobs}) for SF home and SF work blocks, S000."""
    pairs = collections.Counter()
    work = collections.Counter()
    total = 0
    with gzip.open(path, "rt", newline="") as fh:
        for row in csv.DictReader(fh):
            h, w = row["h_geocode"], row["w_geocode"]
            if not (h.startswith(SF) and w.startswith(SF)):
                continue
            n = int(row["S000"])
            total += n
            work[w] += n
            pairs[(h[:12], w[:12])] += n
    return pairs, total, work


def prepare(args):
    rows, cl_read = centerlines()
    speed, speed_read = speed_limits()
    lane, lane_read = lanes()
    lts, bci_read = bci()
    aa, aa_year = all_ages_today()
    plan = plan_blocks()
    muni = set(json.load(open(MUNI, encoding="utf-8"))["blocks"])
    car_free = {b["cnn"] for b in json.load(open(CAR_FREE, encoding="utf-8"))["blocks"]}

    blocks = []
    for r in rows:
        cls, layer = r.get("classcode") or "0", r.get("layer") or ""
        walk = layer.startswith("STREETS_PEDESTRI")
        if not walk and (cls not in SURFACE or not (layer.startswith("STREETS") or layer.startswith("PARKS"))):
            continue
        g = r.get("line") or {}
        if g.get("type") != "LineString" or len(g.get("coordinates") or []) < 2:
            continue
        a, b = str(r.get("f_node_cnn") or "").split(".")[0], str(r.get("t_node_cnn") or "").split(".")[0]
        if not a or not b:
            continue
        blocks.append((str(r["cnn"]).split(".")[0], r, cls, layer, a, b, g["coordinates"]))
    blocks.sort(key=lambda x: int(x[0]))
    if len({b[0] for b in blocks}) != len(blocks):
        raise SystemExit("prepare: duplicate CNNs among the kept blocks")
    missing = car_free - {b[0] for b in blocks}
    if missing:
        raise SystemExit("prepare: car-free.json names CNNs the centerlines no longer keep: %s" % sorted(missing))

    node_ix, node_xy = {}, []
    for _, _, _, _, a, b, co in blocks:
        for n, pt in ((a, co[0]), (b, co[-1])):
            if n not in node_ix:
                node_ix[n] = len(node_xy)
                node_xy.append(pt)

    cols = {k: [] for k in ("cnn", "name", "cls", "role", "why", "today", "lanes", "dir", "mph", "plan", "muni", "a", "b", "ft", "rated")}
    runs = []
    for cnn, r, cls, layer, a, b, co in blocks:
        p = plan.get(cnn, "")
        tunnel = (r.get("streetname") or "").endswith(" TUNL")
        if cnn in car_free:
            role, why = default_role("5", layer, p)
            why = "carfree"
        else:
            role, why = default_role("3" if tunnel else cls, layer, p)
        if tunnel and why == "art":
            why = "tunnel"
        two_way = (r.get("oneway") or "B") == "B"
        per = lane.get(cnn) or 1
        mph = speed.get(cnn, 25)
        total_lanes = per * 2 if two_way else per
        rated = cnn in lts
        if rated:
            t = lts[cnn]
        else:
            t = mixed(mph, total_lanes, per, cls == "5")
        if cnn in aa:
            t = 1
        ft = sum(haversine_ft(co[i], co[i + 1]) for i in range(len(co) - 1))
        cols["cnn"].append(cnn)
        cols["name"].append(r.get("streetname") or "")
        cols["cls"].append(int(cls))
        cols["role"].append(ROLES.index(role))
        cols["why"].append(why)
        cols["today"].append(t)
        cols["lanes"].append(total_lanes)
        cols["dir"].append(per)
        cols["mph"].append(mph)
        cols["plan"].append(PLAN_CODE.get(p, ""))
        cols["muni"].append(1 if cnn in muni else 0)
        cols["a"].append(node_ix[a])
        cols["b"].append(node_ix[b])
        cols["ft"].append(round(ft))
        cols["rated"].append(1 if rated else 0)
        runs.append(co)

    # Blocks that meet a freeway or a ramp at a corner keep their through role: drivers need them to reach the ramp.
    ramp_nodes = set()
    for r in rows:
        if (r.get("classcode") or "") in ("1", "6") or "RAMP" in (r.get("streetname") or "").upper():
            for k in ("f_node_cnn", "t_node_cnn"):
                n = str(r.get(k) or "").split(".")[0]
                if n in node_ix:
                    ramp_nodes.add(node_ix[n])
    thinned = thin_parallel(cols, runs, ramp_nodes)

    # The nodes any ridden block touches, gridded for the nearest-corner search below.
    ridden = set()
    for i in range(len(cols["cnn"])):
        if cols["role"][i] != ROLES.index("walk"):
            ridden.add(cols["a"][i])
            ridden.add(cols["b"][i])
    grid = collections.defaultdict(list)
    CELL = 0.004
    for n in sorted(ridden):
        x, y = node_xy[n]
        grid[(int(x / CELL), int(y / CELL))].append(n)
    cb = json.load(open(BLOCKS, encoding="utf-8"))
    pairs, lodes_total, work_jobs = read_lodes(args.lodes)
    # Each block group meets the network at one corner for homes and one for jobs: the corner nearest its
    # residents' centre (Census 2020 block populations) and the one nearest its jobs' centre (LODES work blocks).
    centre = {"home": collections.defaultdict(lambda: [0.0, 0.0, 0.0]), "work": collections.defaultdict(lambda: [0.0, 0.0, 0.0])}
    for rec in cb["records"]:
        g = rec["geoid"][:12]
        for side, w in (("home", rec["pop"]), ("work", work_jobs.get(rec["geoid"], 0))):
            c = centre[side][g]
            c[0] += w * rec["lon"]; c[1] += w * rec["lat"]; c[2] += w
    def nearest(pt):
        gx, gy = int(pt[0] / CELL), int(pt[1] / CELL)
        best, bd, found_at = None, 1e18, None
        for rad in range(0, 12):
            for dx in range(-rad, rad + 1):
                for dy in range(-rad, rad + 1):
                    if max(abs(dx), abs(dy)) != rad:
                        continue
                    for n in grid.get((gx + dx, gy + dy), ()):
                        d = haversine_ft(pt, node_xy[n])
                        if d < bd:
                            best, bd = n, d
            # One ring past the first hit, so a nearer node just over a cell edge is not missed.
            if best is not None and found_at is None:
                found_at = rad
            elif found_at is not None:
                break
        return best, bd
    access = {"home": {}, "work": {}}
    far = 0
    for side in ("home", "work"):
        for g, (x, y, w) in centre[side].items():
            if w <= 0:
                continue
            n, d = nearest((x / w, y / w))
            if n is not None:
                access[side][g] = n
                far += d > 1000

    bgs = sorted({h for h, _ in pairs} | {w for _, w in pairs})
    bgs = [g for g in bgs if g in access["home"] or g in access["work"]]
    bix = {g: i for i, g in enumerate(bgs)}
    lodes_missing = 0
    by_origin = collections.defaultdict(list)
    for (h, w), n in sorted(pairs.items()):
        if h not in access["home"] or w not in access["work"]:
            lodes_missing += n
        elif h != w:
            by_origin[bix[h]].append([bix[w], n])

    meta = {
        "centerlines": "[DataSF 3psu-pn9h — queried %s]" % cl_read,
        "speed": "[DataSF 3t7b-gebn — queried %s]" % speed_read,
        "lanes": "[SFMTA MTA.CTA_trafficlanes — queried %s]" % lane_read,
        "bci": "[SFMTA Bike Comfort Index 2023 draft — queried %s]" % bci_read,
        "bikeways": "extended bikeway data, %s" % aa_year,
        "plan": "Biking and Rolling Plan, March 2025, North Star map traced to CNNs",
        "data_read": max(cl_read, bci_read, lane_read, speed_read),
    }
    streets = {"about": "Street Roles Map blocks, by tools/street-roles/street-roles.py. Columns are parallel lists; "
                        "role indexes roles; a and b index the network's nodes.",
               "roles": list(ROLES), "rules": ROLE_RULES, "plan_codes": {v: k for k, v in PLAN_CODE.items()},
               "nodes": len(node_xy), "meta": meta, "parallel": thinned, "blocks": cols, "lines": encode_runs(runs)}
    commutes = {"about": "SF residents who work in SF, LEHD LODES 8 OD 2023 (S000), by home and work 2020 block "
                         "group. home[g] and work[g]: the network node a block group's homes and jobs meet "
                         "(null where it has none). pairs[o]: [work bg, commuters, shortest feet on every street "
                         "from o's home node to the work bg's work node] (feet added by route).",
                "lodes": {"file": "ca_od_main_JT00_2023.csv.gz", "sf_to_sf_jobs": lodes_total,
                          "jobs_in_unplaced_block_groups": lodes_missing},
                "bg": bgs, "home": [access["home"].get(g) for g in bgs], "work": [access["work"].get(g) for g in bgs],
                "pairs": [by_origin.get(i, []) for i in range(len(bgs))]}
    os.makedirs(SITE_DATA, exist_ok=True)
    stable.write_json(STREETS, streets, separators=(",", ":"))
    stable.write_json(COMMUTES, commutes, separators=(",", ":"))
    print("prepare: %d blocks, %d nodes, %d block groups, %d SF-to-SF commuters (%d in unplaced block groups), "
          "%d block group centres over 1,000 ft from a corner" % (len(cols["cnn"]), len(node_xy), len(bgs), lodes_total,
                                                                    lodes_missing, far))
    check()


# ---- route --------------------------------------------------------------------------------------------------------

def adjacency(streets, keep):
    n = streets["nodes"]
    B = streets["blocks"]
    adj = [[] for _ in range(n)]
    for i in range(len(B["cnn"])):
        if keep(i):
            a, b, w = B["a"][i], B["b"][i], max(1, B["ft"][i])
            adj[a].append((b, w))
            adj[b].append((a, w))
    return adj


def dijkstra(adj, sources, limit):
    dist = {}
    h = [(0, s) for s in sources]
    heapq.heapify(h)
    while h:
        d, u = heapq.heappop(h)
        if u in dist:
            continue
        dist[u] = d
        if d > limit:
            break
        for v, w in adj[u]:
            if v not in dist:
                heapq.heappush(h, (d + w, v))
    return dist


def block_adjacency(streets, keep):
    """Like adjacency, with the block index on each edge, so a shortest-path tree can name the blocks it uses."""
    B = streets["blocks"]
    adj = [[] for _ in range(streets["nodes"])]
    for i in range(len(B["cnn"])):
        if keep(i):
            a, b, w = B["a"][i], B["b"][i], max(1, B["ft"][i])
            adj[a].append((b, w, i))
            adj[b].append((a, w, i))
    return adj


def trip_use(streets, commutes, keep, lo, hi):
    """Commuters whose shortest route (on the blocks keep admits) runs along each block, for commute pairs with that
    route lo to hi feet long. Ties go to the first edge found, so a rerun gives the same tree. Returns (use, commuters
    counted, their commuters times route feet), and the last must equal the sum of use times block feet."""
    B = streets["blocks"]
    use = [0] * len(B["cnn"])
    counted = mass = 0
    adj = block_adjacency(streets, keep)
    for o, row in enumerate(commutes["pairs"]):
        if not row:
            continue
        dist, via, order = {}, {}, []
        h = [(0, commutes["home"][o], -1)]
        while h:
            d, u, e = heapq.heappop(h)
            if u in dist:
                continue
            dist[u] = d
            via[u] = e
            order.append(u)
            if d > hi:
                break
            for v, w, i in adj[u]:
                if v not in dist:
                    heapq.heappush(h, (d + w, v, i))
        load = collections.Counter()
        for wbg, n, _ in row:
            t = commutes["work"][wbg]
            if t in dist and lo <= dist[t] <= hi:
                load[t] += n
                counted += n
                mass += n * dist[t]
        for u in reversed(order):
            if load[u] and via[u] >= 0:
                i = via[u]
                use[i] += load[u]
                load[B["a"][i] if B["b"][i] == u else B["b"][i]] += load[u]
    return use, counted, mass


def low_share(streets, use, stress):
    """Share of the commuter-feet in use that lie on blocks of stress LOW or less (None: not low)."""
    B = streets["blocks"]
    tot = low = 0
    for i, u in enumerate(use):
        if u:
            f = u * B["ft"][i]
            tot += f
            if stress[i] is not None and stress[i] <= LOW:
                low += f
    return round(low / tot, 4) if tot else 0


def through_reach(streets, through):
    """Share of the other ridden street miles (local and bike) more than a quarter mile along the street network from
    a block through(i) admits."""
    B = streets["blocks"]
    roles = [ROLES[r] for r in B["role"]]
    adj = adjacency(streets, lambda i: roles[i] != "walk")
    src = sorted({n for i in range(len(roles)) if through(i) for n in (B["a"][i], B["b"][i])})
    dist = dijkstra(adj, src, float("inf"))
    tot = far = 0
    for i, r in enumerate(roles):
        if r != "walk" and not through(i):
            tot += B["ft"][i]
            if min(dist.get(B["a"][i], 1e12), dist.get(B["b"][i], 1e12)) > MILE / 4:
                far += B["ft"][i]
    return round(far / tot, 4)


def figure(streets, commutes, stress):
    """(commuters connected at LOW, commuters in the window) for a list of block stress values (None: not ridden)."""
    adj = adjacency(streets, lambda i: stress[i] is not None and stress[i] <= LOW)
    conn = tot = 0
    for o, row in enumerate(commutes["pairs"]):
        if not any(r[2] is not None and TRIP_MIN_FT <= r[2] <= TRIP_MAX_FT for r in row):
            continue
        dist = dijkstra(adj, [commutes["home"][o]], TRIP_MAX_FT * DETOUR_RATIO + DETOUR_FT)
        for d, n, l4 in row:
            if l4 is None or not (TRIP_MIN_FT <= l4 <= TRIP_MAX_FT):
                continue
            tot += n
            lk = dist.get(commutes["work"][d])
            if lk is not None and (lk < DETOUR_RATIO * l4 or lk - l4 < DETOUR_FT):
                conn += n
    return conn, tot


def route(args):
    streets = json.load(open(STREETS, encoding="utf-8"))
    commutes = json.load(open(COMMUTES, encoding="utf-8"))
    B = streets["blocks"]
    walk = ROLES.index("walk")
    all_adj = adjacency(streets, lambda i: B["role"][i] != walk)
    for o, row in enumerate(commutes["pairs"]):
        dist = dijkstra(all_adj, [commutes["home"][o]], TRIP_MAX_FT * 2) if row else {}
        for r in row:
            l4 = dist.get(commutes["work"][r[0]])
            r[2:] = [None if l4 is None else int(round(l4))]
    # Commuters along each block on their shortest route: bike trips in the commute window on rideable blocks,
    # walking trips up to WALK_MAX_FT on every block, stairways and paths included.
    # Walking pairs are between different block groups only, so jobs in the home block group, the shortest walks,
    # aren't counted.
    tree = {"bike": trip_use(streets, commutes, lambda i: B["role"][i] != walk, TRIP_MIN_FT, TRIP_MAX_FT),
            "walk": trip_use(streets, commutes, lambda i: True, 0, WALK_MAX_FT)}
    for k, (use, counted, mass) in tree.items():
        on_blocks = sum(u * max(1, f) for u, f in zip(use, B["ft"]))
        if abs(on_blocks - mass) > 1e-6 * max(1, mass):
            raise SystemExit("route: %s trip use holds %d commuter-feet, the routes %d" % (k, on_blocks, mass))
    commutes["use"] = {"bike": tree["bike"][0], "walk": tree["walk"][0], "walk_max_ft": WALK_MAX_FT,
                       "bike_commuters": tree["bike"][1], "walk_commuters": tree["walk"][1]}
    stable.write_json(COMMUTES, commutes, separators=(",", ":"))

    n = len(B["cnn"])
    today = [None if B["role"][i] == walk else B["today"][i] for i in range(n)]
    net = [stress_with(ROLES[B["role"][i]], {"t": B["today"][i], "l": B["lanes"][i], "d": B["dir"][i], "s": B["mph"][i],
                                             "p": B["plan"][i], "m": B["muni"][i]}) for i in range(n)]
    c0, tot = figure(streets, commutes, today)
    c1, tot1 = figure(streets, commutes, net)
    assert tot == tot1
    miles = collections.Counter()
    for i in range(n):
        miles[ROLES[B["role"][i]]] += B["ft"][i] / MILE
    stress_miles = {"today": collections.Counter(), "network": collections.Counter()}
    for i in range(n):
        if today[i] is not None:
            stress_miles["today"][str(today[i])] += B["ft"][i] / MILE
            stress_miles["network"][str(net[i])] += B["ft"][i] / MILE
    why = collections.Counter()
    for i in range(n):
        why[B["why"][i]] += B["ft"][i] / MILE
    def bk(i):
        return {"t": B["today"][i], "l": B["lanes"][i], "d": B["dir"][i], "s": B["mph"][i], "p": B["plan"][i],
                "m": B["muni"][i]}
    role_of = [ROLES[r] for r in B["role"]]
    walk_today = [walk_stress(role_of[i], bk(i), False) for i in range(n)]
    walk_net = [walk_stress(role_of[i], bk(i), True) for i in range(n)]
    # Much of the gain rests on the local-filter assumption, so the build also reports the network without it: local
    # streets keep today's rating.
    bike_nf = [today[i] if role_of[i] == "local" else net[i] for i in range(n)]
    walk_nf = [walk_today[i] if role_of[i] == "local" else walk_net[i] for i in range(n)]
    ub, uw = commutes["use"]["bike"], commutes["use"]["walk"]
    trips = {
        "bike": {"today": low_share(streets, ub, today), "network": low_share(streets, ub, net),
                 "network_without_filters": low_share(streets, ub, bike_nf), "commuters": commutes["use"]["bike_commuters"]},
        "walk": {"today": low_share(streets, uw, walk_today), "network": low_share(streets, uw, walk_net),
                 "network_without_filters": low_share(streets, uw, walk_nf), "commuters": commutes["use"]["walk_commuters"]},
    }
    through_names = len({B["name"][i] for i in range(n) if ROLES[B["role"][i]] == "through"})
    summary = {
        "about": "Street Roles Map default figures, by tools/street-roles/street-roles.py route.",
        "data_read": streets["meta"]["data_read"],
        "commuters_in_window": tot,
        "bike_max_mi": round(TRIP_MAX_FT / MILE, 2),
        "walk_max_mi": round(WALK_MAX_FT / MILE, 2),
        "connected_today": c0, "connected_network": c1,
        "share_today": round(c0 / tot, 4), "share_network": round(c1 / tot, 4),
        "sf_to_sf_jobs": commutes["lodes"]["sf_to_sf_jobs"],
        "miles_by_role": {k: round(miles[k], 1) for k in ROLES},
        "miles_by_rule": {k: round(why[k], 1) for k in sorted(why)},
        "miles_by_stress": {k: {s: round(v[s], 1) for s in sorted(v)} for k, v in stress_miles.items()},
        "trip_low_share": trips,
        "through_streets": through_names,
        "local_far_from_through": through_reach(streets, lambda i: ROLES[B["role"][i]] == "through"),
        "local_far_arterials_only": through_reach(streets, lambda i: ROLES[B["role"][i]] == "through" and B["cls"][i] in (2, 3)),
        "walk_blocks": sum(1 for r in B["role"] if r == walk),
        "blocks": n,
        "unrated_blocks": n - sum(B["rated"]),
    }
    os.makedirs(OUT, exist_ok=True)
    stable.write_json(SUMMARY, summary, indent=1)
    print(json.dumps(summary, indent=1))
    check()


# ---- checks -------------------------------------------------------------------------------------------------------

def check():
    """Row counts, required fields, key uniqueness and joins. Raises on a failure, so a bad build stops here."""
    s = json.load(open(STREETS, encoding="utf-8"))
    c = json.load(open(COMMUTES, encoding="utf-8"))
    B = s["blocks"]
    n = len(B["cnn"])
    fails = []
    if n < 14000:
        fails.append("only %d blocks, below the floor of 14,000" % n)
    for k, v in B.items():
        if len(v) != n:
            fails.append("column %s has %d rows, not %d" % (k, len(v), n))
    if len(set(B["cnn"])) != n:
        fails.append("CNNs are not unique")
    if any(t not in (1, 2, 3, 4) for t in B["today"]):
        fails.append("a block's stress today is outside 1 to 4")
    if any(not (0 <= a < s["nodes"]) for a in B["a"] + B["b"]):
        fails.append("a block names a node outside the node list")
    if sum(s["lines"]["n"]) < 2 * n or len(s["lines"]["n"]) != n:
        fails.append("geometry runs don't match the blocks")
    joins = {"plan": sum(1 for v in B["plan"] if v), "muni": sum(B["muni"])}
    if joins["plan"] < 2800 or joins["muni"] < 4000:
        fails.append("too few blocks joined the plan network (%d) or the Muni streets (%d)" % (joins["plan"], joins["muni"]))
    if any(v < 1 for v in B["dir"]) or any(not (5 <= v <= 65) for v in B["mph"]):
        fails.append("a block's lanes a direction or speed limit is out of range")
    rated = sum(B["rated"]) / n
    if rated < 0.9:
        fails.append("only %.0f%% of blocks have a Bike Comfort Index rating" % (100 * rated))
    if len(c["bg"]) < 500 or len(c["bg"]) != len(c["home"]) or len(c["bg"]) != len(c["work"]) or len(c["bg"]) != len(c["pairs"]):
        fails.append("block group lists disagree or are short (%d)" % len(c["bg"]))
    placed = c["lodes"]["sf_to_sf_jobs"] - c["lodes"]["jobs_in_unplaced_block_groups"]
    paired = sum(r[1] for row in c["pairs"] for r in row)
    if c["lodes"]["sf_to_sf_jobs"] < 200000:
        fails.append("only %d SF-to-SF commuters in LODES" % c["lodes"]["sf_to_sf_jobs"])
    if paired > placed:
        fails.append("pairs hold more commuters (%d) than LODES placed (%d)" % (paired, placed))
    use = c.get("use")
    if use is not None:
        for k in ("bike", "walk"):
            if len(use[k]) != n or any(u < 0 for u in use[k]) or sum(1 for u in use[k] if u) < 2000:
                fails.append("trip use for %s doesn't cover the blocks" % k)
    if os.path.exists(SUMMARY):
        m = json.load(open(SUMMARY, encoding="utf-8"))
        for k, v in (m.get("trip_low_share") or {}).items():
            if not (0.2 <= v["today"] <= v["network_without_filters"] <= v["network"] <= 0.95):
                fails.append("%s trip low-stress shares out of order or outside 20%% to 95%%: today %s, without filters %s, "
                             "network %s" % (k, v["today"], v["network_without_filters"], v["network"]))
            if v["commuters"] < (150000 if k == "bike" else 20000):
                fails.append("only %d commuters in the %s trip share" % (v["commuters"], k))
        if m["commuters_in_window"] < 150000:
            fails.append("only %d commuters in the half-mile to 30-minute window" % m["commuters_in_window"])
        if not (0 < m["connected_today"] <= m["connected_network"] <= m["commuters_in_window"] <= placed):
            fails.append("figures out of order: today %d, network %d, window %d, placed %d" % (
                m["connected_today"], m["connected_network"], m["commuters_in_window"], placed))
    if fails:
        raise SystemExit("street-roles check failed:\n  " + "\n  ".join(fails))
    print("street-roles check: %d blocks, %d block groups, %d commuters paired, all checks pass" % (n, len(c["bg"]), paired))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("prepare")
    p.add_argument("--lodes", required=True, help="ca_od_main_JT00_2023.csv.gz")
    sub.add_parser("route")
    sub.add_parser("check")
    a = ap.parse_args()
    {"prepare": prepare, "route": route, "check": lambda _a: check()}[a.cmd](a)


if __name__ == "__main__":
    main()
