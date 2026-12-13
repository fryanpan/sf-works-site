#!/usr/bin/env python3
"""The ride a tap draws on the convenience map is never a less comfortable one than the ride its figure counts. The
figure counts the ride whose comfort tier times the curve for its time against the drive is largest (convenience-map.py
counted_tiers(), comfort_band(); the curve counts a trip half at 1.5x the drive, 2x for high school); where that ride is more than 25% longer than the shortest, past the limit the drawn ride keeps
(test_bike_route_most_comfortable.py), the counted ride is drawn (drawn_level()). Bryan, 2026-12-10: "Can we simplify
and remove the 25% criteria? It seems like the 1.5x already covers it."

    python3 tools/travel/tests/test_bike_route_counted.py
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import math  # noqa: E402
import unittest  # noqa: E402

from lib import paths  # noqa: E402

CM = paths.load("convenience-map.py")

# one home's ride by tier: 8 minutes on any street to the 20% tier, 11 to the 50% tier (over 25% longer), 20 at 60%
RIDE = {None: 8.0, 10: 8.0, 20: 8.0, 30: 11.0, 40: 11.0, 50: 11.0, 60: 20.0, 70: math.inf, 80: math.inf, 90: math.inf}


def counted(car, kind="grocery"):
    return CM.counted_tiers(lambda r: [RIDE[r]], [car], kind)[0]


def pc(r, cut=1.5):
    """the curve a trip counts on (convenience-map.py p_competitive())"""
    return 1.0 / (1.0 + (r / cut) ** 1.735)


def expect(car, cut=1.5):
    """the tier whose floor x pc(minutes with the start / car) is largest, the more comfortable on a tie"""
    best, top = None, 0.0
    for r in CM.TIERS:
        t = CM.bike_start({"bike": [CM.r1(RIDE[r])]})["bike"][0]
        if t is None or not math.isfinite(t):
            continue
        v = r * pc(t / car, cut)
        if v >= top:
            best, top = r, v
    return best


class CountedRide(unittest.TestCase):
    def test_a_longer_more_comfortable_ride_is_counted(self):
        self.assertEqual(counted(8.0), 50)   # 11.4 minutes with the start: 50 x pc(1.43) beats 20 x pc(1.05)
        self.assertEqual(counted(7.0), 50)   # and still past 1.5x: 50 x pc(1.63) beats 20 x pc(1.2)

    def test_the_counted_tier_is_the_largest_level_times_the_curve(self):
        for car in (2.0, 5.5, 6.0, 7.0, 8.0, 14.0, 25.0, 40.0):
            self.assertEqual(counted(car), expect(car), car)
            self.assertEqual(counted(car, "high"), expect(car, 2.0), car)
        self.assertEqual(counted(40.0), 60)   # on a long drive the 20-minute ride at 60% earns more

    def test_no_drive_is_the_fastest(self):
        self.assertIsNone(counted(None))

    def test_the_counted_ride_takes_the_minutes_the_map_shows(self):
        for car in (2.0, 5.5, 6.0, 7.0, 8.0, 14.0):
            tl = CM.bike_start({"bike": [CM.r1(RIDE[r]) for r in [None] + CM.TIERS]})["bike"]
            self.assertEqual(CM.bike_start({"bike": [CM.r1(RIDE[counted(car)])]})["bike"][0], CM.comfort_pick(tl, car, "grocery"))

    def test_high_school_takes_its_own_cut(self):
        # at 2x a slower ride counts more than at 1.5x, so high school takes the 60% ride on a shorter drive
        self.assertEqual(counted(22.0, "high"), 60)
        self.assertEqual(counted(22.0), 50)

    def test_drawn(self):
        best = CM.best_levels(lambda r: [RIDE.get(r, math.inf)], CM.TIERS, [RIDE[None]])[0]
        self.assertEqual(best, 20)   # the most comfortable within 25% of the shortest
        self.assertEqual(CM.drawn_level(best, 50, RIDE[50], RIDE[None]), 50)   # the counted ride is longer: draw it
        self.assertEqual(CM.drawn_level(best, 10, RIDE[10], RIDE[None]), 20)
        self.assertEqual(CM.drawn_level(best, None, RIDE[None], RIDE[None]), 20)


if __name__ == "__main__":
    unittest.main()
