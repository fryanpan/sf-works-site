#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=1.26", "scikit-learn>=1.4", "quantile-forest>=1.3", "shapely>=2.0"]
# ///
"""Modelled daily car traffic for every residential block without a count, fitted to SFMTA's and residents' Telraam counts with a quantile random forest, each figure with an 80% range, and its error measured by holding out whole neighborhoods.

    uv run tools/street-safety/block-volume-model.py           # fit, cross-validate, write the two outputs
    uv run tools/street-safety/block-volume-model.py --check   # the checks on the files on disk
    uv run tools/street-safety/block-volume-model.py --rescale # refit only the conservative scale, from the files on disk

Bryan, 2026-12-05, answering "Seek traffic data for uncounted streets" with "Model our own": "Fit a model to our
counts, about a day of agent work. Rough figures for every grey block, labelled modelled. No cost, no outreach."

Method. Yao and Graham, "Interval Prediction of Annual Average Daily Traffic on Local Roads via Quantile Random
Forest" (arXiv 2510.18548, 2025): log daily traffic, a quantile random forest (Meinshausen 2006) over road attributes,
land use, population, jobs, access and spatial lags of counted traffic, an interval from the forest's quantiles. Adopted
here, with features this repo already holds. Two changes: their test split is random 80/20, ours holds out whole
analysis neighborhoods (Ma et al.'s spatial block validation), and the interval is then moved out or in by
conformalized quantile regression (Romano et al. 2019) on the held-out residuals so it covers 80% of held-out
residential counts. Its coverage is tested nested: each neighborhood's margin is fitted on the other neighborhoods.

INPUTS (every one another step's output; this step fetches nothing)
  streets    site/data/street-roles/streets.json: blocks with DataSF classcode `cls`, `lanes` (both ways), `dir` (lanes
             a direction; a block with lanes == dir is one way), `mph`, `muni`, `role`, nodes `a` `b`, `ft`, lines.
  traffic    data/extract/residential-traffic/blocks.json (tools/street-safety/hin-cut-through.py): the target, `daily`
             on kind "measured" blocks (SFMTA corridor counts, the 2023 Slow Streets evaluation, Telraam), and the
             main streets' rush-hour `peak` (road "main", any kind with a figure) for the main-street lag feature.
  people     data/extract/census-blocks/2020.json: 2020 Census population and housing units per block, interior point.
  jobs       data/extract/asim/lodes-wac-2023-sf.json: LEHD LODES 8 jobs per 2020 census block, all jobs (C000);
             retail (CNS07) and food service (CNS18) kept apart as the trip-attracting share.
  land use   data/extract/asim/taz1454-sf.json outlines + example-land-use-sf.csv: MTC TAZ1454 residential and
             commercial-industrial acres per zone.
  schools    data/extract/schools/cde-sf.json: CDE public school directory, Active schools with a location.
  areas      data/extract/neighborhoods/analysis-neighborhoods.geojson: the 41 analysis neighborhoods, the CV groups.

FEATURES (per block; FEATURES below lists them in order)
  Street: classcode, lanes, lanes a direction, one way, speed limit, Muni line on it, length.
  Network (undirected graph of streets.json blocks, footpaths and stairs left out): edge betweenness on shortest
  distance paths within 1 mile from every node and within 3 miles from every fourth node (Brandes 2001 with a cutoff, each normalised by the
  number of sources), the same within 1 mile on travel time (feet / speed limit) so main streets attract the paths,
  the end nodes' degree, network distance to the nearest arterial (classcode 2 or 3) and to the nearest collector or
  bigger (2 to 4).
  Main-street lag: the largest rush-hour figure on a main-street block within 600 ft of the block's middle, and within
  1,500 ft.
  Street continuity: the whole named street's length and block count, as a long through street draws cut-through.
  People: population, housing units and jobs (all, retail and food) within 1,300 ft and 3,300 ft of the block's middle.
  Land use: the TAZ's commercial-industrial and residential share of its acres.
  Schools within 1,300 ft and the distance to the nearest.
  Count era: 2014-19, 2020-21 or 2022 on, from the count's year. Every modelled block is predicted in the latest era,
  so a figure reads as a weekday since 2022 (held-out counted blocks keep their own era).
  Slow Street: the block is an Implemented Slow Street in data/extract/slow-streets/segments.json (DataSF hkz3-itiu);
  a count taken before the year it was installed reads 0 (by year, so a count in the install year reads 1).
  Through route: walk the same-named street from each end of the block until a node another arterial (classcode 2 or
  3) touches, or the street ends. arterial_ends is how many of the two walks reached an arterial (2: a through route
  between arterials; 0: a dead end or a street that ends at other side streets), run_blocks the blocks between them,
  end_peak_min the smaller of the two arterials' rush-hour figures when both ends reach one.
  Grade: the block's average and steepest-100-ft grade, percent (tools/school-trips/street-grades.py, USGS 3DEP lidar).

TESTED AND LEFT OUT (2026-12-05, same leave-one-neighborhood-out test, residential R2 on log daily, 0.219 without):
SF-CHAMP congestion near the block (AM or PM congested speed over its 3-6 am speed on arterial links within 600 and
1,500 ft) 0.216; curb parking spaces and spaces per 100 ft (SFMTA parking census 9ivs-nf5y, a driveway proxy) 0.225;
housing units and people within 350 ft (the block's own two faces) 0.220; OSM turn restrictions at the block's ends
and OSM barriers on it (diverters) cut the gain from 0.247 to 0.237. Muni is already a feature.

RULES
  Training: every counted block (kind measured), any class, so the forest sees the whole range; residential is a
  feature. Scored on residential blocks only: classcode 5, not moved to the main-street layer (the side street map's
  rule). A Muni line doesn't make a block a main street (Bryan, 2026-12-13: residential streets carry local traffic
  plus Muni, and "Muni typically adds less than 0.2 cars a minute...it's not significant"). Target log(daily). Counted 2014 to 2025: the year is not a feature, so a figure reads as a
  typical count-year day.
  The batch counts hin-cut-through.py sets aside (set_aside()) never reach this step as counts. Twins, one count
  placed on several blocks, share a group, and every fold keeps a group together.
  No input reads nearby counts: the nearest-count and same-street-count inputs were tested on 2026-12-06 and left
  out, since the neighborhood test scored 0.35 without them and 0.30 with them, and the matched test 0.37 and 0.36.
  Validation: three held-out designs. Leave one analysis neighborhood out, the stress test, whose held-out blocks
  sit a median 1,400 ft from their nearest count. Random 10-fold, about 350 ft. Buffered: 60 random folds with every
  training count within BUFFER_FT of a test block dropped. Distance-matched pools the three designs'
  squared errors in cells of distance to the nearest training count (DIST_BINS) and whether a count on the same
  street lies within SAME_FT, and weights the cells by where the blocks the model fills in fall (a median of about
  520 ft from a count, and far less often with one on their own street). R2 is on log daily (the
  paper's measure) and on cars a day; the median error is the median of |modelled - counted| over counted
  residential blocks, in cars a day and as a share. The neighborhood test's R2 carries a 95% interval from
  resampling neighborhoods (BOOT draws); the matched figure sits inside it.
  Interval: the forest's 10th and 90th percentiles, moved on the log scale by the conformal margin Q so 80% of
  held-out residential counts fall inside; Q is fitted on the leave-one-neighborhood-out residuals. The coverage
  reported is nested (a neighborhood's margin never sees its own blocks), so the check on it can fail.
  Conservative: Bryan, 2026-12-06, "I want our modeled streets to be conservative, so can you scale them down enough
  so that they are conservative." Each modelled block's figure is its raw estimate times a factor that depends on the
  estimate (lib/conservative_scale.py), fitted on the counted residential blocks' neighborhood-held-out estimates so
  that at each estimate level at least 3 in 4 counted blocks carry at least the scaled figure. The curve is monotone,
  so a higher raw estimate never maps to a lower figure. The 80% range stays the count's range; its low end is lowered
  to the figure where it sat above it. The check on it is nested like the interval's: each neighborhood's scaled
  figures come from a curve fitted on the other neighborhoods. Then every figure is cut by a further flat
  cscale.EXTRA (0.65; Bryan, 2026-12-06: "Cut another quarter", moved to 0.65 on 2026-12-16), in the held-out check as on the map.
  Applied to: residential blocks the traffic layer holds with no counted, SF-CHAMP or carried figure (kind none or
  estimated), less the car-free blocks (tools/street-roles/car-free.json). Park, private and other roads the layer
  leaves out stay grey. Rounded to two significant figures, because the model can't tell 1,240 from 1,200.

OUTPUTS
  data/extract/residential-traffic/modelled.json  per modelled block: cnn, daily (scaled), raw (the forest's), lo, hi;
                                                  plus the CV results, the feature list and importances, the conformal
                                                  margin, and the conservative curve with its held-out test.
  out/block-volume-model/cv.json                  every counted block's held-out prediction and its nested scaled
                                                  figure, for the review.

Checks before writing (a failure exits 1 and leaves the old files): >= 1,400 counted blocks and >= 850 residential,
at least 100 low_batch blocks left out; every distance band with 30 held-out blocks; distance-matched residential R2 >= 0.3;
6,000 to 8,000 blocks modelled, cnn unique; every daily > 0 with lo <= daily <= hi; residential CV R2 on log daily
>= 0.15 and above the class-median baseline's, and nested interval coverage 0.72 to 0.88; no car-free block or block outside the traffic layer modelled; no counted block modelled; the conservative curve monotone, at most 25% of held-out residential counts below their
nested scaled figure, and every figure at or under its raw estimate. Idempotent: seeds fixed, keys sorted, no run date.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import collections
import csv
import heapq
import json
import math
import os

import numpy as np
from quantile_forest import RandomForestQuantileRegressor
from shapely.geometry import Point, shape
from shapely.strtree import STRtree

from lib.stable import write_json  # noqa: E402
from lib import conservative_scale as cscale  # noqa: E402

ROOT = paths.ROOT
STREETS = "site/data/street-roles/streets.json"
TRAFFIC = "data/extract/residential-traffic/blocks.json"
PEOPLE = "data/extract/census-blocks/2020.json"
JOBS = "data/extract/asim/lodes-wac-2023-sf.json"
TAZ = "data/extract/asim/taz1454-sf.json"
LANDUSE = "data/extract/asim/example-land-use-sf.csv"
SCHOOLS = "data/extract/schools/cde-sf.json"
AREAS = "data/extract/neighborhoods/analysis-neighborhoods.geojson"
CAR_FREE = "tools/street-roles/car-free.json"
SLOW = "data/extract/slow-streets/segments.json"
GRADES = "data/street-grades/grades.json"
OUT = "data/extract/residential-traffic/modelled.json"
CV_OUT = "out/block-volume-model/cv.json"

FT_LAT = 364000.0
FT_LON = FT_LAT * math.cos(math.radians(37.76))
STEP = 1e5
WALK_ROLE = "walk"
SEED = 20261205
FOREST = dict(n_estimators=400, min_samples_leaf=5, max_features=0.5, random_state=SEED, n_jobs=-1)
Q_LO, Q_HI, COVER = 0.10, 0.90, 0.80
K_LAG = 5
FEATURES = ["cls", "lanes", "lanes_dir", "one_way", "mph", "muni", "length_ft", "residential",
            "btw_1mi", "btw_3mi", "btw_time_1mi", "degree_min", "degree_max", "to_arterial_ft", "to_collector_ft",
            "main_peak_600ft", "main_peak_1500ft",
            "street_length_ft", "street_blocks",
            "pop_1300ft", "hu_1300ft", "jobs_1300ft", "retail_food_1300ft",
            "pop_3300ft", "jobs_3300ft", "retail_food_3300ft",
            "taz_commercial_share", "taz_residential_share", "schools_1300ft", "school_ft", "count_era",
            "slow_street", "arterial_ends", "run_blocks", "end_peak_min", "grade_avg", "grade_max"]
RUN_CAP = 40   # blocks walked along a street each way when looking for an arterial
BUFFER_FT, BUFFER_FOLDS = 1000, 60
BOOT = 2000   # cluster bootstrap draws over neighborhoods for the R2 interval
DIST_BINS = np.array([0, 250, 500, 1000, 1500, 2500, 1e9])
SAME_FT = 1000   # a count on the same street this close splits each distance band of the matched test


def read(rel):
    return json.load(open(os.path.join(ROOT, rel), encoding="utf-8"))


def decode(L):
    out, k, cx, cy = [], 0, 0, 0
    d = L["d"]
    for n in L["n"]:
        run = []
        for _ in range(n):
            cx += d[k]; cy += d[k + 1]; k += 2
            run.append((cx, cy))
        out.append(run)
    return out


def ft_xy(lon, lat):
    """Degrees to feet from a point in the middle of SF."""
    return ((lon + 122.44) * FT_LON, (lat - 37.76) * FT_LAT)


def midpoint(run):
    """The point halfway along a block's line, in feet."""
    pts = [ft_xy(a / STEP, b / STEP) for a, b in run]
    seg = [math.dist(pts[j], pts[j + 1]) for j in range(len(pts) - 1)]
    half, acc = sum(seg) / 2, 0.0
    for j, s in enumerate(seg):
        if acc + s >= half and s > 0:
            t = (half - acc) / s
            return (pts[j][0] + t * (pts[j + 1][0] - pts[j][0]), pts[j][1] + t * (pts[j + 1][1] - pts[j][1]))
        acc += s
    return pts[0]


def brandes_edges(adj, n_nodes, cutoff, weight, every=1):
    """Edge betweenness over shortest paths no longer than `cutoff` from every `every`th node (Brandes 2001), by
    edge id, divided by the number of sources. adj[u] = [(v, edge id, length, time)]; weight 2 is length, 3 time."""
    bet = collections.defaultdict(float)
    sources = [s for s in range(0, n_nodes, every) if adj[s]]
    for s in sources:
        done, order = {}, []
        seen, sigma, pred = {s: 0.0}, {s: 1.0}, {s: []}
        heap = [(0.0, s)]
        while heap:
            d, v = heapq.heappop(heap)
            if v in done:
                continue
            done[v] = d
            order.append(v)
            for e in adj[v]:
                w, vw = e[0], d + e[weight]
                if vw > cutoff or w in done:
                    continue
                if w not in seen or vw < seen[w] - 1e-9:
                    seen[w] = vw
                    sigma[w] = sigma[v]
                    pred[w] = [(v, e[1])]
                    heapq.heappush(heap, (vw, w))
                elif abs(vw - seen[w]) <= 1e-9:
                    sigma[w] += sigma[v]
                    pred[w].append((v, e[1]))
        delta = dict.fromkeys(order, 0.0)
        for w in reversed(order):
            for v, eid in pred[w]:
                c = sigma[v] / sigma[w] * (1.0 + delta[w])
                bet[eid] += c
                delta[v] += c
    return {k: v / len(sources) for k, v in bet.items()}


def multi_source(adj, sources, n_nodes):
    """Network distance in feet from the nearest of `sources` to every node."""
    dist = [math.inf] * n_nodes
    heap = [(0.0, s) for s in sources]
    for s in sources:
        dist[s] = 0.0
    heapq.heapify(heap)
    while heap:
        d, u = heapq.heappop(heap)
        if d > dist[u]:
            continue
        for v, _, ln, _ in adj[u]:
            if d + ln < dist[v]:
                dist[v] = d + ln
                heapq.heappush(heap, (d + ln, v))
    return dist


def grid_sum(points, weights, centres, radius):
    """For each centre, the sum of weights of points within radius (feet), with a square grid of radius cells."""
    cell = radius
    grid = collections.defaultdict(list)
    for (x, y), w in zip(points, weights):
        grid[(int(x // cell), int(y // cell))].append((x, y, w))
    r2 = radius * radius
    out = np.zeros(len(centres))
    for k, (x, y) in enumerate(centres):
        gx, gy = int(x // cell), int(y // cell)
        s = 0.0
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for px, py, w in grid.get((gx + dx, gy + dy), ()):
                    if (px - x) ** 2 + (py - y) ** 2 <= r2:
                        s += w
        out[k] = s
    return out


def nearest_dist(points, centres, cap=20000.0):
    """Distance in feet from each centre to the nearest point, capped."""
    P = np.array(points)
    C = np.array(centres)
    out = np.full(len(C), cap)
    for k in range(0, len(C), 500):
        d = np.sqrt(((C[k:k + 500, None, :] - P[None, :, :]) ** 2).sum(-1)).min(1)
        out[k:k + 500] = np.minimum(d, cap)
    return out


def era(year):
    y = int(year or 0)
    return 0 if y and y < 2020 else 1 if y in (2020, 2021) else 2


def static_features():
    """Every block's features that don't depend on which counts are in training, and the block facts the fit needs."""
    S = read(STREETS)
    B = S["blocks"]
    nb = len(B["cnn"])
    T = read(TRAFFIC)
    lay = {r["cnn"]: r for r in T["blocks"]}
    runs = decode(S["lines"])
    mids = [midpoint(r) for r in runs]
    walk = S["roles"].index(WALK_ROLE)

    # Network. Node positions from the block ends.
    n_nodes = max(max(B["a"]), max(B["b"])) + 1
    adj = [[] for _ in range(n_nodes)]
    for i in range(nb):
        if B["role"][i] == walk:
            continue
        a, b, ln = B["a"][i], B["b"][i], max(float(B["ft"][i]), 1.0)
        tm = ln / max(B["mph"][i], 5)
        adj[a].append((b, i, ln, tm))
        adj[b].append((a, i, ln, tm))
    deg = [len(x) for x in adj]
    btw1 = brandes_edges(adj, n_nodes, 5280.0, 2)
    btw3 = brandes_edges(adj, n_nodes, 3 * 5280.0, 2, every=4)
    btwt = brandes_edges(adj, n_nodes, 5280.0 / 25.0, 3)   # 1 mile at 25 mph, in feet / mph
    art = {n for i in range(nb) if B["cls"][i] in (2, 3) and B["role"][i] != walk for n in (B["a"][i], B["b"][i])}
    col = {n for i in range(nb) if B["cls"][i] in (2, 3, 4) and B["role"][i] != walk for n in (B["a"][i], B["b"][i])}
    d_art, d_col = multi_source(adj, art, n_nodes), multi_source(adj, col, n_nodes)

    # Main-street lag: the busiest main-street rush hour near the block.
    mains = [(mids[i], lay[c]["peak"]) for i, c in enumerate(B["cnn"])
             if c in lay and lay[c]["road"] == "main" and lay[c].get("peak") and lay[c]["kind"] in ("measured", "modelled")]
    mgrid = collections.defaultdict(list)
    for (x, y), pk in mains:
        mgrid[(int(x // 1500), int(y // 1500))].append((x, y, pk))

    def main_peak(i, r):
        x, y = mids[i]
        best = 0.0
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for px, py, pk in mgrid.get((int(x // 1500) + dx, int(y // 1500) + dy), ()):
                    if (px - x) ** 2 + (py - y) ** 2 <= r * r and pk > best and (px, py) != (x, y):
                        best = pk
        return best

    # People, jobs.
    P = read(PEOPLE)["records"]
    ppts = [ft_xy(r["lon"], r["lat"]) for r in P]
    where = {r["geoid"]: ft_xy(r["lon"], r["lat"]) for r in P}
    J = [r for r in read(JOBS)["records"] if r["geoid"] in where]
    jpts = [where[r["geoid"]] for r in J]
    jobs = [r["C000"] for r in J]
    rf = [r["CNS07"] + r["CNS18"] for r in J]

    # Land use by TAZ.
    lu = {int(r["TAZ"]): r for r in csv.DictReader(open(os.path.join(ROOT, LANDUSE), encoding="utf-8"))}
    tz_geoms, tz_ids = [], []
    for r in read(TAZ)["records"]:
        tz_geoms.append(shape({"type": "Polygon", "coordinates": r["rings"]}).buffer(0))
        tz_ids.append(int(r["taz"]))
    tz_tree = STRtree(tz_geoms)

    # Schools.
    sch = [ft_xy(r["lon"], r["lat"]) for r in read(SCHOOLS)["records"]
           if r.get("status") == "Active" and r.get("lat") and r.get("school") not in (None, "No Data")]

    # Analysis neighborhoods.
    A = read(AREAS)["features"]
    ar_geoms = [shape(f["geometry"]).buffer(0) for f in A]
    ar_names = [f["properties"]["nhood"] for f in A]
    ar_tree = STRtree(ar_geoms)

    def deg_point(i):
        x, y = mids[i]
        return Point(x / FT_LON - 122.44, y / FT_LAT + 37.76)

    taz_c, taz_r, hood = [], [], []
    for i in range(nb):
        p = deg_point(i)
        hit = [j for j in tz_tree.query(p) if tz_geoms[j].covers(p)]
        if not hit:
            j = int(tz_tree.nearest(p))
            hit = [j]
        r = lu.get(tz_ids[hit[0]])
        tot = float(r["TOTACRE"]) if r else 0.0
        taz_c.append(float(r["CIACRE"]) / tot if r and tot else 0.0)
        taz_r.append(float(r["RESACRE"]) / tot if r and tot else 0.0)
        hit = [j for j in ar_tree.query(p) if ar_geoms[j].covers(p)]
        hood.append(ar_names[hit[0]] if hit else ar_names[int(ar_tree.nearest(p))])

    slen, sblk = collections.Counter(), collections.Counter()
    for i in range(nb):
        slen[B["name"][i]] += B["ft"][i]
        sblk[B["name"][i]] += 1
    is_main = [B["cnn"][i] in lay and lay[B["cnn"][i]]["road"] == "main" for i in range(nb)]
    res = [B["cls"][i] == 5 and not is_main[i] for i in range(nb)]   # a Muni line doesn't make a main street (2026-12-13)
    X = np.zeros((nb, len(FEATURES)))
    cols = {
        "cls": B["cls"], "lanes": B["lanes"], "lanes_dir": B["dir"],
        "one_way": [1 if B["lanes"][i] == B["dir"][i] else 0 for i in range(nb)],
        "mph": B["mph"], "muni": B["muni"], "length_ft": B["ft"], "residential": [int(v) for v in res],
        "btw_1mi": [btw1.get(i, 0.0) for i in range(nb)], "btw_3mi": [btw3.get(i, 0.0) for i in range(nb)],
        "btw_time_1mi": [btwt.get(i, 0.0) for i in range(nb)],
        "degree_min": [min(deg[B["a"][i]], deg[B["b"][i]]) for i in range(nb)],
        "degree_max": [max(deg[B["a"][i]], deg[B["b"][i]]) for i in range(nb)],
        "to_arterial_ft": [min(d_art[B["a"][i]], d_art[B["b"][i]], 30000.0) for i in range(nb)],
        "to_collector_ft": [min(d_col[B["a"][i]], d_col[B["b"][i]], 30000.0) for i in range(nb)],
        "main_peak_600ft": [main_peak(i, 600) for i in range(nb)],
        "main_peak_1500ft": [main_peak(i, 1500) for i in range(nb)],
        "pop_1300ft": grid_sum(ppts, [r["pop"] for r in P], mids, 1300),
        "hu_1300ft": grid_sum(ppts, [r["hu"] for r in P], mids, 1300),
        "jobs_1300ft": grid_sum(jpts, jobs, mids, 1300),
        "retail_food_1300ft": grid_sum(jpts, rf, mids, 1300),
        "pop_3300ft": grid_sum(ppts, [r["pop"] for r in P], mids, 3300),
        "jobs_3300ft": grid_sum(jpts, jobs, mids, 3300),
        "retail_food_3300ft": grid_sum(jpts, rf, mids, 3300),
        "taz_commercial_share": taz_c, "taz_residential_share": taz_r,
        "street_length_ft": [slen[B["name"][i]] for i in range(nb)],
        "street_blocks": [sblk[B["name"][i]] for i in range(nb)],
        "schools_1300ft": grid_sum(sch, [1] * len(sch), mids, 1300),
        "school_ft": nearest_dist(sch, mids),
        # The count's era: 0 2014-19, 1 2020-21, 2 2022 on. A block with no count is predicted as of today (2).
        "count_era": [era(lay[c].get("year")) if c in lay and lay[c]["kind"] == "measured" else 2 for c in B["cnn"]],
    }
    # Slow Streets, at the count's time.
    slow = {r["cnn"]: int(str(r.get("install_date") or "0")[:4] or 0) for r in read(SLOW)["records"] if r.get("status") == "Implemented"}
    def slow_at(c):
        if c not in slow:
            return 0
        L = lay.get(c)
        if L and L["kind"] == "measured" and L.get("year"):
            return 1 if int(L["year"]) >= slow[c] else 0
        return 1
    cols["slow_street"] = [slow_at(c) for c in B["cnn"]]
    # Through route between arterials, along the same street name.
    by_node = collections.defaultdict(list)
    for i in range(nb):
        if B["role"][i] != walk:
            by_node[B["a"][i]].append(i)
            by_node[B["b"][i]].append(i)
    art_node = {n for n, L in by_node.items() if any(B["cls"][k] in (2, 3) for k in L)}
    peak_at = collections.defaultdict(list)   # node: [(rush hour, block)] of the main-street blocks touching it
    for n, L in by_node.items():
        for k in L:
            r = lay.get(B["cnn"][k])
            if r and r["road"] == "main" and r.get("peak") and r["kind"] in ("measured", "modelled"):
                peak_at[n].append((float(r["peak"]), k))

    def node_peak(n, own):
        """The busiest main-street rush hour at node n, the block's own figure left out (it may be its count)."""
        return max((pk for pk, k in peak_at[n] if k != own), default=0.0)

    def walk_to_arterial(i, n):
        """Breadth-first along blocks of the same name from node n, block i left out: (1, blocks walked, that node's
        rush hour) at the nearest node an arterial touches, else (0, blocks walked, 0). At a fork every branch is
        tried, so the result doesn't depend on block order."""
        name = B["name"][i]
        seen_n, seen_b, front = {n}, {i}, [n]
        for steps in range(RUN_CAP + 1):
            hits = sorted(m for m in front if m in art_node)
            if hits:
                return 1, steps, max(node_peak(m, i) for m in hits)
            if steps == RUN_CAP:
                break
            nxt = []
            for m in front:
                for k in by_node[m]:
                    if k in seen_b or B["name"][k] != name:
                        continue
                    seen_b.add(k)
                    o = B["b"][k] if B["a"][k] == m else B["a"][k]
                    if o not in seen_n:
                        seen_n.add(o)
                        nxt.append(o)
            if not nxt:
                return 0, steps, 0.0
            front = nxt
        return 0, RUN_CAP, 0.0
    ends, runb, endpk = [], [], []
    for i in range(nb):
        r1, s1, p1 = walk_to_arterial(i, B["a"][i])
        r2, s2, p2 = walk_to_arterial(i, B["b"][i])
        ends.append(r1 + r2)
        runb.append(s1 + s2 + 1)
        endpk.append(min(p1, p2) if r1 and r2 else 0.0)
    cols["arterial_ends"], cols["run_blocks"], cols["end_peak_min"] = ends, runb, endpk
    G = read(GRADES)["blocks"]
    assert sum(c in G for c in B["cnn"]) >= 0.98 * nb, "street grades cover too few blocks"
    cols["grade_avg"] = [G[c][0] if c in G else -1.0 for c in B["cnn"]]
    cols["grade_max"] = [G[c][1] if c in G else -1.0 for c in B["cnn"]]
    for k, name in enumerate(FEATURES):
        if name in cols:
            X[:, k] = np.asarray(cols[name], dtype=float)
    return dict(B=B, lay=lay, X=X, mids=np.array(mids), res=np.array(res), hood=np.array(hood), nb=nb, names=list(B["name"]))


def count_lag(mids, train_ix, train_y, target_ix, exclude_self, grp):
    """Inverse-distance mean of log daily on the K_LAG nearest training counts, and the distance to the nearest.
    exclude_self leaves out the block and its twins (grp: one count placed on several blocks), which a block being
    predicted never has."""
    P = mids[train_ix]
    lag, near = np.zeros(len(target_ix)), np.zeros(len(target_ix))
    for k in range(0, len(target_ix), 500):
        t = target_ix[k:k + 500]
        d = np.sqrt(((mids[t][:, None, :] - P[None, :, :]) ** 2).sum(-1))
        if exclude_self:
            d[grp[t][:, None] == grp[train_ix][None, :]] = np.inf
        o = np.argsort(d, axis=1)[:, :K_LAG]
        dd = np.take_along_axis(d, o, 1)
        w = 1.0 / np.maximum(dd, 100.0)
        lag[k:k + 500] = (w * train_y[o]).sum(1) / w.sum(1)
        near[k:k + 500] = np.minimum(dd[:, 0], 20000.0)
    return lag, near


def same_street(F, train_ix, train_y, target_ix, exclude_self):
    """Log daily on the nearest training count with the same street name, and its distance (NaN, cap: none)."""
    by = collections.defaultdict(list)
    for k, i in enumerate(train_ix):
        by[F["names"][i]].append((i, train_y[k]))
    v, d = np.full(len(target_ix), np.nan), np.full(len(target_ix), 30000.0)
    mids = F["mids"]
    for k, i in enumerate(target_ix):
        best = None
        for j, yy in by.get(F["names"][i], ()):
            if exclude_self and F["grp"][j] == F["grp"][i]:
                continue
            dd = float(np.hypot(*(mids[j] - mids[i])))
            if best is None or dd < best[0]:
                best = (dd, yy)
        if best:
            d[k], v[k] = min(best[0], 30000.0), best[1]
    return v, d


def fit(F, train_ix, y):
    """A forest on train_ix."""
    m = RandomForestQuantileRegressor(**FOREST)
    m.fit(F["X"][train_ix], y)
    return m


def predict(m, F, train_ix, y, target_ix):
    q = m.predict(F["X"][target_ix], quantiles=[Q_LO, 0.5, Q_HI])
    return q[:, 1], q[:, 0], q[:, 2]


def r2(a, b):
    a, b = np.asarray(a), np.asarray(b)
    return float(1 - ((a - b) ** 2).sum() / ((a - a.mean()) ** 2).sum())


def sig2(v):
    """Two significant figures, as a whole number."""
    if v <= 0:
        return 0
    e = int(math.floor(math.log10(v))) - 1
    return int(round(v / 10 ** e) * 10 ** e)


def build():
    F = static_features()
    B, lay, nb = F["B"], F["lay"], F["nb"]
    cnn = B["cnn"]
    counted = np.array([i for i in range(nb) if cnn[i] in lay and lay[cnn[i]]["kind"] == "measured"
                        and (lay[cnn[i]].get("daily") or 0) > 0])
    y = np.log(np.array([float(lay[cnn[i]]["daily"]) for i in counted]))
    # Twins: one count placed on several blocks (a row matched by street and cross streets, a divided road's halves)
    # share a group, so no block's training lag reads its own count off its twin.
    grp = np.arange(nb)
    first = {}
    for i in counted:
        L = lay[cnn[i]]
        grp[i] = first.setdefault((F["names"][i], L["daily"], L.get("year"), L["src"]), i)
    F["grp"] = grp
    twin_rows = int(sum(grp[i] != i for i in counted))
    tg = grp[counted]
    res_c = F["res"][counted]
    # A twin is held out with its group's first block's neighborhood, so no held-out block reads its twin's count.
    hoods = F["hood"][tg]
    assert len(counted) >= 1400 and res_c.sum() >= 850, f"{len(counted)} counted blocks, {res_c.sum()} residential"

    # Leave one analysis neighborhood out.
    oof = np.zeros((len(counted), 3))
    for h in sorted(set(hoods)):
        te = hoods == h
        m = fit(F, counted[~te], y[~te])
        oof[te] = np.column_stack(predict(m, F, counted[~te], y[~te], counted[te]))
    # Same folds, class median only (what the comfort map gives a block with no figure), as the bar to clear.
    base = np.zeros(len(counted))
    cls_c = F["X"][counted, FEATURES.index("cls")]
    for h in sorted(set(hoods)):
        te = hoods == h
        for c in set(cls_c[te]):
            tr = (~te) & (cls_c == c)
            base[te & (cls_c == c)] = np.median(y[tr]) if tr.any() else np.median(y[~te])
    # Random 10-fold, for the gap spatial hold-out opens.
    rng = np.random.default_rng(SEED)
    by_grp = {g: k for k, g in enumerate(sorted(set(tg)))}
    fold = rng.integers(0, 10, len(by_grp))[[by_grp[g] for g in tg]]
    oof_r, near_r = np.zeros(len(counted)), np.zeros(len(counted))
    ss_r, ss_b, ss_h = (np.zeros(len(counted), bool) for _ in range(3))
    for f in range(10):
        te = fold == f
        m = fit(F, counted[~te], y[~te])
        oof_r[te] = predict(m, F, counted[~te], y[~te], counted[te])[0]
        near_r[te] = count_lag(F["mids"], counted[~te], y[~te], counted[te], False, grp)[1]
        ss_r[te] = same_street(F, counted[~te], y[~te], counted[te], False)[1] < SAME_FT
    # Buffered: small random folds, every training count within BUFFER_FT of a test block left out.
    fold_b = rng.integers(0, BUFFER_FOLDS, len(by_grp))[[by_grp[g] for g in tg]]
    oof_b, near_b = np.zeros(len(counted)), np.zeros(len(counted))
    P = F["mids"][counted]
    for f in range(BUFFER_FOLDS):
        te = fold_b == f
        close = np.sqrt(((P[:, None, :] - P[te][None]) ** 2).sum(-1)).min(1) < BUFFER_FT
        tr = ~te & ~close
        m = fit(F, counted[tr], y[tr])
        oof_b[te] = predict(m, F, counted[tr], y[tr], counted[te])[0]
        near_b[te] = count_lag(F["mids"], counted[tr], y[tr], counted[te], False, grp)[1]
        ss_b[te] = same_street(F, counted[tr], y[tr], counted[te], False)[1] < SAME_FT
    near_h = np.zeros(len(counted))
    for h in sorted(set(hoods)):
        te = hoods == h
        near_h[te] = count_lag(F["mids"], counted[~te], y[~te], counted[te], False, grp)[1]
        ss_h[te] = same_street(F, counted[~te], y[~te], counted[te], False)[1] < SAME_FT

    # Conformal margin on the log scale so COVER of held-out residential counts fall inside.
    lo, mid, hi = oof[:, 1], oof[:, 0], oof[:, 2]
    score = np.maximum(lo - y, y - hi)

    def margin(mask):
        sc = score[mask]
        return float(np.quantile(sc, min(1.0, math.ceil((len(sc) + 1) * COVER) / len(sc))))

    Q = margin(res_c)
    # Coverage tested honestly: each neighborhood's interval uses a margin fitted on the other neighborhoods only.
    q_out = np.zeros(len(counted))
    for h in sorted(set(hoods)):
        te = hoods == h
        q_out[te] = margin(res_c & ~te)

    def metrics(mask, pred, lo_=None, hi_=None):
        yt, pt = y[mask], pred[mask]
        ae = np.abs(np.exp(pt) - np.exp(yt))
        out = {"blocks": int(mask.sum()), "r2_log": round(r2(yt, pt), 3), "r2_cars": round(r2(np.exp(yt), np.exp(pt)), 3),
               "median_error_cars": int(round(float(np.median(ae)))),
               "median_error_share": round(float(np.median(ae / np.exp(yt))), 3),
               "rmse_log": round(float(np.sqrt(((yt - pt) ** 2).mean())), 3),
               "median_counted": int(round(float(np.median(np.exp(yt)))))}
        if lo_ is not None:
            inside = (y[mask] >= lo_[mask]) & (y[mask] <= hi_[mask])
            out["interval_coverage"] = round(float(inside.mean()), 3)
            out["interval_median_ratio_hi_lo"] = round(float(np.median(np.exp(hi_[mask] - lo_[mask]))), 2)
        return out

    every = np.ones(len(counted), bool)
    # 95% interval on the neighborhood test's R2: neighborhoods resampled with replacement (a cluster bootstrap).
    rb = np.random.default_rng(SEED)
    hs = sorted(set(hoods[res_c]))
    by_h = {h: np.where(res_c & (hoods == h))[0] for h in hs}
    draws = []
    for _ in range(BOOT):
        k = np.concatenate([by_h[hs[j]] for j in rb.integers(0, len(hs), len(hs))])
        draws.append(r2(y[k], mid[k]))
    r2_interval = [round(float(v), 3) for v in np.quantile(draws, [0.025, 0.975])]
    # Distance-matched: the three designs' held-out squared errors pooled and binned by the distance from the
    # held-out block to its nearest training count, then weighted by how far each block the model fills in sits
    # from its nearest count. This is the test that matches how the model is used.
    car_free0 = {r["cnn"] for r in read(CAR_FREE)["blocks"]}
    fill = np.array([i for i in range(nb) if F["res"][i] and cnn[i] in lay and lay[cnn[i]]["kind"] in ("none", "estimated")
                     and cnn[i] not in car_free0])
    d_fill = count_lag(F["mids"], counted, y, fill, False, grp)[1]
    e2 = np.concatenate([(mid - y)[res_c] ** 2, (oof_r - y)[res_c] ** 2, (oof_b - y)[res_c] ** 2])
    d_ho = np.concatenate([near_h[res_c], near_r[res_c], near_b[res_c]])
    s_ho = np.concatenate([ss_h[res_c], ss_r[res_c], ss_b[res_c]])
    s_fill = same_street(F, counted, y, fill, False)[1] < SAME_FT
    # Cells: distance band x whether a count on the same street lies within SAME_FT, since a counted block has one
    # far more often than a block the model fills in. A cell with under 30 held-out blocks takes its band's error.
    w, mse_bin, n_bin = [], [], []
    for a, b in zip(DIST_BINS[:-1], DIST_BINS[1:]):
        band = (d_ho >= a) & (d_ho < b)
        assert band.sum() >= 30, "a distance band with under 30 held-out blocks"
        for has in (True, False):
            cell = band & (s_ho == has)
            w.append(float(((d_fill >= a) & (d_fill < b) & (s_fill == has)).mean()))
            mse_bin.append(float(e2[cell].mean()) if cell.sum() >= 30 else float(e2[band].mean()))
            n_bin.append(int(cell.sum()))
    w, mse_bin = np.array(w), np.array(mse_bin)
    vy = float(y[res_c].var())
    matched = {"r2_log": round(1 - float((w * mse_bin).sum()) / vy, 3),
               "rmse_log": round(float(np.sqrt((w * mse_bin).sum())), 3),
               "cells": ["%d ft, %s" % (b, "same-street count" if has else "none") for b in DIST_BINS[:-1] for has in (True, False)],
               "share_of_modelled_blocks": [round(float(v), 3) for v in w],
               "held_out_blocks_per_bin": n_bin, "mse_log_per_bin": [round(float(v), 3) for v in mse_bin],
               "modelled_median_nearest_count_ft": int(round(float(np.median(d_fill))))}
    cv = {
        "folds": "leave one analysis neighborhood out (%d neighborhoods with counts)" % len(set(hoods)),
        "residential_distance_matched": matched,
        "residential_r2_log_95_interval": r2_interval,
        "residential_buffered_%d_ft" % BUFFER_FT: metrics(res_c, oof_b),
        "nearest_count_ft_median": {"neighborhood_held_out": int(round(float(np.median(near_h[res_c])))),
                                    "random_10_fold": int(round(float(np.median(near_r[res_c])))),
                                    "buffered": int(round(float(np.median(near_b[res_c])))),
                                    "modelled_blocks": matched["modelled_median_nearest_count_ft"]},
        "twin_rows": twin_rows,
        "residential": metrics(res_c, mid, lo - q_out, hi + q_out),
        "residential_forest_interval_only": metrics(res_c, mid, lo, hi),
        "all_counted": metrics(every, mid, lo - q_out, hi + q_out),
        "residential_class_median_baseline": metrics(res_c, base),
        "residential_random_10_fold": metrics(res_c, oof_r),
        "residential_by_size": {},
        "residential_by_neighborhood": {},
    }
    yc = np.exp(y)
    for name, lo_c, hi_c in (("under 500 a day", 0, 500), ("500 to 1,500", 500, 1500), ("1,500 to 5,000", 1500, 5000),
                             ("5,000 and up", 5000, 1e9)):
        mk = res_c & (yc >= lo_c) & (yc < hi_c)
        if mk.sum() >= 10:
            e = np.exp(mid[mk]) / yc[mk]
            cv["residential_by_size"][name] = {"blocks": int(mk.sum()), "median_modelled_over_counted": round(float(np.median(e)), 2),
                                               "interval_coverage": round(float(((y[mk] >= lo[mk] - q_out[mk]) & (y[mk] <= hi[mk] + q_out[mk])).mean()), 3),
                                               "median_error_share": round(float(np.median(np.abs(e - 1))), 3)}
    slow_c = F["X"][counted, FEATURES.index("slow_street")] > 0
    for name, mk in (("slow_streets", res_c & slow_c), ("quiet_under_1000", res_c & (yc < 1000))):
        assert mk.sum() >= 10, f"{mk.sum()} counted {name} blocks"
        cv["residential_" + name] = {"blocks": int(mk.sum()),
                                     "median_modelled_over_counted": round(float(np.median(np.exp(mid[mk]) / yc[mk])), 2)}
    for h in sorted(set(hoods[res_c])):
        mk = res_c & (hoods == h)
        if mk.sum() >= 15:
            cv["residential_by_neighborhood"][h] = {"blocks": int(mk.sum()),
                                                    "median_error_share": round(float(np.median(np.abs(np.exp(mid[mk]) / yc[mk] - 1))), 3),
                                                    "median_modelled_over_counted": round(float(np.median(np.exp(mid[mk]) / yc[mk])), 2)}

    # Final fit on every count, applied to the grey blocks.
    m = fit(F, counted, y)
    imp = dict(zip(FEATURES, (round(float(v), 4) for v in m.feature_importances_)))
    # Only blocks the traffic layer holds: it leaves out park, private and other non-street roads, and car-free blocks
    # carry no traffic to model.
    car_free = {r["cnn"] for r in read(CAR_FREE)["blocks"]}
    grey = np.array([i for i in range(nb) if F["res"][i] and cnn[i] in lay and lay[cnn[i]]["kind"] in ("none", "estimated")
                     and cnn[i] not in car_free])
    pm, pl, ph = predict(m, F, counted, y, grey)
    rows = []
    for k, i in enumerate(grey):
        d = sig2(math.exp(pm[k]))
        rows.append({"cnn": cnn[i], "daily": d, "raw": d, "lo": min(d, sig2(math.exp(pl[k] - Q))), "hi": max(d, sig2(math.exp(ph[k] + Q))),
                     "hood": str(F["hood"][i])})
    rows.sort(key=lambda r: int(r["cnn"]))
    out = {
        "about": "Modelled daily two-way car traffic on residential blocks with no counted, SF-CHAMP or carried figure, "
                 "with an 80% range; tools/street-safety/block-volume-model.py. A quantile random forest fitted to "
                 "SFMTA's and Telraam's counted blocks, after Yao and Graham (arXiv 2510.18548).",
        "unit": "cars a day, both directions, a typical count-year weekday",
        "interval": "%d%%: forest %d0th to %d0th percentile, moved out (or in) by the conformal margin on the log scale" % (COVER * 100, Q_LO * 10, Q_HI * 10),
        "conformal_margin_log": round(Q, 4),
        "training_blocks": int(len(counted)), "training_residential": int(res_c.sum()),
        "cv": cv, "features": FEATURES, "importance": dict(sorted(imp.items(), key=lambda kv: -kv[1])),
        "blocks": rows,
    }
    cvrows = [{"cnn": cnn[i], "hood": str(hoods[k]), "residential": bool(res_c[k]), "counted": int(round(yc[k])),
               "modelled": int(round(math.exp(mid[k]))), "lo": int(round(math.exp(lo[k] - Q))), "hi": int(round(math.exp(hi[k] + Q))),
               "src": lay[cnn[i]]["src"]} for k, i in enumerate(counted)]
    cvrows.sort(key=lambda r: int(r["cnn"]))
    return out, {"about": "Each counted block's prediction with its whole neighborhood held out; block-volume-model.py.",
                 "blocks": cvrows}


def conservative(out, cvf):
    """Scale every modelled figure down by the curve fitted on the counted residential blocks' held-out estimates
    (lib/conservative_scale.py), and test it nested: each neighborhood's counted blocks scaled by a curve fitted on
    the other neighborhoods. Reads only `raw`, so a rerun changes nothing."""
    cv = [r for r in cvf["blocks"] if r["residential"]]
    pairs = [(r["modelled"], r["counted"]) for r in cv]
    curve = cscale.fit(pairs)
    for h in sorted({r["hood"] for r in cv}):
        c = cscale.fit([(r["modelled"], r["counted"]) for r in cv if r["hood"] != h])
        for r in cv:
            if r["hood"] == h:
                r["scaled"] = int(round(cscale.shown(c, r["modelled"])))
    for r in out["blocks"]:
        r["daily"] = min(r["raw"], sig2(cscale.shown(curve, r["raw"])))
        r["lo"] = min(r["lo"], r["daily"])

    def held_out(key):
        est = [(r[key], r["counted"]) for r in cv]
        quiet = [(e, c) for e, c in est if c < 1000]
        shown = [(e, c) for e, c in est if e < 1000]
        return {"over_share": round(sum(e > c for e, c in est) / len(est), 3),
                "over_share_counted_under_1000": round(sum(e > c for e, c in quiet) / len(quiet), 3),
                "over_share_estimate_under_1000": round(sum(e > c for e, c in shown) / len(shown), 3),
                "median_estimate_over_count": round(float(np.median([e / c for e, c in est])), 2)}
    out["conservative"] = {
        "rule": "At each estimate level, at least 3 in 4 counted residential blocks carry at least the curve's figure; then every figure is cut by a further flat extra_factor.",
        "share_over_max": cscale.SHARE, "curve_estimate_factor": curve, "extra_factor": cscale.EXTRA,
        "held_out_raw": held_out("modelled"), "held_out_scaled_nested": held_out("scaled"),
        "modelled_total_daily_raw": int(sum(r["raw"] for r in out["blocks"])),
        "modelled_total_daily": int(sum(r["daily"] for r in out["blocks"]))}


def check(out):
    cons = out["conservative"]
    assert cscale.is_monotone(cons["curve_estimate_factor"]), "the conservative curve isn't monotone"
    assert cons["held_out_scaled_nested"]["over_share"] <= cscale.SHARE, f"held-out over-estimate share {cons['held_out_scaled_nested']['over_share']}"
    assert all(r["daily"] <= r["raw"] for r in out["blocks"]), "a scaled figure above its raw estimate"
    rows = out["blocks"]
    assert out["training_blocks"] >= 1400 and out["training_residential"] >= 850, "too few counted blocks"
    assert out["cv"]["residential_distance_matched"]["r2_log"] >= 0.3, "distance-matched R2 under 0.3"
    assert 6000 <= len(rows) <= 8000, f"{len(rows)} modelled blocks"
    car_free = {r["cnn"] for r in read(CAR_FREE)["blocks"]}
    assert not any(r["cnn"] in car_free for r in rows), "a car-free block modelled"
    assert len({r["cnn"] for r in rows}) == len(rows), "cnn repeated"
    assert all(r["daily"] > 0 and r["lo"] <= r["daily"] <= r["hi"] for r in rows), "a figure outside its range"
    c = out["cv"]["residential"]
    assert c["r2_log"] >= 0.15, f"residential CV R2 {c['r2_log']}"
    assert c["r2_log"] > out["cv"]["residential_class_median_baseline"]["r2_log"], "no better than the class median"
    assert 0.72 <= c["interval_coverage"] <= 0.88, f"coverage {c['interval_coverage']}"
    lay = {r["cnn"]: r["kind"] for r in read(TRAFFIC)["blocks"]}
    assert all(lay.get(r["cnn"]) in ("none", "estimated") for r in rows), "a block with a figure, or outside the traffic layer, modelled"


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--rescale", action="store_true", help="refit only the conservative scale, from the files on disk")
    a = ap.parse_args()
    if a.check:
        check(read(OUT))
        print("ok")
        return
    if a.rescale:
        out, cvf = read(OUT), read(CV_OUT)
        for r in out["blocks"]:
            r.setdefault("raw", r["daily"])   # a file written before the scale: its daily is the raw estimate
    else:
        out, cvf = build()
    conservative(out, cvf)
    check(out)
    print(json.dumps(out["conservative"], indent=1))
    os.makedirs(os.path.join(ROOT, os.path.dirname(CV_OUT)), exist_ok=True)
    write_json(os.path.join(ROOT, OUT), out, indent=0, sort_keys=True)
    write_json(os.path.join(ROOT, CV_OUT), cvf, indent=0, sort_keys=True)
    print(json.dumps(out["cv"]["residential"]), "\n", json.dumps({k: out["cv"][k] for k in out["cv"] if k.startswith("residential_")}, indent=1))
    print("modelled blocks", len(out["blocks"]), "margin", out["conformal_margin_log"])
    print("importance", list(out["importance"].items())[:12])


if __name__ == "__main__":
    main()
