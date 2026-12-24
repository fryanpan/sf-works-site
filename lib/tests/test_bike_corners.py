#!/usr/bin/env python3
"""Furth's 2026 crossing table, as lib/bike_corners.py holds it, read off the source, and the three classes a corner gets.

    python3 lib/tests/test_bike_corners.py
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import unittest  # noqa: E402

from lib import bike_corners as BC  # noqa: E402

# Exhibit 2, each column as drawn, bottom to top: (lanes, mph, island ft, [(level, its top volume)]). Transcribed from
# the figure, apart from the module's own table.
EXHIBIT_2 = [
    (2, 25, None, [(1, 9000), (2, 17000), (3, 99999)]),
    (3, 38, None, [(1, 9000), (2, 17000), (3, 99999)]),
    (4, 25, None, [(1, 6000), (2, 12000), (3, 19000), (4, 99999)]),
    (6, 38, None, [(1, 6000), (2, 12000), (3, 19000), (4, 99999)]),
    (2, 39, None, [(1, 6000), (2, 12000), (3, 18000), (4, 99999)]),
    (4, 45, None, [(2, 10000), (3, 14000), (4, 99999)]),
    (4, 25, 6, [(1, 12000), (2, 24000), (3, 99999)]),
    (4, 25, 4, [(1, 6000), (2, 24000), (3, 99999)]),
    (4, 45, 10, [(1, 8000), (2, 17000), (3, 99999)]),
    (4, 45, 5, [(2, 17000), (3, 99999)]),
]


class Exhibit2(unittest.TestCase):
    def test_every_column_at_every_step(self):
        for lanes, mph, island, bands in EXHIBIT_2:
            lo = 0
            for level, top in bands:
                for adt in (lo, (lo + top) // 2, top):
                    self.assertEqual(BC.crossing_level(lanes, adt, mph, island), level, (lanes, mph, island, adt))
                lo = top + 1

    def test_an_island_never_raises_the_level(self):
        for lanes in (1, 2, 3, 4, 6):
            for mph in (25, 38, 39, 45):
                for adt in range(0, 40001, 500):
                    plain = BC.crossing_level(lanes, adt, mph)
                    for island in (3, 6, 20, "unknown"):
                        self.assertLessEqual(BC.crossing_level(lanes, adt, mph, island), plain)

    def test_shallow_island_on_three_lanes_takes_the_lower_column(self):
        self.assertEqual(BC.crossing_level(3, 8000, 25, 4), 1)     # island column says 2, no island says 1
        self.assertEqual(BC.crossing_level(3, 20000, 25, 4), 2)    # island column says 2, no island says 3

    def test_unknown_depth_takes_the_smaller_credit(self):
        self.assertEqual(BC.crossing_level(4, 9000, 25, "unknown"), BC.crossing_level(4, 9000, 25, 5))

    def test_missing_input_is_an_error_not_a_guess(self):
        for bad in ((0, 5000, 25), (2, None, 25), (2, 5000, None)):
            self.assertRaises(ValueError, BC.crossing_level, *bad)

    def test_exhibit_3(self):
        self.assertEqual(BC.trail_level(2, 8000, 25), 1)
        self.assertEqual(BC.trail_level(2, 20000, 30, beacon=True), 1)
        self.assertEqual(BC.trail_level(2, 20000, 30), 3)
        self.assertEqual(BC.trail_level(2, 20000, 40, beacon=True), 4)

    def test_a_path_keeps_its_island(self):
        self.assertEqual(BC.trail_level(4, 13000, 30), 3)
        self.assertEqual(BC.trail_level(4, 13000, 30, island="unknown"), 2)
        self.assertEqual(BC.trail_level(4, 11000, 30, island=6), 1)


class Range(unittest.TestCase):
    ERR = {"main": 1.4, "res": (0.5, 1.6)}

    def test_a_modelled_main_street_has_a_range_either_way(self):
        lo, hi = BC.daily_range(9448, "model", True, self.ERR)
        self.assertAlmostEqual(lo, 9448 / 1.4)
        self.assertAlmostEqual(hi, 9448 * 1.4)
        self.assertEqual([BC.crossing_level(2, x, 29) for x in (lo, 9448, hi)], [1, 2, 2])

    def test_a_modelled_side_street_uses_the_quartiles(self):
        self.assertEqual(BC.daily_range(1000, "model", False, self.ERR), (625, 2000))

    def test_a_range_always_holds_its_figure(self):
        self.assertEqual(BC.daily_range(1700, "typical", False, self.ERR, 300, 1200), (300, 1700))
        self.assertIsNone(BC.daily_range(1700, "typical", False, self.ERR))


class Stops(unittest.TestCase):
    def test_one_missing_sign_is_not_rated(self):
        # two streets: both approaches of one stop, and one of the other's two
        self.assertTrue(BC.stops_incomplete([(2, 2), (1, 2)]))
        self.assertEqual(BC.corner_result([{"level": 1}], "side_stop", stops_missing=True), ("none", "stop_missing"))

    def test_a_plain_side_stop_or_none_is_rated(self):
        for s in ([(0, 2), (1, 1)], [(0, 2), (2, 2)], [(0, 2), (0, 1)], [(2, 2), (2, 2)], [(1, 2)]):
            self.assertFalse(BC.stops_incomplete(s), s)


class Corner(unittest.TestCase):
    def test_levels_fold_into_three_classes(self):
        for level, c in ((1, "fine"), (2, "fine"), (3, "confident"), (4, "assertive")):
            self.assertEqual(BC.corner_result([{"level": level}], "side_stop"), (c, "crossing"))
        self.assertEqual(set(BC.CLASS.values()), set(BC.RANK))

    def test_the_hardest_crossing_sets_the_corner(self):
        self.assertEqual(BC.corner_result([{"level": 1}, {"level": 3}], "side_stop"), ("confident", "crossing"))

    def test_signals_and_all_way_stops_are_fine(self):
        for cr in ([], [{"level": 4}], [{"level": None, "why": "ramp"}]):
            self.assertEqual(BC.corner_result(cr, "signal"), ("fine", "signal"))
            self.assertEqual(BC.corner_result(cr, "all_way"), ("fine", "all_way"))

    def test_a_planned_signal_is_fine(self):
        self.assertEqual(BC.corner_result([{"level": 4}], "side_stop", pending=True), ("fine", "pending"))

    def test_nothing_to_cross(self):
        # a ring where streets meet, no mark where one street only changes its name, meets a path or ends
        self.assertEqual(BC.corner_result([], "uncontrolled"), ("empty", "no_crossing"))
        self.assertEqual(BC.corner_result([], "side_stop", pending=True), ("empty", "no_crossing"))
        self.assertEqual(BC.corner_result([], "uncontrolled", meet=False), ("off", "no_corner"))
        self.assertTrue(BC.streets_meet(["14TH ST", "14TH ST", "WOODWARD ST"]))
        for legs in (["A ST"], ["A ST", "A ST", "A ST"], ["A ST", "B ST"], []):
            self.assertFalse(BC.streets_meet(legs), legs)

    def test_nothing_to_cross_is_not_claimed_where_the_lists_disagree_or_at_a_ramp(self):
        for meet in (True, False):
            self.assertEqual(BC.corner_result([], "side_stop", disagree=True, meet=meet), ("none", "lists_disagree"))
            self.assertEqual(BC.corner_result([], "uncontrolled", ramp=True, meet=meet), ("none", "ramp"))
        # a corner rated on a real crossing keeps its rating
        self.assertEqual(BC.corner_result([{"level": 1}], "side_stop", ramp=True, disagree=True), ("fine", "crossing"))

    def test_a_ramp_is_not_rated(self):
        self.assertEqual(BC.corner_result([{"level": 1}, {"level": None, "why": "ramp"}], "side_stop"), ("none", "ramp"))


if __name__ == "__main__":
    unittest.main()
