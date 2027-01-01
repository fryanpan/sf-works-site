#!/usr/bin/env python3
"""Each block's walking grade for the Comfort Map, at each time of day, and the sidewalk widths it's checked against.

    python3 tools/travel/block-grades.py            # rewrites site/data/comfort-map/block-grades.json and sidewalks.json
    python3 tools/travel/block-grades.py --check    # the checks, and whether both files are up to date; writes nothing

Runs after tools/travel/comfort-map.py in the daily refresh and fetches nothing. The score and our rule on narrow sidewalks are lib/block_grade.py.
WHAT IT READS
  from the daily refresh: cars an hour and average speed for each time of day (the map's own periods/*.json), lanes (street-roles/streets.json with
    lib/comfort.py's corrections), bike lanes (bike-history/components.json) and parked cars (walk-inputs/blocks.json, SFMTA's parking census; a
    block the census skips takes the middle of its kind of street). These are the inputs the map's corners and biking scores read.
  dated, and not in the refresh: sidewalk widths (data/extract/sidewalks/, by tools/travel/sidewalks.py) and curb to curb widths
    (data/extract/block-grades/curbs.json). Both come from surveys and curb lines the City hasn't redone. A block with no curb width takes 11 feet
    a lane and 16 for parking, as lib/corner_waits.py does.
A block with no sidewalk width we trust takes the walking score's own (the 2014 survey's, or the middle of its kind of street) and isn't lowered.
A block closed to cars has no grade: the manual's score is for walking beside traffic.

OUT, one character a block in the map's order: A to F, or - for no grade. hcm is the manual's letter BEFORE our rule; the page lowers it with
under_ft. cause: for each block the manual puts below an A, the input that lowers it most (lib/block_grade.py drops()), or - ; causes has the words.
curbs_made: the day the curb to curb widths were measured, for the About page. counts: for each time of day, blocks by the manual's letter and how many our rule lowers.

CHECKS, before either file is written (a failure exits 1 and keeps both old files): the map's blocks are in the order of the street data; at least
14,000 blocks graded; no more than an eighth of them on a curb width we filled in; 80 to 99% an A by the manual in the weekday AM peak, 80 to
99.9% at other times (a night has few cars); our rule lowers 300 to 1,500 blocks at each; no block carries more than
900 cars an hour in each lane, about what a city street with signals can, unless tools/travel/busy-blocks.json names it with the reason; and the same for an
E (5 blocks at most) or an F (none). A block that fails one of those two has the wrong lanes or the wrong traffic more often than not.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import collections
import json
import os
import statistics

sys.path.insert(0, os.path.join(paths.ROOT, "lib"))
import block_grade as G  # noqa: E402
import comfort as C  # noqa: E402

ROOT = pathlib.Path(paths.ROOT)
MAP, CURBS = ROOT / "site/data/comfort-map", ROOT / "data/extract/block-grades/curbs.json"
S = paths.load("sidewalks.py")
MIN_BLOCKS, MAX_FILLED, A_SHARE, LOWERED = 14000, 1 / 8, (0.80, 0.99, 0.999), (300, 1500)
MAX_IN_LANE, MOST_E, BUSY = 900, 5, ROOT / "tools/travel/busy-blocks.json"
M_PER_FT, SPACE_FT = 0.3048, 17      # SFMTA's census counts a space for every 17 feet of unmarked curb


def load(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def network():
    """lib/comfort.py's network from the files in the repo, without traffic counts: the map's period files carry the traffic."""
    streets, lay = load(C.STREETS), load(C.TRAFFIC)
    B = streets["blocks"]
    layer = C.load_lanes(B)
    bikeways = {str(c).split(".")[0]: v for c, v in load(C.BIKEWAYS)["blocks"].items()}
    counted = {r["cnn"]: int(r.get("year") or 0) for r in lay["blocks"] if r.get("kind") == "measured"}
    return C.ComfortNetwork(B, load(C.INPUTS), {i: 0.0 for i in range(len(B["cnn"]))}, bikeways, C.divided_pairs(B, lay["blocks"]),
                            [streets["roles"][r] == "walk" for r in B["role"]], walk_data=C.load_walk_data(), simple=True,
                            car_free=C.load_car_free(B, counted=counted), layer_lanes=layer)


def parking(net):
    """The share of each block's curb with a parked car, both sides together."""
    own, kinds = {}, collections.defaultdict(list)
    for i in range(net.n):
        p = net.ped_inputs(i)
        if "park" in p:      # spaces in use for each 100 m of street, both curbs
            own[i] = p["park"] / 2 * SPACE_FT * M_PER_FT / 100
            kinds[net.B["cls"][i]].append(own[i])
    middle, every = {k: statistics.median(v) for k, v in kinds.items()}, statistics.median(own.values())
    return [min(1.0, own.get(i, middle.get(net.B["cls"][i], every))) for i in range(net.n)]


def lane_cars(b):
    """Cars an hour in each lane of one direction, from block_score()'s inputs."""
    cars = b["cars_both"] / 2 if b["divided"] or b["sides"] == 2 else b["cars_both"]
    return cars / max(1, b["lanes"] / b["sides"])


def build(net, walks, curbs, periods):
    """(the map's file, problems). walks: sidewalks.py's file for the map. periods: {id: the map's periods/<id>.json}."""
    B, parked, filled, hcm, cause = net.B, parking(net), 0, {p: [] for p in periods}, {p: [] for p in periods}
    full, worst = {}, {}      # {cnn: the most cars in a lane at any time of day}, {cnn: the worst letter}
    least = [walks["kinds"][k - 1][1] if k else 0 for k in walks["k"]]
    for i in range(net.n):
        if walks["f"][i] < 0 or net.car_free_path(i) or net.walk_role[i]:
            for p in periods:
                hcm[p].append(None)
                cause[p].append("-")
            continue
        divided = i in net.pairs
        sides, lanes, curb = 1 if divided or net.one_way(i) else 2, B["lanes"][i], curbs.get(B["cnn"][i])
        filled += curb is None
        walk = walks["w"][i] if walks["w"][i] is not None else net.ped_inputs(i)["sidewalk_m"] / M_PER_FT
        bike = 5.0 * sum(share for share, kind in net.facilities(i) if kind)      # a 5 foot lane, by the share of directions that have one
        for p, d in periods.items():
            block = dict(sidewalk_ft=walk, curb_ft=curb[0] if curb else lanes * 11 + 16, lanes=lanes, sides=sides, divided=divided, parked=parked[i],
                         bike_ft=bike, cars_both=d["vph"][i], mph=d["mph"][i])
            hcm[p].append(G.letter(G.block_score(**block)))
            cause[p].append(G.main_cause(**block) if hcm[p][-1] else "-")
            full[B["cnn"][i]] = max(full.get(B["cnn"][i], 0), lane_cars(block))
            worst[B["cnn"][i]] = max(worst.get(B["cnn"][i], 0), hcm[p][-1])
    counts = {}
    for p, row in hcm.items():
        n = collections.Counter(h for h in row if h is not None)
        counts[p] = {"hcm": [n[k] for k in range(6)], "lowered": sum(G.grade(h, w, m) != h for h, w, m in zip(row, walks["w"], least))}
    doc = {"about": "The Comfort Map's walking grade for each block, by tools/travel/block-grades.py", "under_ft": G.UNDER_FT, "curbs_made": load(CURBS)["made"],
           "hcm": {p: "".join("-" if h is None else G.LETTERS[h] for h in row) for p, row in hcm.items()}, "causes": G.CAUSES,
           "cause": {p: "".join(row) for p, row in cause.items()}, "counts": counts}
    return doc, checks(doc, filled) + hard_checks(full, worst, load(BUSY))


def checks(doc, filled):
    bad = []
    for p, c in doc["counts"].items():
        n = sum(c["hcm"])
        if n < MIN_BLOCKS:
            bad.append("%s: only %d blocks graded" % (p, n))
        elif not A_SHARE[0] <= c["hcm"][0] / n <= A_SHARE[1 if p == "am" else 2]:
            bad.append("%s: %.1f%% of blocks get an A from the manual" % (p, 100 * c["hcm"][0] / n))
        elif filled > MAX_FILLED * n:
            bad.append("%d blocks have no curb width" % filled)
        if not LOWERED[0] <= c["lowered"] <= LOWERED[1]:
            bad.append("%s: our rule lowers %d blocks" % (p, c["lowered"]))
    return bad


def hard_checks(full, worst, named):
    """Problems with the blocks that carry the most and grade the worst. named: busy-blocks.json."""
    bad = ["%s carries %d cars an hour in a lane, and busy-blocks.json doesn't say why" % (c, v) for c, v in full.items()
           if v > MAX_IN_LANE and c not in named["cars"]]
    low = {c: k for c, k in worst.items() if k >= 4}
    bad += ["%s gets an %s, and busy-blocks.json doesn't say why" % (c, G.LETTERS[k]) for c, k in low.items() if c not in named["grades"]]
    if len(low) > MOST_E or 5 in low.values():
        bad.append("%d blocks get an E and %d an F, and the most we expect is %d and 0" % (sum(k == 4 for k in low.values()), sum(k == 5 for k in low.values()), MOST_E))
    return bad


def texts():
    """({file name: text}, problems) for both files."""
    net, walks = network(), S.site()
    if S.cnns() != net.B["cnn"]:
        return {}, ["the map's blocks aren't in the street data's order: run tools/travel/comfort-map.py --site first"]
    order = [p["id"] for p in load(MAP / "meta.json")["periods"]]
    doc, bad = build(net, json.loads(walks), load(CURBS)["blocks"], {p: load(MAP / "periods" / (p + ".json")) for p in order})
    return {"sidewalks.json": walks, "block-grades.json": json.dumps(doc, separators=(",", ":")) + "\n"}, bad


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    out, bad = texts()
    old = {f: (MAP / f).read_text() if (MAP / f).exists() else None for f in out}
    if a.check:
        bad += ["%s is out of date: run python3 tools/travel/block-grades.py" % f for f in out if old[f] != out[f]]
    for b in bad:
        print("CHECK FAILED:", b, file=sys.stderr)
    if bad:
        sys.exit(1)
    if not a.check:
        for f, t in out.items():
            if old[f] != t:
                tmp = MAP / (f + ".tmp")
                tmp.write_text(t)
                os.replace(tmp, MAP / f)
    print("block grades:", json.dumps({p: c["hcm"] + [c["lowered"]] for p, c in json.loads(out["block-grades.json"])["counts"].items()}))


if __name__ == "__main__":
    main()
