#!/usr/bin/env python3
"""A BART or Caltrain ride on the convenience map waits by its own timetable: tools/travel/muni-actual-waits.py's
Adjuster, which adds each Muni line's measured excess wait and crowding to an R5 option, adds nothing to a rail ride,
and still adds Muni's to the Muni rides of the same trip.

    python3 tools/travel/tests/test_rail_waits.py
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import collections  # noqa: E402
import unittest  # noqa: E402

from lib import paths  # noqa: E402

MAW = paths.load("muni-actual-waits.py")
AM8 = 8 * 3600 + 5 * 60   # a boarding at 8:05 am


class RailWaits(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.A = MAW.Adjuster(1.4)
        cls.muni_1 = cls.A.ewt("1", 8)[0]   # 1 California's measured excess wait at 8 am
        assert cls.muni_1, "the 1 California has an 8 am excess wait in heat_line_hour.csv"

    def test_a_bart_ride_gets_no_muni_wait_or_crowding(self):
        cov = collections.Counter()
        self.assertEqual(self.A.rides([("BART:Yellow-S", "SUBWAY", 0, AM8, 14.0)], cov), (0.0, 0.0, 0.0))
        self.assertEqual(cov["rail_schedule"], 1)
        self.assertEqual(cov["no_ewt"], 0)

    def test_a_caltrain_ride_gets_none(self):
        cov = collections.Counter()
        self.assertEqual(self.A.rides([("CT:Local Weekday", "RAIL", 1, AM8, 9.0)], cov), (0.0, 0.0, 0.0))
        self.assertEqual(cov["rail_schedule"], 1)

    def test_a_rail_route_id_that_matches_a_muni_line_still_gets_none(self):
        # BART's own GTFS numbers its routes "1" to "20", the same strings as Muni's 1 California to 19 Polk
        self.assertEqual(self.A.rides([("1", "SUBWAY", 0, AM8, 14.0)]), (0.0, 0.0, 0.0))

    def test_the_muni_rides_of_a_mixed_trip_keep_their_wait(self):
        cov = collections.Counter()
        ew, _cf, _cu = self.A.rides([("1", "BUS", 0, AM8, 10.0), ("BART:Yellow-S", "SUBWAY", 0, AM8 + 900, 14.0)], cov)
        self.assertAlmostEqual(ew, self.muni_1)
        self.assertEqual(cov["boardings"], 2)
        self.assertEqual(cov["rail_schedule"], 1)


if __name__ == "__main__":
    unittest.main()
