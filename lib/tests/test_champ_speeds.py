#!/usr/bin/env python3
"""Tests for lib/champ_speeds.py, the SF-CHAMP car speeds the convenience map routes on.

    python3 lib/tests/test_champ_speeds.py

The name rule, the extract's checks and direction, the tracked extract itself, and (where numpy and scipy are
installed, which CI's plain Python is not) the join to a drive segment.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import json  # noqa: E402
import unittest  # noqa: E402

from lib import champ_speeds as C  # noqa: E402


def link(a, b, ft, name, coords):
    return {"a": a, "b": b, "ft": ft, "streetname": name, "geometry": json.dumps({"type": "LineString", "coordinates": coords})}


def per(rows):
    """{tp: [{a, b, cspd_1}]} with every period at the given mph."""
    return {tp: [{"a": a, "b": b, "cspd_1": v} for a, b, v in rows] for tp in C.PERIODS}


class Names(unittest.TestCase):
    def test_type_word_dropped(self):
        self.assertEqual(C.norm_name("Franklin Street"), "FRANKLIN")
        self.assertEqual(C.norm_name("FRANKLIN"), "FRANKLIN")
        self.assertEqual(C.norm_name("O'Farrell Street"), "OFARRELL")
        self.assertEqual(C.norm_name("San Jose Avenue"), "SANJOSE")
        self.assertEqual(C.norm_name("19th Avenue"), "19TH")
        self.assertEqual(C.norm_name(None), "")

    def test_directions_and_aliases(self):
        self.assertEqual(C.norm_name("Buena Vista Avenue East"), C.norm_name("BUENA VISTA     EAST"))
        self.assertEqual(C.norm_name("Martin Luther King Junior Drive"), C.norm_name("MLK"))
        self.assertEqual(C.norm_name("Great Highway"), C.norm_name("LOWER GREAT HW"))
        self.assertEqual(C.norm_name("Avenue N"), "AVENUEN")
        self.assertEqual(C.norm_name("South Van Ness Avenue"), "SOUTHVANNESS")


class Extract(unittest.TestCase):
    def setUp(self):
        self.min_sf = C.MIN_SF
        C.MIN_SF = 1

    def tearDown(self):
        C.MIN_SF = self.min_sf

    def test_reversed_to_run_a_to_b(self):
        # SF-CHAMP's geometry runs b to a: a westbound link's coordinates run east
        d = C.extract([link(1, 2, 11, "PINE", [[-122.41, 37.79], [-122.42, 37.79]])], per([(1, 2, 15.0)]))
        a, b, ft, name, pts, v = d["links"][0]
        self.assertEqual((a, b, ft, name), (1, 2, 11, "PINE"))
        self.assertEqual(pts, [-122.42, 37.79, -122.41, 37.79])
        self.assertEqual(v, [15.0] * 5)

    def test_skips_connectors_outside_and_closed(self):
        L = [link(1, 2, 6, "None", [[-122.41, 37.79], [-122.42, 37.79]]),       # centroid connector
             link(3, 4, 11, "OAK", [[-122.2, 37.8], [-122.21, 37.8]]),          # Oakland
             link(5, 6, 11, "OAK", [[-122.43, 37.77], [-122.44, 37.77]]),
             link(7, 8, 11, "FELL", [[-122.43, 37.775], [-122.44, 37.775]])]
        d = C.extract(L, per([(1, 2, 20.0), (3, 4, 20.0), (5, 6, 14.0), (7, 8, 0.0)]))
        self.assertEqual([x[:2] for x in d["links"]], [[5, 6]])
        self.assertEqual(d["closed_links"], 1)

    def test_missing_period_fails(self):
        p = per([(5, 6, 14.0)])
        p["PM"] = []
        with self.assertRaises(SystemExit):
            C.extract([link(5, 6, 11, "OAK", [[-122.43, 37.77], [-122.44, 37.77]])], p)

    def test_speed_out_of_range_fails(self):
        with self.assertRaises(SystemExit):
            C.extract([link(5, 6, 11, "OAK", [[-122.43, 37.77], [-122.44, 37.77]])], per([(5, 6, 140.0)]))


class Tracked(unittest.TestCase):
    """The extract in the repository: its size, keys, and direction on SF's one-way pairs."""
    @classmethod
    def setUpClass(cls):
        cls.d = C.load(str(ROOT))

    def test_size_and_keys(self):
        L = self.d["links"]
        self.assertGreaterEqual(len(L), C.MIN_SF)
        self.assertEqual(len({(x[0], x[1]) for x in L}), len(L))
        self.assertEqual(self.d["periods"], C.PERIODS)
        self.assertTrue(all(0 < v <= 75 for x in L for v in x[5]))

    def test_one_way_pairs_run_the_right_way(self):
        # Pine runs west and Bush east; Franklin north and Gough mostly south
        def share(name, axis, sign):
            rs = [x for x in self.d["links"] if x[3] == name and x[2] != 6]
            ok = [x for x in rs if (x[4][-2 + axis] - x[4][axis]) * sign > 0]
            return len(ok) / len(rs)
        self.assertGreater(share("PINE", 0, -1), 0.9)
        self.assertGreater(share("BUSH", 0, +1), 0.9)
        self.assertGreater(share("FRANKLIN", 1, +1), 0.75)


class Join(unittest.TestCase):
    """Matcher on a toy street, in a plane of metres."""
    def setUp(self):
        try:
            import numpy  # noqa: F401
            import scipy  # noqa: F401
        except ImportError:
            self.skipTest("numpy and scipy")
        # 1 degree = 1 metre here; an eastbound HAYES link at 20 mph and a westbound one at 10
        data = {"periods": C.PERIODS, "links": [
            [1, 2, 11, "HAYES", [0, 0, 100, 0], [20] * 5],
            [2, 1, 11, "HAYES", [100, 5, 0, 5], [10] * 5],
            [3, 4, 2, "US 101", [0, 300, 100, 300], [50] * 5]]}
        self.M = C.Matcher(data, "AM", lambda lon, lat: (lon, lat))

    def test_same_way_and_name(self):
        self.assertEqual(self.M.speed({"highway": "residential", "name": "Hayes Street"}, (10, 2), (60, 2)), 20)
        self.assertEqual(self.M.speed({"highway": "residential", "name": "Hayes Street"}, (60, 3), (10, 3)), 10)

    def test_other_name_far_off_is_none(self):
        self.assertIsNone(self.M.speed({"highway": "residential", "name": "Grove Street"}, (10, 2), (60, 2)))
        self.assertIsNone(self.M.speed({"highway": "residential", "name": "Hayes Street"}, (10, 60), (60, 60)))

    def test_cross_street_is_none(self):
        self.assertIsNone(self.M.speed({"highway": "residential", "name": "Hayes Street"}, (50, -20), (50, 20)))

    def test_freeway_only_meets_freeway(self):
        self.assertEqual(self.M.speed({"highway": "motorway", "name": "Bayshore Freeway"}, (10, 302), (60, 302)), 50)
        self.assertIsNone(self.M.speed({"highway": "residential"}, (10, 302), (60, 302)))

    def test_ramp_takes_a_ramp_and_slow_artefacts_are_dropped(self):
        M = C.Matcher({"periods": C.PERIODS, "links": [[1, 2, 2, "US 101", [0, 0, 100, 0], [50] * 5],
                                                       [3, 4, 5, None, [0, 10, 100, 10], [30] * 5],
                                                       [5, 6, 11, "HAYES", [0, 200, 100, 200], [1] * 5]]}, "AM",
                      lambda lon, lat: (lon, lat))
        self.assertEqual(M.speed({"highway": "motorway_link"}, (10, 4), (60, 4)), 30)
        self.assertEqual(M.speed({"highway": "motorway"}, (10, 6), (60, 6)), 50)
        self.assertIsNone(M.speed({"highway": "residential", "name": "Hayes Street"}, (10, 200), (60, 200)))

    def test_opposite_only(self):
        M = C.Matcher({"periods": C.PERIODS, "links": [[1, 2, 11, "HAYES", [0, 0, 100, 0], [20] * 5]]}, "AM",
                      lambda lon, lat: (lon, lat))
        self.assertEqual(M.speed({"highway": "residential", "name": "Hayes Street"}, (60, 1), (10, 1)), 20)
        self.assertEqual(M.matched(), {"opposite": 1.0})


if __name__ == "__main__":
    unittest.main()
