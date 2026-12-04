#!/usr/bin/env python3
"""Fits lib/comfort.py's corner and shared-street constants, ALL_WAY_WALK_LOGIT (the walking penalty at all-way stops, a fixed logit shift on each crossing's own Jensen share) and SHARED_A (the shift of the shared-street bike curve), and prints them to paste in.

    python3 analysis/crash-profiles/corner-levels.py          # prints the constants and a summary
    python3 analysis/crash-profiles/corner-levels.py --check  # exit 1 if lib/comfort.py's constants differ from a refit

Light (a few minutes). Reads lib/comfort.load(simple=False): today's network at its peak hour, no time-of-day factors.
How each is set (lib/comfort.py docstring, SIMPLIFIED CORNERS AND SHARED STREETS):

ALL_WAY_WALK_LOGIT (all_way_shift()). The penalty Bryan approved on 2026-12-03 was placed by crash rates between two
cell means: for each traffic class (the crossed street under or at least CLASS_VPH two-way vehicles an hour), walking
across an all-way stop sat at uncontrolled - w x (uncontrolled - signal), w = log(2.204) / log(6.9) = 0.41 from
comfort.ALL_WAY_WALK_CRASH_RR, with uncontrolled the mean Jensen 2012 share over the class's uncontrolled walking
crossings and signal the mean HCM share over its signal crossings (corner_cells()). Its gap below the uncontrolled
mean, averaged over SF's all-way walking crossings, is the target. Each crossing is now scored on its own traffic
(Bryan, 2026-12-04: "#2 sounds good do that"), so the penalty becomes one logit shift on each all-way crossing's own
Jensen share, the shift whose mean gap over the same crossings equals the target. Crossings counted: at every corner of
two or more named streets, every arriving block crossing each other street there.

SHARED_A (shared_curve()). P = logistic(SHARED_A + SHARED_B x U), U Jensen's 2007 utility for riding in the drive
lane on the block's traffic and speed, every uncounted block averaged over its class's volumes as the network scores
it. SHARED_B is 1, Jensen's own slope, so traffic and speed move a shared street by as much as his raters said they
do. SHARED_A is the one shift that puts the length-weighted mean over the quiet set (shared directions posted 25 mph or
less, two or three lanes, one a direction, under comfort.QUIET_SET_VPH at the class median) at comfort.QUIET_ANCHOR
(UC Davis, 49%). The summary prints where the curve then crosses EMC's 24% for sharing the lane, and the mean over
every shared direction. Holding that mean at 24% as well needs a slope about 13 times Jensen's (fitted 2026-12-04),
at which speed alone moves a quiet block from 99% at 20 mph to 0.1% at 30 mph, because most shared miles are the quiet
residential blocks the first anchor sets near 49% [inference — mine]. So the second anchor is read as the level the
curve falls toward as traffic rises, not as a mean.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import paths  # noqa: E402,F401
import argparse  # noqa: E402
import collections  # noqa: E402
import json  # noqa: E402
import math  # noqa: E402

sys.path.insert(0, str(ROOT / "lib"))
import comfort  # noqa: E402

CLASS_VPH = 90   # the traffic class split the crash-placed all-way levels used, 1.5 cars a minute


def corner_cells(net):
    """{mode: {"control class": [(share, crossing)]}} over every crossing of another named street at a corner of two or
    more, arriving on each block there (ridden blocks only, for biking): the per-crossing model's share (Jensen 2012 with
    no control, HCM at a signal), its control (signal, all_way, side_stop, uncontrolled) and the crossed street's class,
    busy at CLASS_VPH or more on today's peak hour. crossing is (j, p, g)."""
    B = net.B
    cells = {m: collections.defaultdict(list) for m in ("walk", "bike")}
    for p, here in sorted(net.at.items()):
        names = {B["name"][k] for k in here if B["name"][k]}
        if len(names) < 2:
            continue
        for j in here:
            groups = collections.defaultdict(list)
            for k in here:
                if k != j and B["name"][k] and B["name"][k] != B["name"][j]:
                    groups[B["name"][k]].append(k)
            for g in groups.values():
                g = tuple(g)
                if not [k for k in g if not net.walk_role[k]]:
                    continue
                _, v, _ = net.crossed_volume(g)
                if v is None:
                    continue
                busy = "busy" if v >= CLASS_VPH else "quiet"
                for m in ("walk", "bike"):
                    if m == "bike" and (net.walk_role[j] or net.score(j, "bike") is None):
                        continue
                    out = net.crossing_model(m, j, p, g)
                    if out["control"] == "signal":
                        ctl = "signal"
                    elif out["control"] == "stop":
                        if out.get("share") is None and all((k, p) in net.outbound for k in g if not net.walk_role[k]):
                            continue
                        ctl = "all_way" if net.corner_control(p) == "all_way" else "side_stop"
                    else:
                        ctl = "uncontrolled"
                    cells[m]["%s %s" % (ctl, busy)].append((out.get("share"), (j, p, g)))
    return cells


def all_way_shift(net):
    """(ALL_WAY_WALK_LOGIT, summary): the logit shift on each all-way walking crossing's own Jensen share whose mean
    gap below that share equals the mean gap the crash-placed class levels gave (module docstring)."""
    cells = corner_cells(net)["walk"]
    rr = comfort.ALL_WAY_WALK_CRASH_RR
    w = math.log(rr["all_way"]) / math.log(rr["signal"])
    gaps, shares = [], []
    for b in ("busy", "quiet"):
        mean = lambda key: (lambda v: sum(v) / len(v))([x for x, _c in cells[key] if x is not None])  # noqa: E731
        unc, sig = mean("uncontrolled " + b), mean("signal " + b)
        gap = -w * (unc - sig)
        for _x, (j, p, g) in cells["all_way " + b]:
            s = net.expected_share(lambda: net.jensen_share("walk", j, p, g), g)
            if s is not None:
                gaps.append(gap)
                shares.append(min(max(s, 1e-6), 1 - 1e-6))
    target = sum(gaps) / len(gaps)

    def gap_at(d):
        return sum(comfort.logistic(math.log(s / (1 - s)) + d) - s for s in shares) / len(shares)
    lo, hi = -5.0, 0.0
    for _ in range(100):
        mid = (lo + hi) / 2
        if gap_at(mid) < target:
            lo = mid
        else:
            hi = mid
    d = round((lo + hi) / 2, 3)
    return d, {"all_way_walk_crossings": len(shares), "target_mean_gap": round(target, 4),
               "mean_gap_at_shift": round(gap_at(d), 4), "w": round(w, 3)}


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
    """(SHARED_A, summary): the shift on Jensen's slope (SHARED_B) that puts the quiet set at QUIET_ANCHOR (module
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
    d, s1 = all_way_shift(net)
    sa, s2 = shared_curve(net)
    if a.check:
        bad = (d, sa) != (comfort.ALL_WAY_WALK_LOGIT, comfort.SHARED_A)
        print("lib/comfort.py constants %s a refit" % ("differ from" if bad else "match"))
        sys.exit(1 if bad else 0)
    print("ALL_WAY_WALK_LOGIT = %r" % d)
    print("SHARED_A = %r" % sa)
    print(json.dumps(dict(s1, **s2), indent=1, sort_keys=True))


if __name__ == "__main__":
    main()
