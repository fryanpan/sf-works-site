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


if __name__ == "__main__":
    unittest.main()
