#!/usr/bin/env python3
"""Calm routes for all trips: today's calm share of walking and biking trip length weighted by every trip in the ActivitySim run, and the share of trips with a calm route that competes on distance with the shortest one.

    python3 analysis/crash-profiles/calm-competitive.py state   # laptop: the calm test per block and corner, and the shares
    python3 analysis/crash-profiles/calm-competitive.py run     # VM (numpy, scipy): the competitive share, DRAWS draws
    analysis/crash-profiles/calm-competitive-vm.sh               # state here, run there, copy the result back

Bryan, 2026-11-29: "Calm routes is not just about commutes. Consider all trips from all places." And: "Calm routes is
correlated with everything else. Especially if we add calm, competitive mini routes to the mix."

THE CALM TEST  lib/calm.py's CalmNetwork, built as outcomes.py builds it, with Bryan's 2026-11-29 rulings applied
  here until outcomes.py carries them (docs/decisions/street-safety.md in sf-works):
    walking   BCI stress 1 or 2, under 100 cars at the peak hour, no stressful crossing; no speed test ("Biking only").
    biking    the same plus an 85th percentile speed of 20 mph or less, as a probability where the block wasn't
              counted (calm.py's pools).
    separated a block with a Class I path or Class IV separated lane today (crash-profiles.py's separated_today():
              SFMTA's Class IV is separation by curb, posts or parked cars; a painted buffer is Class II) is calm
              for biking whatever its traffic, speed and BCI rating ("Separated bike lanes if they're high quality
              are fine regardless of traffic beside"; "Lanes with paint don't count. Flex posts do count."). Its
              corners still face the crossing test.
  A crossing is stressful as calm.py's cross_stress() says: going straight through a corner with no signal, where
  not every approach bringing traffic in faces a stop sign, and HCM's mean wait for a gap is over 10 seconds.

CALM SHARE  calm.py's low_share() with the trip weighting swapped: per-block use and turns from lib/trip_weights.py
  (every trip, each mode's window) in place of the LODES commutes. The commute figure under the same rule is printed
  beside it.

COMPETITIVE  For each trip in a mode's window, a calm route exists when the shortest route using only calm blocks,
  never going straight through a stressful crossing, is at most 25% longer or at most 1,760 ft longer than the
  shortest route on every block of that mode's network: Mekuria, Furth and Nixon's connectivity test (MTI Report
  11-19, p. 14), which the Street Roles Map uses. Routes are turn-aware (a route is a chain of blocks, and a move
  from one block to the next at a corner is barred when it goes straight across a stressful crossing). Turns onto
  the cross street aren't tested, as calm.py doesn't test them. A block whose 85th percentile wasn't counted is calm
  for biking with its pool probability, so each of DRAWS draws decides every such block at once with a fixed seed;
  the result is the mean and range over the draws. Speeds along one street move together, which independent draws
  per block ignore and which breaks long calm chains, so a second set of draws decides each street at once (one
  number per street name, a block calm when it is under the block's own probability), and the bounds take every
  uncertain block as calm (high) or none of them (low); no_speed_test drops the 20 mph test for biking altogether,
  so a counted block over 20 mph passes too. Distance stands in for time: walking and riding speeds are
  flat, so 25% longer is 25% slower [inference -- mine].

Outputs: out/all-trips/calm-state.json (state; read by run), out/all-trips/calm-competitive.json (run).
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import collections
import importlib.util
import json
import os
import time

ROOT = pathlib.Path(paths.ROOT)
HERE = pathlib.Path(__file__).resolve().parent
OUT = ROOT / "out/all-trips"
STATE = OUT / "calm-state.json"
RESULT = OUT / "calm-competitive.json"
PAIRS = ROOT / "data/extract/all-trips/pairs.csv.gz"
DRAWS = 20
SEED = 20261129
DETOUR_RATIO, DETOUR_FT = 1.25, 1760
CHUNK = 128


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


# ---- state (laptop, standard library) ------------------------------------------------------------------------------

def state():
    from lib import trip_weights as TW
    from lib.stable import write_json
    OC = _load("outcomes", HERE / "outcomes.py")
    CP, SR, CALM = OC.CP, OC.SR, OC.CALM
    streets = json.load(open(OC.STREETS, encoding="utf-8"))
    commutes = json.load(open(OC.COMMUTES, encoding="utf-8"))
    inputs = json.load(open(OC.INPUTS, encoding="utf-8"))
    B = streets["blocks"]
    n = len(B["cnn"])
    roles = [SR.ROLES[r] for r in B["role"]]
    walk_role = [r == "walk" for r in roles]
    walk_stress = [SR.walk_stress(roles[i], {"s": B["mph"][i], "l": B["lanes"][i], "d": B["dir"][i], "p": B["plan"][i],
                                             "m": B["muni"][i]}, False) for i in range(n)]
    traffic = CP.traffic_tests()
    lay = json.load(open(CP.TRAFFIC_LAYER))
    layer = {}
    for r in lay["blocks"]:
        if r.get("peak") is not None:
            layer[r["cnn"]] = r["peak"]
        elif r.get("daily"):
            layer[r["cnn"]] = r["daily"] * lay["k"]
    xv = CALM.crossing_volumes(B, traffic, layer)
    sep = CP.separated_today()
    bike_over, walk_over = CP.calm_cut(), CP.calm_cut(bikes=False)
    all_inputs = TW.with_turns(inputs)
    trips = TW.use()
    nets = {
        # main's rule: separated lanes held to every test, walking with the speed test
        "main": CALM.CalmNetwork(B, B["today"], walk_stress, walk_role, (walk_over, walk_over), sep, inputs, xv,
                                 low=SR.LOW),
        # tonight's rule (patched here): separated lanes off the volume line for bikes
        "rule": CALM.CalmNetwork(B, B["today"], walk_stress, walk_role, (bike_over, walk_over), sep, inputs, xv,
                                 low=SR.LOW, sep_exempt=True),
    }
    nets_all = {k: CALM.CalmNetwork(B, B["today"], walk_stress, walk_role, c_over, sep, all_inputs, xv, low=SR.LOW,
                                    sep_exempt=k == "rule")
                for k, c_over in (("main", (walk_over, walk_over)), ("rule", (bike_over, walk_over)))}

    def rule_weights(C, mode):
        if mode == "walk":
            return C.weights("walk", speed=False)
        w = C.weights("bike")
        return [1.0 if C.sep[i] and not C.walk_role[i] and C.bk_raw[i] is not None else w[i] for i in range(n)]

    def main_weights(C, mode):
        return C.weights(mode)

    shares = {}
    for rule, wf in (("main", main_weights), ("rule", rule_weights)):
        for basis, C, use in (("commutes", nets[rule], commutes["use"]), ("all_trips", nets_all[rule], trips)):
            shares.setdefault(rule, {})[basis] = {
                m: round(100 * CALM.low_share(B, use[m], wf(C, m), C.hits(m, C.turns(m), {})), 2) for m in ("bike", "walk")}
    C = nets_all["rule"]
    w = {m: rule_weights(C, m) for m in ("bike", "walk")}
    # straight-through moves across a stressful crossing, every one on the network (not only those trips use)
    bad = {}
    for mode in ("bike", "walk"):
        out = []
        for p in sorted(C.at):
            here = C.at[p]
            for j in here:
                for i in here:
                    if i == j or B["name"][i] != B["name"][j] or not B["name"][j]:
                        continue
                    groups = collections.defaultdict(list)
                    for k in here:
                        if k not in (i, j) and B["name"][k] != B["name"][j]:
                            groups[B["name"][k]].append(k)
                    if any(C.cross_stress(mode, j, p, tuple(g), {}) > 0 for _, g in sorted(groups.items())):
                        out.append([j, p, i])
        bad[mode] = out
    sep_hi = sum(1 for i in range(n) if C.sep[i] and not walk_role[i] and (C.bk[i] is None or C.bk[i] > SR.LOW))
    out = {
        "about": __doc__.split("\n")[0],
        "shares_pct": shares,
        "shares_note": "main: lib/calm.py as merged (separated lanes held to every test, walking with the 20 mph test);"
                       " rule: Bryan's 2026-11-29 rulings (walking without the speed test; Class I and IV separated "
                       "blocks calm for biking whatever traffic, speed and BCI). Crossings count in both.",
        "trips": {m: trips[m + "_trips"] for m in ("bike", "walk")},
        "commuters": {m: commutes["use"][m + "_commuters"] for m in ("bike", "walk")},
        "separated_blocks": sum(1 for i in range(n) if C.sep[i] and not walk_role[i]),
        "separated_blocks_bci_over_2": sep_hi,
        "calm_p": {m: [round(x, 4) for x in w[m]] for m in ("bike", "walk")},
        "calm_p_bike_no_speed": [1.0 if C.sep[i] and not walk_role[i] and C.bk_raw[i] is not None else x
                                 for i, x in enumerate(C.weights("bike", speed=False))],
        "bad_moves": bad,
    }
    OUT.mkdir(parents=True, exist_ok=True)
    write_json(str(STATE), out, separators=(",", ":"), sort_keys=True)
    print(json.dumps({"shares_pct": shares, "trips": out["trips"], "commuters": out["commuters"],
                      "bad_moves": {m: len(v) for m, v in bad.items()}, "separated_blocks": out["separated_blocks"],
                      "separated_blocks_bci_over_2": sep_hi}, indent=1))


# ---- run (VM: numpy, scipy) ---------------------------------------------------------------------------------------

_G = {}


def _edges(S, mode, badset):
    """Turn-aware graph: corners as sources (0..nn-1), then a vertex per block direction (nn + 2i: a to b, arriving
    at b; nn + 2i + 1: b to a, arriving at a). Returns the edge arrays and each edge's block (the one it enters)."""
    import numpy as np
    B = S["blocks"]
    nn, nb = S["nodes"], len(B["cnn"])
    walk = S["roles"].index("walk")
    on = [not (mode == "bike" and B["role"][i] == walk) and B["a"][i] != B["b"][i] for i in range(nb)]
    leave = collections.defaultdict(list)   # corner -> [(vertex, block)] leaving it
    for i in range(nb):
        if on[i]:
            leave[B["a"][i]].append((nn + 2 * i, i))
            leave[B["b"][i]].append((nn + 2 * i + 1, i))
    src, dst, cost, blk = [], [], [], []
    for u, outs in leave.items():
        for v, i in outs:
            src.append(u); dst.append(v); cost.append(max(1, B["ft"][i])); blk.append(i)
    arrive = np.zeros(nn + 2 * nb, dtype=np.int64) - 1
    for i in range(nb):
        if not on[i]:
            continue
        for v, p in ((nn + 2 * i, B["b"][i]), (nn + 2 * i + 1, B["a"][i])):
            arrive[v] = p
            for w, k in leave[p]:
                if k == i or (i, p, k) in badset:
                    continue
                src.append(v); dst.append(w); cost.append(max(1, B["ft"][k])); blk.append(k)
    return (np.array(src), np.array(dst), np.array(cost, dtype=float), np.array(blk)), arrive


def _chunk(args):
    import numpy as np
    from scipy.sparse.csgraph import dijkstra
    key, origins, groups = args
    G, cols, starts, corners, lim = _G[key]
    D = dijkstra(G, indices=origins, limit=lim)
    Dn = np.minimum.reduceat(D[:, cols], starts, axis=1)   # each corner: its nearest arriving block direction
    out = []
    for r in range(len(origins)):
        d_idx, L, t = groups[r]
        cd = Dn[r, d_idx]
        ok = cd <= np.maximum(DETOUR_RATIO * L, L + DETOUR_FT) + 1e-6
        out.append(float((t * ok).sum()))
    return sum(out)


def run():
    import multiprocessing as mp
    import numpy as np
    import pandas as pd
    from scipy.sparse import csr_matrix
    from lib import trip_weights as TW
    from lib.stable import write_json
    st = json.load(open(STATE))
    S = json.load(open(TW.STREETS, encoding="utf-8"))
    nn = S["nodes"]
    df = pd.read_csv(PAIRS)
    rng = np.random.default_rng(SEED)
    result = {"about": __doc__.split("\n")[0], "draws": DRAWS, "seed": SEED, "rule": "Mekuria: calm route at most "
              "25% or 1,760 ft longer than the shortest", "modes": {}}
    for mode in ("walk", "bike"):
        t0 = time.time()
        lo, hi = TW.WINDOWS[mode]
        col = mode + "_ft"
        sel = df[df[col].notna() & (df[col] >= lo) & (df[col] <= hi)]
        total = float(sel["trips"].sum())
        (src, dst, cost, blk), arrive = _edges(S, mode, {tuple(x) for x in st["bad_moves"][mode]})
        order = np.argsort(arrive, kind="stable")
        order = order[arrive[order] >= 0]
        corners, starts = np.unique(arrive[order], return_index=True)
        cix = np.full(nn, -1)
        cix[corners] = np.arange(len(corners))
        groups = {}
        for o, g in sel.groupby("o", sort=True):
            d_idx = cix[g["d"].values]
            groups[o] = (np.where(d_idx >= 0, d_idx, 0), g[col].values.astype(float),
                         np.where(d_idx >= 0, g["trips"].values, 0).astype(float))
        origins = sorted(groups)
        p = np.array(st["calm_p"][mode])
        lim = max(DETOUR_RATIO * hi, hi + DETOUR_FT) + 1
        uncertain = int(((p > 0) & (p < 1)).sum())
        names = S["blocks"]["name"]
        street = np.unique(np.array([x or "#%d" % i for i, x in enumerate(names)]), return_inverse=True)[1]

        def share(calm, key):
            m = calm[blk]
            G = csr_matrix((cost[m], (src[m], dst[m])), shape=(nn + 2 * len(p),) * 2)
            _G[key] = (G, order, starts, corners, lim)
            tasks = [(key, origins[s:s + CHUNK], [groups[o] for o in origins[s:s + CHUNK]])
                     for s in range(0, len(origins), CHUNK)]
            with mp.get_context("fork").Pool(int(os.environ.get("NPROC", os.cpu_count() or 1))) as pool:
                x = sum(pool.map(_chunk, tasks)) / total
            del _G[key]
            print("%s %s: %.4f" % (mode, key[1:], x), file=sys.stderr)
            return x

        def summary(xs):
            return {"mean": round(100 * float(np.mean(xs)), 2), "min": round(100 * min(xs), 2),
                    "max": round(100 * max(xs), 2), "draws": [round(100 * x, 3) for x in xs]}

        sure = p >= 1
        if uncertain:
            blocks = [share(rng.random(len(p)) < p, (mode, "block", k)) for k in range(DRAWS)]
            streets = [share(rng.random(street.max() + 1)[street] < p, (mode, "street", k)) for k in range(DRAWS)]
            bounds = {"low": round(100 * share(sure, (mode, "low")), 2),
                      "high": round(100 * share(p > 0, (mode, "high")), 2),
                      "no_speed_test": round(100 * share(np.array(st["calm_p_bike_no_speed"]) > 0,
                                                         (mode, "no_speed")), 2)}
        else:
            blocks = streets = [share(sure, (mode, "exact"))]
            bounds = {"low": round(100 * blocks[0], 2), "high": round(100 * blocks[0], 2)}
        result["modes"][mode] = {
            "trips": int(total), "pairs": len(sel), "window_ft": [lo, hi],
            "competitive_pct": summary(blocks),
            "competitive_pct_street_draws": summary(streets),
            "competitive_pct_bounds": bounds,
            "blocks_with_uncertain_speed": uncertain,
            "bad_moves": len(st["bad_moves"][mode]),
        }
        print("%s: %d trips, %.0f s" % (mode, total, time.time() - t0), file=sys.stderr)
    result["shares_pct"] = st["shares_pct"]
    write_json(str(RESULT), result, indent=1, sort_keys=True)
    print(json.dumps(result["modes"], indent=1))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("cmd", choices=("state", "run"))
    a = ap.parse_args()
    state() if a.cmd == "state" else run()
