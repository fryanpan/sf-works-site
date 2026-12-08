#!/usr/bin/env python3
"""Tests for the signal wait rule (lib/corner_waits.py): SFMTA's minimum crossing time by width, no head start.

    python3 lib/tests/test_corner_waits.py

Bryan, 2026-12-08 (sf-works docs/decisions/street-safety.md, "Signal crossing times: SFMTA's minimum, no head start"):
"No, we just don't have this data. Assume SFMTA's minimal safe settings for crossing times (conservatively short)".
The plan row's check: our crossing time is at or below all six of Bryan's timings, and both layers give the same wait
at the same corner. No data is fetched.
"""
import json
import pathlib
import sys
import unittest

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import corner_waits as CW  # noqa: E402

FIELD = ROOT / "data" / "field-checks" / "signal-timings-2026-12-08.json"


class SignalWaits(unittest.TestCase):
    def test_no_head_start(self):
        # no public data says which signals give walkers a head start, so none does
        self.assertEqual(CW.HEAD_START_S, 0.0)
        self.assertEqual(CW.params()["head_start_s"], 0.0)

    def test_walk_interval_is_sfmtas_minimum_for_the_width(self):
        # SFMTA (https://www.sfmta.com/media/13312/download): WALK at least 4 s, clearance at 3.0 ft/s, the total
        # from WALK to the cross street's green at 2.5 ft/s
        self.assertEqual(CW.walk_s(40), 4.0)                      # 40 / 2.5 - 40 / 3 = 2.7 s, under the 4 s floor
        self.assertAlmostEqual(CW.clear_s(40), 40 / 3.0)
        self.assertAlmostEqual(CW.crossing_s(40), 4 + 40 / 3.0)
        self.assertAlmostEqual(CW.walk_s(90), 90 / 2.5 - 90 / 3.0)  # 6 s: a wide street's total sets the walk
        self.assertAlmostEqual(CW.crossing_s(90), 90 / 2.5)
        for w in (20, 39, 62, 100):
            self.assertAlmostEqual(CW.green_s("walk", w), max(4 + w / 3.0, w / 2.5))
            self.assertAlmostEqual(CW.signal_wait_s("walk", w),
                                   (CW.CYCLE_S - CW.green_s("walk", w)) ** 2 / (2 * CW.CYCLE_S))

    def test_crossing_time_at_or_below_bryans_six_timings(self):
        rows = json.loads(FIELD.read_text())["crossings"]
        self.assertEqual(len(rows), 6)
        for r in rows:
            self.assertLessEqual(CW.crossing_s(r["width_ft"]), r["observed_s"],
                                 "%s at %s" % (r["street_crossed"], r["at"]))
            self.assertLessEqual(CW.green_s("walk", r["width_ft"]), r["observed_s"])

    def test_walk_and_bike_wait_the_same(self):
        for w in (16, 30, 39, 62, 120):
            self.assertEqual(CW.signal_wait_s("walk", w), CW.signal_wait_s("bike", w))
            self.assertEqual(CW.wait_s("walk", "signal", w), CW.wait_s("bike", "signal", w))

    def test_wider_street_shorter_wait(self):
        self.assertLess(CW.signal_wait_s("walk", 80), CW.signal_wait_s("walk", 30))

    def test_cycle_from_the_six_timings(self):
        self.assertAlmostEqual(CW.CYCLE_S, ((30 + 40) + (23 + 31) + (33 + 40)) / 3, places=1)

    def test_width_falls_back_to_lanes(self):
        ft = {"1": 52.5, "2": 15.0, "3": 18.0}
        self.assertEqual(CW.block_width_ft("1", 2, ft=ft), (52.5, "row"))
        self.assertEqual(CW.block_width_ft("9", 2, ft=ft), (2 * 11 + 16, "lanes"))     # no figure
        self.assertEqual(CW.block_width_ft("2", 2, ft=ft), (2 * 11 + 16, "lanes"))     # under 10 ft a lane
        self.assertEqual(CW.block_width_ft("3", 1, one_way=False, ft=ft), (11 + 16, "lanes"))   # two-way under 20 ft
        self.assertEqual(CW.block_width_ft("3", 1, one_way=True, ft=ft), (18.0, "row"))
        # the widest arm, a divided street's carriageways added
        w = {0: 30.0, 1: 24.0, 2: 26.0}.get
        self.assertEqual(CW.street_width_ft([0, 1, 2], w, pairs={1: 2, 2: 1}), 50.0)
        self.assertEqual(CW.street_width_ft([0, 1], w), 30.0)

    def test_widths_file_holds_the_city(self):
        ft = CW.widths()
        self.assertGreater(len(ft), 8000)
        self.assertLess(abs(ft["5535000"] - 44.7), 1.0)   # Fillmore St, Page to Oak (tools/street-safety/curb-widths.py)


if __name__ == "__main__":
    unittest.main(verbosity=1)
