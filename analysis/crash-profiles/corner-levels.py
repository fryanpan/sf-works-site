#!/usr/bin/env python3
"""Fits lib/comfort.py's shared-street constant SHARED_A (the shift of the shared-street bike curve) and prints it to paste in.

    python3 analysis/crash-profiles/corner-levels.py          # prints the constant and a summary
    python3 analysis/crash-profiles/corner-levels.py --check  # exit 1 if lib/comfort.py's constant differs from a refit

Light (a few minutes). Reads lib/comfort.load(simple=False): today's network at its peak hour, no time-of-day factors.
How it is set (lib/comfort.py docstring, SIMPLIFIED CORNERS AND SHARED STREETS):

SHARED_A (shared_curve()). P = logistic(SHARED_A + SHARED_B x U), U Jensen's 2007 utility for riding in the drive
lane on the block's traffic and speed, every uncounted block averaged over its class's volumes as the network scores
it. SHARED_B is comfort.BIKE_SLOPE, the slope every bike type takes (0.41 of Jensen's, fitted on UC Davis's videos;
lib/comfort.py at BIKE_SLOPE), so traffic and speed move a shared street by as much as a UC Davis campus panel
rating Bay Area videos, reweighted to SF adults, said they do. SHARED_A is the one shift that puts the length-weighted mean over the quiet set (shared directions posted 25 mph or
less, two or three lanes, one a direction, under comfort.QUIET_SET_VPH at the class median) at comfort.QUIET_ANCHOR
(UC Davis's quiet streets, raters reweighted to SF adults, 42%). The summary prints where the curve then crosses EMC's
24% for sharing the lane, and the mean over every shared direction. Holding that mean at 24% as well would need a
slope many times BIKE_SLOPE, at which speed alone swings a quiet block from near 100% to near 0 between 20 and 30 mph,
because most shared miles are the quiet residential blocks the first anchor sets [inference — mine]. So the second
anchor is read as the level the curve falls toward as traffic rises, not as a mean.

The file keeps its name, though it no longer fits a corner level: Bryan removed the all-way stop walking penalty it
used to place on 2026-12-04 (docs/decisions/street-safety.md in sf-works).
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import paths  # noqa: E402,F401
import argparse  # noqa: E402
import json  # noqa: E402

sys.path.insert(0, str(ROOT / "lib"))
import comfort  # noqa: E402


def shared_slots(net):
    """[(weight ft, [U per volume quantile or one U], quiet)] for every shared-lane direction of every ridden block."""
    B = net.B
    out = []
    for i in range(net.n):
        if net.walk_role[i] or net.score(i, "bike") is None:
            continue
        quiet = B["mph"][i] <= 25 and B["lanes"][i] in (2, 3) and B["dir"][i] < 2 and net.mot(i) < comfort.QUIET_SET_VPH

        def u():
            return comfort.bike_segment_utility(net.mot(i), net.speed_kmh(i), None, 0, net.d)
        if net.uncounted(i):
            us = []
            for q in range(comfort.VOLUME_QUANTILES):
                net._q = q
                us.append(u())
            net._q = None
        else:
            us = [u()]
        for w, _f, t in net.bike_types(i):
            if t == "shared":
                out.append((w * B["ft"][i], us, quiet))
    return out


def shared_curve(net):
    """(SHARED_A, summary): the shift on BIKE_SLOPE (SHARED_B) that puts the quiet set at QUIET_ANCHOR (module
    docstring)."""
    slots = shared_slots(net)
    b = comfort.SHARED_B

    def mean(a, quiet_only):
        num = den = 0.0
        for wt, us, q in slots:
            if quiet_only and not q:
                continue
            num += wt * sum(comfort.logistic(a + b * u) for u in us) / len(us)
            den += wt
        return num / den
    lo, hi = -30.0, 30.0
    for _ in range(80):
        mid = (lo + hi) / 2
        if mean(mid, True) < comfort.QUIET_ANCHOR:
            lo = mid
        else:
            hi = mid
    a = round((lo + hi) / 2, 3)

    def at(mph, vph, kind):   # a shared street at a posted limit, its speed the counted blocks' ratio to the limit
        u = comfort.bike_segment_utility(vph, mph * net.speed_ratio[kind] * comfort.KMH_PER_MPH, None, 0, net.d)
        return comfort.logistic(a + b * u)
    cross = {}
    for mph, kind in ((25, "res"), (30, "main"), (35, "main")):
        v = next((v for v in range(0, 5001, 10) if at(mph, v, kind) <= comfort.EMC_SHARE["shared"]), None)
        cross["%d mph" % mph] = v
    return a, {"shared_directions": len(slots), "quiet_directions": sum(1 for x in slots if x[2]),
               "mean_all": round(mean(a, False), 4), "mean_quiet": round(mean(a, True), 4),
               "vph_where_24pct": cross}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    net = comfort.load(simple=False)
    sa, s2 = shared_curve(net)
    if a.check:
        bad = sa != comfort.SHARED_A
        print("lib/comfort.py SHARED_A %s a refit" % ("differs from" if bad else "matches"))
        sys.exit(1 if bad else 0)
    print("SHARED_A = %r" % sa)
    print(json.dumps(s2, indent=1, sort_keys=True))


if __name__ == "__main__":
    main()
