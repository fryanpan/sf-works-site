#!/usr/bin/env python3
"""Per Muni trip on the convenience map, the minutes each line's measured excess wait and its measured crowding add to the scheduled trip, for one time of day: out/convenience-map/muni-adjust.json (AM peak) or out/convenience-map-periods/<period>/muni-adjust.json, which convenience-map.py adds to the Muni minutes.

    ~/.venvs/sf-works-geo/bin/python tools/travel/muni-actual-waits.py --gtfs muni.zip [--period md]    # light
    ~/.venvs/sf-works-geo/bin/python tools/travel/muni-actual-waits.py --check [--period md]
    python3 tools/travel/muni-actual-waits.py --compare out/convenience-map/map-schedule.json out/convenience-map/map.json

Bryan, 2026-12-03, on the convenience map's Muni times: "let's use actual wait times per line from our excess wait
analysis". Then, Bryan on 2026-12-05: "Add real waits and crowding based on
time of day to the convenience map. And update convenience map to use different times of day (i.e. AM peak, PM peak,
etc.)". So the published map adds both, in every period convenience-map.py --period routes (lib/traffic_periods.py
TRIP_HOURS); convenience-map.py --muni-waits schedule writes the schedule-only map-schedule.json for comparison.

THE TRIPS, AND WHICH ONE A RIDER TAKES. Bryan, 2026-12-05, on switching the map to actual waits: "Re-route, then switch". For
each pair the map routes (convenience-map.py _itins(), in each R5 worker), R5 lists its itinerary options over the
hour's departures. Every option that rides gets its own lines' excess waits and crowding (Adjuster), and the pair's Muni
trip is the median option by those adjusted minutes, as a rider who knows which lines run late or full would choose;
its legs are the ones the page draws. The pair's adjustment is that median less the median of the same options on the
schedule, so the schedule setting keeps its minutes, and a high school or commute pair's matrix minutes get the same
difference. Each trip is written as [excess wait, crowding at the multiplier, crowding on MTC's bands]:
median(schedule + excess wait) - median(schedule), then median(schedule + excess wait + crowding) - median(schedule +
excess wait) for each crowding setting. A median can only rise when every option's minutes do, so the crowding terms
are never negative.
  * nearest places: transit-only.json's "near" itineraries (convenience-map.py --transit-only);
  * high schools and commutes: muni-legs.json (convenience-map.py --muni-legs), every pair (a scenario build's, the pairs
    --keys lists). A pair with no
    itinerary there is left on the schedule and counted.
  Regional commutes (regional-work.json, other operators) and assigned schools are not adjusted.

EACH RIDE. R5's own: the ride's GTFS route, its trip pattern's GTFS direction_id, its boarding clock time and its ride
minutes on the schedule.

TIMED ARRIVAL. Bryan, 2026-12-14: "Okay, switch to timed arrival please for buses that are less frequent than 12
minutes. Please also do this for the convenience map." R5 times a trip from every departure minute of the hour and
takes the median minute, so the wait at the first stop is a rider's who arrives at random. Where the trip's first ride
is on a line-hour that runs less often than every 12 minutes (lib/timed_wait.py says which, from heat_line_hour.csv for
Muni; Caltrain always, BART never), the rider times their trip instead: that option's wait at the first stop is
2 minutes and the wait at home before it isn't counted (lib/r5_fast.py fastest_trip(), Adjuster.timed_first()). A
transfer's wait is the timetable's connection, which R5 already times, so it is left as R5 has it. The pair's timed
trip is the median minute over those options, and the excess wait and crowding are added to it. muni-adjust.json's
fourth term per trip is that timing: median(timed) - median(schedule), never above 2 minutes a trip; --muni-waits
schedule leaves it out, for comparison.

EXCESS WAIT. Added once per boarding (transfers included): the line's weekday excess wait in the boarding hour over the
latest twelve months in data/muni-ewt/summary/heat_line_hour.csv ("last12", periods.txt), TfL's method
(tools/muni/muni-ewt/ewt_aggregate.py: actual average wait minus scheduled average wait from SFMTA's vehicle
positions). A line with no figure for that hour takes its nearest hour's (NEAREST_HOURS); a line with none is left at
its schedule and counted. A negative figure (buses closer together than scheduled) is applied as measured.

CROWDING. Bryan, 2026-12-03, on counting a crowded ride's minutes at 1.4: "And 1.4 sounds
fine." A bus ride's minutes count CROWD_MULT (1.4; convenience-map.py --crowd-mult) times over the share of the line's
weekday 511 occupancy reads in that direction and boarding hour at standing room only or fuller (CROWDED; data/muni-ewt/
optimizer/crowding_levels_hour.csv, tools/muni/muni-ewt/crowding_levels.py): a ride crowded on every read adds 40% of
its minutes, one crowded on a quarter of reads 10%. 1.4 is MTC tm2py's weight where seats run out, between Wardman and
Whelan (2011)'s 1.19 for a seat in a crowded car and 2.32 for standing. Written beside it, for comparison only
(convenience-map.py --muni-waits ewt-ukdft): MTC Travel Model One's transit crowding metric
(github.com/BayAreaMetro/travel-model-one, utilities/RTP/metrics/transitcrowding.py, "crowdingfactor_ukdft"), seated
and standing factors by load band (UKDFT_BANDS), with each 511 level read as a load (LEVEL_LOAD, [inference — mine]).
Buses only: light rail, the F and cable cars send no passenger counts in that feed, so their rides carry no crowding.
A line-direction-hour with fewer than MIN_READS reads is left unadjusted and counted.

Writes per trip four adjustments, [excess wait, crowding at the multiplier, crowding on MTC's bands, timed arrival]
(the first is now median(timed + excess wait) - median(timed)), or null (no Muni trip), plus coverage counts over each picked trip's rides
(boardings, rail_schedule, no_ewt, not_bus, bus_no_dir, bus_no_reads, bus_crowding) and trips the adjustment pushes past LIMIT_MIN
(past_limit_*), which drop off the map as no Muni trip.
Checks (a failure exits 1 and keeps the old file): transit-only.json's and muni-legs.json's GTFS hash matches --gtfs;
every trip carries an adjustment made with this Adjuster (its key), so a file routed before can't pass; a direction on
at least MIN_MATCH of bus rides; excess wait per trip within -4 EWT_ABS..4 EWT_ABS (a trip boards up to about four
times); crowding never negative or above (the top factor - 1) times 60 minutes. Idempotent: no run date, rounded, keys
sorted.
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
import os
import zipfile

ROOT = pathlib.Path(paths.ROOT)
from lib import timed_wait, traffic_periods  # noqa: E402
PERIOD = traffic_periods.DEFAULT
OUT = ROOT / "out" / "convenience-map"
TO_FILE = OUT / "transit-only.json"
LEGS_FILE = OUT / "muni-legs.json"
ADJ_FILE = OUT / "muni-adjust.json"
KEYS_FILE = OUT / "muni-legs-keys.json"
# --keys: route a high school or commute pair only where Muni could decide the verdict at the page's default cut or below:
# 2x for schools (convenience-map-core.js C.SCUT, cut2), 1.5x for work, whose driving selector also goes to 1.1x and 2.4x.
# At 2.4x a commute between 1.5x and 2.4x on Muni keeps its scheduled minutes: routing those 37,000 pairs takes over an
# hour per period and moves work's 2.4x share by about 0.5 points (2026-12-10, at the routed pairs' middle adjustment).
KEY_CUT = {"high": 2.0, "work": 1.5}
EWT_FILE = ROOT / "data/muni-ewt/summary/heat_line_hour.csv"
PERIODS = ROOT / "data/muni-ewt/summary/periods.txt"
CROWD_FILE = ROOT / "data/muni-ewt/optimizer/crowding_levels_hour.csv"
CROWD_DAYS = ROOT / "data/muni-ewt/optimizer/crowding_levels.json"
CROWDED = ("standing_room", "crushed", "full", "not_accepting")
# MTC Travel Model One transitcrowding.py: (load factor from, seated factor, standing factor)
UKDFT_BANDS = ((1.0, 1.08, 1.50), (1.2, 1.23, 1.67), (1.4, 1.38, 1.85), (1.6, 1.53, 2.02), (1.8, 1.68, 2.20),
               (2.0, 1.83, 2.37))
LEVEL_LOAD = {"standing_room": 1.1, "crushed": 1.7, "full": 2.0, "not_accepting": 2.0}   # [inference — mine]


def ukdft_factor(load):
    """MTC's crowdingfactor_ukdft at a load factor: seated riders at the band's seated factor, the rest standing at its
    standing factor, averaged over everyone on board; 1.0 with seats free."""
    if load < 1.0:
        return 1.0
    _l, sit, stand = [b for b in UKDFT_BANDS if load >= b[0] - 1e-9][-1]
    return (sit + (load - 1.0) * stand) / load


LEVEL_FACTOR = {k: round(ukdft_factor(v), 4) for k, v in LEVEL_LOAD.items()}
BUS_MODES = {"BUS"}
# BART and Caltrain (convenience-map.py --rail): a ride on either waits by its own timetable, which R5 already times,
# and gets none of Muni's measured excess wait or crowding (neither railroad publishes real-time crowding; the scope
# note, 2026-12-08). A ride is theirs by its route id's prefix (tools/travel/rail-gtfs.py prefixes every route) or by
# its mode: Muni runs no SUBWAY or RAIL route types (its Metro is TRAM), and BART's own route ids "1" to "20" are Muni's.
RAIL_PREFIXES = ("BART:", "CT:")
RAIL_MODES = {"SUBWAY", "RAIL"}
CROWD_MULT = 1.4      # Bryan, 2026-12-03: "And 1.4 sounds fine." (module docstring, CROWDING)
ADJ_VERSION = 2       # 2: timed arrival on line-hours less frequent than every 12 minutes (lib/timed_wait.py). Bump when Adjuster's arithmetic changes: Adjuster.key() is part of the R5 itinerary cache key
#                       (not bumped for RAIL_*: they change no Muni-only answer, and a cache routed with rail feeds
#                       hashes those feeds, so none predates the rule)
TIMED_SAVE_MAX = 60   # a trip's timing can't take off more minutes than this (checks())
LIMIT_MIN = 60        # convenience-map.py LIMIT_MIN: a trip the adjustment pushes past it drops off the map, counted here
NEAREST_HOURS = 1     # a line with no excess wait figure in the boarding hour takes one an hour either side
MIN_READS = 60        # crowding_by_hour.py's MIN_LINE_HOUR_READS
MIN_MATCH = 0.97      # bus rides with a GTFS direction_id, at least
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


def service_ids(path, day):
    """The GTFS service ids running on day, from SFMTA's GTFS zip."""
    z = zipfile.ZipFile(path)
    rd = lambda n: csv.DictReader(io.TextIOWrapper(z.open(n), "utf-8-sig"))  # noqa: E731
    wd = day.strftime("%A").lower()
    ymd = day.strftime("%Y%m%d")
    active = {r["service_id"] for r in rd("calendar.txt") if r[wd] == "1" and r["start_date"] <= ymd <= r["end_date"]}
    for r in rd("calendar_dates.txt"):
        if r["date"] == ymd:
            (active.add if r["exception_type"] == "1" else active.discard)(r["service_id"])
    if not active:
        sys.exit("CHECK FAILED: no GTFS service on %s" % day)
    return sorted(active)


def ewt_table():
    per = {}
    for r in csv.DictReader(open(EWT_FILE)):
        if r["per"] == "last12" and r["ewt"] not in ("", None):
            per[(r["route"], int(r["hr"]))] = float(r["ewt"])
    return per


def crowd_table():
    """{(line, direction, hour): (share of weekday reads crowded, MTC's extra minutes per scheduled minute, reads)}."""
    out = {}
    for r in csv.DictReader(open(CROWD_FILE)):
        if r["day_type"] != "weekday":
            continue
        n = int(r["reads"])
        out[(r["line"], int(r["direction"]), int(r["hour"]))] = (
            sum(int(r[k]) for k in CROWDED) / n if n else None,
            sum(int(r[k]) * (LEVEL_FACTOR[k] - 1.0) for k in CROWDED) / n if n else None, n)
    return out


class Adjuster:
    """Each R5 option's extra minutes from its rides' measured excess waits and crowding (module docstring). Built once
    and pickled into each R5 worker (convenience-map.py _itins(), lib/r5_fast.py median_riding_itineraries())."""

    def __init__(self, crowd_mult=CROWD_MULT):
        self.mult = float(crowd_mult)
        self.E = ewt_table()
        self.CR = crowd_table()
        self.T = timed_wait.line_hour_table(EWT_FILE)

    def key(self):
        """What an itinerary picked with this Adjuster depends on, for the R5 cache key."""
        h = hashlib.sha256()
        for f in (EWT_FILE, CROWD_FILE):
            h.update(pathlib.Path(f).read_bytes())
        h.update(json.dumps([ADJ_VERSION, self.mult, NEAREST_HOURS, MIN_READS, sorted(BUS_MODES), list(CROWDED),
                             LEVEL_LOAD, timed_wait.TIMED_HEADWAY_MIN, timed_wait.TIMED_WAIT_MIN,
                             timed_wait.LOW_FREQ_SHARE, sorted(timed_wait.RAIL_TIMED.items())]).encode())
        return h.hexdigest()

    def params(self):
        return {"crowd_mult": self.mult, "crowded_levels": list(CROWDED), "level_load": LEVEL_LOAD,
                "level_factor": LEVEL_FACTOR, "bus_modes": sorted(BUS_MODES), "min_reads": MIN_READS,
                "nearest_hours": NEAREST_HOURS, "version": ADJ_VERSION,
                "timed": {"headway_over_min": timed_wait.TIMED_HEADWAY_MIN, "wait_min": timed_wait.TIMED_WAIT_MIN,
                          "low_freq_share": timed_wait.LOW_FREQ_SHARE, "rail": timed_wait.RAIL_TIMED,
                          "source": "lib/timed_wait.py (Bryan, 2026-12-14)"}}

    def ewt(self, route, hr):
        for dh in [0] + [s * k for k in range(1, NEAREST_HOURS + 1) for s in (1, -1)]:
            if (route, hr + dh) in self.E:
                return self.E[(route, hr + dh)], dh
        return None, None

    def timed_first(self, route, mode, board_s):
        """True when a trip whose first ride is this one is timed (lib/timed_wait.py): BART and Caltrain by
        RAIL_TIMED, a Muni line by its line-hour in heat_line_hour.csv (an hour either side when that hour has no row,
        as ewt()), and False for a line with no row, which keeps R5's random-arrival wait."""
        r = timed_wait.rail_timed(route)
        if r is not None:
            return r
        if mode in RAIL_MODES:
            return False
        hr = int(board_s // 3600)
        for dh in [0] + [s * k for k in range(1, NEAREST_HOURS + 1) for s in (1, -1)]:
            v = self.T.get((route, hr + dh))
            if v is not None:
                return v[1]
        return False

    def rides(self, rides, cov=None):
        """(excess wait, crowding at the multiplier, crowding on MTC's bands) minutes for one option's rides
        [(GTFS route, mode, direction_id or None, boarding seconds after midnight, ride minutes)]; cov, a Counter,
        counts what each ride got."""
        cov = collections.Counter() if cov is None else cov
        ew = cf = cu = 0.0
        for route, mode, d, board_s, ride in rides:
            hr = int(board_s // 3600)
            cov["boardings"] += 1
            if str(route).startswith(RAIL_PREFIXES) or mode in RAIL_MODES:
                cov["rail_schedule"] += 1
                continue
            e, dh = self.ewt(route, hr)
            if e is None:
                cov["no_ewt"] += 1
            else:
                ew += e
                cov["ewt_hour_moved" if dh else "ewt_hour"] += 1
            if mode not in BUS_MODES:
                cov["not_bus"] += 1
                continue
            if d is None:
                cov["bus_no_dir"] += 1
                continue
            c = self.CR.get((route, d, hr))
            if c is None or c[0] is None or c[2] < MIN_READS:
                cov["bus_no_reads"] += 1
                continue
            cov["bus_crowding"] += 1
            cf += ride * c[0] * (self.mult - 1.0)
            cu += ride * c[1]
        return ew, cf, cu


def adjust(a):
    TO = read(TO_FILE)
    gsha = sha16(a.gtfs)
    if gsha != TO["params"]["gtfs_sha256"]:
        sys.exit("CHECK FAILED: --gtfs is %s, transit-only.json was routed on %s" % (gsha, TO["params"]["gtfs_sha256"]))
    day = dt.date.fromisoformat(TO["params"]["departure"][:10])
    L = read(LEGS_FILE) if LEGS_FILE.exists() else None
    if L is not None and (L["params"]["gtfs_sha256"] != gsha or L["params"]["departure"] != TO["params"]["departure"]
                          or L["params"].get("rail") != TO["params"].get("rail")):
        sys.exit("CHECK FAILED: muni-legs.json was routed on another feed, rail feeds or departure")
    ak = TO["params"].get("muni_adjust", {}).get("key")
    if ak is None:
        sys.exit("CHECK FAILED: transit-only.json was routed without measured waits (rerun convenience-map.py --transit-only)")
    if L is not None and L["params"].get("muni_adjust", {}).get("key") != ak:
        sys.exit("CHECK FAILED: muni-legs.json and transit-only.json were routed with other waits or crowding")
    cov = collections.Counter()

    def take(x):
        if "adj" not in x:
            sys.exit("CHECK FAILED: a trip with no adjustment: routed by older code (rerun --transit-only, --muni-legs)")
        cov.update(x["cov"])
        return x["adj"]

    def past(t, adj, grp):
        """Count a trip on time by the schedule that the adjustment pushes past LIMIT_MIN (convenience-map.py tnear and
        tpair, with its whole-minute midpoint for the matrix's minutes)."""
        if t is None or adj is None:
            return
        t = t + 0.5 if grp != "near" and float(t).is_integer() else t
        if t <= LIMIT_MIN < round(t + adj[0] + adj[1] + (adj[3] if len(adj) > 3 else 0.0), 1):
            cov["past_limit_" + grp] += 1

    bound = timed_save_bound()

    def pair_take(t, legs):
        """take(), with a school or commute pair's timing clipped to its matrix minute t (the 2026-12-14 Fable
        review): the pair's minutes are R5's matrix median, which can be a faster trip or the walk, so timing can
        bring them down only to the picked itinerary's own timed median (its schedule median plus the timing)."""
        ad = list(take(legs))
        if len(ad) > 3:
            clip = clip_pair_timing(t, legs.get("min"), ad[3])
            cov["timed_clipped"] += clip != ad[3]
            ad[3] = clip
        return ad

    out = {"near": {}, "high": None, "work": None}
    for k, rows in sorted(TO["near"].items()):
        out["near"][k] = [None if x is None else take(x) for x in rows]
        # the near trips are routed in full, so they show whether keys()' bound on what timing saves held
        cov["timed_over_bound"] += sum(1 for ad in out["near"][k] if ad is not None and len(ad) > 3 and -ad[3] > bound)
        cov["timed_near"] += sum(1 for ad in out["near"][k] if ad is not None and len(ad) > 3 and ad[3] < 0)
        for x, ad in zip(rows, out["near"][k]):
            past(None if x is None else x["min"], ad, "near")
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
                out["high"][b][j] = pair_take(v, legs)
                past(v, out["high"][b][j], "high")
        out["work"] = [None] * len(TO["work"])
        for i, v in enumerate(TO["work"]):
            if v is None or v == 0:
                continue
            legs = L["work"].get(str(i))
            if legs is None:
                miss_w += ("w|%d" % i) in routed
                continue
            out["work"][i] = pair_take(v, legs)
            past(v, out["work"][i], "work")
        cov["high_no_itinerary"], cov["work_no_itinerary"] = miss_h, miss_w
        cov["high_routed"] = sum(k[0] == "h" for k in routed)
        cov["work_routed"] = sum(k[0] == "w" for k in routed)
    out["coverage"] = {"near_only": cov_near, "all": dict(sorted(cov.items()))}
    if cov["timed_over_bound"] and L is not None and L["params"].get("cut", True):   # only a cut build (--legs-keys) left pairs out
        print("note: %d of %d timed nearest-place trips save more than keys()' bound of %.1f minutes, so some school and "
              "commute pairs past the cut may be left on the schedule" % (cov["timed_over_bound"], cov["timed_near"], bound),
              file=sys.stderr)
    rail = rail_feeds(TO["params"].get("rail"))
    if rail:   # RAIL_TIMED and RAIL_SWT_MAX still hold on the feeds this build routed on (lib/timed_wait.py)
        hr = traffic_periods.TRIP_HOURS[PERIOD]
        bad = timed_wait.rail_check(rail, day, range(hr - NEAREST_HOURS, hr + NEAREST_HOURS + 1))
        if bad:
            sys.exit("CHECK FAILED: " + "; ".join(bad))
    out["params"] = dict(TO["params"]["muni_adjust"]["params"], **{
        "gtfs_sha256": gsha, "service_day": day.isoformat(), "gtfs_service_ids": service_ids(a.gtfs, day),
        "ewt": "%s, weekday, %s" % (EWT_FILE.relative_to(ROOT), open(PERIODS).read().split("\n")[1].strip()),
        "crowding": "%s, weekday, %d complete days" % (CROWD_FILE.relative_to(ROOT),
                                                       len(read(CROWD_DAYS)["complete_days"]["weekday"])),
        "crowding_source": "%sx a crowded minute (Bryan, 2026-12-03), scaled by the share of reads crowded" %
                           TO["params"]["muni_adjust"]["params"]["crowd_mult"],
        "crowding_alt": "MTC Travel Model One transitcrowding.py crowdingfactor_ukdft",
        "key": ak, "period": PERIOD, "legs": None if L is None else L["params"]})
    return out


def clip_pair_timing(t, sched, timing):
    """A school or commute pair's timing term for its matrix minute t (whole minutes at their midpoint, as tpair()):
    the pair's timed minutes are the quicker of t and the itinerary's timed median (its schedule median sched plus
    timing), so timing never takes the pair below the timed itinerary. A rise (timing over 0) is kept as it is."""
    if timing >= 0 or sched is None or t is None:
        return timing
    t = t + 0.5 if float(t).is_integer() else t
    return round(min(t, sched + timing) - t, 2)


def rail_feeds(rp):
    """{route id prefix: GTFS zip} for the BART and Caltrain feeds a build routed on (rail params' feeds, the zips in
    tools/travel/rail-gtfs.py's cache), or {} when none are on this machine."""
    names = {"bart": "BART:", "caltrain": "CT:"}
    out = {}
    for n in sorted(((rp or {}).get("feeds") or {})):
        z = ROOT / ".cache" / "rail-gtfs" / ("%s.zip" % n)
        if n in names and z.exists():
            out[names[n]] = str(z)
    return out


def checks(d):
    bad = []
    c = d["coverage"]["all"]
    bus = c.get("boardings", 0) - c.get("not_bus", 0)
    if bus and 1 - c.get("bus_no_dir", 0) / bus < MIN_MATCH:
        bad.append("only %.1f%% of bus rides have a direction" % (100 - 100 * c.get("bus_no_dir", 0) / bus))
    TO = read(TO_FILE)
    for k, rows in d["near"].items():
        for x, t in zip(rows, TO["near"][k]):
            if (x is None) != (t is None):
                bad.append("near %s: a trip and its adjustment disagree on being there" % k)
                break
    top = max(d["params"]["crowd_mult"], max(LEVEL_FACTOR.values())) - 1
    for grp in ("near", "high", "work"):
        v = d[grp]
        if v is None:
            continue
        flat = [x for r in v.values() for x in r] if grp == "near" else (
            [x for r in v for x in r] if grp == "high" else v)
        for x in flat:
            if x is not None and (len(x) != 4 or abs(x[0]) > EWT_ABS * 4 or min(x[1:3]) < 0 or max(x[1:3]) > top * 60
                                  or not -TIMED_SAVE_MAX <= x[3] <= timed_wait.TIMED_WAIT_MIN + 0.01):
                bad.append("%s: an adjustment out of range %s" % (grp, x))
                break
    return bad


def keys():
    """The high school and commute pairs whose verdict at the page's default cut (KEY_CUT) or below can turn on the
    Muni minutes: Muni within KEY_CUT of the car. The comfortable walk doesn't rule a pair out, since at a stricter
    comfort tier the walk can be slower than Muni (convenience-map.py TIERS). An adjustment adds minutes, bar a negative
    excess wait, which is rare and under half a minute, and timed arrival (TIMED ARRIVAL), which takes off at most the
    period's longest timed random wait less 2 minutes (timed_save_bound()); so a pair counts as within the cut when its
    schedule less that bound is, and any other pair keeps its verdict at those cuts (scoring the walk legs' comfort,
    convenience-map.py --muni-walk, only adds minutes); their minutes stay on the schedule. convenience-map.py --muni-legs routes the same pairs for the walk legs. The car is the build's: drive plus each end's parking, the home end taken at its block group's longest."""
    TO, HM, HS, R = read(TO_FILE), read(OUT / "high.json"), read(OUT / "high-schools.json"), read(OUT / "routes.json")
    C = read(ROOT / "site/data/street-roles/commutes.json")
    H, tor = HM["minutes"], HM["t_orig"]
    save = timed_save_bound()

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
            if t - save <= KEY_CUT["high"] * (c + tor[b]):
                out.append("h|%d|%d" % (b, j))
    far = {}
    for bi, g in enumerate(TO["geoid"]):
        far[g[:12]] = max(far.get(g[:12], 0.0), tor[bi])
    for i, (o, _w, _n) in enumerate(R["work"]["pairs"]):
        t, c = rmin(TO["work"][i]), R["work"]["car_moving"][i]
        if t is None or not c:
            continue
        if t - save <= KEY_CUT["work"] * (c + R["work"]["t_dest"][i] + far[C["bg"][o]]):
            out.append("w|%d" % i)
    return {"cut": KEY_CUT, "timed_save_bound": save, "keys": out}


def timed_save_bound(period=None):
    """The most minutes timed arrival can take off a trip in the period's hour: R5's random-arrival median wait at the
    first stop is about the line-hour's scheduled wait swt, and a timed rider waits TIMED_WAIT_MIN instead. The longest
    swt of a timed Muni line-hour within NEAREST_HOURS of the period's hour, or Caltrain's (RAIL_SWT_MAX,
    lib/timed_wait.py rail_check()), whichever is longer, less the 2 minutes."""
    hr = traffic_periods.TRIP_HOURS[period or PERIOD]
    T = timed_wait.line_hour_table(EWT_FILE)
    longest = max([v[0] for (_r, h), v in T.items() if v[1] and abs(h - hr) <= NEAREST_HOURS] +
                  [timed_wait.RAIL_SWT_MAX])
    return round(longest - timed_wait.TIMED_WAIT_MIN, 2)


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


def set_period(p):
    """Point every file at the period's folder (convenience-map.py period_setup()'s)."""
    global PERIOD, OUT, TO_FILE, LEGS_FILE, ADJ_FILE, KEYS_FILE
    PERIOD = p
    if p == traffic_periods.DEFAULT:
        return
    OUT = ROOT / "out" / "convenience-map-periods" / p
    TO_FILE, LEGS_FILE, ADJ_FILE, KEYS_FILE = (OUT / f.name for f in (TO_FILE, LEGS_FILE, ADJ_FILE, KEYS_FILE))


def set_scenario(path):
    """Point every file at a street scenario's folder (convenience-map.py scenario_setup()'s), for its full rerun."""
    global OUT, TO_FILE, LEGS_FILE, ADJ_FILE, KEYS_FILE
    OUT = ROOT / "out" / "convenience-map-scenarios" / read(pathlib.Path(path))["name"] / PERIOD
    TO_FILE, LEGS_FILE, ADJ_FILE, KEYS_FILE = (OUT / f.name for f in (TO_FILE, LEGS_FILE, ADJ_FILE, KEYS_FILE))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--gtfs", help="SFMTA's GTFS zip transit-only.json was routed on")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--keys", action="store_true", help="write muni-legs-keys.json, the pairs --muni-legs routes")
    ap.add_argument("--compare", nargs="+", metavar="MAP", help="print the page's headline per trip type for each map file")
    ap.add_argument("--period", choices=sorted(traffic_periods.TRIP_HOURS), default=traffic_periods.DEFAULT,
                    help="the time of day: its files in out/convenience-map-periods/<period>/ (AM peak: out/convenience-map/)")
    ap.add_argument("--scenario", help="a street scenario's JSON file: its files in "
                                       "out/convenience-map-scenarios/<name>/<period>/ (convenience-map.py --scenario)")
    a = ap.parse_args()
    set_period(a.period)
    if a.scenario:
        set_scenario(a.scenario)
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


if __name__ == "__main__":
    main()
