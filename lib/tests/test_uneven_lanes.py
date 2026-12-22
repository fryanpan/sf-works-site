#!/usr/bin/env python3
"""Two-way blocks with more lanes one way than the other score on the lanes they have (lib/comfort.py
load_uneven_lanes(), tools/street-roles/uneven-lanes.json), not on twice the busier direction.

    python3 lib/tests/test_uneven_lanes.py

SFMTA's lane layer holds the busier direction's lanes, and streets.json doubles it: Larkin St north of McAllister St,
3 lanes north and 1 south, read as 6 lanes in the walking score, the bike score and the Comfort Map's panel. Standard
library only, and no held DataSF copies, so the site's CI runs every test here.
"""
import copy
import csv
import json
import pathlib
import sys
import unittest

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "lib"))
import comfort as C  # noqa: E402
import signal_comfort as SIGNAL  # noqa: E402
from lib import paths  # noqa: E402

CM = paths.load("comfort-map.py")
UL = paths.load("uneven-lanes.py")
LARKIN = "8122000"      # Larkin St, McAllister St to Golden Gate Ave: 3 lanes north, 1 south


def jload(path):
    return json.loads(pathlib.Path(path).read_text())


STREETS, INPUTS = jload(C.STREETS), jload(C.INPUTS)
ROWS = C.uneven_lanes()


def network(fixed):
    """The real blocks and speeds, 600 cars an hour on every listed block, no bikeways, with or without the fix."""
    B = dict(STREETS["blocks"], lanes=list(STREETS["blocks"]["lanes"]), dir=list(STREETS["blocks"]["dir"]))
    C.load_one_way_lanes(B)
    was = C.load_uneven_lanes(B) if fixed else {}
    ix = {c: i for i, c in enumerate(B["cnn"])}
    vol = {i: 300.0 + i % 700 for i in range(0, len(B["cnn"]), 3)}
    vol.update({ix[c]: 600.0 for c in ROWS})
    walk = [STREETS["roles"][r] == "walk" for r in B["role"]]
    return C.ComfortNetwork(B, INPUTS, vol, {}, None, walk, simple=True, layer_lanes=was)


class UnevenLanes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.new, cls.old = network(True), network(False)

    def test_every_listed_block_has_its_own_count(self):
        self.assertGreaterEqual(len(ROWS), 157)
        for cnn, r in ROWS.items():
            i = self.new.ix[cnn]
            self.assertEqual((self.new.road_lanes(i), self.old.road_lanes(i)), (r["lanes"], 2 * r["lanes_op"]), cnn)
        listed = {self.new.ix[c] for c in ROWS}
        self.assertEqual([i for i in range(self.new.n) if self.new.B["lanes"][i] != self.old.B["lanes"][i]], sorted(listed))

    def test_walking_crosses_the_lanes_there_are(self):
        i = self.new.ix[LARKIN]
        for net, lanes in ((self.old, 6), (self.new, 4)):
            net = copy.copy(net)
            net._sig = SIGNAL.Inputs(net, senior_inputs=({}, {}))
            self.assertEqual(SIGNAL.arm_figures(net, (i,))[0], lanes)

    def test_biking_drops_the_four_lane_term_on_three_lanes(self):
        """Jensen's four-or-more-lanes term is worth +0.68 to a rider in a lane of their own, passed from further away:
        a three-lane street doesn't have it."""
        three = [self.new.ix[c] for c, r in ROWS.items() if r["lanes"] == 3 and r["lanes_op"] == 2]
        self.assertGreaterEqual(len(three), 142)
        flex = {self.new.B["cnn"][i]: {"m": {"4": 2 * self.new.B["ft"][i] / 5280.0}} for i in three}
        old, new = copy.copy(self.old), copy.copy(self.new)
        old.bikeways = new.bikeways = flex      # a separated lane both ways, end to end
        for i in three:
            self.assertEqual(new.facilities(i), [(1.0, "flex")])
            for net, lane in ((old, 1), (new, 0)):
                want = C.bike_segment_utility(net.mot(i), net.speed_kmh(i), "flex", lane, net.d)
                self.assertAlmostEqual(net.bike_parts(i)[0][2], want)
            self.assertLess(new.bike_parts(i)[0][2], old.bike_parts(i)[0][2])
            self.assertLessEqual(new.score(i, "bike"), old.score(i, "bike"))

    def test_the_panel_prints_the_count_and_its_source(self):
        for cnn in list(ROWS)[::12] + [LARKIN]:
            i, r = self.new.ix[cnn], ROWS[cnn]
            p = CM.block_rows(i, self.new, C, {}, {})
            row = next(x for x in p["s"] if CM.STR[x[0]] == "Drive lanes")
            self.assertEqual((p["i"]["lanes"], row[1].split(":")[0]), (r["lanes"], str(r["lanes"])))
            self.assertIn("OpenStreetMap way %d" % r["osm_way"], CM.STR[row[3]])
        row = CM.block_rows(self.new.ix["100000"], self.new, C, {}, {})["s"][-1]
        self.assertEqual((CM.STR[row[0]], CM.STR[row[3]][:6]), ("Drive lanes", "DataSF"))

    def test_no_estimated_traffic_moves(self):
        self.assertEqual(self.new.cls_per_lane, self.old.cls_per_lane)
        self.assertEqual(self.new.cls_lane_q, self.old.cls_lane_q)
        self.assertEqual([i for i in range(self.new.n) if self.new.mot(i) != self.old.mot(i)], [])
        nets = [copy.copy(n) for n in (self.old, self.new)]
        for n in nets:
            n.vol = {i: v for i, v in n.vol.items() if n.B["cnn"][i] not in ROWS}
            n._sig = SIGNAL.Inputs(n, senior_inputs=({}, {}))
        for cnn in ROWS:
            i = self.new.ix[cnn]
            self.assertEqual(SIGNAL.class_vph(nets[0], i), SIGNAL.class_vph(nets[1], i))

    def test_a_block_that_no_longer_matches_stops_the_load(self):
        B = dict(STREETS["blocks"], lanes=list(STREETS["blocks"]["lanes"]), dir=list(STREETS["blocks"]["dir"]))
        C.load_uneven_lanes(B)
        with self.assertRaises(ValueError):
            C.load_uneven_lanes(B)
        with self.assertRaises(ValueError):
            C.load_uneven_lanes(dict(B, cnn=["x"] * len(B["cnn"])))


class Disagreements(unittest.TestCase):
    def test_the_files_hold_together(self):
        d, table = jload(UL.OUT), list(csv.reader(UL.CSV.read_text().splitlines()))[1:]
        self.assertEqual(UL.checks(d, STREETS, table), [])
        self.assertTrue(UL.checks(d, STREETS, table[1:]))

    def test_an_unresolved_block_keeps_its_count(self):
        open_ = [r["cnn"] for r in csv.DictReader(UL.CSV.read_text().splitlines()) if r["settled_by"] == "unresolved"]
        self.assertGreater(len(open_), 200)
        self.assertEqual(set(open_) & set(ROWS), set())


class Published(unittest.TestCase):
    def test_the_map_shows_the_corrected_counts(self):
        """The Comfort Map's published panel rows, from site/data/comfort-map."""
        tiles = (ROOT / "site" / "data" / "comfort-map" / "tiles").glob("*.json")
        shown = {r["i"]["cnn"]: r["i"]["lanes"] for f in tiles for r in jload(f)["b"].values()}
        for cnn, r in ROWS.items():
            self.assertEqual(shown[cnn], r["lanes"], cnn)


if __name__ == "__main__":
    unittest.main()
