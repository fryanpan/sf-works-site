#!/usr/bin/env python3
"""Tests that no biking share on the comfort map is above a car-free street's 81%.

    python3 tools/travel/tests/test_comfort_bike_cap.py

Bryan, 2026-12-06, on the comfort map's biking view: "Nothing should be in the 80% plus range. So anything that's up
there is wrong. 20% of people don't want to bike at all. So please add tests to check that we're never over 85%."
An off-street Class I path had scored up to 95.6%. lib/comfort.py
now holds every biking share to CAR_FREE_BIKE_SHARE (bike_cap()).

The data tests read the files the page serves (site/data/comfort-map/): blocks.json and every periods/*.json. Shares
there are per mille. The map scores blocks only (Bryan, 2026-12-08: "Drop intersection comfort scores; intersections
add wait time only"), so BlocksOnly checks the files hold no corner scores and no walking scores. Standard library only.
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


class BlocksOnly(unittest.TestCase):
    """Bryan, 2026-12-08, docs/decisions/street-safety.md "Drop intersection comfort scores; intersections add wait
    time only": the comfort model scores blocks only, and walking counts by time with no block comfort score. So the
    map's files hold no corners file, no walking scores and no corner panels, and the generator neither imports nor
    calls the corner models."""

    def test_no_corners_file(self):
        self.assertFalse((DATA / "corners.json").exists())

    def test_no_walking_scores_in_blocks(self):
        self.assertNotIn("walk", read(DATA / "blocks.json"))

    def test_no_walking_or_corner_scores_in_periods(self):
        files = sorted((DATA / "periods").glob("*.json"))
        self.assertGreater(len(files), 0)
        for f in files:
            self.assertEqual(sorted(read(f)), ["bike", "mph", "vph"], f.name)

    def test_tiles_hold_block_panels_only(self):
        files = sorted((DATA / "tiles").glob("*.json"))
        self.assertGreater(len(files), 0)
        for f in files:
            t = read(f)
            self.assertEqual(list(t), ["b"], f.name)
            for k, v in t["b"].items():
                self.assertNotIn("w", v, "%s block %s has walking rows" % (f.name, k))

    def test_meta_has_no_corner_counts(self):
        m = read(DATA / "meta.json")
        self.assertNotIn("left_turns", m)
        self.assertFalse([k for k in m["counts"] if "corner" in k or "walk" in k])

    def test_generator_skips_the_corner_models(self):
        src = (ROOT / "tools" / "travel" / "comfort-map.py").read_text(encoding="utf-8")
        for name in ("comfort_parts", "signal_comfort", "bike_turns", ".crossing(", "crossing_model", "left_turn",
                     "street_score", "corner_score", "crossed_volume", "corner_costs", "crossing_shares", "through_crossed",
                     "straight_across", 'score(i, "walk")', "ped_inputs"):
            self.assertNotIn(name, src)

    def test_check_rejects_corner_or_walking_scores(self):
        d = {"blocks": {"bike": []}, "periods": {"am": {"bike": [], "vph": [], "mph": []}}, "tiles": {"x": {"b": {"0": {}}}}}
        self.assertEqual(CM.blocks_only(d), [])
        self.assertTrue(CM.blocks_only(dict(d, corners={"bike": []})))
        self.assertTrue(CM.blocks_only(dict(d, blocks={"bike": [], "walk": []})))
        self.assertTrue(CM.blocks_only(dict(d, periods={"am": {"bike": [], "cw": []}})))
        self.assertTrue(CM.blocks_only(dict(d, tiles={"x": {"b": {}, "c": {}}})))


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
