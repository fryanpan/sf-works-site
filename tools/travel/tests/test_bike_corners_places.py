#!/usr/bin/env python3
"""The trial biking layer at real corners: what site/data/comfort-map/bike-corners.json must say at each, and what its
generator must do with a path's island.

    python3 tools/travel/tests/test_bike_corners_places.py

Reads the file on disk and runs nothing heavy. A corner here moves only when its source does: a new count, a new sign on
the city's list, a new design. Then read the source before changing the line.
"""
import json
import pathlib
import unittest

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
D = json.loads((ROOT / "site/data/comfort-map/bike-corners.json").read_text(encoding="utf-8"))
STREET, LEVEL, KIND, ALONG, LANES, CARS, SRC, MPH, MPH_SRC, ISLAND, ALT, RANGE = range(12)


def corner(*streets):
    got = [i for i, s in enumerate(D["s"]) if set(streets) <= {D["names"][k] for k in s}]
    assert len(got) == 1, (streets, got)
    i = got[0]
    return D["results"][D["r"][i]], (D["why_codes"][D["why"][i]] if D["why"][i] >= 0 else None), D["x"][i], D["d"][i]


class Valencia(unittest.TestCase):
    def test_rows_listed_before_the_2025_rebuild_take_no_share(self):
        for st in ("16TH ST", "18TH ST", "19TH ST", "20TH ST", "21ST ST", "22ND ST", "23RD ST"):
            r, why, _x, d = corner("VALENCIA ST", st)
            self.assertEqual((r, why), ("none", "stale"), st)
            self.assertEqual([q[4] for q in d if q[0] == "protected"], [2025], st)

    def test_17th_is_paint_and_posts(self):
        self.assertEqual(corner("VALENCIA ST", "17TH ST")[:2], ("none", "posts"))

    def test_no_share_anywhere_from_a_stale_or_unfit_design(self):
        for i, r in enumerate(D["r"]):
            if D["results"][r] in D["meta"]["survey"]:
                self.assertTrue(any(q[0] == D["results"][r] and q[3] is None for q in D["d"][i]), D["node"][i])


class SeventeenthSt(unittest.TestCase):
    def test_hoff_crosses_17th_and_17th_goes_first(self):
        r, _w, x, _d = corner("17TH ST", "HOFF ST")
        self.assertEqual(r, "2")
        self.assertEqual((D["names"][x[0][STREET]], x[0][ALONG], x[0][SRC], x[0][RANGE]), ("17TH ST", "first", "model", [1, 2]))
        self.assertEqual((D["names"][x[1][STREET]], x[1][KIND], x[1][ALONG]), ("HOFF ST", "priority", "stop"))

    def test_side_streets_with_a_stop_sign(self):
        for st in ("HOFF ST", "MARS ST", "TEMPLE ST", "ORD ST"):
            self.assertEqual(corner("17TH ST", st)[2][0][ALONG], "first", st)

    def test_side_streets_with_no_stop_record(self):
        for st in ("ALBION ST", "DEARBORN ST", "ABBEY ST", "MONUMENT WAY"):
            self.assertEqual(corner("17TH ST", st)[2][0][ALONG], "none", st)

    def test_traffic_near_a_step_shows_both_levels(self):
        for st in ("DEARBORN ST", "ABBEY ST", "HOFF ST", "ALBION ST"):
            self.assertEqual(corner("17TH ST", st)[2][0][RANGE], [1, 2], st)
        self.assertEqual(corner("17TH ST", "MONUMENT WAY")[2][0][RANGE], [2, 3])

    def test_shotwell_isnt_scored(self):
        # the city's list has both of 17th's signs and one of Shotwell's two
        self.assertEqual(corner("17TH ST", "SHOTWELL ST")[:2], ("none", "stop_missing"))

    def test_shotwells_neighbors_are_all_way(self):
        for st in ("15TH ST", "18TH ST", "19TH ST"):
            self.assertEqual(corner(st, "SHOTWELL ST")[1], "all_way", st)


class Estimates(unittest.TestCase):
    def test_every_modelled_figure_has_a_range(self):
        rows = [x for X in D["x"] for x in X or [] if x[KIND] == "gap"]
        self.assertGreater(sum(1 for x in rows if x[SRC] == "model"), 1000)
        self.assertEqual([x for x in rows if x[SRC] in ("model", "share") and not x[RANGE]], [])

    def test_the_step_is_never_hidden(self):
        self.assertGreater(D["meta"]["counts"]["range_crosses_a_step"], 400)


class PathIsland(unittest.TestCase):
    def test_the_generator_passes_a_paths_island_on(self):
        src = (ROOT / "tools/travel/bike-corners.py").read_text(encoding="utf-8")
        self.assertRegex(src, r"BC\.trail_level\([^\n]*\bisl\)")


if __name__ == "__main__":
    unittest.main()
