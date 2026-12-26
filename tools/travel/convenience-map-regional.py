#!/usr/bin/env python3
"""SF residents' commutes to jobs in the other eight Bay Area counties, for the convenience map's Work trip type: per home block group and work block group, LEHD LODES 2023 commuters and door-to-door minutes by car, transit, bike, and bike plus transit (bike at one or both ends). Writes out/convenience-map/regional-work.json.

    # light, on the Mac: LODES and the points (writes $SF_WORKS_SCRATCH/runs/conv-map-regional/inputs.json)
    SF_WORKS_SCRATCH=<path to the sf-works checkout>/scratch \
      ~/.venvs/sf-works-geo/bin/python tools/travel/convenience-map-regional.py --prep --lodes DIR
    # heavy, on a VM (never the Mac): r5py over the Bay Area's OpenStreetMap and nineteen operators' GTFS
    python convenience-map-regional.py --route --inputs inputs.json --osm bayarea.osm.pbf --gtfs-dir gtfs/ --out raw.json
    # light, on the Mac: join, checks, write the output
    ... convenience-map-regional.py --raw raw.json        # writes out/convenience-map/regional-work.json
    ... convenience-map-regional.py --check               # the checks on the written file

Bryan, 2026-12-02: the Work trip type should cover SF residents' jobs outside SF too, and
"consider the bike to public transit route (and bike on other end) for commuters elsewhere."

PAIRS  LODES 8 OD 2023, all jobs (JT00, S000), California main file: every SF (06075) home block to a work block in
  Alameda, Contra Costa, Marin, Napa, San Mateo, Santa Clara, Solano or Sonoma, summed to home and work 2020 block
  group. Work block groups stay unaggregated: R5's cost is per origin, so destinations are cheap. The home point is
  the network corner site/data/street-roles/commutes.json gives the block group (as convenience-map.py's SF work
  pairs); a block group without one takes its LODES home blocks' worker-weighted centre. The work point is the
  worker-weighted centre of the block group's work blocks, weighted by these SF commuters only. Pairs' home index is
  the block group's index in commutes.json's "bg", as in convenience-map.py's routes.json work pairs.
TIMES  r5py (Conveyal R5) on OpenStreetMap clipped to the nine counties and the GTFS in --gtfs-dir, median minutes over
  departures every minute 8:00 to 8:59 AM on SERVICE_DATE, up to LIMIT_MIN. Walking at 230 ft a minute and riding at
  10 mph, as convenience-map.py.
    car_freeflow  R5's car routing (OSM maxspeed, else R5's speed for the road class): free-flow moving minutes. With
                  --car-engine osrm, OSRM's car profile (car.lua, contraction hierarchies) on the same OpenStreetMap
                  instead, from an OSRM server at --osrm-url built on --osm; either way the minutes are free-flow and
                  the peak fit below re-times them. R5 is the map's engine (Bryan, 2026-12-06); OSRM is a comparison only.
    car_moving    car_freeflow re-timed to Google's typical drive time for an 8:00 AM Wednesday departure, fitted
                  on the twelve named pairs in google-spot.json (CAR_PEAK below). The page adds CAR_ACCESS_MIN.
                  Bridge tolls are not priced (Bay Bridge, Golden Gate, San Mateo, Dumbarton, Richmond-San Rafael
                  bridges all toll the direction away from or toward SF); bridge_toll marks pairs that cross the bay.
    transit       transit and walking.
    bike          riding only, any street (R5 traffic stress up to 4).
    bike_transit  ride to transit, walk at the far end, or ride all the way if faster; ride legs up to BIKE_LEG_MAX.
    bike_transit_bike  ride at both ends with the bike on board: every operator here carries bikes (BART, Caltrain,
                  SMART, ferries on board; buses on front racks of two or three) except Muni rail, streetcars and
                  cable cars, so this mode leaves out route types tram (Muni Metro, also VTA light rail) and cable car.
                  BART: "Bikes are allowed on all trains at all times" except crowded cars and the first car
                  (bart.gov/guide/bikes); Muni: folding bikes only on Metro and light rail (sfmta.com/node/610).
    *_c           the same with riding limited to R5's traffic stress 2 (its Level of Traffic Stress from OSM tags),
                  everywhere. Street Roles' comfort score is not applied inside SF: R5 cannot read it.

Checks (a failure exits 1 and leaves the old file): commuters sum to the LODES total for the eight counties; every pair's
keys valid and unique; minutes in 0..LIMIT_MIN or null; car present for every pair; bike_c never faster than bike;
the car fit's sample within its stated error. Idempotent: no run date, floats rounded, keys sorted.
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import csv
import gzip
import hashlib
import io
import json
import math
import os
import time
import zipfile

ROOT = pathlib.Path(paths.ROOT)
SCR = pathlib.Path(os.environ.get("SF_WORKS_SCRATCH") or ROOT / "scratch")
RUN = SCR / "runs" / "conv-map-regional"
OUT = ROOT / "out" / "convenience-map" / "regional-work.json"
COMMUTES = ROOT / "site/data/street-roles/commutes.json"

COUNTIES = {"06001": "Alameda", "06013": "Contra Costa", "06041": "Marin", "06055": "Napa", "06081": "San Mateo",
            "06085": "Santa Clara", "06095": "Solano", "06097": "Sonoma"}
SF = "06075"
EAST_BAY = {"06001", "06013", "06095", "06055"}    # reached from SF only over the Bay Bridge, or a bridge further on
NORTH_BAY = {"06041", "06097"}                     # over the Golden Gate Bridge
LODES_FILE = "ca_od_main_JT00_2023.csv.gz"
SERVICE_DATE = "2026-12-09"   # a Wednesday every feed in --gtfs-dir runs (Golden Gate Transit's ends 2026-12-12)
DEPART_HHMM = (8, 0)
WINDOW_MIN = 60
LIMIT_MIN = 180               # longest trip timed; past it, null
WALK_FPM = 230                # convenience-map.py's WALK_FPM
RIDE_MPH = 10                 # convenience-map.py's RIDE_MPH
R5_WALK_KMH = WALK_FPM * 60 / 3280.84
R5_RIDE_KMH = RIDE_MPH * 1.609344
BIKE_LEG_MAX = 30             # longest ride to or from transit [assumption]; also caps bike_transit's ride-all-the-way
CAR_ACCESS_MIN = 6.2          # convenience-map.py's: parking and the walks to and from the car
VARIANTS = ["car", "transit", "bike", "bike_c", "bike_transit", "bike_transit_c", "bike_transit_bike",
            "bike_transit_bike_c"]


def read(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def r1(x):
    return None if x is None or not math.isfinite(x) or x > LIMIT_MIN else round(float(x), 1)


# -- prep (Mac) ---------------------------------------------------------------------------

def prep(a):
    """inputs.json: the pairs, their points and the LODES totals."""
    RT = paths.load("residents-travel.py", "residents_travel")
    pts = RT.node_xy(RT.read(RT.STREETS))
    C = read(COMMUTES)
    bgi = {g: i for i, g in enumerate(C["bg"])}
    xy = {}
    with gzip.open(os.path.join(a.lodes, "ca_xwalk.csv.gz"), "rt", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["tabblk2020"][:5] in COUNTIES or r["tabblk2020"][:5] == SF:
                xy[r["tabblk2020"]] = (float(r["blklondd"]), float(r["blklatdd"]))
    by_county, pair_n, home_w, work_w = {}, {}, {}, {}
    total = 0
    with gzip.open(os.path.join(a.lodes, LODES_FILE), "rt", encoding="utf-8") as f:
        rd = csv.reader(f)
        hdr = next(rd)
        iw, ih, isn = hdr.index("w_geocode"), hdr.index("h_geocode"), hdr.index("S000")
        for r in rd:
            h = r[ih]
            if not h.startswith(SF):
                continue
            w, n = r[iw], int(r[isn])
            total += n
            by_county[w[:5]] = by_county.get(w[:5], 0) + n
            if w[:5] not in COUNTIES:
                continue
            k = (h[:12], w[:12])
            pair_n[k] = pair_n.get(k, 0) + n
            for d, blk in ((home_w, h), (work_w, w)):
                g = blk[:12]
                lon, lat = xy[blk]
                s = d.setdefault(g, [0.0, 0.0, 0])
                s[0] += lon * n
                s[1] += lat * n
                s[2] += n
    homes = sorted({h for h, _w in pair_n})
    works = sorted({w for _h, w in pair_n})
    dropped_home = [h for h in homes if h not in bgi]
    origins = []
    for h in homes:
        if h in dropped_home:
            continue
        node = C["home"][bgi[h]]
        if node is not None and pts[node] is not None:
            origins.append([bgi[h], h, round(pts[node][0], 6), round(pts[node][1], 6), "corner"])
        else:
            s = home_w[h]
            origins.append([bgi[h], h, round(s[0] / s[2], 6), round(s[1] / s[2], 6), "lodes"])
    wpos = {w: i for i, w in enumerate(works)}
    dests = [[w, round(work_w[w][0] / work_w[w][2], 6), round(work_w[w][1] / work_w[w][2], 6)] for w in works]
    pairs = sorted([bgi[h], wpos[w], n] for (h, w), n in pair_n.items() if h in bgi)
    eight = sum(by_county.get(c, 0) for c in COUNTIES)
    out = {"lodes": {"file": LODES_FILE, "sf_home_ca_jobs": total, "sf_to_sf": by_county.get(SF, 0),
                     "sf_to_eight_counties": eight, "by_county": {COUNTIES[c]: by_county.get(c, 0) for c in COUNTIES},
                     "sf_to_rest_of_ca": total - eight - by_county.get(SF, 0),
                     "dropped_home_bg_not_in_commutes": dropped_home,
                     "dropped_commuters": sum(n for (h, _w), n in pair_n.items() if h not in bgi)},
           "origins": origins, "dests": dests, "pairs": pairs}
    if a.out_of_state:
        out["lodes"]["sf_to_other_states"] = sum(int(l.split()[1]) for l in open(a.out_of_state) if l.strip())
    RUN.mkdir(parents=True, exist_ok=True)
    (RUN / "inputs.json").write_text(json.dumps(out, sort_keys=True), encoding="utf-8")
    print(json.dumps(out["lodes"], indent=1))
    print("origins %d, destinations %d, pairs %d" % (len(origins), len(dests), len(pairs)))


# -- routing (VM) -------------------------------------------------------------------------

def route(a):
    """raw.json: minutes per (origin, destination) for each variant, plus the spot-check pairs."""
    import datetime as dt
    sys.argv += ["--max-memory", a.max_memory]   # r5py reads its JVM size from the command line
    import geopandas
    import pandas
    import r5py
    import shapely
    I = read(a.inputs)
    S = read(a.spot)["pairs"]
    TM = r5py.TransportMode
    opts = [(o[2], o[3]) for o in I["origins"]] + [tuple(p["o"]) for p in S]
    dpts = [(d[1], d[2]) for d in I["dests"]] + [tuple(p["d"]) for p in S]
    O = geopandas.GeoDataFrame({"id": list(range(len(opts)))}, geometry=[shapely.Point(x, y) for x, y in opts],
                               crs="EPSG:4326")
    D = geopandas.GeoDataFrame({"id": list(range(len(dpts)))}, geometry=[shapely.Point(x, y) for x, y in dpts],
                               crs="EPSG:4326")
    gtfs = sorted(str(p) for p in pathlib.Path(a.gtfs_dir).glob("*.zip"))
    t0 = time.time()
    from lib import r5_inputs
    net = r5_inputs.network(a.osm, gtfs)
    print("network built (%.0fs)" % (time.time() - t0), flush=True)
    depart = dt.datetime.combine(dt.date.fromisoformat(SERVICE_DATE), dt.time(*DEPART_HHMM))
    no_tram = [TM.BUS, TM.RAIL, TM.SUBWAY, TM.FERRY]
    base = dict(departure=depart, departure_time_window=dt.timedelta(minutes=WINDOW_MIN), percentiles=[50],
                max_time=dt.timedelta(minutes=LIMIT_MIN), max_time_walking=dt.timedelta(minutes=LIMIT_MIN),
                speed_walking=R5_WALK_KMH, speed_cycling=R5_RIDE_KMH, snap_to_network=True)
    leg = dt.timedelta(minutes=BIKE_LEG_MAX)
    spec = {
        "car": dict(transport_modes=[TM.CAR], max_time_driving=dt.timedelta(minutes=LIMIT_MIN)),
        "transit": dict(transport_modes=[TM.TRANSIT, TM.WALK]),
        "bike": dict(transport_modes=[TM.BICYCLE], max_time_cycling=dt.timedelta(minutes=LIMIT_MIN),
                     max_bicycle_traffic_stress=4),
        "bike_c": dict(transport_modes=[TM.BICYCLE], max_time_cycling=dt.timedelta(minutes=LIMIT_MIN),
                       max_bicycle_traffic_stress=2),
        "bike_transit": dict(transport_modes=[TM.TRANSIT, TM.BICYCLE], access_modes=[TM.BICYCLE],
                             egress_modes=[TM.WALK], max_time_cycling=leg, max_bicycle_traffic_stress=4),
        "bike_transit_c": dict(transport_modes=[TM.TRANSIT, TM.BICYCLE], access_modes=[TM.BICYCLE],
                               egress_modes=[TM.WALK], max_time_cycling=leg, max_bicycle_traffic_stress=2),
        "bike_transit_bike": dict(transport_modes=no_tram + [TM.BICYCLE], access_modes=[TM.BICYCLE],
                                  egress_modes=[TM.BICYCLE], max_time_cycling=leg, max_bicycle_traffic_stress=4),
        "bike_transit_bike_c": dict(transport_modes=no_tram + [TM.BICYCLE], access_modes=[TM.BICYCLE],
                                    egress_modes=[TM.BICYCLE], max_time_cycling=leg, max_bicycle_traffic_stress=2),
    }
    want = {}
    for o, d, _n in I["pairs"]:
        want.setdefault(o, set()).add(d)
    orow = {o[0]: i for i, o in enumerate(I["origins"])}
    out = {"variants": {}, "secs": {}}
    for name in (a.only.split(",") if a.only else VARIANTS):
        t1 = time.time()
        if name == "car" and a.car_engine == "osrm":
            out["variants"]["car"] = osrm_car(a.osrm_url, I, S)
            out["secs"]["car"] = round(time.time() - t1)
            continue
        kw = dict(base)
        kw.update(spec[name])
        ttm = pandas.DataFrame(r5py.TravelTimeMatrix(net, origins=O, destinations=D, **kw))
        tt = {(int(f), int(t)): float(m) for f, t, m in zip(ttm["from_id"], ttm["to_id"], ttm["travel_time"])
              if m == m}
        nd = len(I["dests"])
        pairs = [tt.get((orow[o], d)) for o, d, _n in I["pairs"]]
        spot = [tt.get((len(I["origins"]) + k, nd + k)) for k in range(len(S))]
        out["variants"][name] = {"pairs": pairs, "spot": spot}
        out["secs"][name] = round(time.time() - t1)
        print("  %s: %d of %d pairs timed (%.0fs)" % (name, sum(x is not None for x in pairs), len(pairs),
                                                     time.time() - t1), flush=True)
    out["params"] = {"engine": "r5py %s (Conveyal R5)" % r5py.__version__, "car_engine": a.car_engine,
                     "departure": depart.isoformat(),
                     "gtfs": {pathlib.Path(g).stem: hashlib.sha256(open(g, "rb").read()).hexdigest()[:16]
                              for g in gtfs},
                     "osm": a.osm_label, **r5_inputs.record(a.osm, gtfs)}
    pathlib.Path(a.out).write_text(json.dumps(out, sort_keys=True), encoding="utf-8")


def osrm_table(url, src, dst):
    """OSRM's table service: seconds from each of src to each of dst ([(lon, lat)]), None where it finds no route."""
    import urllib.request
    coords = ";".join("%.6f,%.6f" % xy for xy in src + dst)
    u = "%s/table/v1/driving/%s?sources=%s&destinations=%s&annotations=duration" % (
        url, coords, ";".join(map(str, range(len(src)))), ";".join(map(str, range(len(src), len(src) + len(dst)))))
    with urllib.request.urlopen(u, timeout=300) as r:
        return json.load(r)["durations"]


def osrm_car(url, I, S, so=25, sd=1000, threads=16):
    """{"pairs": free-flow car minutes per inputs pair, "spot": per spot pair} from OSRM (--car-engine osrm), in
    origin by destination blocks of so by sd (OSRM's table size limit)."""
    import concurrent.futures
    O = [(o[2], o[3]) for o in I["origins"]]
    D = [(d[1], d[2]) for d in I["dests"]]
    M = [[None] * len(D) for _ in O]

    def run(ij):
        i, j = ij
        return i, j, osrm_table(url, O[i:i + so], D[j:j + sd])
    with concurrent.futures.ThreadPoolExecutor(threads) as ex:
        for i, j, dur in ex.map(run, [(i, j) for i in range(0, len(O), so) for j in range(0, len(D), sd)]):
            for di, row in enumerate(dur):
                for dj, sec in enumerate(row):
                    M[i + di][j + dj] = None if sec is None or sec / 60 > LIMIT_MIN else sec / 60
    orow = {o[0]: k for k, o in enumerate(I["origins"])}
    spot = [osrm_table(url, [tuple(p["o"])], [tuple(p["d"])])[0][0] for p in S]
    return {"pairs": [M[orow[o]][d] for o, d, _n in I["pairs"]], "spot": [None if x is None else x / 60 for x in spot]}


# -- build (Mac) --------------------------------------------------------------------------

def fit_car(spot, raw_spot):
    """CAR_PEAK: Google's typical 8 AM drive minutes over R5's free-flow minutes, the median over the named pairs."""
    rs = sorted(g["drive"] / f for g, f in zip(spot, raw_spot) if f)
    m = len(rs)
    return rs[m // 2] if m % 2 else 0.5 * (rs[m // 2 - 1] + rs[m // 2])


def build(a):
    import numpy as np
    I = read(RUN / "inputs.json")
    R = read(a.raw)
    if not (RUN / "google-spot.json").exists():
        sys.exit("convenience-map-regional: no %s. Google's drive times aren't kept in this repo; read your own for the named "
                 "pairs (fit_car() and check() say which fields)." % (RUN / "google-spot.json"))
    S = read(RUN / "google-spot.json")["pairs"]
    V = R["variants"]
    peak = fit_car(S, V["car"]["spot"])
    oinfo = {o[0]: o for o in I["origins"]}
    # A pair with no car time is left out and counted, so the work verdict has a car to compare against: R5 found no
    # car route (the work point doesn't reach the drivable network) or the peak drive runs past LIMIT_MIN. In 1202d,
    # 217 pairs, 227 of 150,061 commuters, to 11 work block groups. check() allows up to NO_CAR_MAX of the commuters.
    keep = [i for i, x in enumerate(V["car"]["pairs"]) if r1(None if x is None else x * peak) is not None]
    ks = set(keep)
    nocar = [I["pairs"][i] for i in range(len(I["pairs"])) if i not in ks]
    pairs = [I["pairs"][i] for i in keep]
    work_county = [d[0][:5] for d in I["dests"]]
    car_ff = [V["car"]["pairs"][i] for i in keep]
    out = {
        "about": ("SF residents who work in the other eight Bay Area counties, LEHD LODES 8 OD 2023 (JT00, S000), by "
                  "home and work 2020 block group. pairs[i] = [home bg index in site/data/street-roles/commutes.json "
                  "'bg' (as routes.json work pairs), work index into work_bg, commuters]. Each mode array is minutes "
                  "per pair, door to door, null past limit_min or with no route; car_moving has no parking: add "
                  "car_access_min as convenience-map.py does. Built by tools/travel/convenience-map-regional.py."),
        "pairs": pairs,
        "work_bg": [d[0] for d in I["dests"]],
        "work_county": [COUNTIES[c] for c in work_county],
        "work_pt": [[d[1], d[2]] for d in I["dests"]],
        "home_pt": {str(o): [oinfo[o][2], oinfo[o][3], oinfo[o][4]] for o in sorted(oinfo)},
        "bridge_toll": [None if work_county[d] == "06081" or work_county[d] == "06085" else
                        ("Bay Bridge or further" if work_county[d] in EAST_BAY else "Golden Gate Bridge")
                        for _o, d, _n in pairs],
        "car_freeflow": [r1(x) for x in car_ff],
        "car_moving": [None if x is None else r1(x * peak) for x in car_ff],
    }
    for name in VARIANTS[1:]:
        out[name] = [r1(V[name]["pairs"][i]) for i in keep]
    # the comfortable bike plus transit options include riding all the way where that is comfortable and faster
    out["params"] = dict(R["params"], window_minutes=WINDOW_MIN, percentile=50, walk_fpm=WALK_FPM, ride_mph=RIDE_MPH,
                         limit_min=LIMIT_MIN, bike_leg_max_min=BIKE_LEG_MAX, car_access_min=CAR_ACCESS_MIN,
                         car_peak_factor=round(peak, 3),
                         car_peak_source=("median of Google Maps' typical drive minutes, depart Wed 2026-12-09 8:00 "
                                          "AM, over R5 free-flow minutes, 12 named pairs (google-spot.json), read "
                                          "2026-12-02"),
                         bike_c_rule="R5 Level of Traffic Stress <= 2 on every ride leg, inside and outside SF",
                         bike_on_board=("allowed on every operator in the feed set except Muni rail, streetcars and "
                                        "cable cars (route type tram and cable car left out of bike_transit_bike)"),
                         tolls="not priced")
    out["coverage"] = dict(I["lodes"], pairs=len(pairs), commuters=sum(n for _o, _d, n in pairs),
                           no_car_pairs=len(nocar), no_car_commuters=sum(n for _o, _d, n in nocar),
                           no_car_work_bg=sorted({I["dests"][d][0] for _o, d, _n in nocar}))
    spot = []
    for k, g in enumerate(S):
        row = {"name": g["name"], "google_drive": g["drive"], "google_drive_range": [g["drive_lo"], g["drive_hi"]],
               "google_transit": g["transit"]}
        for name in VARIANTS:
            x = V[name]["spot"][k]
            row[name] = None if x is None else round(x * peak, 1) if name == "car" else round(x, 1)
        row["car_freeflow"] = V["car"]["spot"][k]
        spot.append(row)
    out["spot_checks"] = spot
    check(out)
    # OUT is tracked, and Google's route results stay out of this repo (pipeline/check-google-results.py)
    (RUN / "spot-checks.json").write_text(json.dumps(out.pop("spot_checks"), indent=1, sort_keys=True), encoding="utf-8")
    OUT.write_text(json.dumps(out, sort_keys=True, separators=(",", ":")), encoding="utf-8")
    n = np.array([p[2] for p in pairs])
    for name in ["car_moving"] + VARIANTS[1:]:
        v = np.array([np.nan if x is None else x for x in out[name]])
        ok = np.isfinite(v)
        print("%-20s timed %5.1f%% of commuters, weighted median %s" % (
            name, 100 * n[ok].sum() / n.sum(), wmed(v[ok], n[ok])))
    print("car peak factor %.3f; wrote %s" % (peak, OUT))


def wmed(v, w):
    import numpy as np
    if not len(v):
        return None
    o = np.argsort(v)
    c = np.cumsum(w[o])
    return round(float(v[o][np.searchsorted(c, c[-1] / 2)]), 1)


NO_CAR_MAX = 0.005   # the share of commuters whose pair may have no car route (a work point off the drivable network)


def check(d, path=None):
    """path: the file d was read from, None for one just built (which must have its record of the files R5 read)."""
    from lib import r5_inputs
    pairs = d["pairs"]
    cov = d["coverage"]
    fail = r5_inputs.file_problems(path, d["params"]) if path else r5_inputs.problems(d["params"], "this build")
    if cov["commuters"] + cov["dropped_commuters"] + cov.get("no_car_commuters", 0) != cov["sf_to_eight_counties"]:
        fail.append("commuters %d + dropped %d + no car %d != LODES eight-county total %d" % (
            cov["commuters"], cov["dropped_commuters"], cov.get("no_car_commuters", 0), cov["sf_to_eight_counties"]))
    if cov.get("no_car_commuters", 0) > NO_CAR_MAX * cov["sf_to_eight_counties"]:
        fail.append("%d commuters' pairs have no car route, over %.1f%%" % (cov["no_car_commuters"], 100 * NO_CAR_MAX))
    keys = [(o, w) for o, w, _n in pairs]
    if len(set(keys)) != len(keys):
        fail.append("duplicate pairs")
    nw = len(d["work_bg"])
    if any(o is None or w is None or not 0 <= w < nw or str(o) not in d["home_pt"] or n <= 0 for o, w, n in pairs):
        fail.append("null or out-of-range pair keys")
    for name in ["car_freeflow", "car_moving"] + VARIANTS[1:]:
        v = d[name]
        if len(v) != len(pairs):
            fail.append("%s has %d values for %d pairs" % (name, len(v), len(pairs)))
        if any(x is not None and not 0 <= x <= LIMIT_MIN for x in v):
            fail.append("%s outside 0..%d" % (name, LIMIT_MIN))
    nocar = sum(x is None for x in d["car_moving"])
    if nocar:
        fail.append("%d pairs with no car time" % nocar)
    for fast, slow in (("bike", "bike_c"), ("bike_transit", "bike_transit_c"),
                       ("bike_transit_bike", "bike_transit_bike_c")):
        bad = sum(1 for x, y in zip(d[fast], d[slow]) if x is not None and y is not None and y < x - 1)
        if bad > 0.01 * len(pairs):
            fail.append("%s faster than %s on %d pairs" % (slow, fast, bad))
    # the car fit: each named pair within Google's own typical range, allowing two misses (on a fresh build only: the
    # tracked file leaves Google's minutes out)
    miss = [s["name"] for s in d.get("spot_checks", [])
            if s["car"] is None or not s["google_drive_range"][0] - 5 <= s["car"] <= s["google_drive_range"][1] + 5]
    if len(miss) > 2:
        fail.append("car outside Google's typical range on %s" % miss)
    if fail:
        sys.exit("CHECK FAILED: " + "; ".join(fail))
    print("checks passed: %d pairs, %d commuters" % (len(pairs), cov["commuters"]))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--prep", action="store_true")
    ap.add_argument("--lodes", help="folder holding %s and ca_xwalk.csv.gz" % LODES_FILE)
    ap.add_argument("--out-of-state", help="lines '<state> <SF-home commuters>' from the other states' aux files")
    ap.add_argument("--route", action="store_true")
    ap.add_argument("--inputs")
    ap.add_argument("--spot")
    ap.add_argument("--osm")
    ap.add_argument("--osm-label", default="")
    ap.add_argument("--gtfs-dir")
    ap.add_argument("--out")
    ap.add_argument("--only", help="comma list of variants")
    ap.add_argument("--max-memory", default="100G")
    ap.add_argument("--car-engine", choices=["r5", "osrm"], default="r5",
                    help="the car's free-flow minutes: R5 (default) or an OSRM server at --osrm-url")
    ap.add_argument("--osrm-url", default="http://localhost:5000")
    ap.add_argument("--raw")
    ap.add_argument("--check", action="store_true")
    a, _rest = ap.parse_known_args()
    if a.prep:
        prep(a)
    elif a.route:
        route(a)
    elif a.check:
        check(read(OUT), OUT)
    elif a.raw:
        build(a)
    else:
        ap.print_help()


if __name__ == "__main__":
    main()
