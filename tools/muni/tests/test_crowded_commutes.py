#!/usr/bin/env python3
"""tools/muni/crowded-commutes.py: the crowded minutes and excess wait a day it adds to each neighborhood and district
(Bryan, 2026-12-07: "the average number of minutes that they're on a crowded ride" and "the average excess wait per
day"), and the checks that stop a bad build.

  - a bus leg's minutes split over the stretches it matched by their length, each piece times its stretch's share;
  - a trip's minutes count the morning legs and the same legs home, rail as uncrowded, each boarding's excess wait at
    its line's hour (an hour either side when that hour has none), untracked lines with none;
  - checks() passes the file on disk and fails a file whose crowded minutes exceed its bus minutes, whose excess wait
    is out of range, whose share is over 1, whose districts' destinations don't sum to their riders, or whose areas
    have riders but no minutes.

    python3 tools/muni/tests/test_crowded_commutes.py
"""
import copy
import importlib.util
import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[3]
spec = importlib.util.spec_from_file_location("cc", ROOT / "tools" / "muni" / "crowded-commutes.py")
cc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cc)


def line(x0, x1, y=37.76):
    """A leg's flat coordinates running east along y from x0 to x1."""
    return [x0, y, x1, y]


class LegMatch(unittest.TestCase):
    def setUp(self):
        # one route, two eastbound stretches: 1,000 ft at 50% and 3,000 ft at 10%, middles on the leg's path
        a, b, c = cc.xy(-122.45, 37.76), cc.xy(-122.446, 37.76), cc.xy(-122.434, 37.76)
        mid = lambda p, q: ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)  # noqa: E731
        self.S = {"9": [(*mid(a, b), 1.0, 0.0, {"am": 0.5, "pm": 0.5}, b[0] - a[0]),
                        (*mid(b, c), 1.0, 0.0, {"am": 0.1, "pm": None}, c[0] - b[0])]}
        self.coords = line(-122.45, -122.434)

    def test_worst_and_length_split(self):
        worst, frac = cc.leg_match(self.S, "9", self.coords, "am", False)
        L1, L2 = self.S["9"][0][5], self.S["9"][1][5]
        self.assertEqual(worst, 0.5)
        self.assertAlmostEqual(frac, (0.5 * L1 + 0.1 * L2) / (L1 + L2), places=6)

    def test_no_share_counts_uncrowded(self):
        worst, frac = cc.leg_match(self.S, "9", self.coords, "pm", True)   # evening: the path ridden west, no match east
        self.assertIsNone(worst)
        self.assertEqual(frac, 0.0)

    def test_unknown_route(self):
        self.assertEqual(cc.leg_match(self.S, "99", self.coords, "am", False), (None, 0.0))

    def test_minutes(self):
        E = {("9", 8): 1.0, ("9", 17): 2.0, ("N", 9): 0.5}
        rides = [["BUS", "9", self.coords, "08:10", 10.0, 2.0], ["TRAM", "N", line(-122.43, -122.42), "08:30", 6.0, 1.0]]
        m = cc.minutes(rides, lambda r, co, p: cc.leg_match(self.S, r, co, p, p in cc.BACK), E, cc.PEAKS, 17)
        frac = cc.leg_match(self.S, "9", self.coords, "am", False)[1]
        # crowded: only the morning bus leg has a figure (the evening's runs the other way); the tram counts uncrowded
        self.assertAlmostEqual(m[0], 10.0 * frac, places=6)
        self.assertEqual(m[1], 20.0)            # bus minutes, out and back
        self.assertEqual(m[3], 32.0)            # all ride minutes, out and back
        # excess wait: 9 at 8 am 1.0, N at 8 am none so 9 am's 0.5, 9 at 5 pm 2.0, N at 5 pm none within an hour
        self.assertAlmostEqual(m[2], 3.5)
        self.assertEqual((m[4], m[5]), (4, 3))

    def test_ewt_at(self):
        E = {("14R", 8): 0.99}
        self.assertEqual(cc.ewt_at(E, "14R", 8), 0.99)
        self.assertEqual(cc.ewt_at(E, "14R", 9), 0.99)
        self.assertIsNone(cc.ewt_at(E, "14R", 11))

    def test_untracked_lines_have_no_excess_wait(self):
        E = cc.ewt_table()
        for r in json.loads(cc.PEAK.read_text())["ewt"]["untracked"]:
            self.assertFalse([k for k in E if k[0] == r], r)
        self.assertIn(("14R", 8), E)


class Checks(unittest.TestCase):
    def setUp(self):
        self.d = json.loads(cc.OUT.read_text())

    def test_file_on_disk_passes(self):
        self.assertEqual(cc.checks(self.d), [])

    def test_fields(self):
        for x in self.d["hoods"] + self.d["districts"] + [self.d["city"]]:
            if x["riders"]:
                self.assertEqual(len(x["min"]), 4)
                self.assertLessEqual(x["min"][0], x["min"][1])
        for x in self.d["districts"]:
            self.assertTrue(x["dest"] and x["lines"])
        self.assertEqual(self.d["city"]["min"][0], 8.8)   # the crowded-minutes run's citywide figure, reproduced
        self.assertEqual(self.d["city"]["min"][1], 22.4)

    def bad(self, edit):
        d = copy.deepcopy(self.d)
        edit(d)
        return cc.checks(d)

    def test_crowded_over_bus_fails(self):
        self.assertTrue(self.bad(lambda d: d["hoods"][0]["min"].__setitem__(0, d["hoods"][0]["min"][1] + 5)))

    def test_excess_wait_out_of_range_fails(self):
        self.assertTrue(self.bad(lambda d: d["city"]["min"].__setitem__(2, 99)))
        self.assertTrue(self.bad(lambda d: d["city"]["smin"].__setitem__(2, -1)))

    def test_share_over_one_fails(self):
        self.assertTrue(self.bad(lambda d: d["hoods"][0]["am"].__setitem__(1, 1.2)))

    def test_cover_out_of_range_fails(self):
        self.assertTrue(self.bad(lambda d: d["city"].__setitem__("ecover", 1.5)))

    def test_riders_sum_fails(self):
        self.assertTrue(self.bad(lambda d: d["hoods"][0].__setitem__("riders", d["hoods"][0]["riders"] + 500)))

    def test_destinations_sum_fails(self):
        self.assertTrue(self.bad(lambda d: d["districts"][0]["dest"][0].__setitem__(1, d["districts"][0]["dest"][0][1] + 500)))

    def test_missing_minutes_fails(self):
        self.assertTrue(self.bad(lambda d: d["districts"][0].__setitem__("min", None)))


if __name__ == "__main__":
    unittest.main()
