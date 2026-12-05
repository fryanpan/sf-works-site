"""Muni key performance indicators per area (census tract, Analysis Neighborhood, supervisor district) for a set of trips,
under the measured Muni of today or a changed one: the computation behind the Muni area dashboard
(tools/travel/muni-area-dashboard.py) and the input a scenario planner changes.

    from lib import area_kpis as K
    trips = K.read_trips("out/muni-area-dashboard/trips.json.gz")    # muni-area-dashboard.py --trips writes it
    base = K.baseline()                                                # today's measured Muni, from data/muni-ewt
    kpis = K.compute(trips, base)                                      # {"kinds": {kind: {"city", level: {area}}}}
    plan = K.compute(trips, base, {"14R": {"freq": 1.5}, "38R": {"speed": 1.1, "stops_removed": ["13579"]}})

THE TRIPS (read_trips(); one dict per home-to-destination pair, from muni-area-dashboard.py):
  kind     "work" (LEHD LODES SF-to-SF commuters by block group) or "high" (SFUSD 9-12 students by school)
  n        people the pair stands for (commuters, students)
  car      the drive door to door in minutes, the convenience map's car (drive plus each end's MTC terminal time)
  sched    Muni door to door on the schedule in minutes, the convenience map's own figure (convenience-map.py
           transit_only(): R5's median over departures every minute of the hour, whole minutes taken at their
           midpoint as convenience-map.py tpair() does); null where Muni has no trip within 60 minutes
  tract, hood, district   the home's areas; district is [[district, share of the pair's people], ...]
  dest     where it goes (the work tract's Analysis Neighborhood, or the school)
  legs     R5's itinerary for the pair where it was routed, else null: [mode, route, direction or null, boarding
           hour, minutes, wait minutes, [stops passed]]; mode WALK (minutes walked), BUS, TRAM (light rail and
           streetcar) or CABLE_CAR; stops are SFMTA stop codes from the boarding stop to the alighting stop, both
           included, empty where the ride wasn't matched to stops
  w        weight of a routed pair in the itinerary figures: its people, post-stratified (muni-area-dashboard.py
           trip_table(): each tract's routed pairs of a sampling stratum carry that stratum's people)
Every pair with a Muni trip counts in people, muni_people, sched and convenient by n. The parts that need the
itinerary (the delay and its two parts, the time split, standing, lines, transfers) come from routed pairs by w, and
an area's mean Muni trip as it runs is its mean schedule plus its mean delay.

THE MUNI (baseline(), then a scenario's changes on top), per route, measured:
  ewt[hour]        excess wait per boarding, TfL's method, latest twelve months (summary/heat_line_hour.csv)
  run[hour]        observed over scheduled running time, latest twelve months (summary_trip/speed_line_hour.csv;
                   all day types, timepoint to timepoint); a route with none runs at its schedule (counted)
  stand[(dir, stop)]  share of 6 to 9 AM bus occupancy reads at STANDING_ROOM_ONLY or fuller arriving at the stop
                   (optimizer/crowding_levels_peak_stops.csv), times the line-direction's ratio of the boarding hour's
                   share (crowding_levels_hour.csv) to its 6 to 9 AM share, capped at 1; the hour's line-direction share
                   where a stop has under MIN_STOP_READS reads. Buses only: trains send no occupancy.
A SCENARIO is {route: {"freq": f, "speed": s, "stops_removed": [stop codes]}}, any key optional:
  freq   trips an hour as a multiple of today's: a boarding's scheduled wait and its excess wait are divided by f,
         and the standing share by f. [inference — mine] Waits that scale with the gap hold for riders who arrive at
         random (TfL's frequent-service assumption); standing falling in proportion ignores riders a better line draws.
  speed  running speed as a multiple of today's: ride minutes and the running-late minutes are divided by s.
  stops_removed  a ride passing a removed stop saves STOP_SAVE_MIN; one boarding or leaving at it walks STOP_WALK_MIN
         more. [inference — mine, verify against SFMTA's stop consolidation evaluations]
A scenario changes only routed pairs and never their itinerary: a rider keeps today's lines. A pair not routed keeps its
schedule, and a change that should move riders to another line needs the pairs routed again on a changed GTFS
(convenience-map.py --muni-legs).

THE INDICATORS per area and kind (compute()):
  people        n summed; muni_people, those with a Muni trip within 60 minutes on the schedule
  convenient    people whose Muni trip, as it runs, takes at most CUT[kind] times the drive, and its share of people:
                1.5x for work and 2x for high school, the convenience map's standard (sf-works decisions,
                street-safety, 2026-12-04, Option A). A pair not routed is judged on its schedule.
  sched, delay, real   mean Muni minutes on the schedule, over it, and their sum; ewt and run, the delay's parts
  walk, wait, ride   the schedule's split: walk and ride from the itinerary, wait the rest of the schedule's minutes
  stand         share of measured bus ride minutes on a bus at standing room only or fuller; stand_cover, the share
                of all ride minutes with a figure
  xf, lines, xfers, dest   people by transfers [none, one, two or more]; the leading lines (people, ride, extra wait,
                running late, standing, a train); the leading transfer pairs; the leading destinations
  pairs         routed pairs behind the itinerary figures, so a page can hide an area resting on too few
"""
import collections
import csv
import gzip
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EWT = os.path.join(ROOT, "data", "muni-ewt")
FULL = ("standing_room", "crushed", "full", "not_accepting")
MIN_STOP_READS = 20
MIN_HOUR_READS = 60      # muni-actual-waits.py MIN_READS
CUT = {"work": 1.5, "high": 2.0}
STOP_SAVE_MIN = 0.33     # [inference — mine]: about 20 seconds of deceleration, dwell and re-entry per stop skipped
STOP_WALK_MIN = 1.5      # [inference — mine]: a walk to the next stop, about 400 ft at 270 ft a minute
LEVELS = ("tract", "hood", "district")
TOP_LINES, TOP_XFERS, TOP_DEST = 5, 3, 3


def last12():
    with open(os.path.join(EWT, "summary", "periods.txt")) as f:
        for ln in f:
            k, v = ln.split()
            if k == "last12":
                return tuple(v.split(".."))
    raise SystemExit("CHECK FAILED: no last12 in periods.txt")


def baseline():
    """Today's measured Muni: {"ewt": {(route, hour)}, "run": {(route, hour)}, "run_all": {route},
    "stand": {(route, dir, stop code)}, "stand_hour": {(route, dir, hour)}, "stand_am": {(route, dir)},
    "months": (first, last)}."""
    a, b = last12()
    ewt = {}
    with open(os.path.join(EWT, "summary", "heat_line_hour.csv")) as f:
        for r in csv.DictReader(f):
            if r["per"] == "last12" and r["ewt"]:
                ewt[(r["route"], int(r["hr"]))] = float(r["ewt"])
    obs, sch = collections.Counter(), collections.Counter()
    with open(os.path.join(EWT, "summary_trip", "speed_line_hour.csv")) as f:
        for r in csv.DictReader(f):
            if a <= r["month"] <= b and r["sch_hr"] and r["obs_hr"]:
                k = (r["route"], int(r["hr"]))
                obs[k] += float(r["obs_hr"])
                sch[k] += float(r["sch_hr"])
    run = {k: obs[k] / sch[k] for k in sch if sch[k] > 0}
    lo, ls = collections.Counter(), collections.Counter()
    for (rt, h), v in sch.items():
        lo[rt] += obs[(rt, h)]
        ls[rt] += v
    stand, am_full, am_n = {}, collections.Counter(), collections.Counter()
    with open(os.path.join(EWT, "optimizer", "crowding_levels_peak_stops.csv")) as f:
        for r in csv.DictReader(f):
            n = int(r["reads"])
            if r["period"] != "am":
                continue
            k = (r["line"], int(r["direction"]))
            full = sum(int(r[x]) for x in FULL)
            am_full[k] += full
            am_n[k] += n
            if n >= MIN_STOP_READS:
                stand[(r["line"], int(r["direction"]), r["stop"])] = full / n
    stand_hour = {}
    with open(os.path.join(EWT, "optimizer", "crowding_levels_hour.csv")) as f:
        for r in csv.DictReader(f):
            n = int(r["reads"])
            if r["day_type"] == "weekday" and n >= MIN_HOUR_READS:
                stand_hour[(r["line"], int(r["direction"]), int(r["hour"]))] = sum(int(r[k]) for k in FULL) / n
    return {"ewt": ewt, "run": run, "run_all": {rt: lo[rt] / ls[rt] for rt in ls if ls[rt] > 0},
            "stand": stand, "stand_hour": stand_hour,
            "stand_am": {k: am_full[k] / am_n[k] for k in am_n if am_n[k] > 0}, "months": (a, b)}


def read_trips(path):
    with gzip.open(path, "rt") as f:
        return json.load(f)["trips"]


def _ewt(M, route, hr):
    for dh in (0, 1, -1):   # muni-actual-waits.py NEAREST_HOURS
        v = M["ewt"].get((route, hr + dh))
        if v is not None:
            return v
    return None


def _stand(M, route, d, hr, stops):
    """Mean over the stops the bus arrives at of the share of reads at standing room only or fuller, at the boarding
    hour (baseline()); None with no figure."""
    hour = M["stand_hour"].get((route, d, hr))
    am = M["stand_am"].get((route, d))
    scale = hour / am if hour is not None and am else 1.0
    vals = []
    for x in stops:
        v = M["stand"].get((route, d, x))
        v = min(1.0, v * scale) if v is not None else hour
        if v is not None:
            vals.append(v)
    if not vals and hour is not None:
        vals = [hour]
    return sum(vals) / len(vals) if vals else None


def trip_minutes(t, M, scen=None, cov=None):
    """A routed pair's Muni under M and a scenario: walk, wait, ride (the schedule's split, wait the rest of the
    pair's scheduled minutes), sched, ewt, run, real, bus and rail ride minutes, known (bus minutes with a standing
    figure), stand (standing minutes) and rides [(route, mode, ride, ewt, run, stand share or None)]. None for a pair
    with no itinerary."""
    if t.get("legs") is None or t.get("sched") is None:
        return None
    scen = scen or {}
    cov = cov if cov is not None else collections.Counter()
    r = dict(walk=0.0, wait=0.0, ride=0.0, ewt=0.0, run=0.0, bus=0.0, known=0.0, stand=0.0, rail=0.0)
    rides, waits = [], []
    walk0 = ride0 = 0.0
    for mode, route, d, hr, mins, wait, stops in t["legs"]:
        if mode == "WALK":
            walk0 += mins
            r["walk"] += mins
            continue
        ride0 += mins
        s = scen.get(route, {})
        freq, speed, gone = s.get("freq", 1.0), s.get("speed", 1.0), set(s.get("stops_removed", ()))
        e = _ewt(M, route, hr)
        if e is None:
            cov["no_ewt"] += 1
            e = 0.0
        ratio = M["run"].get((route, hr)) or M["run_all"].get(route)
        if ratio is None:
            cov["no_run"] += 1
            ratio = 1.0
        ride = mins / speed
        if gone and stops:
            ride = max(0.0, ride - STOP_SAVE_MIN * sum(1 for x in stops[1:-1] if x in gone))
            r["walk"] += STOP_WALK_MIN * ((stops[0] in gone) + (stops[-1] in gone))
        e, rd = e / freq, ride * (ratio - 1.0)
        waits.append((wait, freq))
        r["ride"] += ride
        r["ewt"] += e
        r["run"] += rd
        share = None
        if mode == "BUS":
            r["bus"] += ride
            share = _stand(M, route, d, hr, stops[1:])   # the file counts a read at the stop the bus is heading to
            if share is not None:
                share = share / freq if freq > 1 else share
                r["known"] += ride
                r["stand"] += ride * share
            else:
                cov["bus_no_stand"] += 1
        else:
            r["rail"] += ride
        rides.append((route, mode, ride, e, rd, share))
    # the schedule's wait: what the pair's scheduled minutes leave after the itinerary's walk and ride, shared out over
    # the boardings by the itinerary's own waits (equally where it has none), each divided by its line's freq
    base_wait = max(0.0, t["sched"] - walk0 - ride0)
    tot = sum(w for w, _f in waits)
    r["wait"] = sum(base_wait * ((w / tot) if tot > 0 else 1.0 / len(waits)) / f for w, f in waits) if waits else base_wait
    r["rides"] = rides
    r["sched"] = r["walk"] + r["wait"] + r["ride"]
    r["real"] = r["sched"] + r["ewt"] + r["run"]
    return r


def _acc():
    return dict(people=0.0, muni_people=0.0, convenient=0.0, sched_n=0.0, w=0.0, pairs=0, sched=0.0, ewt=0.0, run=0.0,
                walk=0.0, wait=0.0, ride=0.0, bus=0.0, known=0.0, stand=0.0, rail=0.0, xf=[0.0, 0.0, 0.0],
                lines=collections.defaultdict(collections.Counter), xfers=collections.Counter(),
                dest=collections.Counter())


def _add(a, t, r, f):
    """Pair t, with its minutes r (None where not routed), into accumulator a at a share f of its people."""
    n = f * t["n"]
    a["people"] += n
    if t.get("sched") is None:
        return
    sched = r["sched"] if r is not None else t["sched"]
    real = r["real"] if r is not None else t["sched"]
    a["muni_people"] += n
    a["sched_n"] += n * sched
    if t["car"] and real <= CUT[t["kind"]] * t["car"]:
        a["convenient"] += n
    if r is None or not t.get("w"):
        return
    w = f * t["w"]
    a["w"] += w
    a["pairs"] += 1
    for k in ("sched", "ewt", "run", "walk", "wait", "ride", "bus", "known", "stand", "rail"):
        a[k] += w * r[k]
    a["xf"][min(max(len(r["rides"]) - 1, 0), 2)] += w
    for route, mode, ride, e, rd, share in r["rides"]:
        q = a["lines"][route]
        q["people"] += w
        q["ride"] += w * ride
        q["ewt"] += w * e
        q["run"] += w * rd
        q["rail"] = max(q["rail"], mode != "BUS")
        if share is not None:
            q["known"] += w * ride
            q["stand"] += w * ride * share
    if len(r["rides"]) > 1:
        a["xfers"][" to ".join(x[0] for x in r["rides"])] += w
    a["dest"][t["dest"]] += w


def _out(a):
    m, w = a["muni_people"], a["w"]
    o = {"people": round(a["people"]), "muni_people": round(m), "convenient": round(a["convenient"]),
         "convenient_share": round(a["convenient"] / a["people"], 3) if a["people"] else None, "pairs": a["pairs"]}
    if m <= 0 or w <= 0:
        return o
    o["sched"] = round(a["sched_n"] / m, 1)
    for k in ("ewt", "run", "walk", "wait", "ride"):
        o[k] = round(a[k] / w, 1)
    # the itinerary split, scaled to the area's schedule over every pair
    split = (a["walk"] + a["wait"] + a["ride"]) / w
    if split > 0:
        for k in ("walk", "wait", "ride"):
            o[k] = round(a[k] / w * o["sched"] / split, 1)
    o["delay"] = round(o["ewt"] + o["run"], 1)
    o["real"] = round(o["sched"] + o["delay"], 1)
    rides = a["bus"] + a["rail"]
    o["stand"] = round(a["stand"] / a["known"], 3) if a["known"] > 0 else None
    o["stand_cover"] = round(a["known"] / rides, 3) if rides > 0 else None
    o["xf"] = [round(x * m / w) for x in a["xf"]]
    top = sorted(a["lines"].items(), key=lambda kv: (-kv[1]["people"], kv[0]))[:TOP_LINES]
    o["lines"] = [[k, round(q["people"] * m / w), round(q["ride"] / q["people"], 1), round(q["ewt"] / q["people"], 2),
                   round(q["run"] / q["people"], 2), round(q["stand"] / q["known"], 3) if q["known"] > 0 else None,
                   bool(q["rail"])] for k, q in top]
    o["xfers"] = [[k, round(v * m / w)] for k, v in sorted(a["xfers"].items(), key=lambda kv: (-kv[1], kv[0]))[:TOP_XFERS]]
    o["dest"] = [[k, round(v * m / w)] for k, v in sorted(a["dest"].items(), key=lambda kv: (-kv[1], kv[0]))[:TOP_DEST]]
    return o


def compute(trips, M, scen=None):
    """{"kinds": {kind: {"city": kpis, level: {area: kpis}}}, "coverage": counts} for every kind among the trips."""
    cov = collections.Counter()
    acc = collections.defaultdict(lambda: {"city": _acc(), **{lv: collections.defaultdict(_acc) for lv in LEVELS}})
    for t in trips:
        r = trip_minutes(t, M, scen, cov)
        A = acc[t["kind"]]
        _add(A["city"], t, r, 1.0)
        _add(A["tract"][t["tract"]], t, r, 1.0)
        _add(A["hood"][t["hood"]], t, r, 1.0)
        for d, f in t["district"]:
            _add(A["district"][str(d)], t, r, f)
    out = {}
    for kind, A in sorted(acc.items()):
        out[kind] = {"city": _out(A["city"])}
        for lv in LEVELS:
            out[kind][lv] = {k: _out(v) for k, v in sorted(A[lv].items())}
    return {"kinds": out, "coverage": dict(sorted(cov.items()))}
