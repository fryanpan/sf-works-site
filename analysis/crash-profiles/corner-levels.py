#!/usr/bin/env python3
"""Sets lib/comfort.py's simplified scores: CORNER_LEVELS (eight corner levels per mode, from the comfort models; walking across an all-way stop is placed between two of them by crash rates) and SHARED_TABLE (shared-lane shares ranked by the Mekuria, Furth and Nixon mixed-traffic table, keeping the EMC calibration), and prints them to paste in.

    python3 analysis/crash-profiles/corner-levels.py          # prints both tables as Python and a summary
    python3 analysis/crash-profiles/corner-levels.py --check  # exit 1 if lib/comfort.py's tables differ from a refit

Light (about a minute). Reads lib/comfort.load(simple=False): today's network, no time-of-day factors, the per-crossing
models on. How each table is set (lib/comfort.py docstring, SIMPLIFIED CORNERS AND SHARED STREETS):

CORNER_LEVELS. A crossing's control times whether the crossed street carries BUSY_VPH (90) or more two-way vehicles
at today's busiest hour. Control is the per-crossing model's own (ComfortNetwork.crossing_model()): "signal"; a stop,
split into "all_way" or "side_stop" by ComfortNetwork.corner_control(), which is crossing the stopped street itself;
else "uncontrolled", which takes in the unstopped street at a two-way stop and a big street the BIG_LANES gate reads
as unstopped. Crossings counted: at every corner of two or more named streets, every arriving block (ridden blocks
only, for biking) crossing each other street there. The models are the research the levels come from: the HCM
pedestrian and bicycle scores at signals (lib/signal_comfort.py), Jensen 2012 for uncontrolled crossings.
  signal: walking has no level and keeps its per-crossing HCM share, which moves with traffic, speed and width
  (Bryan's ruling on walking signal stress). Biking takes the mean HCM bicycle share over the cell: inside signals
  that score didn't track bicyclist crashes (0.97 per 10 points), so the level loses nothing measured. Both rulings
  2026-12-02, docs/decisions/street-safety.md in sf-works. The walking signal means are still computed, for the
  stopped crossings.
  uncontrolled: the mean share Jensen's model gives over every crossing in the cell. Walking also gets a marked and an
  unmarked level: the mean over the same crossings with every one scored as Jensen's "zebra" (+0.3957) or "roadway"
  (-0.3957) facility (Jensen 2012, Figure 2), so a marking moves a crossing by the size Jensen's ratings give it
  (Bryan, 2026-12-01, on the striping records: "let's use them"). ComfortNetwork.crossing() mixes the two by the
  crossing's marked share (MARKED CROSSWALKS in lib/comfort.py). The unsplit level still feeds the stopped crossings.
  side_stop, and biking across all_way: the higher of the signal and uncontrolled means for the same traffic class. The FHWA Ped ISI
  conversion rates walking across a stopped street near 95%, above nearly every uncontrolled corner, while the ISI
  gives a stop sign almost the same weight as a signal (-1.807 against -1.867) and CPBS 2024's PLTS grades stop signs
  in the same controlled-crossing tables as signals (research/notes/street-safety-2026-11/
  2026-12-02-all-way-stop-walking-model.mdx in sf-works). Taking the higher keeps a stop sign from scoring below the
  same traffic with no control: signals sit on bigger streets than most stops, so the signal cells' means run lower.
  Biking across an all-way stop takes the same level; biking across a stopped side street has no level and stays
  unscored (counted comfortable by the trip layer), as before.
  walking across all_way: uncontrolled - w x (uncontrolled - signal), the two means for the same traffic class, with
  w = log(2.204) / log(6.9) = 0.41 from comfort.ALL_WAY_WALK_CRASH_RR: all-way stop corners have 2.2 times and signal
  corners 6.9 times the pedestrian crash rate per modelled walker of the other corners, so the level sits where the
  crash rate sits between them on a log scale. Bryan approved a walking penalty at all-way stops on 2026-12-03
  (review item r-dnCmocXJ7u4v).

SHARED_TABLE. Every shared-lane direction of every ridden block (type "shared") keeps today's set of shares, dealt out
again by stress and by length: most comfortable to the least stressful. Stress = comfort.mixed_lts() from the block's posted limit,
lanes and lanes a direction, low traffic where its traffic (mot()) is under BUSY_VPH, ties by peak traffic, then posted
limit, then cnn. The table is each LTS level split into five bins by peak traffic (quantiles within the level), each
bin's share the length-weighted mean of the shares dealt to the directions the lookup sends there, so a changed
street (a time of day, a diverter) is scored on today's table. Binning flattens the range: shared streets take one of
about 18 values, and a quiet alley takes its bin's mean rather than the high share Jensen gave it. The length-weighted shared mean before and after is printed: the EMC calibration (24% for sharing the lane,
BIKE_TYPE_SHIFT) holds if they match.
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

BINS = 5


def corner_levels(net):
    """(levels, counts, model_means). Every crossing of another named street at a corner of two or more, arriving on
    each block there (ridden blocks only, for biking), keyed as ComfortNetwork.crossing() keys it: the per-crossing
    model's control (signal, stop, none) and whether the crossed street is busy on today's peak hour. A stop splits
    into all_way and side_stop by ComfortNetwork.corner_control()."""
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
                busy = "busy" if v >= comfort.BUSY_VPH else "quiet"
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
                    cells[m]["%s %s" % (ctl, busy)].append(out.get("share"))
                    if m == "walk" and ctl == "uncontrolled":
                        for fac, tag in (("zebra", "marked"), ("roadway", "unmarked")):
                            cells[m]["%s %s %s" % (ctl, busy, tag)].append(
                                comfort.ped_crossing(v, "sidewalk", fac, net.level))
    levels, counts, model = {}, {}, {}
    for m in ("walk", "bike"):
        levels[m], counts[m], model[m] = {}, {}, {}
        for c in comfort.CORNER_CONTROLS:
            for b in ("busy", "quiet"):
                key = "%s %s" % (c, b)
                got = [x for x in cells[m][key] if x is not None]
                counts[m][key] = len(cells[m][key])
                model[m][key] = round(sum(got) / len(got), 3) if got else None
                if (c == "signal" and m == "walk") or (c == "side_stop" and m == "bike"):
                    continue   # walking across a signal keeps its HCM share; biking across a stopped side street: none
                srcs = ["signal", "uncontrolled"] if c in ("all_way", "side_stop") else [c]
                means = []
                for src in srcs:
                    v = [x for x in cells[m]["%s %s" % (src, b)] if x is not None]
                    means.append(round(sum(v) / len(v), 3))
                levels[m][key] = max(means)
                if m == "walk" and c == "all_way":
                    # between the uncontrolled and signal levels, where its crash rate per walker sits on a log scale
                    sig, unc = means
                    rr = comfort.ALL_WAY_WALK_CRASH_RR
                    w = math.log(rr["all_way"]) / math.log(rr["signal"])
                    levels[m][key] = round(unc - w * (unc - sig), 3)
                if m == "walk" and c == "uncontrolled":
                    for tag in ("marked", "unmarked"):
                        v = cells[m]["%s %s" % (key, tag)]
                        levels[m]["%s %s" % (key, tag)] = round(sum(v) / len(v), 3)
    return levels, counts, model


def shared_table(net):
    """(table, summary). Today's shared-lane shares, dealt out again by stress and by length (each direction takes the
    share at its length midpoint in today's shares sorted from most to least comfortable), then each LTS level cut into
    BINS bins by peak traffic. Edges repeat where many blocks share a class-median volume, so repeated edges are dropped,
    and each bin's share is the length-weighted mean of the dealt shares of every direction the lookup
    (ComfortNetwork.shared_share(): the first bin whose edge is at or above the block's peak traffic) sends there."""
    import bisect
    B = net.B
    slots = []
    for i in range(net.n):
        if net.walk_role[i] or net.score(i, "bike") is None:
            continue
        for q, (w, t, u, us) in enumerate(net.bike_parts(i)):
            if t == "shared":
                s = comfort.direction_share(t, u, us, net.level, net.shifts)
                slots.append({"i": i, "w": w * B["ft"][i], "s": s, "L": net.shared_lts(i), "mot": net.mot(i),
                              "key": (net.shared_lts(i), net.mot(i), B["mph"][i], B["cnn"][i], q)})
    tot = sum(x["w"] for x in slots)
    vals = sorted(((x["s"], x["w"]) for x in slots), key=lambda v: -v[0])
    cum, c = [], 0.0
    for _, w in vals:
        c += w
        cum.append(c)
    c = 0.0
    for x in sorted(slots, key=lambda x: x["key"]):
        mid = c + x["w"] / 2
        c += x["w"]
        x["dealt"] = vals[min(bisect.bisect_left(cum, mid), len(vals) - 1)][0]
    table = {}
    for L in (1, 2, 3, 4):
        xs = sorted((x for x in slots if x["L"] == L), key=lambda x: x["key"])
        if not xs:
            continue
        edges = []
        for b in range(BINS - 1):
            part = xs[b * len(xs) // BINS:(b + 1) * len(xs) // BINS]
            if part:
                e = round(part[-1]["mot"], 1)
                if e not in edges:
                    edges.append(e)
        edges.append(None)
        acc = [[0.0, 0.0] for _ in edges]
        for x in xs:
            k = next(n for n, e in enumerate(edges) if e is None or x["mot"] <= e)
            acc[k][0] += x["w"] * x["dealt"]
            acc[k][1] += x["w"]
        table[str(L)] = [[e, round(a / w, 3)] for e, (a, w) in zip(edges, acc) if w > 0]
        if table[str(L)][-1][0] is not None:   # the top bin emptied: its edge becomes open-ended
            table[str(L)][-1][0] = None
    before = sum(x["w"] * x["s"] for x in slots) / tot
    dealt = sum(x["w"] * x["dealt"] for x in slots) / tot
    summary = {"slots": len(slots), "by_lts": dict(sorted(collections.Counter(str(x["L"]) for x in slots).items())),
               "shared_mean_before": round(before, 4), "shared_mean_dealt": round(dealt, 4)}
    return table, summary


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    net = comfort.load(simple=False)
    levels, counts, model = corner_levels(net)
    table, summary = shared_table(net)
    # the shared mean the table gives, scored as the simplified network scores it
    comfort.SHARED_TABLE, saved = table, comfort.SHARED_TABLE
    tot = num = 0.0
    for i in range(net.n):
        if net.walk_role[i] or net.score(i, "bike") is None:
            continue
        for w, t, u, us in net.bike_parts(i):
            if t == "shared":
                tot += w * net.B["ft"][i]
                num += w * net.B["ft"][i] * net.shared_share(i)
    comfort.SHARED_TABLE = saved
    summary["shared_mean_after"] = round(num / tot, 4)
    if a.check:
        bad = (levels != comfort.CORNER_LEVELS) or (table != comfort.SHARED_TABLE)
        print("lib/comfort.py tables %s a refit" % ("differ from" if bad else "match"))
        sys.exit(1 if bad else 0)
    print("CORNER_LEVELS = " + json.dumps(levels, sort_keys=True))
    print("SHARED_TABLE = " + json.dumps(table, sort_keys=True).replace("null", "None"))
    print(json.dumps({"crossings_per_cell": counts, "model_mean_per_cell": model, **summary}, indent=1, sort_keys=True))


if __name__ == "__main__":
    main()
