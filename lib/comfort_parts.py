"""How much each factor takes off one street crossing's comfort score: the corner panel's breakdown rows.

A street's score at a corner (comfort.ComfortNetwork.street_score()) is the lowest of _crossing_today() over a few
reads of that street, arriving on the busiest other leg. parts() finds the read that set it and splits the gap
between that crossing's best case and its score among the factors its model uses, as Shapley values: each factor's
change in share, moved from its best value to its actual value, averaged over every order the factors can be moved
in. The models are S-curves and products, so a factor's effect depends on the others; averaged over the orders, the
rows add up exactly to best case minus score.

Best values (the "best case"): no traffic; 15 mph (comfort.SLOW_MPH, a Slow Street's speed); two lanes, for the lanes
or width crossed and the road ridden in on; a marked crosswalk; a bike lane on the approach; no signal wait; every
older walker able to finish in the walk time; no turning cars. A factor already at or better than its best value
moves nothing. A biking share stays under comfort.CAR_FREE_BIKE_SHARE throughout, as the score does.

    parts(net, mode, p, key) -> {"best": share, "share": share, "rows": [[factor id, share lost], ...]} or None

Factor ids: traffic (on the street crossed), ridden (biking at a signal: traffic on the street ridden), speed, lanes (walking at a signal: lanes crossed), width (biking at a signal: the street crossed,
curb to curb), road (biking with no signal: the road ridden in on), lane (biking at a signal: no bike lane), marking
(walking with no signal: no marked crosswalk), wait (the signal wait), seniors (older walkers who can't finish in the
walk time), turns (cars turning across the crosswalk). None when the street has no score.
"""
import itertools
import math

import comfort as C
import signal_comfort as SIG

SLOW_MPH = C.SLOW_MPH
BEST_LANES = 2


def shapley(fn, names):
    """{name: fn(all) contribution} by Shapley value: fn(frozenset of names at their actual value) -> share."""
    n = len(names)
    memo = {}

    def f(s):
        if s not in memo:
            memo[s] = fn(s)
        return memo[s]

    out = {}
    for x in names:
        rest = [y for y in names if y != x]
        tot = 0.0
        for r in range(n):
            w = math.factorial(r) * math.factorial(n - r - 1) / math.factorial(n)
            for sub in itertools.combinations(rest, r):
                s = frozenset(sub)
                tot += w * (f(s | {x}) - f(s))
        out[x] = tot
    return out, f(frozenset()), f(frozenset(names))


def _walk_signal(t):
    """fn and factor names for walking across a signal (or an all-way stop read as one), from the HCM terms in t."""
    fw_best = SIG.HCM_W_COEF * BEST_LANES ** SIG.HCM_W_EXP
    n15, s85, sf = t["n15"], t["s85"], t["senior_factor"]

    def fn(on):
        fw = t["Fw"] if "lanes" in on else min(t["Fw"], fw_best)
        fv = t["Fv"] if "turns" in on else 0.0
        fs = SIG.HCM_S_COEF * (n15 if "traffic" in on else 0.0) * (s85 if "speed" in on else min(s85, SLOW_MPH))
        fd = t["Fdelay"] if "wait" in on else 0.0
        return SIG.share_from_score(SIG.HCM_CONST + fw + fv + fs + fd) * (sf if "seniors" in on else 1.0)
    return fn, ["traffic", "speed", "lanes", "turns", "wait", "seniors"]


def _walk_jensen(net, p, g, marked):
    """fn and factor names for walking across with no signal: Jensen 2012's crossing share, traffic and marking."""
    def fn(on):
        def one():
            v = net.crossed_volume(g)[1]
            if v is None:
                return None
            v = v if "traffic" in on else 0.0
            f = marked if "marking" in on else 1.0
            return (f * C.ped_crossing(v, "sidewalk", "zebra", net.level)
                    + (1 - f) * C.ped_crossing(v, "sidewalk", "roadway", net.level))
        return net.expected_share(one, g)
    return fn, ["traffic", "marking"]


def _bike_signal(net, j, t):
    """fn and factor names for riding straight through a signal: the HCM bicycle score, averaged over the approach's
    facilities (signal_comfort.bike_score())."""
    w, v, lanes = t["width_ft"], t["approach_vph"], t["approach_lanes"]
    w_best = SIG.LANE_FT * BEST_LANES + SIG.PARK_FT
    facs = list(net.facilities(j))

    def fn(on):
        ww = w if "width" in on else min(w, w_best)
        vv = v if "ridden" in on else 0.0
        if not facs:
            s = SIG.bike_crossing(ww, vv, lanes, 0.0 if "lane" in on else SIG.BIKE_LANE_FT)["share"]
        else:
            s = sum(f * SIG.bike_crossing(ww, vv, lanes, SIG.BIKE_LANE_FT if (fac or "lane" not in on) else 0.0)["share"]
                    for f, fac in facs)
        return C.bike_cap(s)
    return fn, ["ridden", "width", "lane"]


def _bike_jensen(net, j, g):
    """fn and factor names for riding across with no signal: Jensen 2012's crossing share."""
    mph = max(net.B["mph"][k] for k in g)
    rw = net.B["lanes"][j] * net.d["lane_m"]

    def fn(on):
        def one():
            v = net.crossed_volume(g)[1]
            if v is None:
                return None
            return C.bike_crossing(v if "traffic" in on else 0.0,
                                   rw if "road" in on else min(rw, BEST_LANES * net.d["lane_m"]),
                                   (mph if "speed" in on else min(mph, SLOW_MPH)) * C.KMH_PER_MPH, net.level)
        return C.bike_cap(net.expected_share(one, g))
    return fn, ["traffic", "speed", "road"]


def crossing_parts(net, mode, j, p, g):
    """parts() for one read: crossing street group g at corner p arriving on block j."""
    out = net._crossing_today(mode, j, p, g)
    s = out.get("share")
    if s is None:
        return None
    ctl = out.get("corner_control") or out.get("control")
    if mode == "walk" and ctl == "signal" and "Fw" in out:
        fn, names = _walk_signal(out)
    elif mode == "walk" and ctl == "all_way" and out.get("share_src") == "signal":
        fn, names = _walk_signal(out["signal"])
    elif mode == "walk" and ctl in ("uncontrolled", "side_stop", "all_way"):
        fn, names = _walk_jensen(net, p, g, out.get("marked", 0.0))
    elif mode == "bike" and ctl == "signal" and "Fw" in out:
        fn, names = _bike_signal(net, j, out)
    elif mode == "bike" and ctl in ("uncontrolled", "all_way"):
        fn, names = _bike_jensen(net, j, g)
    else:
        return None
    phi, best, end = shapley(fn, names)
    if best is None or end is None:
        return None
    return {"best": best, "share": end, "rows": [[x, -phi[x]] for x in names]}


def parts(net, mode, p, key):
    """The breakdown of street `key`'s score at corner p (module docstring), from the read street_score() takes."""
    streets = net.corner_streets(p)
    g = streets.get(key)
    if not g:
        return None
    others = [k for kk, v in streets.items() if kk != key for k in v]
    if not others:
        return None
    j = max(others, key=lambda k: (net.mot(k), -k))
    reads = [g] + [tuple(a) for a in C.CALM.street_arms(list(g), net.pairs) if tuple(a) != g]
    best = None
    for x in reads:
        s = net._crossing_today(mode, j, p, x).get("share")
        if s is not None and (best is None or s < best[0]):
            best = (s, x)
    if best is None:
        return None
    return crossing_parts(net, mode, j, p, best[1])


def points(pp):
    """parts() as whole percentage points: [best %, [[factor, points lost], ...]], the rows rounded so they add up to
    best % minus the score's % (largest remainder), rows that round to 0 left out."""
    b, s = round(pp["best"] * 100), round(pp["share"] * 100)
    raw = [(x, v * 100) for x, v in pp["rows"]]
    base = [math.floor(v) for _, v in raw]
    left = (b - s) - sum(base)
    order = sorted(range(len(raw)), key=lambda i: -(raw[i][1] - base[i]))
    for i in order[:max(0, left)]:
        base[i] += 1
    if left < 0:
        for i in sorted((i for i in range(len(raw)) if abs(raw[i][1]) > 1e-9), key=lambda i: raw[i][1] - base[i])[:-left]:
            base[i] -= 1
    return [b, [[x, base[i]] for i, (x, _) in enumerate(raw) if base[i] != 0]]
