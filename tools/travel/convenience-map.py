#!/usr/bin/env python3
"""A private prototype map of how convenient walking, biking and Muni are against driving, for each daily trip type: per populated 2020 census block, door-to-door minutes by each mode, each mode's ratio to the car, and whether a comfortable option is competitive with driving. Writes out/convenience-map/ and scratch/embeds/convenience-map/index.html, not the public site.

    # heavy routing, on a VM (never the Mac): Street Roles bike and walk routes, the car to work, then R5 for Muni
    python tools/travel/convenience-map.py --routes
    python tools/travel/convenience-map.py --transit --osm sf.osm.pbf --gtfs muni.zip --workers 30
    # light, on the Mac: join the VM's files, write the map data and the page
    SF_WORKS_SCRATCH=/Volumes/Data/Users/bryanchan/dev/sf-works/scratch \
      ~/.venvs/sf-works-geo/bin/python tools/travel/convenience-map.py
    ... convenience-map.py --html     # rewrite index.html from the template only
    ... convenience-map.py --check    # the checks on out/convenience-map/map.json

Bryan, 2026-12-01 (whitepaper front page, thread 5l7e35byvpz4): "would like to see for each trip type (trip types
we've been looking at) plus also consider nearest High School, how convenient is it to use transit, biking and walking
vs. driving? ... I would prefer to see maps", then: "think about how to get the whole idea across in one overview map
(or small multiples overview) that covers all trip types, citywide, and captures whether there's a safe enough
biking, walking or transit option that's competitive in terms of convenience with driving (and parking)".
The method and its sources: research/notes/street-safety-2026-11/2026-12-01-convenience-map-prior-work.md in sf-works.

TRIPS  residents-travel.py's: every populated 2020 census block (data/extract/census-blocks/2020.json) to the
  nearest place of each kind in data/full-map/destinations.json (grocery, elementary school, high school, library,
  park, commercial district), and work as the actual commute: LEHD LODES 2023 SF-to-SF commuters by home and work
  block group, each at the network corner site/data/street-roles/commutes.json gives it (only commuters who leave
  their home block group). A block's work figure is its home block group's, the commuter-weighted median over its
  work block groups.

WALK and BIKE (--routes)  On residents-travel.py's turn-aware Street Roles graph (Net), with its snapping, its
  one-way rule for bikes and its comfort shares per block and corner move (lib/comfort.py):
    walk     the shortest walk at WALK_FPM (270 ft a minute, Bryan's 2026-11-28 ruling, lib/trip_weights.py).
    walk_c   the shortest walk using only blocks and crossings at least COMFORT_PCT% of people are comfortable
             on; null where no such route exists within LIMIT_MIN.
    bike     the shortest legal ride at RIDE_MPH (10 mph), any street.
    bike_c   the fastest route riding only blocks and moves at least COMFORT_PCT% of riders are comfortable on, and
             walking the bike at WALK_FPM everywhere else: the Daily Trips map's low-stress rule (full-map.py "bike")
             with the comfort score in place of the facility list.
  The straight gaps from home and from the place to their corners are walked or ridden at the mode's speed.
CAR  The Daily Trips map's car rule (full-map.py car_minutes: OpenStreetMap's drivable streets at SFCTA's 13.4 mph
  morning median, re-timed to Google's drive times), with its fixed 3 minutes replaced by CAR_ACCESS_MIN for parking
  and the walks to and from the car (the prior-work note's source). Daily places reuse out/full-map/blocks.json's car
  minutes; work is driven corner to corner here (--routes).
MUNI (--transit)  r5py (Conveyal R5) on SFMTA's GTFS and OpenStreetMap, median door-to-door minutes over departures
  every minute from 8:00 to 8:59 AM on the feed's service date (out/full-map/muni-stops.json feed.serviceDate), walking
  at WALK_FPM, transit or walking whichever is faster. From each block's street-frontage origins
  (data/full-map/transit-origins.json, the fastest one) to every point of each kind, and for work from each home block
  group's corner to each work block group's corner. Up to LIMIT_MIN minutes. Transit has no comfort score here: its walk
  legs and waits are not scored, so it counts as a comfortable option wherever it runs. A Muni time is kept only where
  riding beats the walk by MUNI_EDGE_MIN or more (muni()); elsewhere walking is the trip and Muni's figure is null.

THE MEASURE  Each mode's minutes divided by the car's. An option is competitive when that ratio is at most
  COMPETITIVE (the prior-work note's threshold). A block has a comfortable, competitive option for a trip type when
  the best of walk_c, bike_c and transit is. For work, when that holds for at least half its block group's commuters.

Checks (a failure exits 1 and leaves the old files): every block once, residents sum to the 2020 Census total the
Daily Trips map uses; every minute in 0..LIMIT_MIN or null; comfortable never faster than the fastest of its mode;
car minutes present for every block and daily kind. Idempotent: no run date is written, floats are rounded and keys sorted.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import datetime as dt
import json
import os
import subprocess
import time

ROOT = pathlib.Path(paths.ROOT)
SCR = pathlib.Path(os.environ.get("SF_WORKS_SCRATCH") or ROOT / "scratch")
EMBED = SCR / "embeds" / "convenience-map"
TEMPLATE = pathlib.Path(__file__).with_name("convenience-map.html")
OUT = ROOT / "out" / "convenience-map"
ROUTES = OUT / "routes.json"
TRANSIT = OUT / "transit.json"
MAP = OUT / "map.json"
BLOCKS_FM = ROOT / "out/full-map/blocks.json"
DAILY = ROOT / "site/data/daily-trips.json"
ORIGINS = ROOT / "data/full-map/transit-origins.json"
DESTS = ROOT / "data/full-map/destinations.json"
STOPS = ROOT / "out/full-map/muni-stops.json"
COMMUTES = ROOT / "site/data/street-roles/commutes.json"

KINDS = [("grocery", "Grocery"), ("elementary", "Elementary school"), ("high", "High school"), ("library", "Library"),
         ("park", "Park"), ("commercial", "Shops and services"), ("work", "Work")]
PLACES = [k for k, _ in KINDS if k != "work"]
WALK_FPM = 270            # Bryan's 2026-11-28 ruling (lib/trip_weights.py), residents-travel.py's WALK_FPM
RIDE_MPH = 10             # residents-travel.py's RIDE_MPH, the Daily Trips map's riding speed
RIDE_FPM = RIDE_MPH * 5280 / 60
COMFORT_PCT = 50          # a block or move counts as comfortable when at least half of people are comfortable on it [assumption]
LIMIT_MIN = 60            # longest trip timed, as the Daily Trips map's Muni matrix
CAR_FIXED_MIN = 3.0       # school-sim.py's CAR_FIXED_MIN inside full-map.py's car minutes, taken out here
# Parking and the walks to and from the car: MTC Travel Model One's TERMINAL time ("Average time to travel from
# automobile storage location to origin/destination"), SF's 190 zones' median of 3.1 minutes, at both trip ends
# [assumption: both ends, one citywide figure rather than each zone's].
CAR_ACCESS_MIN = 6.2
PARK_SOURCE = ("MTC Travel Model One TERMINAL time, SF zones' median 3.1 minutes at each end "
               "(github.com/BayAreaMetro/travel-model-one, TAZ1454 2020 land use)")
# Competitive: Gartsman et al. 2020 (Transportation Research D 87, citing TCQSM) say transit "can take up to 1.5x to 2x
# as long as driving and still be sufficiently competitive"; van Exel and Rietveld 2010 find drivers who regularly use
# transit perceive it at 1.6x car time. We take the strict end of that band.
COMPETITIVE = 1.5
COMPETITIVE_SOURCE = ("Gartsman et al. 2020, TR-D 87 (pmc.ncbi.nlm.nih.gov/articles/PMC7430282): 1.5x to 2x car "
                      "time still competitive; the strict end")
MUNI_EDGE_MIN = 1.0       # Muni counts as the trip only when at least this much faster than walking (muni())
DEPART_HHMM = (8, 0)
WINDOW_MIN = 60
R5_WALK_KMH = WALK_FPM * 60 / 3280.84


def read(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def r1(x):
    import math
    return None if x is None or not math.isfinite(x) or x > LIMIT_MIN else round(float(x), 1)


# -- walk, bike and car routes (VM) -------------------------------------------------

def nearest_min(net, w, mask, sources_min, limit, corner_ok):
    """Minutes from every corner to the nearest source corner in the direction of travel, edges weighted w (minutes)
    and kept where mask: residents-travel.nearest_any with the weights its own. sources_min {corner: minutes from the
    corner to the place}; corner_ok: corners where a trip needing no block counts (a home at the place's corner)."""
    import numpy as np
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import dijkstra
    n = net.nv
    gap = np.full(net.nn, np.inf)
    for c, g in sources_min.items():
        gap[c] = max(g, 1e-9)
    ends = np.nonzero((net.arrive >= 0) & np.isfinite(gap[np.maximum(net.arrive, 0)]))[0]
    rows = np.concatenate([net.dst[mask], [n] * len(ends)])
    cols = np.concatenate([net.src[mask], ends])
    H = coo_matrix((np.concatenate([w[mask], gap[net.arrive[ends]]]), (rows, cols)), shape=(n + 1, n + 1)).tocsr()
    d = dijkstra(H, directed=True, indices=n, limit=limit)[:net.nn]
    return np.minimum(d, np.where(corner_ok, gap, np.inf))


def routes():
    """out/convenience-map/routes.json: walk, walk_c, bike, bike_c minutes per block and place kind, and per commute
    pair, plus car minutes per commute pair (moving time only: CAR_ACCESS_MIN is added at build)."""
    import numpy as np
    from scipy.sparse import csr_matrix
    from scipy.sparse.csgraph import dijkstra
    sys.path.insert(0, str(ROOT / "lib"))
    import comfort
    RT = paths.load("residents-travel.py", "residents_travel")
    S = RT.read(RT.STREETS)
    cnet = comfort.load()
    if cnet.B["cnn"] != S["blocks"]["cnn"]:
        sys.exit("lib/comfort.py's blocks differ from %s" % RT.STREETS)
    T = RT.trip_set(S)
    pop, homes, places, pts = T["pop"], T["homes"], T["places"], T["pts"]
    geoids = [r["geoid"] for r in T["recs"]]
    C = read(COMMUTES)
    hn, wn, pairs = C["home"], C["work"], C["pairs"]
    lv = COMFORT_PCT
    out = {"geoid": geoids, "pop": [int(x) for x in pop], "kinds": PLACES, "modes": ["walk", "walk_c", "bike", "bike_c"],
           "minutes": {}, "work": {}}
    t0 = time.time()
    # (mode, speed for a comfortable edge, speed for another edge or None to drop it)
    variants = {"walk": ("walk", WALK_FPM, WALK_FPM), "walk_c": ("walk", WALK_FPM, None),
                "bike": ("bike", RIDE_FPM, RIDE_FPM), "bike_c": ("bike", RIDE_FPM, WALK_FPM)}
    nets = {m: RT.Net(S, cnet, m) for m in ("walk", "bike")}
    # commute pairs, as residents-travel.commute_access lists them
    origins = sorted({hn[o] for o in range(len(hn)) if hn[o] is not None and pairs[o]})
    row = {c: r for r, c in enumerate(origins)}
    trips = [(o, wbg, n) for o in range(len(hn)) if hn[o] is not None and hn[o] in row
             for wbg, n, _ft in pairs[o] if wn[wbg] is not None]
    tr = np.array([row[hn[o]] for o, _w, _n in trips])
    tw = np.array([wn[w] for _o, w, _n in trips])
    out["work"]["pairs"] = [[o, w, n] for o, w, n in trips]
    for name, (mode, fast, slow) in variants.items():
        net = nets[mode]
        comf = net.level >= lv
        if slow is None:
            mask, w = comf, net.cost / fast
        else:
            mask, w = np.ones(len(net.cost), dtype=bool), np.where(comf, net.cost / fast, net.cost / slow)
        corner_ok = (net.corner_level >= lv) if slow is None else np.ones(net.nn, dtype=bool)
        h, hg = homes[mode]
        gap_speed = fast
        cols = []
        for kind in PLACES:
            src = {c: g / gap_speed for c, g in places[kind][mode].items()}
            d = nearest_min(net, w, mask, src, 2 * LIMIT_MIN, corner_ok)
            m = np.where(h >= 0, d[np.maximum(h, 0)] + hg / gap_speed, np.inf)
            cols.append(m)
        out["minutes"][name] = [[r1(cols[k][i]) for k in range(len(PLACES))] for i in range(len(geoids))]
        # work: corner to corner, forward
        G = csr_matrix((w[mask], (net.src[mask], net.dst[mask])), shape=(net.nv, net.nv))
        wm = np.empty(len(trips))
        for s in range(0, len(origins), 64):
            chunk = origins[s:s + 64]
            Dc = net.to_corners(dijkstra(G, directed=True, indices=chunk, limit=2 * LIMIT_MIN))
            sel = (tr >= s) & (tr < s + 64)
            wm[sel] = Dc[tr[sel] - s, tw[sel]]
        same = (np.array(origins)[tr] == tw) & corner_ok[tw]
        wm[same] = 0.0
        out["work"][name] = [r1(x) for x in wm]
        print("  %s done (%.0fs)" % (name, time.time() - t0), flush=True)
    # car to work: corner to corner on the drive network, moving minutes (full-map.car_minutes less its fixed part)
    FM = paths.load("full-map.py", "full_map")
    FM.SIM = paths.load("school-sim.py", "school_sim")
    DG = FM.drive_graph()
    xy = lambda c: FM.xy(*pts[c])  # noqa: E731
    od, oi = DG["tree"].query(np.array([xy(c) for c in origins]))
    tset = sorted(set(tw.tolist()))
    tpos = {c: i for i, c in enumerate(tset)}
    dd, di = DG["tree"].query(np.array([xy(c) for c in tset]))
    onodes, dnodes = DG["keep"][oi], DG["keep"][di]
    car = np.empty(len(trips))
    for s in range(0, len(origins), 64):
        D = dijkstra(DG["A"], directed=False, indices=onodes[s:s + 64])
        sel = (tr >= s) & (tr < s + 64)
        metres = D[tr[sel] - s, dnodes[[tpos[c] for c in tw[sel]]]] + od[tr[sel]] + dd[[tpos[c] for c in tw[sel]]]
        car[sel] = [FM.car_minutes(m) - FM.SIM.CAR_FIXED_MIN for m in metres]
    car[np.array(origins)[tr] == tw] = 0.0
    out["work"]["car_moving"] = [r1(x) for x in car]
    out["work"]["origin_corner"] = origins
    out["params"] = {"walk_fpm": WALK_FPM, "ride_mph": RIDE_MPH, "comfort_pct": COMFORT_PCT, "limit_min": LIMIT_MIN}
    print("  car done (%.0fs)" % (time.time() - t0), flush=True)
    return out


# -- Muni (VM) ------------------------------------------------------------------------

W = {}


def _init(osm, gtfs, dcoords, depart, coords):
    import geopandas
    import r5py
    import shapely
    W.update(net=r5py.TransportNetwork(osm, [gtfs]), depart=depart, coords=coords,
             destinations=geopandas.GeoDataFrame({"id": ["d%d" % j for j in range(len(dcoords))]},
                                                 geometry=[shapely.Point(x, y) for x, y in dcoords], crs="EPSG:4326"))


def _chunk(ids):
    """[(origin index, destination index, minutes)] by transit and walking, for the origins in ids."""
    import geopandas
    import numpy
    import r5py
    import shapely
    origins = geopandas.GeoDataFrame({"id": ["o%d" % k for k in ids]},
                                     geometry=[shapely.Point(*W["coords"][k]) for k in ids], crs="EPSG:4326")
    try:
        ttm = r5py.TravelTimeMatrix(
            W["net"], origins=origins, destinations=W["destinations"], departure=W["depart"],
            departure_time_window=dt.timedelta(minutes=WINDOW_MIN),
            transport_modes=[r5py.TransportMode.TRANSIT, r5py.TransportMode.WALK],
            speed_walking=R5_WALK_KMH, max_time=dt.timedelta(minutes=LIMIT_MIN),
            max_time_walking=dt.timedelta(minutes=LIMIT_MIN), percentiles=[50], snap_to_network=True)
    except ValueError as e:
        if "no valid origin points remain" not in str(e):
            raise
        return ids, numpy.zeros((0, 3))
    tt = ttm["travel_time"].to_numpy(dtype=float, na_value=numpy.nan)
    fr = numpy.array([int(x[1:]) for x in ttm["from_id"]])
    to = numpy.array([int(x[1:]) for x in ttm["to_id"]])
    ok = numpy.isfinite(tt)
    return ids, numpy.column_stack([fr[ok], to[ok], tt[ok]])


def transit(a):
    """out/convenience-map/transit.json: Muni-or-walk minutes per block and place kind, and per commute pair."""
    import concurrent.futures
    import multiprocessing
    import numpy as np
    RT = paths.load("residents-travel.py", "residents_travel")
    S = RT.read(RT.STREETS)
    pts = RT.node_xy(S)
    day = dt.date.fromisoformat(read(STOPS)["feed"]["serviceDate"])
    depart = dt.datetime.combine(day, dt.time(*DEPART_HHMM))
    dests = read(DESTS)["types"]
    org = read(ORIGINS)
    blocks = [g for g, _p in org["blocks"]]
    coords, ob = [], []
    for bi, (_g, ps) in enumerate(org["blocks"]):
        for lon, lat in ps:
            coords.append((lon, lat))
            ob.append(bi)
    nblock_pts = len(coords)
    C = read(COMMUTES)
    hn, wn, pairs = C["home"], C["work"], C["pairs"]
    origins = sorted({hn[o] for o in range(len(hn)) if hn[o] is not None and pairs[o]})
    for c in origins:
        coords.append(pts[c])
    dcoords, owner = [], []
    for ki, k in enumerate(PLACES):
        for lon, lat, _f in dests[k]["points"]:
            dcoords.append((lon, lat))
            owner.append(ki)
    wset = sorted({wn[w] for o in range(len(hn)) if hn[o] is not None for w, _n, _f in pairs[o] if wn[w] is not None})
    wpos = {c: len(dcoords) + i for i, c in enumerate(wset)}
    for c in wset:
        dcoords.append(pts[c])
    owner = np.array(owner + [-1] * len(wset))
    t0 = time.time()
    tasks = [list(range(s, min(s + a.chunk, len(coords)))) for s in range(0, len(coords), a.chunk)]
    pool = concurrent.futures.ProcessPoolExecutor(a.workers, mp_context=multiprocessing.get_context("spawn"),
                                                  initializer=_init, initargs=(a.osm, a.gtfs, dcoords, depart, coords))
    best_pt = np.full((nblock_pts, len(PLACES)), np.inf)
    pair_min = {}
    for done, f in enumerate(concurrent.futures.as_completed([pool.submit(_chunk, t) for t in tasks]), 1):
        ids, res = f.result()
        if len(res):
            fr, to, tt = res[:, 0].astype(int), res[:, 1].astype(int), res[:, 2]
            blk = (fr < nblock_pts) & (owner[to] >= 0)
            np.minimum.at(best_pt, (fr[blk], owner[to[blk]]), tt[blk])
            wk = (fr >= nblock_pts) & (owner[to] < 0)
            for o, d, m in zip(fr[wk], to[wk], tt[wk]):
                pair_min[(int(o), int(d))] = float(m)
        print("  chunk %d of %d (%.0fs)" % (done, len(tasks), time.time() - t0), flush=True)
    pool.shutdown()
    best = np.full((len(blocks), len(PLACES)), np.inf)
    np.minimum.at(best, np.array(ob), best_pt)
    orow = {c: nblock_pts + i for i, c in enumerate(origins)}
    trips = [(o, w) for o in range(len(hn)) if hn[o] is not None and hn[o] in orow
             for w, _n, _f in pairs[o] if wn[w] is not None]
    work = [0.0 if hn[o] == wn[w] else pair_min.get((orow[hn[o]], wpos[wn[w]])) for o, w in trips]
    import r5py
    return {"geoid": blocks, "kinds": PLACES,
            "minutes": [[r1(x) for x in best[i]] for i in range(len(blocks))],
            "work": [r1(x) for x in work],
            "params": {"engine": "r5py %s (Conveyal R5)" % r5py.__version__, "departure": depart.isoformat(),
                       "window_minutes": WINDOW_MIN, "percentile": 50, "walk_fpm": WALK_FPM,
                       "max_minutes": LIMIT_MIN, "modes": ["TRANSIT", "WALK"], "gtfs_sha256": a.gtfs_sha, "gtfs_fetched": a.gtfs_fetched,
                       "osm_timestamp": a.osm_timestamp}}


# -- build (Mac) -------------------------------------------------------------------------

def wmedian(vals, wts):
    """Weighted median; None counts as slower than every number (no trip within the limit)."""
    import math
    rows = sorted(((math.inf if v is None else v), w) for v, w in zip(vals, wts))
    tot = sum(w for _v, w in rows)
    if not tot:
        return None
    acc = 0.0
    for v, w in rows:
        acc += w
        if acc >= tot / 2:
            return None if math.isinf(v) else v
    return None


def r5_walk(geoids):
    """R5's walk-only minutes per block and place kind, from the same frontage origins to the same points, at WALK_FPM:
    out/full-map/transit.json's walk_only (2 mph, whole minutes rounded down) rescaled to WALK_FPM. A pure walk's time
    is its length over the speed, so the rescale is exact but for the rounding, which MUNI_EDGE_MIN covers. Muni must
    be compared with R5's own walk: the Street Roles walk starts at the block's centre point, not its frontage, and runs
    a median 2 to 3.5 minutes longer, which made Muni look faster than walking almost everywhere."""
    from lib.full_map_dests import points_sha
    F = read(ROOT / "out/full-map/transit.json")
    if F["inputs"]["destinations_points_sha256"] != points_sha(read(DESTS)):
        sys.exit("CHECK FAILED: out/full-map/transit.json was built on other destination points")
    if [g for g, _m in F["blocks"]] != geoids:
        sys.exit("CHECK FAILED: out/full-map/transit.json lists other blocks")
    scale = F["parameters"]["walk_mph"] * 88.0 / WALK_FPM   # 2 mph = 176 ft a minute
    ix = [F["types"].index(k) for k in PLACES]
    return [[None if row[i] is None else row[i] * scale for i in ix] for row in F["walk_only"]["minutes"]]


def muni(t, walk):
    """R5's Muni-or-walk minutes, kept only where riding Muni beats walking by MUNI_EDGE_MIN or more (R5's own walk for
    places, r5_walk(); the Street Roles walk for work, both corner to corner there): a smaller edge is a walk."""
    if t is None:
        return None
    # R5 reports whole minutes rounded down; the kept figure is the minute's midpoint, as walk and bike carry tenths
    return t + 0.5 if walk is None or t <= walk - MUNI_EDGE_MIN else None


def ratio(m, car):
    return None if m is None or not car else round(m / car, 2)


def build():
    import math
    R, Tr = read(ROUTES), read(TRANSIT)
    FMB = read(BLOCKS_FM)
    fm_types = FMB["minutes"]["types"]
    car_of = {b[0]: b[4] for b in FMB["blocks"]}
    if R["geoid"] != Tr["geoid"]:
        sys.exit("routes.json and transit.json list different blocks")
    geoids, pop = R["geoid"], R["pop"]
    r5walk = r5_walk(geoids)
    C = read(COMMUTES)
    hn = C["home"]
    bg_ids = C["bg"]
    # commute pairs grouped by home block group
    pairs = R["work"]["pairs"]
    by_home = {}
    for i, (o, _w, n) in enumerate(pairs):
        by_home.setdefault(bg_ids[o], []).append((i, n))
    modes = ["car", "transit", "walk", "walk_c", "bike", "bike_c"]
    blocks = []
    for bi, g in enumerate(geoids):
        mins = {}
        for ki, k in enumerate(PLACES):
            car_raw = car_of[g][k][3]
            car = None if car_raw is None else round(car_raw - CAR_FIXED_MIN + CAR_ACCESS_MIN, 1)
            mins[k] = {"car": car, "transit": muni(Tr["minutes"][bi][ki], r5walk[bi][ki]),
                       **{m: R["minutes"][m][bi][ki] for m in ("walk", "walk_c", "bike", "bike_c")}}
        home = by_home.get(g[:12], [])
        if home:
            ix, wt = [i for i, _n in home], [n for _i, n in home]
            carp = [None if R["work"]["car_moving"][i] is None else R["work"]["car_moving"][i] + CAR_ACCESS_MIN for i in ix]
            per = {"car": carp, "transit": [muni(Tr["work"][i], R["work"]["walk"][i]) for i in ix],
                   **{m: [R["work"][m][i] for i in ix] for m in ("walk", "walk_c", "bike", "bike_c")}}
            best, bmin = [], []
            for j in range(len(ix)):
                c = carp[j]
                opts = [per[m][j] for m in ("transit", "walk_c", "bike_c") if per[m][j] is not None]
                best.append(min(opts) / c if opts and c else None)
                bmin.append(min(opts) if opts else None)
            # The minutes shown are the median commute's (by its best ratio), so they agree with the verdict; a
            # weighted median per mode would mix different commutes.
            order = sorted(range(len(ix)), key=lambda j: math.inf if best[j] is None else best[j])
            acc, half, jm = 0, sum(wt) / 2.0, order[-1]
            for j in order:
                acc += wt[j]
                if acc >= half:
                    jm = j
                    break
            w = {m: per[m][jm] for m in modes}
            w["n"] = sum(wt)
            w["best_ratio"] = best[jm]
            w["share"] = sum(n for b, n in zip(best, wt) if b is not None and b <= COMPETITIVE) / float(sum(wt))
            w["_pairs"] = [(c, b, n) for c, b, n in zip(carp, bmin, wt)]
            mins["work"] = w
        else:
            mins["work"] = None
        blocks.append(mins)
    # the per-block arrays the page draws
    out_rows = []
    count = []
    for bi, mins in enumerate(blocks):
        row = []
        yes = 0
        for k, _label in KINDS:
            x = mins[k]
            if x is None:
                row.append(None)
                continue
            vals = [x[m] for m in modes]
            if k == "work":
                br = x["best_ratio"]
            else:
                opts = [x[m] for m in ("transit", "walk_c", "bike_c") if x[m] is not None]
                br = min(opts) / x["car"] if opts and x["car"] else None
            # the verdict on the unrounded ratio (work: at least half the block group's commuters); round for display
            ok = (x["share"] >= 0.5) if k == "work" else (br is not None and br <= COMPETITIVE)
            yes += ok
            br = None if br is None else round(br, 2)
            row.append(vals + [br] + ([x["n"], round(x["share"], 3)] if k == "work" else []))
        count.append(yes)
        out_rows.append(row)
    # How much the parking minutes decide it: the daily places' shares with less time added to the car
    sens = {}
    for acc in (0.0, CAR_ACCESS_MIN / 2):
        row = {}
        for ki, k in enumerate(PLACES):
            y = n = 0
            for p, mins in zip(pop, blocks):
                x = mins[k]
                n += p
                if x["car"] is None:
                    continue
                opts = [x[m] for m in ("transit", "walk_c", "bike_c") if x[m] is not None]
                if opts and min(opts) <= COMPETITIVE * (x["car"] - CAR_ACCESS_MIN + acc):
                    y += p
            row[k] = round(100.0 * y / n)
        y = n = 0
        seen = set()
        for g, mins in zip(geoids, blocks):
            if g[:12] in seen or mins["work"] is None:
                continue
            seen.add(g[:12])
            for c, b, w in mins["work"]["_pairs"]:
                n += w
                if c is not None and b is not None and b <= COMPETITIVE * (c - CAR_ACCESS_MIN + acc):
                    y += w
        row["work"] = round(100.0 * y / n)
        sens[str(acc)] = row
    # Work by commuter, each home block group once
    seen, wy, wn = set(), 0.0, 0
    for g, mins in zip(geoids, blocks):
        if mins["work"] is not None and g[:12] not in seen:
            seen.add(g[:12])
            wy += mins["work"]["share"] * mins["work"]["n"]
            wn += mins["work"]["n"]
    if wn != sum(n for _o, _w, n in pairs):
        sys.exit("CHECK FAILED: work commuters %d vs the pairs' %d" % (wn, sum(n for _o, _w, n in pairs)))
    if len(Tr["work"]) != len(pairs):
        sys.exit("CHECK FAILED: transit.json has %d work pairs, routes.json %d" % (len(Tr["work"]), len(pairs)))
    daily = read(DAILY)
    return {
        "work_commuter_share": round(wy / wn, 3),
        "sf_to_sf_jobs": C["lodes"]["sf_to_sf_jobs"],
        "sensitivity": sens,
        "kinds": KINDS, "modes": modes, "geoid": geoids, "pop": pop, "rows": out_rows, "count": count,
        "params": {"walk_fpm": WALK_FPM, "ride_mph": RIDE_MPH, "comfort_pct": COMFORT_PCT, "limit_min": LIMIT_MIN,
                   "car_access_min": CAR_ACCESS_MIN, "park_source": PARK_SOURCE, "competitive": COMPETITIVE,
                   "competitive_source": COMPETITIVE_SOURCE, "transit": Tr["params"], "routes": R["params"]},
        "residents": sum(pop), "census_residents": daily["residents"],
        "commuters": sum(n for _o, _w, n in pairs),
    }


def checks(d):
    bad = []
    if d["residents"] != d["census_residents"]:
        bad.append("residents %d vs the Census total %d" % (d["residents"], d["census_residents"]))
    if len(set(d["geoid"])) != len(d["geoid"]):
        bad.append("a block listed twice")
    modes = d["modes"]
    ci = {m: modes.index(m) for m in modes}
    for g, row in zip(d["geoid"], d["rows"]):
        for (k, _l), x in zip(d["kinds"], row):
            if x is None:
                continue
            if k != "work" and x[ci["car"]] is None:
                bad.append("%s %s: no car minutes" % (g, k))
            for v in x[:len(modes)]:
                if v is not None and not 0 <= v <= LIMIT_MIN + CAR_ACCESS_MIN:
                    bad.append("%s %s: minutes %s out of range" % (g, k, v))
            for m in ("walk", "bike"):
                f, c = x[ci[m]], x[ci[m + "_c"]]
                if k != "work" and f is not None and c is not None and c < f - 0.15:
                    bad.append("%s %s: comfortable %s %s faster than fastest %s" % (g, k, m, c, f))
        if len(bad) > 20:
            break
    return bad


def write_html(d):
    map_head = subprocess.run(
        ["node", "--input-type=module", "-e",
         "const m = await import(%s); process.stdout.write(m.MAP_HEAD);" % json.dumps(str(ROOT / "site/src/maplibre.mjs"))],
        check=True, capture_output=True, text=True, env={k: v for k, v in os.environ.items() if k != "GOOGLE_MAPS_KEY"}).stdout
    layout_css = subprocess.run(
        ["node", "--input-type=module", "-e",
         "import fs from 'node:fs'; const s = fs.readFileSync(%s, 'utf8'); const m = s.match(/:root\\s*\\{[^}]*\\}/); process.stdout.write(m ? m[0] : '');"
         % json.dumps(str(ROOT / "site/src/layout.mjs"))], check=True, capture_output=True, text=True).stdout
    daily = read(DAILY)
    page = {k: v for k, v in d.items() if not k.startswith("_")}
    page["outlines"] = outlines(d["geoid"], daily)
    tp = d["params"]["transit"]
    page["updated"] = {"transit_read": tp.get("gtfs_fetched") or "unknown", "service": tp["departure"][:10]}
    page["about"] = about(d)
    blob = json.dumps(page, separators=(",", ":"), sort_keys=True).replace("<", "\\u003c")
    html = (TEMPLATE.read_text().replace("__MAP_HEAD__", map_head).replace("__ROOT_TOKENS__", layout_css)
            .replace("__DATA__", blob))
    EMBED.mkdir(parents=True, exist_ok=True)
    (EMBED / "index.html").write_text(html)


def about(d):
    """The page's About this data, from the parameters the build used."""
    p = d["params"]
    tp = p["transit"]
    return "".join([
        "<p>A prototype. For every populated 2020 census block, we time a trip to the nearest grocery, elementary "
        "school, high school, library, park and commercial district (the Daily Trips map's places), and to work using "
        "the block group's actual commutes (<a href='https://lehd.ces.census.gov/data/'>LEHD LODES 2023</a>, SF "
        "residents working elsewhere in SF; the block's figure is the middle commuter's). Each mode's door-to-door "
        "time is divided by the car's.</p>",
        "<p><b>Competitive</b> means at most %sx the car's time. <a href='https://pmc.ncbi.nlm.nih.gov/articles/"
        "PMC7430282'>Gartsman et al. 2020</a>, citing the Transit Capacity and Quality of Service Manual, say transit "
        "&ldquo;can take up to 1.5&times; to 2&times; as long as driving and still be sufficiently competitive&rdquo;; "
        "we use the strict end. Drivers who regularly ride transit see it at about 1.6&times; car time "
        "(<a href='https://research.vu.nl/ws/files/2817896/perceptionsofpublictransport.pdf'>van Exel and Rietveld "
        "2010</a>).</p>" % p["competitive"],
        "<p><b>Car</b>: the Daily Trips map's drive times (OpenStreetMap streets at SFCTA's 13.4 mph morning median, "
        "re-timed to Google's drive times), plus %s minutes to park and walk: <a href='https://github.com/BayAreaMetro/"
        "travel-model-one'>MTC Travel Model One</a>'s terminal time, SF's median 3.1 minutes, at each end. Downtown "
        "zones in that file run higher (4.4 to 5.2 minutes), so this is kind to driving there.</p>" % p["car_access_min"],
        "<p><b>Muni</b>: <a href='https://r5py.readthedocs.io/'>r5py</a> (Conveyal R5) on SFMTA's GTFS, the median "
        "door-to-door time over departures every minute from 8:00 to 8:59 AM on %s, walking at %d feet a minute, "
        "Muni or walking, whichever is faster. Waits and walks to stops aren't scored for comfort, so Muni counts as "
        "a comfortable option wherever it runs.</p>" % (tp["departure"][:10], p["walk_fpm"]),
        "<p><b>Walk and bike</b> on the Street Roles network the comfort score uses, walking at %d feet a minute "
        "(about 3 mph) and riding at %d mph. The fastest bike route takes any street, one-ways only with traffic. "
        "The <b>comfortable</b> route counts a block or crossing as comfortable when at least %d%% of people are "
        "comfortable on it, by our comfort score (Jensen's Danish ratings, the bike levels set to SFMTA's 2023 "
        "survey); that cut is our assumption. A comfortable walk uses only such blocks and crossings. A comfortable "
        "ride rides those and walks the bike on the rest, as the Daily Trips map's low-stress route does. Nothing "
        "is added for locking a bike. Hills aren't counted.</p>" % (p["walk_fpm"], p["ride_mph"], p["comfort_pct"]),
        "<p><b>The parking minutes decide a lot.</b> With %s minutes for parking and walking, %s of residents have a "
        "competitive comfortable option to the nearest grocery, %s to the nearest high school and %d%% of commuters "
        "to work. With %s minutes (one trip end only) it's %s, %s and %s; with none, as Access Across America "
        "counts, %s, %s and %s. A car trip here is never under about 8 minutes, so for nearby places the yes or no "
        "barely varies; the shading by ratio shows more.</p>" % (
            p["car_access_min"], pct(d, "grocery", None), pct(d, "high", None), round(100 * d["work_commuter_share"]),
            CAR_ACCESS_MIN / 2, pct(d, "grocery", str(CAR_ACCESS_MIN / 2)), pct(d, "high", str(CAR_ACCESS_MIN / 2)),
            pct(d, "work", str(CAR_ACCESS_MIN / 2)), pct(d, "grocery", "0.0"), pct(d, "high", "0.0"),
            pct(d, "work", "0.0")),
        "<p>The car's time is fitted to Google's; the bike's isn't (no lock-up minute, a flat 10 mph), which favours "
        "biking. The drive network has no freeways and a flat speed, which slows long drives across town.</p>",
        "<p>Walk and bike times start at the block's centre point and Muni times at its street frontage, so a short "
        "walk or ride reads a minute or two longer than Muni's would. Muni counts as the trip only where it beats "
        "R5's own walk from the same frontage by a minute or more.</p>",
        "<p>Trips over %d minutes count as no trip. Work covers %s of LODES's %s SF-to-SF commuters: those who stay "
        "in their home block group, the shortest commutes, aren't in it. A block's work verdict is yes when at least "
        "half its block group's commuters have a competitive comfortable option, and its minutes are the middle "
        "commute's. Muni times are SFMTA's schedule for Wednesday %s, the last Wednesday the current feed covers; R5 "
        "rounds down to the minute, so we add half a minute.</p>" % (
            p["limit_min"], "{:,}".format(d["commuters"]), "{:,}".format(d["sf_to_sf_jobs"]), tp["departure"][:10]),
    ])


def pct(d, kind, acc):
    """'NN%': the share of residents with a competitive comfortable option to `kind`, at the build's car access
    minutes (acc None) or at d["sensitivity"][acc]."""
    if acc is not None:
        return "%d%%" % d["sensitivity"][acc][kind]
    if kind == "work":
        return "%d%%" % round(100 * d["work_commuter_share"])
    ki = [k for k, _ in KINDS].index(kind)
    b = len(d["modes"])
    y = sum(p for p, r in zip(d["pop"], d["rows"]) if r[ki] and r[ki][b] is not None and r[ki][b] <= COMPETITIVE)
    return "%d%%" % round(100.0 * y / sum(d["pop"]))


def outlines(geoids, daily):
    """Each block's outline from site/data/daily-trips.json (encodeRuns rings, sfMap.decode reads them), in geoids' order."""
    if daily["geoid"] != geoids:
        sys.exit("CHECK FAILED: daily-trips.json lists different blocks from routes.json")
    return daily["outline"]


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--routes", action="store_true", help="walk, bike and car-to-work routing (VM)")
    ap.add_argument("--transit", action="store_true", help="the R5 Muni matrix (VM)")
    ap.add_argument("--osm")
    ap.add_argument("--gtfs")
    ap.add_argument("--gtfs-sha")
    ap.add_argument("--osm-timestamp")
    ap.add_argument("--gtfs-fetched", help="the date the GTFS zip was read from SFMTA")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--chunk", type=int, default=100)
    ap.add_argument("--max-memory", help="each JVM's heap limit, read by r5py from the command line")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--html", action="store_true")
    a = ap.parse_args()
    from lib.stable import write_json
    OUT.mkdir(parents=True, exist_ok=True)
    if a.routes:
        return write_json(str(ROUTES), routes(), separators=(",", ":"), sort_keys=True)
    if a.transit:
        return write_json(str(TRANSIT), transit(a), separators=(",", ":"), sort_keys=True)
    d = read(MAP) if (a.check or a.html) else build()
    bad = checks(d)
    for b in bad:
        print("CHECK FAILED:", b, file=sys.stderr)
    if bad:
        sys.exit(1)
    if a.check:
        return
    if not a.html:
        write_json(str(MAP), d, separators=(",", ":"), sort_keys=True)
    write_html(d)
    print("wrote %s and %s" % (MAP, EMBED / "index.html"), file=sys.stderr)


if __name__ == "__main__":
    main()
