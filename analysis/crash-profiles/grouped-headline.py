#!/usr/bin/env python3
"""Check the Fix Explorer's headline: count the full package of crash fixes with only the strongest fix of each kind on each crash, apart from the scripts that build it, and print what-ifs.

    python3 analysis/crash-profiles/grouped-headline.py                    # print the headline and what-ifs; writes nothing
    python3 analysis/crash-profiles/grouped-headline.py --out FILE.json    # also write them to FILE.json

Reads fix-map.json (the package, greedy_by_people_hurt: every fix, cheapest per person hurt avoided first),
fix-cells.json (each fix's cut on each crash) and fixes/change-groups.json (what each fix physically changes).
It changes none of them. fix-map.py counts the same package with one_per_kind.py, which this script doesn't use, so
the two check each other. Standard library only.

TWO METHODS
  grouped   The headline: on each crash, one fix from each group counts, and the groups multiply. Two fixes that both
            slow drivers down count once; a fix that slows drivers and one that ends turning conflicts both count.
  each      A what-if: every fix that reaches a crash multiplies what the others leave, with no limit.

THE STRONGEST FIX
  Picked once for each crash and group, at the middle estimate: the fix that spares the most people hurt there.
  The low and high headlines keep that same fix and use its own low and its own high, so the range never swaps
  in a different fix. Ties go to the fix with the less hopeful low, then by id.

  A cell in fix-cells.json is every crash the fixes treat alike in one neighborhood, so a pick for the cell is a
  pick for its crashes. Its crashes can differ in how many people were killed or badly hurt; `severity_bound` shows
  the most that could matter.

THE LOW END KEEPS EVERY RISE
  One fix per group is a cap on benefits, and it must not hide harm. At the low end, some studies found more people
  hurt. The low multiplies in every such rise from every fix in the package, picked or not. Without this, picking the
  cameras (no effect at their low) would hide the 20 mph limit's low (10% more people hurt).
  The middle and high count the picked fix alone. `middle_with_rises` shows the middle with the same rule as the low:
  the rises there are traffic that filters and the cordon send to other streets.

THE RANGE
  low is every counted fix at the low end of its own study, all at once, with every rise kept. high is every one at
  its high end. So it's wider than a 95% range, and it doesn't cover the choice of groups.

  People hurt on the new transit trips that some fixes cause are taken off in full under both methods.

WHAT-IFS
  Printed beside the headline and never part of it. what_ifs() says how each one changes the inputs.

The run stops unless `grouped` gives fix-map.json's own total, low and high.
"""
import argparse
import importlib.util
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PROFILES = os.path.join(HERE, "..", "..", "out", "crash-augment", "profiles")
GROUPS = os.path.join(HERE, "fixes", "change-groups.json")
Q = ("low", "mid", "high")
PACKAGE = "greedy_by_people_hurt"
CAMERAS = "rotating-mobile-camera-coverage"
TWENTY = "twenty-mph-every-street-state-law"
CELLS = "ltn-cell-program-citywide"
METHODS = ("each", "grouped")
TOL = 0.0005  # share the recount may differ from fix-map.json by: fix-cells.json keeps four figures of each cut


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def _cells_module():
    spec = importlib.util.spec_from_file_location("fix_cells", os.path.join(HERE, "fix-cells.py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


class Model(object):
    """cells: [people hurt, KSI people]. cuts[fix]: {cell: (KSI cut, other cut) at low, mid, high, as six numbers}.
    added[fix]: people hurt a year on its new transit trips at low, mid, high. group[fix]: what it changes."""

    def __init__(self, cells, cuts, added, group, years):
        self.cells, self.cuts, self.added, self.group, self.years = cells, cuts, added, group, years

    def spared(self, ci, cut, qi):
        """People hurt one cut spares in a cell, before any other fix."""
        h, k = self.cells[ci][:2]
        return k * cut[2 * qi] + (h - k) * cut[2 * qi + 1]

    def strongest(self, ci, ids):
        """The one fix whose benefit counts for a group in a cell."""
        return min(ids, key=lambda f: (-self.spared(ci, self.cuts[f][ci], 1), self.spared(ci, self.cuts[f][ci], 0), f))

    def counted(self, order, method, group=None):
        """{cell: {group: [the fixes that count there]}}"""
        group = group or self.group
        out = {}
        for f in order:
            for ci in self.cuts[f]:
                out.setdefault(ci, {}).setdefault(group[f], []).append(f)
        if method == "grouped":
            for ci, gs in out.items():
                for g, ids in gs.items():
                    if len(ids) > 1:
                        gs[g] = [self.strongest(ci, ids)]
        elif method != "each":
            raise ValueError("no method %r" % method)
        return out

    def left(self, counted, qi, rises_from=()):
        """{cell: (share left of its KSI people, of its other people hurt)}. A fix in rises_from that isn't counted in a
        cell still adds the people its cut there says would be hurt."""
        out = {}
        for ci, gs in counted.items():
            a = b = 1.0
            for ids in gs.values():
                for f in ids:
                    c = self.cuts[f][ci]
                    a *= 1 - c[2 * qi]
                    b *= 1 - c[2 * qi + 1]
            for f in rises_from:
                if ci in self.cuts[f] and not any(f in ids for ids in gs.values()):
                    c = self.cuts[f][ci]
                    a *= 1 - min(0, c[2 * qi])
                    b *= 1 - min(0, c[2 * qi + 1])
            out[ci] = (a, b)
        return out

    def prevented(self, order, left, qi):
        """People hurt a year, less those hurt on the package's new transit trips."""
        t = 0.0
        for ci, (a, b) in left.items():
            h, k = self.cells[ci][:2]
            t += k * (1 - a) + (h - k) * (1 - b)
        return t / self.years - sum(self.added[f][qi] for f in order)

    def headline(self, order, method, group=None):
        """{low, mid, high}: people hurt a year the package prevents. The low keeps every rise."""
        got = self.counted(order, method, group)
        return {q: self.prevented(order, self.left(got, qi, order if q == "low" else ()), qi) for qi, q in enumerate(Q)}


def two_from_one_group(counted):
    """[(cell, group, fixes)] wherever a crash takes more than one fix from a group. Empty under `grouped`."""
    return [(ci, g, ids) for ci, gs in counted.items() for g, ids in gs.items() if len(ids) > 1]


def off_strongest(model, order, method):
    """[(group, cell, estimate, share left by the group's stack, by its strongest fix)] wherever a stack of one group's
    fixes leaves a crash something other than its strongest fix does alone, with every other fix's rise kept at the low.
    The strongest is worked out here from the cuts, not taken from Model.counted(). Empty under `grouped`."""
    bad = []
    for g in sorted({model.group[f] for f in order}):
        ids = [f for f in order if model.group[f] == g]
        got = model.counted(ids, method)
        for qi, q in enumerate(Q):
            for ci, stack in model.left(got, qi, ids if q == "low" else ()).items():
                here = [model.cuts[f][ci] for f in ids if ci in model.cuts[f]]
                best = max(model.spared(ci, c, 1) for c in here)
                ways = []
                for n, c in enumerate(here):
                    if model.spared(ci, c, 1) == best:
                        want = [1 - c[2 * qi], 1 - c[2 * qi + 1]]
                        for o in here[:n] + here[n + 1:] if q == "low" else ():
                            want = [w * max(1, 1 - x) for w, x in zip(want, o[:2])]
                        ways.append(want)
                if min(max(abs(x - y) for x, y in zip(stack, w)) for w in ways) > 1e-9:
                    bad.append((g, ci, q, stack, ways[0]))
    return bad


def read():
    """(Model, the package's fixes in order, fix-map.json, change-groups.json)"""
    fm, fc, cg = load(os.path.join(PROFILES, "fix-map.json")), load(os.path.join(PROFILES, "fix-cells.json")), load(GROUPS)
    decode = _cells_module().decode
    cuts, added = {}, {}
    for f, packed in fc["fixes"].items():
        d = decode(packed, len(fc["cells"]))
        cuts[f] = {ci: tuple(d["l"][2 * j:2 * j + 2] + d["m"][2 * j:2 * j + 2] + d["h"][2 * j:2 * j + 2]) for j, ci in enumerate(d["c"])}
        added[f] = [a[0] for a in packed["add"]]
    group = {f: v["group"] for f, v in cg["fixes"].items()}
    missing, unknown = sorted(set(cuts) - set(group)), sorted(set(group.values()) - set(cg["groups"]))
    if missing or unknown:
        raise SystemExit("grouped-headline: fixes with no group %s; groups not listed %s" % (missing, unknown))
    order = [s["id"] for s in fm["stacks"][PACKAGE]["steps"]]
    return Model(fc["cells"], cuts, added, group, fc["years"]), order, fm, cg


def published(fm):
    end = fm["stacks"][PACKAGE]["steps"][-1]
    return {"low": end["cumulative_hurt_avoided_low"], "mid": end["cumulative_hurt_avoided"], "high": end["cumulative_hurt_avoided_high"]}


def camera_part(model, order):
    """People hurt the rotating cameras add to the grouped headline, which rest on one study."""
    return model.headline(order, "grouped")["mid"] - model.headline([f for f in order if f != CAMERAS], "grouped")["mid"]


def scaled(model, fix, change):
    """The same model with one fix's six cuts in each cell passed through change()."""
    return Model(model.cells, dict(model.cuts, **{fix: {ci: change(c) for ci, c in model.cuts[fix].items()}}),
                 model.added, model.group, model.years)


def half(c):
    return tuple(x / 2 for x in c)


def large_cells(c):
    """Low-traffic neighborhoods at Furlong et al. 2025's result for the larger ones, 22% fewer people hurt inside (4% to
    37%), in place of 35% for all 113 (the model's low is already that 4%). Outside the neighborhoods the cut comes from
    fewer car trips and stays; inside, it is the only cut anywhere near 35%."""
    if any(0.12 < x < 0.34 for x in c[2:4]):
        raise SystemExit("grouped-headline: a low-traffic neighborhood cut of %s is neither inside nor outside one" % (c[2:4],))
    if max(c[2:4]) < 0.3:
        return c
    return c[:2] + tuple(x * 22 / 35 for x in c[2:4]) + tuple(x * 37 / 40 for x in c[4:])


def what_ifs(model, order):
    """[(name, {method: {low, mid, high}})]"""
    without = [f for f in order if f != CAMERAS]
    slow, ltn = scaled(model, TWENTY, half), scaled(model, CELLS, large_cells)
    both = scaled(slow, CELLS, large_cells)
    merge = lambda g: {f: "speed" if x == g else x for f, x in model.group.items()}  # noqa: E731
    cases = [("without rotating cameras", model, without, None),
             ("20 mph limit's effect halved", slow, order, None),
             ("low-traffic neighborhoods at 22%", ltn, order, None),
             ("those three together", both, without, None),
             ("speed and automatic braking as one group", model, order, merge("automatic braking")),
             ("speed and traffic volume as one group", model, order, merge("traffic volume"))]
    return [(name, m.headline(o, "grouped", g)) for name, m, o, g in cases]


def regrouped(model, order, cg):
    """(lowest, highest) middle headline when a fix moves to another group it could be in, one at a time, or when speed is
    counted as one group with automatic braking or with traffic volume. The headline's own low and high don't cover this."""
    groups = [dict(model.group, **{f: g}) for f in order for g in cg["fixes"][f]["could_be"]]
    groups += [{f: "speed" if x == g else x for f, x in model.group.items()} for g in ("automatic braking", "traffic volume")]
    mids = [model.headline(order, "grouped", g)["mid"] for g in [None] + groups]
    return min(mids), max(mids)


def swapped(model, order, fm):
    """(people hurt a year at the middle, cost a year, swaps) once each fix left out takes the place of the fixes it
    can't be combined with, the biggest gain first, until no swap adds anyone. The package itself picks cheapest first
    and doesn't swap, so this is what other versions of its fixes could prevent."""
    clash = {frozenset(c) for c in fm["conflicts"]}
    cost = {f["id"]: f["annual_cost"]["mid"] for f in fm["fixes"] if f.get("annual_cost")}
    total = lambda ids: model.prevented(ids, model.left(model.counted(ids, "grouped"), 1), 1)  # noqa: E731
    pool = {f for f in fm["stacks"][PACKAGE]["not_added"] if f in model.cuts} | set(order)
    cur, now, n = list(order), total(order), 0
    while True:
        best = None
        for f in sorted(pool - set(cur)):
            out = [x for x in cur if frozenset((x, f)) in clash]
            if not out:
                continue
            new = [x for x in cur if x not in out] + [f]
            t = total(new)
            if t > now + 0.05 and (best is None or t > best[0]):
                best = (t, new)
        if best is None:
            return now, sum(cost[f] for f in cur), n
        now, cur, n = best[0], best[1], n + 1


def severity_bound(model, order):
    """The grouped middle if killed and badly hurt people, and everyone else hurt, each took their own strongest fix."""
    left = {}
    for ci, gs in model.counted(order, "each").items():
        a = b = 1.0
        for ids in gs.values():
            a *= 1 - max(model.cuts[f][ci][2] for f in ids)
            b *= 1 - max(model.cuts[f][ci][3] for f in ids)
        left[ci] = (a, b)
    return model.prevented(order, left, 1)


def fixes_per_person(model, order, method):
    """Fixes that count on the average person hurt, at the middle: those whose cut there isn't zero."""
    n = sum(model.cells[ci][0] * sum(1 for ids in gs.values() for f in ids if any(model.cuts[f][ci][2:4]))
            for ci, gs in model.counted(order, method).items())
    return n / sum(c[0] for c in model.cells)


def results():
    model, order, fm, cg = read()
    base = sum(c[0] for c in model.cells) / model.years
    without = [f for f in order if f != CAMERAS]
    pub = published(fm)
    here = model.headline(order, "grouped")
    for q in Q:
        if abs(here[q] - pub[q]) > max(0.5, TOL * abs(pub[q])):
            raise SystemExit("grouped-headline: the count here gives %.2f at %s; fix-map.json has %s" % (here[q], q, pub[q]))
    mid = model.headline(order, "grouped")["mid"]
    moves = []
    for f in order:
        for g in cg["fixes"][f]["could_be"]:
            moves.append({"fix": f, "from": model.group[f], "to": g,
                          "change": model.headline(order, "grouped", dict(model.group, **{f: g}))["mid"] - mid})
    names = sorted(cg["groups"])
    size = lambda r: (-abs(r["change"]), str(r))  # noqa: E731
    return {
        "people_hurt_a_year": base,
        "headline": {m: {"with_cameras": model.headline(order, m), "without_cameras": model.headline(without, m)} for m in METHODS},
        "camera_part": camera_part(model, order),
        "fixes_per_person": {m: fixes_per_person(model, order, m) for m in METHODS},
        "group_alone": {g: model.headline([f for f in order if model.group[f] == g], "grouped") for g in names},
        "group_fixes": {g: [f for f in order if model.group[f] == g] for g in names},
        "moves": sorted(moves, key=size), "regrouped": regrouped(model, order, cg), "what_ifs": [dict(h, name=n) for n, h in what_ifs(model, order)],
        "checks": {"middle_with_rises": model.prevented(order, model.left(model.counted(order, "grouped"), 1, order), 1),
                   "severity_bound": severity_bound(model, order)},
    }


def rounded(x):
    if isinstance(x, dict):
        return {k: rounded(v) for k, v in x.items()}
    if isinstance(x, list):
        return [rounded(v) for v in x]
    return round(x, 2) if isinstance(x, float) else x


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--out", help="also write the results here as JSON")
    a = ap.parse_args()
    r = results()
    base = r["people_hurt_a_year"]
    show = lambda v: "%s (%.0f%%)" % (format(round(v), ","), 100 * v / base)  # noqa: E731
    print("People hurt a year the full package prevents, of %s: middle, low to high" % format(round(base), ","))
    for m, name in (("grouped", "Strongest fix in each group"), ("each", "If every fix multiplied")):
        for k, cams in (("with_cameras", "with rotating cameras"), ("without_cameras", "without them")):
            h = r["headline"][m][k]
            print("  %-29s %-22s %s, %s to %s" % (name, cams, show(h["mid"]), show(h["low"]), show(h["high"])))
    print("The rotating cameras' part of the headline: %.1f" % r["camera_part"])
    print("Fixes counted on the average person hurt: %.2f grouped, %.2f if every fix multiplied" % (r["fixes_per_person"]["grouped"], r["fixes_per_person"]["each"]))
    print("Each group alone, grouped, middle:")
    for g, h in sorted(r["group_alone"].items(), key=lambda x: -x[1]["mid"]):
        print("  %-18s %6.1f  %s" % (g, h["mid"], ", ".join(r["group_fixes"][g])))
    print("Moving a fix to another group it fits, change in the grouped middle:")
    for x in r["moves"][:8]:
        print("  %+6.1f  %s: %s to %s" % (x["change"], x["fix"], x["from"], x["to"]))
    print("What-ifs for the grouped count, not in the headline:")
    for x in r["what_ifs"]:
        print("  %-42s %s, %s to %s" % (x["name"], show(x["mid"]), show(x["low"]), show(x["high"])))
    print("Middle under other groupings: %s to %s" % tuple(show(x) for x in r["regrouped"]))
    print("Checks: %s" % json.dumps(rounded(r["checks"])))
    if a.out:
        with open(a.out, "w", encoding="utf-8") as f:
            f.write(json.dumps(rounded(r), indent=1, sort_keys=True) + "\n")


if __name__ == "__main__":
    sys.exit(main())
