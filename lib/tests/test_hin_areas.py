#!/usr/bin/env python3
"""Tests for the area-based High Injury Network (lib/hin_areas.py and its output).

    python3 lib/tests/test_hin_areas.py

The clipping on shapes whose areas are known, the search on made-up districts (it reaches its share, stays in one
four-way piece, finds the obvious answer where there is one, and gives the same squares whatever order its input
comes in), and the map's file, site/data/street-safety/hin-areas.json: every district's area holds at least 70% of its
people and is one piece. No data is fetched.
"""
import json
import math
import pathlib
import random
import sys
import unittest

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import hin_areas as H  # noqa: E402

OUT = ROOT / "site" / "data" / "street-safety" / "hin-areas.json"


class Clip(unittest.TestCase):
    def test_concave_ring_in_a_box(self):
        # An L: a 2 x 2 square with its top right 1 x 1 cut out, area 3. The box [0.5, 2] x [0.5, 2] holds
        # 1.5 x 1.5 less the cut corner's 1 x 1, so 1.25.
        L = [(0, 0), (2, 0), (2, 1), (1, 1), (1, 2), (0, 2)]
        self.assertAlmostEqual(abs(H.ring_area(L)), 3.0)
        self.assertAlmostEqual(abs(H.ring_area(H.clip_to_box(L, 0.5, 0.5, 2, 2))), 1.25)
        self.assertEqual(H.clip_to_box(L, 5, 5, 6, 6), [])

    def test_hole_subtracts(self):
        outer = [(0, 0), (10, 0), (10, 10), (0, 10)]
        hole = [(4, 4), (6, 4), (6, 6), (4, 6)]
        self.assertAlmostEqual(H.clip_area([[outer, hole]], (0, 0, 10, 10)), 96.0)
        self.assertAlmostEqual(H.clip_area([[outer, hole]], (4, 4, 6, 6)), 0.0)

    def test_district_squares_add_up(self):
        # A district 3.5 squares wide and 2 tall, its land cut by a shoreline running down the middle of the 2nd column.
        c = H.CELL_FT
        d = [[[(0, 0), (3.5 * c, 0), (3.5 * c, 2 * c), (0, 2 * c)]]]
        land = [[[(1.5 * c, -c), (5 * c, -c), (5 * c, 3 * c), (1.5 * c, 3 * c)]]]
        # Squares both outlines cross are measured on a 33 x 33 lattice, so each is good to about a 33rd of a square.
        sq = H.district_cells(d, land)
        self.assertAlmostEqual(sum(sq.values()), 2 * c * 2 * c, delta=0.05 * c * c)
        self.assertNotIn((0, 0), sq)
        self.assertAlmostEqual(sq[(1, 0)], c * c / 2, delta=0.03 * c * c)
        self.assertAlmostEqual(sq[(3, 1)], c * c / 2, delta=1e-6 * c * c)    # only the district crosses it: exact


def grid(w, h):
    return {(i, j): 1.0 for i in range(w) for j in range(h)}


class Search(unittest.TestCase):
    def test_connected(self):
        self.assertTrue(H.connected({(0, 0), (1, 0), (1, 1)}))
        self.assertFalse(H.connected({(0, 0), (1, 1)}))      # corners only
        self.assertTrue(H.connected(set()))

    def test_bridges_two_clusters_by_the_short_way(self):
        # People at (0, 0) and (4, 0) in a 5 x 3 grid; 70% of 10 needs both, so the answer is the row between them.
        area = grid(5, 3)
        count = {(0, 0): 5, (4, 0): 5}
        cells, have, target = H.smallest_area(count, area)
        self.assertEqual(target, 7)
        self.assertEqual(have, 10)
        self.assertEqual(cells, {(i, 0) for i in range(5)})

    def test_leaves_out_what_it_can_spare(self):
        # 70% of 10 is 7: the 7 at one end is enough, and the 3 far away stays out.
        area = grid(10, 1)
        cells, have, _ = H.smallest_area({(0, 0): 7, (9, 0): 3}, area)
        self.assertEqual((cells, have), ({(0, 0)}, 7))

    def test_random_districts_reach_the_share_in_one_piece(self):
        rnd = random.Random(7)
        for trial in range(30):
            w, h = rnd.randint(4, 14), rnd.randint(4, 14)
            area = {c: rnd.uniform(0.3, 1.0) for c in grid(w, h)}
            count = {}
            for _ in range(rnd.randint(5, 80)):
                c = (min(w - 1, int(abs(rnd.gauss(w / 3, w / 4)))), min(h - 1, int(abs(rnd.gauss(h / 2, h / 4)))))
                count[c] = count.get(c, 0) + 1
            cells, have, target = H.smallest_area(count, area)
            total = sum(count.values())
            self.assertGreaterEqual(have, H.SHARE * total - 1e-9, trial)
            self.assertEqual(target, math.ceil(H.SHARE * total - 1e-9))
            self.assertTrue(H.connected(cells), trial)
            self.assertTrue(cells <= set(area), trial)
            # The same answer whatever order the dicts come in.
            items = list(count.items())
            rnd.shuffle(items)
            a_items = list(area.items())
            rnd.shuffle(a_items)
            self.assertEqual(H.smallest_area(dict(items), dict(a_items))[0], cells, trial)

    def test_edges_outline_a_block(self):
        self.assertEqual(len(H.edges({(0, 0), (1, 0)})), 6)
        self.assertEqual(len(H.edges({(0, 0), (1, 1)})), 8)


def _build_module():
    import importlib.util
    spec = importlib.util.spec_from_file_location("hin_areas_build", ROOT / "tools" / "street-safety" / "hin-areas.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class Window(unittest.TestCase):
    def test_a_year_counts_once_reports_reach_february(self):
        B = _build_module()
        rows = lambda *ds: [{"collision_datetime": d + "T12:00:00.000"} for d in ds]
        self.assertEqual(B.window(rows("2024-06-01", "2026-10-31"), "2026-12-04"), [2021, 2022, 2023, 2024, 2025])
        self.assertEqual(B.window(rows("2027-01-20"), "2027-01-25"), [2021, 2022, 2023, 2024, 2025])
        self.assertEqual(B.window(rows("2027-02-03"), "2027-02-05"), [2022, 2023, 2024, 2025, 2026])
        # A mis-dated report from after the read date moves nothing.
        self.assertEqual(B.window(rows("2026-10-31", "2031-05-05"), "2026-12-04"), [2021, 2022, 2023, 2024, 2025])


class Output(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = json.loads(OUT.read_text())

    def test_every_district_reaches_seventy_percent_in_one_piece(self):
        self.assertEqual([r["district"] for r in self.d["districts"]], list(range(1, 12)))
        for r in self.d["districts"]:
            cells = {tuple(c) for c in r["cells"]}
            self.assertEqual(len(cells), len(r["cells"]), r["district"])
            self.assertEqual(len(cells), r["squares"], r["district"])
            self.assertTrue(H.connected(cells), "district %d is not one piece" % r["district"])
            self.assertGreaterEqual(r["people_in"], r["target"], r["district"])
            self.assertGreaterEqual(r["people_in"] / r["people"], self.d["share"] - 1e-9, r["district"])
            self.assertGreaterEqual(r["share_people"], 0.70, r["district"])
            self.assertLessEqual(r["killed_in"], r["killed"])
            self.assertLess(r["area_in_sqmi"], r["area_sqmi"])
            self.assertLessEqual(r["area_in_sqmi"], r["squares"] * (H.CELL_FT / 5280) ** 2 + 1e-3)

    def test_city_adds_up(self):
        c, rs = self.d["city"], self.d["districts"]
        self.assertEqual(c["people"], sum(r["people"] for r in rs))
        # The city counts every drawn square once and everyone in one, whatever their district: at least the districts'
        # own people, and no more land than the districts' squares added up.
        self.assertGreaterEqual(c["people_in"], sum(r["people_in"] for r in rs))
        self.assertLessEqual(c["area_in_sqmi"], sum(r["area_in_sqmi"] for r in rs) + 1e-3)
        self.assertEqual(c["squares"], len({tuple(x) for r in rs for x in r["cells"]}))
        self.assertAlmostEqual(c["area_sqmi"], 47.1, delta=0.5)    # SF's land, as its analysis neighborhoods draw it
        self.assertEqual(self.d["years"][1] - self.d["years"][0], 4)

    def test_grid_matches_the_library(self):
        g = self.d["grid"]
        self.assertEqual((g["cell_ft"], g["lon0"], g["lat0"]), (H.CELL_FT, H.LON0, H.LAT0))
        self.assertAlmostEqual(g["ft_per_deg_lon"], H.FT_PER_DEG_LON, places=3)


if __name__ == "__main__":
    unittest.main()
