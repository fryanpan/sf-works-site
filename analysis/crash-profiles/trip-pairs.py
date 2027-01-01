#!/usr/bin/env python3
"""Every trip SF residents make in the ActivitySim run, all purposes, placed on street corners and summed to corner-to-corner pairs short enough to walk or bike: the trip list the calm routes measure weights streets by.

    python3 analysis/crash-profiles/trip-pairs.py build --run DIR [--update]   # on the VM: writes data/extract/all-trips/
    python3 analysis/crash-profiles/trip-pairs.py check                        # rerun the quality checks on the outputs
    analysis/crash-profiles/trip-pairs-vm.sh                                   # push, build twice, compare, copy back

Bryan, 2026-11-29: "Calm routes is not just about commutes. Consider all trips from all places." So this replaces the
LODES commutes (site/data/street-roles/commutes.json) as the trips the calm routes measure counts.

TRIPS  final_trips.csv of the fitted prototype_mtc_sf run (the last fitted round of scripts/asim-fit.py in sf-works,
  every household, sample rate 1; its repeat run matched it table by table): one row per trip, with its origin and
  destination TAZ (TM1's 190 SF zones), its purpose at the destination, its tour's primary purpose and its mode.
  Every trip of every mode counts: the measure asks whether the trip could go by a calm route, not how the model
  sent it. The model holds SF residents' trips inside SF only, so visitors, commuters from outside and trips leaving
  SF aren't here.

PLACES  A TAZ is about half a mile across, too coarse for a walk, so each trip end goes to a microzone (MAZ: a 2020
  census block, a school or a park, data/asim/zones/land_use_maz.csv, written by scripts/asim-zones.py in sf-works,
  the zones the run's land use was summed from) inside the trip's TAZ, drawn with a fixed seed:
    home       the household's home, drawn once per household by households (TOTHH);
    work       the person's workplace, drawn once per person by jobs (TOTEMP) in the model's work TAZ;
    school     the person's school, drawn once per person. The model picks a grade schooler's school TAZ by where
               children live (prototype_mtc's school size terms), so it is often a TAZ with no school. A grade
               schooler (5 or older) goes to a real school site serving their grade band (age 10 or under TK-5, 11
               to 13 6-8, 14 or over 9-12): one in the model's TAZ, drawn by that band's enrolment, else the
               nearest such site to the child's home [inference -- mine]. A child under 5 is at preschool or day
               care, which has no site layer, so draws a block by residents and jobs in the model's TAZ. A
               university student draws a block by health, education and recreation jobs (HEREMPN) in the
               model's TAZ, as there is no campus layer;
    other      each stop drawn on its own by PURPOSE_WEIGHT below;
  A joint tour's trips are one row for all who go, so each counts once per participant (number_of_participants);
  the model's total is its person-trips. And each trip starts where the person's previous trip on the tour ended (the tour's first trip at home, or for an
  at-work subtour at work). Each MAZ meets the street network at the nearest corner a ridden block touches, as the
  Street Roles Map attaches block groups (tools/street-roles/street-roles.py); corner numbers are streets.json's.

PAIRS  A trip whose two ends land on the same corner has no route and is dropped (counted). Each pair keeps its
  shortest route on the walking network (every block) and the biking network (every block but stairways and paths),
  and is kept when the walk is WALK_MAX_FT or less (a 30-minute walk at 270 ft a minute, Bryan's 2026-11-28 ruling,
  street-roles.py's WALK_MAX_FT) or the ride is BIKE_MAX_FT or less (8 miles: prototype_mtc's tour_mode_choice.csv
  makes bike unavailable "@od_skims.max('DISTBIKE') > 8", and trip_destination.yaml's max_bike_distance is 8). Trips
  past both are counted, not kept. lib/trip_weights.py applies each mode's window.

OUTPUT  data/extract/all-trips/pairs.csv.gz: o, d (corner), walk_ft, bike_ft (blank past the window or unreachable),
  trips, then trips by tour primary purpose (PURPOSES) and by the model's mode (MODES). meta.json: the inputs'
  SHA-256, the totals, and the checks. --update skips the build when every input's hash matches meta.json's (the
  run has no change marker of its own; its files are the marker). A second build writes the same bytes.

Checks (stop on failure, outputs left as they were): at least PAIR_FLOOR pairs; no null or out-of-range corner; trips
kept plus trips dropped (same corner, unreachable, too long) equal the model's own total (its person-trips: trip rows, a joint tour's once per participant); every
trip end placed in its own TAZ except school trips moved to a real school; every school trip's school end at a
school site; trips kept at least 80% of the model's total.

Needs numpy, pandas and scipy (the VM's ActivitySim venv has them).
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths, trip_weights  # noqa: E402
import argparse
import gzip
import hashlib
import io
import json
import os

ROOT = pathlib.Path(paths.ROOT)
STREETS = ROOT / "site/data/street-roles/streets.json"
MAZ = ROOT / "data/asim/zones/land_use_maz.csv"
OUT_DIR = ROOT / "data/extract/all-trips"
PAIRS = OUT_DIR / "pairs.csv.gz"
META = OUT_DIR / "meta.json"
SEED = 20261129
FT_PER_MILE = 5280
WALK_MAX_FT = 30 * 270
BIKE_MAX_FT = 8 * FT_PER_MILE
PAIR_FLOOR = 200_000
PURPOSES = ("work", "univ", "school", "escort", "shopping", "eatout", "othmaint", "social", "othdiscr", "atwork")
MODES = {"walk": ("WALK",), "bike": ("BIKE",),
         "transit": ("WALK_LOC", "WALK_LRF", "WALK_EXP", "WALK_HVY", "WALK_COM", "DRIVE_LOC", "DRIVE_LRF", "DRIVE_EXP",
                     "DRIVE_HVY", "DRIVE_COM"),
         "car": ("DRIVEALONEFREE", "DRIVEALONEPAY", "SHARED2FREE", "SHARED2PAY", "SHARED3FREE", "SHARED3PAY", "TAXI",
                 "TNC_SINGLE", "TNC_SHARED")}
# A stop's MAZ is drawn inside its TAZ by these land-use columns (sums), after MTC TM1's destination size terms in
# spirit: jobs for work, retail jobs for shopping and eating out, homes for visits [inference -- mine].
PURPOSE_WEIGHT = {
    "work": ("TOTEMP",), "atwork": ("TOTEMP",), "univ": ("HEREMPN",), "shopping": ("RETEMPN",), "eatout": ("RETEMPN",),
    "othmaint": ("RETEMPN", "HEREMPN", "OTHEMPN"), "social": ("HHPOP",), "othdiscr": ("HHPOP", "TOTEMP"),
    "escort": ("HHPOP", "TOTEMP", "ENR_TOTAL"), "home": ("TOTHH",), "school": ("ENR_TOTAL",),
    "preschool": ("HHPOP", "TOTEMP"),
}
FALLBACK = ("HHPOP", "TOTEMP")
BANDS = ("ENR_TK5", "ENR_6_8", "ENR_9_12")
TRIP_COLS = ["trip_id", "person_id", "household_id", "tour_id", "outbound", "trip_num", "purpose", "primary_purpose",
             "trip_mode", "origin", "destination"]


def check(ok, what, errs):
    if not ok:
        errs.append(what)


def sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def inputs(run):
    files = {"final_trips.csv": run / "final_trips.csv", "final_tours.csv": run / "final_tours.csv",
             "final_persons.csv": run / "final_persons.csv", "final_households.csv": run / "final_households.csv",
             "land_use_maz.csv": MAZ, "streets.json": STREETS}
    hashes = {k: sha(v) for k, v in files.items() if k != "streets.json"}
    return files, dict(hashes, **{"streets.json network": trip_weights.network_sha()})


def node_xy(S):
    """{corner: (lon, lat)} from streets.json's lines (each block's run goes from its a corner to its b corner),
    the median over the blocks meeting the corner, and the corners a ridden (non-stairway) block touches."""
    import numpy as np
    B, L = S["blocks"], S["lines"]
    pts = {}
    x = y = k = 0
    for i, n in enumerate(L["n"]):
        run = []
        for _ in range(n):
            x += L["d"][k]
            y += L["d"][k + 1]
            k += 2
            run.append((x / 1e5, y / 1e5))
        pts.setdefault(B["a"][i], []).append(run[0])
        pts.setdefault(B["b"][i], []).append(run[-1])
    xy = np.zeros((S["nodes"], 2))
    for nd, ps in pts.items():
        xy[nd] = np.median(np.array(ps), axis=0)
    walk = S["roles"].index("walk")
    ridden = sorted({B[e][i] for i in range(len(B["cnn"])) if B["role"][i] != walk for e in ("a", "b")})
    return xy, np.array(ridden)


def graphs(S):
    """Sparse walking and biking graphs on the corners, each edge the shortest block between its two corners."""
    import numpy as np
    from scipy.sparse import csr_matrix
    B = S["blocks"]
    walk = S["roles"].index("walk")
    out = {}
    for mode in ("walk", "bike"):
        best = {}
        for i in range(len(B["cnn"])):
            if mode == "bike" and B["role"][i] == walk:
                continue
            a, b, f = B["a"][i], B["b"][i], max(1, B["ft"][i])
            if a == b:
                continue
            for key in ((a, b), (b, a)):
                if key not in best or f < best[key]:
                    best[key] = f
        ks = sorted(best)
        r = np.array([k[0] for k in ks])
        c = np.array([k[1] for k in ks])
        w = np.array([best[k] for k in ks], dtype=float)
        out[mode] = csr_matrix((w, (r, c)), shape=(S["nodes"], S["nodes"]))
    return out


def build(run, update):
    import numpy as np
    import pandas as pd
    from scipy.sparse.csgraph import dijkstra
    from scipy.spatial import cKDTree

    files, hashes = inputs(run)
    if update and META.exists():
        old = json.load(open(META))
        if old.get("inputs") == hashes:
            print("trip-pairs: every input's hash matches meta.json; nothing to do", file=sys.stderr)
            return
    rng = np.random.default_rng(SEED)
    errs = []

    # ---- zones and corners ----
    S = json.load(open(STREETS, encoding="utf-8"))
    xy, ridden = node_xy(S)
    maz = pd.read_csv(MAZ).sort_values("MAZ").reset_index(drop=True)
    kx = np.cos(np.radians(37.76))
    tree = cKDTree(np.c_[xy[ridden, 0] * kx, xy[ridden, 1]])
    _, ix = tree.query(np.c_[maz["x"].values * kx, maz["y"].values])
    maz["node"] = ridden[ix]
    snap_ft = np.hypot((xy[maz["node"], 0] - maz["x"]) * kx, xy[maz["node"], 1] - maz["y"]) * 364000
    maz_row = {m: r for r, m in enumerate(maz["MAZ"].values)}
    maz_taz = maz["TAZ"].values
    taz_xy = maz.groupby("TAZ")[["x", "y"]].mean()

    # cumulative draw tables per (weight name, TAZ)
    tables = {}

    def table(cols, taz):
        key = (cols, taz)
        if key not in tables:
            rows = np.flatnonzero(maz_taz == taz)
            for cs in (cols, FALLBACK):
                w = maz.loc[rows, list(cs)].sum(axis=1).values.astype(float)
                if w.sum() > 0:
                    break
            else:
                w = np.ones(len(rows))
            tables[key] = (rows, np.cumsum(w) / w.sum())
        return tables[key]

    def draw(cols, tazs):
        """A MAZ row per entry of tazs, drawn by cols inside each TAZ."""
        tazs = np.asarray(tazs)
        out = np.full(len(tazs), -1, dtype=np.int64)
        u = rng.random(len(tazs))
        for t in np.unique(tazs):
            m = tazs == t
            rows, cum = table(cols, int(t))
            out[m] = rows[np.minimum(np.searchsorted(cum, u[m], side="right"), len(rows) - 1)]
        return out

    # ---- households, workers, students ----
    hh = pd.read_csv(files["final_households.csv"], usecols=["household_id", "home_zone_id"]).sort_values("household_id")
    hh["home"] = draw(PURPOSE_WEIGHT["home"], hh["home_zone_id"].values)
    per = pd.read_csv(files["final_persons.csv"], usecols=["person_id", "household_id", "age", "school_zone_id",
                                                           "workplace_zone_id", "is_university"]).sort_values("person_id")
    per["work"] = -1
    w = per["workplace_zone_id"] > 0
    per.loc[w, "work"] = draw(PURPOSE_WEIGHT["work"], per.loc[w, "workplace_zone_id"].values)
    per["school"] = -1
    st = per["school_zone_id"] > 0
    uni = st & per["is_university"].astype(bool)
    per.loc[uni, "school"] = draw(PURPOSE_WEIGHT["univ"], per.loc[uni, "school_zone_id"].values)
    pre = st & ~uni & (per["age"] < 5)   # preschool and day care: the model's school tour, not a school site
    per.loc[pre, "school"] = draw(PURPOSE_WEIGHT["preschool"], per.loc[pre, "school_zone_id"].values)
    grade = st & ~uni & ~pre
    band = np.where(per["age"] <= 10, 0, np.where(per["age"] <= 13, 1, 2))
    is_school = (maz["kind"] == "school").values
    moved = 0
    sch_rows = {b: np.flatnonzero(is_school & (maz[BANDS[b]].values > 0)) for b in range(3)}
    sch_tree = {b: cKDTree(np.c_[maz.loc[r, "x"].values * kx, maz.loc[r, "y"].values]) for b, r in sch_rows.items()}
    home_of = per[["household_id"]].merge(hh[["household_id", "home"]], on="household_id", how="left")["home"].values
    gidx = np.flatnonzero(grade.values)
    u = rng.random(len(gidx))
    school_loc = np.full(len(per), -1, dtype=np.int64)
    for k, (p, uu) in enumerate(zip(gidx, u)):
        b, t = band[p], int(per["school_zone_id"].values[p])
        rows = sch_rows[b][maz_taz[sch_rows[b]] == t]
        if len(rows):
            wts = maz.loc[rows, BANDS[b]].values.astype(float)
            school_loc[p] = rows[min(np.searchsorted(np.cumsum(wts) / wts.sum(), uu, side="right"), len(rows) - 1)]
        else:
            h = home_of[p]
            school_loc[p] = sch_rows[b][sch_tree[b].query([maz["x"].values[h] * kx, maz["y"].values[h]])[1]]
            moved += 1
    per.loc[grade, "school"] = school_loc[grade.values]
    per["grade"] = grade.values
    per = per.merge(hh[["household_id", "home"]], on="household_id", how="left")
    check(per["home"].notna().all(), "a person with no household home", errs)

    # ---- trips ----
    tr = pd.read_csv(files["final_trips.csv"], usecols=TRIP_COLS)
    model_rows = len(tr)
    tours = pd.read_csv(files["final_tours.csv"], usecols=["tour_id", "tour_category", "origin", "number_of_participants"])
    tr = tr.merge(tours.rename(columns={"origin": "tour_origin"}), on="tour_id", how="left")
    tr = tr.merge(per[["person_id", "home", "work", "school", "school_zone_id", "workplace_zone_id", "grade"]], on="person_id",
                  how="left")
    tr["outbound"] = tr["outbound"].astype(str).str.lower() == "true"
    tr = tr.sort_values(["tour_id", "outbound", "trip_num"], ascending=[True, False, True]).reset_index(drop=True)
    # a joint tour's trip is one row for all its participants: count it once per person
    wt = np.where(tr["tour_category"].values == "joint", tr["number_of_participants"].values, 1).astype(np.int64)
    model_total = int(wt.sum())
    dest = np.full(len(tr), -1, dtype=np.int64)
    pur = tr["purpose"].values
    dz = tr["destination"].values
    home, work, school = tr["home"].values, tr["work"].values, tr["school"].values
    home_ok = (pur == "home") & (maz_taz[np.maximum(home, 0)] == dz)
    dest[home_ok] = home[home_ok]
    work_ok = (pur == "work") & (work >= 0) & (tr["workplace_zone_id"].values == dz)
    dest[work_ok] = work[work_ok]
    sch_ok = np.isin(pur, ("school", "univ")) & (school >= 0) & (tr["school_zone_id"].values == dz)
    dest[sch_ok] = school[sch_ok]
    for p in sorted(set(pur)):
        m = (dest < 0) & (pur == p)
        if m.any():
            dest[m] = draw(PURPOSE_WEIGHT.get(p, FALLBACK), dz[m])
    redrawn = {"home": int(((pur == "home") & ~home_ok).sum()), "work": int(((pur == "work") & ~work_ok).sum()),
               "school": int((np.isin(pur, ("school", "univ")) & ~sch_ok).sum())}
    # origins: the previous trip's end on the tour; the tour's first trip at home, or at work for an at-work subtour
    first = np.r_[True, tr["tour_id"].values[1:] != tr["tour_id"].values[:-1]]
    orig = np.r_[-1, dest[:-1]]
    sub = tr["tour_category"].values == "atwork"
    oz = tr["origin"].values
    start = np.where(sub, work, home)
    start_ok = (start >= 0) & (maz_taz[np.maximum(start, 0)] == oz)
    orig[first & start_ok] = start[first & start_ok]
    need = first & ~start_ok
    orig[need] = draw(PURPOSE_WEIGHT["atwork"], oz[need])
    # a chained origin outside the trip's TAZ is the previous trip's moved school, or a check failure
    off_d = maz_taz[dest] != dz
    moved_end = sch_ok & off_d
    off_o = maz_taz[orig] != oz
    after_moved = ~first & np.r_[False, moved_end[:-1]]
    check(int((off_o & ~after_moved).sum()) == 0, "%d trip origins outside their TAZ that don't follow a moved school"
          % int((off_o & ~after_moved).sum()), errs)
    check(int((off_d & ~is_school[dest]).sum()) == 0, "%d trip ends outside their TAZ that aren't a moved school"
          % int((off_d & ~is_school[dest]).sum()), errs)
    gs = (pur == "school") & sch_ok & tr["grade"].values
    check(bool(is_school[dest[gs]].all()), "%d grade school trips don't end at a school site"
          % int((~is_school[dest[gs]]).sum()), errs)

    o_node = maz["node"].values[orig]
    d_node = maz["node"].values[dest]
    same = o_node == d_node
    # ---- distances on each network ----
    G = graphs(S)
    keep = ~same
    origins = np.unique(o_node[keep])
    oi = {n: k for k, n in enumerate(origins)}
    dist = {}
    for mode, lim in (("walk", WALK_MAX_FT), ("bike", BIKE_MAX_FT)):
        D = np.full(len(tr), np.inf)
        for s in range(0, len(origins), 500):
            chunk = origins[s:s + 500]
            M = dijkstra(G[mode], indices=chunk, limit=lim + 1)
            sel = keep & (o_node >= chunk[0]) & (o_node <= chunk[-1])
            rows = np.array([oi[n] - s for n in o_node[sel]])
            D[sel] = M[rows, d_node[sel]]
        dist[mode] = np.where(D <= lim, np.rint(D), np.nan)
    reach = keep & (np.isfinite(dist["walk"]) | np.isfinite(dist["bike"]))
    unreachable = keep & ~reach   # past both windows or off the network
    # ---- pairs ----
    df = pd.DataFrame({"o": o_node[reach], "d": d_node[reach], "walk_ft": dist["walk"][reach],
                       "bike_ft": dist["bike"][reach], "pp": tr["primary_purpose"].values[reach],
                       "mode": tr["trip_mode"].values[reach], "trips": wt[reach]})
    mode_of = {m: g for g, ms in MODES.items() for m in ms}
    check(set(df["mode"]) <= set(mode_of), "a trip mode outside MODES: %s" % sorted(set(df["mode"]) - set(mode_of)), errs)
    check(set(df["pp"]) <= set(PURPOSES), "a primary purpose outside PURPOSES: %s" % sorted(set(df["pp"]) - set(PURPOSES)),
          errs)
    for p in PURPOSES:
        df[p] = (df["pp"] == p) * df["trips"]
    for g in MODES:
        df["m_" + g] = df["mode"].map(mode_of).eq(g) * df["trips"]
    cols = ["trips", *PURPOSES, *("m_" + g for g in MODES)]
    agg = df.groupby(["o", "d"], sort=True).agg({"walk_ft": "first", "bike_ft": "first", **{c: "sum" for c in cols}})
    agg = agg.reset_index()
    check(len(agg) >= PAIR_FLOOR, "only %d pairs (floor %d)" % (len(agg), PAIR_FLOOR), errs)
    check(bool(agg["o"].between(0, S["nodes"] - 1).all() and agg["d"].between(0, S["nodes"] - 1).all()),
          "a corner outside streets.json's", errs)
    check(not agg[["o", "d", "trips"]].isna().any().any(), "a null key", errs)
    kept = int(agg["trips"].sum())
    dropped = {"same_corner": int(wt[same].sum()), "past_both_windows_or_unreachable": int(wt[unreachable].sum())}
    check(kept + sum(dropped.values()) == model_total, "kept %d + dropped %d != the model's %d trips"
          % (kept, sum(dropped.values()), model_total), errs)
    check(kept >= 0.8 * model_total, "kept only %d of the model's %d trips" % (kept, model_total), errs)
    if errs:
        raise SystemExit("trip-pairs: checks failed, outputs left as they were:\n  " + "\n  ".join(errs))

    buf = io.StringIO()
    out = agg[["o", "d", "walk_ft", "bike_ft", *cols]].copy()
    for c in ("walk_ft", "bike_ft"):
        out[c] = out[c].astype("Int64")
    out.to_csv(buf, index=False, lineterminator="\n")
    raw = buf.getvalue().encode()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    gz = io.BytesIO()
    with gzip.GzipFile(fileobj=gz, mode="wb", mtime=0, filename="", compresslevel=9) as f:
        f.write(raw)
    walk_in = agg["walk_ft"].notna()
    bike_in = agg["bike_ft"].notna()
    meta = {
        "about": __doc__.split("\n")[0],
        "inputs": hashes,
        "seed": SEED,
        "windows_ft": {"walk_max": WALK_MAX_FT, "bike_max": BIKE_MAX_FT},
        "model_trips": model_total,
        "model_trip_rows": model_rows,
        "model_trips_by_mode": {g: int(wt[tr["trip_mode"].map(mode_of).eq(g).values].sum()) for g in MODES},
        "kept_trips": kept,
        "dropped_trips": dropped,
        "pairs": len(agg),
        "pairs_csv_sha256": hashlib.sha256(raw).hexdigest(),
        "trips_in_walk_window": int(agg.loc[walk_in, "trips"].sum()),
        "trips_in_bike_window": int(agg.loc[bike_in, "trips"].sum()),
        "trips_by_purpose": {p: int(agg[p].sum()) for p in PURPOSES},
        "trips_by_mode": {g: int(agg["m_" + g].sum()) for g in MODES},
        "placement": {"grade_schoolers_moved_to_nearest_school": moved,
                      "grade_schoolers": int(grade.sum()), "university_students": int(uni.sum()),
                      "preschoolers": int(pre.sum()),
                      "trip_ends_redrawn": redrawn, "tour_starts_redrawn": int(need.sum()),
                      "maz_snap_ft_median": round(float(np.median(snap_ft)), 0),
                      "maz_snap_ft_p95": round(float(np.percentile(snap_ft, 95)), 0)},
        "checks": "passed",
    }
    PAIRS.write_bytes(gz.getvalue())
    from lib.stable import write_json
    write_json(str(META), meta, indent=1, sort_keys=True)
    print("trip-pairs: %d model trips, %d kept on %d pairs (walk window %d, bike window %d), dropped %s" % (
        model_total, kept, len(agg), meta["trips_in_walk_window"], meta["trips_in_bike_window"], dropped),
        file=sys.stderr)


def check_outputs(with_use=True):
    """The checks on the written files, standard library only, so the pipeline runs them on any machine: pairs.csv.gz
    against meta.json, and use.json (lib/trip_weights.py) against pairs.csv.gz and streets.json."""
    import csv
    meta = json.load(open(META))
    errs = []
    n = trips = purposes = 0
    seen = set()
    nodes = json.load(open(STREETS, encoding="utf-8"))["nodes"]
    with gzip.open(PAIRS, "rt", newline="") as f:
        for r in csv.DictReader(f):
            n += 1
            if not r["o"] or not r["d"] or not r["trips"]:
                errs.append("a null key at row %d" % n)
                break
            o, d = int(r["o"]), int(r["d"])
            if not (0 <= o < nodes and 0 <= d < nodes) or o == d or (o, d) in seen:
                errs.append("row %d: corner out of range, a loop, or a pair listed twice" % n)
                break
            seen.add((o, d))
            trips += int(r["trips"])
            purposes += sum(int(r[p]) for p in PURPOSES)
    check(n >= PAIR_FLOOR, "only %d pairs (floor %d)" % (n, PAIR_FLOOR), errs)
    check(n == meta["pairs"], "pairs.csv.gz has %d pairs, meta.json %d" % (n, meta["pairs"]), errs)
    check(trips == meta["kept_trips"], "pairs.csv.gz's trips differ from meta.json's", errs)
    check(purposes == trips, "purposes don't sum to trips", errs)
    check(meta["kept_trips"] + sum(meta["dropped_trips"].values()) == meta["model_trips"],
          "kept plus dropped differ from the model's total", errs)
    check(meta["inputs"].get("streets.json network") == trip_weights.network_sha(), "streets.json's network changed since the pairs were built: rerun "
          "analysis/crash-profiles/trip-pairs-vm.sh", errs)
    use = OUT_DIR / "use.json"
    if with_use and use.exists():
        u = json.load(open(use))
        check(u["inputs"] == {"pairs.csv.gz": sha(PAIRS), "streets.json network": trip_weights.network_sha()},
              "use.json was built from other pairs or streets: rerun trip-pairs-vm.sh weights", errs)
        for m in ("walk", "bike"):
            check(len(u["use"][m]) == len(json.load(open(STREETS))["blocks"]["cnn"]), "use.json %s length" % m, errs)
    if errs:
        raise SystemExit("trip-pairs check failed:\n  " + "\n  ".join(errs))
    print("trip-pairs check: %d pairs, %d trips, passed" % (n, trips), file=sys.stderr)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build")
    b.add_argument("--run", required=True, type=pathlib.Path, help="the ActivitySim output folder")
    b.add_argument("--update", action="store_true", help="skip when no input changed")
    sub.add_parser("check")
    a = ap.parse_args()
    if a.cmd == "build":
        build(a.run, a.update)
        check_outputs(with_use=False)   # use.json is rebuilt after this (trip_weights.py)
    else:
        check_outputs()


if __name__ == "__main__":
    os.environ.setdefault("PYTHONHASHSEED", "0")
    main()
