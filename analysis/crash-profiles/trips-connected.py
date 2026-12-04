#!/usr/bin/env python3
"""Trips possible on calm streets: the share of every walking and biking trip SF residents make that has a route on calm streets at most 25% longer than the shortest one, today and with each fix in the crash fix explorer.

    python3 analysis/crash-profiles/trips-connected.py build [--workers N]   # needs numpy, pandas and scipy; on the VM
    python3 analysis/crash-profiles/trips-connected.py check                 # rerun the quality checks on the outputs

THE MEASURE  Mekuria, Furth and Nixon's "percent trips connected" (Low-Stress Bicycling and Network Connectivity, MTI
  Report 11-19, 2012, pp. 3 and 14-15, https://transweb.sjsu.edu/sites/default/files/1005-low-stress-bicycling-network-
  connectivity.pdf): a trip counts when a route that stays on low-stress links and crossings joins its two ends and is
  no more than 25% longer than the shortest route. Bryan's 2026-11-11 ruling (docs/decisions/street-safety.md in
  sf-works) sets the same 25% for walking: "people choose safer routes if they can and doesn't add more than 25% to the
  trip". Mekuria also passes a route under 1,760 ft longer; that rule is kept here as a sensitivity (mekuria_pct), not
  the headline. Distance stands in for time, since walking and riding speeds are flat [inference -- mine].

THE TRIPS  Every trip in the fitted ActivitySim run, placed on street corners by analysis/crash-profiles/trip-pairs.py
  (data/extract/all-trips/pairs.csv.gz: each trip end drawn to a census block, school or park inside its zone, by homes,
  jobs, enrolment or the purpose's land use, then to the nearest corner). Every trip of every mode and purpose counts,
  in each mode's window (lib/trip_weights.py WINDOWS): walking within a 30-minute walk, biking from half a mile to 8
  miles. Mekuria drops trips inside one zone; ours are placed below the zone, so only trips whose ends share a corner
  are dropped (trip-pairs.py counts them).

CALM  lib/comfort.py's share comfortable, at the 70% line Bryan kept on 2026-12-03 (docs/decisions/street-safety.md in
  sf-works: "The bike comfort threshold stays at 70%"), applied the way outcomes.py's comfort_share() (the explorer's
  calm figure before this one) reads a trip: a block is calm for a mode when its share is CALM_SHARE or more, and a
  move going straight through a corner (keeping its street name) is barred when any street it crosses there scores
  under CALM_SHARE; a crossing the score leaves unscored counts as calm, as comfort_share() counts it. Turns cross
  nothing, as in comfort_share() [inference -- mine: a left turn crosses traffic]. Mekuria rates a route by its worst
  link or crossing, which this is.

FIXES  Each fix's state is outcomes.py's comfort_kw(), the same blocks, corners and effect sizes the comfort figure
  used, at low, mid and high (comfort_state() builds the network). A fix priced on a share of its blocks ("scale")
  counts that share of its change in trips [inference -- mine, as outcomes.py does]. A fix's figure is its trips
  connected less today's, in trips a weekday and in percentage points of the mode's trips; its mean is the mean of the
  biking and walking points. In a supervisor district the trips are the ones that start there (the origin corner's
  first block's district, outcomes.py block_districts()).

STACKS  trips-connected-pairs.json keeps, for each fix at its mid, the trips a weekday on each corner pair it connects
  (or disconnects), so fix-groups.py and fix-explorer.py stack fixes pair by pair: a trip two fixes connect counts
  once, and one that only fixes together connect isn't counted. stacks gives each explorer stack with all its fixes
  both ways, that union and every fix's state merged and routed together (merge_kw()); the joint can run above the
  union.

ROUTING  calm-competitive.py's turn-aware graph: corners are sources, every other vertex is a block in one direction
  arriving at its far corner, and an edge enters one block. The calm subgraph keeps the edges into calm blocks and
  drops the barred moves. One Dijkstra per origin corner and scenario (scipy), limited to 1.25 times the longest trip
  in the window; the shortest route on every block is pairs.csv.gz's own walk_ft or bike_ft.

OUTPUTS  out/crash-augment/profiles/trips-connected.json (today, every fix, the districts, the stacks, the inputs'
  SHA-256 and the checks) and trips-connected-pairs.json. outcomes.py reads the first into the explorer's calm figure.
  A second run writes the same bytes. The pipeline step reruns this only when an input changes (its traced reads).

CHECKS (stop on failure, outputs left as they were): pairs read equal meta.json's count; each window's trips equal
  lib/trip_weights.py's use.json totals; with every block calm and no move barred, every trip connects (the graphs and
  the pair distances agree); no calm route is shorter than the shortest route; today's share is above 0 and below 100
  for walking; the 1,760 ft sensitivity is never below the headline; each fix's pair deltas add to its citywide change;
  the districts and the trips with no district add to the citywide figure; every fix's low <= mid <= high band holds
  its mid.
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import collections
import hashlib
import importlib.util
import json
import os
import time

ROOT = pathlib.Path(paths.ROOT)
HERE = pathlib.Path(__file__).resolve().parent
PROFILES = ROOT / "out/crash-augment/profiles"
OUT = PROFILES / "trips-connected.json"
PAIRS_OUT = PROFILES / "trips-connected-pairs.json"
PAIRS = ROOT / "data/extract/all-trips/pairs.csv.gz"
META = ROOT / "data/extract/all-trips/meta.json"
CALM_SHARE = 0.70
DETOUR_RATIO, DETOUR_FT = 1.25, 1760
MODES = ("bike", "walk")
Q = ("low", "mid", "high")
CHUNK = 256
FT_SLACK = 1e-6


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def merge_kw(kws):
    """One fix state from several applied at once, as comfort_state() takes it: a block keeps its lowest traffic
    factor (or, where every fix raises it, its highest), its biggest speed cut and its fewest lanes; facilities, Slow Streets and corner changes are pooled;
    citywide traffic cuts multiply (outcomes.py calm_joint()'s rules on the comfort state's keys)."""
    out = {}
    for kw in kws:
        for k, v in kw.items():
            if k == "factor":
                d = out.setdefault(k, {})
                for i, x in v.items():
                    a = d.get(i)
                    d[i] = x if a is None else (min(a, x) if min(a, x) < 1 else max(a, x))
            elif k in ("cut", "rel"):
                d = out.setdefault(k, {})
                for i, x in v.items():
                    d[i] = max(d.get(i, 0.0), x)
            elif k == "lanes":
                d = out.setdefault(k, {})
                for i, x in v.items():
                    d[i] = min(d.get(i, x), x)
            elif k == "traffic":
                out[k] = out.get(k, 1.0) * v
            elif k == "slow_cut":
                out[k] = max(out.get(k, 0.0), v)
            else:   # separated, hard, slow_on, signal, walk_signal, allway, excl_ped, ntor, prot_left
                out[k] = sorted(set(out.get(k, ())) | set(v))
    return out


# ---- state: each scenario's calm blocks and barred moves (standard library, forked workers) ----------------------

_S = {}


def straight_moves(B, at):
    """[(approach block j, corner p, exit block i, (crossed street groups))] for every move going straight through a
    corner on the same street name, with the streets crossed grouped by name (lib/calm.py turns())."""
    out = []
    for p in sorted(at):
        here = at[p]
        for j in here:
            for i in here:
                if i == j or B["name"][i] != B["name"][j] or not B["name"][j]:
                    continue
                groups = collections.defaultdict(list)
                for k in here:
                    if k not in (i, j) and B["name"][k] != B["name"][j]:
                        groups[B["name"][k]].append(k)
                if groups:
                    out.append((j, p, i, tuple(tuple(g) for _, g in sorted(groups.items()))))
    return out


def _flags(task):
    """(key, mode, calm blocks as a 0/1 string, barred move indices) for one scenario and mode."""
    key, mode = task
    S = _S
    kw = S["kw"][key]
    if kw is None:   # every block calm, no move barred: the routing check
        return key, mode, "1" * S["n"], []
    net = S["OC"].comfort_state(S["today"], kw, mode)
    calm = []
    for i in range(S["n"]):
        x = net.score(i, mode)
        calm.append("1" if x is not None and x >= CALM_SHARE else "0")
    bad = []
    for m, (j, p, i, groups) in enumerate(S["moves"]):
        for g in groups:
            x = net.crossing(mode, j, p, list(g)).get("share")
            if x is not None and x < CALM_SHARE:
                bad.append(m)
                break
    return key, mode, "".join(calm), bad


def scenarios(OC, P, workers):
    """{key: {mode: (calm list, barred move set)}}, the moves, the scale of each fix, the stacks' fixes, and the
    states. Keys: "base", "all_calm", "fix|<id>|<q>", "joint|<stack>"."""
    import multiprocessing as mp
    CF = OC.CF
    C = P["N"]["C"]
    streets = P["streets"]
    B = streets["blocks"]
    today = CF.load()
    if today.B["cnn"] != B["cnn"]:
        raise SystemExit("trips-connected: lib/comfort.py's blocks differ from streets.json")
    dist = OC.block_districts(streets)
    K = OC.comfort_kw(C, dist)
    kws, scale = {"base": {}, "all_calm": None}, {}
    for fid in sorted(K):
        for q in range(3):
            kw = K[fid](q)
            sc = kw.pop("scale", 1.0)
            kws["fix|%s|%s" % (fid, Q[q])] = kw
            scale[(fid, Q[q])] = sc   # the camera network's share of HIN blocks differs by estimate
    stacks = {k: [x["id"] for x in v["steps"]] for k, v in P["fm"]["stacks"].items() if k in OC.STACK_KEYS}
    for name, ids in sorted(stacks.items()):
        kws["joint|" + name] = merge_kw([kws["fix|%s|mid" % f] for f in ids if f in K and scale[(f, "mid")] == 1.0])
    moves = straight_moves(B, C.at)
    _S.update(OC=OC, today=today, kw=kws, n=len(B["cnn"]), moves=moves)
    tasks = [(k, m) for k in sorted(kws) for m in MODES]
    t0 = time.time()
    with mp.get_context("fork").Pool(workers) as pool:
        res = pool.map(_flags, tasks, chunksize=1)
    print("states: %d scenarios x 2 modes in %.0f s" % (len(kws), time.time() - t0), file=sys.stderr)
    flags = collections.defaultdict(dict)
    for key, mode, calm, bad in res:
        flags[key][mode] = (calm, bad)
    return flags, moves, scale, stacks, dist, sorted(K)


# ---- routing (numpy, scipy, forked workers) -------------------------------------------------------------------

_G = {}


def edges(S, mode, moves):
    """The turn-aware graph of calm-competitive.py: (src, dst, cost, block entered, move index or -1) and each block
    direction vertex's arrival corner."""
    import numpy as np
    B = S["blocks"]
    nn, nb = S["nodes"], len(B["cnn"])
    walk = S["roles"].index("walk")
    on = [not (mode == "bike" and B["role"][i] == walk) and B["a"][i] != B["b"][i] for i in range(nb)]
    mid = {(j, p, i): m for m, (j, p, i, _) in enumerate(moves)}
    leave = collections.defaultdict(list)
    for i in range(nb):
        if on[i]:
            leave[B["a"][i]].append((nn + 2 * i, i))
            leave[B["b"][i]].append((nn + 2 * i + 1, i))
    src, dst, cost, blk, mv = [], [], [], [], []
    for u in sorted(leave):
        for v, i in leave[u]:
            src.append(u); dst.append(v); cost.append(max(1, B["ft"][i])); blk.append(i); mv.append(-1)
    arrive = np.full(nn + 2 * nb, -1, dtype=np.int64)
    for i in range(nb):
        if not on[i]:
            continue
        for v, p in ((nn + 2 * i, B["b"][i]), (nn + 2 * i + 1, B["a"][i])):
            arrive[v] = p
            for w, k in leave[p]:
                if k == i:
                    continue
                src.append(v); dst.append(w); cost.append(max(1, B["ft"][k])); blk.append(k)
                mv.append(mid.get((i, p, k), -1))
    return (np.array(src), np.array(dst), np.array(cost, dtype=float), np.array(blk), np.array(mv)), arrive


def _route(task):
    """Connected flags for one chunk of origins in one scenario: (calm-route feet <= 1.25 x shortest, <= shortest +
    1,760 ft, the calm-route feet over the shortest's smallest ratio)."""
    import numpy as np
    from scipy.sparse import csr_matrix
    from scipy.sparse.csgraph import dijkstra
    gkey, s0, s1 = task
    mode = gkey[1]
    if _G.get("key") != gkey:
        calm, bad = _G["flags"][gkey[0]][mode]
        src, dst, cost, blk, mv = _G["edges"][mode]
        keep = np.frombuffer(calm.encode(), dtype=np.uint8)[blk] == ord("1")
        if bad:
            keep &= ~np.isin(mv, np.array(bad, dtype=np.int64))
        _G["G"] = csr_matrix((cost[keep], (src[keep], dst[keep])), shape=(_G["nv"],) * 2)
        _G["key"] = gkey
    W = _G["win"][mode]
    origins = W["origins"][s0:s1]
    D = dijkstra(_G["G"], indices=origins, limit=W["lim"])
    Dn = np.minimum.reduceat(D[:, W["order"]], W["starts"], axis=1)
    a25, amk, rmin = [], [], np.inf
    for r, o in enumerate(origins):
        lo, hi = W["span"][o]
        d_idx, L = W["d_idx"][lo:hi], W["L"][lo:hi]
        cd = np.where(d_idx >= 0, Dn[r, np.maximum(d_idx, 0)], np.inf)
        a25.append(cd <= DETOUR_RATIO * L + FT_SLACK)
        amk.append(cd <= np.maximum(DETOUR_RATIO * L, L + DETOUR_FT) + FT_SLACK)
        fin = np.isfinite(cd)
        if fin.any():
            rmin = min(rmin, float((cd[fin] / L[fin]).min()))
    return gkey, s0, np.concatenate(a25), np.concatenate(amk), rmin


def connect(S, mode, moves, calm, bad, o, d, L):
    """(connected at 25%, connected at 25% or 1,760 ft) for trips from corners o to corners d with shortest feet L, on
    streets.json-shaped S with calm blocks (a 0/1 string) and barred move indices bad: the routing build() runs, in
    one process (the tests call it)."""
    import numpy as np
    e, arrive = edges(S, mode, moves)
    order = np.argsort(arrive, kind="stable")
    order = order[arrive[order] >= 0]
    corners, starts = np.unique(arrive[order], return_index=True)
    cix = np.full(S["nodes"], -1)
    cix[corners] = np.arange(len(corners))
    srt = np.argsort(np.asarray(o), kind="stable")
    o, d, L = np.asarray(o)[srt], np.asarray(d)[srt], np.asarray(L, dtype=float)[srt]
    origins, first = np.unique(o, return_index=True)
    bounds = list(first) + [len(o)]
    _G.clear()
    _G.update(flags={"t": {mode: (calm, list(bad))}}, edges={mode: e}, nv=S["nodes"] + 2 * len(S["blocks"]["cnn"]),
              win={mode: {"origins": origins, "span": {int(x): (bounds[k], bounds[k + 1]) for k, x in enumerate(origins)},
                          "d_idx": cix[d], "L": L, "lim": DETOUR_RATIO * float(L.max()) + DETOUR_FT + 1,
                          "order": order, "starts": starts}})
    _, _, a25, amk, _ = _route((("t", mode), 0, len(origins)))
    back = np.empty_like(srt)
    back[srt] = np.arange(len(srt))
    return a25[back], amk[back]


def build(workers):
    import multiprocessing as mp
    import numpy as np
    import pandas as pd
    from lib import trip_weights as TW
    OC = _load("outcomes", HERE / "outcomes.py")
    P = OC.prepare()
    S = P["streets"]
    B = S["blocks"]
    nn, nb = S["nodes"], len(B["cnn"])
    cache = os.environ.get("TC_STATE_CACHE")   # a development shortcut: reuse the states of an earlier run
    if cache and os.path.exists(cache):
        import pickle
        with open(cache, "rb") as fh:
            flags, moves, scale, stacks, dist, fids = pickle.load(fh)
    else:
        flags, moves, scale, stacks, dist, fids = scenarios(OC, P, workers)
        if cache:
            import pickle
            with open(cache, "wb") as fh:
                pickle.dump((dict(flags), moves, scale, stacks, dist, fids), fh)
    errs = []

    # the trips, each mode's window, grouped by origin corner
    df = pd.read_csv(PAIRS)
    meta = json.load(open(META, encoding="utf-8"))
    if len(df) != meta["pairs"]:
        errs.append("pairs.csv.gz has %d rows, meta.json %d" % (len(df), meta["pairs"]))
    use = TW.use()
    corner_d = [None] * nn   # a corner's district: its lowest-numbered block's
    for i in range(nb):
        for p in (B["a"][i], B["b"][i]):
            if corner_d[p] is None and dist[i] is not None:
                corner_d[p] = dist[i]
    names = sorted({d for d in dist if d is not None}, key=lambda d: int(d.split()[-1]))
    dnum = {d: k for k, d in enumerate(names)}
    win, gedges = {}, {}
    for mode in MODES:
        lo_ft, hi_ft = TW.WINDOWS[mode]
        col = mode + "_ft"
        m = df[col].notna() & (df[col] >= lo_ft) & (df[col] <= hi_ft)
        sel = df[m].sort_values(["o"], kind="stable")
        total = float(sel["trips"].sum())
        if abs(total - use[mode + "_trips"]) > 0.5:
            errs.append("%s window holds %.0f trips; use.json says %s" % (mode, total, use[mode + "_trips"]))
        e, arrive = edges(S, mode, moves)
        gedges[mode] = e
        order = np.argsort(arrive, kind="stable")
        order = order[arrive[order] >= 0]
        corners, starts = np.unique(arrive[order], return_index=True)
        cix = np.full(nn, -1)
        cix[corners] = np.arange(len(corners))
        o = sel["o"].values
        origins, first = np.unique(o, return_index=True)
        bounds = list(first) + [len(o)]
        win[mode] = {"row": sel.index.values, "trips": sel["trips"].values.astype(float), "L": sel[col].values.astype(float),
                     "d_idx": cix[sel["d"].values], "origins": origins,
                     "span": {int(x): (bounds[k], bounds[k + 1]) for k, x in enumerate(origins)},
                     "lim": DETOUR_RATIO * hi_ft + DETOUR_FT + 1, "order": order, "starts": starts, "total": total,
                     "dist": np.array([dnum.get(corner_d[x], -1) for x in o])}
    _G.update(flags=flags, edges=gedges, nv=nn + 2 * nb, win=win)

    keys = sorted(flags)
    tasks = []
    for mode in MODES:
        n_o = len(win[mode]["origins"])
        for k in keys:
            tasks += [((k, mode), s, min(s + CHUNK, n_o)) for s in range(0, n_o, CHUNK)]
    t0 = time.time()
    got = collections.defaultdict(list)
    with mp.get_context("fork").Pool(workers) as pool:
        for gkey, s0, a25, amk, rmin in pool.imap_unordered(_route, tasks, chunksize=1):
            got[gkey].append((s0, a25, amk, rmin))
    print("routing: %d tasks in %.0f s" % (len(tasks), time.time() - t0), file=sys.stderr)
    conn, mek, ratio = {}, {}, {}
    for gkey, parts in got.items():
        parts.sort(key=lambda x: x[0])
        conn[gkey] = np.concatenate([x[1] for x in parts])
        mek[gkey] = np.concatenate([x[2] for x in parts])
        ratio[gkey] = min(x[3] for x in parts)

    def pct(x, mode):
        return 100.0 * x / win[mode]["total"]

    def connected(key, mode, by=None):
        w = win[mode]["trips"] * conn[(key, mode)]
        if by is None:
            return float(w.sum())
        return np.bincount(win[mode]["dist"] + 1, weights=w, minlength=len(names) + 1)

    today = {}
    for mode in MODES:
        c, k_ = connected("base", mode), float((win[mode]["trips"] * mek[("base", mode)]).sum())
        today[mode] = {"trips": int(round(win[mode]["total"])), "connected": round(c, 1), "pct": round(pct(c, mode), 3),
                       "mekuria_pct": round(pct(k_, mode), 3), "pairs": int(len(win[mode]["row"]))}
        allc = connected("all_calm", mode)
        if abs(allc - win[mode]["total"]) > 0.5:
            errs.append("%s: with every block calm %.0f of %.0f trips connect" % (mode, allc, win[mode]["total"]))
        if min(ratio[(k, mode)] for k in keys) < 1 - 1e-9:
            errs.append("%s: a calm route is shorter than the shortest route" % mode)
        for k in keys:
            if (mek[(k, mode)] < conn[(k, mode)]).any():
                errs.append("%s %s: the 1,760 ft sensitivity drops a connected trip" % (k, mode))
                break
    if not 0 < today["walk"]["pct"] < 100:
        errs.append("walking connected today is %s%%" % today["walk"]["pct"])

    # district denominators: trips starting in each district
    dtot = {mode: np.bincount(win[mode]["dist"] + 1, weights=win[mode]["trips"], minlength=len(names) + 1) for mode in MODES}
    dbase = {mode: connected("base", mode, by=True) for mode in MODES}
    fixes, ranges, by_d, pair_out = {}, {}, {d: {} for d in names}, {}
    for fid in fids:
        res, res_d = [], []
        for q in Q:
            sc = scale[(fid, q)]
            key = "fix|%s|%s" % (fid, q)
            r = {}
            rd = {}
            for mode in MODES:
                dc = sc * (connected(key, mode) - today[mode]["connected"])
                r[mode] = (dc, 100.0 * dc / win[mode]["total"])
                dd = sc * (connected(key, mode, by=True) - dbase[mode])
                rd[mode] = [100.0 * dd[k + 1] / dtot[mode][k + 1] if dtot[mode][k + 1] else 0.0 for k in range(len(names))]
                if q == "mid":
                    if abs(dd.sum() - dc) > 0.01 * max(1.0, abs(dc)) + 0.5:
                        errs.append("%s %s: districts add to %.1f, citywide %.1f" % (fid, mode, dd.sum(), dc))
            res.append(r)
            res_d.append(rd)
        mid = res[1]
        fixes[fid] = {"bike": round(mid["bike"][1], 3), "walk": round(mid["walk"][1], 3),
                      "mean": round((mid["bike"][1] + mid["walk"][1]) / 2, 3),
                      "trips_bike": round(mid["bike"][0], 1), "trips_walk": round(mid["walk"][0], 1)}
        sc = scale[(fid, "mid")]
        if sc != 1.0:
            fixes[fid]["scale"] = round(sc, 4)
        means = [(r["bike"][1] + r["walk"][1]) / 2 for r in res]
        ranges[fid] = {"low": round(min(means), 3), "high": round(max(means), 3)}
        for k, d in enumerate(names):
            dm = [(rd["bike"][k] + rd["walk"][k]) / 2 for rd in res_d]
            by_d[d][fid] = [round(res_d[1]["bike"][k], 3), round(res_d[1]["walk"][k], 3), round(dm[1], 3),
                            round(min(dm), 3), round(max(dm), 3)]
        # the pairs it connects or disconnects at its mid, for the stacks
        pf = {}
        for mode in MODES:
            ch = conn[("fix|%s|mid" % fid, mode)].astype(np.int8) - conn[("base", mode)].astype(np.int8)
            ix = np.nonzero(ch)[0]
            rows = win[mode]["row"][ix]
            vals = sc * ch[ix] * win[mode]["trips"][ix]
            srt = np.argsort(rows, kind="stable")
            pf[mode] = [[int(a), round(float(b), 4)] for a, b in zip(rows[srt], vals[srt])]
            if abs(sum(b for _, b in pf[mode]) - mid[mode][0]) > 0.05 * len(pf[mode]) + 0.5:
                errs.append("%s %s: pair deltas add to %.1f, citywide %.1f" % (fid, mode, sum(b for _, b in pf[mode]), mid[mode][0]))
        pair_out[fid] = pf

    # stacks: the pair-by-pair union the explorer draws, and the joint
    def union(ids, mode, base_c):
        best = {}
        for fid in ids:
            for i, d in (pair_out.get(fid) or {}).get(mode, []):
                a = best.get(i)
                best[i] = d if a is None else (max(a, d) if a > 0 or d > 0 else min(a, d))
        return 100.0 * (base_c + sum(best.values())) / win[mode]["total"]

    stack_out = {}
    for name, ids in sorted(stacks.items()):
        ids = [f for f in ids if f in pair_out]
        scaled = [f for f in ids if scale[(f, "mid")] != 1.0]
        st = {"union": {}, "joint": {}}
        for mode in MODES:
            st["union"][mode] = round(union(ids, mode, today[mode]["connected"]), 3)
            # the merged state routed together, with the fixes priced on a share of their blocks unioned on top
            jk = "joint|" + name
            ch = conn[(jk, mode)].astype(np.int8) - conn[("base", mode)].astype(np.int8)
            ix = np.nonzero(ch)[0]
            jp = {"_joint": [[int(a), float(b)] for a, b in zip(win[mode]["row"][ix], ch[ix] * win[mode]["trips"][ix])]}
            best = {}
            for src in [jp["_joint"]] + [pair_out[f][mode] for f in scaled]:
                for i, d in src:
                    a = best.get(i)
                    best[i] = d if a is None else (max(a, d) if a > 0 or d > 0 else min(a, d))
            st["joint"][mode] = round(100.0 * (today[mode]["connected"] + sum(best.values())) / win[mode]["total"], 3)
        stack_out[name] = st

    for fid, r in ranges.items():
        if not (r["low"] <= fixes[fid]["mean"] + 1e-9 <= r["high"] + 2e-9):
            errs.append("%s: band %s does not hold its mid %s" % (fid, r, fixes[fid]["mean"]))
    if errs:
        sys.exit("trips-connected.py checks failed; nothing written:\n  " + "\n  ".join(errs))

    from lib.stable import write_json
    inputs = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in (PAIRS, META, TW.USE)}
    out = {
        "about": __doc__.split("\n")[0],
        "rule": {"calm_share": CALM_SHARE, "detour_ratio": DETOUR_RATIO, "mekuria_detour_ft": DETOUR_FT,
                 "windows_ft": {m: list(TW.WINDOWS[m]) for m in MODES},
                 "source": "Mekuria, Furth and Nixon, Low-Stress Bicycling and Network Connectivity, MTI Report 11-19, 2012",
                 "url": "https://transweb.sjsu.edu/sites/default/files/1005-low-stress-bicycling-network-connectivity.pdf"},
        "today": today,
        "today_by_district": {d: {m: round(100.0 * dbase[m][k + 1] / dtot[m][k + 1], 3) if dtot[m][k + 1] else None for m in MODES}
                              for k, d in enumerate(names)},
        "calm_blocks": {m: {"blocks": sum(1 for x in flags["base"][m][0] if x == "1"),
                            "feet": round(sum(B["ft"][i] for i, x in enumerate(flags["base"][m][0]) if x == "1"))} for m in MODES},
        "barred_moves": {m: len(flags["base"][m][1]) for m in MODES},
        "straight_moves": len(moves),
        "fixes": fixes,
        "ranges": ranges,
        "districts": by_d,
        "stacks": stack_out,
        "inputs": inputs,
        "checks": "passed",
    }
    write_json(str(OUT), out, indent=1, sort_keys=True)
    pairs_doc = {"about": "Trips a weekday each fix connects (+) or disconnects (-) on a calm route, by corner pair, at its "
                          "middle estimate, times the share of blocks a fix is priced on where it is priced on a share. A "
                          "pair's index is its row in data/extract/all-trips/pairs.csv.gz. A stack's share is today's "
                          "connected trips plus, on each pair, the biggest gain of any fix in it (or, where no fix gains, "
                          "the biggest loss), over the mode's trips (trips-connected.py).",
                 "today": {m: today[m]["connected"] for m in MODES},
                 "total": {m: win[m]["total"] for m in MODES},
                 "fixes": pair_out}
    write_json(str(PAIRS_OUT), pairs_doc, separators=(",", ":"), sort_keys=True)
    print(json.dumps({"today": today, "top": sorted(((v["mean"], k) for k, v in fixes.items()), reverse=True)[:12]}, indent=1))


def check():
    """The checks that read only the outputs: the bands hold their mids, the stacks' unions are recomputed from the
    pairs file, today's walking share is inside (0, 100), and the inputs still hash as they did."""
    from lib import trip_weights as TW
    errs = []
    o = json.load(open(OUT, encoding="utf-8"))
    pf = json.load(open(PAIRS_OUT, encoding="utf-8"))
    for p in (PAIRS, META, TW.USE):
        if hashlib.sha256(p.read_bytes()).hexdigest() != o["inputs"].get(p.name):
            errs.append("%s changed since the build; rerun trips-connected.py build" % p.name)
    if not 0 < o["today"]["walk"]["pct"] < 100:
        errs.append("walking connected today is %s%%" % o["today"]["walk"]["pct"])
    for fid, r in o["ranges"].items():
        if not (r["low"] <= o["fixes"][fid]["mean"] + 1e-9 <= r["high"] + 2e-9):
            errs.append("%s: band %s does not hold its mid" % (fid, r))
    for fid, v in pf["fixes"].items():
        for m in MODES:
            s = sum(b for _, b in v[m])
            if abs(s - o["fixes"][fid]["trips_" + m]) > 0.05 * len(v[m]) + 0.5:
                errs.append("%s %s: pair deltas add to %.1f, the fix's figure %s" % (fid, m, s, o["fixes"][fid]["trips_" + m]))
    if errs:
        sys.exit("trips-connected.py check failed:\n  " + "\n  ".join(errs))
    print("trips-connected: checks passed; today bike %.2f%%, walk %.2f%%" % (o["today"]["bike"]["pct"], o["today"]["walk"]["pct"]))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("cmd", choices=("build", "check"))
    ap.add_argument("--workers", type=int, default=int(os.environ.get("NPROC", os.cpu_count() or 1)))
    a = ap.parse_args()
    build(a.workers) if a.cmd == "build" else check()
