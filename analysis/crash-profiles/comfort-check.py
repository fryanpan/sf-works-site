#!/usr/bin/env python3
"""Fits and checks lib/comfort.py's bike comfort score against the shares SF residents gave EMC, before it ranks fixes.

    python3 analysis/crash-profiles/comfort-check.py          # prints the tables; writes nothing
    python3 analysis/crash-profiles/comfort-check.py --json   # the same as JSON
    python3 analysis/crash-profiles/comfort-check.py --fit    # refits each type's shift and prints the constants

Exits 1 when a type's mean misses EMC's share by more than TOL, a refit shift is more than 0.01 from
comfort.BIKE_TYPE_SHIFT (the inputs have moved since the shifts were fitted), or a parallel route ranks wrong.

Bryan, 2026-11-29 (docs/decisions/street-safety.md in sf-works): the calm metric is a continuous comfort score, and
"Calibrate to SF". The method (lib/comfort.py, CALIBRATED TO SF): each direction of a ridden block reads as one of
EMC's six pictures, the type's level is EMC's share, and Jensen's model ranks blocks within the type.

EMC SHARES. EMC Research for SFMTA, Active Communities Plan resident survey, 2023, pp. 27-29 (Q21-29), "how
comfortable you think you would be using each", 1 to 5; comfortable is 4 or 5, over a denominator that includes
"3/(No response)": flex posts 43% + 31% = 74%, a more rigid barrier 55% + 25% = 80%, a regular painted lane
24% + 29% = 53%, a painted lane on a busy street 10% + 14% = 24%, "a street where cars and active transportation devices
share the same lane" 11% + 13% = 24%, a Slow Street 27% + 28% = 55%. https://www.sfmta.com/media/36093/download?inline
[primary — read 2026-11-29].

ROWS. Each row is the length-weighted mean over every direction of a ridden SF block of that type (a block with a
lane one way and none the other counts half its length in each). The rigid row is Class IV blocks as they would read
hardened with a rigid barrier, the population its shift is fitted on; the Class I row, shown beside it but not fitted,
is the paths actually scored at the rigid level. TOLERANCE 1 point: the shifts are fitted to 0.01 on the
logit, so a row can only miss by rounding. Matching the six rows is the fit, not a test. The tests are the order of
the types, the parallel routes and a shift that stays put on a refit.

COMPARISON. One cutoff shift for every type (comfort.BIKE_CUTOFF_SHIFT, fitted to flex posts, rigid barrier and
busy-street paint alone), and Jensen's Danish scale with no shift.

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


sys.path.insert(0, str(ROOT / "lib"))
import comfort  # noqa: E402

TOL = 0.01
ROWS = [  # (row, type the score uses, type whose blocks it averages over)
    ("Flex posts", "flex", "flex"),
    ("Rigid barrier (Class IV hardened)", "rigid", "flex"),
    ("Painted lane", "paint", "paint"),
    ("Painted lane, busy street", "paint_busy", "paint_busy"),
    ("Slow Street", "slow", "slow"),
    ("Sharing the lane", "shared", "shared"),
]
PARALLEL = [("POLK ST", "VAN NESS AVE"), ("VALENCIA ST", "GUERRERO ST")]


def type_blocks(net, btype):
    """{(Jensen utility, utility riding in traffic on a Slow Street or None), both rounded to 0.01: feet} over every
    direction of a ridden block of type btype, as ComfortNetwork.bike_parts() gives them."""
    B = net.B
    out = collections.Counter()
    for i in range(net.n):
        if net.walk_role[i]:
            continue
        for w, t, u, us in net.bike_parts(i):
            if t == btype:
                out[(round(u, 2), None if us is None else round(us, 2))] += w * B["ft"][i]
    return out


def mean_share(blocks, btype, shift, shifts, level="ls"):
    """Length-weighted share over type_blocks() with btype at `shift` and the other types at `shifts`, scored as
    comfort.direction_share() scores a direction."""
    den = sum(blocks.values())
    sh = dict(shifts, **{btype: shift})
    return sum(comfort.direction_share(btype, u, us, level, sh) * w for (u, us), w in blocks.items()) / den \
        if den else None


def fit_one(blocks, btype, target, shifts, level="ls"):
    """The shift, to 0.01 on -10 to 5, whose mean share is nearest target (the mean rises with the shift)."""
    lo, hi = -1000, 500
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if mean_share(blocks, btype, mid / 100.0, shifts, level) < target:
            lo = mid
        else:
            hi = mid
    return min((lo / 100.0, hi / 100.0), key=lambda x: abs(mean_share(blocks, btype, x, shifts, level) - target))


def fit(net):
    """{type: shift} so each type's mean over SF's ridden blocks equals EMC's share; rigid fitted on Class IV.
    Slow Street first, since a Slow Street with a lane can take its share."""
    pools = {t: type_blocks(net, t) for t in ("flex", "rigid", "paint", "paint_busy", "slow", "shared")}
    pools["rigid"] = pools["flex"]
    out = dict(net.shifts)
    for t in ("slow", "shared", "paint", "paint_busy", "flex", "rigid"):
        out[t] = fit_one(pools[t], t, comfort.EMC_SHARE[t], out, net.level)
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
                if c["share"] is not None and c["control"] == "none":   # HCM wait is for uncontrolled crossings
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
    """The six rows at the network's shifts, the single-shift and Danish comparisons, the order of the types, the
    parallel routes and the refit."""
    net = net or comfort.load(simple=False)   # the per-crossing models this check tests
    pools = {}
    rows = []
    one = {t: comfort.BIKE_CUTOFF_SHIFT for t in comfort.EMC_SHARE}
    zero = {t: 0.0 for t in comfort.EMC_SHARE}
    for name, t, pop in ROWS:
        b = pools.setdefault(pop, type_blocks(net, pop))
        sc = mean_share(b, t, net.shifts[t], net.shifts, net.level)
        rows.append({"row": name, "type": t, "emc": comfort.EMC_SHARE[t], "score": sc,
                     "one_shift": mean_share(b, t, one[t], one, net.level),
                     "danish": mean_share(b, t, 0.0, zero, net.level), "miles": sum(b.values()) / 5280.0,
                     "within": abs(sc - comfort.EMC_SHARE[t]) <= TOL + 1e-9})
    paths = type_blocks(net, "rigid")
    class_i = {"score": mean_share(paths, "rigid", net.shifts["rigid"], net.shifts, net.level),
               "miles": sum(paths.values()) / 5280.0}
    by = {r["type"]: r["score"] for r in rows}
    order = by["rigid"] > by["flex"] > by["paint"] > by["paint_busy"] and by["slow"] > by["shared"]
    par = [{"pick": a, "over": b, "pick_score": street_share(net, a), "over_score": street_share(net, b)}
           for a, b in PARALLEL]
    for r in par:
        r["ranks_right"] = r["pick_score"] > r["over_score"]
    refit = fit(net)
    stable = all(abs(refit[t] - net.shifts[t]) <= 0.01 + 1e-9 for t in refit)
    no_vol = [i for i in range(net.n) if not net.walk_role[i] and i not in net.vol]
    passed = all(r["within"] for r in rows) and stable and all(r["ranks_right"] for r in par)
    return {"level": net.level, "shifts": net.shifts, "refit": refit, "shift_stable": stable, "rows": rows,
            "class_i": class_i,
            "order_holds": order, "parallel": par, "passes": passed,
            "no_volume": {"blocks": len(no_vol), "miles": round(sum(net.B["ft"][i] for i in no_vol) / 5280.0)}}


def pct(x):
    return "   n/a" if x is None else "%5.1f%%" % (100 * x)


def main():
    net = comfort.load(simple=False)
    if "--fit" in sys.argv:
        print("BIKE_TYPE_SHIFT = %s" % json.dumps(fit(net)))
        return
    v = validate(net)
    v["crossings"] = crossings(net)
    if "--json" in sys.argv:
        print(json.dumps(v, indent=1, sort_keys=True))
        sys.exit(0 if v["passes"] else 1)
    print("Bike comfort share by EMC picture: each type's level is EMC's share; Jensen ranks blocks within a type")
    print("%-34s %6s %7s %6s %8s %7s %6s %6s" % ("EMC picture", "EMC", "score", "shift", "1 shift", "Danish", "miles",
                                                "match"))
    for r in v["rows"]:
        print("%-34s %6s %7s %6.2f %8s %7s %6.0f %6s" % (r["row"], pct(r["emc"]), pct(r["score"]), v["shifts"][r["type"]],
                                                        pct(r["one_shift"]), pct(r["danish"]), r["miles"],
                                                        "yes" if r["within"] else "NO"))
    print("Class I paths, scored at the rigid level (not fitted): %s over %.0f miles" % (pct(v["class_i"]["score"]),
                                                                                  v["class_i"]["miles"]))
    print("one shift = %.2f for every type, fitted to flex posts, rigid barrier and busy-street paint alone"
          % comfort.BIKE_CUTOFF_SHIFT)
    print("order rigid > flex > paint > busy paint, Slow Street > shared: %s" % ("holds" if v["order_holds"] else "FAILS"))
    for r in v["parallel"]:
        print("%-12s %s  vs  %-13s %s  -> %s" % (r["pick"], pct(r["pick_score"]), r["over"], pct(r["over_score"]),
                                                "ranks the riders' choice first" if r["ranks_right"] else "WRONG"))
    for m, c in v["crossings"].items():
        print("crossings, %s (not calibrated): %d uncontrolled crossings on %d trips; mean share %s; %s where HCM "
              "wait passes, %s where it fails; order agrees with the HCM wait on %s of pairs"
              % (m, c["crossings"], c["trips"], pct(c["share"]), pct(c["share_hcm_calm"]), pct(c["share_hcm_not_calm"]),
                 pct(c["rank_agreement"])))
    print("ridden blocks with no traffic volume, given their class's median: %d (%d miles)" % (v["no_volume"]["blocks"],
                                                                                v["no_volume"]["miles"]))
    print("refit shifts %s" % ("match the stored ones" if v["shift_stable"] else "DIFFER: %s" % json.dumps(v["refit"])))
    print("CHECK %s" % ("PASSES" if v["passes"] else "FAILS"))
    sys.exit(0 if v["passes"] else 1)


if __name__ == "__main__":
    main()
