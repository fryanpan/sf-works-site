#!/usr/bin/env python3
"""Inputs for the crash fix explorer's calm routes measure (lib/calm.py, outcomes.py): the turns walking and biking
commutes make at each corner, each corner's control, and each block's measured car speed.

    python3 analysis/crash-profiles/calm-inputs.py   # writes data/extract/calm-inputs/calm-inputs.json

Bryan, 2026-11-29: "calm means 100 cars at peak at under 20mph ... so changes that affect speed distribution are also
important." The crossing part of the measure needs to know where routes go straight across a street, so this routes
the trips again and keeps their turns.

TRIPS  The Street Roles Map's commutes (site/data/street-roles/commutes.json: SF residents who work in SF, LODES 8
  2023, by block group), on the same shortest routes tools/street-roles/street-roles.py's trip_use() takes: bike
  commutes half a mile to a 30-minute e-bike ride on every block but stairways and paths, walking commutes up to a
  30-minute walk on every block. The block use this gives must equal commutes.json's own, or the run stops.

TURNS  For every route, each corner it passes through gives (block in, corner, block out, trips): the route arrives
  on `block in` and leaves on `block out`. outcomes.py decides from these which street the route crosses.

CONTROL  Each corner's signal (DataSF ybh5-27n2, the street lane's held copy, the types SIGNAL_TYPES counts) and, for
  each block meeting it, whether traffic arriving on that block faces a stop sign (DataSF 4542-gpa3, one row per sign
  with the corner's CNN and the direction of traffic it faces; status L left out, as fix-reach.py does). A sign facing
  traffic bound in a direction within 50 degrees of the direction a car on the block travels toward the corner stops
  that approach.

SPEED  SFMTA Corridor Counts (sfmta.com/media/40635, the file tools/street-safety/hin-cut-through.py reads): a block's
  85th percentile and mean speed are the means over its count rows with a speed, in its latest count year outside March
  2020 to December 2021 (those years only when nothing else; the rule scripts/injury-exponents.py in sf-works uses),
  both directions together. A row counts for a block when its CNN is the block's and its street is the block's street
  (no cross-street placement here). On a block that is an Implemented Slow Street today, a count from before the
  year it opened, or that same year, is left out, as the calm volume rule does.

Checks (stop on failure): block use equal to commutes.json's for both modes, route trips times route feet equal to
block use times block feet, at least 1,000 blocks with a measured speed, and at least 90% of stop sign corners on the
network. Standard library only; a second run writes the same bytes.
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import collections
import csv
import heapq
import importlib.util
import json
import math
import os

ROOT = pathlib.Path(paths.ROOT)
HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "lib"))
sys.path.insert(0, str(ROOT / "pipeline" / "crash-augment" / "street"))
import sfdata  # noqa: E402
import street_sources  # noqa: E402
from street_fields import SIGNAL_TYPES  # noqa: E402
from lib.stable import write_text  # noqa: E402

STREETS = ROOT / "site/data/street-roles/streets.json"
COMMUTES = ROOT / "site/data/street-roles/commutes.json"
OUT = ROOT / "data/extract/calm-inputs/calm-inputs.json"
FACING_DEG = {"NB": 0, "NE": 45, "EB": 90, "SE": 135, "SB": 180, "SW": 225, "WB": 270, "NW": 315}
FACING_TOL = 50
COVID = ((2020, 3), (2021, 12))

_spec = importlib.util.spec_from_file_location("hct", ROOT / "tools/street-safety/hin-cut-through.py")
HCT = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(HCT)
_spec = importlib.util.spec_from_file_location("street_roles", ROOT / "tools/street-roles/street-roles.py")
HCT_SR = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(HCT_SR)
_spec = importlib.util.spec_from_file_location("cp", HERE / "crash-profiles.py")
CP = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(CP)


def check(ok, what):
    if not ok:
        raise SystemExit("calm-inputs: check failed: " + what)


def cnn(v):
    return str(v or "").split(".")[0]


def bearing(a, b):
    """Compass bearing in degrees from lon/lat a to b."""
    dx = (b[0] - a[0]) * math.cos(math.radians((a[1] + b[1]) / 2))
    dy = b[1] - a[1]
    return math.degrees(math.atan2(dx, dy)) % 360


def network(B):
    """Node CNNs and coordinates for the Street Roles node indexes, and each block's travel bearing toward each end,
    from the street lane's held 3psu-pn9h copy."""
    rows = {cnn(r.get("cnn")): r for r in street_sources.held("streets").rows}
    n_cnn, n_xy = {}, {}
    toward = {}   # (block index, node index) -> bearing of travel along the block arriving at that node
    miss = 0
    for i, c in enumerate(B["cnn"]):
        r = rows.get(c)
        g = (r or {}).get("line") or {}
        co = g.get("coordinates") or []
        if not r or len(co) < 2:
            miss += 1
            continue
        a, b = B["a"][i], B["b"][i]
        n_cnn.setdefault(a, cnn(r.get("f_node_cnn")))
        n_cnn.setdefault(b, cnn(r.get("t_node_cnn")))
        n_xy.setdefault(a, co[0])
        n_xy.setdefault(b, co[-1])
        toward[(i, b)] = bearing(co[-2], co[-1])
        toward[(i, a)] = bearing(co[1], co[0])
    check(miss < 0.01 * len(B["cnn"]), "%d of %d Street Roles blocks missing from the held centerlines" % (miss, len(B["cnn"])))
    return n_cnn, n_xy, toward


def control(B, n_cnn, toward):
    sig = {cnn(r.get("cnn")) for r in street_sources.held("signals").rows if r.get("type") in SIGNAL_TYPES}
    stops = sfdata.fetch("4542-gpa3", select="cnn,st_facing,status", floor=10000)
    facing = collections.defaultdict(set)
    for r in stops.rows:
        if r.get("status") == "L":
            continue
        f = (r.get("st_facing") or "").strip().upper()
        if cnn(r.get("cnn")) and f in FACING_DEG:
            facing[cnn(r.get("cnn"))].add(FACING_DEG[f])
    node_of = {v: k for k, v in n_cnn.items()}
    on_net = sum(1 for c in facing if c in node_of)
    check(on_net >= 0.9 * len(facing), "only %d of %d stop sign corners are network corners" % (on_net, len(facing)))
    signal = sorted(node_of[c] for c in sig if c in node_of)
    stopped = []   # [block, node] pairs whose arriving traffic faces a stop sign
    for (i, n), brg in sorted(toward.items()):
        fs = facing.get(n_cnn.get(n))
        if fs and any(min(abs(brg - f), 360 - abs(brg - f)) <= FACING_TOL for f in fs):
            stopped.append([i, n])
    return signal, stopped, {"signals": "DataSF ybh5-27n2, read %s" % street_sources.held("signals").read_on,
                             "stops": "DataSF 4542-gpa3, read %s" % stops.fetched_on,
                             "stop_corners": len(facing), "stop_corners_on_network": on_net}


def speeds(B):
    if not HCT.COUNTS.exists():   # a fixed file, read once per machine, as hin-cut-through.py does
        HCT.COUNTS.parent.mkdir(parents=True, exist_ok=True)
        HCT.COUNTS.write_bytes(HCT.read_url(HCT.COUNTS_URL, timeout=300))
    rows = list(csv.DictReader(open(HCT.COUNTS, encoding="latin-1")))
    check(len(rows) >= 8000, "corridor count file has >= 8,000 rows")
    years, _ = HCT.count_years(rows)
    name = {c: HCT.base(n) for c, n in zip(B["cnn"], B["name"])}
    slow = CP._slow_installed()
    by = collections.defaultdict(lambda: collections.defaultdict(list))
    for k, r in enumerate(rows):
        v85, vm = HCT.num(r["85_PERC_SPEED"]), HCT.num(r["AVERAGE_SPEED"])
        if not v85 or not vm or k not in years or not r["CNN"].strip():
            continue
        c = str(int(float(r["CNN"])))
        if c not in name or name[c] != HCT.base(r["PRIMARY_STREET"]):
            continue
        y, m = years[k][0], years[k][1]
        if c in slow and y <= slow[c]:
            continue
        by[c][y].append((v85, vm, (y, m)))
    out = {}
    for c, ys in by.items():
        ok = [y for y in ys if not all(COVID[0] <= x[2] <= COVID[1] for x in ys[y])]
        y = max(ok) if ok else max(ys)
        rs = [x for x in ys[y] if not (COVID[0] <= x[2] <= COVID[1])] or ys[y]
        out[c] = [round(sum(x[0] for x in rs) / len(rs), 1), round(sum(x[1] for x in rs) / len(rs), 1), y, len(rs)]
    check(len(out) >= 1000, "only %d blocks with a measured speed" % len(out))
    return out


def route(B, keep, origins, lo, hi):
    """Trips along each block and through each turn, for pairs whose route on the kept blocks is lo to hi feet.
    origins: {node: {dest node: trips}}."""
    adj = collections.defaultdict(list)
    for i in range(len(B["cnn"])):
        if keep[i]:
            a, b, f = B["a"][i], B["b"][i], max(1, B["ft"][i])
            adj[a].append((b, f, i))
            adj[b].append((a, f, i))
    use = [0.0] * len(B["cnn"])
    turns = collections.Counter()
    mass = 0.0
    unreached = 0.0
    for o in sorted(origins):
        dist, via, order = {}, {}, []
        h = [(0, o, -1)]
        while h:
            d, u, e = heapq.heappop(h)
            if u in dist:
                continue
            dist[u], via[u] = d, e
            order.append(u)
            for v, f, i in adj[u]:
                if v not in dist:
                    heapq.heappush(h, (d + f, v, i))
        load = collections.defaultdict(float)
        for t, n in origins[o].items():
            if t in dist and lo <= dist[t] <= hi:
                load[t] += n
                mass += n * dist[t]
            elif t not in dist:
                unreached += n
        for u in reversed(order):
            i = via[u]
            if load[u] and i >= 0:
                use[i] += load[u]
                p = B["a"][i] if B["b"][i] == u else B["b"][i]
                j = via[p]
                if j >= 0:
                    turns[(j, p, i)] += load[u]   # arrives at p on j, leaves on i
                load[p] += load[u]
    on = sum(u * max(1, f) for u, f in zip(use, B["ft"]))
    check(abs(on - mass) <= 1e-6 * max(1, mass), "route mass %.0f against block use %.0f" % (mass, on))
    return use, turns, unreached


def main():
    S = json.load(open(STREETS, encoding="utf-8"))
    B = S["blocks"]
    walk_only = [S["roles"][r] == "walk" for r in B["role"]]
    n_cnn, n_xy, toward = network(B)
    signal, stopped, ctl_src = control(B, n_cnn, toward)
    sp = speeds(B)
    C = json.load(open(COMMUTES, encoding="utf-8"))
    SRM = HCT_SR
    od = collections.defaultdict(lambda: collections.defaultdict(float))
    for o, row in enumerate(C["pairs"]):
        for wbg, n, _ in row:
            if C["home"][o] is not None and C["work"][wbg] is not None:
                od[C["home"][o]][C["work"][wbg]] += n
    out_modes = {}
    for mode, keep, lo, hi in (("bike", [not x for x in walk_only], SRM.TRIP_MIN_FT, SRM.TRIP_MAX_FT),
                               ("walk", [True] * len(B["cnn"]), 0, SRM.WALK_MAX_FT)):
        use, turns, unreached = route(B, keep, od, lo, hi)
        want = C["use"][mode]
        bad = sum(1 for a_, b_ in zip(use, want) if abs(a_ - b_) > 1e-6)
        check(bad == 0, "%d blocks' %s use differs from commutes.json's" % (bad, mode))
        out_modes[mode] = {"turns": [[j, p, i, round(n, 1)] for (j, p, i), n in sorted(turns.items()) if n >= 0.05]}
        print("%s: %d turns" % (mode, len(out_modes[mode]["turns"])), file=sys.stderr)
    out = {
        "about": __doc__.split("\n")[0],
        "sources": {"trips": "site/data/street-roles/commutes.json (LODES 8 2023)",
                    "speeds": "SFMTA Corridor Counts CSV, https://www.sfmta.com/media/40635", **ctl_src},
        "signal_nodes": signal,
        "stopped_approaches": stopped,
        "speed": {c: sp[c] for c in sorted(sp)},
        "speed_fields": ["v85 mph", "mean mph", "year", "rows"],
        "modes": out_modes,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    write_text(OUT, json.dumps(out, separators=(",", ":"), sort_keys=True) + "\n")
    print("wrote %s: %d signal corners, %d stopped approaches, %d blocks with speed" % (
        OUT.relative_to(ROOT), len(signal), len(stopped), len(sp)), file=sys.stderr)


if __name__ == "__main__":
    main()
