#!/usr/bin/env python3
"""Tests for lib/comfort.py and its validation (analysis/crash-profiles/comfort-check.py).

    python3 lib/tests/test_comfort.py

Shows the transcribed Jensen coefficients reproducing the eight worked comparisons in his segments paper (pp. 16-17)
and the crossing paper's per-level volume steps; the facility split by direction; a small network's block and
crossing scores; and, on the held SF data, the validation's order and parallel-route checks.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import paths  # noqa: E402,F401
import importlib.util  # noqa: E402
import math  # noqa: E402
import os  # noqa: E402
import unittest  # noqa: E402

sys.path.insert(0, str(ROOT / "lib"))
import calm  # noqa: E402
import comfort as C  # noqa: E402


def ped_nominal(**kw):
    return C.nominal(C.PED_ALPHA, C.ped_utility(**kw))


def bike_nominal(**kw):
    return C.nominal(C.BIKE_ALPHA, C.bike_utility(**kw))


class Transcription(unittest.TestCase):
    """Jensen 2007 pp. 16-17: his model's figures for a stated base condition and three changes to it."""

    def test_pedestrian(self):
        # "two 3.6 meters wide drive lanes, no bicycle facility, 1.8 meters wide sidewalks of asphalt, 500 motor
        # vehicles per hour, average motor vehicle speed of 60 km/h, no parking ... rural fields"
        base = dict(mot=500, speed=60, walk_area="sidewalk asphalt", sb=1.8, area="rural fields")
        b = ped_nominal(**base)
        self.assertAlmostEqual(b, 2.62, delta=0.02)
        no_sw = ped_nominal(**dict(base, walk_area="driving lane", sb=0.0, bl=3.6))
        self.assertAlmostEqual(no_sw - b, 2.64, delta=0.03)
        self.assertAlmostEqual(ped_nominal(**dict(base, mot=1000)) - b, 0.23, delta=0.02)
        self.assertAlmostEqual(ped_nominal(**dict(base, speed=70)) - b, 0.14, delta=0.02)

    def test_bicycle(self):
        # "two 5.1 meters wide drive lanes, no bicycle facility, 1.8 meters wide sidewalks, 500 motor vehicles per
        # hour ... average ... speed of 60 ... no parking ... no bus stops and rural fields"
        base = dict(mot=500, speed=60, dbl=5.1, sw=1, area="rural fields")
        b = bike_nominal(**base)
        self.assertAlmostEqual(b, 4.03, delta=0.02)
        lane = bike_nominal(**dict(base, dbl=3.6, ulan=1.5))   # "1.5 meters wide bicycle lanes ... 3.6 meters"
        self.assertAlmostEqual(b - lane, 1.28, delta=0.02)
        self.assertAlmostEqual(bike_nominal(**dict(base, mot=1000)) - b, 0.27, delta=0.02)
        self.assertAlmostEqual(bike_nominal(**dict(base, speed=70)) - b, 0.32, delta=0.02)

    def test_crossing_steps(self):
        # Crossings paper p. 13: walking, "decreases by one level when an increase of about 700 vehicles per hour";
        # p. 16: biking, "improves about one level when the volume of vehicles per hour decreases 400".
        self.assertAlmostEqual(-C.XPED_TRA * 700 / 3600, 1.0, delta=0.05)
        self.assertTrue(0.9 <= -C.XBIKE_TRAFFI * 400 / 3600 <= 1.4)
        # "A width increase of about 8 meters results in a worsening of one level"
        self.assertTrue(0.9 <= -C.XBIKE_RW * 8 <= 1.4)


class Shares(unittest.TestCase):
    def test_bounds_and_order(self):
        for mot in (0, 300, 1500):
            t, l_, n = (C.bike_segment(mot, 40, f) for f in ("track", "lane", None))
            self.assertTrue(0 < n < l_ < t < 1)
            self.assertLess(C.ped_segment(mot, 40, None), C.ped_segment(mot, 40, "track") + 1e-12)
        self.assertGreater(C.bike_segment(200, 30, None), C.bike_segment(1200, 30, None))
        self.assertGreater(C.bike_segment(500, 30, None), C.bike_segment(500, 50, None))
        self.assertGreater(C.ped_crossing(100), C.ped_crossing(1000))
        self.assertGreater(C.bike_crossing(100, 7.5, 40), C.bike_crossing(1000, 7.5, 40))
        self.assertGreater(C.bike_segment(800, 40, "lane", level="ls"), C.bike_segment(800, 40, "lane", level="ms"))

    def test_cutoff_shift(self):
        u = C.bike_segment_utility(800, 40, "lane")
        self.assertAlmostEqual(C.bike_segment(800, 40, "lane", shift=0.0), C.logistic(C.BIKE_ALPHA["ls"] + u))
        self.assertAlmostEqual(C.bike_type_share(u, "paint"),
                               C.logistic(C.BIKE_ALPHA["ls"] + u + C.BIKE_TYPE_SHIFT["paint"]))
        self.assertEqual(set(C.BIKE_TYPE_SHIFT), set(C.EMC_SHARE))
        # walking has no SF ratings to calibrate to, so it stays on Jensen's scale
        self.assertAlmostEqual(C.ped_segment(800, 40, None), C.share(C.PED_ALPHA, C.ped_utility(
            800, 40, sb=C.DEFAULTS["sidewalk_m"]), "ls"))


class WalkInputs(unittest.TestCase):
    """walk_inputs(): Jensen's Table 4 definitions applied to one block's SF figures."""

    def test_definitions(self):
        # a 400 ft (121.9 m) block, 12 ft sidewalk, 30 spaces both sides, 2 trees
        w = C.walk_inputs({"sw_ft": 12, "spaces": 30, "trees": 2, "median_trees": 0}, 400, False, occupancy=0.8)
        self.assertAlmostEqual(w["sidewalk_m"], 12 * 0.3048)
        per100 = 30 / 1.2192
        self.assertAlmostEqual(w["park"], per100 * 0.8)
        self.assertEqual(w["park_lane_m"], 2.0)          # 12.3 a roadside is 3 or more
        self.assertEqual(w["tree"], 0)                   # 2 trees on 121.9 m is under one per 50 m
        self.assertNotIn("median", w)
        self.assertEqual(w["src"], ["sidewalk", "parking"])
        self.assertEqual(w["sidewalk_from"], "data")

    def test_bounds_and_fallbacks(self):
        self.assertEqual(C.walk_inputs({"sw_ft": 40}, 300, False)["sidewalk_m"], 4.5)   # held within Jensen's data
        self.assertEqual(C.walk_inputs({"sw_ft": 1}, 300, False)["sidewalk_m"], 0.8)
        w = C.walk_inputs(None, 300, True)
        self.assertEqual((w["median"], w["src"]), (1, []))
        self.assertNotIn("sidewalk_m", w)
        self.assertNotIn("park", w)
        w = C.walk_inputs({"spaces": 4, "trees": 2, "median_trees": 2}, 300, False)   # 91.4 m
        self.assertEqual((w["park_lane_m"], w["tree"], w["median"]), (0.0, 1, 1))   # 2.2 a roadside; 2 per 91 m
        self.assertNotIn("median", C.walk_inputs({"trees": 2, "median_trees": 1}, 300, False))   # one tree isn't a median
        self.assertEqual(C.walk_inputs(None, 300, False, sidewalk_fallback_m=3.0)["sidewalk_from"], "class median")
        # divided: the road's spaces are both carriageways', the lane test the carriageway's own curb
        w = C.walk_inputs({"spaces": 4}, 300, True, 1.0, {"spaces": 4})
        self.assertAlmostEqual(w["park"], 8 / 0.9144)
        self.assertEqual(w["park_lane_m"], 2.0)
        self.assertLessEqual(C.walk_inputs({"spaces": 500}, 50, False, 1.0)["park"], C.PARK_MAX + 1e-9)

    def test_ped_segment_reads_them(self):
        base = C.ped_segment(300, 40, None)
        self.assertEqual(C.ped_segment(300, 40, None, inp={}), base)
        self.assertGreater(C.ped_segment(300, 40, None, inp={"tree": 1}), base)
        self.assertGreater(C.ped_segment(300, 40, None, inp={"median": 1}), base)
        self.assertLess(C.ped_segment(300, 40, None, inp={"park": 10}), base)
        self.assertGreater(C.ped_segment(300, 40, None, inp={"park_lane_m": 2.0}), base)


class Types(unittest.TestCase):
    def test_types(self):
        self.assertEqual(C.bike_type("flex", True, False), "flex")
        self.assertEqual(C.bike_type("rigid", False, True), "rigid")
        self.assertEqual(C.bike_type("lane", True, True), "paint_busy")
        self.assertEqual(C.bike_type("lane", False, False), "paint")
        self.assertEqual(C.bike_type(None, False, True), "slow")
        self.assertEqual(C.bike_type(None, True, False), "shared")

    def test_upgrades_raise_the_score(self):
        # on one block, every upgrade a fix can make raises its bike score, though each type has its own shift
        for mot, spd, lane in ((50, 30, 0), (400, 40, 0), (1500, 40, 1), (2500, 45, 1)):
            for art in (False, True):
                p = {f: C.bike_type_share(C.bike_segment_utility(mot, spd, f, lane), C.bike_type(f, art, False))
                     for f in ("rigid", "flex", "lane", None)}
                self.assertTrue(p["rigid"] > p["flex"] > p["lane"] > p[None], (mot, art, p))
                slow = C.bike_type_share(C.bike_segment_utility(mot, spd, None, lane), "slow")
                self.assertGreater(slow, p[None])

    def test_four_lanes_never_help_in_traffic(self):
        # riding in traffic, a 4-lane block never scores above an otherwise identical 2-lane one (Jensen's LANE term
        # is dropped there); with a lane or track of the rider's own it stays
        for mot in (50, 400, 1500, 3000):
            for spd in (25, 40, 55):
                for btype in ("shared", "slow"):
                    two = C.bike_type_share(C.bike_segment_utility(mot, spd, None, 0), btype)
                    four = C.bike_type_share(C.bike_segment_utility(mot, spd, None, 1), btype)
                    self.assertLessEqual(four, two, (mot, spd, btype))
                self.assertGreater(C.bike_segment_utility(mot, spd, "lane", 1), C.bike_segment_utility(mot, spd, "lane", 0))

    def test_painting_a_slow_street(self):
        # a Slow Street that gets a lane takes the better of the two, on an arterial too
        for mot, art in ((100, False), (900, True), (2000, True)):
            u_none = C.bike_segment_utility(mot, 18, None)
            slow = C.direction_share("slow", u_none)
            painted = C.direction_share(C.bike_type("lane", art, True), C.bike_segment_utility(mot, 18, "lane"), u_none)
            self.assertGreaterEqual(painted, slow)


class Directions(unittest.TestCase):
    def test_split(self):
        mi = 190 / 5280
        d = C.directions({"4": 0.036, "2b": 0.036}, mi, False)   # Polk St, McAllister to Redwood
        self.assertEqual([f for _, f in d], ["flex", "lane"])
        self.assertAlmostEqual(d[0][0], 0.5, delta=0.01)
        self.assertAlmostEqual(sum(w for w, _ in d), 1.0)
        self.assertEqual(C.directions({"4": 0.0723}, 191 / 5280, False), [(1.0, "flex")])
        self.assertEqual(C.directions({"1": 0.0723}, 191 / 5280, False), [(1.0, "rigid")])
        self.assertEqual(C.directions({"3b": 0.07}, 0.035, False), [(1.0, None)])
        self.assertEqual(C.directions({"2c": 0.03, "3b": 0.03}, 0.03, True), [(1.0, "lane")])
        self.assertEqual(C.directions(None, 0.05, False), [(1.0, None)])


def toy():
    """A plus: block 0 (A St, a-c) and 1 (A St, c-d) cross block 2 and 3 (B St, b-c, c-e) at corner c = 2."""
    B = {"cnn": ["1", "2", "3", "4"], "name": ["A ST", "A ST", "B ST", "B ST"], "cls": [5, 5, 3, 3],
         "lanes": [2, 2, 4, 4], "dir": [1, 1, 2, 2], "mph": [25, 25, 30, 30], "a": [0, 2, 1, 2], "b": [2, 3, 2, 4],
         "ft": [300, 300, 400, 400]}
    inputs = {"speed": {"1": [22.0, 18.0, 2020, 1, "count"]}, "signal_nodes": [], "stopped_approaches": [[0, 2], [1, 2]],
              "outbound_only": []}
    vol = {0: 50.0, 1: 50.0, 2: 900.0, 3: 900.0}
    bike = {"1": {"m": {"4": 2 * 300 / 5280}}}
    return C.ComfortNetwork(B, inputs, vol, bike)


class Pairs(unittest.TestCase):
    def test_divided_pool(self):
        # two one-way carriageways, the bikeway data putting both directions' miles on one of them
        B = {"cnn": ["1", "2"], "name": ["X ST", "X ST"], "cls": [3, 3], "lanes": [2, 2], "dir": [2, 2],
             "mph": [25, 25], "a": [0, 3], "b": [1, 2], "ft": [528, 528]}
        inputs = {"speed": {}, "signal_nodes": [], "stopped_approaches": [], "outbound_only": [[0, 0], [1, 3]]}
        pairs = C.divided_pairs(B, [{"cnn": "1", "divided_with": "2"}])
        self.assertEqual(pairs, {0: 1, 1: 0})
        net = C.ComfortNetwork(B, inputs, {0: 400.0, 1: 400.0}, {"1": {"m": {"4": 0.2}}}, pairs)
        self.assertEqual(net.facilities(0), [(1.0, "flex")])
        self.assertEqual(net.facilities(1), [(1.0, "flex")])
        self.assertEqual(net.road_lanes(0), 4)


class Network(unittest.TestCase):
    def test_block(self):
        net = toy()
        b = net.block("1")
        self.assertAlmostEqual(b["bike"], C.bike_type_share(C.bike_segment_utility(50, 18.0 * C.KMH_PER_MPH, "flex"),
                                                            "flex"))
        # uncounted: the posted limit times the counted blocks' median ratio (here the one counted block, 18 / 25)
        self.assertAlmostEqual(net.speed_ratio["res"], 18.0 / 25)
        self.assertAlmostEqual(net.block("2")["bike"], C.bike_type_share(
            C.bike_segment_utility(50, 25 * 18.0 / 25 * C.KMH_PER_MPH, None), "shared"))
        self.assertEqual([t for _, _, t in net.bike_types(2)], ["shared"])   # B St is an arterial with no lane
        self.assertEqual(net.road_lanes(2), 4)
        self.assertGreater(net.block("1")["bike"], net.block("3")["bike"])
        self.assertTrue(set(net.blocks()) == {"1", "2", "3", "4"})

    def test_fix_keeps_the_scale(self):
        # a fix that changes traffic is scored with the same fixed shift, never a refit
        net = toy()
        before = net.block("3")["bike"]
        net.vol[2] = 300.0
        self.assertEqual(net.shifts, C.BIKE_TYPE_SHIFT)
        self.assertGreater(net.block("3")["bike"], before)

    def test_missing_inputs(self):
        net = toy()
        del net.vol[1]                       # A St, class 5: takes class 5's median (block 0's 50)
        self.assertEqual(net.mot(1), 50.0)
        net.bikeways["2"] = {"m": {}, "s": 2 * 300 / 5280}   # a Slow Street with no count: 15 mph limit
        self.assertAlmostEqual(net.speed_kmh(1), 15 * net.speed_ratio["res"] * C.KMH_PER_MPH)
        self.assertEqual([t for _, _, t in net.bike_types(1)], ["slow"])

    def test_shifts_need_their_inputs(self):
        B = toy().B
        args = (B, {"speed": {}, "signal_nodes": [], "stopped_approaches": []}, {}, {})
        with self.assertRaises(ValueError):
            C.ComfortNetwork(*args, level="ms")
        with self.assertRaises(ValueError):
            C.ComfortNetwork(*args, defaults={"park": 10})
        C.ComfortNetwork(*args, level="ms", shifts=C.BIKE_TYPE_SHIFT)

    def test_crossing(self):
        net = toy()
        c = net.crossing("walk", 0, 2, (2, 3))   # A St walker crossing B St: B St isn't stopped
        self.assertEqual(c["control"], "none")
        self.assertAlmostEqual(c["share"], C.ped_crossing(900))
        W = calm.LANE_FT * 4 + calm.PARK_FT
        self.assertAlmostEqual(c["hcm_wait_s"], round(calm.hcm_delay(900, W / calm.WALK_FPS + calm.WALK_TS), 1))
        self.assertEqual(c["calm"], c["hcm_wait_s"] <= calm.CROSS_DELAY)
        self.assertEqual(net.crossing("walk", 2, 2, (0, 1))["control"], "stop")   # crossing A St: both stopped
        net.signal.add(2)
        self.assertEqual(net.crossing("bike", 0, 2, (2, 3))["control"], "signal")


def toy_marked(markings):
    t = toy()
    return C.ComfortNetwork(t.B, t.inputs, t.vol, t.bikeways, markings=markings)


class MarkedCrosswalks(unittest.TestCase):
    """tools/travel/crossing-markings.py's legs: OSM first, then a continental corner, else unmarked."""

    def test_zebra_term(self):
        self.assertGreater(C.ped_crossing(900, crosswalk="zebra"), C.ped_crossing(900))

    def test_leg_sources(self):
        z, r = C.ped_crossing(900, crosswalk="zebra"), C.ped_crossing(900)
        net = toy_marked({"legs": [[2, 2, 1]], "continental_nodes": [], "ntor_signal_nodes": []})
        c = net.crossing("walk", 0, 2, (2,))
        self.assertEqual((c["marked"], c["marked_src"]), (1.0, "osm"))
        self.assertAlmostEqual(c["share"], z)
        c = net.crossing("walk", 0, 2, (2, 3))    # one leg marked, the other untagged and unmarked: the mean
        self.assertAlmostEqual(c["share"], 0.5 * z + 0.5 * r)
        self.assertAlmostEqual(net.crossing("walk", 0, 2, (3,))["share"], r)   # untagged, no continental: unmarked
        net = toy_marked({"legs": [[2, 2, 1], [3, 2, 0]], "continental_nodes": [2], "ntor_signal_nodes": []})
        c = net.crossing("walk", 0, 2, (2, 3))    # half the legs marked: the mix
        self.assertEqual(c["marked"], 0.5)
        self.assertAlmostEqual(c["share"], 0.5 * z + 0.5 * r)
        net = toy_marked({"legs": [], "continental_nodes": [2], "ntor_signal_nodes": []})
        c = net.crossing("walk", 0, 2, (3,))
        self.assertEqual((c["marked"], c["marked_src"]), (1.0, "continental"))   # no tagged legs there: 1
        net = toy_marked({"legs": [[2, 2, 0], [1, 2, 1]], "continental_nodes": [2], "ntor_signal_nodes": []})
        c = net.crossing("walk", 0, 2, (3,))   # a tagged leg here is marked, so the row is accounted for
        self.assertEqual((c["marked"], c["marked_src"]), (0.0, "none"))
        net = toy_marked({"legs": [[2, 2, 0], [0, 2, 0]], "continental_nodes": [2], "ntor_signal_nodes": []})
        c = net.crossing("walk", 0, 2, (3,))   # none marked: the share over tagged uncontrolled legs (block 2's 0;
        self.assertEqual((c["marked"], c["marked_src"]), (0.0, "continental"))   # block 0's approach is stopped)
        net = toy_marked({"legs": [[0, 2, 0]], "continental_nodes": [2], "ntor_signal_nodes": []})
        self.assertEqual(net.crossing("walk", 0, 2, (2, 3))["marked"], 1.0)   # no uncontrolled tag to learn from: 1
        self.assertNotIn("marked", net.crossing("bike", 0, 2, (3,)))   # biking keeps its own model

    def test_without_markings_and_forced(self):
        self.assertAlmostEqual(toy().crossing("walk", 0, 2, (2, 3))["share"], C.ped_crossing(900))
        t = toy()
        net = C.ComfortNetwork(t.B, t.inputs, t.vol, t.bikeways, defaults={"crosswalk": "zebra"},
                               shifts=C.BIKE_TYPE_SHIFT, markings={"legs": [[2, 2, 0]]})
        self.assertAlmostEqual(net.crossing("walk", 0, 2, (2,))["share"], C.ped_crossing(900, crosswalk="zebra"))


class ReviewFixes(unittest.TestCase):
    """The Fable review of 2026-12-01: crossings of streets with no traffic figure, two-way stops, Jensen's walking
    upturn and the per-lane class volume."""

    def test_no_figure_crossing_is_scored(self):
        net = toy()
        del net.vol[2], net.vol[3]   # B St (class 3, 4 lanes) has no traffic figure
        net.cls_per_lane[3] = 200.0
        c = net.crossing("walk", 0, 2, (2, 3))
        self.assertEqual((c["control"], c["vol_src"], c["vph"]), ("none", "class", 800.0))
        self.assertAlmostEqual(c["share"], C.ped_crossing(800.0))
        self.assertEqual(net.mot(2), 800.0)   # the same volume its blocks are scored on
        b = net.crossing("bike", 0, 2, (2, 3))
        self.assertIsNotNone(b["share"])
        # the sensitivity: the traffic layer's residents-only peak where it has one
        net.res_peak, net.nofig_vol = {2: 120.0}, "res_peak"
        c = net.crossing("walk", 0, 2, (2, 3))
        self.assertEqual(c["vol_src"], "res_peak")
        self.assertEqual(c["vph"], 800.0)   # block 3 has no res_peak: its class volume is the busier arm
        net.res_peak = {2: 120.0, 3: 100.0}
        self.assertEqual(net.crossing("walk", 0, 2, (2, 3))["vph"], 120.0)
        # a street with a figure carries no vol_src
        self.assertNotIn("vol_src", toy().crossing("walk", 0, 2, (2, 3)))

    def test_paths_only_unscored(self):
        net = toy()
        del net.vol[2], net.vol[3]
        net.walk_role = [False, False, True, True]
        self.assertIsNone(net.crossing("walk", 0, 2, (2, 3))["share"])

    def test_two_way_stop(self):
        # only A St (the side street) stops: crossing B St, the major street, is an uncontrolled crossing ...
        net = toy()
        self.assertEqual(net.stopped, {(0, 2), (1, 2)})
        c = net.crossing("walk", 0, 2, (2, 3))
        self.assertEqual(c["control"], "none")
        self.assertLess(c["share"], 1.0)
        self.assertLess(net.crossing("bike", 0, 2, (2, 3))["share"], 1.0)
        # ... and crossing A St in front of its stopped cars is a stop crossing, as at an all-way stop
        self.assertEqual(net.crossing("walk", 2, 2, (0, 1))["control"], "stop")
        self.assertFalse(net.all_way(2))
        net.stopped |= {(2, 2), (3, 2)}
        self.assertTrue(net.all_way(2))
        c = net.crossing("walk", 0, 2, (2, 3))
        self.assertEqual(c["control"], "stop")
        self.assertAlmostEqual(c["share"], C.ped_stop_crossing(4, 30)[0])   # B St: 4 lanes, uncounted, 30 mph limit
        self.assertIsNone(net.crossing("bike", 0, 2, (2, 3))["share"])     # biking across a stop: not scored yet


class StopCrossings(unittest.TestCase):
    """Walking across a stopped street: FHWA's Ped ISI and our conversion to a share (research/notes/street-safety-
    2026-11/2026-12-02-all-way-stop-walking-model.mdx in sf-works, the worked rows)."""

    def test_isi(self):
        # FHWA-HRT-06-125 Chapter 6: 2.372 - 1.807 STOP + 0.335 THRULNS + 0.018 SPEED + 0.238 COMM
        self.assertAlmostEqual(C.ped_isi(2, 25), 1.685, places=3)
        self.assertAlmostEqual(C.ped_isi(2, 25, comm=1), 1.923, places=3)
        self.assertAlmostEqual(C.ped_isi(4, 30, comm=1), 2.683, places=3)
        self.assertAlmostEqual(C.ped_isi(6, 35, comm=1), 3.443, places=3)
        self.assertAlmostEqual(C.ped_isi(2, 25, stop=0), 3.492, places=3)
        self.assertAlmostEqual(C.ped_isi(4, 30, stop=0, signal=1, main_adt_k=20, comm=1), 2.743, places=3)

    def test_inverse_of_nominal(self):
        for r in (1.2, 1.685, 2.5, 3.443, 5.0):
            u = C.utility_at_rating(C.XPED_ALPHA, r)
            self.assertAlmostEqual(C.nominal(C.XPED_ALPHA, u), r, places=9)

    def test_worked_rows(self):
        # the note's table: two-lane 25 mph about 92-95%, four-lane 30 mph about 77%, six-lane 35 mph about 53%
        rows = [((2, 25, 0), 0.95), ((2, 25, 1), 0.92), ((4, 30, 1), 0.77), ((6, 35, 1), 0.53)]
        for (lanes, mph, comm), want in rows:
            self.assertAlmostEqual(C.ped_stop_crossing(lanes, mph, comm)[0], want, delta=0.005)
        self.assertAlmostEqual(C.isi_share(C.ped_isi(2, 25, stop=0)), 0.52, delta=0.005)    # uncontrolled
        self.assertAlmostEqual(C.isi_share(C.ped_isi(4, 30, stop=0, signal=1, main_adt_k=20, comm=1)), 0.75,
                               delta=0.005)                                                  # signal
        # COMM is 0 in the score: the commercial rows read higher there
        self.assertGreater(C.ped_stop_crossing(4, 30)[0], C.ped_stop_crossing(4, 30, 1)[0])

    def test_more_lanes_and_speed_never_help(self):
        prev = 1.0
        for lanes in range(1, 9):
            s = C.ped_stop_crossing(lanes, 25)[0]
            self.assertLess(s, prev)
            prev = s
        self.assertLess(C.ped_stop_crossing(2, 35)[0], C.ped_stop_crossing(2, 25)[0])

    def test_network_inputs(self):
        net = toy()
        net.stopped |= {(2, 2), (3, 2)}
        # crossing A St (2 lanes): block 0 counted at v85 22 mph, block 1 uncounted at its 25 mph limit
        c = net.crossing("walk", 2, 2, (0, 1))
        self.assertEqual((c["lanes"], c["s85"], c["s85_src"]), (2, 23.5, "mixed"))
        self.assertAlmostEqual(c["share"], C.ped_stop_crossing(2, 23.5)[0])
        self.assertAlmostEqual(c["isi"], round(C.ped_isi(2, 23.5), 3))
        self.assertEqual(net.crossing("walk", 2, 2, (0,))["s85_src"], "count")
        # an outbound-only leg has no stopped traffic: unscored, so the trip layer reads its whole street
        net.stopped -= {(1, 2)}
        net.outbound = {(1, 2)}
        self.assertIsNone(net.crossing("walk", 2, 2, (1,))["share"])
        self.assertIsNotNone(net.crossing("walk", 2, 2, (0, 1))["share"])

    def test_walk_volume_never_helps(self):
        for kmh in (20, 30, 40, 50, 60):
            m = C.ped_mot_floor(kmh)
            u = lambda v: C.ped_utility(v, kmh)   # noqa: E731
            self.assertLess(u(m), u(m - 50))
            self.assertLess(u(m), u(m + 50))      # the raw curve turns up past the bottom ...
            prev = 1.0
            for v in range(0, 10001, 250):        # ... the block score doesn't
                s = C.ped_segment(v, kmh)
                self.assertLessEqual(s, prev + 1e-12, (kmh, v))
                prev = s
        self.assertAlmostEqual(C.ped_mot_floor(40), 2366, delta=1)

    def test_per_lane_class_volume(self):
        net = toy()
        self.assertEqual(net.cls_per_lane, {5: 25.0, 3: 225.0})
        del net.vol[3]
        self.assertEqual(net.mot(3), 900.0)   # 225 a lane times 4 lanes
        net.B = dict(net.B, lanes=[2, 2, 4, 2])
        self.assertEqual(net.mot(3), 450.0)   # a two-lane block of the same class takes half


class Changes(unittest.TestCase):
    """ComfortNetwork.with_changes(), the Street Roles Map's roles applied to a copy of today's network."""

    def test_today_untouched(self):
        net = toy()
        before = {c: net.block(c) for c in ("1", "2", "3", "4")}
        net.with_changes([0.5, 0.5, 1.04, 1.04], separated=[2], slow_on=[1], slow_cut_mph=3.6)
        self.assertEqual({c: net.block(c) for c in ("1", "2", "3", "4")}, before)
        self.assertIsNone(net.factor)

    def test_factor_and_facilities(self):
        net = toy()
        new = net.with_changes([0.5, 0.5, 1.0, 1.0], separated=[2], slow_on=[1], slow_cut_mph=3.6)
        self.assertEqual(new.mot(0), 25.0)
        self.assertEqual([t for _, _, t in new.bike_types(2)], ["flex"])      # B St gets posts both ways
        self.assertEqual([t for _, _, t in new.bike_types(1)], ["slow"])      # A St's second block a Slow Street
        self.assertGreater(new.block("3")["bike"], net.block("3")["bike"])
        self.assertGreater(new.block("2")["bike"], net.block("2")["bike"])
        # a counted block made a Slow Street runs slower; block 0 is counted at 18 mph but not changed
        self.assertAlmostEqual(new.speed_kmh(0), 18.0 * C.KMH_PER_MPH)
        cut = net.with_changes(slow_on=[0], slow_cut_mph=3.6)
        self.assertAlmostEqual(cut.speed_kmh(0), (18.0 - 3.6) * C.KMH_PER_MPH)
        # a block with no figure takes its class median times its factor
        del net.vol[1]
        self.assertEqual(net.with_changes([1.0, 0.5, 1.0, 1.0]).mot(1), 25.0)
        with self.assertRaises(ValueError):
            new.with_changes()

    def test_slow_off(self):
        net = toy()
        net.bikeways["2"] = {"m": {}, "s": 2 * 300 / 5280}
        self.assertEqual([t for _, _, t in net.with_changes(slow_off=[1]).bike_types(1)], ["shared"])
        self.assertEqual([t for _, _, t in net.bike_types(1)], ["slow"])


HELD = os.path.exists(C.STREETS) and os.path.exists(C.INPUTS) and os.path.getsize(C.INPUTS) > 10000


@unittest.skipUnless(HELD, "the held SF inputs are not here (git lfs pull)")
class Validation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        spec = importlib.util.spec_from_file_location(
            "comfort_check", os.path.join(str(ROOT), "analysis", "crash-profiles", "comfort-check.py"))
        cls.V = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.V)
        cls.net = C.load()
        cls.v = cls.V.validate(cls.net)

    def test_rows(self):
        self.assertEqual([r["row"] for r in self.v["rows"]], [e[0] for e in self.V.ROWS])
        for r in self.v["rows"]:
            self.assertGreater(r["miles"], 5, r["row"])
            self.assertTrue(0 < r["score"] < 1)
            self.assertEqual(r["within"], abs(r["score"] - r["emc"]) <= self.V.TOL + 1e-9)
        self.assertEqual(self.v["passes"], all(r["within"] for r in self.v["rows"]) and self.v["shift_stable"]
                         and all(p["ranks_right"] for p in self.v["parallel"]))

    def test_calibrated_to_emc(self):
        # Bryan, 2026-11-29: "Calibrate to SF". Each of EMC's six pictures is matched within TOL by its type, and the
        # stored shifts are the refit ones.
        self.assertTrue(self.v["shift_stable"], (self.v["shifts"], self.v["refit"]))
        for r in self.v["rows"]:
            self.assertTrue(r["within"], r)
            self.assertGreater(r["danish"], r["score"])   # SF residents are less comfortable than Danes on every type
        self.assertTrue(self.v["passes"])

    def test_order_and_parallel_routes(self):
        self.assertTrue(self.v["order_holds"])
        for p in self.v["parallel"]:
            self.assertTrue(p["ranks_right"], p)

    def test_every_block_scores(self):
        s = self.net.blocks()
        self.assertEqual(len(s), self.net.n)
        walk = [v["walk"] for v in s.values()]
        self.assertTrue(all(w is not None and 0 < w < 1 for w in walk))
        bike = [v["bike"] for v in s.values() if v["bike"] is not None]
        self.assertGreater(len(bike), 0.95 * self.net.n)
        self.assertTrue(all(0 < b < 1 for b in bike))



class Simplified(unittest.TestCase):
    """The simplified corners and shared streets (comfort.py docstring, SIMPLIFIED CORNERS AND SHARED STREETS)."""

    def test_mixed_lts(self):
        self.assertEqual(C.mixed_lts(25, 2, 1, True), 1)    # quiet two-lane residential street
        self.assertEqual(C.mixed_lts(25, 2, 1, False), 2)
        self.assertEqual(C.mixed_lts(25, 4, 2, False), 3)
        self.assertEqual(C.mixed_lts(30, 4, 2, False), 4)
        self.assertEqual(C.mixed_lts(35, 2, 1, True), 4)
        self.assertEqual(C.mixed_lts(25, 2, 2, True), 3)    # two lanes one way

    def test_shared_curve_is_continuous(self):
        # no jump at 90 vehicles an hour, or anywhere: the share falls smoothly and never rises with traffic
        sp = 25 * 0.76 * C.KMH_PER_MPH
        f = lambda v: C.logistic(C.SHARED_A + C.SHARED_B * C.bike_segment_utility(v, sp, None, 0))  # noqa: E731
        prev = f(0)
        for v in range(1, 2000):
            x = f(v)
            self.assertLessEqual(x, prev + 1e-12)
            self.assertLess(prev - x, 0.002, v)   # no step: one more car an hour moves it by under 0.2 points
            prev = x
        self.assertAlmostEqual(f(89.5), f(90.5), places=3)

    def test_shared_anchors(self):
        # the quiet anchor is UC Davis's quiet streets reweighted to SF adults, 42%, and the curve falls toward and past
        # EMC's 24% for sharing the lane
        self.assertEqual(C.QUIET_ANCHOR, 0.42)
        self.assertEqual(C.SHARED_B, 1.0)   # Jensen's own slope
        res, main = 25 * 0.76 * C.KMH_PER_MPH, 30 * 0.91 * C.KMH_PER_MPH
        f = lambda v, sp: C.logistic(C.SHARED_A + C.SHARED_B * C.bike_segment_utility(v, sp, None, 0))  # noqa: E731
        self.assertTrue(0.38 < f(60, res) < 0.46)   # a quiet two-lane 25 mph street sits near 42%
        self.assertLess(f(600, main), C.EMC_SHARE["shared"])   # a busy 30 mph street falls past 24%

    def test_shared_block_reads_the_curve(self):
        t = toy()
        net = C.ComfortNetwork(t.B, t.inputs, t.vol, t.bikeways, simple=True)
        u = C.bike_segment_utility(900, net.speed_kmh(2), None, 0)
        self.assertAlmostEqual(net.score(2, "bike"), C.logistic(C.SHARED_A + C.SHARED_B * u), places=6)

    def test_simple_crossing(self):
        t = toy()
        net = C.ComfortNetwork(t.B, t.inputs, t.vol, t.bikeways, simple=True)
        c = net.crossing("walk", 0, 2, (2, 3))   # crossing B St (900 an hour, not stopped) at a two-way stop
        self.assertEqual(c["corner_control"], "uncontrolled")
        self.assertAlmostEqual(c["share"], C.ped_crossing(900))   # its own Jensen share, unmarked with no data
        c = net.crossing("walk", 2, 2, (0, 1))   # crossing stopped A St (50 an hour): its own Jensen share
        self.assertEqual((c["control"], c["corner_control"]), ("stop", "side_stop"))
        self.assertAlmostEqual(c["share"], C.ped_crossing(50))
        self.assertIsNone(net.crossing("bike", 2, 2, (0, 1))["share"])   # biking across it: unscored
        self.assertAlmostEqual(net.crossing("bike", 0, 2, (2, 3))["share"],
                               C.bike_crossing(900, 2 * C.DEFAULTS["lane_m"], 30 * C.KMH_PER_MPH))
        net.signal.add(2)
        m = net.crossing_model("bike", 0, 2, (2, 3))
        self.assertEqual(net.crossing("bike", 0, 2, (2, 3))["share"], m["share"])   # biking: its own HCM share
        self.assertEqual(net.crossing("walk", 0, 2, (2, 3))["share"], net.crossing_model("walk", 0, 2, (2, 3))["share"])
        net.signal.discard(2)

    def test_crossing_is_continuous(self):
        # the crossing share moves smoothly with the crossed street's traffic: no step at 90 an hour
        t = toy()
        prev = None
        for v in [80 + k * 0.5 for k in range(41)]:
            vol = dict(t.vol)
            vol.update({2: v, 3: v})
            net = C.ComfortNetwork(t.B, t.inputs, vol, t.bikeways, simple=True)
            x = net.crossing("walk", 0, 2, (2, 3))["share"]
            if prev is not None:
                self.assertLess(abs(prev - x), 0.005)
            prev = x

    def test_all_way_walk_signal_or_no_control(self):
        t = toy()
        inputs = dict(t.inputs, stopped_approaches=[[0, 2], [1, 2], [2, 2], [3, 2]])   # an all-way stop at c
        net = C.ComfortNetwork(t.B, inputs, t.vol, t.bikeways, simple=True)
        c = net.crossing("walk", 0, 2, (2, 3))
        self.assertEqual(c["corner_control"], "all_way")
        s = C.ped_crossing(900)
        # Bryan, 2026-12-04: scored like a signal on the same street, never below the same crossing with no stop sign
        self.assertAlmostEqual(c["jensen_share"], s)
        self.assertAlmostEqual(c["share"], max(s, c["signal_share"]))
        self.assertEqual(c["signal"]["Fdelay"], 0.0)       # no signal wait at a stop sign
        self.assertEqual(c["signal"]["senior_factor"], 1.0)   # no walk clock at a stop sign
        self.assertIn("marked", c)
        self.assertFalse(hasattr(C, "ALL_WAY_WALK_LOGIT"))
        sig = C.SIGNAL.crossing(4, 800, 30, 50, 60, all_way=True)
        self.assertGreater(sig["share"], C.SIGNAL.crossing(4, 800, 30, 50, 60)["share"])
        b = net.crossing("bike", 0, 2, (2, 3))   # biking across an all-way stop: its own share
        self.assertAlmostEqual(b["share"], C.bike_crossing(900, 2 * C.DEFAULTS["lane_m"], 30 * C.KMH_PER_MPH))

    def test_marking_term_kept(self):
        t = toy()
        for legs, f in (([[2, 2, 1]], 1.0), ([[2, 2, 0]], 0.0), ([[2, 2, 1], [3, 2, 0]], 0.5)):
            net = C.ComfortNetwork(t.B, t.inputs, t.vol, t.bikeways, simple=True,
                                   markings={"legs": legs, "continental_nodes": [], "ntor_signal_nodes": []})
            g = (2, 3) if len(legs) == 2 else (2,)
            c = net.crossing("walk", 0, 2, g)
            self.assertEqual(c["marked"], f)
            want = f * C.ped_crossing(900, crosswalk="zebra") + (1 - f) * C.ped_crossing(900)
            self.assertAlmostEqual(c["share"], want, places=6)

    def test_uncounted_takes_expected_share(self):
        # an uncounted block's share is the mean over its class's measured per-lane volumes, not the share at the median
        B = {"cnn": ["1", "2", "3", "4"], "name": ["A ST", "B ST", "C ST", "D ST"], "cls": [5, 5, 5, 5],
             "lanes": [2, 2, 2, 2], "dir": [1, 1, 1, 1], "mph": [25, 25, 25, 25], "a": [0, 1, 2, 3],
             "b": [1, 2, 3, 4], "ft": [300, 300, 300, 300]}
        inputs = {"speed": {}, "signal_nodes": [], "stopped_approaches": [], "outbound_only": []}
        vol = {0: 20.0, 1: 200.0, 2: 1400.0}
        net = C.ComfortNetwork(B, inputs, vol, {}, simple=True)
        self.assertTrue(net.uncounted(3))
        self.assertFalse(net.uncounted(0))
        q = net.cls_lane_q[5]
        self.assertEqual(len(q), C.VOLUME_QUANTILES)
        shares = []
        for k in range(C.VOLUME_QUANTILES):
            u = C.bike_segment_utility(q[k] * 2, net.speed_kmh(3), None, 0)
            shares.append(C.logistic(C.SHARED_A + C.SHARED_B * u))
        self.assertAlmostEqual(net.score(3, "bike"), sum(shares) / len(shares), places=9)
        net._q = None
        med = C.logistic(C.SHARED_A + C.SHARED_B * C.bike_segment_utility(net.mot(3), net.speed_kmh(3), None, 0))
        self.assertNotAlmostEqual(net.score(3, "bike"), med, places=3)


if __name__ == "__main__":
    unittest.main()
