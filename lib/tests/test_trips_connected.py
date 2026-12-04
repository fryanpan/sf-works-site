#!/usr/bin/env python3
"""Tests for trips possible on calm streets (analysis/crash-profiles/trips-connected.py): the 25% detour rule and
Mekuria's 1,760 ft sensitivity on a made-up network, a barred crossing breaking a route, a calm block that's missing
breaking it, the straight-through moves, and how several fix states merge for a stack.

    python3 lib/tests/test_trips_connected.py      # the routing tests need numpy and scipy, else they skip

No network, no repo data.
"""
import importlib.util
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, ROOT)
_spec = importlib.util.spec_from_file_location("trips_connected", os.path.join(ROOT, "analysis", "crash-profiles", "trips-connected.py"))
TC = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(TC)
try:
    import numpy  # noqa: F401
    import scipy  # noqa: F401
    ROUTING = True
except ImportError:
    ROUTING = False


def streets(detour_ft):
    """A ST runs from corner 0 through corner 1 to corner 2 (blocks 0 and 1, 500 ft each). B ST crosses it at corner 1
    (blocks 2 and 3). C ST is a way round from corner 0 to corner 2 through corner 5 (blocks 4 and 5), detour_ft in all.
    Block 6 is a stairway (walk role) from corner 2 to corner 6."""
    names = ["A ST", "A ST", "B ST", "B ST", "C ST", "C ST", "STAIRS"]
    a = [0, 1, 1, 1, 0, 5, 2]
    b = [1, 2, 3, 4, 5, 2, 6]
    ft = [500, 500, 300, 300, detour_ft / 2, detour_ft / 2, 200]
    return {"nodes": 7, "roles": ["main", "walk"],
            "blocks": {"cnn": [str(i) for i in range(7)], "name": names, "a": a, "b": b, "ft": ft,
                       "role": [0, 0, 0, 0, 0, 0, 1]}}


def at(S):
    out = {}
    B = S["blocks"]
    for i in range(len(B["cnn"])):
        out.setdefault(B["a"][i], []).append(i)
        out.setdefault(B["b"][i], []).append(i)
    return out


class Moves(unittest.TestCase):
    def test_straight_through_crosses_the_cross_street(self):
        S = streets(1200)
        mv = TC.straight_moves(S["blocks"], at(S))
        self.assertIn((0, 1, 1, ((2, 3),)), mv)
        self.assertIn((1, 1, 0, ((2, 3),)), mv)
        # B ST going straight through corner 1 crosses A ST
        self.assertIn((2, 1, 3, ((0, 1),)), mv)
        # C ST meets A ST at corner 2, but A ST doesn't go straight on there
        self.assertFalse([m for m in mv if m[1] == 2 and m[0] == 1])


class Merge(unittest.TestCase):
    def test_merge_rules(self):
        m = TC.merge_kw([{"factor": {1: 0.7}, "cut": {1: 2.0}, "traffic": 0.99, "signal": [5], "lanes": {3: (2, 1)}},
                         {"factor": {1: 0.5, 2: 0.9}, "cut": {1: 3.0}, "traffic": 0.98, "signal": [4, 5], "separated": [7],
                          "lanes": {3: (1, 1)}, "slow_cut": 1.8}])
        self.assertEqual(m["factor"], {1: 0.5, 2: 0.9})       # a block keeps its lowest traffic factor
        self.assertEqual(m["cut"], {1: 3.0})                  # and its biggest speed cut
        self.assertAlmostEqual(m["traffic"], 0.99 * 0.98)     # citywide cuts multiply
        self.assertEqual(m["signal"], [4, 5])                 # corner changes pool
        self.assertEqual(m["separated"], [7])
        self.assertEqual(m["lanes"], {3: (1, 1)})
        self.assertEqual(m["slow_cut"], 1.8)


@unittest.skipUnless(ROUTING, "needs numpy and scipy")
class Routing(unittest.TestCase):
    def run_pair(self, detour_ft, calm="1111111", bad=(), mode="walk"):
        S = streets(detour_ft)
        mv = TC.straight_moves(S["blocks"], at(S))
        bad_ix = [k for k, m in enumerate(mv) if (m[0], m[1], m[2]) in bad]
        a25, amk = TC.connect(S, mode, mv, calm, bad_ix, [0], [2], [1000.0])
        return bool(a25[0]), bool(amk[0])

    def test_all_calm_connects(self):
        self.assertEqual(self.run_pair(5000), (True, True))

    def test_detour_within_25_percent(self):
        # A ST's second block isn't calm: the way round C ST is 1,200 ft, 20% longer
        self.assertEqual(self.run_pair(1200, calm="1011111"), (True, True))

    def test_detour_over_25_percent(self):
        # 1,300 ft is 30% longer: out at 25%, in under Mekuria's 1,760 ft allowance
        self.assertEqual(self.run_pair(1300, calm="1011111"), (False, True))
        self.assertEqual(self.run_pair(3000, calm="1011111"), (False, False))

    def test_barred_crossing_breaks_the_route(self):
        # going straight across B ST at corner 1 is barred, so the trip needs the way round
        self.assertEqual(self.run_pair(1300, bad={(0, 1, 1)}), (False, True))
        self.assertEqual(self.run_pair(1240, bad={(0, 1, 1)}), (True, True))

    def test_bikes_skip_stairways(self):
        S = streets(5000)
        mv = TC.straight_moves(S["blocks"], at(S))
        a25, _ = TC.connect(S, "bike", mv, "1111111", [], [0, 0], [2, 6], [1000.0, 1200.0])
        self.assertEqual([bool(x) for x in a25], [True, False])


if __name__ == "__main__":
    unittest.main()
