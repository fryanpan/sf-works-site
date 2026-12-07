#!/usr/bin/env python3
"""Who has crowded commutes: for each Analysis Neighborhood and supervisor district, the people who rely on transit for their commute and the share of them whose rush-hour commute has a leg at standing room or fuller, AM and PM peak. Writes site/data/muni-crowded-commutes.json, which the Muni dashboard's "Who has crowded commutes" map and the Muni planner's crowded-commute figure read.

    python3 tools/muni/crowded-commutes.py --legs <convenience map build>/muni-legs.json --routes <same>/routes.json \
        --high-schools <same>/high-schools.json
    python3 tools/muni/crowded-commutes.py --check     # the checks on the file on disk

Light; runs on the Mac. The two inputs are the convenience map build's (tools/travel/convenience-map.py, on a VM, not
tracked): routes.json for every LODES 2023 SF-to-SF commute pair between block groups (home, work, commuters), and
muni-legs.json for the routed itinerary of each pair where Muni can compete with the car (R5, departing 8:00 to 8:59 AM
on a weekday, each leg [mode, GTFS route, coordinates, boarding clock, minutes, wait]).

WHO RELIES ON TRANSIT  A home tract's commuters (its block groups' LODES SF-to-SF pairs, the planner's own count, so the
  planner's people reproduce) times the tract's share of workers who get to work by public transit (ACS 2020-24
  B08301_010 over _001, site/data/neighborhood-travel.json mode_transit). [inference — mine] A tract's share stands for
  each of its SF-to-SF commutes.
EACH COMMUTE'S LEGS  The convenience map's routed itinerary (the morning trip, home to work). The evening trip is the
  same lines ridden the other way: [inference — mine] a rider takes the morning's lines home; the convenience map has
  no work-to-home itinerary, since its PM period routes home to work at 5 PM.
CROWDING ON A LEG  The Muni dashboard's "Crowded routes during rush hours" map's data, site/data/muni-peak.json: per
  line, direction and stop-to-stop stretch, the share of 511 occupancy reads at standing room only or fuller in
  SFMTA's AM (6 to 9) and PM (4 to 7) weekday peaks. A bus leg rides the stretches of its line whose middle lies within
  MATCH_FT of the leg's path and which point the way the leg runs (the opposite way in the evening; REVERSE_FT when
  the way home runs on another street of a one-way pair). The leg's chance of standing room or fuller is its most
  crowded stretch's share. Light rail, the F and the cable cars send no occupancy, so their legs have no figure, and
  a bus line with no stretch in the file (the 35, 36, 37, 52, 66, 67 and the expresses, too few reads) has none.
A COMMUTE IS CROWDED  with chance 1 - product(1 - leg chance) over its legs with a figure, independent legs
  [inference — mine]. A tract's crowded share is that chance averaged over its routed commutes with a Muni ride,
  weighted by commuters; a tract with none takes its neighborhood's. An area's crowded count is its tracts' transit
  commuters times their shares, summed.
AREAS  A block group's neighborhood and district are the planner's (out/muni-area-scenarios/inputs.json,
  area-scenario-prep.py: the area holding most of its 2020 residents). A bubble sits at its neighborhood's residents'
  centre (2020 blocks' Muni origin points, weighted by residents).

SCHOOL TRIPS AT THE BELL  The same map's "School bell" views (bell_am, bell_pm) count SFUSD high schoolers' trips to
  school instead of commutes. Who: each SF zip's 9-12 students at each SFUSD high school (high-schools.json, the
  convenience map build's, from SFUSD's Public Data Dashboard 2025-26; zips under five students at a school are
  suppressed there), spread over the zip's blocks by their residents aged 15 to 17 (Census 2020 DHC P12,
  data/extract/census-dhc/p12-blocks.json) [inference — mine]. Their legs: muni-legs.json's "high" itineraries, the
  block's fastest Muni trip to that school leaving 8:00 to 8:59 AM, routed only where Muni is within twice the drive
  (the build's cut). Only students with such a routed trip that rides Muni are counted (`students`); the others walk,
  are driven or have no Muni trip worth taking, and are left out [inference — mine]. Crowding on a leg: the
  crowding map's stretch shares in SFUSD's school bell windows on school days (muni-peak.json columns 10 and 11;
  school_bells.py has the windows), morning on the way there and afternoon on the way back, the same matching and the
  same 1 - product rule as a commute. The readings count everyone on board, so nothing here says the riders on a
  crowded bus are students.

MINUTES A DAY (min, smin)  Per rider, the morning trip and the same legs home: crowded bus minutes, bus minutes,
  excess wait minutes and transit ride minutes. A bus leg's minutes are split over the stretches it matched by their
  length, each piece times that stretch's share at standing room or fuller in the period (a matched stretch with no
  share, and every rail, F and cable car minute, counts as uncrowded, since they send no readings). Each boarding's
  excess wait is its line's in the boarding hour (data/muni-ewt/summary/heat_line_hour.csv, the Muni dashboard's TfL
  excess wait by line and hour over the last 12 months, weekdays), an hour either side when that hour has none, none
  for the lines muni-peak.json names untracked; the morning boards at its own clock, the ride home at
  COMMUTE_BACK_HOUR (SCHOOL_BACK_HOUR for school trips). ecover and secover: the share of boardings with a figure.
  Averaged per tract over its routed commutes as the shares are, then times its riders.
PER DISTRICT  dest: its riders' work neighborhoods (every LODES pair times its home tract's transit share, so they
  sum to its riders); lines: the KEY_LINES lines carrying most of its routed commutes' morning ride minutes, each
  with its share.

Checks (a failure exits 1 and writes nothing): the neighborhoods' and districts' commuters equal the planner's people
(site/data/muni-area-planner/budget.json) within ROUND; districts' and neighborhoods' riders each sum to the city's;
shares in 0..1; each area's cover (its riders' AM bus ride minutes with a crowding figure; the page greys an area
under the page's own floor) in 0..1; at least MIN_COVER of AM bus ride minutes matched to a stretch with a figure; crowded minutes within bus minutes within
ride minutes, excess wait 0 to MAX_EWT_DAY a day, ecover in 0..1 and citywide at least MIN_COVER; each district's
destinations summing to its riders and its key lines' shares to at most 1. Idempotent: no run
date, rounded, keys sorted.
"""
import argparse
import collections
import csv
import json
import math
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
SITE = ROOT / "site" / "data"
OUT = SITE / "muni-crowded-commutes.json"
PEAK = SITE / "muni-peak.json"
NT = SITE / "neighborhood-travel.json"
COMMUTES = SITE / "street-roles" / "commutes.json"
BUDGET = SITE / "muni-area-planner" / "budget.json"
INPUTS = ROOT / "out" / "muni-area-scenarios" / "inputs.json"
MATCH_FT = 130
REVERSE_FT = 800
MIN_COVER = 0.6
MAX_EWT_DAY = 30                         # excess wait minutes a day per rider past this is a broken join
ROUND = 2
FT_LAT = 364000.0                         # feet per degree of latitude
FT_LON = FT_LAT * math.cos(math.radians(37.76))
PEAKS = {"am": 8, "pm": 9}                # muni-peak.json stretch row columns: AM and PM crowded share
BELLS = {"bell_am": 10, "bell_pm": 11}    # and SFUSD's school bell windows, morning and afternoon
COLS = {**PEAKS, **BELLS}
BACK = {"pm", "bell_pm"}                  # the ride home: the morning's path ridden the other way
P12 = ROOT / "data" / "extract" / "census-dhc" / "p12-blocks.json"
EWT_FILE = ROOT / "data" / "muni-ewt" / "summary" / "heat_line_hour.csv"
COMMUTE_BACK_HOUR = 17                    # the ride home boards at 5 PM, the convenience map's PM period
SCHOOL_BACK_HOUR = 16                     # the ride home from school boards in the afternoon bell window (3:35 to 4:45)
KEY_LINES = 8                             # each district's lines by its transit commuters' morning ride minutes


def read(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def xy(lon, lat):
    return lon * FT_LON, lat * FT_LAT


def decode(f):
    out, x, y = [], 0, 0
    for i in range(0, len(f), 2):
        x += f[i]
        y += f[i + 1]
        out.append((x / 1e5, y / 1e5))
    return out


def stretches():
    """{route: [(mid x, y, unit dx, dy, {period: share or None}, length in feet)]} from muni-peak.json."""
    D = read(PEAK)
    out = collections.defaultdict(list)
    for r in D["seg"]:
        co = [xy(*p) for p in decode(r[5])]
        if len(co) < 2:
            continue
        L = [math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(co, co[1:])]
        tot = sum(L)
        if tot <= 0:
            continue
        half, acc, mid = tot / 2, 0.0, co[0]
        for (a, b), l in zip(zip(co, co[1:]), L):
            if acc + l >= half and l > 0:
                t = (half - acc) / l
                mid = (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))
                break
            acc += l
        dx, dy = co[-1][0] - co[0][0], co[-1][1] - co[0][1]
        n = math.hypot(dx, dy) or 1.0
        out[D["lines"][r[0]].split(" ")[0]].append((mid[0], mid[1], dx / n, dy / n,
                                                    {p: (r[c] if c < len(r) else None) for p, c in COLS.items()}, tot))
    return out, D


def near(pt, path):
    """(feet from pt to the polyline path, unit direction of the nearest piece)."""
    best, bd = None, (0.0, 0.0)
    for a, b in zip(path, path[1:]):
        vx, vy = b[0] - a[0], b[1] - a[1]
        L2 = vx * vx + vy * vy
        t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((pt[0] - a[0]) * vx + (pt[1] - a[1]) * vy) / L2))
        d = math.hypot(pt[0] - a[0] - t * vx, pt[1] - a[1] - t * vy)
        if best is None or d < best:
            n = math.sqrt(L2) or 1.0
            best, bd = d, (vx / n, vy / n)
    return best, bd


def leg_match(S, route, coords, peak, back):
    """(the leg's chance of standing room or fuller in the peak, its most crowded stretch's share, or None with no
    figure; the crowded fraction of its minutes). back: the evening ride, the morning's path ridden the other way.
    The crowded fraction splits the leg's minutes over the stretches it matched by their length, each piece times its
    stretch's share; a matched stretch with no share counts as uncrowded."""
    path = [xy(coords[i], coords[i + 1]) for i in range(0, len(coords) - 1, 2)]
    if len(path) < 2 or route not in S:
        return None, 0.0
    for limit in ((MATCH_FT, REVERSE_FT) if back else (MATCH_FT,)):
        hits = []
        for s in S[route]:
            d, (ux, uy) = near((s[0], s[1]), path)
            if d > limit:
                continue
            dot = ux * s[2] + uy * s[3]
            if (dot < -0.5) if back else (dot > 0.5):
                hits.append((s[4][peak], s[5]))
        if hits:
            vals = [v for v, _ in hits if v is not None]
            tot = sum(ln for _, ln in hits) or 1.0
            return (max(vals) if vals else None), sum(v * ln for v, ln in hits if v is not None) / tot
    return None, 0.0


def leg_share(S, route, coords, peak, back):
    """The leg's chance of standing room or fuller in the peak (its most crowded stretch's share), or None."""
    return leg_match(S, route, coords, peak, back)[0]


def ewt_table():
    """{(GTFS route, hour): excess wait in minutes}, weekdays over the last 12 months (heat_line_hour.csv, the Muni
    dashboard's TfL excess wait by line and hour), less the lines muni-peak.json names as untracked."""
    skip = set(read(PEAK)["ewt"].get("untracked", []))
    out = {}
    with open(EWT_FILE, encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["per"] == "last12" and r["ewt"] not in ("", None) and r["route"] not in skip:
                out[(r["route"], int(r["hr"]))] = float(r["ewt"])
    return out


def ewt_at(E, route, hr):
    """A boarding's excess wait: its line's in the boarding hour, else an hour either side (muni-actual-waits.py
    NEAREST_HOURS), else None."""
    for dh in (0, 1, -1):
        v = E.get((route, hr + dh))
        if v is not None:
            return v
    return None


def ewt_months():
    """The excess wait table's last 12 months, "YYYY-MM..YYYY-MM" (periods.txt beside it)."""
    for ln in (EWT_FILE.parent / "periods.txt").read_text(encoding="utf-8").split("\n"):
        if ln.startswith("last12 "):
            return ln.split(" ", 1)[1].strip()
    return None


def hour(clock, default):
    return int(clock[:2]) if clock else default


# Minutes a rider spends, AM plus PM: [crowded bus minutes, bus minutes, excess wait minutes, transit ride minutes,
# boardings, boardings with an excess wait figure]
NM = 6


def minutes(rides, mlm, E, peaks, back_hour):
    """One trip's NM minutes over its rides, out (the morning legs, boarding at their own clock) and back (the same
    legs reversed, boarding at back_hour). peaks: the (out, back) crowding columns."""
    m = [0.0] * NM
    for p in peaks:
        for lg in rides:
            mode, route, coords, mins = lg[0], lg[1], lg[2], lg[4]
            m[3] += mins
            m[4] += 1
            e = ewt_at(E, route, back_hour if p in BACK else hour(lg[3], 8))
            if e is not None:
                m[2] += e
                m[5] += 1
            if mode == "BUS":
                m[1] += mins
                m[0] += mins * mlm(route, coords, p)[1]
    return m


def school(S, L, HS, bg_area, mlm, E):
    """Per neighborhood and district, and the city: [students with a routed Muni trip to school, and per bell window
    the expected number of them whose trip rides a bus at standing room or fuller, AM bus minutes, those with a
    figure, then the NM minutes], plus coverage counts."""
    kids = {r["geoid"]: r["a15_17"] for r in read(P12)["records"]}
    zw = collections.Counter()
    for g, z in zip(HS["geoid"], HS["block_zip"]):
        if z:
            zw[z] += kids.get(g, 0)
    W = 5 + NM
    acc = {"hood": collections.defaultdict(lambda: [0.0] * W), "district": collections.defaultdict(lambda: [0.0] * W),
           "city": [0.0] * W}
    cov = collections.Counter()
    for b, (g, z) in enumerate(zip(HS["geoid"], HS["block_zip"])):
        if not z or not zw[z]:
            continue
        for j, n in HS["zips"].get(z, []):
            w = n * kids.get(g, 0) / zw[z]
            if not w:
                continue
            cov["placed"] += w
            it = L["high"].get("%d|%d" % (b, j))
            rides = [lg for lg in it["legs"] if lg[0] != "WALK" and lg[1]] if it else []
            if not rides:
                continue
            row = [w] + [0.0] * (W - 1)
            for k, p in ((1, "bell_am"), (2, "bell_pm")):
                q = 1.0
                for lg in rides:
                    sh = mlm(lg[1], lg[2], p)[0] if lg[0] == "BUS" else None
                    if sh is not None:
                        q *= 1.0 - sh
                    if p == "bell_am" and lg[0] == "BUS":
                        row[3] += w * lg[4]
                        row[4] += w * lg[4] * (sh is not None)
                row[k] = w * (1.0 - q)
            for k, v in enumerate(minutes(rides, mlm, E, BELLS, SCHOOL_BACK_HOUR)):
                row[5 + k] = w * v
            h, d = bg_area.get(g[:12], ("?", None))
            for x in (acc["hood"][h], acc["district"][d], acc["city"]):
                for k in range(W):
                    x[k] += row[k]
    return acc, cov


def build(legs_path, routes_path, hs_path=None):
    S, P = stretches()
    E = ewt_table()
    NTD, C, R, L = read(NT), read(COMMUTES), read(routes_path), read(legs_path)
    hood_of = {g: NTD["hoods"][h] for g, h in zip(NTD["geoid"], NTD["hood"])}
    transit = dict(zip(NTD["geoid"], NTD["metrics"]["mode_transit"]))
    # each block group's neighborhood and district, the planner's (area-scenario-prep.py: the area holding most of its
    # 2020 residents), and each neighborhood's residents' centre for its bubble
    bg_area = {r[0]: (r[3], r[4]) for r in read(INPUTS)["bg"]}
    cen = collections.defaultdict(lambda: [0.0, 0.0, 0.0])
    for r in read(INPUTS)["blocks"]:
        if r[1]:
            c = cen[r[3]]
            lon = sum(q[0] for q in r[2]) / len(r[2])
            lat = sum(q[1] for q in r[2]) / len(r[2])
            c[0] += r[1] * lon
            c[1] += r[1] * lat
            c[2] += r[1]
    # commuters per home block group (the planner's people), and each routed commute's crowded chance per peak
    bg_n = collections.Counter()
    tract_w = collections.Counter()
    tract_bus, tract_fig = collections.Counter(), collections.Counter()   # AM bus ride minutes, and those with a figure
    tract_c = {p: collections.Counter() for p in PEAKS}
    tract_m = collections.defaultdict(lambda: [0.0] * NM)
    # per home district, its transit riders' work neighborhoods and the lines its routed commutes ride (AM minutes)
    dest = collections.defaultdict(collections.Counter)
    lines = collections.defaultdict(collections.Counter)
    cov = collections.Counter()
    memo = {}

    def mlm(route, coords, p):
        k = (route, tuple(coords), p)
        if k not in memo:
            memo[k] = leg_match(S, route, coords, p, p in BACK)
        return memo[k]

    for i, (o, w, n) in enumerate(R["work"]["pairs"]):
        g = C["bg"][o]
        bg_n[g] += n
        hd = bg_area.get(g, ("?", None))[1]
        rn = n * (transit.get(g[:11]) or 0.0)
        dest[hd][bg_area.get(C["bg"][w], ("?", None))[0]] += rn
        if C["home"][o] == C["work"][w]:   # same corner: counted, as the planner counts them, but no ride
            continue
        it = L["work"].get(str(i))
        if it is None:
            continue
        rides = [lg for lg in it["legs"] if lg[0] != "WALK" and lg[1]]
        if not rides:
            continue
        t = g[:11]
        tract_w[t] += n
        for lg in rides:
            lines[hd][lg[1]] += rn * lg[4]
        for k, v in enumerate(minutes(rides, mlm, E, PEAKS, COMMUTE_BACK_HOUR)):
            tract_m[t][k] += n * v
        for p in PEAKS:
            q = 1.0
            for lg in rides:
                mode, route, coords, mins = lg[0], lg[1], lg[2], lg[4]
                if p == "am":
                    cov["ride_min_" + mode] += n * mins
                s = mlm(route, coords, p)[0] if mode == "BUS" else None
                if s is not None:
                    q *= 1.0 - s
                    cov["%s_bus_min_figure" % p] += n * mins
                    if p == "am":
                        tract_fig[t] += n * mins
                elif mode == "BUS":
                    cov["%s_bus_min_none" % p] += n * mins
                if p == "am" and mode == "BUS":
                    tract_bus[t] += n * mins
            tract_c[p][t] += n * (1.0 - q)
    # tract shares; a tract with no routed commute takes its neighborhood's
    hood_w, hood_c = collections.Counter(), {p: collections.Counter() for p in PEAKS}
    hood_m = collections.defaultdict(lambda: [0.0] * NM)
    for t, wv in tract_w.items():
        h = hood_of.get(t)
        hood_w[h] += wv
        for p in PEAKS:
            hood_c[p][h] += tract_c[p][t]
        for k in range(NM):
            hood_m[h][k] += tract_m[t][k]

    def share(t, p):
        if tract_w[t]:
            return tract_c[p][t] / tract_w[t]
        h = hood_of.get(t)
        return hood_c[p][h] / hood_w[h] if hood_w[h] else 0.0

    def per(t):
        """A tract's NM minutes per routed commute; a tract with none takes its neighborhood's."""
        if tract_w[t]:
            return [v / tract_w[t] for v in tract_m[t]]
        h = hood_of.get(t)
        return [v / hood_w[h] for v in hood_m[h]] if hood_w[h] else [0.0] * NM

    def cover(t):
        return tract_fig[t] / tract_bus[t] if tract_bus[t] else 0.0

    W = 5 + NM
    acc = {"hood": collections.defaultdict(lambda: [0.0] * W),
           "district": collections.defaultdict(lambda: [0.0] * W), "city": [0.0] * W}
    for g, n in bg_n.items():
        t = g[:11]
        ts = transit.get(t)
        riders = n * (ts or 0.0)
        row = [n, riders, riders * share(t, "am"), riders * share(t, "pm"), riders * cover(t)] + [riders * v for v in per(t)]
        h, d = bg_area.get(g, ("?", None))
        if d is None:
            cov["bg_no_area"] += n
        for k in range(W):
            acc["hood"][h][k] += row[k]
            acc["district"][d][k] += row[k]
            acc["city"][k] += row[k]

    HS = read(hs_path) if hs_path else None
    sacc, scov = school(S, L, HS, bg_area, mlm, E) if HS else (None, collections.Counter())

    def mins(m, who):
        """[crowded bus minutes, bus minutes, excess wait minutes, transit ride minutes] a day per person, and the share
        of their boardings with an excess wait figure."""
        if not who:
            return None, None
        return [round(m[k] / who, 1) for k in range(4)], (round(m[5] / m[4], 2) if m[4] else None)

    def rec(a, sa=None):
        o = {"commuters": round(a[0]), "riders": round(a[1])}
        for k, p in ((2, "am"), (3, "pm")):
            o[p] = [round(a[k]), round(a[k] / a[1], 3) if a[1] else None]
        o["cover"] = round(a[4] / a[1], 2) if a[1] else None
        o["min"], o["ecover"] = mins(a[5:], a[1])
        if sa is not None:   # SFUSD high schoolers' trips to school, at the bell
            o["students"] = round(sa[0])
            for k, p in ((1, "bell_am"), (2, "bell_pm")):
                o[p] = [round(sa[k]), round(sa[k] / sa[0], 3) if sa[0] else None]
            o["scover"] = round(sa[4] / sa[3], 2) if sa[3] else None
            o["smin"], o["secover"] = mins(sa[5:], sa[0])
        return o

    sget = (lambda lv, k: sacc[lv].get(k, [0.0] * (5 + NM))) if sacc else (lambda lv, k: None)
    hoods = []
    for h in sorted(set(acc["hood"]) | (set(sacc["hood"]) if sacc else set())):
        c = cen[h]
        hoods.append(dict(rec(acc["hood"][h], sget("hood", h)), name=h, at=[round(c[0] / c[2], 5), round(c[1] / c[2], 5)] if c[2] else None))

    def drec(d):
        o = dict(rec(acc["district"][d], sget("district", d)), id=str(d))
        o["dest"] = sorted(([h, round(v)] for h, v in dest[d].items() if round(v) > 0), key=lambda x: (-x[1], x[0]))
        tot = sum(lines[d].values())
        o["lines"] = [[r, round(v / tot, 3)] for r, v in sorted(lines[d].items(), key=lambda x: (-x[1], x[0]))[:KEY_LINES]] if tot else []
        return o

    districts = [drec(d) for d in sorted((x for x in acc["district"] if x is not None), key=int)]
    bus_am = cov["am_bus_min_figure"] + cov["am_bus_min_none"]
    rides = sum(v for k, v in cov.items() if k.startswith("ride_min_"))
    return {
        "about": "Per Analysis Neighborhood and supervisor district: SF-to-SF commuters (LODES 2023, the Muni planner's "
                 "people), riders (those commuters times their home tract's ACS transit commute share), and per peak "
                 "[riders whose commute has a leg at standing room or fuller, their share of riders]; min: per rider "
                 "a day, AM and PM, [crowded bus minutes, bus minutes, excess wait minutes, transit ride minutes]; "
                 "ecover: the share of their boardings with an excess wait figure; per district, dest: its riders' "
                 "work neighborhoods [name, riders] and lines: the lines its commutes ride [GTFS route, share of "
                 "morning ride minutes]. tools/muni/crowded-commutes.py says how.",
        "ewt": {"months": ewt_months(), "back_hour": COMMUTE_BACK_HOUR, "school_back_hour": SCHOOL_BACK_HOUR},
        "crowd": P["crowd"], "read": P["read"], "departure": L["params"]["departure"],
        "gtfs_sha256": L["params"]["gtfs_sha256"], "acs": NTD["asof"]["acs"], "lodes": C["lodes"]["file"],
        "coverage": {"bus_minutes_with_figure_am": round(cov["am_bus_min_figure"] / bus_am, 3) if bus_am else None,
                     "bus_minutes_with_figure_pm": round(cov["pm_bus_min_figure"] / bus_am, 3) if bus_am else None,
                     "rail_share_of_ride_minutes": round((cov["ride_min_TRAM"] + cov["ride_min_CABLE_CAR"]) / rides, 3) if rides else None},
        "city": rec(acc["city"], sacc["city"] if sacc else None), "hoods": hoods, "districts": districts,
        **({"school": {"bell": P["bell"], "placed": round(scov["placed"]), "source": HS["source"],
                       "about": "students: SFUSD high schoolers (by home zip, 2025-26) whose fastest Muni trip to their "
                                "school, routed where Muni is within twice the drive, rides Muni; per bell window "
                                "[those whose trip rides a bus at standing room or fuller, their share]; scover: their "
                                "morning bus minutes with a crowding figure; smin and secover: as min and ecover, at the "
                                "bells."}} if sacc else {}),
    }


def checks(d):
    bad = []
    B = read(BUDGET)
    plan = {h["name"]: r[2] for h, r in zip(B["hoods"], B["trips"]["w"]["today"]["hood"])}
    for h in d["hoods"]:
        if abs(plan.get(h["name"], -99) - h["commuters"]) > ROUND:
            bad.append("%s: %d commuters, the planner's %s" % (h["name"], h["commuters"], plan.get(h["name"])))
    dplan = {x["id"]: r[2] for x, r in zip(B["districts"], B["trips"]["w"]["today"]["district"])}
    for x in d["districts"]:
        if abs(dplan.get(x["id"], -99) - x["commuters"]) > ROUND:
            bad.append("District %s: %d commuters, the planner's %s" % (x["id"], x["commuters"], dplan.get(x["id"])))
    for lv in ("hoods", "districts"):
        s = sum(x["riders"] for x in d[lv])
        if abs(s - d["city"]["riders"]) > len(d[lv]) + 1:
            bad.append("%s riders sum to %d, the city %d" % (lv, s, d["city"]["riders"]))
    for x in d["hoods"] + d["districts"] + [d["city"]]:
        for p in PEAKS:
            v = x[p][1]
            if v is not None and not 0 <= v <= 1:
                bad.append("%s %s share %s" % (x.get("name") or x.get("id") or "city", p, v))
            if x[p][0] > x["riders"] + 1:
                bad.append("%s %s: more crowded than riders" % (x.get("name") or x.get("id") or "city", p))
    if "school" in d:
        for lv in ("hoods", "districts"):
            s = sum(x["students"] for x in d[lv])
            if abs(s - d["city"]["students"]) > len(d[lv]) + 1:
                bad.append("%s students sum to %d, the city %d" % (lv, s, d["city"]["students"]))
        for x in d["hoods"] + d["districts"] + [d["city"]]:
            for p in BELLS:
                v = x[p][1]
                if v is not None and not 0 <= v <= 1:
                    bad.append("%s %s share %s" % (x.get("name") or x.get("id") or "city", p, v))
                if x[p][0] > x["students"] + 1:
                    bad.append("%s %s: more crowded than students" % (x.get("name") or x.get("id") or "city", p))
        if not 0 < d["city"]["students"] <= d["school"]["placed"] + 1:
            bad.append("%s students routed of %s placed" % (d["city"]["students"], d["school"]["placed"]))
        if (d["city"]["scover"] or 0) < MIN_COVER:
            bad.append("only %s of school trips' morning bus minutes have a bell-time crowding figure" % d["city"]["scover"])
    # crowded minutes, bus minutes and excess wait: crowded within bus within ride minutes, waits in range
    for x in d["hoods"] + d["districts"] + [d["city"]]:
        nm = x.get("name") or x.get("id") or "city"
        for k, ck in (("min", "ecover"), ("smin", "secover")):
            m = x.get(k)
            if m is None:
                if (x["riders"] if k == "min" else x.get("students", 0)) > 0:
                    bad.append("%s has riders but no %s" % (nm, k))
                continue
            if not 0 <= m[0] <= m[1] + 0.1 or not m[1] <= m[3] + 0.1:
                bad.append("%s %s: crowded %s, bus %s, ride %s minutes out of order" % (nm, k, m[0], m[1], m[3]))
            if not 0 <= m[2] <= MAX_EWT_DAY:
                bad.append("%s %s: %s excess wait minutes a day" % (nm, k, m[2]))
            if x[ck] is not None and not 0 <= x[ck] <= 1:
                bad.append("%s %s %s" % (nm, ck, x[ck]))
    for x in d["districts"]:
        if abs(sum(v for _, v in x["dest"]) - x["riders"]) > len(x["dest"]) + 1:
            bad.append("District %s: destinations sum to %d, its riders %d" % (x["id"], sum(v for _, v in x["dest"]), x["riders"]))
        if not x["lines"] or sum(v for _, v in x["lines"]) > 1.001:
            bad.append("District %s: key lines %s" % (x["id"], x["lines"]))
    if (d["city"]["ecover"] or 0) < MIN_COVER:
        bad.append("only %s of commute boardings have an excess wait figure" % d["city"]["ecover"])
    c = d["coverage"]["bus_minutes_with_figure_am"]
    if c is None or c < MIN_COVER:
        bad.append("only %s of AM bus ride minutes have a crowding figure" % c)
    return bad


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--legs", help="the convenience map build's muni-legs.json")
    ap.add_argument("--routes", help="the convenience map build's routes.json")
    ap.add_argument("--high-schools", help="the convenience map build's high-schools.json (the School bell views)")
    ap.add_argument("--check", action="store_true", help="run the checks on the file on disk")
    a = ap.parse_args()
    if a.check:
        bad = checks(read(OUT))
    else:
        if not (a.legs and a.routes):
            ap.error("--legs and --routes, or --check")
        d = build(a.legs, a.routes, a.high_schools)
        bad = checks(d)
        if not bad:
            OUT.write_text(json.dumps(d, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8")
    if bad:
        print("CHECK FAILED: " + "; ".join(bad))
        sys.exit(1)
    print("ok")


if __name__ == "__main__":
    main()
