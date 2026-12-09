#!/usr/bin/env python3
"""lib/r5_fast.py fastest_trip(): the convenience map's transit trip is the fastest total trip, per departure minute
with its wait at home, at the median minute (Bryan, 2026-12-08: "For transit please use the fastest total trip,
including walking, using whatever mode works"), and adding a feed never makes a trip slower.

    ~/.venvs/sf-works-geo/bin/python tools/travel/tests/test_fastest_trip.py
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
import os  # noqa: E402
import random  # noqa: E402
import types  # noqa: E402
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


class SearchWindows(unittest.TestCase):
    def test_the_hour_is_searched_in_ten_minute_windows(self):
        """The Fable review, 2026-12-08: one McRaptor search over 8:00 to 9:00 listed trips to about 8:10 only, so
        each piece of the hour gets its own search."""
        w = r5_fast.search_windows(8 * 3600, 9 * 3600)
        self.assertEqual(len(w), 6)
        self.assertEqual(w[0], (8 * 3600, 8 * 3600 + 600))
        self.assertEqual(w[-1][1], 9 * 3600)
        self.assertTrue(all(b == c for (_a, b), (c, _d) in zip(w, w[1:])))


class SingleSearch(unittest.TestCase):
    """Option C, 2026-12-08: the minutes come from R5's matrix, the waits and crowding from one itinerary search over
    the hour, which lists trips only for its first minutes."""
    T = 8 * 3600

    def test_one_search_is_scored_over_the_minutes_it_lists(self):
        """Trips listed leaving home at 8:00 to 8:10 only, as one search over the hour lists them: scored over all
        sixty minutes, fifty have no trip and the median is none; scored over the minutes listed, a trip."""
        cands = [(self.T + 60 * m, 25.0, m) for m in range(11)]
        whole = r5_fast.scored_minutes(self.T, self.T + 3600, cands, single=False)
        self.assertEqual(len(whole), 60)
        self.assertIsNone(r5_fast.fastest_trip(cands, whole))
        listed = r5_fast.scored_minutes(self.T, self.T + 3600, cands, single=True)
        self.assertEqual(listed[-1], self.T + 600)
        self.assertEqual(r5_fast.fastest_trip(cands, listed), (25.0, 5))

    def test_single_search_changes_the_cache_key(self):
        """An itinerary from one search is cached apart from a windowed one."""
        old = os.environ.pop("R5_SINGLE", None)
        try:
            windowed = r5_fast.pick_version()
            os.environ["R5_SINGLE"] = "1"
            self.assertTrue(r5_fast.single_search())
            self.assertNotEqual(r5_fast.pick_version(), windowed)
        finally:
            os.environ.pop("R5_SINGLE", None)
            if old is not None:
                os.environ["R5_SINGLE"] = old


class RidingMinutes(unittest.TestCase):
    """convenience-map.py riding_minutes(): under --muni-timing matrix a nearest place's Muni minute is the matrix's
    only where it rides (rides(): it beats R5's own walk for the pair); where it ties that walk, the matrix timed the
    walk and the riding itinerary's minute is used."""
    def setUp(self):
        from lib import paths
        self.CM = paths.load("convenience-map.py")

    def test_matrix_minute_where_it_rides(self):
        self.assertEqual(self.CM.riding_minutes(14.0, 30.0, 17.2), 14.5)   # whole minute rounded down: its midpoint
        self.assertEqual(self.CM.riding_minutes(14.3, None, 17.2), 14.3)

    def test_itinerary_minute_where_walking_ties(self):
        """A 12-minute matrix time with R5's walk also 12 is the walk: the transit minute is the riding trip's 19."""
        self.assertEqual(self.CM.riding_minutes(12.0, 12.0, 19.0), 19.0)
        self.assertEqual(self.CM.riding_minutes(float("inf"), 13.0, 19.0), 19.0)

    def test_r5_walk_not_counted_as_muni(self):
        """Sampled pair 26 of 2026-12-08: matrix 1 minute, R5's walk 1, the Street Roles walk 11.6. The rule before (a
        matrix minute 4 under the Street Roles walk rides) called the 1-minute walk a Muni trip; R5's walk says walk."""
        self.assertTrue(1.0 < 11.6 - 4.0)   # the rule before
        self.assertFalse(self.CM.rides(1.0, 1.0))
        self.assertTrue(self.CM.rides(21.0, 27.0))
        self.assertTrue(self.CM.rides(48.0, None))
        self.assertFalse(self.CM.rides(float("inf"), None))


def chain(*links):
    """A McRaptor state chain from the first link (access) to the last (egress), as SimpleNamespaces."""
    back = None
    for f in links:
        back = types.SimpleNamespace(back=back, **f)
    return back


class ChainTimes(unittest.TestCase):
    def test_a_transfer_counts_no_extra_minute(self):
        """Walk 120 s to stop 1 (there at 8:02), board at 8:05, off at stop 2 at 8:15, walk 60 s to stop 3 (there at
        8:16, r5py's transfer state), board at 8:20, off at stop 4 at 8:30, walk 90 s home: leaves 8:00, arrives
        8:31:30, 31.5 minutes. r5py's leg sums give 32.5: its transfer wait carries a minute the next ride's wait
        already holds."""
        T = 8 * 3600
        s = chain(dict(stop=1, time=T + 120, pattern=-1),
                  dict(stop=2, time=T + 900, boardTime=T + 300, pattern=7),
                  dict(stop=3, time=T + 960, pattern=-1),
                  dict(stop=4, time=T + 1800, boardTime=T + 1200, pattern=8),
                  dict(stop=-1, time=T + 1890, pattern=-1))
        leave, arrive = r5_fast.chain_times(s, {"WALK": {1: 120}}, {"WALK": {4: 90}})
        self.assertEqual((leave, arrive), (T, T + 1890))
        self.assertEqual((arrive - leave) / 60.0, 31.5)
        # the leg sums as median_trip() added them before: walks, rides, waits, the transfer's wait + 60 s
        legs = 120 + (300 - 120) + (900 - 300) + 60 + (960 - 900 - 60 + 60) + (1200 - 960) + (1800 - 1200) + 90
        self.assertEqual(legs / 60.0, 32.5)


if __name__ == "__main__":
    unittest.main()
