#!/usr/bin/env python3
"""Timed arrival on the convenience map (lib/timed_wait.py). Bryan, 2026-12-14: "Okay, switch to timed arrival please
for buses that are less frequent than 12 minutes. Please also do this for the convenience map." A boarding on a line
that runs less often than every 12 minutes waits 2 minutes, not half the headway; a more frequent line keeps the
random-arrival wait. These tests fail on the code before the rule (no lib/timed_wait.py, no Adjuster.timed_first(),
three adjustment terms) and pass after.

    python3 tools/travel/tests/test_timed_arrival.py
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import collections  # noqa: E402
import unittest  # noqa: E402

from lib import paths, r5_fast, timed_wait  # noqa: E402

MAW = paths.load("muni-actual-waits.py")
AM8 = 8 * 3600 + 5 * 60   # a boarding at 8:05 am


class Rule(unittest.TestCase):
    def test_a_30_minute_headway_waits_2_minutes(self):
        self.assertEqual(timed_wait.wait_for_headways([30, 30]), 2.0)

    def test_a_10_minute_headway_waits_half_of_it(self):
        self.assertEqual(timed_wait.wait_for_headways([10] * 6), 5.0)

    def test_12_minutes_is_still_random_arrival(self):
        self.assertEqual(timed_wait.wait_for_headways([12] * 5), 6.0)

    def test_scheduled_wait_keeps_the_random_wait_when_not_timed(self):
        self.assertEqual(timed_wait.scheduled_wait(14.9, True), 2.0)
        self.assertEqual(timed_wait.scheduled_wait(3.5, False), 3.5)
        self.assertIsNone(timed_wait.scheduled_wait(None, True))

    def test_the_line_hour_table_marks_infrequent_lines(self):
        T = timed_wait.line_hour_table(MAW.EWT_FILE)
        self.assertTrue(T[("58", 8)][1], "the 58 runs every 30 minutes at 8 am")
        self.assertFalse(T[("14R", 8)][1], "the 14R runs every few minutes at 8 am")


class Adjuster(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.A = MAW.Adjuster(1.4)

    def test_timed_first(self):
        self.assertTrue(self.A.timed_first("58", "BUS", AM8))
        self.assertFalse(self.A.timed_first("14R", "BUS", AM8))
        self.assertTrue(self.A.timed_first("CT:Local Weekday", "RAIL", AM8), "Caltrain runs every 20 to 30 minutes")
        self.assertFalse(self.A.timed_first("BART:Yellow-S", "SUBWAY", AM8), "BART runs every few minutes in SF")
        self.assertFalse(self.A.timed_first("no such line", "BUS", AM8), "a line with no row keeps random arrival")

    def test_the_rule_is_in_the_cache_key(self):
        self.assertIn("timed", self.A.params())
        self.assertEqual(MAW.ADJ_VERSION, 2)

    def test_checks_want_four_terms(self):
        d = {"coverage": {"all": {}}, "params": {"crowd_mult": 1.4}, "near": {}, "high": None,
             "work": [[0.5, 0.2, 0.1, -9.0]]}
        self.assertEqual(MAW_checks(d), [])
        d["work"] = [[0.5, 0.2, 0.1]]
        self.assertTrue(MAW_checks(d), "three terms is the old file")
        d["work"] = [[0.5, 0.2, 0.1, 3.0]]
        self.assertTrue(MAW_checks(d), "timing never adds more than 2 minutes")


def MAW_checks(d):
    """muni-actual-waits.py checks() on d alone (no transit-only.json read for an empty near)."""
    orig = MAW.read
    MAW.read = lambda p: {"near": {}}
    try:
        return MAW.checks(d)
    finally:
        MAW.read = orig


MIN = [m * 60 for m in range(30)]   # the half hour's departure minutes


class FastestTrip(unittest.TestCase):
    """One bus every 30 minutes, at minute 29 and 59, 20 minutes door to door from leaving home with a 1-minute
    wait at the stop. On the schedule a rider at a random minute also waits at home; timed, they wait 2 minutes."""

    def setUp(self):
        self.cands = [(29 * 60, 20.0, 0), (59 * 60, 20.0, 1)]
        self.first = {0: (True, 60), 1: (True, 60)}

    def test_schedule_counts_the_wait_at_home(self):
        t, _i = r5_fast.fastest_trip(self.cands, MIN)
        self.assertEqual(t, 20.0 + 15)   # the median of 30 minutes (the upper middle) waits 15 minutes at home

    def test_timed_waits_2_minutes_at_the_stop(self):
        t, _i = r5_fast.fastest_trip(r5_fast.timed_cands(self.cands, self.first, 2.0), MIN)
        self.assertEqual(t, 20.0 - 1 + 2)

    def test_a_frequent_first_ride_keeps_random_arrival(self):
        first = {0: (False, 60), 1: (False, 60)}
        self.assertEqual(r5_fast.timed_cands(self.cands, first, 2.0), self.cands)

    def test_timed_is_never_more_than_2_minutes_over_the_schedule(self):
        cands = [(d, 15.0, k) for k, d in enumerate(MIN)]   # a bus every minute, boarded with no wait
        first = {k: (True, 0) for k in range(len(MIN))}
        s = r5_fast.fastest_trip(cands, MIN)[0]
        t = r5_fast.fastest_trip(r5_fast.timed_cands(cands, first, 2.0), MIN)[0]
        self.assertLessEqual(t, s + 2.0)


class Map(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.CM = paths.load("convenience-map.py")

    def test_muni_add_adds_the_timing(self):
        self.assertAlmostEqual(self.CM.muni_add([1.0, 0.5, 0.2, -10.0]), 1.0 + 0.5 - 10.0)

    def test_itin_meta_writes_the_timing_fourth(self):
        m = {"sched": 30.0, "timed": 19.0, "ewt": 20.0, "crowd": 21.0, "ukdft": 20.5, "cov": {}}
        self.assertEqual(self.CM.itin_meta(m, {"adjust": 1})["adj"], [1.0, 1.0, 0.5, -11.0])

    def test_a_pair_is_never_timed_below_its_itinerary(self):
        # the matrix's trip is a 20-minute walk (20.5 at its midpoint); the riding itinerary takes 35 on the schedule,
        # 22 timed, so the walk stays quicker and timing takes nothing off
        self.assertEqual(MAW.clip_pair_timing(20.0, 35.0, -13.0), 0.0)
        # timed at 17, the itinerary beats the walk: the pair comes down to 17
        self.assertEqual(MAW.clip_pair_timing(20.0, 30.0, -13.0), -3.5)
        # the matrix's minute is the itinerary's: the whole saving stands
        self.assertEqual(MAW.clip_pair_timing(29.5, 29.5, -13.0), -13.0)
        # between: down to the timed itinerary only
        self.assertEqual(MAW.clip_pair_timing(25.5, 30.0, -10.0), -5.5)
        self.assertEqual(MAW.clip_pair_timing(25.5, 30.0, 1.0), 1.0)

    def test_frequent_lines_with_uneven_gaps_and_mid_hour_starts_are_not_timed(self):
        T = timed_wait.line_hour_table(MAW.EWT_FILE)
        self.assertTrue(all(v[0] > 6 for v in T.values() if v[1]), "a timed line-hour waits over 6 minutes at random")

    def test_keys_reach_as_far_as_timing_can_save(self):
        self.assertGreaterEqual(MAW.timed_save_bound("am"), timed_wait.RAIL_SWT_MAX - 2.0)


if __name__ == "__main__":
    unittest.main()
