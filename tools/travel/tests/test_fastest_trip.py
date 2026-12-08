#!/usr/bin/env python3
"""lib/r5_fast.py fastest_trip(): the convenience map's transit trip is the fastest total trip, per departure minute
with its wait at home, at the median minute (Bryan, 2026-12-08: "For transit please use the fastest total trip,
including walking, using whatever mode works"), and adding a feed never makes a trip slower.

    ~/.venvs/sf-works-geo/bin/python tools/travel/tests/test_fastest_trip.py
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
import random  # noqa: E402
import unittest  # noqa: E402

from lib import r5_fast  # noqa: E402


def median_of_options(cands):
    """The rule fastest_trip() replaced: every option listed once, by its own minutes (no wait at home), the upper
    middle."""
    opts = sorted((t, i) for _l, t, i in cands)
    return opts[len(opts) // 2]


MIN = [0, 60, 120, 180]   # four departure minutes, in seconds after midnight as R5 keys them


class FastestTrip(unittest.TestCase):
    def test_fastest_trip_not_the_middle_option(self):
        """An express leaving every minute (20 minutes) and slow locals (35 to 38): the median of the options picks a
        local, the fastest trip the express."""
        cands = [(d, 20.0, k) for k, d in enumerate(MIN)] + [(d, 35.0 + k, 4 + k) for k, d in enumerate(MIN)]
        self.assertGreater(median_of_options(cands)[0], 30)
        t, i = r5_fast.fastest_trip(cands, MIN)
        self.assertEqual(t, 20.0)
        self.assertLess(i, 4)

    def test_a_lucky_catch_counts_only_at_its_minute(self):
        """One bus, leaving home at minute 3, 12 minutes door to door: from minute 0 it takes 15 with the wait at
        home, from minute 1 14, and so on. The trip scored is the median minute's (14), not the lucky 12."""
        cands = [(180, 12.0, 0)]
        t, _i = r5_fast.fastest_trip(cands, MIN)
        self.assertEqual(t, 14.0)

    def test_a_trip_that_left_is_gone(self):
        """A trip leaving at minute 0 doesn't serve minute 1 on: those minutes take the next one."""
        cands = [(0, 10.0, 0), (180, 20.0, 1)]
        self.assertEqual(r5_fast.fastest_trip(cands, MIN), (21.0, 1))   # 10, 22, 21, 20: the upper middle

    def test_minute_no_trip_leaves_after_counts_slower(self):
        cands = [(0, 10.0, 0)]
        self.assertIsNone(r5_fast.fastest_trip(cands, MIN))
        self.assertEqual(r5_fast.fastest_trip([(60, 10.0, 0)], MIN), None)
        self.assertEqual(r5_fast.fastest_trip([(120, 10.0, 0)], MIN), (12.0, 0))   # 12, 11, 10 and none: the upper middle

    def test_adding_a_feed_never_makes_a_trip_slower(self):
        """Random option sets; a second feed adds options (BART's, numbered on from Muni's): the trip scored is never
        slower. The median-of-options rule fails this on the same draws."""
        rng = random.Random(8)
        median_slower = 0
        for _ in range(2000):
            muni = [(rng.choice(MIN), rng.uniform(10, 60), k) for k in range(rng.randrange(1, 10))]
            bart = [(rng.choice(MIN), rng.uniform(10, 60), 10 + k) for k in range(rng.randrange(1, 6))]
            a, b = r5_fast.fastest_trip(muni, MIN), r5_fast.fastest_trip(muni + bart, MIN)
            if a is not None:
                self.assertIsNotNone(b)
                self.assertLessEqual(b[0], a[0])
            median_slower += median_of_options(muni + bart)[0] > median_of_options(muni)[0] + 1e-9
        self.assertGreater(median_slower, 0)


if __name__ == "__main__":
    unittest.main()
