#!/usr/bin/env python3
"""Tests for the trip graph in tools/travel/residents-travel.py (Net) after Bryan's 2026-12-08 ruling: comfort scores
blocks only, a corner sets no share, and walking counts by time only.

    ~/.venvs/sf-works-geo/bin/python lib/tests/test_walk_sides.py   # Net needs numpy

The fake network still offers a busy crossing (0.2) and a hard left (0.5), the shares the old corner models gave, so
a graph that read either would fail here.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "lib"))
import unittest  # noqa: E402

from lib import paths  # noqa: E402

try:
    import numpy  # noqa: F401
    HAVE_NUMPY = True
except ImportError:
    HAVE_NUMPY = False

RT = paths.load("residents-travel.py", "residents_travel")


class FakeNet:
    """What Net reads from a ComfortNetwork: pairs, walk_role, outbound, bikeways, mot() and score(), plus the old
    corner calls (crossing(), left_turn()) answering with low shares that no route may pick up."""
    pairs = {}
    outbound = set()
    bikeways = {}

    def __init__(self, B, share=None):
        self.B = B
        self.walk_role = [False] * len(B["cnn"])
        self.share = share or {}

    def left_turn(self, j, p, k, legs):
        return {"share": 0.5}

    def mot(self, k):
        return 100.0

    def score(self, i, mode):
        return self.share.get((i, mode), 0.95)

    def crossing(self, mode, j, p, g):
        return {"share": 0.2, "control": "none"}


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


class Wedges(unittest.TestCase):
    def test_wedges(self):
        w = RT.corner_wedges(plus())
        # leaving east (a to b), its left (side 0) is the north-east wedge, which is north's right (side 1)
        self.assertEqual(w[(0, 0, 0)], w[(1, 0, 1)])
        # west runs a = 3 to b = 0 (eastward), so its north side is its left, side 0, the north-west wedge
        self.assertEqual(w[(2, 0, 0)], w[(1, 0, 0)])


@unittest.skipUnless(HAVE_NUMPY, "numpy (not in CI)")
class NoCornerShare(unittest.TestCase):
    """Bryan, 2026-12-08: "The comfort model scores blocks only. Intersections add travel time ... and no comfort
    penalty, for biking and walking." """

    def test_bike_edge_carries_only_the_block_it_enters(self):
        S = plus()
        share = {(0, "bike"): 0.42, (1, "bike"): 0.81, (2, "bike"): 0.66, (3, "bike"): 0.24}
        net = RT.Net(S, FakeNet(S["blocks"], share), "bike", sides=False)
        for u, v, c in zip(net.src.tolist(), net.dst.tolist(), net.comf.tolist()):
            k = (v - net.nn) // 2
            self.assertAlmostEqual(c, share[(k, "bike")], msg="edge %d->%d" % (u, v))
        # the moves are still classed (four lefts at a plus), they just cost nothing
        self.assertEqual(sum(1 for t in net.turns.values() if t == "L"), 4)
        self.assertFalse(hasattr(net, "left") or hasattr(net, "cross"))

    def test_route_level_is_its_worst_block(self):
        S = plus()
        share = {(0, "bike"): 0.9, (2, "bike"): 0.9}
        net = RT.Net(S, FakeNet(S["blocks"], share), "bike", sides=False)
        seq = [1, net.nn + 2 * 0 + 1, net.nn + 2 * 2 + 1]   # east block b to a, then west block b to a
        self.assertEqual([e[0] for e in net.elements(seq)], ["b", "b"])
        self.assertEqual(min(net.element_share(e) for e in net.elements(seq)), 0.9)

    def test_walking_counts_by_time_only(self):
        S = plus()
        share = {(i, "walk"): 0.6 for i in range(4)}   # a Jensen walking share that must not be read
        net = RT.Net(S, FakeNet(S["blocks"], share), "walk")
        self.assertTrue(RT.WALK_BY_TIME)
        self.assertEqual(net.nv, 5 + 4 * 4)
        self.assertEqual(set(net.comf.tolist()), {1.0})
        self.assertEqual(set(net.level.tolist()), {100})
        # each block's two sides arrive at its far corner
        self.assertEqual(net.arrive[5 + 4 * 0 + 0], 1)
        self.assertEqual(net.arrive[5 + 4 * 0 + 2 + 1], 0)

    def test_a_closed_walking_block_stays_closed(self):
        # --older and all-ages score a too-steep block 0: walking by time doesn't reopen it, and None stays off
        S = plus()
        share = {(0, "walk"): 0.0, (1, "walk"): None}
        net = RT.Net(S, FakeNet(S["blocks"], share), "walk")
        self.assertEqual(net.share[0], 0.0)
        self.assertFalse(net.on[1])
        self.assertEqual(net.share[2], 1.0)


if __name__ == "__main__":
    unittest.main()
