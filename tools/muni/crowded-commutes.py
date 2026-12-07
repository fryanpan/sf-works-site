#!/usr/bin/env python3
"""Who has crowded commutes: for each Analysis Neighborhood and supervisor district, the people who rely on transit for their commute and the share of them whose rush-hour commute has a leg at standing room or fuller, AM and PM peak. Writes site/data/muni-crowded-commutes.json, which the Muni dashboard's "Who has crowded commutes" map and the Muni planner's crowded-commute figure read.

    python3 tools/muni/crowded-commutes.py --legs <convenience map build>/muni-legs.json --routes <same>/routes.json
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

Checks (a failure exits 1 and writes nothing): the neighborhoods' and districts' commuters equal the planner's people
(site/data/muni-area-planner/budget.json) within ROUND; districts' and neighborhoods' riders each sum to the city's;
shares in 0..1; each area's cover (its riders' AM bus ride minutes with a crowding figure; the page greys an area
under the page's own floor) in 0..1; at least MIN_COVER of AM bus ride minutes matched to a stretch with a figure. Idempotent: no run
date, rounded, keys sorted.
"""
import argparse
import collections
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
ROUND = 2
FT_LAT = 364000.0                         # feet per degree of latitude
FT_LON = FT_LAT * math.cos(math.radians(37.76))
PEAKS = {"am": 8, "pm": 9}                # muni-peak.json stretch row columns: AM and PM crowded share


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
    """{route: [(mid x, y, unit dx, dy, am share or None, pm share or None)]} from muni-peak.json."""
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
        out[D["lines"][r[0]].split(" ")[0]].append((mid[0], mid[1], dx / n, dy / n, r[PEAKS["am"]], r[PEAKS["pm"]]))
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


def leg_share(S, route, coords, peak, back):
    """The leg's chance of standing room or fuller in the peak (its most crowded stretch's share), or None with no
    figure. back: the evening ride, the morning's path ridden the other way."""
    path = [xy(coords[i], coords[i + 1]) for i in range(0, len(coords) - 1, 2)]
    if len(path) < 2 or route not in S:
        return None
    col = 4 if peak == "am" else 5
    for limit in ((MATCH_FT, REVERSE_FT) if back else (MATCH_FT,)):
        vals, hit = [], False
        for s in S[route]:
            d, (ux, uy) = near((s[0], s[1]), path)
            if d > limit:
                continue
            dot = ux * s[2] + uy * s[3]
            if (dot < -0.5) if back else (dot > 0.5):
                hit = True
                if s[col] is not None:
                    vals.append(s[col])
        if hit:
            return max(vals) if vals else None
    return None


def build(legs_path, routes_path):
    S, P = stretches()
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
    cov = collections.Counter()
    memo = {}

    def ls(route, coords, p):
        k = (route, tuple(coords), p)
        if k not in memo:
            memo[k] = leg_share(S, route, coords, p, p == "pm")
        return memo[k]

    for i, (o, w, n) in enumerate(R["work"]["pairs"]):
        g = C["bg"][o]
        bg_n[g] += n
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
        for p in PEAKS:
            q = 1.0
            for lg in rides:
                mode, route, coords, mins = lg[0], lg[1], lg[2], lg[4]
                if p == "am":
                    cov["ride_min_" + mode] += n * mins
                s = ls(route, coords, p) if mode == "BUS" else None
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
    for t, wv in tract_w.items():
        h = hood_of.get(t)
        hood_w[h] += wv
        for p in PEAKS:
            hood_c[p][h] += tract_c[p][t]

    def share(t, p):
        if tract_w[t]:
            return tract_c[p][t] / tract_w[t]
        h = hood_of.get(t)
        return hood_c[p][h] / hood_w[h] if hood_w[h] else 0.0

    def cover(t):
        return tract_fig[t] / tract_bus[t] if tract_bus[t] else 0.0

    acc = {"hood": collections.defaultdict(lambda: [0.0] * 5),
           "district": collections.defaultdict(lambda: [0.0] * 5), "city": [0.0] * 5}
    for g, n in bg_n.items():
        t = g[:11]
        ts = transit.get(t)
        riders = n * (ts or 0.0)
        row = (n, riders, riders * share(t, "am"), riders * share(t, "pm"), riders * cover(t))
        h, d = bg_area.get(g, ("?", None))
        if d is None:
            cov["bg_no_area"] += n
        for k in range(5):
            acc["hood"][h][k] += row[k]
            acc["district"][d][k] += row[k]
            acc["city"][k] += row[k]

    def rec(a):
        o = {"commuters": round(a[0]), "riders": round(a[1])}
        for k, p in ((2, "am"), (3, "pm")):
            o[p] = [round(a[k]), round(a[k] / a[1], 3) if a[1] else None]
        o["cover"] = round(a[4] / a[1], 2) if a[1] else None
        return o

    hoods = []
    for h in sorted(acc["hood"]):
        c = cen[h]
        hoods.append(dict(rec(acc["hood"][h]), name=h, at=[round(c[0] / c[2], 5), round(c[1] / c[2], 5)] if c[2] else None))
    districts = [dict(rec(acc["district"][d]), id=str(d)) for d in sorted((x for x in acc["district"] if x is not None), key=int)]
    bus_am = cov["am_bus_min_figure"] + cov["am_bus_min_none"]
    rides = sum(v for k, v in cov.items() if k.startswith("ride_min_"))
    return {
        "about": "Per Analysis Neighborhood and supervisor district: SF-to-SF commuters (LODES 2023, the Muni planner's "
                 "people), riders (those commuters times their home tract's ACS transit commute share), and per peak "
                 "[riders whose commute has a leg at standing room or fuller, their share of riders]. "
                 "tools/muni/crowded-commutes.py says how.",
        "crowd": P["crowd"], "read": P["read"], "departure": L["params"]["departure"],
        "gtfs_sha256": L["params"]["gtfs_sha256"], "acs": NTD["asof"]["acs"], "lodes": C["lodes"]["file"],
        "coverage": {"bus_minutes_with_figure_am": round(cov["am_bus_min_figure"] / bus_am, 3) if bus_am else None,
                     "bus_minutes_with_figure_pm": round(cov["pm_bus_min_figure"] / bus_am, 3) if bus_am else None,
                     "rail_share_of_ride_minutes": round((cov["ride_min_TRAM"] + cov["ride_min_CABLE_CAR"]) / rides, 3) if rides else None},
        "city": rec(acc["city"]), "hoods": hoods, "districts": districts,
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
    c = d["coverage"]["bus_minutes_with_figure_am"]
    if c is None or c < MIN_COVER:
        bad.append("only %s of AM bus ride minutes have a crowding figure" % c)
    return bad


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--legs", help="the convenience map build's muni-legs.json")
    ap.add_argument("--routes", help="the convenience map build's routes.json")
    ap.add_argument("--check", action="store_true", help="run the checks on the file on disk")
    a = ap.parse_args()
    if a.check:
        bad = checks(read(OUT))
    else:
        if not (a.legs and a.routes):
            ap.error("--legs and --routes, or --check")
        d = build(a.legs, a.routes)
        bad = checks(d)
        if not bad:
            OUT.write_text(json.dumps(d, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8")
    if bad:
        print("CHECK FAILED: " + "; ".join(bad))
        sys.exit(1)
    print("ok")


if __name__ == "__main__":
    main()
