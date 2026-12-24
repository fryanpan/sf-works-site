#!/usr/bin/env python3
"""The trial biking layer at real corners: what site/data/comfort-map/bike-corners.json must say at each, and what its
generator must do with a path's island.

    python3 tools/travel/tests/test_bike_corners_places.py

Reads the file on disk and runs nothing heavy. A corner here moves only when its source does: a new count, a new sign on
the city's list, a new design. Then read the source before changing the line.
"""
import collections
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
        self.assertEqual(corner("17TH ST", "PROSPER ST")[:2], ("empty", "no_crossing"))

    def test_shotwells_neighbors_are_all_way(self):
        for st in ("15TH ST", "18TH ST", "19TH ST"):
            self.assertEqual(corner(st, "SHOTWELL ST")[1], "all_way", st)


class NoGaps(unittest.TestCase):
    """Every place streets meet has a mark, read off the street network itself and not the layer's own reasons."""
    @classmethod
    def setUpClass(cls):
        S = json.loads((ROOT / "site/data/street-roles/streets.json").read_text(encoding="utf-8"))
        cls.B, walk = S["blocks"], S["roles"].index("walk")
        cls.legs = collections.defaultdict(list)
        for k, role in enumerate(cls.B["role"]):
            if role != walk:
                for p in (cls.B["a"][k], cls.B["b"][k]):
                    cls.legs[p].append(cls.B["name"][k])
        cls.mark = {p: D["results"][r] for p, r in zip(D["node"], D["r"])}

    def test_every_corner_where_streets_meet_has_a_mark(self):
        meet = [p for p in D["node"] if len(self.legs[p]) > 2 and len(set(self.legs[p])) > 1]
        self.assertGreater(len(meet), 6500)
        self.assertEqual([sorted(set(self.legs[p])) for p in meet if self.mark[p] == "off"], [])

    def test_14th_and_woodward_has_a_ring(self):
        for st in ("WOODWARD ST", "RAMONA AVE"):
            self.assertEqual(corner("14TH ST", st)[:2], ("empty", "no_crossing"), st)

    def test_no_ramp_reads_as_nothing_to_cross(self):
        self.assertEqual([sorted(set(self.legs[p])) for p in D["node"] if self.mark[p] in ("off", "empty")
                          and any(n.endswith(" RAMP") for n in self.legs[p])], [])

    def test_no_blank_where_the_stop_sign_and_one_way_lists_disagree(self):
        # a stop sign on a leg our one-way data says only leads away, from the network's own inputs
        ci = json.loads((ROOT / "data/extract/calm-inputs/calm-inputs.json").read_text(encoding="utf-8"))
        both = {p for x in ci["stopped_approaches"] if x in ci["outbound_only"] for p in x[1:]} & set(self.mark)
        self.assertGreater(len(both), 30)
        self.assertEqual([sorted(set(self.legs[p])) for p in both if self.mark[p] in ("off", "empty")], [])
        # and corners where a person read the city's two lists (2026-12-24), some that match only by street name
        for a, b in (("06TH ST", "CLEMENTINA ST"), ("09TH ST", "NATOMA ST"), ("10TH ST", "JESSIE ST"), ("10TH ST", "SHERIDAN ST"),
                     ("ALEMANY BLVD", "ELLSWORTH ST"), ("ALEMANY BLVD", "ROUSSEAU ST"), ("FRANKLIN ST", "AUSTIN ST"), ("KEARNY ST", "MERCHANT ST")):
            got = [i for i, s in enumerate(D["s"]) if {a, b} <= {D["names"][k] for k in s}]   # 10th and Jessie meet twice
            self.assertIn("lists_disagree", [D["why_codes"][D["why"][i]] for i in got], (a, b))
            self.assertEqual([i for i in got if D["results"][D["r"][i]] in ("off", "empty")], [], (a, b))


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
