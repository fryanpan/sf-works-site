#!/usr/bin/env python3
"""On a VM: for one area at a time, R5 Muni minutes from the area's homes to every commute and high school destination under each lever on each line that serves it, in out/muni-area-scenarios/library/<area>.json, which the scenario planner adds up in the browser.

    python tools/muni/area-scenarios/area-scenario-library.py --gtfs muni.zip --osm sf.osm.pbf \
        --areas "Bayview Hunters Point,Excelsior" [--kind neighborhood|district] [--workers 4] [--only base,22:f2] [--long-only]

Heavy (R5); never on the Mac. Reads out/muni-area-scenarios/inputs.json (area-scenario-prep.py).

THE ROUTING  The convenience map's own (tools/travel/convenience-map.py transit_only(), _chunk()): r5py (Conveyal R5),
transit and walking, every departure minute from 8:00 to 8:59 AM on the feed's service date (--date, the map's
out/full-map/muni-stops.json serviceDate), the median minutes over the hour (Conway, Byrd and van der Linden 2017's
averaging; R5 counts a minute with no trip as unreachable), walking at 270 ft a minute, up to 60 minutes. A block's
high school trip starts from the fastest of its street-frontage points; a commute from its home block group's corner
to the work block group's corner. Only pairs with someone in them are kept: SFUSD 9-12 students by home zip and school
(high-schools.json, as the map), LEHD LODES 2023 SF-to-SF commuters by home and work block group (commutes.json).

THE LEVERS  Conveyal's scenario edits, applied to the built network as R5 scenario modifications (lib/r5_levers.py,
  which takes the trips to add and stops to drop from lib/gtfs_levers.py), each routed in full, one at a time:
  f<k>    the line runs k times as often (FREQ_LEVELS): each gap between trips gets k - 1 more, scheduled
  sa<p>   the line's trips take p percent less time between stops inside the area (SPEED_LEVELS), as a bus lane or
          signal priority there would give; the page takes smaller p in proportion, which --check-lines tests at
          CHECK_SPEED
  sl<p>   the same along the whole line
  st      stops inside the area closer than STOP_SPACING_FT to the previous kept stop are dropped, each saving
          STOP_SAVED_S seconds
  new     a new route (new_route()): from the area's busiest stop to the stop nearest the area's largest group of
          commuters whose Muni trip isn't convenient, every NEW_HEADWAY_MIN minutes
TRIPS OVER AN HOUR  The map counts no Muni trip over 60 minutes, so the base above has none for them. What a lever adds to
  such a trip still depends on how long it takes today, so each area's base is routed once more, up to LONG_MIN minutes,
  and library-long/<area>.json keeps the minutes of the pairs the base has none for (null: over LONG_MIN too). --long-only
  does just that for a library already routed, and fails unless the pairs both runs reach within the hour agree.
A block's trips start from one of its frontage points, the one nearest their middle (the map takes the fastest of
all of them; a lever's change is measured at this one). A line serves the area when it stops within SERVE_M metres of
it in the 8 AM hour. A stop is inside the area when it
is within STOP_IN_M metres of it. Each lever's file lists only the pairs whose minutes it moves by 0.1 or more.

TIMING  Each variant's seconds to edit the feed, build R5's network and route the matrix go to <area>.timing.json beside
  the library (not tracked, since they change every run).

Checks (a failure exits 1 and writes nothing for the area): the base run reaches at least MIN_REACHED of the pairs it
routes; no lever that adds service or speed makes any pair slower by more than SLOWER_TOL minutes (R5's median can
move by a fraction of a minute when trips shift); the stop lever removes at least one stop on the lines it is run for,
or is left out. Idempotent: no run date, rounded, sorted keys.
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import datetime as dt
import hashlib
import json
import os
import re
import tempfile
import time

# r5py keeps built networks and a feed's link by its file name in one cache; a cache of our own keeps two runs (or
# another tool's feed of the same name) from sharing one
os.environ.setdefault("XDG_CACHE_HOME", str(pathlib.Path(paths.ROOT) / "scratch" / "r5-cache"))

ROOT = pathlib.Path(paths.ROOT)
OUT = ROOT / "out" / "muni-area-scenarios"
LIB_DIR = OUT / "library"
LONG_DIR = OUT / "library-long"
WALK_FPM = 230   # the convenience map's walk (convenience-map.py WALK_FPM); area-scenario-build.py fails on a mismatch
R5_WALK_KMH = WALK_FPM * 60 / 3280.84
LIMIT_MIN = 60
LONG_MIN = 90              # the base's second run (TRIPS OVER AN HOUR); SLIM keeps every trip it can use
LONG_AGREE = 0.995         # of the pairs both runs reach, the share within 0.1 minutes of each other
WINDOW_MIN = 60
DEPART = (8, 0)
SLIM = (6 * 3600 + 30 * 60, 10 * 3600 + 30 * 60)   # trips running in this span are kept (window plus the 60-minute limit)
FREQ_LEVELS = (2, 3)
SPEED_LEVELS = (30,)       # the page interpolates in percent from 0; CHECK_SPEED tests that on the --check-lines
CHECK_SPEED = 15
STOP_SPACING_FT = 1000      # [inference — mine] SFMTA's Muni Forward stop spacing guideline is cited as 800 to 1,360 ft; 1,000 sits inside it
STOP_SAVED_S = 20           # [inference — mine] seconds of deceleration, dwell and acceleration saved per skipped stop
NEW_HEADWAY_MIN = 10
NEW_MPH = 9.0               # [inference — mine] about Muni's scheduled bus speed in the AM peak
SERVE_M = 400
STOP_IN_M = 50
MIN_REACHED = 0.5
SLOWER_TOL = 1.5


def read(p):
    return json.load(open(p, encoding="utf-8"))


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def area_shapes(kind):
    from shapely.geometry import shape
    if kind == "neighborhood":
        fs = read(ROOT / "data/extract/neighborhoods/analysis-neighborhoods.geojson")["features"]
        return {f["properties"]["nhood"]: shape(f["geometry"]) for f in fs}
    D = read(ROOT / "site/data/supervisor-districts.json")["districts"]
    return {str(d["district"]): shape({"type": "MultiPolygon", "coordinates": d["coords"]}) for d in D}


def service_ids(feed, day):
    ds = day.strftime("%Y%m%d")
    wd = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"][day.weekday()]
    on = set()
    if "calendar" in feed:
        c = feed["calendar"]
        on = set(c[(c[wd] == "1") & (c["start_date"] <= ds) & (c["end_date"] >= ds)]["service_id"])
    if "calendar_dates" in feed:
        cd = feed["calendar_dates"]
        on |= set(cd[(cd["date"] == ds) & (cd["exception_type"] == "1")]["service_id"])
        on -= set(cd[(cd["date"] == ds) & (cd["exception_type"] == "2")]["service_id"])
    return on


def to_metres(geom):
    import pyproj
    from shapely.ops import transform
    tf = pyproj.Transformer.from_crs("EPSG:4326", "EPSG:26910", always_xy=True).transform
    return transform(tf, geom)


def area_lines(feed, poly):
    """{route: set of its stops inside the area} for the routes stopping within SERVE_M of it in the window, and the
    stops inside."""
    from shapely.geometry import Point
    S = feed["stops"]
    pm = to_metres(poly)
    near, inside = set(), set()
    import pyproj
    tf = pyproj.Transformer.from_crs("EPSG:4326", "EPSG:26910", always_xy=True)
    for sid, lon, lat in zip(S["stop_id"], S["stop_lon"].astype(float), S["stop_lat"].astype(float)):
        x, y = tf.transform(lon, lat)
        d = pm.distance(Point(x, y))
        if d <= SERVE_M:
            near.add(sid)
        if d <= STOP_IN_M:
            inside.add(sid)
    st, tr = feed["stop_times"], feed["trips"]
    hit = st[st["stop_id"].isin(near) & (st["dep_s"] >= DEPART[0] * 3600) & (st["dep_s"] < DEPART[0] * 3600 + 3600)]
    routes = sorted(set(tr[tr["trip_id"].isin(set(hit["trip_id"]))]["route_id"]))
    rst = st.merge(tr[["trip_id", "route_id"]], on="trip_id")
    out = {}
    for r in routes:
        out[r] = set(rst[(rst["route_id"] == r) & rst["stop_id"].isin(inside)]["stop_id"])
    return out, inside


W = {}


def _init(slim_zip, slim_pickle, osm, origins, dests, depart):
    import pickle
    from lib import r5_fast
    r5_fast.no_jni_check()
    from lib import r5_inputs
    W.update(feed=pickle.load(open(slim_pickle, "rb")), origins=origins, dests=dests, depart=depart,
             fid=pathlib.Path(slim_zip).stem, net=r5_inputs.network(osm, [slim_zip]))


def _run(job):
    """(variant id, matrix rows [(origin, destination, minutes)], seconds by step) for one variant: its levers applied
    to the base network as R5 scenario modifications (lib/r5_levers.py), then the matrix."""
    import geopandas
    import numpy
    import r5py
    import shapely
    from lib import r5_levers
    vid, spec = job
    limit = LONG_MIN if vid == "long" else LIMIT_MIN
    t0 = time.time()
    net, nmods = r5_levers.apply(W["net"], W["feed"], W["fid"], spec)
    t1 = time.time()
    if spec and not nmods:
        # a faster-in-area lever on a line with no two consecutive stops in the area (an express that only stops
        # once here) has nothing to speed up: today's minutes, not routed. Any other lever with no edit is a bug.
        if all(e["lever"] == "speed" and e.get("stops") for e in spec):
            return vid, None, {"patch": round(t1 - t0, 2), "matrix": 0, "mods": 0}
        raise RuntimeError("variant %s made no R5 modification" % vid)
    O = geopandas.GeoDataFrame({"id": ["o%d" % i for i in range(len(W["origins"]))]},
                               geometry=[shapely.Point(*p) for p in W["origins"]], crs="EPSG:4326")
    D = geopandas.GeoDataFrame({"id": ["d%d" % i for i in range(len(W["dests"]))]},
                               geometry=[shapely.Point(*p) for p in W["dests"]], crs="EPSG:4326")
    ttm = r5py.TravelTimeMatrix(net, origins=O, destinations=D, departure=W["depart"],
                                departure_time_window=dt.timedelta(minutes=WINDOW_MIN),
                                transport_modes=[r5py.TransportMode.TRANSIT, r5py.TransportMode.WALK],
                                speed_walking=R5_WALK_KMH, max_time=dt.timedelta(minutes=limit),
                                max_time_walking=dt.timedelta(minutes=limit), percentiles=[50], snap_to_network=True)
    t2 = time.time()
    tt = ttm["travel_time"].to_numpy(dtype=float, na_value=numpy.nan)
    fr = numpy.array([int(x[1:]) for x in ttm["from_id"]])
    to = numpy.array([int(x[1:]) for x in ttm["to_id"]])
    ok = numpy.isfinite(tt)
    return vid, numpy.column_stack([fr[ok], to[ok], tt[ok]]).astype(numpy.float32), \
        {"patch": round(t1 - t0, 2), "matrix": round(t2 - t1, 1), "mods": nmods}


def new_route(feed, area_inside, I, area_bgs, base_work, svc):
    """The candidate new route: the area's stop with the most departures in the 8 AM hour, to the stop nearest the
    work corner that the most of the area's commuters go to without a Muni trip within LIMIT_MIN... or, when every
    commute has one, the slowest, with stops about every half mile on the straight line between, snapped to the
    nearest existing stop."""
    from lib import gtfs_levers as G
    st = feed["stop_times"]
    am = st[st["stop_id"].isin(area_inside) & (st["dep_s"] >= DEPART[0] * 3600) & (st["dep_s"] < DEPART[0] * 3600 + 3600)]
    if am.empty:
        return None
    start = am["stop_id"].value_counts().sort_index().sort_values(ascending=False, kind="stable").index[0]
    score = {}
    for b in area_bgs:
        for w, n in I["pairs"][b]:
            m = base_work.get((b, w))
            score[w] = score.get(w, 0) + n * (LIMIT_MIN + 1 if m is None else m)
    if not score:
        return None
    w = max(sorted(score), key=lambda k: score[k])
    S = feed["stops"]
    xs, ys, ids = list(S["stop_lon"].astype(float)), list(S["stop_lat"].astype(float)), list(S["stop_id"])
    pos = {s: (x, y) for s, x, y in zip(ids, xs, ys)}

    def nearest(x, y):
        return min(range(len(ids)), key=lambda i: (xs[i] - x) ** 2 + ((ys[i] - y) * 1.26) ** 2)
    wx, wy = I["bg"][w][2]
    end = ids[nearest(wx, wy)]
    (ax, ay), (bx, by) = pos[start], pos[end]
    dist = G.haversine_m(ax, ay, bx, by)
    n = max(1, int(dist // 800))
    seq = [start]
    for k in range(1, n):
        s = ids[nearest(ax + (bx - ax) * k / n, ay + (by - ay) * k / n)]
        if s not in seq:
            seq.append(s)
    if end not in seq:
        seq.append(end)
    return {"lever": "new", "route": "NEW", "stop_ids": seq, "headway_min": NEW_HEADWAY_MIN, "start_s": 6 * 3600,
            "end_s": 10 * 3600, "mph": NEW_MPH, "service_ids": sorted(svc), "to_bg": I["bg"][w][0],
            "from_stop": start, "to_stop": end, "miles": round(dist / 1609.344, 2),
            "coords": [[round(pos[x][0], 5), round(pos[x][1], 5)] for x in seq]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--gtfs", required=True)
    ap.add_argument("--osm", required=True)
    ap.add_argument("--areas", required=True)
    ap.add_argument("--kind", default="neighborhood", choices=["neighborhood", "district"])
    ap.add_argument("--date", default="2027-01-13")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--only", default="", help="variant ids to run, comma separated (base always runs)")
    ap.add_argument("--check-lines", default="", help="lines also routed at CHECK_SPEED, to test the page's interpolation")
    ap.add_argument("--min-reached", type=float, default=None,
                    help="lower MIN_REACHED for an area named in --areas that Muni barely reaches (Treasure Island: 34%%)")
    ap.add_argument("--long-only", action="store_true", help="only the base run up to LONG_MIN minutes, beside a library already routed")
    ap.add_argument("--combos", default="", help="extra combined variants to check additivity, ';'-separated lists of ids joined by '+'")
    a, _r5 = ap.parse_known_args()   # r5py reads its own --max-memory from sys.argv
    import concurrent.futures
    import hashlib
    import multiprocessing
    import pickle
    import numpy as np
    from lib import gtfs_levers as G
    from lib.stable import write_json
    I = read(OUT / "inputs.json")
    day = dt.date.fromisoformat(a.date)
    depart = dt.datetime.combine(day, dt.time(*DEPART))
    t0 = time.time()
    full = G.read_feed(a.gtfs)
    svc = service_ids(full, day)
    base = G.slim(full, svc, *SLIM)
    gsha = hashlib.sha256(open(a.gtfs, "rb").read()).hexdigest()[:16]
    print("feed read and slimmed: %d trips (%.0fs)" % (len(base["trips"]), time.time() - t0), flush=True)
    work_dir = pathlib.Path(tempfile.mkdtemp(prefix="asc-base-"))
    bp = work_dir / "base.pkl"
    pickle.dump(base, open(bp, "wb"))
    slim_zip = work_dir / ("muni-slim-%s.zip" % gsha)   # the feed id R5 prefixes ids with is this file's stem
    G.write_feed(base, str(slim_zip))
    from lib import r5_fast
    r5_fast.no_jni_check()
    from lib import r5_inputs
    tb = time.time()
    r5_inputs.network(a.osm, [str(slim_zip)])   # built once here, so the workers load it from the cache
    routed_on = r5_inputs.record(a.osm, [str(slim_zip)], cut_from={slim_zip.name: gsha})
    print("base network built (%.0fs)" % (time.time() - tb), flush=True)
    shapes = area_shapes(a.kind)
    col = 3 if a.kind == "neighborhood" else 4
    hw = G.headways(base, DEPART[0] * 3600, DEPART[0] * 3600 + 3600)
    rname = dict(zip(base["routes"]["route_id"], base["routes"]["route_short_name"]))
    LIB_DIR.mkdir(parents=True, exist_ok=True)
    LONG_DIR.mkdir(parents=True, exist_ok=True)
    for area in [s.strip() for s in a.areas.split(",") if s.strip()]:
        ta = time.time()
        poly = shapes[area]
        lines, inside = area_lines(base, poly)
        blocks = [i for i, b in enumerate(I["blocks"]) if b[col] == area]
        bgs = [i for i, b in enumerate(I["bg"]) if b[col] == area and I["pairs"][i] and b[1] is not None]
        origins, okey = [], []
        for i in blocks:   # one frontage point a block: the one nearest the middle of its points
            ps = I["blocks"][i][2]
            mx, my = sum(p[0] for p in ps) / len(ps), sum(p[1] for p in ps) / len(ps)
            origins.append(min(ps, key=lambda p: ((p[0] - mx) ** 2 + (p[1] - my) ** 2, p))); okey.append(("b", i))
        for i in bgs:
            origins.append(I["bg"][i][1]); okey.append(("g", i))
        work_bgs = sorted({w for i in bgs for w, _n in I["pairs"][i] if I["bg"][w][2] is not None})
        dests = [I["bg"][w][2] for w in work_bgs] + [[x, y] for _n, x, y in I["schools"]]
        nw = len(work_bgs)
        wpos = {w: k for k, w in enumerate(work_bgs)}
        # which schools each block sends students to (high-schools.json, by the block's zip)
        hs = {i: I["high_zips"].get(I["block_zip"][i] or "", []) for i in blocks}

        def collect(rows):
            """{"h": {(block, school): minutes}, "w": {(bg, work bg): minutes}} from matrix rows."""
            hb, wk = {}, {}
            for o, d, m in rows:
                kind, i = okey[int(o)]
                d = int(d)
                if kind == "b" and d >= nw:
                    k = (i, d - nw)
                    if m < hb.get(k, 1e9):
                        hb[k] = float(m)
                elif kind == "g" and d < nw:
                    wk[(i, work_bgs[d])] = float(m)
            h = {(i, j): hb.get((i, j)) for i in blocks for j, _n in hs[i]}
            w = {(i, ww): wk.get((i, ww)) for i in bgs for ww, _n in I["pairs"][i] if ww in wpos}
            return h, w
        def write_long(rows, base_h, base_w):
            """library-long/<area>.json from the LONG_MIN run: the minutes of each pair the base has none for."""
            lh, lw = collect(rows)
            both = [(lp[k], m) for lp, bp in ((lh, base_h), (lw, base_w)) for k, m in bp.items() if m is not None]
            off = sum(x is None or abs(x - m) > 0.1 for x, m in both)
            if set(lh) != set(base_h) or set(lw) != set(base_w) or off > (1 - LONG_AGREE) * len(both):
                sys.exit("CHECK FAILED: %s: %d of the %d pairs reached within the hour differ in the %d-minute run" % (area, off, len(both), LONG_MIN))
            miss = {n: {"%d|%d" % k: (None if lp[k] is None else round(max(lp[k], LIMIT_MIN), 1)) for k, m in sorted(bp.items()) if m is None}
                    for n, lp, bp in (("high", lh, base_h), ("work", lw, base_w))}
            write_json(str(LONG_DIR / ("%s.json" % slug(area))), {
                "area": area, "kind": a.kind, "agree": [len(both) - off, len(both)], "base": miss,
                "params": {"engine": "r5py (Conveyal R5)", "gtfs_sha256": gsha, "departure": depart.isoformat(), "window_minutes": WINDOW_MIN,
                           "walk_fpm": WALK_FPM, "max_minutes": LONG_MIN, **routed_on}}, separators=(",", ":"), sort_keys=True)
            n = [v for m in miss.values() for v in m.values()]
            print("%s: %d pairs over the hour, %d of them within %d minutes; %d of %d pairs within the hour agree (%.0fs)" % (
                area, len(n), sum(v is not None for v in n), LONG_MIN, len(both) - off, len(both), time.time() - ta), flush=True)

        if a.long_only:
            B = read(LIB_DIR / ("%s.json" % slug(area)))["base"]
            back = lambda d: {tuple(map(int, k.split("|"))): m for k, m in d.items()}   # noqa: E731
            with concurrent.futures.ProcessPoolExecutor(1, mp_context=multiprocessing.get_context("spawn"), initializer=_init,
                                                        initargs=(str(slim_zip), str(bp), a.osm, origins, dests, depart)) as pool:
                write_long(pool.submit(_run, ("long", [])).result()[1], back(B["high"]), back(B["work"]))
            continue
        check_lines = set(x for x in a.check_lines.split(",") if x)
        variants = {"base": []}
        stops_dropped = {}
        for r in lines:
            for k in FREQ_LEVELS:
                variants["%s:f%d" % (r, k)] = [{"lever": "freq", "route": r, "mult": k}]
            for p in SPEED_LEVELS + ((CHECK_SPEED,) if r in check_lines else ()):
                if lines[r]:
                    variants["%s:sa%d" % (r, p)] = [{"lever": "speed", "route": r, "pct": p, "stops": sorted(lines[r])}]
                variants["%s:sl%d" % (r, p)] = [{"lever": "speed", "route": r, "pct": p, "stops": None}]
            drop = G.stops_to_remove(base, r, lines[r], STOP_SPACING_FT)
            if drop:
                stops_dropped[r] = sorted(drop)
                variants["%s:st" % r] = [{"lever": "stops", "route": r, "stops": sorted(lines[r]),
                                          "spacing_ft": STOP_SPACING_FT, "saved_s": STOP_SAVED_S}]
        only = [x for x in a.only.split(",") if x]
        jobs = [("base", [])]
        pool = concurrent.futures.ProcessPoolExecutor(
            a.workers, mp_context=multiprocessing.get_context("spawn"), max_tasks_per_child=40,
            initializer=_init, initargs=(str(slim_zip), str(bp), a.osm, origins, dests, depart))
        vid, rows, secs0 = pool.submit(_run, jobs[0]).result()
        hb0, wk0 = collect(rows)
        reached = sum(v is not None for v in list(hb0.values()) + list(wk0.values())) / max(1, len(hb0) + len(wk0))
        print("%s: %d lines, %d origins, %d destinations, base %s, %.0f%% of pairs reached (%.0fs)" % (
            area, len(lines), len(origins), len(dests), secs0, 100 * reached, time.time() - ta), flush=True)
        if reached < (a.min_reached if a.min_reached is not None else MIN_REACHED):
            sys.exit("CHECK FAILED: %s: the base run reaches %.0f%% of pairs" % (area, 100 * reached))
        write_long(pool.submit(_run, ("long", [])).result()[1], hb0, wk0)
        nr = new_route(base, inside, I, bgs, wk0, svc)
        if nr:
            variants["NEW:new"] = [nr]
        for c in [x for x in a.combos.split(";") if x]:   # an area without one of the levers skips the combination
            if all(v in variants for v in c.split("+")):
                variants[c] = [e for v in c.split("+") for e in variants[v]]
        todo = [(v, s) for v, s in sorted(variants.items()) if v != "base" and (not only or v in only or "+" in v)]
        res = {"base": (hb0, wk0, secs0)}
        # each routed variant is kept as it lands, so a run that stops partway picks up where it left off; the cache
        # is keyed by feed, area, origins, destinations and the routing settings, so a change to any of them starts afresh (not tracked)
        ck = hashlib.sha256(json.dumps([gsha, area, origins, dests, depart.isoformat(), R5_WALK_KMH, WINDOW_MIN, LIMIT_MIN,
                                         STOP_SPACING_FT, STOP_SAVED_S, NEW_HEADWAY_MIN, NEW_MPH]).encode()).hexdigest()[:12]
        cdir = LIB_DIR / (".cache-%s-%s" % (slug(area), ck))
        cdir.mkdir(parents=True, exist_ok=True)
        cached = {}
        for v, _s in todo:
            f = cdir / (re.sub(r"[^A-Za-z0-9_.+-]", "_", v) + ".npy")
            if f.exists():
                cached[v] = f
        tv = time.time()
        for v, f in sorted(cached.items()):
            rows = np.load(f, allow_pickle=False)
            res[v] = (hb0, wk0, {"cached": True}) if rows.shape[1] == 4 else collect(rows) + ({"cached": True},)
        if cached:
            print("  %d variants from the cache" % len(cached), flush=True)
        for f in concurrent.futures.as_completed([pool.submit(_run, j) for j in todo if j[0] not in cached]):
            vid, rows, secs = f.result()
            cf = cdir / (re.sub(r"[^A-Za-z0-9_.+-]", "_", vid) + ".npy")
            if rows is None:   # nothing to change: today's minutes
                np.save(cf, np.zeros((0, 4), dtype=np.float32))
                res[vid] = (hb0, wk0, secs)
                print("  %s nothing to change (%d of %d)" % (vid, len(res) - 1, len(todo)), flush=True)
                continue
            np.save(cf, rows)
            h, w = collect(rows)
            res[vid] = (h, w, secs)
            print("  %s %s (%d of %d, %.0fs)" % (vid, secs, len(res) - 1, len(todo), time.time() - tv), flush=True)
        pool.shutdown()
        # deltas against base: only moved pairs
        bad = []
        out_v = {}
        timing = {"base": secs0}
        for vid, (h, w, secs) in sorted(res.items()):
            if vid == "base":
                continue
            dh, dw = {}, {}
            for k, m in h.items():
                m0 = hb0[k]
                if m != m0 and (m is None or m0 is None or abs(m - m0) >= 0.1):
                    dh["%d|%d" % k] = None if m is None else round(m, 1)
                    if m0 is not None and (m is None or m - m0 > SLOWER_TOL) and not vid.endswith(":st"):
                        bad.append((vid, "h", k, m0, m))
            for k, m in w.items():
                m0 = wk0[k]
                if m != m0 and (m is None or m0 is None or abs(m - m0) >= 0.1):
                    dw["%d|%d" % k] = None if m is None else round(m, 1)
                    if m0 is not None and (m is None or m - m0 > SLOWER_TOL) and not vid.endswith(":st"):
                        bad.append((vid, "w", k, m0, m))
            out_v[vid] = {"high": dh, "work": dw}
            timing[vid] = secs
        if bad:
            print("  %d pairs slower under a lever that adds service, e.g. %s" % (len(bad), bad[:3]), flush=True)
            if len(bad) > 0.01 * (len(hb0) + len(wk0)) * max(1, len(out_v)):
                sys.exit("CHECK FAILED: %s: %d pairs slower under service-adding levers" % (area, len(bad)))
        doc = {
            "area": area, "kind": a.kind,
            "params": {"engine": "r5py (Conveyal R5)", "gtfs_sha256": gsha, "departure": depart.isoformat(),
                       "window_minutes": WINDOW_MIN, "walk_fpm": WALK_FPM, "max_minutes": LIMIT_MIN,
                       "freq_levels": FREQ_LEVELS, "speed_levels": SPEED_LEVELS, "stop_spacing_ft": STOP_SPACING_FT,
                       "stop_saved_s": STOP_SAVED_S, "serve_m": SERVE_M, "stop_in_m": STOP_IN_M,
                       "slower_pairs": len(bad), **routed_on},
            "lines": {r: {"name": rname.get(r, r), "headway": {d: round(hw[(r, d)], 1) for d in ("0", "1") if (r, d) in hw},
                          "stops_in_area": len(lines[r]), "stops_dropped": stops_dropped.get(r, [])} for r in sorted(lines)},
            "new_route": None if not nr else {k: v for k, v in nr.items() if k != "service_ids"},
            "base": {"high": {"%d|%d" % k: (None if v is None else round(v, 1)) for k, v in sorted(hb0.items())},
                     "work": {"%d|%d" % k: (None if v is None else round(v, 1)) for k, v in sorted(wk0.items())}},
            "variants": out_v,
        }
        p = LIB_DIR / ("%s.json" % slug(area))
        write_json(str(p), doc, separators=(",", ":"), sort_keys=True)
        # seconds per variant change every run, so they go beside the library, not in it (not tracked)
        json.dump({"area": area, "workers": a.workers, "total_s": round(time.time() - ta), "secs": timing},
                  open(LIB_DIR / ("%s.timing.json" % slug(area)), "w"), indent=1, sort_keys=True)
        print("wrote %s: %d variants (%.0fs)" % (p, len(out_v), time.time() - ta), flush=True)


if __name__ == "__main__":
    main()
