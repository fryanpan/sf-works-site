#!/usr/bin/env python3
"""Tests for lib/bike_turns.py and residents-travel.py's turn rule.

    python3 lib/tests/test_bike_turns.py

Shows the Bike ISI left-turn score computed from FHWA's Table 16 equation term by term, the score turned into a share
on the HCM bicycle conversion, ODOT's Exhibit 14-10 cell by cell, and BikeRouter's angle rule on a plus, a T and a
bend: left, right and through where BikeRouter puts them, both moves out of a T's stem turns, a bend through.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "lib"))
import unittest  # noqa: E402

import bike_turns as T  # noqa: E402
import signal_comfort as SIG  # noqa: E402
from lib import paths  # noqa: E402

RT = paths.load("residents-travel.py")


class ISI(unittest.TestCase):
    def test_equation(self):
        # Table 16, Left Turn: 1.100 + 0.025 MAINADT + 0.836 BL + 0.485 SIGNAL + 0.736 MAINHISPD*BL
        #                      + 0.380 LTCROSS*NOBL + 0.200 PARKING
        self.assertAlmostEqual(T.isi_left(10, 0, 1, 0, 2, 1), 1.1 + 0.25 + 0.485 + 0.76 + 0.2)
        self.assertAlmostEqual(T.isi_left(10, 1, 0, 1, 2, 0), 1.1 + 0.25 + 0.836 + 0.736)   # LTCROSS drops with a lane
        self.assertAlmostEqual(T.isi_left(0, 0, 0, 1, 0, 0), 1.1)                          # MAINHISPD only with a lane

    def test_share_on_hcm_anchor(self):
        self.assertAlmostEqual(T.left_share(2.173), SIG.bike_share_from_score(2.173))
        self.assertAlmostEqual(T.left_share(SIG.BIKE_FIT["score_at_plts2"]), 0.66, places=2)
        self.assertGreater(T.left_share(1.5), T.left_share(3.0))

    def test_odot(self):
        want = {(25, 0): 2, (25, 1): 3, (25, 2): 4, (25, 3): 4, (30, 0): 3, (30, 1): 4, (30, 2): 4,
                (35, 0): 4, (40, 1): 4, (20, 0): 2, (28, 0): 3}
        for (mph, lt), lv in want.items():
            self.assertEqual(T.odot_left(mph, lt), lv, (mph, lt))


class _Net:
    walk_role = None

    def __init__(self, n):
        self.walk_role = [False] * n


def toy(legs, extra=()):
    """A streets.json with one corner (node 0) and a block to each (dx, dy) in feet."""
    lon0, lat0 = -122.4, 37.76
    import math
    kx = 1 / (math.cos(math.radians(37.76)) * 364000.0)
    ky = 1 / 364000.0
    B = {"cnn": [], "a": [], "b": [], "name": [], "ft": []}
    d, n = [], []
    cx = cy = 0
    for t, (dx, dy) in enumerate(legs):
        pts = [(round(lon0 * 1e5), round(lat0 * 1e5)), (round((lon0 + dx * kx) * 1e5), round((lat0 + dy * ky) * 1e5))]
        n.append(2)
        for x, y in pts:
            d += [x - cx, y - cy]
            cx, cy = x, y
        B["cnn"].append(str(t)); B["a"].append(0); B["b"].append(t + 1); B["name"].append("S%d" % t); B["ft"].append(math.hypot(dx, dy))
    return {"blocks": B, "lines": {"n": n, "d": d}, "nodes": len(legs) + 1}


class Rule(unittest.TestCase):
    def test_plus(self):
        # legs east, north, west, south; arriving from the south (leg 3) heading north
        S = toy([(400, 0), (0, 400), (-400, 0), (0, -400)])
        t = RT.turn_moves(S, _Net(4))
        self.assertEqual(t[(3, 0, 1)], "T")
        self.assertEqual(t[(3, 0, 2)], "L")
        self.assertEqual(t[(3, 0, 0)], "R")

    def test_t_stem(self):
        # a T: east, west and a stem to the south. BikeRouter alone calls both moves out of the stem through.
        S = toy([(400, 0), (-400, 0), (0, -400)])
        t = RT.turn_moves(S, _Net(3))
        self.assertEqual(t[(2, 0, 1)], "L")
        self.assertEqual(t[(2, 0, 0)], "R")
        self.assertEqual(t[(0, 0, 1)], "T")        # along the top of the T
        self.assertEqual(t[(0, 0, 2)], "L")        # from the east, down the stem

    def test_bend(self):
        S = toy([(400, 0), (0, 400)])
        t = RT.turn_moves(S, _Net(2))
        self.assertEqual(t[(0, 0, 1)], "T")

    def test_one_way(self):
        # block 0 (east leg) is one-way with cars only leaving the corner: no arriving on it, leaving is fine
        S = toy([(400, 0), (0, 400), (-400, 0), (0, -400)])
        n = _Net(4)
        n.outbound = {(0, 0)}
        t = RT.turn_moves(S, n)
        self.assertFalse(any(j == 0 for j, _p, _k in t))
        self.assertEqual(t[(3, 0, 0)], "R")
        # a contraflow lane both ways keeps both directions
        n.bikeways = {"0": {"m": {"2b": 2 * 400 / 5280.0}}}
        self.assertIn((0, 0, 2), RT.turn_moves(S, n))

    def test_u(self):
        S = toy([(400, 0), (400, 60), (-400, 0)])   # two legs east 8.5 degrees apart: one carriageway to the other
        t = RT.turn_moves(S, _Net(3))
        self.assertEqual(t[(0, 0, 1)], "U")


if __name__ == "__main__":
    unittest.main()
