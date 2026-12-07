#!/usr/bin/env python3
"""A comfortable walk or ride counts on the convenience map only if it is at most 25% longer than the shortest route
by the same mode from the same home (convenience-map.py DETOUR_CAP, capped(), cap_variants()). Bryan, 2026-12-07:
"Add the cap — Add a 25% cap only and change the text".

On one synthetic home: the fastest walk on any street is 10 minutes; the 10% tier's walk is 12 minutes (20% longer,
its worst block 35% comfortable) and the 20% to 40% tiers' is 13 minutes (30% longer, 45% comfortable). The 20%-longer
route counts at its level and the 30%-longer one doesn't, so with a 10-minute drive the share is 35%, not 45%.
Standard library only (CI's Python has no numpy).

    python3 tools/travel/tests/test_detour_cap.py
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import math  # noqa: E402
import unittest  # noqa: E402

from lib import paths  # noqa: E402

CM = paths.load("convenience-map.py")
INF = math.inf


def synthetic_cols():
    """run_variants()' output for one home and one source set: minutes, and each route's level (LEVEL_KEY)."""
    mins = {"walk": 10.0, "walk_t10": 12.0, "walk_t20": 13.0, "walk_t30": 13.0, "walk_t40": 13.0}
    lev = {"walk": 15, "walk_t10": 35, "walk_t20": 45, "walk_t30": 45, "walk_t40": 45}
    cols = {}
    for name, _m, _r in CM.variant_names():
        cols[name] = [[mins.get(name, INF)]]
        cols[CM.LEVEL_KEY % name] = [[lev.get(name, CM.NO_LIMIT_LEVEL)]]
    return cols


class DetourCap(unittest.TestCase):
    def test_constant(self):
        self.assertEqual(CM.DETOUR_CAP, 1.25)

    def test_twenty_percent_counts_thirty_does_not(self):
        self.assertEqual(CM.capped([12.0], [10.0]), [12.0])
        self.assertEqual(CM.capped([13.0], [10.0]), [INF])
        self.assertEqual(CM.capped([12.5], [10.0]), [12.5])   # exactly 25% longer counts
        self.assertEqual(CM.capped([0.0], [0.0]), [0.0])      # a home at the place's own corner

    def test_share_counts_only_the_capped_route(self):
        cols = synthetic_cols()
        uncapped = CM.with_any(10.0, [CM.r1(float(cols["walk_t%d" % r][0][0])) for r in CM.TIERS],
                               CM.band_levels(cols, "walk", 0, 0))
        self.assertAlmostEqual(CM.tier_share(uncapped, 10.0, "grocery"), 0.45)
        CM.cap_variants(cols)
        rows = CM.tier_rows(cols, 1, 1)
        self.assertEqual(rows["walk"][0][0][:4], [12.0, None, None, None])
        self.assertEqual(rows[CM.CF % "walk"][0][0][:5], [15, 35, None, None, None])
        capped = CM.with_any(10.0, rows["walk"][0][0], rows[CM.CF % "walk"][0][0])
        self.assertAlmostEqual(CM.tier_share(capped, 10.0, "grocery"), 0.35)

    def test_work_pairs(self):
        w = {name: [INF] for name, _m, _r in CM.variant_names()}
        w["bike"], w["bike_t10"], w["bike_t20"] = [8.0], [9.6], [10.4]   # 20% and 30% longer
        CM.cap_work(w)
        self.assertEqual((w["bike_t10"], w["bike_t20"]), ([9.6], [INF]))


if __name__ == "__main__":
    unittest.main()
