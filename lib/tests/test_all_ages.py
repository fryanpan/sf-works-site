#!/usr/bin/env python3
"""Tests for lib/all_ages.py, the convenience map's all-ages profile.

    python3 lib/tests/test_all_ages.py

Tobler's factor is 1 on the flat and grows with grade; the farthest walk and ride become minutes at each group's
speed; capping leaves place indexes alone; the kids' crossing rule closes only uncontrolled crossings of wide or fast
streets; the seniors' steep rule closes only steep blocks to walking.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import unittest  # noqa: E402

from lib import all_ages as A  # noqa: E402


class FakeNet:
    def __init__(self):
        self.B = {"cnn": [1, 2, 3], "dir": [1, 2, 1], "mph": [25, 25, 30]}
        self.walk_role = [False, False, False]

    def score(self, i, mode):
        return 0.9

    def crossing(self, mode, j, p, g):
        return {"control": "none" if p == 0 else "signal", "share": 0.9}


class AllAges(unittest.TestCase):
    def test_hill_factor(self):
        self.assertAlmostEqual(A.hill_factor(0), 1.0)
        self.assertGreater(A.hill_factor(10), A.hill_factor(5))
        self.assertGreater(A.hill_factor(5), 1.0)

    def test_caps(self):
        k = A.caps(A.ALL_AGES["kids"], 270, 5 * 5280 / 60)
        self.assertAlmostEqual(k["walk_c"], 5280 / 270)
        self.assertAlmostEqual(k["bike_c"], 24.0)
        s = A.caps(A.ALL_AGES["seniors"], 180, 880)
        self.assertAlmostEqual(s["walk_c"], 2640 / 180)
        self.assertNotIn("bike_c", s)

    def test_cap_minutes(self):
        d = {"minutes": {"walk_c": [[10, 30, None]], "bike": [[50]]},
             "kinds": {"x": {"walk_c": [25, 5], "d": {"walk_c": [99, 1]}}}}
        A.cap_minutes(d, {"walk_c": 20})
        self.assertEqual(d["minutes"]["walk_c"], [[10, None, None]])
        self.assertEqual(d["minutes"]["bike"], [[50]])
        self.assertEqual(d["kinds"]["x"]["walk_c"], [None, 5])
        self.assertEqual(d["kinds"]["x"]["d"]["walk_c"], [99, 1])

    def test_kids_crossings(self):
        gc = A.GroupComfort(FakeNet(), A.ALL_AGES["kids"], {})
        self.assertEqual(gc.crossing("walk", 0, 0, [0])["share"], 0.9)   # one lane each way, 25 mph
        self.assertEqual(gc.crossing("walk", 0, 0, [1])["share"], 0.0)   # two lanes a direction
        self.assertEqual(gc.crossing("bike", 0, 0, [2])["share"], 0.0)   # 30 mph
        self.assertEqual(gc.crossing("walk", 0, 1, [1])["share"], 0.9)   # signal: not this rule

    def test_seniors_steep(self):
        gc = A.GroupComfort(FakeNet(), A.ALL_AGES["seniors"], {"1": [2.0, 4.0], "2": [6.0, 12.0]})
        self.assertEqual(gc.score(0, "walk"), 0.9)
        self.assertEqual(gc.score(1, "walk"), 0.0)
        self.assertEqual(gc.score(1, "bike"), 0.9)
        self.assertEqual(gc.score(2, "walk"), 0.9)   # no grade on file
        self.assertEqual(gc.crossing("walk", 0, 0, [1])["share"], 0.9)   # seniors have no crossing rule here


if __name__ == "__main__":
    unittest.main()
