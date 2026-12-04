#!/usr/bin/env python3
"""Per Muni trip on the convenience map, the minutes each line's measured excess wait and its measured crowding add to the scheduled trip: out/convenience-map/muni-adjust.json, which convenience-map.py --muni-waits ewt|ewt-crowd adds to the Muni minutes.

    ~/.venvs/sf-works-geo/bin/python tools/travel/muni-actual-waits.py --gtfs muni.zip     # Mac, light
    ~/.venvs/sf-works-geo/bin/python tools/travel/muni-actual-waits.py --check
    python3 tools/travel/muni-actual-waits.py --compare out/convenience-map/map.json out/convenience-map/map-ewt.json ...

Bryan, 2026-12-03, on the convenience map's Muni times: "let's use actual wait times per line from our excess wait
analysis", then crowding as an in-vehicle multiplier of 1.4 from our own 511 occupancy reads, buses only, with 1.2 to
2.3 as the range. The published map stays on the schedule; the adjusted maps are written beside it (map-ewt.json,
map-ewt-crowd-<mult>.json) by convenience-map.py.

THE TRIPS. Every Muni trip the map uses, with the lines it rides:
  * nearest places: transit-only.json's "near" itineraries, which carry their legs [mode, route, points];
  * high schools and commutes: out/convenience-map/muni-legs.json (convenience-map.py --muni-legs, on a VM), R5's
    itinerary for the same pair, each leg with R5's clock time, ride and wait minutes. transit-only.json keeps only
    minutes for these. A pair with no itinerary there is left unadjusted and counted.
  Regional commutes (regional-work.json, other operators) and assigned schools are not adjusted.

EACH RIDE. A leg's first and last points are R5's boarding and alighting stops, snapped to the street. Each is matched
to the stops its route serves within MATCH_M metres in SFMTA's GTFS (the same zip as transit-only.json, checked by
hash), and the trip pattern that serves the boarding stop before the alighting one gives the direction (GTFS
direction_id, 0 outbound, 1 inbound). Its ride minutes: R5's own where muni-legs.json carries them, else the median
scheduled ride between the two stops over that route's trips leaving the boarding stop 8:00 to 8:59 on the service
date. The hour of boarding: R5's clock time where carried, else BOARD_HOUR.

EXCESS WAIT. Added once per boarding (transfers included): the line's weekday excess wait in the boarding hour over the
latest twelve months in data/muni-ewt/summary/heat_line_hour.csv ("last12", periods.txt), TfL's method
(tools/muni/muni-ewt/ewt_aggregate.py: actual average wait minus scheduled average wait from SFMTA's vehicle
positions). R5's minutes already carry the scheduled wait (the matrix's median over the hour as an average rider
meets it; an itinerary's median option often less, so on those trips the sum still runs under the actual wait). A line
with no figure for that hour takes its nearest hour's (NEAREST_HOURS); a line with none is left at its schedule and
counted. A negative figure (buses closer together than scheduled) is applied as measured.

CROWDING. Per bus ride, its ride minutes times the crowded share of the line's weekday reads in that direction and
boarding hour, from data/muni-ewt/optimizer/crowding_levels_hour.csv (tools/muni/muni-ewt/crowding_levels.py, SFMTA's
occupancy_status in 511's vehicle positions): crowded is STANDING_ROOM_ONLY, CRUSHED_STANDING_ROOM_ONLY, FULL or
NOT_ACCEPTING_PASSENGERS. convenience-map.py adds (multiplier - 1) times that sum, so a ride on a line crowded at a
third of its reads counts 1 + 0.4/3 of its minutes at 1.4. Buses only: light rail, the F and cable cars send no
passenger counts in that feed, so their rides stay at the schedule. A line-direction-hour with fewer than MIN_READS
reads is left unadjusted and counted.

Writes per trip [excess wait minutes, crowded ride minutes] or null (no Muni trip), plus coverage counts.
Checks (a failure exits 1 and keeps the old file): transit-only.json's GTFS hash matches --gtfs; every near trip with
minutes has an entry; at least MIN_MATCH of transit legs matched to stops; excess wait per boarding within
-EWT_ABS..EWT_ABS; crowded minutes never above ride minutes. Idempotent: no run date, rounded, keys sorted.
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import collections
import csv
import datetime as dt
import hashlib
import io
import json
import math
import os
import statistics
import zipfile

ROOT = pathlib.Path(paths.ROOT)
OUT = ROOT / "out" / "convenience-map"
TO_FILE = OUT / "transit-only.json"
LEGS_FILE = OUT / "muni-legs.json"
ADJ_FILE = OUT / "muni-adjust.json"
KEYS_FILE = OUT / "muni-legs-keys.json"
# --keys: route a high school or commute pair only where Muni could decide the verdict at the page's default cut or below:
# 2x for schools (convenience-map-core.js C.SCUT, cut2), 1.5x for work, whose car switch moves it to 1.1x
KEY_CUT = {"high": 2.0, "work": 1.5}
EWT_FILE = ROOT / "data/muni-ewt/summary/heat_line_hour.csv"
PERIODS = ROOT / "data/muni-ewt/summary/periods.txt"
CROWD_FILE = ROOT / "data/muni-ewt/optimizer/crowding_levels_hour.csv"
CROWD_DAYS = ROOT / "data/muni-ewt/optimizer/crowding_levels.json"
CROWDED = ("standing_room", "crushed", "full", "not_accepting")
BUS_MODES = {"BUS"}
MATCH_M = 40.0        # a leg end this close to a stop its route serves is that stop (R5 snaps stops to the street; 99% within 16 m on a sample)
BOARD_HOUR = 8        # the hour of boarding where R5's clock time is not carried: departures run 8:00 to 8:59
NEAREST_HOURS = 1     # a line with no excess wait figure in the boarding hour takes one an hour either side
MIN_READS = 60        # crowding_by_hour.py's MIN_LINE_HOUR_READS
MIN_MATCH = 0.97
EWT_ABS = 15.0


def sha16(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for c in iter(lambda: f.read(1 << 20), b""):
            h.update(c)
    return h.hexdigest()[:16]


def read(p):
    with open(p) as f:
        return json.load(f)


def hm(s):
    h, m, sec = (int(x) for x in s.split(":"))
    return h * 3600 + m * 60 + sec


class Gtfs:
    """Stops and the service day's trips of each route, from SFMTA's GTFS zip."""

    def __init__(self, path, day):
        z = zipfile.ZipFile(path)
        rd = lambda n: csv.DictReader(io.TextIOWrapper(z.open(n), "utf-8-sig"))  # noqa: E731
        wd = day.strftime("%A").lower()
        ymd = day.strftime("%Y%m%d")
        active = {r["service_id"] for r in rd("calendar.txt")
                  if r[wd] == "1" and r["start_date"] <= ymd <= r["end_date"]}
        for r in rd("calendar_dates.txt"):
            if r["date"] == ymd:
                (active.add if r["exception_type"] == "1" else active.discard)(r["service_id"])
        if not active:
            sys.exit("CHECK FAILED: no GTFS service on %s" % day)
        self.service = sorted(active)
        self.stop_xy = {r["stop_id"]: (float(r["stop_lon"]), float(r["stop_lat"])) for r in rd("stops.txt")}
        trips = {r["trip_id"]: (r["route_id"], int(r["direction_id"])) for r in rd("trips.txt") if r["service_id"] in active}
        st = collections.defaultdict(list)
        for r in rd("stop_times.txt"):
            if r["trip_id"] in trips:
                st[r["trip_id"]].append((int(r["stop_sequence"]), r["stop_id"], hm(r["arrival_time"]), hm(r["departure_time"])))
        # per route: its stops, and per stop the (trip, position) pairs that serve it
        self.trips = {}
        self.route_stops = collections.defaultdict(set)
        self.at = collections.defaultdict(lambda: collections.defaultdict(list))
        for t, rows in st.items():
            rows.sort()
            route, d = trips[t]
            self.trips[t] = (route, d, rows)
            for i, (_s, sid, _a, _dp) in enumerate(rows):
                self.route_stops[route].add(sid)
                self.at[route][sid].append((t, i))
        self._near = {}

    def near(self, route, x, y):
        """The route's stops within MATCH_M metres of (x, y), nearest first."""
        out = []
        for sid in self.route_stops.get(route, ()):
            sx, sy = self.stop_xy[sid]
            d = math.hypot((sx - x) * 111320 * math.cos(math.radians(y)), (sy - y) * 110574)
            if d <= MATCH_M:
                out.append((d, sid))
        return [s for _d, s in sorted(out)]

    def ride(self, route, xy0, xy1, board_s=None):
        """(direction, scheduled ride minutes, boarding seconds) for a ride on route between the stops nearest xy0 and
        xy1, or None. The ride: the trip leaving the boarding stop first at or after board_s, else the median over
        trips leaving it 8:00 to 8:59."""
        key = (route, xy0, xy1, board_s)
        if key not in self._near:
            self._near[key] = self._ride(route, xy0, xy1, board_s)
        return self._near[key]

    def _ride(self, route, xy0, xy1, board_s):
        b, a = self.near(route, *xy0), self.near(route, *xy1)
        if not b or not a:
            return None
        aset = set(a)
        for sb in b:   # nearest boarding stop first
            cand = []
            for t, i in self.at[route][sb]:
                _r, d, rows = self.trips[t]
                for j in range(i + 1, len(rows)):
                    if rows[j][1] in aset:
                        cand.append((rows[i][3], (rows[j][2] - rows[i][3]) / 60.0, d, a.index(rows[j][1])))
                        break
            if not cand:
                continue
            best_a = min(c[3] for c in cand)   # the nearest alighting stop that any trip reaches
            cand = [c for c in cand if c[3] == best_a]
            if board_s is not None:
                later = sorted(c for c in cand if c[0] >= board_s)
                if later:
                    c = later[0]
                    return c[2], c[1], c[0]
            hour = [c for c in cand if 8 * 3600 <= c[0] < 9 * 3600] or cand
            rides = sorted(c[1] for c in hour)
            dirs = collections.Counter(c[2] for c in hour)
            return dirs.most_common(1)[0][0], statistics.median(rides), None
        return None


def ewt_table():
    per = {}
    for r in csv.DictReader(open(EWT_FILE)):
        if r["per"] == "last12" and r["ewt"] not in ("", None):
            per[(r["route"], int(r["hr"]))] = float(r["ewt"])
    return per


def crowd_table():
    out = {}
    for r in csv.DictReader(open(CROWD_FILE)):
        if r["day_type"] != "weekday":
            continue
        n = int(r["reads"])
        out[(r["line"], int(r["direction"]), int(r["hour"]))] = (sum(int(r[k]) for k in CROWDED) / n if n else None, n)
    return out


def adjust(a):
    TO = read(TO_FILE)
    gsha = sha16(a.gtfs)
    if gsha != TO["params"]["gtfs_sha256"]:
        sys.exit("CHECK FAILED: --gtfs is %s, transit-only.json was routed on %s" % (gsha, TO["params"]["gtfs_sha256"]))
    day = dt.date.fromisoformat(TO["params"]["departure"][:10])
    G = Gtfs(a.gtfs, day)
    E, CR = ewt_table(), crowd_table()
    L = read(LEGS_FILE) if LEGS_FILE.exists() else None
    if L is not None and (L["params"]["gtfs_sha256"] != gsha or L["params"]["departure"] != TO["params"]["departure"]):
        sys.exit("CHECK FAILED: muni-legs.json was routed on another feed or departure")
    cov = collections.Counter()
    by_line = collections.defaultdict(collections.Counter)
    r5_vs_gtfs = []

    def ewt_of(route, hr):
        for dh in [0] + [s * k for k in range(1, NEAREST_HOURS + 1) for s in (1, -1)]:
            if (route, hr + dh) in E:
                return E[(route, hr + dh)], dh
        return None, None

    def trip(legs):
        """[excess wait, crowded ride minutes] for one itinerary's legs."""
        ew, cm = 0.0, 0.0
        for leg in legs:
            mode, route, c = leg[0], leg[1], leg[2]
            if mode == "WALK":
                continue
            cov["boardings"] += 1
            by_line[route]["boardings"] += 1
            r5_dep, r5_ride = (leg[3], leg[4]) if len(leg) > 3 else (None, None)
            board_s = hm(r5_dep + ":00") if r5_dep else None
            g = G.ride(route, (c[0], c[1]), (c[-2], c[-1]), board_s)
            if g is None:
                cov["unmatched"] += 1
                by_line[route]["unmatched"] += 1
            if r5_ride is not None and g is not None:
                r5_vs_gtfs.append(g[1] - r5_ride)
            ride = r5_ride if r5_ride is not None else (g[1] if g else None)
            hr = int(r5_dep[:2]) if r5_dep else BOARD_HOUR
            e, dh = ewt_of(route, hr)
            if e is None:
                cov["no_ewt"] += 1
                by_line[route]["no_ewt"] += 1
            else:
                ew += e
                cov["ewt_hour_moved" if dh else "ewt_hour"] += 1
                cov["hour_%02d" % hr] += 1
            if mode not in BUS_MODES:
                cov["not_bus"] += 1
                by_line[route]["not_bus"] += 1
                continue
            sh = CR.get((route, g[0], hr)) if g else None
            if sh is None or sh[0] is None or sh[1] < MIN_READS or ride is None:
                cov["bus_no_crowding"] += 1
                by_line[route]["bus_no_crowding"] += 1
                continue
            cov["bus_crowding"] += 1
            cm += ride * sh[0]
        return [round(ew, 2), round(cm, 2)]

    out = {"near": {}, "high": None, "work": None}
    for k, rows in sorted(TO["near"].items()):
        out["near"][k] = [None if x is None else trip(x["legs"]) for x in rows]
    cov_near = dict(cov)
    nb = len(TO["geoid"])
    if L is not None:
        routed = set(L["params"]["keys"]) if L["params"].get("keys") is not None else None
        if routed is None:
            sys.exit("CHECK FAILED: muni-legs.json does not list the pairs it routed")
        out["high"] = [[None] * len(r) for r in TO["high"]]
        miss_h = miss_w = 0
        for b in range(nb):
            for j, v in enumerate(TO["high"][b]):
                if v is None:
                    continue
                legs = L["high"].get("%d|%d" % (b, j))
                if legs is None:
                    miss_h += ("h|%d|%d" % (b, j)) in routed
                    continue
                out["high"][b][j] = trip(legs["legs"])
        out["work"] = [None] * len(TO["work"])
        for i, v in enumerate(TO["work"]):
            if v is None or v == 0:
                continue
            legs = L["work"].get(str(i))
            if legs is None:
                miss_w += ("w|%d" % i) in routed
                continue
            out["work"][i] = trip(legs["legs"])
        cov["high_no_itinerary"], cov["work_no_itinerary"] = miss_h, miss_w
        cov["high_routed"] = sum(k[0] == "h" for k in routed)
        cov["work_routed"] = sum(k[0] == "w" for k in routed)
    lines_used = sorted(by_line)
    out["coverage"] = {
        "near_only": cov_near, "all": dict(sorted(cov.items())),
        "lines": {r: dict(sorted(by_line[r].items())) for r in lines_used},
        "lines_without_ewt": [r for r in lines_used if by_line[r]["no_ewt"]],
        "bus_lines_without_crowding": [r for r in lines_used if by_line[r]["bus_no_crowding"]],
        "r5_ride_minus_gtfs_ride": None if not r5_vs_gtfs else {
            "n": len(r5_vs_gtfs), "median": round(statistics.median(r5_vs_gtfs), 2),
            "p05": round(sorted(r5_vs_gtfs)[len(r5_vs_gtfs) // 20], 2),
            "p95": round(sorted(r5_vs_gtfs)[len(r5_vs_gtfs) * 19 // 20], 2)},
    }
    out["params"] = {"gtfs_sha256": gsha, "service_day": day.isoformat(), "gtfs_service_ids": G.service,
                     "ewt": "%s, weekday, %s" % (EWT_FILE.relative_to(ROOT), open(PERIODS).read().split("\n")[1].strip()),
                     "crowding": "%s, weekday, %d complete days" % (CROWD_FILE.relative_to(ROOT),
                                                                    len(read(CROWD_DAYS)["complete_days"]["weekday"])),
                     "crowded_levels": list(CROWDED), "bus_modes": sorted(BUS_MODES), "match_m": MATCH_M,
                     "board_hour": BOARD_HOUR, "min_reads": MIN_READS,
                     "legs": None if L is None else L["params"]}
    return out


def checks(d):
    bad = []
    c = d["coverage"]["all"]
    if c["boardings"] and 1 - c.get("unmatched", 0) / c["boardings"] < MIN_MATCH:
        bad.append("only %.1f%% of rides matched to stops" % (100 - 100 * c.get("unmatched", 0) / c["boardings"]))
    TO = read(TO_FILE)
    for k, rows in d["near"].items():
        for x, t in zip(rows, TO["near"][k]):
            if (x is None) != (t is None):
                bad.append("near %s: a trip and its adjustment disagree on being there" % k)
                break
    for grp in ("near", "high", "work"):
        v = d[grp]
        if v is None:
            continue
        flat = [x for r in v.values() for x in r] if grp == "near" else (
            [x for r in v for x in r] if grp == "high" else v)
        for x in flat:
            if x is not None and (abs(x[0]) > EWT_ABS * 4 or x[1] < 0 or x[1] > 60):
                bad.append("%s: an adjustment out of range %s" % (grp, x))
                break
    return bad


def keys():
    """The high school and commute pairs whose verdict at the page's default cut (KEY_CUT) or below can turn on the
    Muni minutes: Muni within KEY_CUT of the car. The comfortable walk doesn't rule a pair out, since at a stricter
    comfort tier the walk can be slower than Muni (convenience-map.py TIERS). An adjustment only adds minutes (and so
    does scoring the walk legs' comfort, convenience-map.py --muni-walk), so any other pair keeps its verdict at those
    cuts; their minutes stay on the schedule. convenience-map.py --muni-legs routes the same pairs for the walk legs. The car is the build's: drive plus each end's parking, the home end taken at its block group's longest."""
    TO, HM, HS, R = read(TO_FILE), read(OUT / "high.json"), read(OUT / "high-schools.json"), read(OUT / "routes.json")
    C = read(ROOT / "site/data/street-roles/commutes.json")
    H, tor = HM["minutes"], HM["t_orig"]

    def rmin(t):
        if t is None:
            return None
        t = t + 0.5 if float(t).is_integer() else t
        return t if t <= 60 else None
    out = []
    for b in range(len(TO["geoid"])):
        for j, _n in HS["zips"].get(HS["block_zip"][b] or "", []):
            t, c = rmin(TO["high"][b][j]), H["car_moving"][b][j]
            if t is None or c is None:
                continue
            if t <= KEY_CUT["high"] * (c + tor[b]):
                out.append("h|%d|%d" % (b, j))
    far = {}
    for bi, g in enumerate(TO["geoid"]):
        far[g[:12]] = max(far.get(g[:12], 0.0), tor[bi])
    for i, (o, _w, _n) in enumerate(R["work"]["pairs"]):
        t, c = rmin(TO["work"][i]), R["work"]["car_moving"][i]
        if t is None or not c:
            continue
        if t <= KEY_CUT["work"] * (c + R["work"]["t_dest"][i] + far[C["bg"][o]]):
            out.append("w|%d" % i)
    return {"cut": KEY_CUT, "keys": out}


SCHOOL = {"elementary", "middle", "high"}


def headline(d, car=False):
    """The page's headline per trip type, as convenience-map-core.js recount() counts it for the whole city with every
    mode checked: residents whose best comfortable option is within the cut, schools at 2x (cut2; high school weighted
    by students), work as work_commuter_share; with the car switch, trips other than school at 1.1x. Percent."""
    best, out = len(d["modes"]), {}
    for ki, (k, _l) in enumerate(d["kinds"]):
        if k == "work":
            out[k] = 100 * (d["cut1.1"] if car else d)["work_commuter_share"]
            continue
        y = n = 0.0
        for i, p in enumerate(d["pop"]):
            x = d["rows"][i][ki]
            if not x:
                continue
            if k == "high":
                w = d["school"]["high"]["students"][i] or 0
                n += w
                y += w * (d["cut2"]["high_share"]["best"][i] or 0)
                continue
            cut = 2.0 if k in SCHOOL else (1.1 if car else 1.5)
            n += p
            y += p if x[best] is not None and x[best] <= cut + 1e-9 else 0
        out[k] = 100 * y / n if n else None
    return out


def compare(files):
    maps = [(os.path.basename(f), read(f)) for f in files]
    for car in (False, True):
        cols = [(n, headline(d, car)) for n, d in maps]
        print("\n%s | %s" % ("car switch on" if car else "default cuts", " | ".join(n for n, _ in cols)))
        for k in cols[0][1]:
            print("%-11s | %s" % (k, " | ".join("%.1f" % c[k] for _, c in cols)))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--gtfs", help="SFMTA's GTFS zip transit-only.json was routed on")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--keys", action="store_true", help="write muni-legs-keys.json, the pairs --muni-legs routes")
    ap.add_argument("--compare", nargs="+", metavar="MAP", help="print the page's headline per trip type for each map file")
    a = ap.parse_args()
    if a.compare:
        return compare(a.compare)
    from lib.stable import write_json
    if a.keys:
        k = keys()
        print("%d high school and %d commute pairs" % (sum(x[0] == "h" for x in k["keys"]),
                                                      sum(x[0] == "w" for x in k["keys"])), file=sys.stderr)
        return write_json(str(KEYS_FILE), k, separators=(",", ":"))
    if a.check:
        d = read(ADJ_FILE)
    else:
        if not a.gtfs:
            ap.error("--gtfs is required")
        d = adjust(a)
    bad = checks(d)
    for b in bad:
        print("CHECK FAILED:", b, file=sys.stderr)
    if bad:
        sys.exit(1)
    if not a.check:
        write_json(str(ADJ_FILE), d, separators=(",", ":"), sort_keys=True)
    print(json.dumps(d["coverage"]["all"]), file=sys.stderr)
    print("lines without excess wait:", d["coverage"]["lines_without_ewt"], file=sys.stderr)
    print("bus lines without crowding:", d["coverage"]["bus_lines_without_crowding"], file=sys.stderr)
    print("R5 ride minus GTFS ride:", d["coverage"]["r5_ride_minus_gtfs_ride"], file=sys.stderr)


if __name__ == "__main__":
    main()
