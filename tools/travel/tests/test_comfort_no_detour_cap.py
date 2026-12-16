#!/usr/bin/env python3
"""A comfortable walk or ride counts however much longer it is than the shortest route; only the trip's time limit
bounds it. Bryan, 2026-12-15 (docs/decisions/street-safety.md in sf-works): "No cap". This replaced the 25% or
1,760 ft detour cap residents-travel.py had applied below the time limit.

On a fixture street graph a home has a short, stressful route to the place (1,000 ft, worst block 20%) and a calm
one three times as long (3,000 ft, worst block 80%), both inside the 15-minute ride (RIDE_FPM x SHORT_MIN). The
comfort search, run as comfort_access() runs it (the levels from the top down, a level counts when its shortest
route is within trip_room()), must score the trip at 80%. Under the old cap the room was 2,760 ft and it scored 20%.

    python3 tools/travel/tests/test_comfort_no_detour_cap.py
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import heapq  # noqa: E402
import unittest  # noqa: E402

from lib import paths  # noqa: E402

RT = paths.load("residents-travel.py", "residents_travel")

# corners: 0 home, 1 the place; 2 and 3 on the calm detour. (a, b, feet, level)
STREETS = [(0, 1, 1000, 20), (0, 2, 1000, 80), (2, 3, 1000, 80), (3, 1, 1000, 80)]
HOME, PLACE, N = 0, 1, 4


def shortest(level):
    adj = {}
    for a, b, ft, lv in STREETS:
        if lv >= level:
            adj.setdefault(a, []).append((b, ft)); adj.setdefault(b, []).append((a, ft))  # noqa: E702
    d, q = [float("inf")] * N, [(0, HOME)]
    d[HOME] = 0
    while q:
        du, u = heapq.heappop(q)
        if du > d[u]:
            continue
        for v, ft in adj.get(u, []):
            if du + ft < d[v]:
                d[v] = du + ft
                heapq.heappush(q, (d[v], v))
    return d[PLACE]


def trip_level(limit):
    """The trip's comfort level, as comfort_access() finds it."""
    D = shortest(0)
    if D > limit:
        return None
    room = float(RT.trip_room([D], limit)[0])
    for lv in sorted({s[3] for s in STREETS}, reverse=True):
        if shortest(lv) <= room + 1e-6:
            return lv
    return None


class NoDetourCap(unittest.TestCase):
    def test_fixture_calm_route_is_inside_the_time_limit(self):
        limit = RT.RIDE_FPM * RT.SHORT_MIN
        self.assertLess(shortest(80), limit)
        self.assertGreater(shortest(80), max(1.25 * shortest(0), shortest(0) + 1760))

    def test_room_is_the_time_limit(self):
        limit = RT.RIDE_FPM * RT.SHORT_MIN
        for D in (100.0, 1000.0, 5000.0, limit):
            self.assertEqual(float(RT.trip_room([D], limit)[0]), float(limit),
                             "a %d ft trip may only take %d ft, below the %d ft limit" %
                             (D, RT.trip_room([D], limit)[0], limit))

    def test_long_calm_route_counts(self):
        limit = RT.RIDE_FPM * RT.SHORT_MIN
        self.assertEqual(trip_level(limit), 80, "a calm route 3x the shortest, inside the time limit, was filtered out")

    def test_time_limit_still_binds(self):
        # with a limit between the two routes, only the stressful one fits
        self.assertEqual(trip_level(2000), 20)

    def test_no_detour_constants_left(self):
        for name in ("DETOUR_PCT", "DETOUR_FT", "detour_cap"):
            self.assertFalse(hasattr(RT, name), "residents-travel.py still defines %s" % name)


if __name__ == "__main__":
    unittest.main()
