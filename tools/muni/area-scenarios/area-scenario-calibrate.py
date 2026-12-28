#!/usr/bin/env python3
"""On a VM: two checks of the area scenario planner's routing before its deltas are trusted, written to out/muni-area-scenarios/calibration.json.

    python tools/muni/area-scenarios/area-scenario-calibrate.py --equity --hist ~/muni-511/history --gtfs muni.zip --osm sf.osm.pbf
    python tools/muni/area-scenarios/area-scenario-calibrate.py --change 2023-08:2023-09:<route> --area "<neighborhood>" ...

Heavy (R5); never on the Mac.

1. --equity reproduces SFMTA's Muni Service Equity Strategy FY26-27 & FY27-28, Appendix B (sfmta.com/media/44786,
   adopted 2026-04-07): jobs reachable by Muni in 30, 45 and 60 minutes from each equity neighborhood. Their method,
   as Appendix B states it: Esri's Service Area tool on a pedestrian network and Muni's GTFS for September 2025,
   "Trip origin: equity neighborhood census tract centroids", "Start time: 4:00 pm, using Wednesdays as a
   representative weekday", walking at "around 3 mph", jobs from LEHD 2023 by census block. Ours: r5py on
   OpenStreetMap and 511's archived Muni schedule for Wednesday 17 September 2025 (511 historic Regional GTFS,
   tools/muni/muni-ewt/fetch_hist.py, extracted to Muni by extract_sf.py; its stop ids are SFMTA stop codes, placed
   with the current feed's stops.txt), a single departure at 4:00 pm (window of one minute, as a service area has one
   start time) and also the median over 4:00 to 4:59, walking 3 mph, from the centroid of each tract whose centroid
   lies in the neighborhood's Analysis Neighborhoods (EQUITY_NHOODS: SFMTA does not list its tracts, so this is our
   reading), to every SF block with LODES 2023 jobs (data/extract/access/jobs-2023.json). A block counts when any
   tract centroid reaches it within the minutes.

2. --change tests the planner's lever against a real service change: from 511's archive, a month A and a later month
   B in which one route's AM-peak trips rose. Routed three ways from the area's homes (as area-scenario-library.py):
   A as it ran, A with the frequency lever set to the route's measured rise (trips in 7 to 9 AM, B over A), and B as it
   ran. The lever's change in each commute and school pair's minutes is compared with the real change.

Checks: each run reaches at least one job from every neighborhood; the change test's route is in both months.
Idempotent: no run date, rounded, sorted keys.
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import csv
import datetime as dt
import gzip
import json
import os
import tempfile
import time

ROOT = pathlib.Path(paths.ROOT)
OUT = ROOT / "out" / "muni-area-scenarios"
CAL = OUT / "calibration.json"
# Appendix B, Figures 16 to 40: jobs reachable in 30, 45 and 60 minutes [primary — read 2026-12-05]
SFMTA = {"Bayview": [64000, 455000, 716000], "Chinatown": [573000, 707000, 748000],
         "Excelsior-Outer Mission": [85000, 659000, 753000], "Inner Mission": [600000, 724000, 757000],
         "Oceanview-Ingleside": [36000, 273000, 731000], "Treasure Island": [26000, 414000, 614000],
         "SoMa-Tenderloin": [627000, 737000, 752000], "Visitacion Valley": [30000, 162000, 660000],
         "Western Addition": [623000, 729000, 751000]}
# [inference — mine] SFMTA's equity neighborhoods read as SF Planning Analysis Neighborhoods
EQUITY_NHOODS = {"Bayview": ["Bayview Hunters Point"], "Chinatown": ["Chinatown"],
                 "Excelsior-Outer Mission": ["Excelsior", "Outer Mission"], "Inner Mission": ["Mission"],
                 "Oceanview-Ingleside": ["Oceanview/Merced/Ingleside"], "Treasure Island": ["Treasure Island"],
                 "SoMa-Tenderloin": ["South of Market", "Tenderloin"], "Visitacion Valley": ["Visitacion Valley"],
                 "Western Addition": ["Western Addition"]}
EQ_DAY = dt.date(2025, 9, 17)
EQ_MPH = 3.0
THRESH = (30, 45, 60)


def read(p):
    return json.load(open(p, encoding="utf-8"))


def feed_from_511(hist, month, day, current_zip):
    """A GTFS feed dict for one day of 511's archived Muni schedule: that day's trips (each archived trip carries its
    own dated service), the stops placed from the current feed by stop code, and the archive's routes."""
    import pandas as pd
    from lib import gtfs_levers as G
    d = os.path.join(hist, "regional-%s-so-sf" % month)
    ds = day.strftime("%Y%m%d")
    cd = pd.read_csv(os.path.join(d, "calendar_dates.csv.gz"), dtype=str, keep_default_na=False)
    svc = set(cd[(cd["date"] == ds) & (cd["exception_type"] == "1")]["service_id"])
    tr = pd.read_csv(os.path.join(d, "trips.csv.gz"), dtype=str, keep_default_na=False)
    tr = tr[tr["service_id"].isin(svc)].copy()
    tr["route_id"] = tr["route_id"].str[3:]
    tr["service_id"] = "D"
    keep = set(tr["trip_id"])
    parts = []
    for ch in pd.read_csv(os.path.join(d, "stop_times.csv.gz"), dtype=str, keep_default_na=False, chunksize=500000):
        parts.append(ch[ch["trip_id"].isin(keep)])
    st = pd.concat(parts, ignore_index=True)
    cur = G.read_feed(current_zip, keep=("stops", "agency"))
    stops = cur["stops"].copy()
    stops["stop_id"] = stops["stop_code"]
    stops = stops[stops["stop_id"] != ""].drop_duplicates("stop_id")
    known = set(stops["stop_id"])
    n0 = len(st)
    st = st[st["stop_id"].isin(known)].copy()
    ro = pd.read_csv(os.path.join(d, "routes.csv.gz"), dtype=str, keep_default_na=False)
    ro["route_id"] = ro["route_id"].str[3:]
    ro["agency_id"] = cur["agency"]["agency_id"].iloc[0] if "agency_id" in cur["agency"].columns else ""
    st["arr_s"] = st["arrival_time"].map(G._sec)
    st["dep_s"] = st["departure_time"].map(G._sec)
    st["seq"] = st["stop_sequence"].astype(int)
    cal = pd.DataFrame([{"service_id": "D", "date": ds, "exception_type": "1"}])
    feed = {"agency": cur["agency"], "routes": ro[["route_id", "agency_id", "route_short_name", "route_long_name", "route_type"]],
            "trips": tr[["route_id", "service_id", "trip_id", "direction_id"]],
            "stop_times": st[["trip_id", "arrival_time", "departure_time", "stop_id", "stop_sequence", "arr_s", "dep_s", "seq"]],
            "stops": stops[["stop_id", "stop_name", "stop_lat", "stop_lon"]], "calendar_dates": cal}
    return feed, {"trips": len(tr), "stop_times_dropped_unknown_stop": n0 - len(st), "stop_times": len(st)}


def matrix(osm, zp, origins, dests, depart, window_min, walk_kmh, limit=60):
    import geopandas
    import numpy
    import r5py
    import shapely
    from lib import r5_inputs
    net = r5_inputs.network(osm, [zp])
    O = geopandas.GeoDataFrame({"id": ["o%d" % i for i in range(len(origins))]},
                               geometry=[shapely.Point(*p) for p in origins], crs="EPSG:4326")
    D = geopandas.GeoDataFrame({"id": ["d%d" % i for i in range(len(dests))]},
                               geometry=[shapely.Point(*p) for p in dests], crs="EPSG:4326")
    ttm = r5py.TravelTimeMatrix(net, origins=O, destinations=D, departure=depart,
                                departure_time_window=dt.timedelta(minutes=window_min),
                                transport_modes=[r5py.TransportMode.TRANSIT, r5py.TransportMode.WALK],
                                speed_walking=walk_kmh, max_time=dt.timedelta(minutes=limit),
                                max_time_walking=dt.timedelta(minutes=limit), percentiles=[50], snap_to_network=True)
    tt = ttm["travel_time"].to_numpy(dtype=float, na_value=numpy.nan)
    fr = numpy.array([int(x[1:]) for x in ttm["from_id"]])
    to = numpy.array([int(x[1:]) for x in ttm["to_id"]])
    return fr, to, tt


def equity(a):
    import numpy as np
    from shapely.geometry import Point, Polygon, shape
    from shapely.ops import unary_union
    from lib import gtfs_levers as G
    t0 = time.time()
    feed, info = feed_from_511(a.hist, "2025-09", EQ_DAY, a.gtfs)
    tmp = tempfile.mkdtemp(prefix="asc-eq-")
    zp = os.path.join(tmp, "sep2025.zip")
    G.write_feed(feed, zp)
    print("Sept 2025 feed: %s (%.0fs)" % (info, time.time() - t0), flush=True)
    outl = read(ROOT / "data/extract/census-blocks/outlines-2020.json")["records"]
    by_tract = {}
    for r in outl:
        polys = [Polygon(ring) for ring in r["rings"] if len(ring) >= 3]
        by_tract.setdefault(r["geoid"][:11], []).extend(polys)
    cent = {t: unary_union([p.buffer(0) for p in ps]).centroid for t, ps in by_tract.items()}
    nb = {f["properties"]["nhood"]: shape(f["geometry"]) for f in
          read(ROOT / "data/extract/neighborhoods/analysis-neighborhoods.geojson")["features"]}
    origins, owner = [], []
    tracts = {}
    for eq, names in EQUITY_NHOODS.items():
        geo = unary_union([nb[n] for n in names])
        ts = sorted(t for t, c in cent.items() if geo.contains(c))
        tracts[eq] = ts
        for t in ts:
            origins.append((cent[t].x, cent[t].y)); owner.append(eq)
    blocks = {r["geoid"]: r for r in read(ROOT / "data/extract/census-blocks/2020.json")["records"]}
    jobs = [(r["geoid"], r["jobs"]) for r in read(ROOT / "data/extract/access/jobs-2023.json")["records"] if r["geoid"] in blocks]
    dests = [(blocks[g]["lon"], blocks[g]["lat"]) for g, _j in jobs]
    jv = np.array([j for _g, j in jobs], dtype=float)
    out = {"source": "SFMTA Muni Service Equity Strategy FY26-27 & FY27-28, Appendix B (sfmta.com/media/44786), Figures 16 to 40",
           "feed": dict(info, day=EQ_DAY.isoformat(), archive="511 historic Regional GTFS 2025-09, Muni extract"),
           "jobs_total_sf": int(jv.sum()), "tracts": tracts, "runs": {}}
    depart = dt.datetime.combine(EQ_DAY, dt.time(16, 0))
    kmh = EQ_MPH * 1.609344
    for label, win in (("single 4:00 pm", 1), ("median 4:00 to 4:59", 60)):
        ts = time.time()
        fr, to, tt = matrix(a.osm, zp, origins, dests, depart, win, kmh)
        best = {}
        for o, d, m in zip(fr, to, tt):
            if np.isfinite(m):
                k = (owner[o], d)
                best[k] = min(best.get(k, 1e9), m)
        res = {}
        for eq in EQUITY_NHOODS:
            ours = [int(sum(jv[d] for (e, d), m in best.items() if e == eq and m <= T)) for T in THRESH]
            res[eq] = {"ours": ours, "sfmta": SFMTA[eq], "ratio": [round(o / s, 2) for o, s in zip(ours, SFMTA[eq])]}
            if ours[-1] == 0:
                sys.exit("CHECK FAILED: no jobs reached from %s" % eq)
        out["runs"][label] = res
        print(label, json.dumps(res), "(%.0fs)" % (time.time() - ts), flush=True)
    return out


def change(a):
    """--change A:B:route for an area: the frequency lever on A against the real B."""
    import numpy as np
    from lib import gtfs_levers as G
    lib = paths.load("area-scenario-library.py", "area_scenario_library")
    A, B, route = a.change.split(":")

    def wed(ym):
        d = dt.date(int(ym[:4]), int(ym[5:7]), 10)
        while d.weekday() != 2:
            d += dt.timedelta(days=1)
        return d
    da, db = wed(A), wed(B)
    fa, ia = feed_from_511(a.hist, A, da, a.gtfs)
    fb, ib = feed_from_511(a.hist, B, db, a.gtfs)

    def am_trips(f):
        st = f["stop_times"]
        first = st.sort_values("seq").groupby("trip_id")["dep_s"].first()
        tr = f["trips"].set_index("trip_id")
        ids = first[(first >= 7 * 3600) & (first < 9 * 3600)].index
        return int((tr.loc[tr.index.intersection(ids), "route_id"] == route).sum())
    na, nb = am_trips(fa), am_trips(fb)
    if not na or not nb:
        sys.exit("CHECK FAILED: route %s has no AM trips in %s or %s" % (route, A, B))
    mult = nb / na
    I = read(OUT / "inputs.json")
    col = 3
    blocks = [i for i, b in enumerate(I["blocks"]) if b[col] == a.area]
    bgs = [i for i, b in enumerate(I["bg"]) if b[col] == a.area and I["pairs"][i] and b[1] is not None]
    origins, okey = [], []
    for i in blocks:
        for p in I["blocks"][i][2]:
            origins.append(p); okey.append(("b", i))
    for i in bgs:
        origins.append(I["bg"][i][1]); okey.append(("g", i))
    work_bgs = sorted({w for i in bgs for w, _n in I["pairs"][i] if I["bg"][w][2] is not None})
    dests = [I["bg"][w][2] for w in work_bgs] + [[x, y] for _n, x, y in I["schools"]]
    nw = len(work_bgs)
    tmp = tempfile.mkdtemp(prefix="asc-ch-")
    runs = {}
    kmh = lib.R5_WALK_KMH
    for name, f, day in (("A", fa, da), ("A+lever", G.frequency(fa, route, mult), da), ("B", fb, db)):
        # r5py caches a network by the feed's file name, so each feed gets a name of its own
        zp = os.path.join(tmp, "%s-%s-%s-%s.zip" % (name.replace("+", "_"), A, B, route))
        G.write_feed(f, zp)
        ts = time.time()
        fr, to, tt = matrix(a.osm, zp, origins, dests, dt.datetime.combine(day, dt.time(8, 0)), 60, kmh)
        hb, wk = {}, {}
        for o, d, m in zip(fr, to, tt):
            if not np.isfinite(m):
                continue
            kind, i = okey[int(o)]
            if kind == "b" and d >= nw:
                hb[(i, int(d) - nw)] = min(hb.get((i, int(d) - nw), 1e9), float(m))
            elif kind == "g" and d < nw:
                wk[(i, work_bgs[int(d)])] = float(m)
        runs[name] = (hb, wk)
        print(name, "routed (%.0fs)" % (time.time() - ts), flush=True)
    hs = {i: I["high_zips"].get(I["block_zip"][i] or "", []) for i in blocks}
    keys_h = [(i, j) for i in blocks for j, _n in hs[i]]
    zpop = {}
    for i, b in enumerate(I["blocks"]):   # a zip's students shared out by block residents, as the page counts them
        z = I["block_zip"][i]
        if z:
            zpop[z] = zpop.get(z, 0) + b[1]
    wts_h = [n * I["blocks"][i][1] / zpop[I["block_zip"][i]] for i in blocks for _j, n in hs[i]]
    keys_w = [(i, w) for i in bgs for w, _n in I["pairs"][i]]
    wts_w = [n for i in bgs for _w, n in I["pairs"][i]]

    def cmp(keys, wts, which):
        x, y, w = [], [], []
        for k, n in zip(keys, wts):
            a0, l0, b0 = (runs[r][which].get(k) for r in ("A", "A+lever", "B"))
            if a0 is None or l0 is None or b0 is None:
                continue
            x.append(l0 - a0); y.append(b0 - a0); w.append(n)
        x, y, w = np.array(x), np.array(y), np.array(w, dtype=float)
        if not len(x):
            return None
        return {"pairs": int(len(x)), "people": int(w.sum()),
                "lever_mean_change": round(float((x * w).sum() / w.sum()), 2),
                "real_mean_change": round(float((y * w).sum() / w.sum()), 2),
                "weighted_mae": round(float((abs(x - y) * w).sum() / w.sum()), 2),
                "corr": None if x.std() == 0 or y.std() == 0 else round(float(np.corrcoef(x, y)[0, 1]), 2),
                "pairs_real_faster_2min": int((y <= -2).sum()), "pairs_lever_faster_2min": int((x <= -2).sum()),
                "both_faster_2min": int(((x <= -2) & (y <= -2)).sum())}
    return {"area": a.area, "route": route, "months": [A, B], "days": [da.isoformat(), db.isoformat()],
            "am_trips": [na, nb], "mult": round(mult, 3), "feeds": [ia, ib],
            "commute": cmp(keys_w, wts_w, 1), "high": cmp(keys_h, wts_h, 0)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--hist", required=True)
    ap.add_argument("--gtfs", required=True)
    ap.add_argument("--osm", required=True)
    ap.add_argument("--equity", action="store_true")
    ap.add_argument("--change", default="")
    ap.add_argument("--area", default="")
    a, _r5 = ap.parse_known_args()   # r5py reads its own --max-memory from sys.argv
    from lib.stable import write_json
    eq = equity(a) if a.equity else None
    ch = change(a) if a.change else None
    cal = read(CAL) if CAL.exists() else {}   # read after the runs, so two runs at once each keep the other's result
    if eq:
        cal["equity_strategy"] = eq
    if ch:
        cal.setdefault("service_change", {})[a.change + "|" + a.area] = ch
    OUT.mkdir(parents=True, exist_ok=True)
    write_json(str(CAL), cal, indent=1, sort_keys=True)
    print("wrote", CAL)


if __name__ == "__main__":
    main()
