#!/usr/bin/env python3
"""Tests for lib/walk_comfort.py, the Comfort Map's walking grade at each corner.

    python3 lib/tests/test_walk_comfort.py

Bryan, 2026-12-08: walking shows HCM's A to F letter grade at corners only, never a percent. So: the cut points are the
HCM 2010 pedestrian LOS thresholds (Exhibit 18-4) through our share conversion, grade() gives only A to F or None, a
busier street never grades calmer, and a corner grade is one of the six.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "lib"))
sys.path.insert(0, str(ROOT / "lib" / "tests"))
import unittest  # noqa: E402

import walk_comfort as WC  # noqa: E402
import test_comfort as TC  # noqa: E402


class Grades(unittest.TestCase):
    def test_letters(self):
        self.assertEqual(WC.GRADES, ["A", "B", "C", "D", "E", "F"])
        self.assertEqual(len(WC.GRADE_GLOSS), 6)
        for g in WC.GRADE_GLOSS:
            self.assertNotIn("%", g)

    def test_cuts_are_hcm_2010(self):
        import signal_comfort as S
        self.assertEqual([t for t, _g in S.GRADES], [2.00, 2.75, 3.50, 4.25, 5.00])   # HCM 2010 Exhibit 18-4
        for a, b in zip(WC.signal_cuts(), WC.WALK_GRADE_CUTS):
            self.assertAlmostEqual(a, b, places=3)

    def test_grade_only_a_to_f(self):
        seen = {WC.grade(x / 1000.0) for x in range(0, 1001)}
        self.assertEqual(seen, set(range(6)))
        self.assertIsNone(WC.grade(None))
        self.assertEqual(WC.grade(0.95), 0)
        self.assertEqual(WC.grade(0.01), 5)

    def test_order(self):
        gs = [WC.grade(x / 100.0) for x in range(101)]
        self.assertEqual(gs, sorted(gs, reverse=True))

    def test_busier_street_grades_no_calmer(self):
        quiet, busy = WC.ped_crossing(100), WC.ped_crossing(1500)
        self.assertGreater(quiet, busy)
        self.assertLessEqual(WC.grade(quiet), WC.grade(busy))


class Corners(unittest.TestCase):
    def net(self):
        return WC.WalkCorners.attach(TC.toy(), markings=None)

    def test_signal_and_uncontrolled(self):
        net = self.net()
        net.stopped = set()
        un = net.crossing(0, 2, (2, 3))
        self.assertEqual(un["model"], "crossing")
        self.assertIn(un["grade"], range(6))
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


class Terms(unittest.TestCase):
    """Bryan, 2026-12-09: "tool should show where the grade comes from and how each element in the details affect the
    grade". Each graded crossing carries its score on the HCM scale and every input's points, which add to the score,
    and the score's band is the grade the crossing gets."""

    def check(self, c, model):
        t = c["terms"]
        self.assertEqual(t["model"], model)
        self.assertAlmostEqual(sum(x[1] for x in t["pts"]), t["score"], delta=0.01)
        self.assertEqual(c["grade"], WC.score_grade(t["score"]))   # the grade's band holds the score
        return {x[0]: x for x in t["pts"]}

    def test_uncontrolled_jensen(self):
        net = WC.WalkCorners.attach(TC.toy(), markings={"legs": [[2, 2, 1.0], [3, 2, 1.0]], "continental_nodes": [],
                                                        "ntor_signal_nodes": []})
        net.stopped = set()
        c = net.crossing(0, 2, (2, 3))
        p = self.check(c, "crossing")
        self.assertEqual(set(p), {"base", "traffic", "marked"})
        # the traffic term is Jensen's own coefficient on the crossed street's volume, on the HCM scale
        self.assertAlmostEqual(p["traffic"][1], -WC.XPED_TRA * 900 / 3600.0 / WC.SIGNAL.SHARE_B, delta=0.01)
        self.assertEqual(p["traffic"][2], 900)
        self.assertLess(p["marked"][1], 0)   # a marked crosswalk takes points off
        self.assertAlmostEqual(p["marked"][1], -(WC.XPED_CF["zebra"] - WC.XPED_CF["roadway"]) / WC.SIGNAL.SHARE_B,
                               places=3)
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
        self.assertGreaterEqual(p["older"][1], 0)

    def test_all_way_takes_the_better(self):
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        net.stopped = {(k, 2) for k in range(4)}
        c = net.crossing(0, 2, (2, 3))
        p = self.check(c, c["terms"]["model"])
        if c["terms"]["model"] == "signal":
            self.assertEqual(p["wait"][1], 0.0)    # no signal cycle at a stop sign
            self.assertEqual(p["older"][1], 0.0)   # no walk time to finish in


if __name__ == "__main__":
    unittest.main()
