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
STREET, LEVEL, KIND, LANES, CARS, SRC, MPH, ISLAND, ALT, RANGE = range(10)


def corner(*streets):
    """(result, why, crossings) of the one corner where these streets meet."""
    got = [i for i, s in enumerate(D["s"]) if set(streets) <= {D["names"][k] for k in s}]
    assert len(got) == 1, (streets, got)
    i = got[0]
    return D["results"][D["r"][i]], D["why_codes"][D["why"][i]], D["x"][i]


class Signals(unittest.TestCase):
    def test_every_signal_and_all_way_stop_is_fine(self):
        n = 0
        for i, c in enumerate(D["control"]):
            if c in (2, 3):
                n += 1
                self.assertEqual(D["results"][D["r"][i]], "fine", D["node"][i])
        self.assertGreater(n, 3000)

    def test_valencia(self):
        # protected corners and bike signals are signals like any other
        for st in ("16TH ST", "17TH ST", "18TH ST"):
            self.assertEqual(corner("VALENCIA ST", st)[:2], ("fine", "signal"), st)


class SeventeenthSt(unittest.TestCase):
    def test_hoff_crosses_17th(self):
        r, _w, x = corner("17TH ST", "HOFF ST")
        self.assertEqual(r, "fine")
        self.assertEqual((D["names"][x[0][STREET]], x[0][LEVEL], x[0][SRC], x[0][RANGE]), ("17TH ST", 2, "model", [1, 2]))
        self.assertEqual((D["names"][x[1][STREET]], x[1][KIND]), ("HOFF ST", "priority"))

    def test_monument_is_the_middle_estimate(self):
        r, _w, x = corner("17TH ST", "MONUMENT WAY")
        self.assertEqual((r, x[0][LEVEL], x[0][RANGE]), ("confident", 3, [2, 3]))

    def test_shotwell_isnt_rated(self):
        # the city's list has both of 17th's signs and one of Shotwell's two
        self.assertEqual(corner("17TH ST", "SHOTWELL ST")[:2], ("none", "stop_missing"))

    def test_prosper_has_nothing_to_cross(self):
        self.assertEqual(corner("17TH ST", "PROSPER ST")[:2], ("off", "no_crossing"))

    def test_shotwells_neighbors_are_all_way(self):
        for st in ("15TH ST", "18TH ST", "19TH ST"):
            self.assertEqual(corner(st, "SHOTWELL ST")[1], "all_way", st)


class Estimates(unittest.TestCase):
    def test_every_modelled_figure_has_a_range(self):
        rows = [x for X in D["x"] for x in X or [] if x[KIND] == "gap"]
        self.assertGreater(sum(1 for x in rows if x[SRC] == "model"), 1000)
        self.assertEqual([x for x in rows if x[SRC] in ("model", "share") and not x[RANGE]], [])


class PathIsland(unittest.TestCase):
    def test_the_generator_passes_a_paths_island_on(self):
        src = (ROOT / "tools/travel/bike-corners.py").read_text(encoding="utf-8")
        self.assertRegex(src, r"BC\.trail_level\([^\n]*\bisl\)")


if __name__ == "__main__":
    unittest.main()
