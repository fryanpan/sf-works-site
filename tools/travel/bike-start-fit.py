#!/usr/bin/env python3
"""Refits the convenience map's BIKE_START_MIN against Google's bike times on QA test A8's training trips, with and without the corner waits, and scores walking the same way.

    # on a VM, from the repo root (it builds the comfort network): pairs from the A8 training run, kept out of the repo
    python tools/travel/bike-start-fit.py --pairs a8-fit-input.json [--out fit.json]

--pairs: {"bike": [{"o": [lon, lat], "d": [lon, lat], "g": Google minutes}, ...], "walk": [...]}. Each trip is routed
on convenience-map.py's own network (comfort_nets(): hills on the bike, and the corner waits when CORNER_WAITS is on),
on any street, each end on its nearest block as a place point is (point_srcs()). The fit is the one BIKE_START_MIN
came from: Google's minutes against ours plus a constant a, minimising the squared log ratio, the scale QA test A8
scores on; a by grid search in 0.01-minute steps. Printed per setting: n, a, the median ratio ours / Google, the median
absolute log ratio and the share of trips within 15% of Google. Walking has no fitted constant (WALK_FPM is Google's
own pace), so walking is scored as is and the best constant is printed for comparison only.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import argparse  # noqa: E402
import json  # noqa: E402
import math  # noqa: E402
import statistics  # noqa: E402

from lib import paths  # noqa: E402


def score(x, g, a):
    """(median ratio, median |log ratio|, share within 15%) of ours (x + a) against Google's g."""
    r = [(xi + a) / gi for xi, gi in zip(x, g)]
    return (round(statistics.median(r), 3), round(statistics.median([abs(math.log(v)) for v in r]), 3),
            round(sum(abs(v - 1) <= 0.15 for v in r) / len(r), 3))


def fit(x, g):
    """The constant a (0.01 steps, 0 to 5 minutes) minimising sum (log((x + a) / g))^2."""
    best = None
    for k in range(0, 501):
        a = k / 100.0
        e = sum(math.log((xi + a) / gi) ** 2 for xi, gi in zip(x, g))
        if best is None or e < best[0]:
            best = (e, a)
    return best[1]


def route_minutes(CM, T, nets, mode, trips):
    """Our minutes, any street, for each trip (None where no route)."""
    import numpy as np
    net = nets[mode]
    fast = CM.SPEED[mode]
    mask, ok = CM.tier_masks(net, None)
    out = []
    for t in trips:
        dst = CM.point_srcs(T, [tuple(t["d"])], mode)[0]
        org = CM.point_srcs(T, [tuple(t["o"])], mode)[0]
        if not dst or not org:
            out.append(None)
            continue
        d = CM.nearest_min(net, net.cost / fast, mask, {c: g / fast for c, g in dst.items()}, 2 * CM.LIMIT_MIN, ok)
        m = min(d[c] + g / fast for c, g in org.items())
        out.append(float(m) if np.isfinite(m) else None)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--pairs", required=True)
    ap.add_argument("--out")
    a = ap.parse_args()
    P = json.load(open(a.pairs))
    CM = paths.load("convenience-map.py")
    sys.path.insert(0, str(ROOT / "lib"))
    import comfort
    RT = paths.load("residents-travel.py", "residents_travel")
    S = RT.read(RT.STREETS)
    cnet = CM.load_cnet(comfort)
    T = CM.trip_set(RT, S, cnet)
    res = {}
    for waits in (False, True):
        CM.CORNER_WAITS = waits
        nets = CM.comfort_nets(RT, S, cnet)
        for mode in ("bike", "walk"):
            mins = route_minutes(CM, T, nets, mode, P[mode])
            keep = [(m, t["g"]) for m, t in zip(mins, P[mode]) if m and t["g"]]   # a 0-minute trip has no log ratio
            x, g = [m for m, _g in keep], [gi for _m, gi in keep]
            af = fit(x, g)
            row = {"n": len(x), "a_fit": af, "fit": score(x, g, af)}
            if mode == "bike":
                row["as_is_start"] = score(x, g, CM.BIKE_START_MIN)
            else:
                row["as_is"] = score(x, g, 0.0)
            res["%s_%s" % (mode, "waits" if waits else "no_waits")] = row
            print(mode, "waits" if waits else "no waits", json.dumps(row), flush=True)
    if a.out:
        json.dump(res, open(a.out, "w"), indent=1, sort_keys=True)


if __name__ == "__main__":
    main()
