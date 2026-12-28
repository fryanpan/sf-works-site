#!/usr/bin/env python3
"""Tests that the grouped injury headline counts one fix from each group on each crash.

    python3 analysis/crash-profiles/tests/test_grouped_headline.py
    STACK_METHOD=each python3 analysis/crash-profiles/tests/test_grouped_headline.py    # every fix counting: the two guards fail

The guards run on the real package and on made-up crashes. The made-up ones also show each guard catching
a count where every fix multiplies. fix-map.py counts with one_per_kind.py, so the tests hold that to the made-up crashes too."""
import importlib.util
import json
import os
import re
import subprocess
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(os.path.dirname(HERE), "grouped-headline.py")
_spec = importlib.util.spec_from_file_location("grouped_headline", SCRIPT)
G = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(G)
sys.path.insert(0, os.path.dirname(HERE))
import one_per_kind as O1  # noqa: E402
METHOD = os.environ.get("STACK_METHOD", "grouped")
MODEL, ORDER, FIX_MAP, CHANGE = G.read()
with open(os.path.join(G.PROFILES, "fix-groups.json"), encoding="utf-8") as _f:
    CITY_ORDERS = {name: places["SF"] for name, places in json.load(_f)["orders"].items()}

# Every counted fix's group, on purpose a second copy: moving a fix or adding a group has to be done here too.
PINNED = {
    "automatic braking": """
        aeb-fleet-and-mandate""",
    "impairment": """
        alcohol-tax-increase bac-limit-0-05 dui-checkpoints-and-limits ignition-interlocks-all-offenders
        late-night-transit mass-media-with-dui-enforcement publicized-sobriety-checkpoints
        random-breath-testing ride-hail-and-safe-ride-home""",
    "separation": """
        median-refuge-island red-transit-lanes separated-path-roundabout""",
    "signals and stops": """
        all-red-clearance all-way-stop-conversion countdown-signals dilemma-zone-detection
        new-traffic-signal pedestrian-hybrid-beacon red-light-cameras signal-head-visibility
        stop-as-yield-law stop-warning-beacons yellow-change-interval-standard""",
    "speed": """
        area-wide-engineered-20mph-zones citywide-default-20mph citywide-signal-retiming-safe-speed
        citywide-speed-camera-network corridor-traffic-calming-through-roads fixed-speed-cameras
        isa-new-vehicles-mandate lane-narrowing-same-lanes lane-reduction-road-diet lower-speed-limits
        mini-roundabout-traffic-circle neighbourhood-signed-20mph-zones raised-crosswalk-or-intersection
        raised-side-street-crossing rotating-mobile-camera-coverage roundabout-conversion
        speed-feedback-signs twenty-mph-every-street-state-law vertical-calming-residential""",
    "traffic volume": """
        area-cordon-congestion-charge circulation-plan-sectors citywide-per-mile-charge
        local-access-main-streets ltn-cell-program-citywide ltn-cells-calmed-bike-corridors
        muni-corridor-package muni-frequency-10pct muni-signal-priority parking-cash-out-enforced
        quick-build-separated-lane school-streets-citywide-program slow-streets-network
        street-hierarchy-through-network""",
    "turning conflicts": """
        curbed-median exclusive-pedestrian-phase leading-pedestrian-interval
        left-turn-calming-hardened-centerline left-turn-lane-channelisation left-turn-restrictions
        no-turn-on-red protected-left-turn-phase split-phase-bike-signal""",
    "visibility": """
        citywide-daylighting-every-corner curb-extension-tighter-corner daylighting-hardened
        high-visibility-crosswalk parking-removal-near-junctions-and-on-bike-routes
        rectangular-rapid-flashing-beacon setback-stop-line-and-bike-box single-colored-bike-crossing
        street-lighting-upgrade truncated-cycle-track""",
}


def cut(low, mid, high):
    return (low, low, mid, mid, high, high)


def planted():
    """100 people hurt in crash 0 and 50 in crash 1, over one year. Two fixes slow drivers down, one adds light."""
    cuts = {"cameras": {0: cut(0.0, 0.2, 0.3)}, "humps": {0: cut(0.1, 0.15, 0.5), 1: cut(0.1, 0.15, 0.5)}, "light": {0: cut(0.1, 0.1, 0.1)}}
    return G.Model([[100, 10], [50, 0]], cuts, {f: [0, 0, 0] for f in cuts},
                   {"cameras": "speed", "humps": "speed", "light": "visibility"}, 1), ["cameras", "humps", "light"]


class Guards(unittest.TestCase):
    def test_no_crash_takes_two_effects_from_one_group(self):
        bad = G.two_from_one_group(MODEL.counted(ORDER, METHOD))
        self.assertEqual(len(bad), 0, "%d crash cells take two or more fixes from one group; first: %s" % (len(bad), bad[:1]))

    def test_a_one_group_stack_is_its_strongest_fix(self):
        bad = G.off_strongest(MODEL, ORDER, METHOD)
        self.assertEqual(len(bad), 0, "%d one-group stacks differ from their strongest fix; first: %s" % (len(bad), bad[:1]))

    def test_the_guards_catch_every_fix_counting(self):
        m, order = planted()
        self.assertEqual(G.two_from_one_group(m.counted(order, "each")), [(0, "speed", ["cameras", "humps"])])
        self.assertEqual({(g, ci) for g, ci, _, _, _ in G.off_strongest(m, order, "each")}, {("speed", 0)})
        self.assertEqual(G.two_from_one_group(m.counted(order, "grouped")), [])
        self.assertEqual(G.off_strongest(m, order, "grouped"), [])


def by_hand(order, qi):
    """The grouped headline worked out here from the cuts and the pinned groups, sharing no counting code with the script."""
    group = {f: g for g, ids in PINNED.items() for f in ids.split()}
    here = {}
    for f in order:
        for ci, c in MODEL.cuts[f].items():
            here.setdefault(ci, {}).setdefault(group[f], []).append((f, c))
    total = 0.0
    for ci, gs in here.items():
        h, k = MODEL.cells[ci][:2]
        a = b = 1.0
        for fixes in gs.values():
            rank = sorted(fixes, key=lambda x: (-(k * x[1][2] + (h - k) * x[1][3]), k * x[1][0] + (h - k) * x[1][1], x[0]))
            a, b = a * (1 - rank[0][1][2 * qi]), b * (1 - rank[0][1][2 * qi + 1])
            for _, c in rank[1:] if qi == 0 else ():
                a, b = a * max(1, 1 - c[0]), b * max(1, 1 - c[1])
        total += k * (1 - a) + (h - k) * (1 - b)
    return total / MODEL.years - sum(MODEL.added[f][qi] for f in order)


class Printed(unittest.TestCase):
    def test_the_printed_headline_is_the_grouped_count(self):
        out = subprocess.run([sys.executable, SCRIPT], check=True, capture_output=True, text=True).stdout
        rows = [ln for ln in out.split("\n") if ln.strip().startswith("Strongest fix in each group")]
        self.assertEqual(len(rows), 2)
        for row, order in zip(rows, (ORDER, [f for f in ORDER if f != G.CAMERAS])):
            got = [int(x.replace(",", "")) for x in re.findall(r"([\d,]+) \(", row)]
            self.assertEqual(got, [round(by_hand(order, qi)) for qi in (1, 0, 2)], row)


def built(m):
    """one_per_kind.py's count over a made-up model."""
    real = O1.groups_of
    O1.groups_of = lambda ids: {f: m.group[f] for f in ids}
    try:
        fixes = {f: {q: (sorted(c), [1 - c[i][2 * j] for i in sorted(c)], [1 - c[i][2 * j + 1] for i in sorted(c)])
                     for j, q in enumerate(G.Q)} for f, c in m.cuts.items()}
        ksi, hurt = [c[1] for c in m.cells], [c[0] for c in m.cells]
        return O1.Count(ksi, [h - k for h, k in zip(hurt, ksi)], fixes, {f: {q: (0, 0) for q in G.Q} for f in fixes}, [""] * len(hurt), 1)
    finally:
        O1.groups_of = real


class Package(unittest.TestCase):
    """The package is chosen with one fix of each kind counted: every step adds someone, and no budget beats the whole."""

    def test_no_step_adds_nobody(self):
        for name, st in FIX_MAP["stacks"].items():
            if not isinstance(st, dict) or not st.get("ranked_by"):
                continue
            j = "ksi" if "ksi" in name else "hurt"
            was = 0.0
            for x in st["steps"]:
                now = x["cumulative_%s_avoided" % j]
                self.assertGreater(now, was, "%s: %s adds no one" % (name, x["id"]))
                was = now
        for name, o in CITY_ORDERS.items():
            for m, j in (("h", 1), ("k", 2)):
                self.assertEqual([r[0] for r in o[m] if r[j] <= 0], [], "%s, %s: fixes that add no one" % (name, m))

    def test_no_budget_beats_the_whole_package(self):
        for name, st in FIX_MAP["stacks"].items():
            if not isinstance(st, dict) or not st.get("ranked_by"):
                continue
            j = "ksi_avoided" if "ksi" in name else "hurt_avoided"
            for b in st["at_budgets"]:
                self.assertLessEqual(b[j], st["steps"][-1]["cumulative_" + j] + 0.01, "%s at $%d" % (name, b["budget"]))

    def test_nothing_that_fits_beside_the_package_was_left_out(self):
        """A left-out fix that conflicts with none in the package adds no one on top of it. One that conflicts may still
        prevent more in place of a cheaper one: swapped() counts that."""
        clash = {frozenset(x) for x in FIX_MAP["conflicts"]}
        end = MODEL.headline(ORDER, "grouped")["mid"]
        for f in sorted(set(FIX_MAP["stacks"][G.PACKAGE]["not_added"]) & set(MODEL.cuts)):
            if not any(frozenset((f, x)) in clash for x in ORDER):
                self.assertLess(MODEL.headline(ORDER + [f], "grouped")["mid"] - end, O1.FLOOR[0] + 0.01, f)

    def test_the_pick_leaves_out_what_adds_nobody(self):
        m, order = planted()
        m.cuts["bumps"], m.group["bumps"] = {0: cut(0.0, 0.1, 0.2)}, "speed"          # cameras are stronger on crash 0
        m.cuts["glare"], m.group["glare"] = {1: cut(-0.2, -0.1, 0.0)}, "visibility"   # adds injuries
        m.cuts["bans"], m.group["bans"] = {1: cut(0.0, 0.3, 0.4)}, "turning conflicts"
        price = {"cameras": 1, "humps": 2, "light": 1, "bumps": 9, "glare": 1, "bans": 1}
        c = built(m)
        self.assertEqual(c.choose(m.cuts, 0, price, set()), ["cameras", "bans", "light", "humps"])
        self.assertEqual(c.choose(m.cuts, 0, price, {("bans", "light"), ("light", "bans")}), ["cameras", "bans", "humps"])
        self.assertEqual(c.order(m.cuts, 0, price)[-2:], ["bumps", "glare"])

    def test_swaps_to_other_versions_prevent_more(self):
        hurt, cost, n = G.swapped(MODEL, ORDER, FIX_MAP)
        end = FIX_MAP["stacks"][G.PACKAGE]["steps"][-1]
        self.assertGreater(n, 0)
        self.assertGreater(hurt, MODEL.headline(ORDER, "grouped")["mid"])
        self.assertGreater(cost, end["cumulative_annual_cost"])

    def test_other_groupings_hold_the_headline(self):
        low, high = G.regrouped(MODEL, ORDER, CHANGE)
        self.assertLess(low, MODEL.headline(ORDER, "grouped")["mid"])
        self.assertGreater(high, MODEL.headline(ORDER, "grouped")["mid"])


class Counting(unittest.TestCase):
    def test_groups_multiply_and_a_group_does_not(self):
        m, order = planted()
        self.assertAlmostEqual(m.headline(order, "grouped")["mid"], 100 * (1 - 0.8 * 0.9) + 50 * 0.15)
        self.assertAlmostEqual(m.headline(order, "each")["mid"], 100 * (1 - 0.8 * 0.85 * 0.9) + 50 * 0.15)

    def test_the_range_keeps_the_fix_picked_at_the_middle(self):
        # humps have the better low and the better high, but cameras are strongest at the middle in crash 0
        m, order = planted()
        h = m.headline(order, "grouped")
        self.assertAlmostEqual(h["low"], 100 * (1 - 1.0 * 0.9) + 50 * 0.1)
        self.assertAlmostEqual(h["high"], 100 * (1 - 0.7 * 0.9) + 50 * 0.5)

    def test_the_low_keeps_a_rise_the_pick_would_hide(self):
        m, order = planted()
        m.cuts["humps"] = {ci: cut(-0.1, 0.15, 0.5) for ci in (0, 1)}
        h = m.headline(order, "grouped")
        self.assertAlmostEqual(h["low"], 100 * (1 - 1.0 * 1.1 * 0.9) + 50 * -0.1)
        self.assertAlmostEqual(h["mid"], 100 * (1 - 0.8 * 0.9) + 50 * 0.15)

    def test_the_order_of_the_fixes_does_not_matter(self):
        m, order = planted()
        self.assertEqual(m.headline(order, "grouped"), m.headline(order[::-1], "grouped"))

    def test_the_published_count_is_the_grouped_one(self):
        got, want = MODEL.headline(ORDER, "grouped"), G.published(FIX_MAP)
        for q in G.Q:
            self.assertAlmostEqual(got[q], want[q], delta=0.5)

    def test_every_published_step_is_the_grouped_count(self):
        steps = FIX_MAP["stacks"][G.PACKAGE]["steps"]
        for n in range(1, len(ORDER) + 1):
            self.assertAlmostEqual(MODEL.headline(ORDER[:n], "grouped")["mid"], steps[n - 1]["cumulative_hurt_avoided"], delta=0.5, msg=ORDER[n - 1])

    def test_one_fix_alone_is_its_own_effect(self):
        own = {f["id"]: f["hurt_avoided_per_year"] for f in FIX_MAP["fixes"]}
        for f in ORDER:
            for q, v in MODEL.headline([f], "grouped").items():
                self.assertAlmostEqual(v, own[f][q], delta=max(0.05, 0.001 * abs(own[f][q])), msg="%s %s" % (f, q))

    def test_the_explorers_groups_are_these(self):
        self.assertEqual(FIX_MAP["counting"]["change_groups"], {f: CHANGE["fixes"][f]["group"] for f in MODEL.cuts})

    def test_the_builders_count_agrees(self):
        """one_per_kind.py, which fix-map.py and fix-groups.py count with, on the made-up crashes, a rise among them."""
        m, order = planted()
        m.cuts["humps"] = {0: cut(-0.1, 0.15, 0.5), 1: cut(-0.1, 0.15, 0.5)}
        count = built(m)
        for ids in (order, order[::-1], ["light", "humps"]):
            for q in G.Q:
                self.assertAlmostEqual(count.total(ids, q)[0], m.headline(ids, "grouped")[q])
                rows, _ = count.replay(ids, q)
                self.assertAlmostEqual(sum(r[0] for r in rows), m.headline(ids, "grouped")[q])
        self.assertEqual(count.order(order, 0, {"cameras": 1, "humps": 2, "light": 1}), ["cameras", "light", "humps"])
        left = count.start("mid")
        for f in order:
            self.assertAlmostEqual(left.gain(f)[0], left.add(f)[0])

    def test_every_fix_is_in_its_pinned_group(self):
        self.assertEqual(sorted(CHANGE["groups"]), sorted(PINNED))
        self.assertEqual({f: v["group"] for f, v in CHANGE["fixes"].items()}, {f: g for g, ids in PINNED.items() for f in ids.split()})

    def test_every_counted_fix_has_a_reason(self):
        self.assertEqual(set(MODEL.cuts) - set(CHANGE["fixes"]), set())
        for f, v in CHANGE["fixes"].items():
            self.assertTrue(v["reason"], f)
            self.assertLessEqual(set(v["could_be"]), set(CHANGE["groups"]) - {v["group"]}, f)

    def test_a_plain_run_writes_nothing(self):
        paths = [os.path.join(G.PROFILES, n) for n in sorted(os.listdir(G.PROFILES))]
        before = [(p, os.stat(p).st_mtime_ns) for p in paths]
        subprocess.run([sys.executable, SCRIPT], check=True, stdout=subprocess.DEVNULL)
        self.assertEqual(before, [(os.path.join(G.PROFILES, n), os.stat(os.path.join(G.PROFILES, n)).st_mtime_ns) for n in sorted(os.listdir(G.PROFILES))])


if __name__ == "__main__":
    unittest.main()
