#!/usr/bin/env python3
"""Tests for lib/walk_comfort.py, the Comfort Map's walking grade at each corner.

    python3 lib/tests/test_walk_comfort.py

Bryan, 2026-12-08: walking shows an A to F letter grade at corners only, never a percent. Bryan, 2026-12-09, choosing
"Each model's own" (HCM at signals, Jensen's rule elsewhere, one map, no switch): a signal's grade is the HCM 2010
band of its score plus our seniors' points; a crossing with no signal takes the level Jensen 2012's median walker
reaches; an all-way stop takes the better of the two; nothing is converted onto another model's scale. These tests
check each of those rules against figures worked out here from the models' own definitions.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "lib"))
sys.path.insert(0, str(ROOT / "lib" / "tests"))
import unittest  # noqa: E402

import walk_comfort as WC  # noqa: E402
import test_comfort as TC  # noqa: E402


def median_level(u, level_keys=("vs", "ms", "ls", "ld", "md")):
    """Jensen 2012's rule worked out from his split: the first level whose cumulative share reaches 50%."""
    import math
    for k, key in enumerate(level_keys):
        if 1.0 / (1.0 + math.exp(-(WC.XPED_ALPHA[key] + u))) >= 0.5:
            return k
    return 5


class Grades(unittest.TestCase):
    def test_letters(self):
        self.assertEqual(WC.GRADES, ["A", "B", "C", "D", "E", "F"])
        self.assertEqual(len(WC.GRADE_GLOSS), 6)
        for g in WC.GRADE_GLOSS:
            self.assertNotIn("%", g)

    def test_hcm_cuts_are_hcm_2010(self):
        self.assertEqual(WC.HCM_CUTS, [2.00, 2.75, 3.50, 4.25, 5.00])   # Huff and Liggett Table 2
        self.assertEqual([WC.hcm_grade(x) for x in (1.0, 2.0, 2.01, 2.75, 3.5, 4.25, 5.0, 5.01)], [0, 0, 1, 1, 2, 3, 4, 5])
        self.assertIsNone(WC.hcm_grade(None))

    def test_jensen_cuts_are_his_rule(self):
        self.assertEqual(WC.JENSEN_CUTS, [1.8957, 0.2380, -0.9503, -2.0246, -3.4307])
        for x in range(-500, 300):
            u = x / 100.0
            self.assertEqual(WC.jensen_grade(u), median_level(u), "U = %.2f" % u)
        self.assertIsNone(WC.jensen_grade(None))

    def test_no_conversion_left(self):
        import signal_comfort as S
        for name in ("grade_set", "GRADE_SETS", "RECAL_GRADE_CUTS", "WALK_GRADE_CUTS", "score_from_share", "score_grade"):
            self.assertFalse(hasattr(WC, name), name)
        for name in ("SHARE_A", "SHARE_B", "FIT", "share_from_score", "fit_conversion"):
            self.assertFalse(hasattr(S, name), name)

    def test_busier_street_grades_no_calmer(self):
        quiet, busy = WC.ped_crossing(100), WC.ped_crossing(1500)
        self.assertGreater(quiet, busy)
        self.assertLessEqual(WC.jensen_grade(WC.jensen_utility(quiet)), WC.jensen_grade(WC.jensen_utility(busy)))


class Corners(unittest.TestCase):
    def net(self):
        return WC.WalkCorners.attach(TC.toy(), markings=None)

    def test_signal_and_uncontrolled(self):
        net = self.net()
        net.stopped = set()
        un = net.crossing(0, 2, (2, 3))
        self.assertEqual(un["model"], "crossing")
        self.assertIn(un["grade"], range(6))
        net = self.net()   # a fresh network: street grades are cached per network
        net.signal.add(2)
        sig = net.crossing(0, 2, (2, 3))
        self.assertEqual(sig["model"], "signal")
        self.assertIn(sig["grade"], range(6))

    def test_marked_crosswalk_never_worse(self):
        plain = self.net()
        plain.stopped = set()
        marked = WC.WalkCorners.attach(TC.toy(), markings={"legs": [[2, 2, 1.0], [3, 2, 1.0]], "continental_nodes": [],
                                                           "ntor_signal_nodes": []})
        marked.stopped = set()
        self.assertGreaterEqual(marked.crossing(0, 2, (2, 3))["share"], plain.crossing(0, 2, (2, 3))["share"])

    def test_with_changes_keeps_class(self):
        net = self.net()
        self.assertIsInstance(net.with_changes(), WC.WalkCorners)


class EachModelsOwn(unittest.TestCase):
    """Bryan, 2026-12-09, "Each model's own". Each crossing's grade is its own model's, checked from first principles."""

    def test_signal_is_hcm_band_plus_seniors(self):
        import signal_comfort as S
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        net.signal.add(2)
        c = net.crossing(0, 2, (2, 3))
        self.assertEqual(c["model"], "signal")
        pts = S.SENIOR_SHARE * S.senior_cant_finish(c["width_ft"], c["walk_time_s"]) * (5.0 - c["score"])
        self.assertEqual(c["walk_time_s"], max(32.0, S.CW.crossing_s(c["width_ft"])))   # no field timing at this toy
        self.assertAlmostEqual(c["graded_score"], c["score"] + pts, places=9)
        band = next((k for k, top in enumerate([2.00, 2.75, 3.50, 4.25, 5.00]) if c["graded_score"] <= top), 5)
        self.assertEqual(c["grade"], band)
        self.assertNotIn("share", c)   # no share comfortable at a signal

    def test_seniors_points(self):
        import signal_comfort as S
        wide = S.senior_pts(3.0, 100)
        self.assertLess(S.senior_pts(3.0, 30), wide)   # a wider street, more who can't finish
        self.assertAlmostEqual(wide, S.SENIOR_SHARE * S.senior_cant_finish(100) * 2.0, places=9)
        self.assertTrue(0 < wide < 0.5)
        self.assertEqual(S.senior_pts(5.5, 100), 0.0)   # never pulls a score past F back towards it
        c = S.crossing(4, 900, 30, 300, 100)
        self.assertEqual(c["grade"], S.grade(c["score"] + c["senior_pts"]))

    def test_uncontrolled_is_jensens_median_walker(self):
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        net.stopped = set()
        c = net.crossing(0, 2, (2, 3))
        self.assertEqual(c["model"], "crossing")
        u = WC.XPED_WALK["sidewalk"] + WC.XPED_TRA * 900 / 3600.0 + WC.XPED_CF["roadway"]   # 900 vph, unmarked
        self.assertAlmostEqual(c["terms"]["score"], u, places=3)
        self.assertEqual(c["grade"], median_level(u))

    def test_all_way_takes_the_better(self):
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        net.stopped = {(k, 2) for k in range(4)}
        c = net.crossing(0, 2, (2, 3))
        self.assertEqual(c["corner_control"], "all_way")
        self.assertEqual(c["signal_grade"], WC.hcm_grade(c["signal"]["score"]))   # no wait, no seniors' points
        self.assertEqual(c["signal"]["senior_pts"], 0.0)
        self.assertEqual(c["jensen_grade"], median_level(WC.jensen_utility(c["share"])))
        self.assertEqual(c["grade"], min(c["signal_grade"], c["jensen_grade"]))


def toy_with_stairway():
    """TC.toy() plus block 4, a stairway named B St leaving corner 2, every car approach to corner 2 facing a stop
    sign: an all-way stop where the crossed street's legs include a stairway."""
    import comfort as C
    B = {"cnn": ["1", "2", "3", "4", "5"], "name": ["A ST", "A ST", "B ST", "B ST", "B ST"], "cls": [5, 5, 3, 3, 5],
         "lanes": [2, 2, 4, 4, 0], "dir": [1, 1, 2, 2, 2], "mph": [25, 25, 30, 30, 0], "a": [0, 2, 1, 2, 2],
         "b": [2, 3, 2, 4, 5], "ft": [300, 300, 400, 400, 100]}
    inputs = {"speed": {"1": [22.0, 18.0, 2020, 1, "count"]}, "signal_nodes": [],
              "stopped_approaches": [[0, 2], [1, 2], [2, 2], [3, 2]], "outbound_only": []}
    net = C.ComfortNetwork(B, inputs, {0: 50.0, 1: 50.0, 2: 900.0, 3: 900.0}, {"1": {"m": {"4": 2 * 300 / 5280}}},
                           walk_role=[False, False, False, False, True])
    return WC.WalkCorners.attach(net, markings=None)


class OneClassification(unittest.TestCase):
    """Fable review, 2026-12-09: crossings at corner 325 (Moraga St from 8th Ave) and nine others showed control "none"
    and model "crossing" with the HCM's signal terms and an A. The panel's group held a stairway leg of the crossed
    street, which the stop test counted as an approach with no stop sign, while the grade and terms came from the
    street's read without it. A crossing's control, model, terms and grade must come from one classification."""

    def test_stairway_leg_doesnt_unstop_an_all_way(self):
        net = toy_with_stairway()
        c = net.crossing(0, 2, (2, 3, 4))   # the panel's group: every B St block at the corner, stairway included
        self.assertEqual(c["control"], "stop")
        self.assertEqual(c["corner_control"], "all_way")
        self.assertEqual(c["model"], c["terms"]["model"])
        plain = net.crossing(0, 2, (2, 3))
        self.assertEqual((c["grade"], c["model"], c["control"]), (plain["grade"], plain["model"], plain["control"]))

    def test_label_matches_terms_everywhere(self):
        for stopped in (set(), {(k, 2) for k in range(4)}, {(0, 2), (1, 2)}):
            net = toy_with_stairway()
            net.stopped = stopped
            for g in ((2, 3), (2, 3, 4), (2,), (0, 1)):
                c = net.crossing(0 if 0 not in g else 2, 2, g)
                if c.get("grade") is None:
                    continue
                self.assertEqual(c["model"], c["terms"]["model"], (stopped, g))
                want = WC.hcm_grade(c["terms"]["score"]) if c["model"] == "signal" else WC.jensen_grade(c["terms"]["score"])
                self.assertEqual(c["grade"], want, (stopped, g))
                if c["model"] == "signal" and 2 not in net.signal:
                    self.assertEqual(c["corner_control"], "all_way", (stopped, g))


class Terms(unittest.TestCase):
    """Bryan, 2026-12-09: "tool should show where the grade comes from and how each element in the details affect the
    grade". Each graded crossing carries its score on its own model's scale and every input's points, which add to the
    score, and the score's band on that model's cutoffs is the grade the crossing gets."""

    def check(self, c, model):
        t = c["terms"]
        self.assertEqual(t["model"], model)
        self.assertAlmostEqual(sum(x[1] for x in t["pts"]), t["score"], delta=0.01)
        g = WC.hcm_grade(t["score"]) if model == "signal" else WC.jensen_grade(t["score"])
        self.assertEqual(c["grade"], g)   # the grade's band holds the score
        return {x[0]: x for x in t["pts"]}

    def test_uncontrolled_jensen(self):
        net = WC.WalkCorners.attach(TC.toy(), markings={"legs": [[2, 2, 1.0], [3, 2, 1.0]], "continental_nodes": [],
                                                        "ntor_signal_nodes": []})
        net.stopped = set()
        c = net.crossing(0, 2, (2, 3))
        p = self.check(c, "crossing")
        self.assertEqual(set(p), {"base", "traffic", "marked"})
        # each term is Jensen's own coefficient, on his utility scale
        self.assertAlmostEqual(p["base"][1], WC.XPED_WALK["sidewalk"] + WC.XPED_CF["roadway"], places=4)
        self.assertAlmostEqual(p["traffic"][1], WC.XPED_TRA * 900 / 3600.0, delta=0.01)
        self.assertEqual(p["traffic"][2], 900)
        self.assertAlmostEqual(p["marked"][1], WC.XPED_CF["zebra"] - WC.XPED_CF["roadway"], places=3)   # adds
        plain = WC.WalkCorners.attach(TC.toy(), markings=None)
        plain.stopped = set()
        q = self.check(plain.crossing(0, 2, (2, 3)), "crossing")
        self.assertEqual(q["marked"][1], 0.0)   # unmarked is the starting point

    def test_signal_hcm(self):
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        net.signal.add(2)
        c = net.crossing(0, 2, (2, 3))
        p = self.check(c, "signal")
        self.assertEqual(set(p), {"base", "lanes", "turns", "traffic", "wait", "older"})
        import math
        import signal_comfort as S
        self.assertAlmostEqual(p["base"][1], S.HCM_CONST)
        self.assertAlmostEqual(p["lanes"][1], S.HCM_W_COEF * 4 ** S.HCM_W_EXP, places=3)
        self.assertEqual(p["lanes"][2], 4)
        # the wait is lib/corner_waits.py's, the one the convenience map charges (test_comfort_convenience_waits.py)
        self.assertAlmostEqual(p["wait"][1], S.HCM_D_COEF * math.log(c["wait_s"]), places=3)
        self.assertAlmostEqual(p["older"][1], c["senior_pts"], places=3)

    def test_all_way_terms(self):
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        net.stopped = {(k, 2) for k in range(4)}
        c = net.crossing(0, 2, (2, 3))
        p = self.check(c, c["terms"]["model"])
        if c["terms"]["model"] == "signal":
            self.assertEqual(p["wait"][1], 0.0)    # no signal cycle at a stop sign
            self.assertEqual(p["older"][1], 0.0)   # no walk time to finish in


if __name__ == "__main__":
    unittest.main()
