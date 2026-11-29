#!/usr/bin/env python3
"""Checks lib/comfort.py's block comfort score against the shares SF residents gave, before it ranks any fix.

    python3 analysis/crash-profiles/comfort-check.py          # prints the tables; writes nothing
    python3 analysis/crash-profiles/comfort-check.py --json   # the same as JSON

Bryan, 2026-11-29: the calm metric is a continuous comfort score (docs/decisions/street-safety.md in sf-works). The
proposal (research/notes/street-safety-2026-11/2026-11-29-calm-metric-proposal.mdx) sets the tests and the fallback:
"we go back to pass or fail if the block score can't reproduce the EMC shares".

EMC SHARES. EMC Research for SFMTA, Active Communities Plan resident survey, 2023, pp. 27-28 (Q21-29), "how
comfortable you think you would be using each", on a 1 to 5 scale. Comfortable is 4 or 5: flex posts 43% + 31% = 74%,
a more rigid barrier 55% + 25% = 80%, a regular painted lane 24% + 29% = 53%, a painted lane on a busy street
10% + 14% = 24%, sharing the lane 11% + 13% = 24%. https://www.sfmta.com/media/36093/download?inline
[primary — read 2026-11-29]. The survey's pictures carry no traffic figures, so each row scores the SF blocks of that
kind, length-weighted, with their own volumes and speeds, riding the direction with that facility:
  flex posts, rigid barrier   blocks with Class I or IV in every direction (Jensen has one track category)
  painted lane                blocks with Class II in every direction
  painted lane, busy street   the same on an arterial (centerline class 2 or 3, the city's own classification)
  sharing the lane            blocks with no lane, on an arterial
TOLERANCE. 10 percentage points, set before the run (the survey's own margin at n = 1,000 is about 3 points; the
rest allows for the pictures not matching any one SF block) [inference — mine]. Also checked: the order flex posts
above paint above busy-street paint.

PARALLEL ROUTES. SFMTA's ACP Task 2A memo reports riders choosing Polk over Van Ness and Valencia over Guerrero
(https://sfmta.com/media/35847/download as the proposal cites it [secondary — verify]). The check is each street's
length-weighted bike score over its whole length in streets.json.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import paths  # noqa: E402,F401
import json  # noqa: E402

sys.path.insert(0, str(ROOT / "lib"))
import comfort  # noqa: E402

TOL = 0.10
EMC = [  # (row, EMC share comfortable, facility, arterials only, required to pass)
    ("Flex posts", 0.74, "track", False, True),
    ("Rigid barrier", 0.80, "track", False, True),
    ("Painted lane", 0.53, "lane", False, False),
    ("Painted lane, busy street", 0.24, "lane", True, True),
    ("Sharing the lane, busy street", 0.24, None, True, False),
]
PARALLEL = [("POLK ST", "VAN NESS AVE"), ("VALENCIA ST", "GUERRERO ST")]


def kind_share(net, facility, arterial):
    """Length-weighted share comfortable riding `facility` on the blocks that have it in every direction."""
    B = net.B
    num = den = 0.0
    n = 0
    for i in range(net.n):
        if net.walk_role[i] or (arterial and B["cls"][i] not in (2, 3)):
            continue
        if dict((f, w) for w, f in net.facilities(i)).get(facility, 0.0) < 0.999:
            continue
        lane = 1 if net.road_lanes(i) >= 4 else 0
        s = comfort.bike_segment(net.mot(i), net.speed_kmh(i), facility, lane, net.d, net.level)
        num += s * B["ft"][i]
        den += B["ft"][i]
        n += 1
    return (num / den if den else None), n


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
        tot = sum(r[3] for r in rows)
        calm_ok = [r for r in rows if r[2]]
        calm_no = [r for r in rows if not r[2]]
        mean = lambda rs: sum(r[0] * r[3] for r in rs) / sum(r[3] for r in rs) if rs else None  # noqa: E731
        out[mode] = {"crossings": len(rows), "trips": round(tot), "share": mean(rows), "share_hcm_calm": mean(calm_ok),
                     "share_hcm_not_calm": mean(calm_no), "rank_agreement": rank_agreement(rows)}
    return out


def rank_agreement(rows):
    """Share of pairs of crossings with different waits where the longer wait has the lower comfort share
    (Kendall-style concordance on a 4,000-row sample, so it runs in a second)."""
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
    net = net or comfort.load()
    rows = []
    for name, emc, fac, art, req in EMC:
        s, n = kind_share(net, fac, art)
        rows.append({"row": name, "emc": emc, "score": s, "blocks": n, "diff": None if s is None else s - emc,
                     "within": s is not None and abs(s - emc) <= TOL, "required": req})
    by = {r["row"]: r["score"] for r in rows}
    order = by["Flex posts"] > by["Painted lane"] > by["Painted lane, busy street"]
    par = [{"pick": a, "over": b, "pick_score": street_share(net, a), "over_score": street_share(net, b)}
           for a, b in PARALLEL]
    for r in par:
        r["ranks_right"] = r["pick_score"] > r["over_score"]
    passed = all(r["within"] for r in rows if r["required"]) and order and all(r["ranks_right"] for r in par)
    return {"level": net.level, "rows": rows, "order_holds": order, "parallel": par, "passes": passed}


def pct(x):
    return "   n/a" if x is None else "%5.1f%%" % (100 * x)


def main():
    out = {}
    for level, label in (("ls", "satisfied (top 3 of 6), the proposal's reading"), ("ms", "top 2 of 6, sensitivity")):
        net = comfort.load(level=level)
        v = validate(net)
        out[level] = v
        if "--json" in sys.argv:
            continue
        print("\nComfort share = Jensen %s" % label)
        print("%-32s %8s %8s %8s %7s  %s" % ("EMC picture", "EMC", "score", "diff", "blocks", "within 10 pts"))
        for r in v["rows"]:
            print("%-32s %8s %8s %+7.1f %7d  %s%s" % (r["row"], pct(r["emc"]), pct(r["score"]), 100 * r["diff"],
                                                     r["blocks"], "yes" if r["within"] else "NO",
                                                     "" if r["required"] else "  (not a pass test)"))
        print("order flex posts > paint > busy-street paint: %s" % ("holds" if v["order_holds"] else "FAILS"))
        for r in v["parallel"]:
            print("%-12s %s  vs  %-13s %s  -> %s" % (r["pick"], pct(r["pick_score"]), r["over"], pct(r["over_score"]),
                                                    "ranks the riders' choice first" if r["ranks_right"] else "WRONG"))
        print("VALIDATION %s" % ("PASSES" if v["passes"] else "FAILS: the proposal's fallback is pass or fail"))
        if level == "ls":
            out["crossings"] = crossings(net)
            for m, c in out["crossings"].items():
                print("crossings, %s: %d uncontrolled crossings on %d trips; mean share %s; %s where HCM wait passes, "
                      "%s where it fails; order agrees with the HCM wait on %s of pairs"
                      % (m, c["crossings"], c["trips"], pct(c["share"]), pct(c["share_hcm_calm"]),
                         pct(c["share_hcm_not_calm"]), pct(c["rank_agreement"])))
    if "--json" in sys.argv:
        print(json.dumps(out, indent=1, sort_keys=True))


if __name__ == "__main__":
    main()
