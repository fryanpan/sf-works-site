#!/usr/bin/env python3
"""Tests that no biking share on the comfort map is above a car-free street's 81%.

    python3 tools/travel/tests/test_comfort_bike_cap.py

Bryan, 2026-12-06, on the comfort map's biking view: "Nothing should be in the 80% plus range. So anything that's up
there is wrong. 20% of people don't want to bike at all. So please add tests to check that we're never over 85%."
An off-street Class I path had scored up to 95.6%. lib/comfort.py
now holds every biking share to CAR_FREE_BIKE_SHARE (bike_cap()).

The data tests read the files the page serves (site/data/comfort-map/): blocks.json and every periods/*.json. Shares
there are per mille. Walking is graded at corners only and biking scored on blocks only (Bryan, 2026-12-08: "Do what we
were doing yesterday, but don't bother using a block model"), so WalkCornersOnly checks the files hold no walking block
scores, no biking corner scores, and walking grades A to F only. Standard library only.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "lib"))
import json  # noqa: E402
import math  # noqa: E402
import unittest  # noqa: E402

import comfort as C  # noqa: E402
from lib import paths  # noqa: E402

CM = paths.load("comfort-map.py")
DATA = ROOT / "site" / "data" / "comfort-map"
BRYAN_MAX = 850   # "never over 85%"
CAP = round(C.CAR_FREE_BIKE_SHARE * 1000)   # 810, the survey's car-free street


def read(p):
    return json.loads(p.read_text(encoding="utf-8"))


def bike_shares():
    """[(where, share per mille)] for every biking share the comfort map's files hold."""
    out = []
    b = read(DATA / "blocks.json")
    out += [("blocks.json", p[2]) for parts in b["bike"] if parts for p in parts]
    for f in sorted((DATA / "periods").glob("*.json")):
        ps = read(f)
        out += [(f.name, v) for x in ps["bike"] if x for v in x]
    return [(w, v) for w, v in out if v is not None]


class Files(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.shares = bike_shares()

    def test_some_shares_read(self):
        self.assertGreater(len(self.shares), 20000)

    def over(self, top):
        bad = [(w, v) for w, v in self.shares if v > top]
        return "%d biking shares above %d per mille, the highest %s" % (len(bad), top, max(bad, key=lambda x: x[1])) \
            if bad else None

    def test_never_over_85(self):
        self.assertIsNone(self.over(BRYAN_MAX))

    def test_never_over_car_free_street(self):
        self.assertIsNone(self.over(CAP))


class WalkCornersOnly(unittest.TestCase):
    """Bryan, 2026-12-08: walking comfort is graded at corners only, HCM's A to F, never a percent, and biking keeps its
    block shares with no corner score. So no walking score on a block, no biking score on a corner, and every walking
    grade an integer 0 (A) to 5 (F) or null; the generator computes no walking block score."""

    def test_no_walking_scores_in_blocks(self):
        self.assertNotIn("walk", read(DATA / "blocks.json"))

    def test_corners_hold_walking_grades_only(self):
        c = read(DATA / "corners.json")
        self.assertNotIn("bike", c)
        self.assertTrue(all(g is None or g in range(6) for g in c["walk"]))

    def test_periods(self):
        files = sorted((DATA / "periods").glob("*.json"))
        self.assertGreater(len(files), 0)
        for f in files:
            self.assertEqual(sorted(read(f)), ["bike", "cw", "mph", "vph"], f.name)

    def test_tiles_have_no_walking_block_rows(self):
        for f in sorted((DATA / "tiles").glob("*.json")):
            for k, v in read(f).get("b", {}).items():
                self.assertNotIn("w", v, "%s block %s has walking rows" % (f.name, k))

    def test_generator_computes_no_walking_block_score(self):
        src = (ROOT / "tools" / "travel" / "comfort-map.py").read_text(encoding="utf-8")
        for name in ('score(i, "walk")', "ped_inputs", "ped_segment", "comfort_parts", "bike_turns"):
            self.assertNotIn(name, src)

    def test_check_rejects_walking_blocks_or_biking_corners(self):
        d = {"blocks": {"bike": []}, "corners": {"walk": [0, 5, None]}, "periods": {"am": {"bike": [], "vph": [], "mph": [], "cw": [0, 5, None]}}}
        self.assertEqual(CM.walk_grade_checks(d), [])
        self.assertTrue(CM.walk_grade_checks(dict(d, corners={"walk": [0], "bike": [1]})))
        self.assertTrue(CM.walk_grade_checks(dict(d, blocks={"bike": [], "walk": []})))
        self.assertTrue(CM.walk_grade_checks(dict(d, corners={"walk": [0.71]})))
        self.assertTrue(CM.walk_grade_checks(dict(d, periods={"am": {"bike": [], "cw": [], "cb": []}})))


class Rules(unittest.TestCase):
    def test_cap_is_the_car_free_street(self):
        self.assertEqual(C.CAR_FREE_BIKE_SHARE, 0.81)
        self.assertEqual(CM.BIKE_CAP, C.CAR_FREE_BIKE_SHARE)

    def test_path_block_held_to_81(self):
        # a quiet off-street Class I path: the path model alone puts it near 95%
        u = C.bike_segment_utility(0.0, 20 * C.KMH_PER_MPH, "rigid", 0)
        raw = C.bike_type_share(u, "rigid")
        self.assertGreater(raw, 0.85)
        self.assertAlmostEqual(C.direction_share("rigid", u), 0.81)

    def test_bike_cap(self):
        self.assertIsNone(C.bike_cap(None))
        self.assertEqual(C.bike_cap(0.5), 0.5)
        self.assertEqual(C.bike_cap(1.0), 0.81)

    def test_car_free_block_reads_81(self):
        u = (math.log(0.81 / 0.19) - C.BIKE_ALPHA["ls"] - C.BIKE_TYPE_SHIFT["rigid"]) / C.BIKE_SLOPE
        self.assertAlmostEqual(C.direction_share("rigid", u), 0.81)


if __name__ == "__main__":
    unittest.main(verbosity=1)
