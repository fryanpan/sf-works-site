#!/usr/bin/env python3
"""The area scenario planner's page data: for each area routed on the VM, every commute and high school trip from it with its people, car minutes, today's Muni minutes and each Muni lever's minutes, so the browser can add up who gets a convenient Muni trip under any mix of levers. Writes site/data/muni-area-planner/.

    ~/.venvs/sf-works-geo/bin/python tools/muni/area-scenarios/area-scenario-build.py --cm <convenience map build dir>
    ~/.venvs/sf-works-geo/bin/python tools/muni/area-scenarios/area-scenario-build.py --check

Light; runs on the Mac. Reads out/muni-area-scenarios/inputs.json (area-scenario-prep.py), library/<area>.json
(area-scenario-library.py, on a VM), and from --cm the convenience map build's spread.json (tools/travel/
convenience-map.py build(), not tracked). Also writes out/muni-area-scenarios/lever-effects.csv, each lever at its
library level in the stack ranking's units (lever_rows()).

TODAY  A trip's car and Muni minutes are the convenience map's own: the car on the map's car rule with parking at both
  ends, and Muni from R5 plus each line's measured excess wait and crowding (muni-actual-waits.py). Commutes are LEHD
  LODES 2023, SF homes to SF jobs, by block group; high school trips are SFUSD 9-12 students by home zip and school,
  a zip's students shared out to its blocks by residents, as the map counts them.
WHAT COUNTS  The map's own rule, by its own code: convenience-map.py best_share() gives a trip the share of its people
  free to not drive, 1 / (1 + (r / centre) ^ slope) for r the quickest Muni, walk or bike ride a person is comfortable
  on over the drive, centred at 1.5 for a commute and 2.0 for high school (convenience-mode-choice.json). A ride counts
  for the people comfortable on its worst block, and takes BIKE_START_MIN more than its riding time, a constant fitted
  to Google's bike times and no part of the curve (tools/travel/bike-start-fit.py). The page needs a trip's walks and
  rides only where a less comfortable one is quicker, so that is what each trip carries (alternatives()); every trip's
  share from them is checked against best_share() over the map's full lists. A walk to a Muni stop suits everyone on the
  map, so Muni does too; a map that scores those walks by comfort again stops this build (MapTrips.muni()).
ONE WAIT RULE  Today's minutes and a change's saving count the wait before the first bus the same way, by the "wait" in
  planner-settings.json. The routing has riders reach the stop at any minute, so a saving from it is off a wait of
  about half the gap. "show-up" counts today that way too, so today's minutes here are the map's without its timed
  arrival. "timed" keeps the map's minutes, and gives a saving only past the 2 minutes the map already counts
  (timed_minutes()). "gap" counts a trip's first wait as lib/first_wait.py's GAP_COST minutes of riding for each minute
  between buses, today and after: the show-up minutes plus first_wait.extra(). The gap is between the buses the
  trip can take (MapTrips.half_gap()), so two lines on a street count together. A trip carries today's wait, all of it ("wait": the timetable's and the measured excess, from the
  map's own itinerary in muni-legs.json), and the page never lets more buses save a trip more than that.
LEVERS  A lever changes a trip's Muni minutes by what R5 finds between the lever's run and the area's base run, on top of
  today's Muni minutes, so the measured waits and crowding stay as they are (frequency doesn't shorten the measured excess wait here, and a faster
  ride doesn't shrink its crowding penalty; both leave the count low). A lever that takes a trip past
  the 90 minutes R5 routes to counts as one of 90 minutes. Levers on different lines add their changes (checked against routing the combination whole: library_checks(), in index.json "checks").
  Between two library levels the change is interpolated: frequency in the share of headway removed (1 - 1/k), speed
  in percent.
OVER AN HOUR  The map counts no Muni trip over 60 minutes, and today's count here is the map's. A lever's gain on such a
  trip still starts from how long the trip takes today: R5's base run, up to 90 minutes,
  90 for one it doesn't reach, plus the area's median gap between the map's minutes and R5's (adj), never under 60. So a
  change that brings a 62-minute trip to 58 counts the 4 minutes, not a whole new trip.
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
(gtfs_sha256) and says which files R5 read (lib/r5_inputs.py problems()); each area's count on the map's own minutes, before the wait rule, is the
map's for its homes, by Muni alone and by any way, less the commutes to other counties the map also counts
(map_counts()); no wait is under zero; every lever pair index is in range, and each area file reads back to the library's minutes; no area page file over MAX_BYTES. Idempotent:
no run date, rounded, sorted keys. Every file it writes names the convenience map build its minutes come from, "run"
(lib/convenience_run.py run_stamp()), and the counting rule, "rule", which site/tests/convenience-build-id-test.mjs
holds to the map's.
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import first_wait, paths, timed_wait  # noqa: E402
import argparse
import collections
import csv
import json
import re
import statistics

ROOT = pathlib.Path(paths.ROOT)
OUT = ROOT / "out" / "muni-area-scenarios"
SITE = ROOT / "site" / "data" / "muni-area-planner"
MAX_BYTES = 2_600_000   # an area file; served compressed it is about a fifth of this (Bayview, 1.9 MB raw, 0.4 MB gzip). The page loads one only in Advanced
E_FREQ = (0.3, 0.5, 1.0)
E_IVT = (0.4, 0.5, 0.6)
DIVERSION = (0.10, 0.30, 0.50)
LINES_CSV = ROOT / "data/muni-ewt/lever/out/car_miles_lines_all.csv"
EWT_FILE = ROOT / "data/muni-ewt/summary/heat_line_hour.csv"   # each line's average wait by hour (lib/timed_wait.py)
VEH = ROOT / "data/extract/census-acs/vehicles-tract-2023.json"
MUNI_MAP = ROOT / "site/data/muni-map.json"
CM = paths.load("convenience-map.py")   # the map's own rule and constants
KIND = {"w": "work", "h": "high"}
SETTINGS = pathlib.Path(__file__).with_name("planner-settings.json")
WAITS = ("gap", "show-up", "timed")
EVERYONE = CM.NO_LIMIT_LEVEL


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


def flat(rows):
    """[[pair, minutes], ...] as the area files hold them, in pair order: [pair, minutes, pair, minutes, ...], each pair as its
    distance past the one before, two fifths shorter compressed."""
    out, last = [], 0
    for k, m in sorted(rows, key=lambda r: r[0]):
        out += [k - last, m]
        last = k
    return out


def rows_of(L):
    """flat() undone; the page's leverMaps() reads the same list."""
    out, k = [], 0
    for step, m in zip(L[0::2], L[1::2]):
        k += step
        out.append((k, m))
    return out


def timed_minutes(r0, m, k, swt, hold, rides, line):
    """A frequency lever's minutes under timed arrival, k times the buses on a line. hold: the minutes the map takes off
    today's trip because riders time its first bus; rides: today's lines in order; swt: the changed line's average wait for riders
    who show up at any minute. R5's saving is from that wait, so the part the map has already left out comes back off it."""
    m = ROUTED_MIN if m is None else m
    if not hold or m >= r0 or line in rides[1:]:
        return m
    if rides and rides[0] == line and swt and swt / k > timed_wait.TIMED_HEADWAY_MIN / 2:   # still timed: only the rest of the trip
        return min(r0, m + swt * (1 - 1.0 / k))
    return min(r0, m + hold)


def area_data(I, L, SP, veh, lines_csv, mm, outlines, MM):
    col = 3 if L["kind"] == "neighborhood" else 4
    area = L["area"]
    outline = outlines[area]
    tw = {r["tract"]: (r["workers_no_vehicle"] / r["workers"] if r["workers"] else 0.0) for r in veh}
    th = {r["tract"]: (r["households_no_vehicle"] / r["households"] if r["households"] else 0.0) for r in veh}
    # commute pairs: spread.json work[home bg] = [[work bg, commuters, car, transit, ...], ...]

    def r5_today(part, key):
        """R5's minutes today, ROUTED_MIN when it finds no trip that short (OVER AN HOUR)."""
        m = L["base"][part][key]
        return ROUTED_MIN if m is None else m
    pairs, idx = [], {}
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
            w, n, car = row[0], row[1], row[2]
            if car is None or not n:
                continue
            muni = MM.muni("w", i, w)
            if muni != row[3]:   # the map's own published minute
                sys.exit("CHECK FAILED: commute %d|%d: rebuilt Muni minutes %s, the map %s" % (i, w, muni, row[3]))
            key = "%d|%d" % (i, w)
            r0 = r5_today("work", key)
            idx[("w", key)] = len(pairs)
            pairs.append({"t": "w", "n": n, "car": car, "map": muni, "r0": r0, "cl": round(tw.get(b[0][:11], 0.0), 3),
                          "o": origin("g", i), "alt": MM.alternatives("w", i, w, muni, car), **MM.waits("w", i, w)})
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
            j, nz, car = row[0], row[1], row[2]
            n = round(nz * I["blocks"][bi][1] / zpop[z], 2) if zpop[z] else 0
            if car is None or not n:
                continue
            muni = MM.muni("h", bi, j)
            if muni != row[3]:
                sys.exit("CHECK FAILED: school trip %d|%d: rebuilt Muni minutes %s, the map %s" % (bi, j, muni, row[3]))
            key = "%d|%d" % (bi, j)
            r0 = r5_today("high", key)
            idx[("h", key)] = len(pairs)
            pairs.append({"t": "h", "n": n, "car": car, "map": muni, "r0": r0, "cl": round(th.get(I["blocks"][bi][0][:11], 0.0), 3),
                          "o": origin("b", bi), "alt": MM.alternatives("h", bi, j, muni, car), **MM.waits("h", bi, j)})
    gaps = [p["muni"] - p["r0"] for p in pairs if p["muni"] is not None and p["r0"] < LIMIT_MIN and p["car"] > 0]
    adj = round(statistics.median(gaps), 1) if gaps else 0.0
    levers = {}
    prod = production_levers(L)
    for vid, v in L["variants"].items():
        if vid not in prod:
            continue
        line, _, at = vid.partition(":")
        k_line = float(at[1:]) if MM.rule != "show-up" and re.match(r"f[\d.]+$", at) else None
        name = L["lines"][line]["name"] if line in L["lines"] else line
        moved = []
        for t, part in (("w", "work"), ("h", "high")):
            for key, m in v[part].items():
                k = idx.get((t, key))
                if k is not None:
                    p = pairs[k]
                    if k_line and MM.rule == "gap":
                        m = first_wait.felt_after(p["r0"], ROUTED_MIN if m is None else m, k_line, name, p["rides"], p["half"], MM.cost)
                    elif k_line:
                        m = timed_minutes(p["r0"], m, k_line, MM.swt.get(name), p["hold"], p["rides"], name)
                    moved.append([k, r1(m)])
        levers[vid] = flat(moved)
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
    cols = ["t", "n", "car", "muni", "r0", "cl", "o", "alt", "wait"]
    return {"area": area, "kind": L["kind"], "adj": adj, "rule": counting_rule(), "wait": MM.stamp, "_first": [[p["rides"][0] if p["rides"] else "", round(p["half"], 2), k] for p, k in zip(pairs, ("%s|%s" % q for q in idx))], "_map": [r1(p["map"]) for p in pairs],
            "cols": cols, "pairs": [[p["t"], p["n"], r1(p["car"]), r1(p["muni"]), r1(p["r0"]), p["cl"], p["o"],
                       p["alt"], r1(p["wait"])] for p in pairs],
            "origins": origins, "odist": odist, "outline": outline,
            "levers": levers, "lines": lines,
            "newRoute": None if not nr else {"miles": nr["miles"], "headway": nr["headway_min"], "mph": nr["mph"],
                                             "toBg": nr["to_bg"], "stops": len(nr["stop_ids"]), "coords": nr["coords"]},
            "levels": {"freq": L["params"]["freq_levels"], "speed": L["params"]["speed_levels"],
                       "own": {r: x["freq_levels"] for r, x in sorted(L["lines"].items()) if "freq_levels" in x}},   # rail and the cable cars
            "elasticity": {"freq": E_FREQ, "ivt": E_IVT, "diversion": DIVERSION}, "_keyidx": keyidx}


LIMIT_MIN = CM.LIMIT_MIN   # the map counts no Muni trip this long or longer
ROUTED_MIN = 90            # the longest trip the libraries hold (area-scenario-library.py LIMIT_MIN), the page's ROUTED_MIN


def counting_rule():
    """The map's rule as the page's arithmetic reads it: the curve's slope and centres (Typical driving, and high
    school's own), and the minutes added to a ride."""
    M = CM.mode_choice_params()
    return {"slope": M["slope"], "centres": {"w": M["centres"]["typical"], "h": M["centres"]["high"]}, "bikeStart": CM.BIKE_START_MIN}


def share(t, car, muni, alt=0):
    """The share of a trip's people free to choose, from its Muni minutes (None: no trip) and alternatives()' list, by
    the map's mix_share(). The page's freeShare()."""
    R = [] if muni is None else [(EVERYONE, "transit", muni)]
    R += [(alt[i], "bike", alt[i + 1]) for i in range(0, len(alt) if alt else 0, 2)]   # the curve treats every way alike
    return CM.mix_share(R, KIND[t], car)


class MapTrips:
    """The convenience map's minutes for each trip, rebuilt from the build's own parts with the map's own functions
    (convenience-map.py build()): Muni from R5's minutes (transit-only.json) plus the measured excess wait and crowding
    (muni-adjust.json); walks and rides per comfort band with each band's route level (routes.json, tiers.json,
    high.json), a ride with BIKE_START_MIN on it."""

    def __init__(self, cm, rule, legs=None, cost=first_wait.GAP_COST):
        if rule not in WAITS:
            sys.exit("CHECK FAILED: %s has no wait rule %r" % (SETTINGS.name, rule))
        d = pathlib.Path(cm)
        self.cost, self.stamp = cost, "gap %g" % cost if rule == "gap" else rule   # the files' "wait": a check on another value isn't a check
        self.rule, self.swt = rule, {r: v[0] for (r, h), v in timed_wait.line_hour_table(EWT_FILE).items() if h == 8}
        G = read(legs or d / "muni-legs.json")
        self.legs = {t: {**G[p + "_over"], **G[p]} for t, p in KIND.items()}
        self.legs_from = G["params"]["gtfs_sha256"]
        R, TI, HM = CM.read_min(d / "routes.json"), CM.read_min(d / "tiers.json"), CM.read_min(d / "high.json")
        self.wi = {(o, w): i for i, (o, w, _n) in enumerate(R["work"]["pairs"])}
        self.TO, self.A, self.W = read(d / "transit-only.json"), read(d / "muni-adjust.json"), read(d / "muni-walk.json")
        if TI.get("tiers") != CM.TIERS or HM.get("tiers") != CM.TIERS or self.W.get("tiers") != CM.TIERS:
            sys.exit("CHECK FAILED: a file of the build has other comfort tiers than the map's")
        if len(TI["work"]["walk"]) != len(R["work"]["pairs"]):
            sys.exit("CHECK FAILED: tiers.json has another count of commutes than routes.json")
        CM.MADJ = self.A   # tpair() adds the waits and crowding, as in the build
        self.R, self.TW, self.H, self.HT = R["work"], TI["work"], HM["minutes"], HM["minutes_t"]

    def muni(self, kind, a, b):
        """Muni's minutes, None with no trip in the hour. Its walks have to suit everyone, as the map has them."""
        if kind == "w":
            i = self.wi[(a, b)]
            if self.R["car_moving"][i] == 0:
                return 0.0
            t, k, part = CM.tpair(self.TO["work"][i], self.A["work"][i]), str(i), "work"
        else:
            t, k, part = CM.tpair(self.TO["high"][a][b], self.A["high"][a][b]), "%d|%d" % (a, b), "high"
        if t is not None and (any(self.W[part].get(k) or []) or None in (self.W[part].get(k) or [])
                              or any(x != EVERYONE for x in self.W["levels"][part].get(k) or [])):
            sys.exit("CHECK FAILED: trip %s: the map scores Muni's walks by comfort, which the planner's files can't hold" % k)
        return t

    def waits(self, kind, a, b):
        """A trip under the wait rule: its Muni minutes today ("muni", None over an hour), its whole wait in them ("wait"), the
        minutes timed arrival takes off its first wait ("hold"), and its lines in order ("rides")."""
        i = self.wi[(a, b)] if kind == "w" else None
        t, adj = (self.TO["work"][i], self.A["work"][i]) if kind == "w" else (self.TO["high"][a][b], self.A["high"][a][b])
        g = self.legs[kind].get(str(i) if kind == "w" else "%d|%d" % (a, b))
        adj = adj or (g or {}).get("adj")
        off = adj[3] if adj and len(adj) > 3 else 0.0   # what timed arrival changes, minutes taken off being below zero
        timed = self.rule == "timed"
        if kind == "w" and self.R["car_moving"][i] == 0:
            return {"muni": 0.0, "wait": 0.0, "hold": 0.0, "rides": [], "half": 0.0}
        rides, wait, half = [], 0.0, 0.0
        if g:
            rides = [lg[1] for lg in g["legs"] if lg[0] != "WALK"]
            # the itinerary's minutes less its walks and rides: every wait, the one before the first bus included
            wait = max(0.0, g["min"] - sum(lg[4] for lg in g["legs"])) + max(0.0, adj[0] if adj else 0.0)
            half = self.half_gap(g)
        muni = CM.tpair(t, adj if timed or not adj else list(adj[:3]) + [0.0])
        more = first_wait.extra(half, self.cost) if self.rule == "gap" else 0.0
        if muni is not None and more:   # the map's hour is of real minutes, so what the gap costs on top never drops a trip
            muni = round(muni + more, 1)
        return {"muni": muni, "wait": max(0.0, wait + more + (off if timed else 0.0)), "hold": max(0.0, -off) if timed else 0.0, "rides": rides, "half": half}

    @staticmethod
    def half_gap(g):
        """Half the gap between buses a trip can take, the wait R5 has in it for riders who leave at any minute: the itinerary's
        minutes less its walks, its rides and the waits for later lines. That's half the line's own gap where one line makes the
        trip, and less where another trip is as quick when the line's next bus is far off."""
        ride = [n for n, lg in enumerate(g["legs"]) if lg[0] != "WALK"]
        return max(0.0, g["min"] - sum(lg[4] for lg in g["legs"]) - sum(lg[5] for lg in g["legs"][ride[0] + 1:])) if ride else 0.0

    def alternatives(self, kind, a, b, muni, car):
        """A trip's walks and rides as the page needs them: 0, or [level, minutes, ...], from the most comfortable to the
        least, each one that's quicker than every more comfortable one. Its share with Muni is checked against the map's
        best_share() over the full lists."""
        if kind == "w":
            i, S, T = self.wi[(a, b)], self.R, self.TW
            get = lambda F, m: F[m][i]   # noqa: E731
        else:
            S, T = self.H, self.HT
            get = lambda F, m: F[m][a][b]   # noqa: E731
        lists = {m + "_c": CM.with_any(get(S, m), get(T, m), get(T, CM.CF % m)) for m in ("walk", "bike")}
        out, best = [], None
        for lv, _m, t in sorted((r for m, tl in lists.items() for r in CM._routes(m, tl)), key=lambda r: (-r[0], r[2])):
            if lv > 0 and (best is None or t < best):
                out, best = out + [r1(lv), t], t
        want = CM.best_share({**lists, "transit": CM.transit_tiers(muni, None)}, car, KIND[kind])
        if abs(share(kind, car, muni, out) - want) > 1e-9:
            sys.exit("CHECK FAILED: trip %s|%s: the page's share %.6f, the map's %.6f" % (a, b, share(kind, car, muni, out), want))
        return [r1(x) for x in out] or 0


class OutOfCounty:
    """The commutes to the other counties, which the map counts and the planner leaves out: per block group, the people
    the map calls free to choose among them, by Muni alone and by any way (convenience-map.py build(), from
    regional-work.json and the block group's drives in spread.json work_out)."""

    def __init__(self, cm, I):
        self.RW, self.by = read(pathlib.Path(cm) / "regional-work.json"), collections.defaultdict(list)
        for r, (o, _w, _n) in enumerate(self.RW["pairs"]):
            self.by[I["bg"][o][0]].append(r)

    def free(self, g, rows):
        """[by Muni alone, by any way] for block group g; rows: its spread.json work_out, in the same order."""
        RW, out = self.RW, [0.0, 0.0]
        if len(rows) != len(self.by[g]):
            sys.exit("CHECK FAILED: block group %s has %d commutes out of the county, the map %d" % (g, len(self.by[g]), len(rows)))
        for r, row in zip(self.by[g], rows):
            n, car, tr = row[2], row[4], RW["transit"][r]
            if n != RW["pairs"][r][2]:
                sys.exit("CHECK FAILED: block group %s: its commutes out of the county are in another order" % g)
            muni = {"transit": CM.transit_tiers(tr, None)}
            tier = lambda c, any_: CM.r5_tiers(CM.bike_rule(RW[c][r], tr), CM.bike_rule(RW[any_][r], tr))   # noqa: E731
            every = {**muni, "bike_c": CM.r5_tiers(RW["bike_c"][r], RW["bike"][r]), "bt_c": tier("bike_transit_c", "bike_transit"),
                     "btb_c": tier("bike_transit_bike_c", "bike_transit_bike")}
            out[0] += n * CM.best_share(muni, car, "work")
            out[1] += n * CM.best_share(every, car, "work")
        return out


def map_counts(I, SP, DJ, area, D, OC):
    """The convenience map's own count of people free to choose in an area, by Muni alone and by any way (its overview:
    data.json subsets, mode bits 1 and 7, in thousandths of each block's trips), against the planner's: commutes from
    each block group's first block, less the commutes to other counties (OutOfCounty), and high school trips scaled to
    each block's students. Returns {"commute"|"high": {"muni"|"any": [map's people, planner's, tolerance]}, "work_out":
    [the map's commuters to other counties, of them free to choose]}. The tolerance is the thousandths' rounding, half a
    person, and the tenth of a minute the page's drives are rounded to."""
    first, zpop = {}, collections.Counter()
    for bi, b in enumerate(I["blocks"]):
        first.setdefault(b[0][:12], bi)
        zpop[I["block_zip"][bi]] += b[1]
    mine = {t: free_count(D, t) for t in ("w", "h")}
    theirs = {"w": [0.0, 0.0], "h": [0.0, 0.0]}
    tol, away = {"w": 0.5, "h": 0.5}, [0.0, 0.0]
    for b in I["bg"]:
        g = b[0]
        if b[3] != area or g not in SP["work"]:
            continue
        rows, rows_out = SP["work"][g], SP.get("work_out", {}).get(g, [])
        tot = sum(r[1] for r in rows) + sum(r[2] for r in rows_out)
        out, S = OC.free(g, rows_out), DJ["subsets"]["work"][first[g]]
        away[0] += sum(r[2] for r in rows_out)
        away[1] += out[1]
        for q, m in enumerate((0, 6)):
            theirs["w"][q] += S[m] / 1000.0 * tot - out[q]
        tol["w"] += 0.0005 * tot
    for bi, b in enumerate(I["blocks"]):
        if b[3] != area or not SP["high"][bi] or not zpop[I["block_zip"][bi]]:
            continue
        tot = sum(r[1] for r in SP["high"][bi]) * b[1] / zpop[I["block_zip"][bi]]
        for q, m in enumerate((0, 6)):
            theirs["h"][q] += DJ["subsets"]["high"][bi][m] / 1000.0 * tot
        tol["h"] += 0.0005 * tot
    for t, n, car, *_rest in D["pairs"]:
        tol[t] += 0.0002 * n   # 0.05 minutes of a long drive, at the curve's steepest
    out = {k: {m: [round(theirs[t][q], 1), mine[t][q], round(tol[t], 1)] for q, m in enumerate(("muni", "any"))}
           for k, t in (("commute", "w"), ("high", "h"))}
    out["work_out"] = [round(x, 1) for x in away]
    return out


def free_count(D, kind):
    """People of one trip type free to choose with no levers, by Muni alone and by any way, and everyone:
    [people, people, all]. The page's tally() and tallyFree()."""
    a = b = alln = 0.0
    for t, n, car, muni, _r0, _cl, _o, alt, *_w in D["pairs"]:
        if t == kind:
            alln += n
            a += n * share(t, car, muni)
            b += n * share(t, car, muni, alt)
    return [round(a, 1), round(b, 1), round(alln, 1)]


def production_levers(L):
    """The lever ids the page uses: each line at every library level, and the new route. Combinations and the
    in-between check levels (--combos, --check-lines in area-scenario-library.py) only feed library_checks()."""
    fl, sl = L["params"]["freq_levels"], L["params"]["speed_levels"]
    ok = {"NEW:new"}
    for r in L["lines"]:
        ok |= {"%s:f%g" % (r, k) for k in L["lines"][r].get("freq_levels", fl)} | {"%s:sl%d" % (r, p) for p in sl} | {"%s:sa%d" % (r, p) for p in sl}
        ok.add("%s:st" % r)
    return ok


def missing_levers(L):
    """Levels the page needs that the library lacks: a line's frequency and whole-line speed levels always, its
    in-area speed when it has stops in the area. A missing lever would read on the page as no effect."""
    fl, sl = L["params"]["freq_levels"], L["params"]["speed_levels"]
    out = []
    for r, f in L["lines"].items():
        need = ["%s:f%g" % (r, k) for k in f.get("freq_levels", fl)] + ["%s:sl%d" % (r, p) for p in sl]
        if f["stops_in_area"]:
            need += ["%s:sa%d" % (r, p) for p in sl]
        out += [v for v in need if v not in L["variants"]]
    return out


def library_checks(I_unused, L, D):
    """How far the page's arithmetic is from routing directly. Additivity: each combination routed whole ("a+b")
    against the sum of its parts' changes. Interpolation: each in-between speed level (sa15, sl15) routed against the
    page's straight line between none and the library level. Reported in people-weighted minutes over the pairs either
    one moves, and in people counted free to choose by Muni on one and not the other."""
    idx = {}
    for k, (t, n, car, muni, r0, *_rest) in enumerate(D["pairs"]):
        idx[k] = (t, n, car, muni, r0)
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
            t, n, car, muni, r0 = idx[k]
            if r0 is None or muni is None or not car:
                continue
            dd = direct.get(k, r0)
            if dd is None or any(mv.get(k, r0) is None for mv, _w in parts):
                continue   # over ROUTED_MIN: no minutes to compare
            ds = sum(w * (mv.get(k, r0) - r0) for mv, w in parts)
            wsum += n
            err += n * abs((dd - r0) - ds)
            flips += n * abs(share(t, car, muni + dd - r0) - share(t, car, muni + ds))
        return {"people": round(wsum), "mean_abs_minutes": round(err / wsum, 2) if wsum else None,
                "people_differ": round(flips)}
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


def lever_gain(D, t, car, muni, r0, m, wait=None):
    """The share of a pair's people one lever at full weight frees, with Muni alone on offer: the page's pairShare() at
    scenario()'s minutes, less today's. wait: the trip's wait today, the most a frequency lever can save."""
    now = max(LIMIT_MIN, r0 + D["adj"]) if muni is None else muni
    d = (ROUTED_MIN if m is None else m) - r0
    after = max(0.0, now + (d if wait is None else max(d, -wait)))
    g = share(t, car, after) - share(t, car, now)
    return max(0.0, g) if muni is None else g


def lever_rows(D):
    """Each lever at its library level, in the stack ranking's units: people newly free to choose with Muni alone on offer (by trip
    type, and how many of them in households with no car), then car trips replaced a weekday (low, middle, high) where
    a graded elasticity covers the lever. The page's scenario() for one lever at full weight."""
    rows = []
    E = D["elasticity"]
    lines = {L["id"]: L for L in D["lines"]}
    for vid, moved in sorted(D["levers"].items()):
        mv = dict(rows_of(moved))
        gain = {"w": [0.0, 0.0], "h": [0.0, 0.0]}
        for k, (t, n, car, muni, r0, cl, _o, _alt, wait) in enumerate(D["pairs"]):
            if k not in mv or not car:
                continue
            g = lever_gain(D, t, car, muni, r0, mv[k], wait if vid.split(":")[1][0] == "f" else None)
            gain[t][0] += g * n
            gain[t][1] += g * n * cl
        line, lev = vid.split(":")
        L = lines.get(line)
        cars = [None, None, None]
        if L and L.get("weekday") is not None:
            cars = []
            for c in range(3):
                if lev.startswith("f"):
                    rides = L["weekday"] * (float(lev[1:]) ** E["freq"][c] - 1)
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
    ap.add_argument("--choose", default="", help="the library merged from the other set of start minutes (area-scenario-lines-merge.py --set A): "
                    "its minutes, where they differ, go to choose-levels.json, which picks the plans' buses")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--kpis", default="", help="the area dashboard's kpis.json (lib/area_kpis.py), to set each "
                    "neighborhood's count beside the planner's in index.json")
    ap.add_argument("--legs", default="", help="the map build's muni-legs.json, where it isn't in --cm")
    ap.add_argument("--wait", default="", choices=("",) + WAITS, help="try another wait rule without changing planner-settings.json")
    ap.add_argument("--gap-cost", type=float, default=first_wait.GAP_COST, help="the gap rule at another value (the tests at 0.5 and 0.78)")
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
            if any(k >= n for v in D["levers"].values() for k, _m in rows_of(v)) or p.stat().st_size > MAX_BYTES:
                sys.exit("CHECK FAILED: %s" % p.name)
            ok += 1
        print("ok, %d areas" % ok)
        return
    I = read(OUT / "inputs.json")
    SP = read(pathlib.Path(a.cm) / "spread.json")
    TO = read(pathlib.Path(a.cm) / "muni-adjust.json")   # the map's feed hash; absent is a failure
    MP = read(pathlib.Path(a.cm) / "map.json")["params"]   # the walk pace, which the library must route at, and the rule
    KP = read(a.kpis)["kinds"] if a.kpis else None
    rule = a.wait or read(SETTINGS)["wait"]
    MM, OC = MapTrips(a.cm, rule, a.legs or None, a.gap_cost), OutOfCounty(a.cm, I)
    if MM.legs_from != TO["params"]["gtfs_sha256"]:
        sys.exit("CHECK FAILED: the itineraries were routed on another feed than the convenience map's")
    dj = pathlib.Path(a.cm).parent.parent / "site/data/convenience-map/data.json"   # the build's own page data, else ours
    DJ = read(dj if dj.exists() else ROOT / "site/data/convenience-map/data.json")
    for name, P in (("the build", MP), ("the map's page", DJ["params"])):   # made by the rule in this tree
        if P["mode_choice"] != CM.mode_choice_params() or P["bike_start_min"] != CM.BIKE_START_MIN or P["share_rule"] != CM.SHARE_RULE:
            sys.exit("CHECK FAILED: %s counts by another rule than convenience-map.py does now" % name)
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
    index, stack, checks, streets, choose, firsts = [], [], {}, {}, {}, {}
    for p in sorted((OUT / "library").glob("*.json")):
        if p.name.endswith(".timing.json"):
            continue
        L = read(p)
        bad = r5_inputs.problems(L["params"], p.name)
        if bad:
            sys.exit("CHECK FAILED: " + "; ".join(bad))
        if L["params"]["walk_fpm"] != MP["walk_fpm"]:
            sys.exit("CHECK FAILED: %s was routed walking %s ft a minute, the map %s" % (p.name, L["params"]["walk_fpm"], MP["walk_fpm"]))
        if TO["params"]["gtfs_sha256"] != L["params"]["gtfs_sha256"]:
            sys.exit("CHECK FAILED: %s was routed on another feed than the convenience map's" % p.name)
        if L["params"]["max_minutes"] != ROUTED_MIN:
            sys.exit("CHECK FAILED: %s was routed up to %s minutes, not %d" % (p.name, L["params"]["max_minutes"], ROUTED_MIN))
        streets[slug(L["area"])] = L["params"]["inputs"]["sf.osm.pbf"]
        if not L["params"].get("freq_starts") and not a.partial:
            sys.exit("CHECK FAILED: %s has no line runs in it (area-scenario-lines.py, then area-scenario-lines-merge.py)" % p.name)
        miss = missing_levers(L)
        if miss and not a.partial:
            sys.exit("CHECK FAILED: %s lacks %d levers the page needs, e.g. %s" % (p.name, len(miss), miss[:5]))
        D = area_data(I, L, SP, veh, lines_csv, mm, outlines, MM)
        checks[L["area"]] = library_checks(None, L, D)
        if a.choose:
            other = area_data(I, read(pathlib.Path(a.choose) / p.name), SP, veh, lines_csv, mm, outlines, MM)
            if other["pairs"] != D["pairs"] or set(other["levers"]) != set(D["levers"]):
                sys.exit("CHECK FAILED: %s: the choosing set has other trips or levels" % p.name)
            choose[slug(L["area"])] = {v: x for v, x in sorted(other["levers"].items()) if x != D["levers"][v]}
        keyidx = D.pop("_keyidx")
        firsts[slug(L["area"])] = D.pop("_first")
        D["run"] = run
        on_map = {**D, "pairs": [p[:3] + [m] + p[4:] for p, m in zip(D["pairs"], D.pop("_map"))]}
        checks[L["area"]]["map"] = mc = map_counts(I, SP, DJ, L["area"], on_map, OC)
        if min(p[8] for p in D["pairs"]) < 0:
            sys.exit("CHECK FAILED: %s has a wait under zero" % L["area"])
        for k in ("commute", "high"):
            for m, (theirs, ours, tol) in mc[k].items():
                if abs(theirs - ours) > tol:
                    sys.exit("CHECK FAILED: %s %s, %s: the planner counts %.1f, the convenience map %.1f (tolerance %.1f)"
                             % (L["area"], k, m, ours, theirs, tol))
        cw, ch = free_count(D, "w"), free_count(D, "h")
        out = SITE / ("%s.json" % slug(L["area"]))
        write_json(str(out), D, separators=(",", ":"), sort_keys=True)
        back = {vid: dict(rows_of(v)) for vid, v in read(out)["levers"].items()}
        for vid, v in L["variants"].items() if rule == "show-up" else ():   # the file reads back to the library's own minutes, every pair the page has
            want = {keyidx[(t, k)]: m for t, part in (("w", "work"), ("h", "high")) for k, m in v[part].items() if (t, k) in keyidx}
            if vid in back and back[vid] != want:
                sys.exit("CHECK FAILED: %s: %s doesn't read back to the library's minutes" % (out.name, vid))
        if out.stat().st_size > MAX_BYTES:
            sys.exit("CHECK FAILED: %s is %d bytes" % (out.name, out.stat().st_size))
        if KP:   # the area dashboard's count for the same neighborhood: Muni as it runs (lib/area_kpis.py), for comparison
            kw, kh = KP["work"]["hood"].get(L["area"]), KP["high"]["hood"].get(L["area"])
            checks[L["area"]]["dashboard"] = {"commute": [kw["convenient"], kw["people"]] if kw else None,
                                              "high": [kh["convenient"], kh["people"]] if kh else None}
        index.append({"area": L["area"], "slug": slug(L["area"]), "kind": L["kind"], "commute": [cw[0], cw[2]], "high": [ch[0], ch[2]],
                      "free": [cw[1], cw[2]], "freeHigh": [ch[1], ch[2]],
                      "lines": len(D["lines"]), "levers": len(D["levers"])})
        print("%s: %d of %d commuters free to choose (%d by Muni alone), %d of %d students (%d), %d levers, %d bytes" % (
            L["area"], cw[1], cw[2], cw[0], ch[1], ch[2], ch[0], len(D["levers"]), out.stat().st_size))
        stack.extend(lever_rows(D))
    with open(OUT / "lever-effects.csv", "w", newline="") as f:   # the stack ranking's rows (lever_rows())
        w = csv.DictWriter(f, fieldnames=list(stack[0].keys()) if stack else ["area"], lineterminator="\n")
        w.writeheader()
        w.writerows(stack)
    if a.choose:
        write_json(str(OUT / "choose-levels.json"), choose, separators=(",", ":"), sort_keys=True)
    write_json(str(OUT / "first-gaps.json"), firsts, separators=(",", ":"), sort_keys=True)   # each trip's first line, half its gap and its key, for muni-routed-plans.mjs
    cal = read(OUT / "calibration.json") if (OUT / "calibration.json").exists() else None
    upd = DJ["updated"]   # the map's read dates
    write_json(str(SITE / "index.json"), {"areas": index, "calibration": cal, "updated": upd, "checks": checks, "run": run, "rule": counting_rule(), "wait": MM.stamp,
                                          "streets": {"today": MP["transit"]["inputs"]["sf.osm.pbf"], "levers": streets}, "gtfs_sha256": TO["params"]["gtfs_sha256"]},
               indent=1, sort_keys=True)


if __name__ == "__main__":
    main()
