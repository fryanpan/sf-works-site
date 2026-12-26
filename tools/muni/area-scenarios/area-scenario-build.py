#!/usr/bin/env python3
"""The area scenario planner's page data: for each area routed on the VM, every commute and high school trip from it with its people, car minutes, today's Muni minutes and each Muni lever's minutes, so the browser can add up who gets a convenient Muni trip under any mix of levers. Writes site/data/muni-area-planner/.

    ~/.venvs/sf-works-geo/bin/python tools/muni/area-scenarios/area-scenario-build.py --cm <convenience map build dir>
    ~/.venvs/sf-works-geo/bin/python tools/muni/area-scenarios/area-scenario-build.py --check

Light; runs on the Mac. Reads out/muni-area-scenarios/inputs.json (area-scenario-prep.py) and library/<area>.json
(area-scenario-library.py, on a VM), and from --cm the convenience map build's spread.json (tools/travel/
convenience-map.py build(), not tracked). Also writes out/muni-area-scenarios/lever-effects.csv, each lever at its
library level in the stack ranking's units (lever_rows()).

TODAY  A block's high school students are its zip's SFUSD 9-12 students to each school shared out by residents, as
  the map counts them. A trip's car and Muni minutes are the convenience map's own, from spread.json: the car on the map's car rule
  with parking at both ends, and Muni from R5 plus each line's measured excess wait and crowding (muni-actual-waits.py),
  at the 70% comfort tier's walks. A commute (LEHD LODES 2023, SF homes to SF jobs, by block group) is convenient when
  Muni takes at most COMMUTE_CUT times the car; a high school trip (SFUSD 9-12 students by home zip and school) at most
  SCHOOL_CUT times the drop-off drive. Both are the map's rules (convenience-map.py COMPETITIVE and ALT_CUT).
WITH A CHANGE  A pair the map gives no Muni trip although R5 routes one (its walks to and from Muni aren't comfortable
  at the map's 70% tier) stays without one. Each lever's R5 minutes for the pair, minus the base run's, is added to
  today's Muni minutes, so the
  measured waits and crowding stay as they are (frequency doesn't shorten the measured excess wait here, and a faster
  ride doesn't shrink its crowding penalty; both leave the count low). A pair with no Muni trip in 60 minutes today
  that a lever brings inside 60 takes the lever's minutes plus the area's median gap between the map's minutes and R5's
  (adj). Levers on different lines add their changes (checked against routing the combination whole: library_checks(), in index.json "checks").
  Between two library levels the change is interpolated: frequency in the share of headway removed (1 - 1/k), speed
  in percent.
CAR OWNERSHIP  Each trip is split by its home tract's share of workers in households with no vehicle (commutes; ACS
  2019-2023 B08141) or households with no vehicle (school trips; B25044), from
  data/extract/census-acs/vehicles-tract-2023.json (area-scenario-acs.py). [inference — mine] A tract's share stands
  for each of its trips.
RIDERS AND CAR TRIPS  Only through measured elasticities, the stack ranking's own chain
  (sf-works scripts/muni-ewt/lever_car_miles.py, graded as handy-2013-carb-transit-service in data/evidence/studies.json):
  a line run k times as often gains weekday riders x (k ** e - 1), e = 0.3 / 0.5 / 1.0; a ride p percent faster on a
  share s of the line gains riders x e x p / 100 x s, e = 0.4 / 0.5 / 0.6; new rides x 0.10 / 0.30 / 0.50 replace a
  car trip, times the line's car weight. Line riders, ride minutes and car weight: data/muni-ewt/lever/out/
  car_miles_lines_all.csv. Stop changes and a new route get no rider figure: no graded elasticity covers them.

Checks (a failure exits 1 and writes nothing): every area's library was routed on the feed the convenience map used
(gtfs_sha256) and says which files R5 read (lib/r5_inputs.py file_problems()); each area's base convenient count is the same whether read from spread.json directly or through the
page data with no levers set; every lever pair index is in range; no area page file over MAX_BYTES. Idempotent:
no run date, rounded, sorted keys. Every file it writes names the convenience map build its minutes come from, "run"
(lib/convenience_run.py run_stamp()).
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import collections
import csv
import json
import re
import statistics

ROOT = pathlib.Path(paths.ROOT)
OUT = ROOT / "out" / "muni-area-scenarios"
SITE = ROOT / "site" / "data" / "muni-area-planner"
COMMUTE_CUT = 1.5
SCHOOL_CUT = 2.0
MAX_BYTES = 2_600_000   # an area file; served compressed it is about a fifth of this (Bayview, 1.9 MB raw, 0.4 MB gzip). The page loads one only in Advanced
E_FREQ = (0.3, 0.5, 1.0)
E_IVT = (0.4, 0.5, 0.6)
DIVERSION = (0.10, 0.30, 0.50)
LINES_CSV = ROOT / "data/muni-ewt/lever/out/car_miles_lines_all.csv"
VEH = ROOT / "data/extract/census-acs/vehicles-tract-2023.json"
MUNI_MAP = ROOT / "site/data/muni-map.json"


def read(p):
    return json.load(open(p, encoding="utf-8"))


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def r1(x):
    """One decimal, and a whole number written as an integer (20, not 20.0): the area files are a third smaller."""
    if x is None:
        return None
    v = round(float(x), 1)
    return int(v) if v == int(v) else v


def area_data(I, L, SP, veh, lines_csv, mm, outlines, MM):
    col = 3 if L["kind"] == "neighborhood" else 4
    area = L["area"]
    outline = outlines[area]
    tw = {r["tract"]: (r["workers_no_vehicle"] / r["workers"] if r["workers"] else 0.0) for r in veh}
    th = {r["tract"]: (r["households_no_vehicle"] / r["households"] if r["households"] else 0.0) for r in veh}
    base_w, base_h = L["base"]["work"], L["base"]["high"]
    # commute pairs: spread.json work[home bg] = [[work bg, commuters, car, transit, ...], ...]
    pairs, idx = [], {}
    gaps = []
    origins, opos, odist = [], {}, []

    def origin(kind, i):
        """The map's dot for a trip's home: a block group's home corner, or a block's frontage points' middle."""
        if (kind, i) not in opos:
            if kind == "g":
                x, y = I["bg"][i][1]
            else:
                ps = I["blocks"][i][2]
                x, y = sum(p[0] for p in ps) / len(ps), sum(p[1] for p in ps) / len(ps)
            opos[(kind, i)] = len(origins)
            origins.append([round(x, 5), round(y, 5)])
            odist.append(I["bg"][i][4] if kind == "g" else I["blocks"][i][4])
        return opos[(kind, i)]
    for i, b in enumerate(I["bg"]):
        if b[col] != area or not I["pairs"][i]:
            continue
        for row in SP["work"].get(b[0], []):
            w, n, car, m70 = row[0], row[1], row[2], row[3]
            if car is None or not n:
                continue
            muni, ex = MM.pair("w", i, w)
            if bands(muni, ex)[7] != m70:   # the 70% band must be the map's own published minute
                sys.exit("CHECK FAILED: commute %d|%d: rebuilt 70%% band %s, the map %s" % (i, w, bands(muni, ex)[7], m70))
            key = "%d|%d" % (i, w)
            r0 = base_w.get(key)
            if muni is not None and r0 is not None and car > 0:
                gaps.append(muni - r0)
            idx[("w", key)] = len(pairs)
            pairs.append({"t": "w", "n": n, "car": car, "muni": muni, "ex": ex, "r0": r0, "cl": round(tw.get(b[0][:11], 0.0), 3),
                          "o": origin("g", i), "d": w, "nb": MM.other_bands(i, w, car)})
    hi = [b for b in range(len(I["blocks"])) if I["blocks"][b][col] == area]
    # a block's students: its zip's SFUSD 9-12 students to each school, shared out by residents, as the map does
    # (convenience-map.py, "high school students per block")
    zpop = collections.Counter()
    for b, z in zip(I["blocks"], I["block_zip"]):
        zpop[z] += b[1]
    for bi in hi:
        rows = SP["high"][bi] or []
        z = I["block_zip"][bi]
        for row in rows:
            j, nz, car, m70 = row[0], row[1], row[2], row[3]
            n = round(nz * I["blocks"][bi][1] / zpop[z], 2) if zpop[z] else 0
            if car is None or not n:
                continue
            muni, ex = MM.pair("h", bi, j)
            if bands(muni, ex)[7] != m70:
                sys.exit("CHECK FAILED: school trip %d|%d: rebuilt 70%% band %s, the map %s" % (bi, j, bands(muni, ex)[7], m70))
            key = "%d|%d" % (bi, j)
            r0 = base_h.get(key)
            if muni is not None and r0 is not None:
                gaps.append(muni - r0)
            idx[("h", key)] = len(pairs)
            pairs.append({"t": "h", "n": n, "car": car, "muni": muni, "ex": ex, "r0": r0,
                          "cl": round(th.get(I["blocks"][bi][0][:11], 0.0), 3), "o": origin("b", bi), "d": j, "nb": None})
    adj = round(statistics.median(gaps), 1) if gaps else 0.0
    levers = {}
    prod = production_levers(L)
    for vid, v in L["variants"].items():
        if vid not in prod:
            continue
        moved = []
        for t, part in (("w", "work"), ("h", "high")):
            for key, m in v[part].items():
                k = idx.get((t, key))
                if k is not None:
                    moved.append([k, r1(m)])
        levers[vid] = sorted(moved)
    keyidx = {k: v for k, v in idx.items()}
    # line facts for the page and the rider chain
    lines = []
    for r, f in sorted(L["lines"].items(), key=lambda kv: (len(kv[1]["name"]), kv[1]["name"])):
        name = f["name"]
        lc = lines_csv.get(name)
        ml = mm["lines"].get(name, {})
        lines.append({"id": r, "name": name, "long": mm["names"].get(name, ""), "headway": f["headway"],
                      "stopsIn": f["stops_in_area"], "stopsDropped": len(f["stops_dropped"]),
                      "stops": int(lc["stops"]) if lc else None, "weekday": float(lc["weekday"]) if lc else None,
                      "carWeight": float(lc["car_weight"]) if lc else None, "kind": lc["kind"] if lc else None,
                      "color": ml.get("color"), "shape": ml.get("shape")})
    nr = L.get("new_route")
    cols = ["t", "n", "car", "muni", "r0", "cl", "o", "ex", "nb"]
    return {"area": area, "kind": L["kind"], "adj": adj, "cuts": {"w": COMMUTE_CUT, "h": SCHOOL_CUT},
            "cols": cols, "pairs": [[p["t"], p["n"], r1(p["car"]), r1(p["muni"]), r1(p["r0"]), p["cl"], p["o"],
                       p["ex"] if p["ex"] == 0 else [r1(e) for e in p["ex"]], p["nb"]] for p in pairs],
            "origins": origins, "odist": odist, "outline": outline,
            "levers": levers, "lines": lines,
            "newRoute": None if not nr else {"miles": nr["miles"], "headway": nr["headway_min"], "mph": nr["mph"],
                                             "toBg": nr["to_bg"], "stops": len(nr["stop_ids"]), "coords": nr["coords"]},
            "levels": {"freq": L["params"]["freq_levels"], "speed": L["params"]["speed_levels"]},
            "elasticity": {"freq": E_FREQ, "ivt": E_IVT, "diversion": DIVERSION}, "_keyidx": keyidx}


LIMIT_MIN = 60   # convenience-map.py LIMIT_MIN
N_TIERS = 9      # convenience-map.py TIERS, 10% to 90%; with the any-street route, ten bands of a tenth each (TIER_W)
BIKE_START_MIN = 0.78   # convenience-map.py BIKE_START_MIN, added to every ride (checked against map.json's params)


class MapMuni:
    """The convenience map's Muni minutes per comfort band for each trip, rebuilt from the build's own parts the way
    convenience-map.py does (tpair(), transit_tiers()): R5's minutes (transit-only.json) plus the measured excess wait
    and crowding (muni-adjust.json, ewt-crowd) on any street, and at each comfort tier plus the extra minutes the walk
    legs take on that tier's streets (muni-walk.json), none where a leg has no route at that tier. The map counts a trip
    a tenth for each band whose route is within the cut (tier_share(): Bryan, 2026-12-04, "a route counts by its share
    comfortable", "don't have a 70% cutoff for comfort"), and so does the planner."""

    def __init__(self, cm):
        d = pathlib.Path(cm)
        R = read(d / "routes.json")
        self.wi = {(o, w): i for i, (o, w, _n) in enumerate(R["work"]["pairs"])}
        self.cm0 = R["work"]["car_moving"]
        self.TO, self.A, self.W = read(d / "transit-only.json"), read(d / "muni-adjust.json"), read(d / "muni-walk.json")
        if self.W.get("tiers") != list(range(10, 100, 10)):
            sys.exit("CHECK FAILED: muni-walk.json has other tiers than 10% to 90%")
        # walk and bike per band, for other_bands(): routes.json's any-street minutes and tiers.json's per tier
        self.walk, self.bike = R["work"]["walk"], R["work"]["bike"]
        TI = read(d / "tiers.json")
        if TI.get("tiers") != list(range(10, 100, 10)) or len(TI["work"]["walk"]) != len(R["work"]["pairs"]):
            sys.exit("CHECK FAILED: tiers.json has other tiers or another count of commutes than routes.json")
        self.tw, self.tb = TI["work"]["walk"], TI["work"]["bike"]

    @staticmethod
    def bike_start(x):
        """convenience-map.py bike_start(): BIKE_START_MIN added to a ride, a ride past LIMIT_MIN dropped."""
        if x is None or x <= 0:
            return x
        v = round(x + BIKE_START_MIN, 1)
        return v if v <= LIMIT_MIN else None

    def other_bands(self, a, b, car):
        """The bands (bit q for band q: any street, then each tier) in which a commute's walk or comfortable ride is
        within COMMUTE_CUT x the drive, as the convenience map's tier_best() over walk_c and bike_c. A commute in SF
        has no bike and transit option on the map, so with the Muni bands this is the map's best ("free to choose"):
        the page ORs it with the Muni bands under any change. Checked against the map's own count (free_check())."""
        if not car:
            return 0
        i = self.wi[(a, b)]
        wl = [self.walk[i]] + list(self.tw[i])
        bl = [self.bike_start(self.bike[i])] + [self.bike_start(x) for x in self.tb[i]]
        lim = COMMUTE_CUT * car + 1e-9
        m = 0
        for q in range(N_TIERS + 1):
            ts = [t for t in (wl[q], bl[q]) if t is not None]
            if ts and min(ts) <= lim:
                m |= 1 << q
        return m

    @staticmethod
    def any_street(t, adj):
        if t is None:
            return None
        t = t + 0.5 if float(t).is_integer() else t   # rmin(): R5's whole minutes at their midpoint
        if t > LIMIT_MIN:
            return None
        if adj is not None:
            # muni_add(), ewt-crowd, plus timed arrival (adj[3], lib/timed_wait.py) where the file carries it, summed
            # first as the map does
            t = round(t + (adj[0] + adj[1] + (adj[3] if len(adj) > 3 else 0.0)), 1)
        return t if t <= LIMIT_MIN else None

    def pair(self, kind, a, b):
        """(any-street minutes, the walk's extra minutes per tier or 0 when none are on file or all are 0)."""
        if kind == "w":
            i = self.wi[(a, b)]
            if self.cm0[i] == 0:
                return 0.0, 0
            t = self.any_street(self.TO["work"][i], self.A["work"][i])
            ex = self.W["work"].get(str(i)) if t is not None else None
        else:
            t = self.any_street(self.TO["high"][a][b], self.A["high"][a][b])
            ex = self.W["high"].get("%d|%d" % (a, b)) if t is not None else None
        return t, (0 if ex is None or all(e == 0 for e in ex) else ex)


def bands(a, ex):
    """A trip's minutes per band (any street, then each tier), as transit_tiers()."""
    if a is None:
        return [None] * (N_TIERS + 1)
    if ex == 0:
        return [a] * (N_TIERS + 1)
    return [a] + [None if e is None or a + e > LIMIT_MIN else round(a + e, 1) for e in ex]


def share(a, ex, car, cut):
    """tier_share(): a tenth for each band within cut x the drive."""
    if a is None or not car:
        return 0.0
    return sum(t is not None and t <= cut * car + 1e-9 for t in bands(a, ex)) / 10.0


def map_counts(I, SP, DJ, area, D):
    """The convenience map's own count of people with a competitive Muni trip in an area (its overview's Muni checkbox:
    data.json subsets, mode bit 1, in thousandths of each block's trips), set against the planner's: commutes at 1.5x
    from each block group's first block, less the commutes to other counties the map also counts (spread.json
    work_out, which the planner leaves out), and high school trips at 2x (cut2) scaled to each block's students.
    Returns {kind: [map's people, planner's people, tolerance]}; the tolerance is the thousandths' rounding."""
    first, gi = {}, {b[0]: k for k, b in enumerate(I["bg"])}
    for bi, b in enumerate(I["blocks"]):
        first.setdefault(b[0][:12], bi)
    mine = convenient(D)
    out = {"w": [0.0, mine["w"][0], 0.0], "h": [0.0, mine["h"][0], 0.0]}
    for g, k in gi.items():
        if I["bg"][k][3] != area or g not in SP["work"]:
            continue
        bi = first[g]
        rows, rows_out = SP["work"][g], SP.get("work_out", {}).get(g, [])
        tot = sum(r[1] for r in rows) + sum(r[2] for r in rows_out)
        out_yes = sum(r[2] for r in rows_out if r[5] is not None and r[4] and r[5] <= COMMUTE_CUT * r[4] + 1e-9)
        out["w"][0] += DJ["subsets"]["work"][bi][0] / 1000.0 * tot - out_yes
        out["w"][2] += 0.0005 * tot
    zpop = collections.Counter()
    for b, z in zip(I["blocks"], I["block_zip"]):
        zpop[z] += b[1]
    for bi, b in enumerate(I["blocks"]):
        if b[3] != area or not SP["high"][bi] or not zpop[I["block_zip"][bi]]:
            continue
        tot = sum(r[1] for r in SP["high"][bi]) * b[1] / zpop[I["block_zip"][bi]]
        out["h"][0] += DJ["cut2"]["subsets"]["high"][bi][0] / 1000.0 * tot
        out["h"][2] += 0.0005 * tot
    return {k: [round(v[0], 1), round(v[1], 1), round(v[2] + 0.5, 1)] for k, v in out.items()}


def muni_bands(a, ex, car, cut):
    """The bands in which a trip's Muni route is within cut x the drive, as a bit mask (bit q for band q)."""
    if a is None or not car:
        return 0
    return sum(1 << q for q, t in enumerate(bands(a, ex)) if t is not None and t <= cut * car + 1e-9)


def free_count(D):
    """Commuters free to choose (the convenience map's best: a competitive Muni, walk or comfortable bike trip, a
    tenth per band in which any of them competes), with no levers: [people, commuters]. The page's freeShare()."""
    yes = alln = 0.0
    for t, n, car, muni, _r0, _cl, _o, ex, nb in D["pairs"]:
        if t != "w":
            continue
        alln += n
        yes += n * bin(muni_bands(muni, ex, car, COMMUTE_CUT) | nb).count("1") / 10.0
    return [round(yes, 1), round(alln, 1)]


def free_check(I, SP, DJ, area, D):
    """The convenience map's own count of commuters free to choose in an area (its overview with Muni, Bike and Walk
    checked: data.json subsets, mask 7, in thousandths of each block group's commutes) against the planner's
    free_count(). The map's figure also counts commutes to other counties (spread.json work_out), which the planner
    leaves out, so their bands are taken off as the map scores them (convenience-map.py: transit_tiers() with no walk
    legs, every band; r5_tiers() for a ride or a bike and transit trip, the any-street band and the tiers to 70%). The
    work_out row carries a ride's comfort-picked minutes and a bike and transit trip's 70% minutes only, so where it
    can't tell one band from eight, or whether the any-street band competes, the tolerance takes the difference, plus
    the thousandths' rounding. Returns [map's people less the other counties', planner's, tolerance]."""
    first = {}
    for bi, b in enumerate(I["blocks"]):
        first.setdefault(b[0][:12], bi)
    mine = free_count(D)[0]
    theirs = tol = 0.0
    for b in I["bg"]:
        g = b[0]
        if b[3] != area or g not in SP["work"]:
            continue
        rows, rows_out = SP["work"][g], SP.get("work_out", {}).get(g, [])
        tot = sum(r[1] for r in rows) + sum(r[2] for r in rows_out)
        theirs += DJ["subsets"]["work"][first[g]][6] / 1000.0 * tot
        tol += 0.0005 * tot
        for r in rows_out:   # [lon, lat, n, label, car, transit, walk, walk_c, bike, bike_c, best, bt_c, btb_c]
            n, car = r[2], r[4]
            if not car:
                continue
            ok = lambda t: t is not None and t <= COMMUTE_CUT * car + 1e-9   # noqa: E731
            if ok(r[5]):
                theirs -= n
                continue
            lo = hi = 0
            if ok(r[9]) and r[9] != r[8]:
                lo = hi = 8
            elif ok(r[8]):
                lo, hi = 1, 8
            if ok(r[11]) or ok(r[12]):
                lo, hi = max(lo, 7), max(hi, 8)
            else:
                hi = max(hi, 1)
            theirs -= n * lo / 10.0
            tol += n * (hi - lo) / 10.0
    return [round(theirs, 1), mine, round(tol + 0.5, 1)]


def production_levers(L):
    """The lever ids the page uses: each line at every library level, and the new route. Combinations and the
    in-between check levels (--combos, --check-lines in area-scenario-library.py) only feed library_checks()."""
    fl, sl = L["params"]["freq_levels"], L["params"]["speed_levels"]
    ok = {"NEW:new"}
    for r in L["lines"]:
        ok |= {"%s:f%d" % (r, k) for k in fl} | {"%s:sl%d" % (r, p) for p in sl} | {"%s:sa%d" % (r, p) for p in sl}
        ok.add("%s:st" % r)
    return ok


def missing_levers(L):
    """Levels the page needs that the library lacks: a line's frequency and whole-line speed levels always, its
    in-area speed when it has stops in the area. A missing lever would read on the page as no effect."""
    fl, sl = L["params"]["freq_levels"], L["params"]["speed_levels"]
    out = []
    for r, f in L["lines"].items():
        need = ["%s:f%d" % (r, k) for k in fl] + ["%s:sl%d" % (r, p) for p in sl]
        if f["stops_in_area"]:
            need += ["%s:sa%d" % (r, p) for p in sl]
        out += [v for v in need if v not in L["variants"]]
    return out


def library_checks(I_unused, L, D):
    """How far the page's arithmetic is from routing directly. Additivity: each combination routed whole ("a+b")
    against the sum of its parts' changes. Interpolation: each in-between speed level (sa15, sl15) routed against the
    page's straight line between none and the library level. Reported in people-weighted minutes over the pairs either
    one moves, and in people whose convenient-or-not verdict differs."""
    idx = {}
    for k, (t, n, car, muni, r0, cl, o, ex, _nb) in enumerate(D["pairs"]):
        idx[k] = (t, n, car, muni, r0, ex)
    keyidx = D["_keyidx"]
    base = {("w", key): m for key, m in L["base"]["work"].items()}
    base.update({("h", key): m for key, m in L["base"]["high"].items()})

    def moved(vid):
        v = L["variants"][vid]
        out = {}
        for t, part in (("w", "work"), ("h", "high")):
            for key, m in v[part].items():
                if (t, key) in keyidx:
                    out[keyidx[(t, key)]] = m
        return out

    def compare(direct, parts):
        """direct: pair -> minutes routed whole; parts: [(pair -> minutes, weight)]."""
        ks = set(direct)
        for mv, _w in parts:
            ks |= set(mv)
        wsum = err = flips = 0.0
        for k in ks:
            t, n, car, muni, r0, ex = idx[k]
            if r0 is None or muni is None or not car:
                continue
            dd = direct.get(k, r0)
            if dd is None or any(mv.get(k, r0) is None for mv, _w in parts):
                continue   # lost within the hour either way: no minutes to compare
            ds = sum(w * (mv.get(k, r0) - r0) for mv, w in parts)
            wsum += n
            err += n * abs((dd - r0) - ds)
            flips += n * abs(share(muni + dd - r0, ex, car, D["cuts"][t]) - share(muni + ds, ex, car, D["cuts"][t]))
        return {"people": round(wsum), "mean_abs_minutes": round(err / wsum, 2) if wsum else None,
                "people_verdict_differs": round(flips)}
    out = {"additivity": {}, "interpolation": {}}
    for vid in sorted(L["variants"]):
        if "+" in vid:
            ps = vid.split("+")
            if all(p in L["variants"] for p in ps):
                out["additivity"][vid] = compare(moved(vid), [(moved(p), 1.0) for p in ps])
        else:
            m = re.match(r"(.+):(s[al])(\d+)$", vid)
            if m and int(m.group(3)) not in L["params"]["speed_levels"]:
                top = max(L["params"]["speed_levels"])
                full = "%s:%s%d" % (m.group(1), m.group(2), top)
                if full in L["variants"]:
                    out["interpolation"][vid] = compare(moved(vid), [(moved(full), int(m.group(3)) / top)])
    return out


def convenient(D, scen=None):
    """People with a convenient Muni trip, by trip type, with no levers (scen None): the page's own count."""
    out = {"w": [0, 0], "h": [0, 0]}
    for t, n, car, muni, _r0, _cl, _o, ex, _nb in D["pairs"]:
        out[t][1] += n
        out[t][0] += n * share(muni, ex, car, D["cuts"][t])
    return {t: [round(v[0], 1), round(v[1], 1)] for t, v in out.items()}


def moved_minutes(D, muni, r0, m):
    """A pair's any-street Muni minutes under one lever at full weight, as the page's scenario(): today's minutes plus
    R5's change; where the map or R5 has no trip today, the lever's own minutes plus the area's gap (adj)."""
    if m is None:
        return None
    if r0 is None or muni is None:
        v = m + D["adj"]
    else:
        v = max(0.0, muni + (m - r0))
    return v if v <= LIMIT_MIN else None


def lever_rows(D):
    """Each lever at its library level, in the stack ranking's units: people newly with a convenient Muni trip (by trip
    type, and how many of them in households with no car), then car trips replaced a weekday (low, middle, high) where
    a graded elasticity covers the lever. The page's scenario() for one lever at full weight."""
    rows = []
    E = D["elasticity"]
    lines = {L["id"]: L for L in D["lines"]}
    for vid, moved in sorted(D["levers"].items()):
        mv = dict((k, m) for k, m in moved)
        gain = {"w": [0.0, 0.0], "h": [0.0, 0.0]}
        for k, (t, n, car, muni, r0, cl, _o, ex, _nb) in enumerate(D["pairs"]):
            if k not in mv or not car:
                continue
            after = moved_minutes(D, muni, r0, mv[k])
            g = share(after, ex, car, D["cuts"][t]) - share(muni, ex, car, D["cuts"][t])
            gain[t][0] += g * n
            gain[t][1] += g * n * cl
        line, lev = vid.split(":")
        L = lines.get(line)
        cars = [None, None, None]
        if L and L.get("weekday") is not None:
            cars = []
            for c in range(3):
                if lev.startswith("f"):
                    rides = L["weekday"] * (int(lev[1:]) ** E["freq"][c] - 1)
                elif lev.startswith("s") and lev != "st":
                    part = 1.0 if lev.startswith("sl") else (min(1.0, L["stopsIn"] / L["stops"]) if L.get("stops") else 0.0)
                    rides = L["weekday"] * E["ivt"][c] * int(lev[2:]) / 100.0 * part
                else:
                    rides = None
                cars.append(None if rides is None else round(rides * min(1.0, E["diversion"][c] * (1.0 if L["carWeight"] is None else L["carWeight"]))))
        rows.append({"area": D["area"], "lever": vid, "line": L["name"] if L else "new route",
                     "commuters_gained": round(gain["w"][0]), "commuters_gained_no_car": round(gain["w"][1]),
                     "students_gained": round(gain["h"][0]), "students_gained_no_car": round(gain["h"][1]),
                     "car_trips_low": cars[0], "car_trips_mid": cars[1], "car_trips_high": cars[2]})
    return rows


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cm", default="")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--kpis", default="", help="the area dashboard's kpis.json (lib/area_kpis.py), to set each "
                    "neighborhood's count beside the planner's in index.json")
    ap.add_argument("--partial", action="store_true", help="allow a library missing levels (a test run only)")
    a = ap.parse_args()
    from lib import r5_inputs
    from lib.convenience_run import run_stamp
    from lib.stable import write_json
    if a.check:
        ok = 0
        for p in sorted(SITE.glob("*.json")):
            if p.name in ("index.json", "budget.json"):
                continue
            D = read(p)
            n = len(D["pairs"])
            if any(k >= n for v in D["levers"].values() for k, _m in v) or p.stat().st_size > MAX_BYTES:
                sys.exit("CHECK FAILED: %s" % p.name)
            ok += 1
        print("ok, %d areas" % ok)
        return
    I = read(OUT / "inputs.json")
    SP = read(pathlib.Path(a.cm) / "spread.json")
    TO = read(pathlib.Path(a.cm) / "muni-adjust.json")   # the map's feed hash; absent is a failure
    MP = read(pathlib.Path(a.cm) / "map.json")["params"]   # the map's walk pace, which the library must route at
    KP = read(a.kpis)["kinds"] if a.kpis else None
    if abs(MP.get("bike_start_min", BIKE_START_MIN) - BIKE_START_MIN) > 1e-9:
        sys.exit("CHECK FAILED: the map adds %s minutes to a ride, the planner %s" % (MP["bike_start_min"], BIKE_START_MIN))
    MM = MapMuni(a.cm)
    dj = pathlib.Path(a.cm).parent.parent / "site/data/convenience-map/data.json"   # the build's own page data, else ours
    DJ = read(dj if dj.exists() else ROOT / "site/data/convenience-map/data.json")
    run = run_stamp(DJ)   # the convenience map build the minutes come from (site/tests/convenience-build-id-test.mjs)
    veh = read(VEH)["records"]
    lines_csv = {r["line"]: r for r in csv.DictReader(open(LINES_CSV))}
    mm = read(MUNI_MAP)
    outlines = {}
    for f in read(ROOT / "data/extract/neighborhoods/analysis-neighborhoods.geojson")["features"]:
        g = f["geometry"]
        polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
        outlines[f["properties"]["nhood"]] = [[[round(x, 5), round(y, 5)] for x, y in ring[0::2] + ring[-1:]] for poly in polys for ring in poly[:1]]
    SITE.mkdir(parents=True, exist_ok=True)
    index, stack, checks = [], [], {}
    for p in sorted((OUT / "library").glob("*.json")):
        if p.name.endswith(".timing.json"):
            continue
        L = read(p)
        bad = r5_inputs.file_problems(p, L["params"])
        if bad:
            sys.exit("CHECK FAILED: " + "; ".join(bad))
        if L["params"]["walk_fpm"] != MP["walk_fpm"]:
            sys.exit("CHECK FAILED: %s was routed walking %s ft a minute, the map %s" % (p.name, L["params"]["walk_fpm"], MP["walk_fpm"]))
        if TO["params"]["gtfs_sha256"] != L["params"]["gtfs_sha256"]:
            sys.exit("CHECK FAILED: %s was routed on another feed than the convenience map's" % p.name)
        miss = missing_levers(L)
        if miss and not a.partial:
            sys.exit("CHECK FAILED: %s lacks %d levers the page needs, e.g. %s" % (p.name, len(miss), miss[:5]))
        D = area_data(I, L, SP, veh, lines_csv, mm, outlines, MM)
        checks[L["area"]] = library_checks(None, L, D)
        D.pop("_keyidx")
        D["run"] = run
        c = convenient(D)
        mc = map_counts(I, SP, DJ, L["area"], D)
        for k, (theirs, ours, tol) in mc.items():
            if abs(theirs - ours) > tol:
                sys.exit("CHECK FAILED: %s %s: the planner counts %.1f, the convenience map %.1f (tolerance %.1f)"
                         % (L["area"], "commutes" if k == "w" else "school trips", ours, theirs, tol))
        checks[L["area"]]["map"] = mc
        fc = free_check(I, SP, DJ, L["area"], D)
        if abs(fc[0] - fc[1]) > fc[2]:
            sys.exit("CHECK FAILED: %s: the planner counts %.1f commuters free to choose, the convenience map %.1f "
                     "(tolerance %.1f)" % (L["area"], fc[1], fc[0], fc[2]))
        checks[L["area"]]["free"] = fc
        out = SITE / ("%s.json" % slug(L["area"]))
        write_json(str(out), D, separators=(",", ":"), sort_keys=True)
        if out.stat().st_size > MAX_BYTES:
            sys.exit("CHECK FAILED: %s is %d bytes" % (out.name, out.stat().st_size))
        if KP:   # the area dashboard's count for the same neighborhood: Muni as it runs (lib/area_kpis.py), for comparison
            kw, kh = KP["work"]["hood"].get(L["area"]), KP["high"]["hood"].get(L["area"])
            checks[L["area"]]["dashboard"] = {"commute": [kw["convenient"], kw["people"]] if kw else None,
                                              "high": [kh["convenient"], kh["people"]] if kh else None}
        index.append({"area": L["area"], "slug": slug(L["area"]), "kind": L["kind"], "commute": c["w"], "high": c["h"],
                      "free": free_count(D),
                      "lines": len(D["lines"]), "levers": len(D["levers"])})
        print("%s: commuters %d of %d convenient, students %d of %d, %d levers, %d bytes" % (
            L["area"], c["w"][0], c["w"][1], c["h"][0], c["h"][1], len(D["levers"]), out.stat().st_size))
        stack.extend(lever_rows(D))
    with open(OUT / "lever-effects.csv", "w", newline="") as f:   # the stack ranking's rows (lever_rows())
        w = csv.DictWriter(f, fieldnames=list(stack[0].keys()) if stack else ["area"], lineterminator="\n")
        w.writeheader()
        w.writerows(stack)
    cal = read(OUT / "calibration.json") if (OUT / "calibration.json").exists() else None
    upd = DJ["updated"]   # the map's read dates
    write_json(str(SITE / "index.json"), {"areas": index, "calibration": cal, "updated": upd, "checks": checks, "run": run,
                                          "gtfs_sha256": TO["params"]["gtfs_sha256"]},
               indent=1, sort_keys=True)


if __name__ == "__main__":
    main()
