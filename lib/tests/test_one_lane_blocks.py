#!/usr/bin/env python3
"""One-way and divided blocks with more than the one lane streets.json gives them score on the lanes they have (lib/comfort.py
load_one_lane_blocks(), tools/street-roles/one-lane-blocks.json), and the local roads beside the Panhandle and over Geary's
underpasses don't carry the main roadway's traffic.

    python3 lib/tests/test_one_lane_blocks.py

Standard library only, and no held DataSF copies, so the site's CI runs every test here.
"""
import copy
import csv
import json
import pathlib
import sys
import unittest

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path[:0] = [str(ROOT), str(ROOT / "lib")]
import comfort as C  # noqa: E402
import signal_comfort as SIGNAL  # noqa: E402
from lib import paths  # noqa: E402

CM, OL, HC = (paths.load(f) for f in ("comfort-map.py", "one-lane-blocks.py", "hin-cut-through.py"))


def jload(path):
    return json.loads(pathlib.Path(path).read_text())


STREETS, INPUTS, TRAFFIC = jload(C.STREETS), jload(C.INPUTS), jload(C.TRAFFIC)
# lanes counted in OpenStreetMap, and by INRIX where it has the block
NAMED = {"6310000": 2, "159000": 2, "15173000": 3, "7710206": 3, "7710207": 3, "12727001": 2, "12289101": 3, "8629002": 2}
RIGHT = {"5460000": "Fell, Shrader to Stanyan", "9770000": "Oak, Shrader to Stanyan", "4776101": "Diamond Heights",
         "8665101": "Mansell, held until someone looks", "6994101": "Holloway, held until someone looks"}


def network(fixed=True):
    B = dict(STREETS["blocks"], lanes=list(STREETS["blocks"]["lanes"]), dir=list(STREETS["blocks"]["dir"]))
    if fixed:
        was = C.load_lanes(B)
    else:
        C.load_one_way_lanes(B)
        was = C.load_uneven_lanes(B)
    vol = {i: 300.0 + i % 700 for i in range(0, len(B["cnn"]), 3)}
    return C.ComfortNetwork(B, INPUTS, vol, {}, None, [STREETS["roles"][r] == "walk" for r in B["role"]], simple=True, layer_lanes=was)


class OneLaneBlocks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.new, cls.old = network(), network(False)

    def test_named_blocks_have_their_lanes(self):
        for cnn, n in NAMED.items():
            i = self.new.ix[cnn]
            self.assertEqual((self.new.road_lanes(i), self.old.road_lanes(i)), (n, 1), cnn)
            self.assertTrue(self.new.one_way(i), cnn)

    def test_blocks_with_one_lane_keep_it(self):
        for cnn, where in RIGHT.items():
            self.assertEqual(self.new.road_lanes(self.new.ix[cnn]), 1, where)

    def test_only_listed_blocks_change_and_no_estimated_traffic_does(self):
        rows = C.one_lane_blocks()
        self.assertEqual({self.new.B["cnn"][i] for i in range(self.new.n) if self.new.B["lanes"][i] != self.old.B["lanes"][i]}, set(rows))
        self.assertEqual(self.new.cls_per_lane, self.old.cls_per_lane)
        self.assertEqual([i for i in range(self.new.n) if self.new.mot(i) != self.old.mot(i)], [])

    def test_the_walking_score_and_the_panel_read_them(self):
        net = copy.copy(self.new)
        net._sig = SIGNAL.Inputs(net, senior_inputs=({}, {}))
        for cnn, n in NAMED.items():
            i = net.ix[cnn]
            self.assertEqual(SIGNAL.arm_figures(net, (i,))[0], n, cnn)
            row = next(x for x in CM.block_rows(i, net, C, {}, {})["s"] if CM.STR[x[0]] == "Drive lanes")
            self.assertEqual(row[1].split(":")[0], str(n), cnn)
            self.assertIn("OpenStreetMap way %d" % C.one_lane_blocks()[cnn]["osm_way"], row[3])

    def test_a_block_that_no_longer_matches_stops_the_load(self):
        B = dict(STREETS["blocks"], lanes=list(STREETS["blocks"]["lanes"]), dir=list(STREETS["blocks"]["dir"]))
        C.load_one_lane_blocks(B)
        with self.assertRaises(ValueError):
            C.load_one_lane_blocks(B)
        with self.assertRaises(ValueError):
            C.load_one_lane_blocks(dict(B, cnn=["x"] * len(B["cnn"])))


class Verdicts(unittest.TestCase):
    def say(self, sfmta, osm, older=None, inrix=None, transit=False, curb=None):
        return OL.judge(sfmta, osm, older if older is not None else osm and osm[0], inrix, transit, curb)[:2]

    def test_a_correction_needs_a_source(self):
        two = (2, 0, 0)
        self.assertEqual(self.say(0, two), ("wrong", 2))                    # nobody at SFMTA counted it
        self.assertEqual(self.say(1, two, inrix=2.1), ("wrong", 2))         # two newer sources against one
        self.assertEqual(self.say(1, two), ("can't tell", 1))               # one against one
        self.assertEqual(self.say(1, two, inrix=2.5), ("wrong", 2))         # an average rounds down
        self.assertEqual(self.say(1, two, inrix=1.6), ("can't tell", 1))
        self.assertEqual(self.say(0, (3, 0, 0), inrix=2.624), ("wrong", 2))
        self.assertEqual(self.say(0, None, inrix=1.5), ("can't tell", 1))   # which doesn't show one lane
        self.assertEqual(self.say(0, None, inrix=2), ("can't tell", 1))
        self.assertEqual(self.say(0, (3, 0, 0), inrix=2), ("wrong", 2))     # the lower where they differ
        self.assertEqual(self.say(0, two, inrix=1), ("can't tell", 1))
        self.assertEqual(self.say(0, two, older=1), ("can't tell", 1))      # an edit since the earlier read
        self.assertEqual(self.say(0, two, curb=16), ("can't tell", 1))
        self.assertEqual(self.say(1, (1, 0, 1), inrix=2), ("right", 1))     # the other lane is a bus lane
        self.assertEqual(self.say(0, two, transit=True), ("can't tell", 1))

    def test_turn_and_bus_lanes_are_not_through_lanes(self):
        way = {"oneway": "yes", "lanes": "3"}
        self.assertEqual(OL.through(way), (3, 0, 0))
        self.assertEqual(OL.through(dict(way, **{"lanes:bus": "1", "turn:lanes": "left|none|none"})), (1, 1, 1))
        self.assertEqual(OL.through({"oneway": "yes", "lanes": "2", "turn:lanes": "left|left"}), (2, 0, 0))   # they all turn
        self.assertIsNone(OL.through({"lanes": "2"}))

    def test_held_streets_keep_sfmtas_count(self):
        held = [r for r in csv.DictReader(OL.CSV.read_text().splitlines()) if r["street"] in OL.HELD]
        self.assertGreaterEqual(len(held), 21)
        self.assertEqual({r["lanes"] for r in held}, {"1"})

    def test_the_files_hold_together(self):
        d, rows = jload(OL.OUT), list(csv.reader(OL.CSV.read_text().splitlines()))[1:]
        self.assertEqual(OL.checks(d, rows, STREETS), [])
        self.assertTrue(OL.checks(d, rows[1:], STREETS))
        self.assertTrue(OL.checks(dict(d, blocks=d["blocks"][1:]), rows, STREETS))


class LocalRoads(unittest.TestCase):
    def test_fell_and_oak_local_roads_do_not_carry_the_roadway(self):
        peak = {r["cnn"]: r.get("peak", 0) for r in TRAFFIC["blocks"]}
        for local, (main, _own) in HC.LOCAL_ROADS.items():
            self.assertLess(peak.get(local, 0), 600, local)     # 1,797 on Fell and 1,824 on Oak before
            self.assertGreater(peak[main], 1200, main)

    def test_geary_over_its_underpasses_carries_its_own_cars(self):
        rows = {r["cnn"]: r for r in TRAFFIC["blocks"]}
        for c, (own, other) in HC.UNDERPASS_ROADS.items():
            self.assertEqual(rows[c]["divided_with"], other)
            if c in ("6041101", "6041201"):
                self.assertGreater(rows[c]["peak"], 2000, c)     # the underpass's own roadway
            else:
                self.assertLess(rows[c]["peak"], 900 if c in ("6045101", "6045201") else 800, c)      # 2,112 to 2,465 before, the underpass's cars with its own; Baker to Lyon has 855

    def test_each_level_gets_its_own_links(self):
        ids = {x for own, _o in HC.UNDERPASS_ROADS.values() for x in own}
        mod, dual = {"6041102": {"daily": 43911}}, {"6041102": "6041201"}
        HC.split_underpasses(mod, dual, [([], {"a_b": x, "daily": 1000, "ft": 4}) for x in ids])
        self.assertEqual((mod["6041102"]["daily"], mod["6041103"]["daily"], dual["6041102"]), (1000, 2000, "6041202"))

    def test_the_split(self):
        items = [([], {"a_b": a, "daily": v, "ft": 7}) for a, v in (("26437_26445", 7189), ("26437_32859", 21335), ("32860_26436", 31725))]
        both = {"daily": 28524, "a_b": "26437_26445+26437_32859", "ft": 7, "links": 2}
        oak = {"daily": 31725, "a_b": "32860_26436", "ft": 7, "links": 1}
        mod, count = {"5460000": both, "12890000": both, "9770000": oak, "12953000": oak}, {"9770000": {"daily": 29470}}
        HC.split_local_roads(mod, count, items)
        self.assertEqual({c: m["daily"] for c, m in mod.items()}, {"5460000": 7189, "12890000": 21335, "12953000": 31725})
        self.assertEqual(count, {"12953000": {"daily": 29470}})


class BlockGrades(unittest.TestCase):
    # before, in the weekday PM peak: F on all but the Oak block (E) and the Fell one (D)
    WORST = {"6310000": "C", "159000": "C", "7710206": "D", "7710207": "D", "15173000": "D", "924201": "D", "11944201": "D", "6045101": "C", "6047102": "C", "9770000": "A", "5460000": "A"}

    def test_the_named_blocks_grades_in_the_pm_peak(self):
        grades = jload(ROOT / "site/data/comfort-map/block-grades.json")["hcm"]["pm"]
        for cnn, worst in self.WORST.items():
            self.assertLessEqual(grades[STREETS["blocks"]["cnn"].index(cnn)], worst, cnn)


if __name__ == "__main__":
    unittest.main()
