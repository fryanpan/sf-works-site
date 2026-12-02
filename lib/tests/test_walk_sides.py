#!/usr/bin/env python3
"""Tests for the sided walking graph in tools/travel/residents-travel.py (corner_costs(), Net with sides).

    ~/.venvs/sf-works-geo/bin/python lib/tests/test_walk_sides.py   # Net needs numpy

Shows that going straight through a corner crosses one leg, the easier one, that turning onto the near side crosses
nothing, and that reaching the far corner of a busy street costs its crossing whichever way round, so a walk that
turns onto a busy street and off it again pays for crossing it.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "lib"))
import unittest  # noqa: E402

from lib import paths  # noqa: E402

RT = paths.load("residents-travel.py", "residents_travel")
SHARE = {"BIG ST": 0.2, "SMALL ST": 0.9}


class FakeNet:
    """What corner_costs() and Net read from a ComfortNetwork: pairs, walk_role, mot(), score(), crossing() and
    left_turn(). Blocks in
    `outbound` read as stopped when scored alone, as comfort.crossing() reads a one-way street's outbound leg."""
    pairs = {}

    def __init__(self, B, outbound=()):
        self.B = B
        self.outbound = set(outbound)
        self.walk_role = [False] * len(B["cnn"])

    def left_turn(self, j, p, k, legs):
        return {"share": 0.5}

    def mot(self, k):
        return 100.0

    def score(self, i, mode):
        return 0.95

    def crossing(self, mode, j, p, g):
        if set(g) <= self.outbound:
            return {"share": None, "control": "stop"}
        return {"share": SHARE[self.B["name"][g[0]]], "control": "none"}


def plus():
    """Corner 0 at the centre, legs east (block 0, BIG), north (1, SMALL), west (2, BIG), south (3, SMALL). West runs
    from its outer end to the centre (a = 3, b = 0), the rest from the centre outward (a = 0)."""
    x0, y0 = -12240000, 3776000
    runs = [[(x0, y0), (x0 + 100, y0)], [(x0, y0), (x0, y0 + 100)], [(x0 - 100, y0), (x0, y0)],
            [(x0, y0), (x0, y0 - 100)]]
    d, cx, cy = [], 0, 0
    for run in runs:
        for x, y in run:
            d += [x - cx, y - cy]
            cx, cy = x, y
    B = {"cnn": ["0", "1", "2", "3"], "name": ["BIG ST", "SMALL ST", "BIG ST", "SMALL ST"], "a": [0, 0, 3, 0],
         "b": [1, 2, 0, 4], "ft": [300] * 4}
    return {"nodes": 5, "blocks": B, "lines": {"n": [2] * 4, "d": d}}


class Corner(unittest.TestCase):
    def setUp(self):
        S = plus()
        self.wedge, cost = RT.corner_costs(S, FakeNet(S["blocks"]), "walk")
        self.cost = cost[0]

    def c(self, i, si, k, sk):
        return self.cost.get((self.wedge[(i, 0, si)], self.wedge[(k, 0, sk)]), 1.0)

    def test_wedges(self):
        # leaving east (a to b), its left (side 0) is the north-east wedge, which is north's right (side 1)
        self.assertEqual(self.wedge[(0, 0, 0)], self.wedge[(1, 0, 1)])

    def test_straight_crosses_one_leg(self):
        # along BIG St east to west on the north side crosses SMALL St's north leg. West runs a = 3 to b = 0
        # (eastward), so its north side is its left, side 0, the north-west wedge (the p == b branch).
        self.assertEqual(self.wedge[(2, 0, 0)], self.wedge[(1, 0, 0)])
        self.assertAlmostEqual(self.c(0, 0, 2, 0), 0.9)
        # along SMALL St north to south crosses BIG St
        self.assertAlmostEqual(self.c(1, 0, 3, 1), 0.2)

    def test_turn_on_the_near_side_is_free(self):
        self.assertEqual(self.c(0, 0, 1, 1), 1.0)

    def test_far_corner_pays_the_busy_street(self):
        # north-east wedge to south-west wedge: two legs either way, each way crossing BIG St
        ne = self.wedge[(0, 0, 0)]
        sw = self.wedge[(3, 0, 1)]
        self.assertAlmostEqual(self.cost[(ne, sw)], 0.2)
        # north-east to north-west: across SMALL St's north leg, not round by BIG St twice
        nw = self.wedge[(1, 0, 0)]
        self.assertEqual(sw, self.wedge[(2, 0, 1)])
        self.assertAlmostEqual(self.cost[(ne, nw)], 0.9)

    def test_switching_sides_of_your_own_street(self):
        # arrive on east, north side, leave west on the south side (west's side 1): crosses SMALL north and BIG
        # west, or BIG east and SMALL south: 0.2 either way
        self.assertAlmostEqual(self.c(0, 0, 2, 1), 0.2)


class OneWay(unittest.TestCase):
    def test_outbound_leg_is_not_free(self):
        # BIG St one-way westward: its west leg alone reads as stopped; the corner scores it with the east leg
        S = plus()
        wedge, cost = RT.corner_costs(S, FakeNet(S["blocks"], outbound=[2]), "walk")
        ne, nw = wedge[(0, 0, 0)], wedge[(1, 0, 0)]
        sw = wedge[(3, 0, 1)]
        self.assertAlmostEqual(cost[0][(nw, sw)], 0.2)   # across BIG St's west leg
        self.assertAlmostEqual(cost[0][(ne, sw)], 0.2)


class OneArmStopped(unittest.TestCase):
    def test_stopped_arm_reads_with_its_street(self):
        # BIG St's west arm alone is flagged stopped (a stop share), its east arm isn't: traffic from the east drives
        # through the west crosswalk, so the corner takes the street's uncontrolled share, not the arm's stop share
        class Fake(FakeNet):
            def crossing(self, mode, j, p, g):
                if set(g) == {2}:
                    return {"share": 0.95, "control": "stop"}
                return FakeNet.crossing(self, mode, j, p, g)
        S = plus()
        wedge, cost = RT.corner_costs(S, Fake(S["blocks"]), "walk")
        self.assertAlmostEqual(cost[0][(wedge[(1, 0, 0)], wedge[(3, 0, 1)])], 0.2)   # across BIG St's west leg


class Graph(unittest.TestCase):
    def test_net_sides(self):
        S = plus()
        S["blocks"]["role"] = [0] * 4
        net = RT.Net(S, FakeNet(S["blocks"]), "walk")
        self.assertEqual(net.nv, 5 + 4 * 4)
        # each block's two sides arrive at its far corner
        self.assertEqual(net.arrive[5 + 4 * 0 + 0], 1)
        self.assertEqual(net.arrive[5 + 4 * 0 + 2 + 1], 0)
        # from east block (arriving at 0) to west block: the cheapest edge pays SMALL St (0.9), never BIG St only
        pairs = {}
        for u, v, c in zip(net.src, net.dst, net.comf):
            if 5 <= u < 9 and 13 <= v < 17:
                pairs[(u, v)] = c
        arriving = [5 + 2 + sd for sd in (0, 1)]   # east block b to a arrives at 0
        leaving = [13 + 2 + sd for sd in (0, 1)]   # west block (a = 3, b = 0) leaves 0 going b to a
        got = {(u, v): pairs[(u, v)] for u in arriving for v in leaving}
        self.assertAlmostEqual(max(got.values()), 0.9)
        self.assertAlmostEqual(min(got.values()), 0.2)
        bike = RT.Net(S, FakeNet(S["blocks"]), "bike", sides=False)
        self.assertEqual(bike.nv, 5 + 2 * 4)
        # a left takes its left-turn share (the fake's 0.5) and nothing else does: four lefts at a plus
        self.assertEqual(sum(1 for t in bike.turns.values() if t == "L"), 4)
        self.assertEqual(sum(1 for c in bike.comf if abs(c - 0.5) < 1e-9), 4)


class ThroughByGeometry(unittest.TestCase):
    """Bike crossings are keyed on the corner's legs, not street names (Fable review, 2026-12-01)."""

    def test_name_change_still_crosses(self):
        S = plus()
        S["blocks"]["name"][2] = "OTHER ST"   # BIG St becomes OTHER St west of the corner
        net = FakeNet(S["blocks"])
        SHARE["OTHER ST"] = 0.6
        cross = RT.crossing_shares(S, net, "bike")
        self.assertAlmostEqual(cross[(0, 0, 2)], 0.9)   # east to west crosses SMALL St
        self.assertAlmostEqual(cross[(1, 0, 3)], 0.2)   # north to south crosses BIG St's east leg and OTHER St
        self.assertNotIn((0, 0, 1), cross)              # a right turn crosses nothing

    def test_t_name_change(self):
        # a T: east BIG, west OTHER (the name changes along the top), stem SMALL to the south
        S = plus()
        B = S["blocks"]
        keep = [0, 2, 3]
        n = {k: [B[k][i] for i in keep] for k in B}
        n["name"] = ["BIG ST", "OTHER ST", "SMALL ST"]
        n["a"], n["b"] = [0, 3, 0], [1, 0, 4]
        d, cx, cy, runs = [], 0, 0, []
        x0, y0 = -12240000, 3776000
        for run in ([(x0, y0), (x0 + 100, y0)], [(x0 - 100, y0), (x0, y0)], [(x0, y0), (x0, y0 - 100)]):
            for x, y in run:
                d += [x - cx, y - cy]
                cx, cy = x, y
        S = {"nodes": 5, "blocks": n, "lines": {"n": [2] * 3, "d": d}}
        cross = RT.crossing_shares(S, FakeNet(n), "bike")
        self.assertAlmostEqual(cross[(0, 0, 1)], 0.9)   # along the top crosses the stem, as a same-name move does

    def test_levels_round(self):
        class Fake(FakeNet):
            def score(self, i, mode):
                return 0.987
        S = plus()
        net = RT.Net(S, Fake(S["blocks"]), "walk")
        self.assertIn(99, set(net.level.tolist()))     # 98.7 rounds to 99, not down to 98
        self.assertNotIn(98, set(net.level.tolist()))


class StraightAcross(unittest.TestCase):
    def test_picks_the_opposite_leg(self):
        import math
        bear = {(0, 9): (0.0, 0.0), (1, 9): (math.radians(178), 0.0), (2, 9): (math.radians(90), 0.0),
                (3, 9): (math.radians(140), 0.0)}
        self.assertEqual(RT.straight_across([0], [0, 1, 2, 3], bear, 9), 1)
        self.assertIsNone(RT.straight_across([0], [0, 2, 3], bear, 9))   # 140 degrees is 40 off straight


if __name__ == "__main__":
    unittest.main()
