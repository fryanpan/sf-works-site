#!/usr/bin/env python3
"""Two-way blocks with more lanes one way than the other score on the lanes they have (lib/comfort.py
load_uneven_lanes(), tools/street-roles/uneven-lanes.json), not on twice the busier direction.

    python3 lib/tests/test_uneven_lanes.py

SFMTA's lane layer holds the busier direction's lanes, and streets.json doubles it: Duboce Ave west of Valencia St,
3 lanes one way and 1 the other, read as 6 lanes in the walking score, the bike score and the Comfort Map's panel. Standard
library only, and no held DataSF copies, so the site's CI runs every test here.
"""
import copy
import csv
import importlib.util
import json
import pathlib
import sys
import unittest
from unittest import mock

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "lib"))
import comfort as C  # noqa: E402
import signal_comfort as SIGNAL  # noqa: E402
import corner_waits as CW  # noqa: E402
from lib import paths  # noqa: E402

CM = paths.load("comfort-map.py")
UL = paths.load("uneven-lanes.py")
CV = paths.load("convenience-map.py")
_spec = importlib.util.spec_from_file_location("outcomes", ROOT / "analysis" / "crash-profiles" / "outcomes.py")
OC = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(OC)
HELD = (ROOT / "data" / "socrata-cache").is_dir()     # comfort.load() reads one held DataSF copy
DUBOCE = "4980000"      # Duboce Ave, Elgin Park to Valencia St: 3 lanes one way, 1 the other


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
        self.assertGreaterEqual(len(ROWS), 130)
        for cnn, r in ROWS.items():
            i = self.new.ix[cnn]
            self.assertEqual((self.new.road_lanes(i), self.old.road_lanes(i)), (r["lanes"], 2 * r["lanes_op"]), cnn)
        listed = {self.new.ix[c] for c in ROWS}
        self.assertEqual([i for i in range(self.new.n) if self.new.B["lanes"][i] != self.old.B["lanes"][i]], sorted(listed))

    def test_walking_crosses_the_lanes_there_are(self):
        i = self.new.ix[DUBOCE]
        for net, lanes in ((self.old, 6), (self.new, 4)):
            net = copy.copy(net)
            net._sig = SIGNAL.Inputs(net, senior_inputs=({}, {}))
            self.assertEqual(SIGNAL.arm_figures(net, (i,))[0], lanes)

    def test_biking_drops_the_four_lane_term_on_three_lanes(self):
        """Jensen's four-or-more-lanes term is worth +0.68 to a rider in a lane of their own, passed from further away:
        a three-lane street doesn't have it."""
        three = [self.new.ix[c] for c, r in ROWS.items() if r["lanes"] == 3 and r["lanes_op"] == 2]
        self.assertGreaterEqual(len(three), 100)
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
        for cnn in list(ROWS)[::12] + [DUBOCE]:
            i, r = self.new.ix[cnn], ROWS[cnn]
            p = CM.block_rows(i, self.new, C, {}, {})
            row = next(x for x in p["s"] if CM.STR[x[0]] == "Drive lanes")
            self.assertEqual((p["i"]["lanes"], row[1].split(":")[0]), (r["lanes"], str(r["lanes"])))
            self.assertIn("OpenStreetMap way %d" % r["osm_way"], row[3])
        row = CM.block_rows(self.new.ix["100000"], self.new, C, {}, {})["s"][-1]
        self.assertEqual((CM.STR[row[0]], CM.STR[row[3]][:6]), ("Drive lanes", "DataSF"))

    def test_the_panel_says_what_four_lanes_do(self):
        """More lanes to cross lower walking's corner grade; for biking they raise a bikeway's score and do nothing for
        riders sharing a lane."""
        i = self.new.ix[DUBOCE]
        says = lambda net: next(CM.STR[x[1]] if isinstance(x[1], int) else x[1] for x in CM.block_rows(  # noqa: E731
            i, net, C, {}, {})["s"] if CM.STR[x[0]] == "Drive lanes")
        self.assertEqual(says(self.new), "4: more to cross on foot")
        lane = copy.copy(self.new)
        lane.bikeways = {DUBOCE: {"m": {"4": 2 * lane.B["ft"][i] / 5280.0}}}
        self.assertEqual(says(lane), "4: more to cross on foot, but cars pass farther from the bikeway")

    def test_all_four_readers_agree_on_every_block(self):
        """The walking corner grade, the bike score, the panel and the convenience map's corner waits, which starts from
        the raw streets.json blocks."""
        net = copy.copy(self.new)
        net._sig = SIGNAL.Inputs(net, senior_inputs=({}, {}))
        waits, raw = CV.corner_waits_on(STREETS, net), CV.corner_waits_on(STREETS, self.old)
        for cw in (waits, raw):
            cw.ft = {}      # no curb width on file, so a crossing's width is its lanes
        net.bikeways = {c: {"m": {"4": 2 * net.B["ft"][net.ix[c]] / 5280.0}} for c in ROWS}
        for cnn, r in ROWS.items():
            i = net.ix[cnn]
            want = r["lanes"]
            self.assertEqual(SIGNAL.arm_figures(net, (i,))[0], want, cnn)
            self.assertEqual(CM.block_rows(i, net, C, {}, {})["i"]["lanes"], want, cnn)
            self.assertAlmostEqual((waits.width(i) - CW.PARK_FT) / CW.LANE_FT, want, msg=cnn)
            self.assertNotEqual(raw.width(i), waits.width(i), cnn)
            self.assertAlmostEqual(net.bike_parts(i)[0][2], C.bike_segment_utility(
                net.mot(i), net.speed_kmh(i), "flex", 1 if want >= 4 else 0, net.d), msg=cnn)

    def test_a_three_lane_block_has_no_lane_for_a_road_diet(self):
        B = STREETS["blocks"]
        ix = {c: i for i, c in enumerate(B["cnn"])}
        diet = {B["cnn"][i] for i in range(len(B["cnn"])) if OC.diet_block(B, i)}
        self.assertGreater(len(diet), 1000)
        self.assertEqual(diet & set(ROWS), set())
        for cnn in diet:       # two lanes a direction, and one a direction after
            self.assertIn((B["lanes"][ix[cnn]], B["lanes"][ix[cnn]] // 2), ((4, 2), (2, 1)), cnn)
        text = (ROOT / "analysis" / "crash-profiles" / "outcomes.py").read_text()
        self.assertEqual(text.count("diet_block(B, i)"), 3)      # its own line, the pass-fail test and the comfort score

    def test_load_applies_the_counts(self):
        class Called(Exception):
            pass

        def stop(B):
            self.assertEqual(B["cnn"], STREETS["blocks"]["cnn"])
            raise Called
        with mock.patch.object(C, "load_uneven_lanes", stop), self.assertRaises(Called):
            C.load()

    @unittest.skipUnless(HELD, "no held DataSF copies (data/socrata-cache/)")
    def test_the_loaded_network_has_them(self):
        net = C.load()
        self.assertEqual({net.B["cnn"][i]: net.B["lanes"][i] for i in net.layer_lanes},
                         {c: r["lanes"] for c, r in {**ROWS, **C.one_lane_blocks()}.items()})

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

    def test_one_new_edit_needs_a_second_source(self):
        """A block whose OpenStreetMap lane tags are days old waits, unless INRIX or an SFMTA page has the same count."""
        rows = [{"cnn": c, "street": "A ST", "lanes_op": 2, "lanes": 3, "osm_way": w} for c, w in
                (("1", 1), ("2", 2), ("3", 1), ("4", 3), ("5", 4), ("3579000", 1))]
        four, three = ["4", "2", "2", None], ["3", "2", "1", None]
        history = {1: [["2016-02-09"] + four, ["2026-12-18"] + three, ["2026-12-20"] + three],      # a new count
                   2: [["2016-02-09"] + four, ["2024-05-01"] + three, ["2026-12-20"] + three],      # an old one, touched since
                   3: [["2026-12-13"] + three],                                                     # a way split off days ago
                   4: [["2024-05-01"] + three, ["2026-12-21"] + four]}                              # changed back
        xd = {"1": [2.0, 2.0], "2": None, "3": [1.0, 2.0], "4": None, "5": None, "3579000": [2.0, 2.0]}
        keep, held = UL.hold(rows, history, xd, "2026-12-22")
        self.assertEqual([r["cnn"] for r in held], ["1", "4", "5"])
        self.assertEqual({r["cnn"]: r.get("backed") for r in keep}, {"2": None, "3": "INRIX", "3579000": "SFMTA page"})
        self.assertEqual([r["tags_since"] for r in keep], ["2024-05-01", "2026-12-18", "2026-12-18"])

    def test_a_new_edit_in_the_file_fails_the_check(self):
        d, table = jload(UL.OUT), list(csv.reader(UL.CSV.read_text().splitlines()))[1:]
        r = next(r for r in d["blocks"] if not r.get("backed"))
        r["tags_since"] = d["read"]
        self.assertIn("no second source", " ".join(UL.checks(d, STREETS, table)))

    def test_the_held_blocks_are_listed_with_their_date(self):
        held = [r for r in csv.DictReader(UL.CSV.read_text().splitlines()) if r["settled_by"] == "held back"]
        self.assertEqual(len(held), jload(UL.OUT)["held"])
        for r in held:
            self.assertIn(r["lane_tags_since"], r["reason"])
            self.assertNotIn(r["cnn"], ROWS)

    def test_a_settled_block_says_if_it_meets_the_conditions(self):
        for r in csv.DictReader(UL.CSV.read_text().splitlines()):
            if r["settled_by"] in ("INRIX", "SFMTA page"):
                ok = r["turn_only_lanes"] == "0" and not UL.fresh(r["lane_tags_since"], jload(UL.OUT)["read"])
                self.assertEqual(r["conditions_met"], "yes" if ok else "no", r["cnn"])
            else:
                self.assertEqual(r["conditions_met"], "", r["cnn"])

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
        for r in csv.DictReader(UL.CSV.read_text().splitlines()):     # every other listed block keeps SFMTA's
            self.assertEqual(shown[r["cnn"]], int(r["sfmta_lanes_doubled"]), r["cnn"])


if __name__ == "__main__":
    unittest.main()
