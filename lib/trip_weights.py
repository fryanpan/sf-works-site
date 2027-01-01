"""Per-block walking and biking use from every trip in the ActivitySim run (data/extract/all-trips/pairs.csv.gz), in the shape commutes.json's "use" gives, so the calm routes measure can weight streets by all trips.

    from lib import trip_weights
    trip_weights.use()                  # {"bike": [trips per block], "walk": [...], "bike_trips": n, "walk_trips": n}
    trip_weights.with_turns(inputs)     # calm-inputs.json with each mode's turns taken from all trips
    python3 lib/trip_weights.py build [--update]   # on the VM (numpy and scipy): writes data/extract/all-trips/use.json

Bryan, 2026-11-29: "Calm routes is not just about commutes. Consider all trips from all places." lib/calm.py takes
a per-block use list and calm-inputs.json's turns; today both come from the LODES commutes. Swapping
commutes.json's use for use() here, and calm-inputs.json for with_turns(calm-inputs.json), weights the same
measure by all trips; nothing else in the measure changes.

WINDOWS  A trip counts for walking when its shortest walk is WALK_MAX_FT or less (a 30-minute walk at 270 ft a
  minute, Bryan's 2026-11-28 ruling), on every block, stairways and paths included. It counts for biking when its
  shortest ride, on every block but stairways and paths, is BIKE_MIN_FT to BIKE_MAX_FT: the floor is Mekuria, Furth
  and Nixon's half mile (MTI Report 11-19, p. 3), the one the Street Roles Map keeps, since under it the 1,760 ft
  detour allowance passes every trip; the ceiling is the model's own 8 miles (prototype_mtc's tour mode choice
  makes bike unavailable past DISTBIKE 8). Every trip of every purpose and model mode counts in each window it
  falls in, as the commute measure counts every commute.

ROUTES  Each trip takes its shortest route on its mode's network, the same graph trip-pairs.py measured (each edge
  the shortest block between its two corners). Use is trips along each block; a turn is (block in, corner, block
  out, trips), the form calm-inputs.json's modes.<mode>.turns has. Check (stops on failure): trips times route feet
  equals use times block feet, for each mode. A second build writes the same bytes; --update skips the build when
  pairs.csv.gz and streets.json are unchanged.
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import copy
import hashlib
import json
import os

ROOT = pathlib.Path(paths.ROOT)
STREETS = ROOT / "site/data/street-roles/streets.json"
PAIRS = ROOT / "data/extract/all-trips/pairs.csv.gz"
USE = ROOT / "data/extract/all-trips/use.json"
MILE = 5280
WALK_MAX_FT = 30 * 270
BIKE_MIN_FT, BIKE_MAX_FT = MILE // 2, 8 * MILE
WINDOWS = {"walk": (0, WALK_MAX_FT), "bike": (BIKE_MIN_FT, BIKE_MAX_FT)}
CHUNK = 256


def load(path=USE):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def use(path=USE):
    """{"bike": [...], "walk": [...], ...}: per-block trips, as commutes.json's "use"."""
    return load(path)["use"]


def with_turns(inputs, path=USE):
    """calm-inputs.json (a dict) with modes.<mode>.turns from all trips; the input is left alone."""
    out = copy.copy(inputs)
    out["modes"] = {m: dict(v, turns=load(path)["turns"][m]) for m, v in inputs["modes"].items()}
    return out


def _sha(p):
    return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()


def network_sha(path=STREETS):
    """A hash of the part of streets.json the all-trip pairs and weights read: the corners, each block's ends, feet and
    line, and which blocks are stairways or paths. A street moving between through, local and bike leaves it alone, so
    it doesn't ask for a rebuild that would give the same file."""
    with open(path, encoding="utf-8") as f:
        S = json.load(f)
    B, walk = S["blocks"], S["roles"].index("walk")
    part = [S["nodes"], B["cnn"], B["a"], B["b"], B["ft"], [int(r == walk) for r in B["role"]], S["lines"]]
    return hashlib.sha256(json.dumps(part, separators=(",", ":"), sort_keys=True).encode()).hexdigest()


def graph(S, mode):
    """(csr graph on corners, {(a, b): block}) with each edge the shortest block between its corners (lowest index on
    a tie)."""
    import numpy as np
    from scipy.sparse import csr_matrix
    B = S["blocks"]
    walk = S["roles"].index("walk")
    best = {}
    for i in range(len(B["cnn"])):
        if mode == "bike" and B["role"][i] == walk:
            continue
        a, b, f = B["a"][i], B["b"][i], max(1, B["ft"][i])
        if a == b:
            continue
        for k in ((a, b), (b, a)):
            if k not in best or f < best[k][0]:
                best[k] = (f, i)
    ks = sorted(best)
    G = csr_matrix((np.array([best[k][0] for k in ks], dtype=float), (np.array([k[0] for k in ks]),
                                                                        np.array([k[1] for k in ks]))),
                   shape=(S["nodes"], S["nodes"]))
    return G, {k: v[1] for k, v in best.items()}


def _tree_loads(pred, load):
    """Subtree sums of load on a shortest-path tree given by pred (scipy's -9999 for none), by depth levels."""
    import numpy as np
    n = len(pred)
    self_ = np.arange(n)
    has = pred >= 0
    depth = has.astype(np.int64)
    anc = np.where(has, pred, self_)
    while True:   # pointer doubling: depth[u] becomes the edges from u to its root
        nxt = anc[anc]
        if (nxt == anc).all():
            break
        depth = depth + depth[anc]
        anc = nxt
    depth = depth + np.where(anc != self_, depth[anc], 0)
    tot = load.astype(float).copy()
    order = np.argsort(-depth, kind="stable")
    d_sorted = depth[order]
    cuts = np.flatnonzero(np.diff(d_sorted)) + 1
    for lvl in np.split(order, cuts):
        if depth[lvl[0]] == 0:
            break
        np.add.at(tot, pred[lvl], tot[lvl])
    return tot


def _route_chunk(args):
    """Use and turn trips for a chunk of origins (a worker's share)."""
    import numpy as np
    from scipy.sparse.csgraph import dijkstra
    mode, origins, dests = args
    G, blk, nb, nn, lim = _W[mode]
    D, P = dijkstra(G, indices=origins, limit=lim + 1, return_predecessors=True)
    use = np.zeros(nb)
    keys, vals = [], []
    mass = 0.0
    for r, o in enumerate(origins):
        pred = P[r]
        load = np.zeros(nn)
        ds, ns = dests[r]
        np.add.at(load, ds, ns)
        mass += float((D[r, ds] * ns).sum())
        tot = _tree_loads(pred, load)
        u = np.flatnonzero((tot > 0) & (pred >= 0))
        p = pred[u]
        bi = blk[p, u].astype(np.int64)
        np.add.at(use, bi, tot[u])
        t = p != o
        if t.any():
            uu, pp = u[t], p[t]
            j = blk[pred[pp], pp].astype(np.int64)
            keys.append((j * nb + bi[t]) * nn + pp)
            vals.append(tot[uu])
    if keys:
        k = np.concatenate(keys)
        v = np.concatenate(vals)
        uk, inv = np.unique(k, return_inverse=True)
        tv = np.bincount(inv, weights=v)
    else:
        uk, tv = np.zeros(0, dtype=np.int64), np.zeros(0)
    return use, uk, tv, mass


_W = {}


def build(update=False):
    import multiprocessing as mp
    import numpy as np
    import pandas as pd
    from scipy.sparse import csr_matrix
    from lib.stable import write_json

    hashes = {"pairs.csv.gz": _sha(PAIRS), "streets.json network": network_sha()}
    if update and USE.exists() and load().get("inputs") == hashes:
        print("trip_weights: inputs unchanged; nothing to do", file=sys.stderr)
        return
    S = json.load(open(STREETS, encoding="utf-8"))
    B = S["blocks"]
    nb, nn = len(B["cnn"]), S["nodes"]
    df = pd.read_csv(PAIRS)
    out = {"about": __doc__.split("\n")[0], "inputs": hashes, "windows_ft": {m: list(w) for m, w in WINDOWS.items()},
           "use": {}, "turns": {}}
    errs = []
    for mode in ("walk", "bike"):
        lo, hi = WINDOWS[mode]
        col = mode + "_ft"
        sel = df[df[col].notna() & (df[col] >= lo) & (df[col] <= hi)]
        G, emap = graph(S, mode)
        blk = csr_matrix((np.array(list(emap.values())) + 1, (np.array([k[0] for k in emap]),
                                                                np.array([k[1] for k in emap]))), shape=(nn, nn))
        blk = blk.toarray().astype(np.int32) - 1   # nn x nn dense: about 330 MB at 9,100 corners
        _W[mode] = (G, blk, nb, nn, hi)
        groups = {o: (g["d"].values, g["trips"].values.astype(float)) for o, g in sel.groupby("o", sort=True)}
        origins = sorted(groups)
        tasks = [(mode, origins[s:s + CHUNK], [groups[o] for o in origins[s:s + CHUNK]])
                 for s in range(0, len(origins), CHUNK)]
        ctx = mp.get_context("fork")
        with ctx.Pool(int(os.environ.get("NPROC", os.cpu_count() or 1))) as pool:
            res = pool.map(_route_chunk, tasks)
        use_m = np.sum([r[0] for r in res], axis=0)
        mass = sum(r[3] for r in res)
        k = np.concatenate([r[1] for r in res])
        v = np.concatenate([r[2] for r in res])
        uk, inv = np.unique(k, return_inverse=True)
        tv = np.bincount(inv, weights=v)
        on = float((use_m * np.maximum(1, np.array(B["ft"]))).sum())
        if abs(on - mass) > 1e-6 * max(1.0, mass):
            errs.append("%s: route mass %.0f against block use %.0f" % (mode, mass, on))
        trips = int(sel["trips"].sum())
        out["use"][mode] = [int(round(x)) for x in use_m]
        out["use"][mode + "_trips"] = trips
        p = uk % nn
        ji = uk // nn
        out["turns"][mode] = [[int(a), int(b), int(c), int(round(n))] for a, b, c, n in
                              zip(ji // nb, p, ji % nb, tv)]
        print("trip_weights: %s %d trips from %d origins, %d turns" % (mode, trips, len(origins), len(uk)),
              file=sys.stderr)
        del _W[mode]
    out["use"]["walk_max_ft"] = WALK_MAX_FT
    if errs:
        raise SystemExit("trip_weights: checks failed, use.json left as it was:\n  " + "\n  ".join(errs))
    write_json(str(USE), out, separators=(",", ":"), sort_keys=True)


if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("cmd", choices=("build",))
    ap.add_argument("--update", action="store_true")
    a = ap.parse_args()
    build(a.update)
