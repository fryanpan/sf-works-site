#!/usr/bin/env python3
"""Compares How Residents Travel's comfort figures under today's per-crossing corner scores and two simpler options (lib/comfort.py ONE SCORE PER STREET, which load() now sets on): one score per corner, or one per street at the corner.

    ~/.venvs/sf-works-geo/bin/python analysis/crash-profiles/intersection-options.py [--out FILE] [--no-work]

Bryan, by voice, 2026-12-03 (task t-ZNyWj2bl9SZK): "Please consider using an alternative where there's just one score
per intersection. Or two scores, one from each street that you might be coming from ... So please investigate and
review." Runs tools/travel/residents-travel.py's comfort_access() for walking and biking on today's network (no time
of day) once per option, and writes, per option and mode, each kind's residents with a short trip, expected residents
comfortable (the page's figure: residents times the trip's share comfortable) and residents whose trip clears the
convenience map's 70% bar (COMFORT_PCT in tools/travel/convenience-map.py; that map also needs the trip to compete
with the car, which isn't checked here). Also counts corners whose scores change and lists the corners where the two
options disagree most. Writes nothing tracked unless --out names a file.
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import collections
import json
import os
import time

BAR = 70
OPTIONS = [("today", None, "keep"), ("two", "two", "fold"), ("two_keep_lefts", "two", "keep"),
           ("one", "one", "fold"), ("one_keep_lefts", "one", "keep")]


def main():
    import numpy as np
    ap = argparse.ArgumentParser()
    ap.add_argument("--out")
    ap.add_argument("--no-work", action="store_true")
    ap.add_argument("--only", help="comma-separated option names")
    a = ap.parse_args()
    sys.path.insert(0, os.path.join(paths.ROOT, "lib"))
    import comfort
    RT = paths.load("residents-travel.py", "residents_travel")
    S = RT.read(RT.STREETS)
    cnet = comfort.load()
    T = RT.trip_set(S)
    pop, homes, places = T["pop"], T["homes"], T["places"]
    C = RT.read(RT.COMMUTES)
    commute = None if a.no_work else (C["home"], C["work"], C["pairs"])
    B = S["blocks"]
    res = {}
    changed = {}
    street_scores = {}
    opts = [o for o in OPTIONS if not a.only or o[0] in a.only.split(",")]
    for name, mode_, lefts in opts:
        cnet.corner_mode, cnet.corner_lefts = mode_, lefts
        cnet._street_cache, cnet.changed = None, None
        res[name] = {}
        for mode, fpm in (("walk", RT.WALK_FPM), ("bike", RT.RIDE_FPM)):
            t0 = time.time()
            net = RT.Net(S, cnet, mode)
            detail = {}
            fig = RT.comfort_access(S, cnet, homes[mode][0], homes[mode][1], pop,
                                    {k: v[mode] for k, v in places.items()}, commute, mode, RT.SHORT_MIN * fpm,
                                    net, detail=detail)
            out = {}
            for kind, (short, best, w) in detail.items():
                out[kind] = {"short": round(float(w[short].sum())), "expected": round(float((w * best)[short].sum())),
                             "bar70": round(float(w[short & (best >= BAR / 100.0 - 1e-9)].sum()))}
            res[name][mode] = out
            print(name, mode, round(time.time() - t0), "s", {k: (v["expected"], v["bar70"]) for k, v in out.items()},
                  file=sys.stderr, flush=True)
        changed[name] = {"%s %d" % k: round(v, 4) for k, v in sorted((cnet.changed or {}).items()) if v > 0.005}
        if mode_ == "two":
            street_scores = {m: {p: {key: cnet.street_score(m, p, key) for key in cnet.corner_streets(p)}
                                 for p in sorted(cnet.at) if len(cnet.corner_streets(p)) >= 2} for m in ("walk", "bike")}
    # corners where the two options differ: B's street scores are not all one value
    spread = {}
    for m, by in street_scores.items():
        rows = []
        for p, sc in by.items():
            v = [x for x in sc.values() if x is not None]
            if len(v) >= 2 and max(v) - min(v) > 0.005:
                rows.append((round(max(v) - min(v), 3), p, {k: (None if x is None else round(x, 3)) for k, x in sc.items()}))
        rows.sort(key=lambda r: (-r[0], r[1]))
        spread[m] = {"corners_two_or_more_streets": len(by), "differ": len(rows),
                     "streets_per_corner": dict(collections.Counter(len(sc) for sc in by.values())),
                     "top": rows[:40]}
    out = {"figures": res, "changed_corners": {n: {m: sum(1 for k in c if k.startswith(m)) for m in ("walk", "bike")}
                                               for n, c in changed.items()},
           "a_vs_b": spread}
    s = json.dumps(out, indent=1, sort_keys=True)
    if a.out:
        with open(a.out, "w") as f:
            f.write(s)
    print(s[:4000])


if __name__ == "__main__":
    main()
