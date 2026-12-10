#!/usr/bin/env python3
"""QA check A8 for the convenience map: our door-to-door minutes against Google Routes, per mode and time of day.

Sample: (block, trip type) pairs from population-weighted blocks, A8_PER_KIND each of ten trip types, seed A8_SEED.
Ours: site/data/convenience-map/data.json (sf-works-site) for walk, bike, bike_c and transit; destinations from the
route files in sf-works scratch/embeds/convenience-map/routes/<block>.json (the end of each mode's own route); work
trips from the same route files (their destination point and minutes). The car is recomputed for the exact pair with
the map's own car rule (measure_car(); no parking).
Google: Routes API computeRoutes, Wed 2026-12-09, DRIVE (TRAFFIC_AWARE_OPTIMAL) and TRANSIT at 08:00, 12:00, 17:00 and
20:00 Pacific, the map's four periods (PERIODS); TRANSIT at several departures per period, door-to-door = arrival
minus requested departure (so the first wait counts, as R5's per-minute departures do); BICYCLE and WALK once.
Each period is scored against the map's own figures for that period (PERIOD_DATA: data.json for the AM peak,
data-md.js, data-pm.js and data-ev.js for the others; the car on that period's drive network, measure_car()); a work
trip's Muni comes from the AM route files only, so it is scored in the AM peak alone. Runs drawn before 2026-12-09
also hold a 2 am "night" sample, which no map period matches and the report leaves out.
bike_c (the comfortable route) is reported beside the test, not in it: Google routes the fastest bike path, so ours runs longer
by design. The test (QA doc A8): at least 80% of trips within 15% of Google, for each mode and each time of day.
Calls are rate-limited to about 3 a second, a run stops past 600, and a call that errors is not saved, so a rerun
fetches only what is missing.

Runs: the 4 Dec test (seed 8, 3 per kind, Muni at :00/:20/:40, 570 calls); the 5 Dec training sample (seed 101, 12 per
kind, the 4 Dec blocks left out, 8 AM drive, walk and bike, 360 calls), which `fit` reads with the 4 Dec pairs to set
the map's car and bike calibration; and the 5 Dec held-out retest (seed 202, 3 per kind, both earlier samples' blocks
left out, 5 random Muni departures per period, two runs of 483 and 232 calls).

Usage: GOOGLE_ROUTES_KEY=... python3 tools/travel/convenience-map-a8-check.py pairs|fetch|report|remeasure|fit
  pairs      draw the sample;  fetch  call Google;  report  score it (a8-results.json)
  remeasure  ours again for pairs already drawn: the car on A8_SITE's code, and with A8_REFRESH=1 every mode from its
             data.json and route files (A8_SPREAD: the build's spread.json, when the route files predate it)
  fit        the car and bike calibration over the runs in A8_FIT (fit.json)
  A8_RUN   run directory (default <repo>/scratch/runs/a8-google-check), holds pairs.json, knobs.json, google/, a8-results.json
  A8_SITE  sf-works-site checkout the pairs are built from
  A8_ROUTES convenience-map route files (default <repo>/scratch/embeds/convenience-map/routes)
  A8_SEED, A8_PER_KIND, A8_EXCLUDE, A8_JOBS, A8_TRANSIT_N  the sampling knobs (see below); fetch and report refuse
             knobs other than the ones knobs.json recorded when the pairs were drawn
  A8_WALK_PACE  "<built>/<new>" feet a minute: report times our walks at the new pace when the map's data.json was
             built at another (walk minutes are the route's feet over the pace, so the rescale is exact; Muni's walk
             legs are rerouted by R5 and aren't rescaled here)

Google's answers aren't kept in this repo: tools/school-trips/google-routes/README.md covers the key and the cost.
"""
import datetime as dt
import json
import math
import os
import pathlib
import random
import statistics
import subprocess
import sys
import urllib.request

import time

# the main checkout, also from a worktree, since scratch/ is gitignored and lives there
REPO = pathlib.Path(subprocess.run(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], capture_output=True, text=True,
                                   cwd=pathlib.Path(__file__).parent, check=True).stdout.strip()).parent
HERE = pathlib.Path(os.environ.get("A8_RUN", REPO / "scratch/runs/a8-google-check"))
SITE = pathlib.Path(os.environ.get("A8_SITE", HERE / "sf-works-site"))
ROUTES = pathlib.Path(os.environ.get("A8_ROUTES", REPO / "scratch/embeds/convenience-map/routes"))
GDIR = HERE / "google"
PAIRS = HERE / "pairs.json"
KINDS = ["grocery", "elementary", "library", "park", "commercial", "pharmacy", "clinic", "coffee", "bart", "work"]
DAY = dt.date(2026, 12, 9)   # a Wednesday
PERIODS = {"am": 8, "noon": 12, "pm": 17, "ev": 20}   # the map's periods (lib/traffic_periods.py TRIP_HOURS)
# each period's own page data and the map period its car drives in (convenience-map.py write_html(), car_graph())
PERIOD_DATA = {"am": "data.json", "noon": "data-md.js", "pm": "data-pm.js", "ev": "data-ev.js"}
MAP_PERIOD = {"am": "am", "noon": "md", "pm": "pm", "ev": "ev"}
TRANSIT_OFFSETS = [0, 20, 40]
# Sampling knobs, so a training sample and a held-out test sample can be drawn apart: the seed, pairs per trip type,
# run directories whose blocks are left out (comma-separated), and which Google calls to make (comma-separated from
# drive-am, drive-noon, drive-pm, drive-ev, transit or transit-<period>, walk, bike, bike_c; all by default).
SEED = int(os.environ.get("A8_SEED", "8"))
PER_KIND = int(os.environ.get("A8_PER_KIND", "3"))
EXCLUDE = [pathlib.Path(x) for x in os.environ.get("A8_EXCLUDE", "").split(",") if x]
JOBS = set(os.environ.get("A8_JOBS", "drive-am,drive-noon,drive-pm,drive-ev,transit,walk,bike,bike_c").split(","))
# Muni departures per period: A8_TRANSIT_N random minutes in the hour, drawn per pair and period, or the fixed :00, :20
# and :40. The fixed three alias with Muni's 5, 10 and 20 minute headways: all three catch a bus at the same point in
# its cycle, so Google's door-to-door time carries one wait, not the average one (4 Dec run, blocks 3178, 1662, 3264).
TRANSIT_N = int(os.environ.get("A8_TRANSIT_N", "0"))
CAR_MPH = 13.4   # school-sim.py's CAR_MPH: our raw moving minutes are the routed metres at this speed
_pace = os.environ.get("A8_WALK_PACE")
WALK_SCALE = (lambda b, n: float(b) / float(n))(*_pace.split("/")) if _pace else 1.0


def transit_offsets(i, per):
    if not TRANSIT_N:
        return TRANSIT_OFFSETS
    return sorted(random.Random("%d-%d-%s" % (SEED, i, per)).sample(range(60), TRANSIT_N))


def utc(hour, minute=0):
    local = dt.datetime.combine(DAY, dt.time(hour, minute))
    return (local + dt.timedelta(hours=8)).strftime("%Y-%m-%dT%H:%M:%SZ")   # PST, UTC-8 in December


def route_m(lines):
    """A route file's drawn length in metres (each line is [flag, lon, lat, lon, lat, ...])."""
    tot = 0.0
    for seg in lines:
        pts = list(zip(seg[1::2], seg[2::2]))
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            tot += math.hypot((x1 - x0) * 111320 * math.cos(math.radians(y0)), (y1 - y0) * 110574)
    return round(tot, 1)


def last_pt(lines):
    seg = lines[-1]
    return [seg[-2], seg[-1]]


def build_pairs():
    d = json.load(open(SITE / "site/data/convenience-map/data.json"))
    kinds = [k[0] for k in d["kinds"]]
    blocks = {r["geoid"]: r for r in json.load(open(SITE / "data/extract/census-blocks/2020.json"))["records"]}
    rng = random.Random(SEED)
    skip = {q["block"] for x in EXCLUDE for q in json.load(open(x / "pairs.json"))}
    idx = [i for i, p in enumerate(d["pop"]) if p > 0 and i not in skip]
    w = [d["pop"][i] for i in idx]
    pairs = []
    for kind in KINDS:
        got = 0
        while got < PER_KIND:
            bi = rng.choices(idx, w)[0]
            r = json.load(open(ROUTES / ("%d.json" % bi)))
            b = blocks[d["geoid"][bi]]
            o = [b["lon"], b["lat"]]
            if kind == "work":
                trips = [t for t in r["work"]["trips"] if -122.52 < t[0] < -122.35 and 37.70 < t[1] < 37.84 and t[4]]
                if not trips:
                    continue
                t = rng.choices(trips, [x[2] for x in trips])[0]
                dest = [t[0], t[1]]
                ours = dict(zip(["car_pub", "transit", "walk", "walk_c", "bike", "bike_c"], t[4:10]))
                pairs.append({"block": bi, "kind": kind, "o": o, "dest": {m: dest for m in ("car", "walk", "bike", "bike_c", "transit")},
                              "ours": ours, "name": t[3]})
            else:
                row = d["rows"][bi][kinds.index(kind)]
                rr = r.get(kind) or {}
                if not rr.get("walk") or row[0] is None:
                    continue
                ours = dict(zip(["car_pub", "transit", "walk", "walk_c", "bike", "bike_c"], row[:6]))
                dest = {"walk": last_pt(rr["walk"]["l"]), "car": last_pt(rr["walk"]["l"])}
                ours["len"] = {m: route_m(rr[m]["l"]) for m in ("walk", "bike") if rr.get(m)}
                if rr.get("bike"):
                    dest["bike"] = last_pt(rr["bike"]["l"])
                if rr.get("bike_c"):
                    dest["bike_c"] = last_pt(rr["bike_c"]["l"])
                if rr.get("transit"):
                    dest["transit"] = rr["transit"]["legs"][-1][2][-2:]
                pairs.append({"block": bi, "kind": kind, "o": o, "dest": dest, "ours": ours,
                              "t_orig": d["t_orig"][bi]})
            got += 1
    measure_car(pairs)
    json.dump(pairs, open(PAIRS, "w"), indent=1)
    json.dump(knobs(), open(HERE / "knobs.json", "w"), indent=1)
    return pairs


def knobs():
    return {"seed": SEED, "per_kind": PER_KIND, "transit_n": TRANSIT_N}


def check_knobs():
    """fetch and report must run with the knobs the pairs were drawn with, or the transit offsets differ and rows
    vanish quietly."""
    f = HERE / "knobs.json"
    if f.exists() and json.load(open(f)) != knobs():
        sys.exit("A8_SEED / A8_PER_KIND / A8_TRANSIT_N differ from %s: %s" % (f, json.load(open(f))))


def load_period(per, site=None):
    """A period's page data (PERIOD_DATA): data.json, or a data-<period>.js, which wraps the same JSON in
    `window.__cmPeriod=...;window.__cmPeriod["md"]={...};`."""
    f = pathlib.Path(site or SITE) / "site/data/convenience-map" / PERIOD_DATA[per]
    txt = f.read_text()
    if f.suffix == ".js":
        txt = txt[txt.index("={", txt.index("__cmPeriod[")) + 1:].rstrip().rstrip(";")
    return json.loads(txt)


def refresh_ours(pairs):
    """Ours again from A8_SITE's page data and the route files, for pairs already drawn (same blocks and places):
    a daily trip from its data.json row, a work trip from the route file's trip with the same destination; then each
    period's Muni from that period's own page data (period_transit())."""
    period_transit(pairs)
    d = json.load(open(SITE / "site/data/convenience-map/data.json"))
    kinds = [k[0] for k in d["kinds"]]
    cols = ["car_pub", "transit", "walk", "walk_c", "bike", "bike_c"]
    for p in pairs:
        if p["kind"] == "work":
            r = json.load(open(ROUTES / ("%d.json" % p["block"])))
            t = [i for i, t in enumerate(r["work"]["trips"]) if [t[0], t[1]] == p["dest"]["car"]]
            if len(t) != 1:
                sys.exit("work pair at block %d: %d route-file trips go to its destination" % (p["block"], len(t)))
            row = r["work"]["trips"][t[0]][4:10]
            if os.environ.get("A8_SPREAD"):
                # route files older than the build: the build's spread.json lists the same trips in the same order
                sp = json.load(open(os.environ["A8_SPREAD"]))["work"][d["geoid"][p["block"]][:12]][t[0]]
                if sp[4] != row[2]:
                    sys.exit("work pair at block %d: spread.json's walk %s is not the route file's %s" % (p["block"], sp[4], row[2]))
                row = sp[2:8]
            p["ours"].update(zip(cols, row))
        else:
            p["ours"].update(zip(cols, d["rows"][p["block"]][kinds.index(p["kind"])][:6]))


def period_transit(pairs, site=None):
    """p["ours"]["transit_by"]: each period's Muni minutes for the pair from that period's page data; a work trip's
    only in the AM peak (the route files are the AM peak's). A period's file carries only what differs by period, so
    the trip types' order (kinds) is data.json's."""
    kinds = [k[0] for k in load_period("am", site)["kinds"]]
    for per in PERIODS:
        d = load_period(per, site)
        ti = ["car_pub", "transit", "walk", "walk_c", "bike", "bike_c"].index("transit")
        for p in pairs:
            by = p["ours"].setdefault("transit_by", {})
            if p["kind"] == "work":
                by[per] = p["ours"].get("transit") if per == "am" else None
            else:
                row = d["rows"][p["block"]][kinds.index(p["kind"])]
                by[per] = None if row is None else row[ti]


def measure_car(pairs):
    """Ours, car, without parking, for each exact pair, on the map's own car rule: convenience-map.py's
    car_moving_min() on the one-way drive network where the checkout has it (the A8 fix), else full-map.py's
    school-bell rule less its fixed 3 minutes. Also the routed metres (car_m) and those metres at CAR_MPH (car_raw),
    which the fit uses."""
    sys.path.insert(0, str(SITE))
    from lib import paths
    import numpy as np
    FM = paths.load("full-map.py", "full_map")
    FM.SIM = paths.load("school-sim.py", "school_sim")
    CM = paths.load("convenience-map.py", "convenience_map")
    rule = getattr(CM, "car_moving_min", None)
    if rule and hasattr(CM, "car_graph"):   # the map's own per-period drive (SF-CHAMP speeds for each period)
        for per in PERIODS:
            D = CM.car_graph(FM, period=MAP_PERIOD[per])
            for p in pairs:
                o, dx = np.array([FM.xy(*p["o"])]), np.array([FM.xy(*p["dest"]["car"])])
                metres = float(FM.car_times(D, o, dx, lambda m: m)[0])
                p["ours"].setdefault("car_by", {})[per] = round(rule(metres), 2)
    # the map's own snapping: each end on the nearest street (CAR_EDGE_SNAP, the routing trace's fix) or at the nearest node
    D = FM.drive_graph(directed=True, edge_snap=getattr(CM, "CAR_EDGE_SNAP", False)) if rule else FM.drive_graph()
    for p in pairs:
        o, dx = np.array([FM.xy(*p["o"])]), np.array([FM.xy(*p["dest"]["car"])])
        if rule:
            metres = float(FM.car_times(D, o, dx, lambda m: m)[0])
            car = rule(metres)
        else:
            v = float(FM.car_times(D, o, dx)[0])
            metres = (v - FM.SIM.CAR_FIXED_MIN - FM.SIM.CAR_GOOGLE_A) / FM.SIM.CAR_GOOGLE_B * FM.SIM.CAR_MPH * 1609.344 / 60.0
            car = v - FM.SIM.CAR_FIXED_MIN
        p["ours"]["car_m"] = round(metres, 1)
        p["ours"]["car_raw"] = round(metres / 1609.344 / CAR_MPH * 60.0, 3)
        p["ours"]["car"] = round(car, 2)


def key():
    k = os.environ.get("GOOGLE_ROUTES_KEY")
    if not k:
        sys.exit("set GOOGLE_ROUTES_KEY (the Routes-only server key) in the environment")
    return k


def call(k, body, mask):
    req = urllib.request.Request("https://routes.googleapis.com/directions/v2:computeRoutes", data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json", "X-Goog-Api-Key": k, "X-Goog-FieldMask": mask})
    try:
        return json.load(urllib.request.urlopen(req, timeout=60))
    except urllib.error.HTTPError as e:
        return {"error": e.code, "body": e.read().decode()[:2000]}


def wp(ll):
    return {"location": {"latLng": {"latitude": ll[1], "longitude": ll[0]}}}


def fetch(limit=None):
    check_knobs()
    pairs = json.load(open(PAIRS)) if PAIRS.exists() else build_pairs()
    GDIR.mkdir(exist_ok=True)
    k = key()
    jobs = []
    for i, p in enumerate(pairs):
        for per, h in PERIODS.items():
            if "drive-" + per not in JOBS:
                continue
            jobs.append(("drive-%s-%d" % (per, i), {"origin": wp(p["o"]), "destination": wp(p["dest"]["car"]), "travelMode": "DRIVE",
                         "routingPreference": "TRAFFIC_AWARE_OPTIMAL", "departureTime": utc(h)},
                         "routes.duration,routes.staticDuration,routes.distanceMeters"))
        for per, h in PERIODS.items():
            if "transit" in p["dest"] and ("transit" in JOBS or "transit-" + per in JOBS):
                for m in transit_offsets(i, per):
                    jobs.append(("transit-%s%02d-%d" % (per, m, i), {"origin": wp(p["o"]), "destination": wp(p["dest"]["transit"]),
                                 "travelMode": "TRANSIT", "departureTime": utc(h, m)},
                                 "routes.duration,routes.distanceMeters,routes.legs.steps.travelMode,routes.legs.steps.staticDuration,"
                                 "routes.legs.steps.transitDetails.stopDetails,routes.legs.steps.transitDetails.transitLine.nameShort,"
                                 "routes.legs.steps.transitDetails.transitLine.agencies.name"))
        for m in ("walk", "bike", "bike_c"):
            if m in p["dest"] and m in JOBS:
                mode = "WALK" if m == "walk" else "BICYCLE"
                jobs.append(("%s-%d" % (m, i), {"origin": wp(p["o"]), "destination": wp(p["dest"][m]), "travelMode": mode},
                             "routes.duration,routes.distanceMeters"))
    print(len(jobs), "calls planned")
    if len(jobs) > 600:
        sys.exit("%d calls planned, more than the ~600 budgeted; stopping" % len(jobs))
    n = 0
    for name, body, mask in jobs:
        f = GDIR / (name + ".json")
        if f.exists():
            continue
        r = call(k, body, mask)
        time.sleep(0.35)
        n += 1
        if "error" in r:
            print("ERROR", name, r["error"], r["body"][:300])
            if r["error"] in (401, 403, 429):
                sys.exit("key refused or rate-limited; stopping")
            continue
        json.dump(r, open(f, "w"))
        if limit and n >= limit:
            break
    print("fetched", n, "of", len(jobs), "jobs")


def secs(s):
    return float(s.rstrip("s")) if s else 0.0


def parse_ts(s):
    return dt.datetime.fromisoformat(s.replace("Z", "+00:00"))


def transit_door(r, req_utc):
    """(door-to-door minutes from the requested departure, uses transit, agencies)"""
    if not r.get("routes"):
        return None, False, set()
    steps = r["routes"][0]["legs"][0]["steps"]
    last_i, arr = None, None
    ags = set()
    for i, s in enumerate(steps):
        td = s.get("transitDetails")
        if td:
            last_i, arr = i, parse_ts(td["stopDetails"]["arrivalTime"])
            for a in td.get("transitLine", {}).get("agencies", []):
                ags.add(a.get("name"))
    if last_i is None:
        return secs(r["routes"][0]["duration"]) / 60, False, ags
    tail = sum(secs(s.get("staticDuration")) for s in steps[last_i + 1:])
    return ((arr - parse_ts(req_utc)).total_seconds() + tail) / 60, True, ags


def summary(rows):
    rs = sorted(x["ratio"] for x in rows)
    q = statistics.quantiles(rs, n=10) if len(rs) >= 2 else [rs[0]] * 9
    within = sum(0.85 <= x <= 1.15 for x in rs) / len(rs)
    return {"n": len(rs), "median": statistics.median(rs), "p10": q[0], "p90": q[8], "within15": within, "pass": within >= 0.8}


def ours_for(p, mode, per):
    """Our car or Muni minutes for pair p in period per: the period's own (car_by, transit_by), else, for a pair
    measured before per-period figures, the AM peak's in the AM peak only (None elsewhere, so it isn't scored)."""
    by = p["ours"].get(mode + "_by")
    if by is not None and per in by:
        return by[per]
    return p["ours"].get(mode) if per == "am" else None


NO_RUN = ("convenience-map-a8-check: no %s. Google's answers aren't kept in this repo; run `pairs` and `fetch` with your own key "
          "first (tools/school-trips/google-routes/README.md).")


def report():
    if not PAIRS.exists() or not GDIR.is_dir():
        sys.exit(NO_RUN % (GDIR if PAIRS.exists() else PAIRS))
    check_knobs()
    pairs = json.load(open(PAIRS))
    out = {}
    detail = []

    def add(label, i, p, ours, g, extra=""):
        if ours is None or g is None or g <= 0:
            return
        row = {"pair": i, "kind": p["kind"], "block": p["block"], "ours": round(ours, 1), "google": round(g, 1), "ratio": ours / g, "note": extra}
        out.setdefault(label, []).append(row)
        detail.append(dict(row, label=label))

    for i, p in enumerate(pairs):
        for per, h in PERIODS.items():
            f = GDIR / ("drive-%s-%d.json" % (per, i))
            if f.exists():
                r = json.load(open(f))
                if r.get("routes"):
                    add("car " + per, i, p, ours_for(p, "car", per), secs(r["routes"][0]["duration"]) / 60)
            if "transit" in p["dest"]:
                vals, uses, ags = [], [], set()
                for m in transit_offsets(i, per):
                    f = GDIR / ("transit-%s%02d-%d.json" % (per, m, i))
                    if f.exists():
                        v, u, a = transit_door(json.load(open(f)), utc(h, m))
                        if v is not None:
                            vals.append(v)
                            uses.append(u)
                            ags |= a
                if vals and all(uses):
                    add("transit " + per, i, p, ours_for(p, "transit", per), statistics.median(vals), ",".join(sorted(x for x in ags if x)))
                elif vals:
                    out.setdefault("transit %s google-walk-only" % per, []).append(i)
        for m in ("walk", "bike", "bike_c"):
            f = GDIR / ("%s-%d.json" % (m, i))
            if f.exists():
                r = json.load(open(f))
                if r.get("routes"):
                    ours = p["ours"][m]
                    if m == "walk" and ours is not None:
                        ours = ours * WALK_SCALE
                    add(m, i, p, ours, secs(r["routes"][0]["duration"]) / 60)
    res = {}
    for label, rows in out.items():
        if label.endswith("walk-only"):
            res[label] = {"n_excluded": len(rows)}
            continue
        s = summary(rows)
        # beside the test, not part of it: trips Google times at 5 minutes or more, where a few seconds of snapping
        # to the street at either end can't swing the ratio
        long_ = [x for x in rows if x["google"] >= 5]
        s["long5"] = summary(long_) if long_ else None
        worst = sorted(rows, key=lambda x: -abs(math.log(x["ratio"])))[:3]
        s["worst"] = [{k: (round(v, 2) if isinstance(v, float) else v) for k, v in w.items()} for w in worst]
        res[label] = s
    json.dump({"summary": res, "rows": detail}, open(HERE / "a8-results.json", "w"), indent=1)
    for label, s in res.items():
        if "median" in s:
            print("%-14s n=%2d median=%.2f p10=%.2f p90=%.2f within15=%.0f%% %s" % (label, s["n"], s["median"], s["p10"], s["p90"],
                  100 * s["within15"], "PASS" if s["pass"] else "FAIL"))
            if s.get("long5"):
                L = s["long5"]
                print("      google>=5min n=%2d median=%.2f within15=%.0f%%" % (L["n"], L["median"], 100 * L["within15"]))
            for w in s["worst"]:
                print("      worst", w)
        else:
            print(label, s)


def fit_line(xs, ys, a_grid, b_grid):
    """(a, b) of y = a + b x minimising the squared log ratio, so a trip off by 15% counts the same at 1 minute as at 30,
    as the A8 test does; a grid search, so it needs no numpy."""
    best = None
    for a in a_grid:
        for b in b_grid:
            e = 0.0
            for x, y in zip(xs, ys):
                v = a + b * x
                e += math.log(v / y) ** 2 if v > 0 else 1e9
            if best is None or e < best[0]:
                best = (e, a, b)
    return best[1], best[2]


def within(xs, ys, a, b):
    return sum(0.85 <= (a + b * x) / y <= 1.15 for x, y in zip(xs, ys)) / len(xs)


def fit():
    """The training fit: Google's 8 AM drive minutes on our routed moving minutes at CAR_MPH, and Google's bike minutes
    on our bike minutes at the map's 10 mph, over every run directory given in A8_FIT (comma-separated)."""
    rows = {"car": [], "bike": [], "walk": []}
    for d in [pathlib.Path(x) for x in os.environ["A8_FIT"].split(",")]:
        if not (d / "google").is_dir():
            sys.exit(NO_RUN % (d / "google"))
        for i, p in enumerate(json.load(open(d / "pairs.json"))):
            o = p["ours"]
            for m, f in (("car", "drive-am-%d"), ("bike", "bike-%d"), ("walk", "walk-%d")):
                g = d / "google" / ((f % i) + ".json")
                if not g.exists():
                    continue
                r = json.load(open(g)).get("routes")
                # the 4 Dec pairs carry only the school-bell car (1.68 + 0.955 x raw), so it is undone here
                x = (o.get("car_raw") or (o["car"] - 1.68) / 0.955) if m == "car" else o.get(m)
                if not r or not x:
                    continue
                rows[m].append({"x": x, "g": secs(r[0]["duration"]) / 60, "gm": r[0].get("distanceMeters"),
                                "om": o.get("car_m") if m == "car" else o.get("len", {}).get(m), "kind": p["kind"]})
    grid = lambda lo, hi, st: [lo + st * k for k in range(int(round((hi - lo) / st)) + 1)]  # noqa: E731
    out = {}
    for m, rs in rows.items():
        xs, ys = [r["x"] for r in rs], [r["g"] for r in rs]
        a, b = fit_line(xs, ys, grid(0.0, 2.5, 0.02), grid(0.5, 2.0, 0.005))
        b0 = fit_line(xs, ys, [0.0], grid(0.5, 2.0, 0.005))[1]
        dist = sorted(r["gm"] / r["om"] for r in rs if r["gm"] and r["om"])
        out[m] = {"n": len(rs), "a": round(a, 3), "b": round(b, 3), "within15_fit": round(within(xs, ys, a, b), 3),
                  "b_only": round(b0, 3), "within15_b_only": round(within(xs, ys, 0, b0), 3),
                  "within15_as_is": round(within(xs, ys, 0, 1), 3),
                  "median_ratio_as_is": round(statistics.median(x / y for x, y in zip(xs, ys)), 3),
                  "median_dist_google_over_ours": round(statistics.median(dist), 3) if dist else None}
        print(m, out[m])
    json.dump({"fit": out, "rows": rows}, open(HERE / "fit.json", "w"), indent=1)


if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "pairs":
        build_pairs()
    elif cmd == "remeasure":   # ours again on A8_SITE's code, data.json and A8_ROUTES, for pairs already drawn
        ps = json.load(open(PAIRS))
        if os.environ.get("A8_REFRESH"):
            refresh_ours(ps)
        measure_car(ps)
        json.dump(ps, open(PAIRS, "w"), indent=1)
    elif cmd == "fit":
        fit()
    elif cmd == "fetch":
        fetch(int(sys.argv[2]) if len(sys.argv) > 2 else None)
    else:
        report()
