#!/usr/bin/env python3
"""Checks lib/comfort.py's block comfort score against the shares SF residents gave, before it ranks any fix.

    python3 analysis/crash-profiles/comfort-check.py          # prints the tables; writes nothing
    python3 analysis/crash-profiles/comfort-check.py --json   # the same as JSON
    python3 analysis/crash-profiles/comfort-check.py --fit    # refits the SF cutoff shift and prints it

Exits 1 when a fitted share is more than TOL from EMC's, the order or a parallel route fails, or the refit shift is
more than 0.01 from comfort.BIKE_CUTOFF_SHIFT (the inputs have moved since the shift was fitted).

Bryan, 2026-11-29: the calm metric is a continuous comfort score (docs/decisions/street-safety.md in sf-works). The
proposal (research/notes/street-safety-2026-11/2026-11-29-calm-metric-proposal.mdx) sets the tests and the fallback:
"we go back to pass or fail if the block score can't reproduce the EMC shares". Bryan, 2026-11-30
(docs/decisions/street-safety.md in sf-works): "Calibrate to SF", shifting the model's comfort cutoff to match EMC's three SF shares (lib/comfort.py, CALIBRATED TO
SF). The fit takes the three rows marked fitted below; the other two are held out, a check the fit didn't see.

EMC SHARES. EMC Research for SFMTA, Active Communities Plan resident survey, 2023, pp. 27-28 (Q21-29), "how
comfortable you think you would be using each", on a 1 to 5 scale. Comfortable is 4 or 5: flex posts 43% + 31% = 74%,
a more rigid barrier 55% + 25% = 80%, a regular painted lane 24% + 29% = 53%, a painted lane on a busy street
10% + 14% = 24%, "a street where cars and active transportation devices share the same lane" 11% + 13% = 24% (p. 27),
and a Slow Street 27% + 28% = 55% (p. 29). The denominator includes "3/(No response)".
https://www.sfmta.com/media/36093/download?inline [primary — read 2026-11-29]. The survey's pictures carry no traffic figures, so each row scores the SF blocks of that
kind, length-weighted, with their own volumes and speeds, riding the direction with that facility:
  flex posts, rigid barrier   blocks with Class I or IV in every direction (Jensen has one track category)
  painted lane                blocks with Class II in every direction
  painted lane, busy street   the same on an arterial (centerline class 2 or 3, the city's own classification)
  sharing the lane            blocks with no lane in every direction, any street
  Slow Street                 blocks a Slow Street designation covers end to end (components.json "s"), riding
                              whatever facility each direction has
TOLERANCE. 10 percentage points, set before the run. The survey is 1,000 weighted interviews (400 online, 600 by
intercept), so its own margin is more than the 3 points simple random sampling would give; the rest allows for the
pictures not matching any one SF block [inference — mine].
VERDICT. The run exits 0 when the fit is reproduced (fitted rows within TOL, the order, the parallel routes and the
stored shift). It prints the held-out rows' misses on the verdict line, since they are the test the fit didn't see.
SENSITIVITY. The shift refit on other group definitions (separated lanes on arterials only, blocks unweighted by
length, blocks with no volume dropped), and a shift plus a scale on Jensen's utility fitted to all six rows: not the
method Bryan chose, shown for comparison only. Also checked: the order flex posts
above paint above busy-street paint.

PARALLEL ROUTES. SFMTA's ACP Task 2A memo reports riders choosing Polk over Van Ness and Valencia over Guerrero
(https://sfmta.com/media/35847/download as the proposal cites it [secondary — verify]). The check is each street's
length-weighted bike score over its whole length in streets.json.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import paths  # noqa: E402,F401
import collections  # noqa: E402
import json  # noqa: E402
import math  # noqa: E402


sys.path.insert(0, str(ROOT / "lib"))
import comfort  # noqa: E402

TOL = 0.10
EMC = [  # (row, EMC share comfortable, facility, arterials only, fitted)
    ("Flex posts", 0.74, "track", False, True),
    ("Rigid barrier", 0.80, "track", False, True),
    ("Painted lane", 0.53, "lane", False, False),
    ("Painted lane, busy street", 0.24, "lane", True, True),
    ("Sharing the lane", 0.24, None, False, False),
    ("Slow Street", 0.55, "slow", False, False),
]
PARALLEL = [("POLK ST", "VAN NESS AVE"), ("VALENCIA ST", "GUERRERO ST")]


def kind_blocks(net, facility, arterial, weigh=True, need_volume=False):
    """{Jensen utility rounded to 0.01: weight} riding `facility` on the blocks that have it in every direction
    (facility "slow": the blocks a Slow Street covers, each direction on its own facility). Weight is feet, or 1 per
    block with weigh=False."""
    B = net.B
    out = collections.Counter()
    for i in range(net.n):
        if net.walk_role[i] or (arterial and B["cls"][i] not in (2, 3)):
            continue
        if need_volume and i not in net.vol:
            continue
        dirs = net.facilities(i)
        if facility == "slow":
            rec = net.bikeways.get(B["cnn"][i], {})
            if rec.get("s", 0.0) < 0.999 * B["ft"][i] / 5280.0 * (1 if net.one_way(i) else 2) - 0.0002:
                continue
        elif dict((f, w) for w, f in dirs).get(facility, 0.0) < 0.999:
            continue
        else:
            dirs = [(1.0, facility)]
        lane = 1 if net.road_lanes(i) >= 4 else 0
        w = B["ft"][i] if weigh else 1.0
        for frac, fac in dirs:
            u = comfort.bike_segment_utility(net.mot(i), net.speed_kmh(i), fac, lane, net.d)
            out[round(u, 2)] += frac * w
    return out


def mean_share(blocks, shift, level="ls", scale=1.0):
    """Weighted share comfortable over kind_blocks() at a cutoff shift (and a scale on the utility)."""
    den = sum(blocks.values())
    a = comfort.BIKE_ALPHA[level] + shift
    return sum(comfort.logistic(a + scale * u) * w for u, w in blocks.items()) / den if den else None


def fit(net, rows=None, scale=1.0):
    """The cutoff shift, to 0.01 on -8 to 0, that minimises the squared share gap over EMC's fitted rows (or the
    given [(EMC share, kind_blocks())])."""
    if rows is None:
        rows = [(emc, kind_blocks(net, fac, art)) for _, emc, fac, art, fitted in EMC if fitted]
    best = None
    for k in range(-800, 1):
        sh = k / 100.0
        e = sum((mean_share(b, sh, net.level, scale) - emc) ** 2 for emc, b in rows)
        if best is None or e < best[0]:
            best = (e, sh)
    return best[1]


def sensitivity(net):
    """The shift on other group definitions, and a shift plus scale fitted to every row."""
    fitted = [(name, emc, fac, art) for name, emc, fac, art, f in EMC if f]
    out = {}
    out["separated on arterials only"] = fit(net, [(emc, kind_blocks(net, fac, art or fac == "track"))
                                                   for _, emc, fac, art in fitted])
    out["unweighted by length"] = fit(net, [(emc, kind_blocks(net, fac, art, weigh=False)) for _, emc, fac, art in fitted])
    out["blocks with no volume dropped"] = fit(net, [(emc, kind_blocks(net, fac, art, need_volume=True))
                                                     for _, emc, fac, art in fitted])
    allrows = [(emc, kind_blocks(net, fac, art)) for _, emc, fac, art, _ in EMC]
    rmse = lambda sh, k: math.sqrt(sum((mean_share(b, sh, net.level, k) - e) ** 2 for e, b in allrows) / len(allrows))  # noqa: E731
    best = None
    for k in [x / 50.0 for x in range(10, 61)]:
        sh = fit(net, allrows, k)
        r = rmse(sh, k)
        if best is None or r < best[0]:
            best = (r, sh, k)
    out["shift plus scale, all rows"] = {"shift": best[1], "scale": best[2], "rmse": best[0],
                                         "rows": [mean_share(b, best[1], net.level, best[2]) for _, b in allrows]}
    out["shift only, all-row rmse"] = rmse(net.bike_shift, 1.0)
    return out


def street_share(net, name, mode="bike"):
    B = net.B
    xs = [(net.score(i, mode), B["ft"][i]) for i in range(net.n) if B["name"][i] == name]
    xs = [(s, f) for s, f in xs if s is not None]
    return sum(s * f for s, f in xs) / sum(f for _, f in xs)


def crossings(net):
    """Every straight-through turn's uncontrolled crossings, trip-weighted: the share comfortable and whether it
    agrees in order with HCM's mean wait."""
    out = {}
    for mode in ("walk", "bike"):
        rows = []
        B = net.B
        for j, p, i, t in net.inputs["modes"][mode]["turns"]:
            if B["name"][j] != B["name"][i] or not B["name"][j]:
                continue
            groups = {}
            for k in net.at[p]:
                if k not in (i, j) and B["name"][k] != B["name"][j]:
                    groups.setdefault(B["name"][k], []).append(k)
            for g in groups.values():
                c = net.crossing(mode, j, p, tuple(g))
                if c["share"] is not None:
                    rows.append((c["share"], c["hcm_wait_s"], c["calm"], t))
        mean = lambda rs: sum(r[0] * r[3] for r in rs) / sum(r[3] for r in rs) if rs else None  # noqa: E731
        out[mode] = {"crossings": len(rows), "trips": round(sum(r[3] for r in rows)), "share": mean(rows),
                     "share_hcm_calm": mean([r for r in rows if r[2]]),
                     "share_hcm_not_calm": mean([r for r in rows if not r[2]]), "rank_agreement": rank_agreement(rows)}
    return out


def rank_agreement(rows):
    """Share of pairs of crossings with different waits where the longer wait has the lower comfort share
    (Kendall-style concordance on a sample of about 4,000 rows, so it runs in a second)."""
    xs = sorted(set((round(r[0], 6), r[1]) for r in rows))[:: max(1, len(rows) // 4000)]
    c = d = 0
    for a in range(len(xs)):
        for b in range(a + 1, len(xs)):
            if xs[a][1] == xs[b][1] or xs[a][0] == xs[b][0]:
                continue
            if (xs[a][0] - xs[b][0]) * (xs[a][1] - xs[b][1]) < 0:
                c += 1
            else:
                d += 1
    return c / (c + d) if c + d else None


def validate(net=None):
    """The EMC table at the network's own shift, with Jensen's Danish scale beside it, the order, the parallel
    routes and the refit shift."""
    net = net or comfort.load()
    rows = []
    for name, emc, fac, art, fitted in EMC:
        b = kind_blocks(net, fac, art)
        s, danish = mean_share(b, net.bike_shift, net.level), mean_share(b, 0.0, net.level)
        rows.append({"row": name, "emc": emc, "score": s, "danish": danish, "feet": round(sum(b.values())),
                     "diff": None if s is None else s - emc, "within": s is not None and abs(s - emc) <= TOL,
                     "fitted": fitted})
    by = {r["row"]: r["score"] for r in rows}
    order = by["Flex posts"] > by["Painted lane"] > by["Painted lane, busy street"]
    par = [{"pick": a, "over": b, "pick_score": street_share(net, a), "over_score": street_share(net, b)}
           for a, b in PARALLEL]
    for r in par:
        r["ranks_right"] = r["pick_score"] > r["over_score"]
    refit = fit(net)
    stable = abs(refit - net.bike_shift) <= 0.01 + 1e-9
    passed = all(r["within"] for r in rows if r["fitted"]) and order and all(r["ranks_right"] for r in par) and stable
    held = [r for r in rows if not r["fitted"]]
    no_vol = [i for i in range(net.n) if not net.walk_role[i] and i not in net.vol]
    return {"level": net.level, "shift": net.bike_shift, "refit": refit, "shift_stable": stable, "rows": rows,
            "order_holds": order, "parallel": par, "passes": passed, "held_out": len(held),
            "held_out_missed": sum(1 for r in held if not r["within"]),
            "no_volume": {"blocks": len(no_vol), "miles": round(sum(net.B["ft"][i] for i in no_vol) / 5280.0)}}


def pct(x):
    return "   n/a" if x is None else "%5.1f%%" % (100 * x)


def main():
    net = comfort.load()
    if "--fit" in sys.argv:
        print("refit cutoff shift: %.2f (comfort.BIKE_CUTOFF_SHIFT is %.2f)" % (fit(net), comfort.BIKE_CUTOFF_SHIFT))
        return
    v = validate(net)
    v["crossings"] = crossings(net)
    v["sensitivity"] = sensitivity(net)
    if "--json" in sys.argv:
        print(json.dumps(v, indent=1, sort_keys=True))
        sys.exit(0 if v["passes"] else 1)
    print("Bike comfort share, SF cutoff shift %.2f (refit %.2f)" % (v["shift"], v["refit"]))
    print("%-28s %7s %7s %7s %7s %6s  %s" % ("EMC picture", "EMC", "score", "diff", "Danish", "miles", "within 10 pts"))
    for r in v["rows"]:
        print("%-28s %7s %7s %+6.1f %7s %6.0f  %s%s" % (r["row"], pct(r["emc"]), pct(r["score"]), 100 * r["diff"],
                                                       pct(r["danish"]), r["feet"] / 5280.0,
                                                       "yes" if r["within"] else "NO",
                                                       "" if r["fitted"] else "  (held out)"))
    print("order flex posts > paint > busy-street paint: %s" % ("holds" if v["order_holds"] else "FAILS"))
    for r in v["parallel"]:
        print("%-12s %s  vs  %-13s %s  -> %s" % (r["pick"], pct(r["pick_score"]), r["over"], pct(r["over_score"]),
                                                "ranks the riders' choice first" if r["ranks_right"] else "WRONG"))
    for m, c in v["crossings"].items():
        print("crossings, %s (not calibrated): %d uncontrolled crossings on %d trips; mean share %s; %s where HCM "
              "wait passes, %s where it fails; order agrees with the HCM wait on %s of pairs"
              % (m, c["crossings"], c["trips"], pct(c["share"]), pct(c["share_hcm_calm"]), pct(c["share_hcm_not_calm"]),
                 pct(c["rank_agreement"])))
    print("ridden blocks with no traffic volume, scored at 0 cars: %d (%d miles)" % (v["no_volume"]["blocks"],
                                                                                v["no_volume"]["miles"]))
    sv = v["sensitivity"]
    print("shift on other group definitions: " + "; ".join("%s %.2f" % (k, sv[k]) for k in
          ("separated on arterials only", "unweighted by length", "blocks with no volume dropped")))
    ss = sv["shift plus scale, all rows"]
    print("shift plus scale fitted to all six rows (not the chosen method): shift %.2f, scale %.2f, rmse %.1f points "
          "against %.1f for the shift alone; rows %s" % (ss["shift"], ss["scale"], 100 * ss["rmse"],
                                                         100 * sv["shift only, all-row rmse"],
                                                         ", ".join(pct(x).strip() for x in ss["rows"])))
    print("FIT %s; %d of %d held-out rows miss by more than 10 points"
          % ("REPRODUCED" if v["passes"] else "NOT REPRODUCED", v["held_out_missed"], v["held_out"]))
    sys.exit(0 if v["passes"] else 1)


if __name__ == "__main__":
    main()
