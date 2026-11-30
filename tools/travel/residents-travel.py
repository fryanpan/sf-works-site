#!/usr/bin/env python3
"""The measures "How Residents Travel" adds to the tract data: residents with a short walk or ride on calm streets the whole way to each kind of daily place, minutes to City Hall by bike and by car per tract, violent crime reports at frequent Muni stops, and the City Survey's night safety by neighborhood with outlines, in site/data/residents-travel.json.

    ~/.venvs/sf-works-geo/bin/python tools/travel/residents-travel.py          # writes site/data/residents-travel.json
    ~/.venvs/sf-works-geo/bin/python tools/travel/residents-travel.py --check  # the checks on the file on disk

Every input is another step's output; this step fetches nothing.

CALM TRIPS  The calm street test is the Street Roles Map's and the crash fix explorer's, as
  analysis/crash-profiles/calm-competitive.py state writes it per block and corner (out/all-trips/calm-state.json):
  calm_p is each block's chance of being calm (walking: 0 or 1; biking: the 20 mph pool probability where the
  speed wasn't counted), and bad_moves the straight-through moves across a stressful crossing. A trip is calm when
  every block it uses is calm and it never goes straight through a stressful crossing, on the same turn-aware graph
  calm-competitive.py run builds (a vertex per block direction, stairways and paths not ridden). A trip is short
  when it takes SHORT_MIN minutes or less: walking at WALK_FPM feet a minute (lib/trip_weights.py's pace, Bryan's
  2026-11-28 ruling) and riding at RIDE_MPH (the Daily Trips map's riding speed, tools/travel/access-time.py).
  So a resident counts for "short" when the nearest place of a kind is within that distance on any street, and
  for "calm" when a calm route of that length or less reaches one. For biking, each of DRAWS draws decides every
  street with an uncertain speed at once, one draw a street name (calm-competitive.py's street draws, since speeds
  along a street move together and independent block draws break every long calm chain; fixed SEED), and the figure
  is the mean over draws, with the low (only blocks known to be calm) and high (every block that might be) bounds
  beside it. The straight-line gaps from home to its corner and from the place to its corner are walked or ridden
  too, and count toward the trip's length.
  Residents: each populated 2020 census block (DataSF p2fw-hsrv, data/extract/census-blocks/2020.json) at its
  interior point, joined to the nearest corner of the Street Roles network. Places: the Daily Trips map's points
  (data/full-map/destinations.json), each joined to its nearest corner; a point farther than SNAP_FT from every
  corner is left out. Work: the actual commute, not the nearest job: LEHD LODES 2023 SF-to-SF commuters by home and
  work block group, each at the network corner site/data/street-roles/commutes.json gives it. commutes.json pairs
  only commuters who leave their home block group, so the measure counts those (its "commuters"), not every job.

CITY HALL  Riding time only (the snap gaps ridden, no time to lock up). From each tract's resident-weighted centre (2020 blocks), to City Hall at the point
  out/neighborhood-travel/city-hall.json routes Muni and walking to. Bike: the shortest ride on the Street Roles
  network's rideable blocks at RIDE_MPH, every street allowed, hills not counted. Car: the Daily Trips map's car rule
  (tools/travel/full-map.py car_times: OpenStreetMap's drivable streets at SFCTA's 13.4 mph morning median, re-timed
  to Google's drive times, plus 3 minutes to park and walk in).

CRIME AT STOPS  The newest 12 months of SFPD incident reports for violence and weapons
  (data/extract/sfpd-person-crimes/incidents.json, tools/street-safety/sfpd-person-crimes.py: Assault, Robbery,
  Rape, Weapons Offense, Weapons Carrying Etc; supplements and "Out of SF" dropped; one per incident). SFPD places
  each report at its nearest intersection, so a report counts at a stop when it lies within STOP_FT of it, which is
  the stop's own corner. Stops: every stop on site/data/muni-map.json (the stops of Muni's frequent lines). The same
  test run on every corner of the Street Roles network gives the comparison: reports a year at a corner with a
  frequent stop against one without, each report counted once, at its nearest corner.

Checks before writing (a failure exits 1 and leaves the old file): calm never exceeds short, short never exceeds
the residents counted; residents sum to the 2020 Census total the Daily Trips map uses; commuters sum to
commutes.json's SF-to-SF total; every tract has a bike and car minute figure in range; crime counts sum to no more
than the extract's incidents. Idempotent: no run date is written and every float is rounded.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import collections
import json
import math
import os

from lib.stable import write_json  # noqa: E402

ROOT = paths.ROOT
OUT_REL = "site/data/residents-travel.json"
STREETS = "site/data/street-roles/streets.json"
COMMUTES = "site/data/street-roles/commutes.json"
STATE = "out/all-trips/calm-state.json"
DESTS = "data/full-map/destinations.json"
BLOCKS = "data/extract/census-blocks/2020.json"
DAILY = "site/data/daily-trips.json"
FULL_MAP = "out/full-map/blocks.json"
TRACTS = "site/data/neighborhood-travel.json"
CITY_HALL = "out/neighborhood-travel/city-hall.json"
CRIMES = "data/extract/sfpd-person-crimes/incidents.json"
CRIMES_META = "data/extract/sfpd-person-crimes/meta.json"
MUNI = "site/data/muni-map.json"

ISLAND = "06075017903"   # Treasure Island
NIGHT_CSV = "data/neighborhood-city-data/neighborhoods.csv"
HOODS = "data/extract/neighborhoods/analysis-neighborhoods.geojson"
NIGHT_MIN_N = 30   # neighborhood-travel.py's rule: a neighborhood with fewer answers gets no figure
SHORT_MIN = 15
WALK_FPM = 270           # lib/trip_weights.py: WALK_MAX_FT = 30 * 270
RIDE_MPH = 10            # tools/travel/access-time.py's riding speed, the Daily Trips map's
RIDE_FPM = RIDE_MPH * 5280 / 60
SNAP_FT = 1500   # Parkmerced's private streets aren't in the city's centerlines, so its centre is 1,087 ft from a corner
STOP_FT = 200
DRAWS = 20
SEED = 20261129
# The kinds of place, in the order the page lists them. "work" is the commute, the rest the nearest place.
KINDS = [("work", "Work"), ("grocery", "Grocery store"), ("library", "Library"), ("park", "Park"),
         ("commercial", "Commercial district"), ("elementary", "Elementary school"), ("high", "High school")]
LAT0 = math.radians(37.76)
FT_PER_DEG_LAT = 364000.0


def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return json.load(f)


def fxy(lon, lat):
    """Feet east and north on a flat plane, good to a fraction of a percent across the city."""
    return (lon * math.cos(LAT0) * FT_PER_DEG_LAT, lat * FT_PER_DEG_LAT)


def node_xy(S):
    """Each corner's point, from the block lines (sfMap encodeRuns, 1e-5 degrees, offsets running across runs)."""
    B, L = S["blocks"], S["lines"]
    nn = S["nodes"]
    pts = [None] * nn
    d, k, cx, cy = L["d"], 0, 0, 0
    for i, n in enumerate(L["n"]):
        run = []
        for _ in range(n):
            cx += d[k]; cy += d[k + 1]; k += 2
            run.append((cx / 1e5, cy / 1e5))
        for node, p in ((B["a"][i], run[0]), (B["b"][i], run[-1])):
            if pts[node] is None:
                pts[node] = p
    return pts


class Net:
    """The turn-aware graph of calm-competitive.py: corners 0..nn-1 are sources only; vertex nn + 2i walks block i
    from a to b (arriving at b), nn + 2i + 1 from b to a."""

    def __init__(self, S, st, mode):
        import numpy as np
        B = S["blocks"]
        self.nn, self.nb = S["nodes"], len(B["cnn"])
        walk = S["roles"].index("walk")
        self.on = np.array([not (mode == "bike" and B["role"][i] == walk) and B["a"][i] != B["b"][i]
                            for i in range(self.nb)])
        bad = {tuple(x) for x in st["bad_moves"][mode]}
        nn = self.nn
        leave = collections.defaultdict(list)
        for i in range(self.nb):
            if self.on[i]:
                leave[B["a"][i]].append((nn + 2 * i, i))
                leave[B["b"][i]].append((nn + 2 * i + 1, i))
        src, dst, cost, blk, isbad = [], [], [], [], []
        for u, outs in leave.items():
            for v, i in outs:
                src.append(u); dst.append(v); cost.append(max(1, B["ft"][i])); blk.append(i); isbad.append(False)
        arrive = np.full(nn + 2 * self.nb, -1, dtype=np.int64)
        for i in range(self.nb):
            if not self.on[i]:
                continue
            for v, p in ((nn + 2 * i, B["b"][i]), (nn + 2 * i + 1, B["a"][i])):
                arrive[v] = p
                for w, k in leave[p]:
                    if k == i:
                        continue
                    src.append(v); dst.append(w); cost.append(max(1, B["ft"][k])); blk.append(k)
                    isbad.append((i, p, k) in bad)
        self.src, self.dst = np.array(src), np.array(dst)
        self.cost, self.blk, self.bad = np.array(cost, dtype=float), np.array(blk), np.array(isbad)
        order = np.argsort(arrive, kind="stable")
        self.order = order[arrive[order] >= 0]
        self.corners, self.starts = np.unique(arrive[self.order], return_index=True)
        self.p = np.array(st["calm_p"][mode])

    def graph(self, calm=None):
        """Every street (calm None), or calm blocks only with no straight move across a stressful crossing."""
        import numpy as np
        from scipy.sparse import csr_matrix
        m = np.ones(len(self.src), dtype=bool) if calm is None else (calm[self.blk] & ~self.bad)
        n = self.nn + 2 * self.nb
        return csr_matrix((self.cost[m], (self.src[m], self.dst[m])), shape=(n, n))

    def to_corners(self, D, sources=None):
        """Distances to each corner from a dijkstra result (rows or one row): the nearest arriving block direction,
        0 at a source corner itself."""
        import numpy as np
        D = np.atleast_2d(D)
        out = np.full((D.shape[0], self.nn), np.inf)
        out[:, self.corners] = np.minimum.reduceat(D[:, self.order], self.starts, axis=1)
        if sources is not None:
            for r, s in enumerate(sources):
                if np.ndim(s) == 0:
                    out[r, s] = 0.0
                else:
                    out[r, list(s)] = 0.0
        return out


def nearest_any(G, net, sources, limit):
    """Each corner's distance to the nearest of `sources`, {corner: feet from the place to that corner}: one search
    from a virtual vertex joined to each source corner at its snap distance, so a place starts at the gap walked to
    its corner, not at 0."""
    import numpy as np
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import dijkstra
    n = G.shape[0]
    src = sorted(sources)
    A = G.tocoo()
    w = [max(sources[c], 1e-9) for c in src]
    H = coo_matrix((np.concatenate([A.data, w]), (np.concatenate([A.row, [n] * len(src)]), np.concatenate([A.col, src]))),
                   shape=(n + 1, n + 1)).tocsr()
    d = dijkstra(H, directed=True, indices=n, limit=limit)[:n]
    out = net.to_corners(d)[0]
    for c in src:
        out[c] = min(out[c], sources[c])
    return out


def calm_access(S, st, homes, hgap, pop, dest_nodes, commute, mode, limit):
    """{kind: [residents short, calm (mean over draws), calm low, calm high]} for one mode."""
    import numpy as np
    from scipy.sparse.csgraph import dijkstra
    net = Net(S, st, mode)
    p = net.p
    rng = np.random.default_rng(SEED)
    if mode == "walk" or not ((p > 0) & (p < 1)).any():
        draws, low, high = [p >= 1], p >= 1, p >= 1
    else:
        # One draw a street name, as calm-competitive.py's street draws: speeds along one street move together, and
        # independent draws per block break every long calm chain.
        names = S["blocks"]["name"]
        street = np.unique(np.array([x or "#%d" % i for i, x in enumerate(names)]), return_inverse=True)[1]
        draws = [rng.random(street.max() + 1)[street] < p for _ in range(DRAWS)]
        low, high = p >= 1, p > 0
    graphs = {"short": net.graph(), "low": net.graph(low), "high": net.graph(high)}
    gdraws = [net.graph(c) for c in draws]
    ok_home = homes >= 0
    out = {}
    for kind, nodes in dest_nodes.items():
        def reached(G):
            d = nearest_any(G, net, nodes, limit)
            got = np.zeros(len(homes), dtype=bool)
            got[ok_home] = d[homes[ok_home]] + hgap[ok_home] <= limit
            return float(pop[got].sum())
        out[kind] = [reached(graphs["short"]), float(np.mean([reached(G) for G in gdraws])),
                     reached(graphs["low"]), reached(graphs["high"])]
    # The commute: each home block group's actual work block groups.
    hn, wn, pairs = commute
    origins = sorted({hn[o] for o in range(len(hn)) if hn[o] is not None and pairs[o]})

    def commuters(G):
        tot = 0.0
        for s in range(0, len(origins), 64):
            chunk = origins[s:s + 64]
            D = net.to_corners(dijkstra(G, directed=True, indices=chunk, limit=limit), chunk)
            row = {c: r for r, c in enumerate(chunk)}
            for o in range(len(hn)):
                if hn[o] is None or hn[o] not in row:
                    continue
                r = row[hn[o]]
                for wbg, n, _ft in pairs[o]:
                    if wn[wbg] is not None and D[r, wn[wbg]] <= limit:
                        tot += n
        return tot
    out["work"] = [commuters(graphs["short"]), float(np.mean([commuters(G) for G in gdraws])),
                   commuters(graphs["low"]), commuters(graphs["high"])]
    return out


def tract_centres(geoids, blocks):
    acc = collections.defaultdict(lambda: [0.0, 0.0, 0.0])
    for r in blocks:
        if r["pop"]:
            a = acc[r["geoid"][:11]]
            a[0] += r["pop"]; a[1] += r["pop"] * r["lon"]; a[2] += r["pop"] * r["lat"]
    return [(acc[g][1] / acc[g][0], acc[g][2] / acc[g][0]) if acc[g][0] else None for g in geoids]


def night_areas():
    """The City Survey's own geography for feeling unsafe at night: Analysis Neighborhoods, each with its share,
    margin and answers (data/neighborhood-city-data/neighborhoods.csv, tools/travel/neighborhood-city-data.py), and
    its outline, simplified 30 ft with shared edges kept, encoded as sfMap's encodeRuns with rings per polygon."""
    import csv
    import geopandas as gpd
    import numpy as np
    import shapely
    rows = {r["neighborhood"]: r for r in csv.DictReader(open(os.path.join(ROOT, NIGHT_CSV), encoding="utf-8"))}
    g = gpd.read_file(os.path.join(ROOT, HOODS)).sort_values("nhood").reset_index(drop=True)
    geoms = gpd.GeoSeries(shapely.coverage_simplify(np.array(g.to_crs(2227).geometry.values), 30.0), crs=2227).to_crs(4326)
    n, d, shp, names, val, moe, ans = [], [], [], [], [], [], []
    cx = cy = 0
    for name, gm in zip(g.nhood, geoms):
        r = rows.get(name, {})
        num = lambda k: float(r[k]) if r.get(k) not in (None, "") else None   # noqa: E731
        ok = (num("night_n") or 0) >= NIGHT_MIN_N
        names.append(name); val.append(num("night") if ok else None); moe.append(num("night_moe") if ok else None)
        ans.append(int(num("night_n")) if num("night_n") is not None else 0)
        polys = list(gm.geoms) if gm.geom_type == "MultiPolygon" else [gm]
        shp.append([1 + len(p.interiors) for p in polys])
        for p in polys:
            for ring in [p.exterior] + list(p.interiors):
                pts = [(int(round(x * 1e5)), int(round(y * 1e5))) for x, y in ring.coords]
                n.append(len(pts))
                for x, y in pts:
                    d += [x - cx, y - cy]
                    cx, cy = x, y
    return {"name": names, "night": val, "moe": moe, "answers": ans, "min_answers": NIGHT_MIN_N,
            "city": float(rows["San Francisco"]["night"]), "outline": {"n": n, "d": d, "shape": shp}}


def muni_bands():
    """Each Daily Trips block's band for the most frequent single route at a stop within a quarter mile on foot,
    7 to 9 AM (out/full-map/blocks.json headway_min.am[0], busiest_route): 0 every 5 minutes or better, 1 every 6
    to 10, 2 every 11 to 15, 3 less often or no stop. In site/data/daily-trips.json's block order, so the page draws
    them on the outlines /daily-trips/blocks.json serves."""
    fm = read(FULL_MAP)
    hw = {r[0]: r[3]["am"][0] for r in fm["blocks"]}
    dt = read(DAILY)
    band = []
    for g in dt["geoid"]:
        h = hw.get(g)
        band.append(3 if h is None else 0 if h <= 5 else 1 if h <= 10 else 2 if h <= 15 else 3)
    counts = [0, 0, 0, 0]
    for b, p in zip(band, dt["pop"]):
        counts[b] += p
    return {"band": band, "residents": counts, "missing": sum(1 for g in dt["geoid"] if g not in hw)}


def build():
    import numpy as np
    from scipy.spatial import cKDTree
    from scipy.sparse.csgraph import dijkstra
    S, st = read(STREETS), read(STATE)
    # calm-state.json is indexed by streets.json's block order: a rebuilt streets.json must not misalign it.
    nb = len(S["blocks"]["cnn"])
    for m in ("walk", "bike"):
        if len(st["calm_p"][m]) != nb:
            sys.exit("calm-state.json has %d %s blocks, streets.json %d: rerun calm-competitive.py state" % (len(st["calm_p"][m]), m, nb))
        bad = [x for x in st["bad_moves"][m] if x[1] not in (S["blocks"]["a"][x[0]], S["blocks"]["b"][x[0]])]
        if bad:
            sys.exit("calm-state.json's %s moves don't touch their corners in streets.json (%d): rerun its state step" % (m, len(bad)))
    pts = node_xy(S)
    B = S["blocks"]
    walk_role = S["roles"].index("walk")
    # The corners each mode can start from: an end of a block it may use (stairways and paths aren't ridden).
    usable = {m: sorted({B[e][i] for i in range(len(B["cnn"])) for e in ("a", "b")
                         if not (m == "bike" and B["role"][i] == walk_role)}) for m in ("walk", "bike")}
    trees = {m: (cKDTree(np.array([fxy(*pts[i]) for i in usable[m]])), np.array(usable[m])) for m in usable}

    def snap(lonlat, mode="walk"):
        tree, has = trees[mode]
        d, i = tree.query(np.array([fxy(lo, la) for lo, la in lonlat]))
        return np.where(d <= SNAP_FT, has[i], -1), d

    # residents
    recs = [r for r in read(BLOCKS)["records"] if r["pop"]]
    pop = np.array([r["pop"] for r in recs], dtype=float)
    homes = {m: snap([(r["lon"], r["lat"]) for r in recs], m) for m in ("walk", "bike")}
    daily = read(DAILY)
    # places
    dests = read(DESTS)["types"]
    dest_nodes = {}
    for kind, _label in KINDS:
        if kind == "work":
            continue
        dest_nodes[kind] = {}
        for m in ("walk", "bike"):
            nodes, gaps = snap([(x, y) for x, y, _f in dests[kind]["points"]], m)
            best = {}
            for nd, g in zip(nodes.tolist(), gaps.tolist()):
                if nd >= 0 and g < best.get(nd, float("inf")):
                    best[nd] = g
            dest_nodes[kind][m] = best
    C = read(COMMUTES)
    commute = (C["home"], C["work"], C["pairs"])
    sf_jobs = C["lodes"]["sf_to_sf_jobs"]
    calm = {}
    for mode, fpm in (("walk", WALK_FPM), ("bike", RIDE_FPM)):
        limit = SHORT_MIN * fpm
        calm[mode] = calm_access(S, st, homes[mode][0], homes[mode][1], pop, {k: v[mode] for k, v in dest_nodes.items()}, commute, mode,
                                 limit)
        print(mode, {k: [round(x) for x in v] for k, v in calm[mode].items()}, file=sys.stderr)

    # City Hall by bike and by car, from each tract's resident-weighted centre
    T = read(TRACTS)
    geoids = T["geoid"]
    centres = tract_centres(geoids, read(BLOCKS)["records"])
    ch = read(CITY_HALL)["parameters"]["destination"]
    bike = Net(S, st, "bike")
    G = bike.graph()
    ch_node, ch_gap = snap([ch], "bike")
    d = bike.to_corners(dijkstra(G, directed=True, indices=[int(ch_node[0])]), [int(ch_node[0])])[0]
    cn, cd = snap([c for c in centres], "bike")
    # Riding time only: the snap gaps at both ends are ridden too, with no time to lock up.
    bike_min = [round(float((d[n] + g + ch_gap[0]) / RIDE_FPM), 1) if n >= 0 and np.isfinite(d[n]) else None
                for n, g in zip(cn, cd)]
    FM = paths.load("full-map.py", "full_map")
    FM.load_models()
    DG = FM.drive_graph()
    car = FM.car_times(DG, np.array([FM.xy(*c) for c in centres]), np.array([FM.xy(*ch)]))
    car_min = [round(float(x), 1) if np.isfinite(x) else None for x in car]

    # Crime at frequent Muni stops
    meta = read(CRIMES_META)
    rows = read(CRIMES)
    cx = np.array([fxy(r[2], r[3]) for r in rows])
    ctree = cKDTree(cx)
    stops = read(MUNI)["stops"]
    sxy = np.array([fxy(s["lon"], s["lat"]) for s in stops])
    at_stop = [len(ix) for ix in ctree.query_ball_point(sxy, STOP_FT)]
    near_any = set()
    for ix in ctree.query_ball_point(sxy, STOP_FT):
        near_any.update(ix)
    # Corners with and without a frequent stop within STOP_FT, and the reports within STOP_FT of each.
    corner_xy = np.array([fxy(*pts[i]) for i in usable["walk"]])
    stree = cKDTree(sxy)
    sd, _si = stree.query(corner_xy)
    # Each report at its one nearest corner (within STOP_FT), so no report counts twice.
    ktree = cKDTree(corner_xy)
    kd, ki = ktree.query(cx)
    per_corner = np.bincount(ki[kd <= STOP_FT], minlength=len(corner_xy))
    with_stop = sd <= STOP_FT
    out = {
        "about": __doc__.split("\n")[0],
        "params": {"short_min": SHORT_MIN, "walk_fpm": WALK_FPM, "ride_mph": RIDE_MPH, "snap_ft": SNAP_FT,
                   "draws": DRAWS, "seed": SEED, "stop_ft": STOP_FT},
        "kinds": KINDS,
        "residents": int(pop.sum()),
        "residents_unsnapped": {m: int(pop[homes[m][0] < 0].sum()) for m in homes},
        "census_residents": daily["residents"],
        "commuters": int(sum(n for ps in C["pairs"] for _w, n, _f in ps)),
        "sf_to_sf_jobs": sf_jobs,
        "dest_nodes": {k: {m: len(x) for m, x in v.items()} for k, v in dest_nodes.items()},
        "calm": {m: {k: [round(x) for x in v] for k, v in calm[m].items()} for m in calm},
        "calm_basis": {"data_read": read("site/data/street-roles/calm.json")["data_read"],
                       "shares_pct": st["shares_pct"]["all_trips"]},
        "night": night_areas(),
        "muni": muni_bands(),
        "city_hall": {"geoid": geoids, "bike": bike_min, "car": car_min, "point": ch},
        "crime": {
            "from": meta["from"], "to": meta["to"], "read": meta["fetched_on"], "incidents": len(rows),
            "categories": meta["categories"],
            "stops": [[round(s["lon"], 5), round(s["lat"], 5), at_stop[i], s["name"]] for i, s in enumerate(stops)],
            "at_any_stop": len(near_any),
            "corners_with_stop": int(with_stop.sum()), "corners_without": int((~with_stop).sum()),
            "per_corner_with_stop": round(float(per_corner[with_stop].mean()), 2),
            "per_corner_without": round(float(per_corner[~with_stop].mean()), 2),
        },
    }
    return out


def checks(d):
    bad = []
    R = d["residents"]
    if abs(R - d["census_residents"]) > 0:
        bad.append("residents %d != Daily Trips' %d" % (R, d["census_residents"]))
    if not 0.95 * d["sf_to_sf_jobs"] <= d["commuters"] <= d["sf_to_sf_jobs"]:
        bad.append("placed commuters %d not within 5%% under LODES' %d" % (d["commuters"], d["sf_to_sf_jobs"]))
    for m, kinds in d["calm"].items():
        for k, (short, calm, low, high) in kinds.items():
            cap = d["sf_to_sf_jobs"] if k == "work" else R
            if not (0 <= low <= calm <= high <= short <= cap):
                bad.append("%s %s: not 0 <= low %s <= calm %s <= high %s <= short %s <= %s" % (m, k, low, calm, high, short, cap))
    for mode in ("bike", "car"):
        v = d["city_hall"][mode]
        # Treasure Island has no bike or walking route to the city: the Bay Bridge has no path to SF.
        miss = [g for g, x in zip(d["city_hall"]["geoid"], v) if (x is None and not (mode == "bike" and g == ISLAND))
                or (x is not None and not 0 <= x <= 120)]
        if miss:
            bad.append("city hall %s: %d tracts missing or out of range, e.g. %s" % (mode, len(miss), miss[:3]))
    mb = d["muni"]
    if sum(mb["residents"]) != d["census_residents"] or mb["missing"]:
        bad.append("muni bands: %d residents of %d, %d blocks missing" % (sum(mb["residents"]), d["census_residents"], mb["missing"]))
    nt = d["night"]
    if len(nt["name"]) != 41 or sum(v is not None for v in nt["night"]) < 30:
        bad.append("night: %d neighborhoods, %d with a figure" % (len(nt["name"]), sum(v is not None for v in nt["night"])))
    c = d["crime"]
    if not 0 < c["at_any_stop"] <= c["incidents"]:
        bad.append("crime at stops %s of %s" % (c["at_any_stop"], c["incidents"]))
    if len(c["stops"]) < 1000:
        bad.append("only %d stops" % len(c["stops"]))
    return bad


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    path = os.path.join(ROOT, OUT_REL)
    d = read(OUT_REL) if a.check else build()
    bad = checks(d)
    for b in bad:
        print("CHECK FAILED:", b, file=sys.stderr)
    if bad:
        sys.exit(1)
    if not a.check:
        write_json(path, d, separators=(",", ":"), sort_keys=True)
        print("wrote", OUT_REL)


if __name__ == "__main__":
    main()
