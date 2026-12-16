#!/usr/bin/env python3
"""Tests for lib/signal_comfort.py, the walking comfort of a signalized crossing.

    python3 lib/tests/test_signal_comfort.py

Shows the HCM terms computed from the printed equation with the island term gone, so more traffic, lanes or speed
never helps; the grade on the HCM 2010 cutoffs; the seniors' speeds reproducing Asher et al.'s shares and their
points; the bicycle score's stored fit; and a bigger, faster street scoring worse than a quiet one, on numbers and on
a toy network.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "lib"))
sys.path.insert(0, str(ROOT / "lib" / "tests"))
import math  # noqa: E402
import unittest  # noqa: E402

import signal_comfort as S  # noqa: E402
import test_comfort as TC  # noqa: E402
import walk_comfort as WC  # noqa: E402


def toy(markings=None):
    """test_comfort's plus as the Comfort Map's walking corners (lib/walk_comfort.py), with no crosswalk file read."""
    return WC.WalkCorners.attach(TC.toy(), markings=markings)


class HCM(unittest.TestCase):
    def test_equation(self):
        # HCM 2010 p. 18-69 as Huff and Liggett print it, island term dropped: 4 lanes, 2,000 an hour, 35 mph,
        # 100 turning an hour, 20 s delay
        t = S.hcm_terms(4, 2000, 35, 100, 20)
        n15 = 0.25 * 2000 / 4
        self.assertAlmostEqual(t["n15"], n15)
        want = 0.5997 + 0.681 * 4 ** 0.514 + 0.00569 * 100 / 4 + 0.00013 * n15 * 35 + 0.0401 * math.log(20)
        self.assertAlmostEqual(t["score"], want)

    def test_units_per_lane_per_15_minutes(self):
        # n15 is vehicles per lane per 15 minutes: an hourly 1,200 on 2 lanes is 150
        self.assertAlmostEqual(S.hcm_terms(2, 1200, 30, 0, 10)["n15"], 150.0)

    def test_traffic_never_helps(self):
        base = S.hcm_terms(2, 800, 30, 50, 20)["score"]
        self.assertGreater(S.hcm_terms(2, 1600, 30, 50, 20)["score"], base)
        self.assertGreater(S.hcm_terms(2, 800, 40, 50, 20)["score"], base)
        self.assertGreater(S.hcm_terms(2, 800, 30, 150, 20)["score"], base)
        self.assertGreater(S.crossing(4, 4000, 35, 300, 60)["score"], S.crossing(2, 2000, 35, 300, 60)["score"])

    def test_grades(self):
        self.assertEqual([S.grade(x) for x in (1.9, 2.0, 2.5, 3.0, 4.0, 4.5, 5.1)], list("AABCDEF"))

    def test_delay_barely_matters(self):
        # Huff and Liggett p. 21: 10 to 90 s of delay moves the score by under an eighth of a grade
        lo = S.hcm_terms(2, 800, 30, 50, 10)["score"]
        hi = S.hcm_terms(2, 800, 30, 50, 90)["score"]
        self.assertLess(hi - lo, 0.75 / 8 + 0.01)


class Seniors(unittest.TestCase):
    def test_asher_shares(self):
        for sex, (mean, under) in S.ASHER.items():
            mu, sd = S.SPEED_PARAMS[sex]
            self.assertAlmostEqual(mu, mean)
            self.assertAlmostEqual(S._ncdf((1.2 - mu) / sd), under, places=4)

    def test_wider_is_harder(self):
        f = [S.senior_cant_finish(w) for w in (24, 40, 60, 100)]
        self.assertEqual(f, sorted(f))
        self.assertTrue(0.0 < f[0] < f[-1] < 0.6)
        self.assertAlmostEqual(S.SENIOR_SHARE, 0.163)
        self.assertTrue(0 < S.senior_pts(3.0, 30) < S.senior_pts(3.0, 100) < 0.5)

    def test_walk_time_is_the_field_timings(self):
        # Fable review, 2026-12-09: SFMTA's minimum set every signal's seniors' share at 0.35 to 0.42. The time to
        # cross is Bryan's timing where he timed it, else the median of his six (32 s), never under the minimum.
        import statistics
        self.assertEqual(sorted(S.FIELD_WALK.values()), [23.0, 30.0, 31.0, 33.0, 40.0, 40.0])
        self.assertEqual(S.FIELD_MEDIAN_S, statistics.median([30, 40, 23, 31, 33, 40]))
        self.assertEqual(S.walk_time_s(40), (32.0, "median"))
        self.assertEqual(S.walk_time_s(40, 23), (23.0, "timed"))
        self.assertEqual(S.walk_time_s(100), (S.CW.crossing_s(100), "minimum"))   # a wide street's minimum is longer
        self.assertLess(S.senior_cant_finish(40), 0.2)                     # was 0.38 on the minimum
        self.assertLess(S.senior_cant_finish(40, 40.0), S.senior_cant_finish(40, 23.0))
        c = S.crossing(2, 800, 28, 300, 39, field_s=31.0)
        self.assertEqual((c["walk_time_s"], c["walk_time_src"]), (31.0, "timed"))
        self.assertAlmostEqual(c["senior_cant"], S.senior_cant_finish(39, 31.0))

    def test_f_is_the_hcm_threshold(self):
        # can't-finish walkers rate it F at the HCM's own F threshold, 5.00, not 6
        self.assertEqual(S.F_SCORE, 5.0)
        self.assertEqual(S.F_SCORE, S.GRADES[-1][0])
        self.assertAlmostEqual(S.senior_pts(3.0, 60), S.SENIOR_SHARE * S.senior_cant_finish(60) * 2.0)
        self.assertEqual(S.senior_pts(5.2, 60), 0.0)

    def test_field_timing_found_at_its_corner(self):
        class Net:
            B = {"name": ["MCALLISTER ST", "MCALLISTER ST", "BRODERICK ST", "BRODERICK ST", "STEPS"]}
            walk_role = [False, False, False, False, True]
            at = {7: [0, 1, 2, 3, 4]}
        self.assertEqual(S.field_walk_s(Net, 7, (2, 3)), 23.0)    # Broderick crossed at McAllister
        self.assertEqual(S.field_walk_s(Net, 7, (0, 1, 4)), 31.0)  # McAllister crossed at Broderick
        Net.B = {"name": ["A ST", "A ST", "B ST", "B ST", "STEPS"]}
        self.assertIsNone(S.field_walk_s(Net, 7, (2, 3)))


class Examples(unittest.TestCase):
    def test_bigger_faster_scores_less(self):
        big = S.crossing(6, 6969, 37, 160, 98)    # 19th Ave at Noriega
        mid = S.crossing(2, 1673, 29, 1549, 38)   # 17th St at Clayton
        quiet = S.crossing(2, 150, 23, 100, 30)
        self.assertTrue(big["graded_score"] > mid["graded_score"] > quiet["graded_score"])
        self.assertEqual(big["grade"], "D")

    def test_turning_conflicts(self):
        # a scramble takes right turns on red and permissive lefts out of the walk; no turn on red only the first
        base = S.crossing(2, 1673, 29, 1549, 38)
        ntor = S.crossing(2, 1673, 29, 1549, 38, ror_share=0.0)
        excl = S.crossing(2, 1673, 29, 1549, 38, ror_share=0.0, left_share=0.0)
        self.assertTrue(base["score"] > ntor["score"] > excl["score"])
        self.assertEqual(excl["Fv"], 0.0)


class Bike(unittest.TestCase):
    def test_equation(self):
        # Huff and Liggett 2014 Table 10 defaults: Wcd 66, 200 + 400 + 300 an hour on 1 through lane, Wol 11, Wbl 6,
        # parking occupied so the shoulder doesn't count. Our inputs: two-way 1,800 on 2 lanes is the same flow.
        want = 4.1324 + 0.0153 * 66 - 0.2144 * (11 + 6) + 0.0066 * (200 + 400 + 300) / (4 * 1)
        self.assertAlmostEqual(S.bike_terms(66, 17, 1800, 2)["score"], want)

    def test_traffic_width_and_lanes(self):
        quiet = S.bike_crossing(40, 200, 2)
        self.assertGreater(quiet["share"], S.bike_crossing(40, 1200, 2)["share"])   # busier street ridden
        self.assertGreater(quiet["share"], S.bike_crossing(80, 200, 2)["share"])    # wider street crossed
        self.assertGreater(S.bike_crossing(40, 200, 2, S.BIKE_LANE_FT)["share"], quiet["share"])   # a bike lane

    def test_stored_fit(self):
        f = S.bike_fit()
        self.assertEqual((f["A"], f["B"]), (S.BIKE_FIT["A"], S.BIKE_FIT["B"]))
        self.assertAlmostEqual(S.bike_share_from_score(f["score_at_plts2"]), 0.66, places=2)

    def test_band_keeps_order(self):
        for fit in S.bike_fit_band().values():
            a, b = fit["A"], fit["B"]
            self.assertGreater(S.bike_share_from_score(2.0, a, b), S.bike_share_from_score(4.0, a, b))


class Network(unittest.TestCase):
    def test_walk_signal_scored(self):
        net = toy()
        net.signal.add(2)
        c = S.score(net, 0, 2, (2, 3))   # A St walker crossing B St at a signal
        self.assertTrue(1 < c["graded_score"] < 6)
        self.assertEqual(c["lanes"], 4)
        self.assertEqual(c["vph"], 900.0)
        self.assertEqual(c["width_src"], "lanes")
        bike = S.bike_score(net, 0, 2, (2, 3))   # riding A St straight through the signal across B St
        self.assertTrue(0 < bike["share"] < 1)
        easier = S.score(net, 2, 2, (0, 1))   # crossing quiet A St at the same signal
        self.assertLess(easier["graded_score"], c["graded_score"])
        # the walking corner model sends a signal to this score and grades it on the signal cuts
        self.assertEqual(net.crossing_model(0, 2, (2, 3))["control"], "signal")
        self.assertIn(net.crossing(0, 2, (2, 3))["grade"], range(len(WC.GRADES)))

    def test_no_turn_on_red(self):
        self.assertLess(S.turning_vph(900, 50, 0.0), S.turning_vph(900, 50))
        self.assertLess(S.crossing(4, 900, 30, 50, 60, ror_share=0.0)["score"], S.crossing(4, 900, 30, 50, 60)["score"])
        plain = toy()
        plain.signal.add(2)
        net = toy({"legs": [], "continental_nodes": [], "ntor_signal_nodes": [2]})
        net.signal.add(2)
        a, b = S.score(plain, 0, 2, (2, 3)), S.score(net, 0, 2, (2, 3))
        self.assertEqual((a["no_turn_on_red"], b["no_turn_on_red"]), (False, True))
        self.assertLess(b["score"], a["score"])

    def test_widths_used(self):
        net = toy()
        net.signal.add(2)
        net._sig = S.Inputs(net, widths={"3": 60.0, "4": 60.0})
        c = S.score(net, 0, 2, (2, 3))
        self.assertEqual(c["width_ft"], 60.0)
        self.assertEqual(c["width_src"], "row")
        net._sig = S.Inputs(net, widths={"3": 12.0, "4": 12.0})   # under 20 ft on a two-way street: a data error
        self.assertEqual(S.score(net, 0, 2, (2, 3))["width_src"], "lanes")

    def test_divided_street(self):
        # 19th Ave at Noriega: two one-way carriageways of 3 lanes, both arms, each carriageway holding the pair's
        # two-way total (the traffic layer's reading). One arm only must give the same lanes and width.
        C = TC.C
        B = {"cnn": ["n", "w1", "w2", "e1", "e2"], "name": ["NORIEGA ST"] + ["19TH AVE"] * 4, "cls": [5, 2, 2, 2, 2],
             "lanes": [2, 3, 3, 3, 3], "dir": [1, 2, 2, 2, 2], "mph": [25, 30, 30, 30, 30],
             "a": [0, 1, 0, 3, 0], "b": [1, 0, 2, 0, 4], "ft": [300] * 5}
        inputs = {"speed": {}, "signal_nodes": [0], "stopped_approaches": [],
                  "outbound_only": [[1, 1], [2, 0], [3, 0], [4, 4]]}
        pairs = {1: 3, 3: 1, 2: 4, 4: 2}
        vol = {0: 100.0, 1: 4600.0, 3: 4600.0, 2: 2300.0, 4: 2300.0}
        net = C.ComfortNetwork(B, inputs, vol, {}, pairs)
        net._sig = S.Inputs(net, widths={"w1": 41.0, "w2": 41.0, "e1": 41.0, "e2": 41.0})
        both = S.score(net, 0, 0, (1, 2, 3, 4))
        self.assertEqual((both["lanes"], both["vph"], both["width_ft"]), (6, 4600.0, 82.0))
        one = S.score(net, 0, 0, (1, 3))
        self.assertEqual((one["lanes"], one["vph"], one["width_ft"]), (6, 4600.0, 82.0))

    def test_n15_cap(self):
        self.assertEqual(S.hcm_terms(1, 2000, 30, 0, 10)["n15"], S.N15_CAP)

    def test_bike_divided_approach(self):
        # Riding one carriageway of 19th Ave through Noriega: the pair's lanes and its two-way volume once.
        C = TC.C
        B = {"cnn": ["n", "w1", "w2", "e1", "e2", "s"], "name": ["NORIEGA ST"] + ["19TH AVE"] * 4 + ["NORIEGA ST"],
             "cls": [5, 2, 2, 2, 2, 5], "lanes": [2, 3, 3, 3, 3, 2], "dir": [1, 2, 2, 2, 2, 1],
             "mph": [25, 30, 30, 30, 30, 25], "a": [0, 1, 0, 3, 0, 0], "b": [1, 0, 2, 0, 4, 5], "ft": [300] * 6}
        inputs = {"speed": {}, "signal_nodes": [0], "stopped_approaches": [],
                  "outbound_only": [[1, 1], [2, 0], [3, 0], [4, 4]]}
        pairs = {1: 3, 3: 1, 2: 4, 4: 2}
        vol = {0: 100.0, 5: 100.0, 1: 4600.0, 3: 4600.0, 2: 4600.0, 4: 4600.0}
        net = C.ComfortNetwork(B, inputs, vol, {}, pairs)
        net._sig = S.Inputs(net, widths={"n": 36.0, "s": 36.0})
        along = S.bike_score(net, 1, 0, (0, 5))
        self.assertEqual((along["approach_lanes"], along["approach_vph"]), (6, 4600.0))
        self.assertAlmostEqual(along["n15"], 4600.0 / 24)
        across = S.bike_score(net, 0, 0, (1, 2, 3, 4))   # riding Noriega across both carriageways
        # two lanes-rule carriageways with no parking census: the 16 ft parking allowance once, not once each (Fable
        # review of 2026-12-09)
        self.assertEqual(across["width_ft"], 2 * 11 * 3 + 16)
        self.assertLess(across["share"], 0.75)

    def test_divided_fallback_counts_parking_once(self):
        # 19th Ave with no curb widths: each carriageway takes 11 ft a lane; the arm adds 16 ft once where no
        # carriageway's census shows parking, once per carriageway that does, and a single carriageway is unchanged
        C = TC.C
        B = {"cnn": ["n", "w1", "e1"], "name": ["NORIEGA ST", "19TH AVE", "19TH AVE"], "cls": [5, 2, 2],
             "lanes": [2, 3, 3], "dir": [1, 2, 2], "mph": [25, 30, 30], "a": [0, 1, 3], "b": [1, 0, 0], "ft": [300] * 3}
        inputs = {"speed": {}, "signal_nodes": [], "stopped_approaches": [], "outbound_only": [[1, 1], [2, 0]]}
        net = C.ComfortNetwork(B, inputs, {0: 100.0, 1: 2000.0, 2: 2000.0}, {}, {1: 2, 2: 1})
        net._sig = S.Inputs(net, widths={})
        self.assertEqual(S.arm_figures(net, (1, 2))[2], 2 * 11 * 3 + 16)
        net.walk_data = {"w1": {"spaces": 20}, "e1": {"spaces": 20}}   # 20 spaces on 300 ft: a parking lane each
        self.assertTrue(S.parked(net, 1) and S.parked(net, 2))
        self.assertEqual(S.arm_figures(net, (1, 2))[2], 2 * (11 * 3 + 16))
        net.walk_data = {"w1": {"spaces": 20}, "e1": {"spaces": 0}}
        self.assertEqual(S.arm_figures(net, (1, 2))[2], 2 * 11 * 3 + 16)
        self.assertEqual(S.arm_figures(net, (0,))[2], 11 * 2 + 16)   # one carriageway: as before

    def test_fable_fixes(self):
        import calm
        # asymmetric pair map: 3 is paired to 1 but 1's entry names 5 (a carriageway split in two)
        self.assertEqual(calm.street_arms([3, 1], {1: 5, 5: 1, 3: 1}), [[1, 3]])
        # a carriageway met without its partner carries half the pair's two-way total
        self.assertEqual(calm.arm_vehicles([1], {1: 3, 3: 1}, {1: 4000.0}), 2000.0)
        self.assertEqual(calm.arm_vehicles([1, 3], {1: 3, 3: 1}, {1: 4000.0, 3: 4000.0}), 4000.0)
        # a big street's legs that only lead away from a corner that isn't an all-way stop are still scored; a stop
        # sign on it counts as a stop (Bryan, 2026-12-09)
        net = toy()
        net.vol = {0: 50.0, 1: 50.0, 2: 1500.0, 3: 1500.0}
        net.stopped, net.outbound = set(), {(2, 2), (3, 2)}   # B St (4 lanes, 1,500 an hour) leads away; A St comes in
        self.assertEqual(net.crossing_model(0, 2, (2, 3))["control"], "none")
        net.stopped, net.outbound = {(2, 2), (3, 2)}, set()   # B St flagged
        self.assertEqual(net.crossing_model(0, 2, (2, 3))["control"], "stop")
        net.stopped = {(0, 2), (1, 2), (2, 2), (3, 2)}   # a real all-way stop
        self.assertEqual(net.crossing_model(0, 2, (2, 3))["control"], "stop")
        self.assertEqual(net.crossing_today(0, 2, (2, 3))["corner_control"], "all_way")
        # a signal street with no figure takes its class's per-lane median times its lanes
        net = toy()
        net.signal.add(2)
        net.vol = {0: 50.0, 1: 50.0}
        net._sig = S.Inputs(net, widths={})
        net._sig.per_lane = {3: 100.0}
        c = S.score(net, 0, 2, (2, 3))
        self.assertEqual((c["vph"], c["vol_src"]), (400.0, "class"))

    def test_path_corner_unscored(self):
        net = toy()
        net.signal.add(2)
        net.walk_role = [False, False, True, True]
        self.assertIsNone(net.crossing_model(0, 2, (2, 3))["graded_score"])
        self.assertIsNone(net.crossing(0, 2, (2, 3))["grade"])



class LocalSeniors(unittest.TestCase):
    """Bryan, 2026-12-09: the seniors' points take the 65+ share of residents within a quarter
    mile of the signal, not SF's 16.3% (docstring, 3)."""
    FT = S.FT_PER_DEG_LAT

    def pt(self, east_ft, north_ft):
        lat0 = 37.76
        return (-122.44 + east_ft / (self.FT * math.cos(math.radians(lat0))), lat0 + north_ft / self.FT)

    def test_population_weighted_within_radius(self):
        bg = {"A": 0.40, "B": 0.10, "C": 0.90}
        blocks = [self.pt(0, 300) + (300, "A"), self.pt(1000, 0) + (100, "B"),   # inside 1,320 ft
                  self.pt(0, 1400) + (5000, "C"),                                  # outside: left out
                  self.pt(200, 0) + (0, "C")]                                      # nobody lives there
        got = S.senior_shares([self.pt(0, 0)], blocks, bg)[0]
        self.assertAlmostEqual(got, (300 * 0.40 + 100 * 0.10) / 400)

    def test_nobody_within_radius_is_none(self):
        blocks = [self.pt(0, 2000) + (500, "A")]
        self.assertEqual(S.senior_shares([self.pt(0, 0), None], blocks, {"A": 0.2}), [None, None])

    def test_share_scales_the_points(self):
        a = S.crossing(4, 900, 30, 50, 60)
        b = S.crossing(4, 900, 30, 50, 60, senior_share=2 * S.SENIOR_SHARE)
        self.assertEqual(a["senior_share"], S.SENIOR_SHARE)
        self.assertAlmostEqual(b["senior_pts"], 2 * a["senior_pts"])
        self.assertAlmostEqual(S.senior_pts(3.0, 60, share=0.3), 0.3 * S.senior_cant_finish(60) * 2.0)

    def test_network_reads_local_share_and_falls_back(self):
        net = toy()
        net.signal.add(2)
        c = S.score(net, 0, 2, (2, 3))   # a test network carries no corner points: the citywide share
        self.assertEqual((c["senior_share"], c["senior_share_src"]), (S.SENIOR_SHARE, "citywide"))
        net = toy()
        net.signal.add(2)
        net.node_pts = [None, None, self.pt(0, 0), None, None]
        senior = ([self.pt(0, 500) + (1000, "X")], {"X": 0.30})
        net._sig = S.Inputs(net, widths={}, senior_inputs=senior)
        c = S.score(net, 0, 2, (2, 3))
        self.assertEqual((c["senior_share"], c["senior_share_src"]), (0.30, "local"))
        self.assertAlmostEqual(c["senior_pts"], 0.30 * c["senior_cant"] * max(0.0, S.F_SCORE - c["score"]))
        # the panel's Older residents row reads the share as the older term's fourth value
        older = [t for t in net.signal_terms(c)["pts"] if t[0] == "older"][0]
        self.assertEqual(older[2][3], 0.3)
        # a signal with nobody within the radius takes the citywide share
        net._sig = S.Inputs(net, widths={}, senior_inputs=([self.pt(0, 5000) + (1000, "X")], {"X": 0.30}))
        self.assertEqual(S.local_senior_share(net, 2), (S.SENIOR_SHARE, "citywide"))

    def test_held_extract_reproduces_sf(self):
        # the block group extract adds to SF's published P12 figures, and the blocks' residents to the county
        blocks, bg = S.load_senior_inputs()
        total = sum(b[2] for b in blocks)
        self.assertEqual(total, S.SF_RESIDENTS)
        city = sum(b[2] * bg.get(b[3], 0.0) for b in blocks) / total
        self.assertAlmostEqual(city, (S.SENIOR_MEN + S.SENIOR_WOMEN) / S.SF_RESIDENTS, places=3)
        self.assertEqual(len(bg), 676)   # 681 block groups, 5 with no residents

    def test_load_sets_corner_points(self):
        import comfort as C
        streets = {"nodes": 3, "blocks": {"a": [0, 1], "b": [1, 2]},
                   "lines": {"n": [2, 2], "d": [100, 200, 10, 10, -10, -10, 50, 0]}}
        self.assertEqual(C.node_xy(streets), [(0.001, 0.002), (0.0011, 0.0021), (0.0015, 0.002)])


class OlderGapWait(unittest.TestCase):
    """Bryan, 2026-12-14, picking "Add slower walkers": at a crossing with no signal, figure the wait for a gap at the
    65+ speeds too; a slower walker needs a longer gap, so the wait grows (docstring, 9)."""

    def test_speeds_are_ashers_means(self):
        self.assertAlmostEqual(S.SENIOR_GAP_FPS["men"], 2.953, places=3)
        self.assertAlmostEqual(S.SENIOR_GAP_FPS["women"], 2.625, places=3)

    def test_older_wait_at_least_general_and_grows_with_width(self):
        for marked in (None, 0.0, 1.0, [(0.5, S.YIELD_CONTINENTAL), (0.5, S.YIELD_UNMARKED)]):
            prev = None
            for w in (24, 40, 60, 80, 100):
                gen = S.gap_wait_s(w, 600, 2, marked)
                old = S.senior_gap_wait_s(w, 600, 2, marked)
                self.assertGreaterEqual(old, gen, (marked, w))
                self.assertGreater(old, gen, (marked, w))   # strictly, on a street with traffic
                if prev is not None:
                    self.assertGreater(old, prev, (marked, w))
                prev = old
        self.assertEqual(S.senior_gap_wait_s(40, 0, 2, None), 0.0)   # no traffic, no wait for anyone

    def test_crossing_folds_in_the_share(self):
        a = S.crossing(2, 600, 28, 50, 40, gap=True, marked=0.0, senior_share=0.0)
        b = S.crossing(2, 600, 28, 50, 40, gap=True, marked=0.0, senior_share=0.25)
        c = S.crossing(2, 600, 28, 50, 40, gap=True, marked=0.0, senior_share=0.5)
        self.assertAlmostEqual(a["wait_all_s"], a["delay_s"])
        self.assertAlmostEqual(a["senior_pts"], 0.0)
        self.assertAlmostEqual(b["wait_all_s"], 0.75 * b["delay_s"] + 0.25 * b["senior_wait_s"])
        self.assertLess(b["wait_all_s"], c["wait_all_s"])
        self.assertLess(0.0, b["senior_pts"])
        self.assertLess(b["senior_pts"], c["senior_pts"])
        # the score's delay term reads the all-ages wait; the older points are its rise over the 3.5 ft/s wait
        self.assertAlmostEqual(b["graded_score"] - b["score"],
                               S.HCM_D_COEF * (math.log(b["wait_all_s"]) - math.log(b["delay_s"])))
        # a signal's crossing carries no gap waits
        self.assertNotIn("senior_wait_s", S.crossing(2, 600, 28, 50, 40))

    def test_uncontrolled_corner_grades_the_all_ages_wait(self):
        net = toy({"legs": [], "continental_nodes": [], "ntor_signal_nodes": []})
        net.stopped = set()
        x = net.crossing(0, 2, (2, 3))
        t = x["terms"]
        self.assertEqual(x["corner_control"], "uncontrolled")
        self.assertGreaterEqual(t["wait65"], [q for q in t["pts"] if q[0] == "gap"][0][2])
        self.assertGreaterEqual(t["wait_all"], [q for q in t["pts"] if q[0] == "gap"][0][2])
        self.assertLessEqual(t["wait_all"], t["wait65"])
        self.assertEqual(t["wait_grade"], WC.gap_wait_grade(t["wait_all"]))
        self.assertEqual(x["hcm_wait_s"], t["wait_all"])
        older = [q for q in t["pts"] if q[0] == "older"][0]
        self.assertGreater(older[1], 0.0)
        self.assertEqual(older[2][3], S.SENIOR_SHARE)   # a test network: the citywide share


if __name__ == "__main__":
    unittest.main()
