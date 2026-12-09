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
            # walkers crossing the major street, w wide, go on the minor green: exactly SFMTA's minimum
            self.assertAlmostEqual(CW.green_s("walk", False, w, 30), max(4 + w / 3.0, w / 2.5))

    def test_crossing_time_at_or_below_bryans_six_timings(self):
        rows = json.loads(FIELD.read_text())["crossings"]
        self.assertEqual(len(rows), 6)
        for r in rows:
            self.assertLessEqual(CW.crossing_s(r["width_ft"]), r["observed_s"],
                                 "%s at %s" % (r["street_crossed"], r["at"]))
            # crossing it on the minor green, whatever the minor street's width
            self.assertLessEqual(CW.green_s("walk", False, r["width_ft"], 30), r["observed_s"])

    def test_walker_starts_only_in_the_walk_interval(self):
        """Fix 3 of the Fable review, 2026-12-08 (task t-dCAnEtrfMv8k): under SFMTA's minimum settings a walker may
        start only in the WALK interval, so walk and bike no longer wait the same (this replaces the test that said
        they did). A rider's wait keeps the whole green; a walker's uses g = WALK + 4 s, the HCM's effective walk time
        [model knowledge — verify]. wait_s() gives each mode the same figure signal_wait_s() does, so the walk and
        bike graphs share one rule."""
        for wmaj, wmin in ((40, 30), (62, 39), (120, 60), (39, 0)):
            c = CW.corner_timing(wmaj, wmin)[0]
            for along in (True, False):
                g_bike = CW.green_s("bike", along, wmaj, wmin)
                self.assertAlmostEqual(CW.signal_wait_s("bike", along, wmaj, wmin), (c - g_bike) ** 2 / (2 * c))
                g_walk = CW.walk_s(wmin if along else wmaj) + 4.0
                self.assertAlmostEqual(CW.signal_wait_s("walk", along, wmaj, wmin), (c - g_walk) ** 2 / (2 * c))
                self.assertGreaterEqual(CW.signal_wait_s("walk", along, wmaj, wmin),
                                        CW.signal_wait_s("bike", along, wmaj, wmin))
                for mode in ("walk", "bike"):
                    self.assertEqual(CW.wait_s(mode, "signal", along, wmaj, wmin),
                                     CW.signal_wait_s(mode, along, wmaj, wmin))
        # crossing a 40 ft major street on a 65.7 s cycle: about 25 s, where the whole minor green gave about 13 s
        self.assertGreater(CW.signal_wait_s("walk", False, 40, 30), 24)

    def test_major_green_at_or_above_minor_where_major_is_wider(self):
        # every width pair, 0 to 200 ft: a major street wide enough that its minor green passes half the cycle grows
        # the cycle rather than take the shorter green
        for wmaj in range(1, 201):
            for wmin in range(0, wmaj + 1, 5):
                c, g_maj, g_min, _ = CW.corner_timing(wmaj, wmin)
                self.assertGreaterEqual(g_maj, g_min, (wmaj, wmin))
                self.assertGreaterEqual(g_maj, CW.crossing_s(wmin) - 1e-9, (wmaj, wmin))
                self.assertAlmostEqual(c, g_maj + g_min + 2 * CW.CLEARANCE_S)
                # a rider on the major street's green never waits longer than one on the minor's (walkers start
                # only in the WALK interval, test_walker_starts_only_in_the_walk_interval)
                self.assertLessEqual(CW.signal_wait_s("bike", True, wmaj, wmin),
                                     CW.signal_wait_s("bike", False, wmaj, wmin))
        c, g_maj, g_min, grew = CW.corner_timing(80, 40)   # 32 s minor green: the major street gets 32 s too
        self.assertTrue(grew)
        self.assertAlmostEqual(g_maj, g_min)

    def test_phases_fill_the_cycle(self):
        # minor green the minimum to walk across the major street; the major street the rest, after 4 s of yellow and
        # all-red per phase
        c, g_maj, g_min, grew = CW.corner_timing(62, 39)
        self.assertFalse(grew)
        self.assertEqual(c, CW.CYCLE_S)
        self.assertAlmostEqual(g_min, CW.crossing_s(62))
        self.assertAlmostEqual(g_maj, CW.CYCLE_S - CW.crossing_s(62) - 2 * 4.0)
        self.assertAlmostEqual(CW.signal_wait_s("bike", True, 62, 39), (c - g_maj) ** 2 / (2 * c))   # a rider: the green
        self.assertEqual(CW.CLEARANCE_S, 4.0)

    def test_cycle_grows_where_the_major_green_would_fall_below_its_minimum(self):
        # two 100 ft streets: 40 s minor green + 8 s clearance leaves 17.7 s, under the 40 s to cross the other
        c, g_maj, g_min, grew = CW.corner_timing(100, 100)
        self.assertTrue(grew)
        self.assertAlmostEqual(g_maj, CW.crossing_s(100))
        self.assertAlmostEqual(c, 2 * CW.crossing_s(100) + 2 * 4.0)

    def test_cycle_from_the_six_timings(self):
        self.assertAlmostEqual(CW.CYCLE_S, ((30 + 40) + (23 + 31) + (33 + 40)) / 3, places=1)

    def test_width_falls_back_to_lanes(self):
        ft = {"1": 52.5, "2": 15.0, "3": 18.0}
        self.assertEqual(CW.block_width_ft("1", 2, ft=ft), (52.5, "row"))
        self.assertEqual(CW.block_width_ft("9", 2, ft=ft), (2 * 11 + 16, "lanes"))     # no figure
        self.assertEqual(CW.block_width_ft("2", 2, ft=ft), (2 * 11 + 16, "lanes"))     # under 10 ft a lane
        self.assertEqual(CW.block_width_ft("3", 1, one_way=False, ft=ft), (11 + 16, "lanes"))   # two-way under 20 ft
        self.assertEqual(CW.block_width_ft("3", 1, one_way=True, ft=ft), (18.0, "row"))
        # the widest arm
        w = {0: 30.0, 1: 24.0, 2: 26.0}.get
        self.assertEqual(CW.street_width_ft([0, 1], w), 30.0)

    def test_divided_street_crossing_uses_its_widest_carriageway(self):
        # a two-stage crossing, short side: the widest carriageway alone, no median and not both carriageways added
        w = {0: 20.0, 1: 24.0, 2: 26.0}.get
        self.assertEqual(CW.street_width_ft([0, 1, 2], w, pairs={1: 2, 2: 1}), 26.0)
        # curb-widths.json gives some carriageways the median too (a one-lane carriageway of Geary at 74 ft): a
        # divided carriageway is held to its lanes x 11 ft + 16 ft
        ft = {"5": 74.0, "6": 30.0}
        self.assertEqual(CW.block_width_ft("5", 1, one_way=True, ft=ft, divided=True), (27.0, "lanes"))
        self.assertEqual(CW.block_width_ft("6", 2, one_way=True, ft=ft, divided=True), (30.0, "row"))
        self.assertEqual(CW.block_width_ft("5", 1, one_way=True, ft=ft), (74.0, "row"))   # not divided: as filed

    def test_widths_file_holds_the_city(self):
        ft = CW.widths()
        self.assertGreater(len(ft), 8000)
        self.assertLess(abs(ft["5535000"] - 44.7), 1.0)   # Fillmore St, Page to Oak (tools/street-safety/curb-widths.py)


if __name__ == "__main__":
    unittest.main(verbosity=1)
