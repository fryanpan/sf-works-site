#!/usr/bin/env python3
"""A comfortable walk or ride counts on the convenience map however much longer than the shortest route it is, as long
as its time against the drive earns it (convenience-map.py run_variants(), tier_share(): the people a route suits each
take the best route they're comfortable on, counted on the curve that counts a trip half at 1.5x the drive). Bryan, 2026-12-10, of a 25% limit on a route's length: "Can we simplify and
remove the 25% criteria? It seems like the 1.5x already covers it."

One home and a store at a corner 1,000 ft away on a 20%-comfortable street, or 2,000 ft on an 80%-comfortable one.
The search itself needs numpy and scipy, which CI's Python has neither of; the rest runs there.

    python3 tools/travel/tests/test_long_routes_count.py
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import math  # noqa: E402
import unittest  # noqa: E402
from unittest import mock  # noqa: E402

from lib import paths  # noqa: E402

CM = paths.load("convenience-map.py")
sys.modules.setdefault(CM.__name__, CM)   # run_variants()' forked workers find their functions by module name

try:
    import numpy as np
    import scipy  # noqa: F401
except ImportError:
    np = None


def pb(t, car):
    """a grocery trip's chance of going without the car with a ride of t minutes on offer (convenience-map.py p_noncar())"""
    return CM.p_noncar("grocery", {"bike": t}, car)


def share(minutes, levels, car):
    """The share counted for one home's rides: minutes and levels per band (BANDS), as the build counts them."""
    return CM.tier_share("bike_c", CM.with_any(minutes[0], minutes[1:], levels), car, "grocery")


class CountingRule(unittest.TestCase):
    # the ride on any street takes 10 minutes (20% comfortable); the 30% to 80% tiers' takes 13 (80% comfortable)
    MINS = [10.0, 10.0, 10.0] + [13.0] * 6 + [None]
    LEVELS = [20, 20, 20] + [80] * 6 + [None]

    def test_longer_ride_counts_by_its_level_and_time(self):
        # the 20% the short ride suits take it; the next 60% take the 80% ride
        self.assertAlmostEqual(share(self.MINS, self.LEVELS, 10.0), 0.2 * pb(10.0, 10.0) + 0.6 * pb(13.0, 10.0))

    def test_longer_ride_far_slower_than_the_drive_counts_less(self):
        self.assertAlmostEqual(share(self.MINS, self.LEVELS, 4.0), 0.2 * pb(10.0, 4.0) + 0.6 * pb(13.0, 4.0))
        self.assertLess(share(self.MINS, self.LEVELS, 4.0), share(self.MINS, self.LEVELS, 10.0))


class Pool:
    """A stand-in for run_variants()' process pool: one home's minutes and levels for each variant, no search."""

    def __init__(self, *_a, **_k):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *_a):
        return False

    def map(self, _job, variants):
        for name, _m, r in variants:
            q = 0 if r is None else CM.BANDS.index(r)
            t = CountingRule.MINS[q]
            yield name, [[math.inf if t is None else t]], [[CountingRule.LEVELS[q] or 0]]


class Variants(unittest.TestCase):
    def test_a_30_percent_longer_ride_keeps_its_minutes(self):
        with mock.patch("concurrent.futures.ProcessPoolExecutor", Pool):
            cols = CM.run_variants({}, {}, {m: [{}] for m in ("walk", "bike")}, 1)
        mins = [CM.r1(cols["bike"][0][0])] + [CM.r1(cols["bike_t%d" % r][0][0]) for r in CM.TIERS]
        self.assertEqual(mins, CountingRule.MINS)
        self.assertAlmostEqual(share(mins, CM.band_levels(cols, "bike", 0, 0), 10.0), 0.2 * pb(10.0, 10.0) + 0.6 * pb(13.0, 10.0))


class FakeNet:
    """Two corners: the home at 0, the store at 1, joined by a 1,000 ft block (vertex 2, 20% comfortable) and a 2,000 ft
    one (vertex 3, 80% comfortable)."""

    def __init__(self):
        self.nn, self.nv = 2, 4
        self.src, self.dst = np.array([0, 0]), np.array([2, 3])
        self.cost, self.level = np.array([1000.0, 2000.0]), np.array([20, 80])
        self.arrive = np.array([-1, -1, 1, 1])
        self.corner_level = np.array([0, 0])
        self._rev_index = None


@unittest.skipUnless(np, "needs numpy and scipy")
class Search(unittest.TestCase):
    def test_every_tier_keeps_its_own_route(self):
        net = FakeNet()
        home = {m: (np.array([0]), np.array([0.0])) for m in ("walk", "bike")}
        cols = CM.run_variants({"walk": net, "bike": net}, home, {m: [{1: 0.0}] for m in ("walk", "bike")}, 2)
        got = {r: float(cols["bike_t%d" % r][0][0]) for r in CM.TIERS}
        short = float(cols["bike"][0][0])
        self.assertAlmostEqual(got[20], short, places=4)
        for r in range(30, 90, 10):   # twice as long as the shortest
            self.assertAlmostEqual(got[r], 2 * short, places=4)
        self.assertFalse(math.isfinite(got[90]))
        mins = [CM.r1(short)] + [CM.r1(got[r]) for r in CM.TIERS]
        self.assertAlmostEqual(share(mins, CM.band_levels(cols, "bike", 0, 0), 2 * short), 0.2 * pb(short, 2 * short) + 0.6 * pb(2 * short, 2 * short), places=2)   # minutes to 0.1


if __name__ == "__main__":
    unittest.main()
