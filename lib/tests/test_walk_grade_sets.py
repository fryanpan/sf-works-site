#!/usr/bin/env python3
"""Tests for the Comfort Map's two walking grade sets (lib/walk_comfort.py GRADE_SETS).

    python3 -m pytest lib/tests/test_walk_grade_sets.py

Bryan, 2026-12-09, on the walking corner grades: "Name this option HCM and then make another map of recalibrated
scores". So the HCM 2010 cutoffs keep the label "HCM", and a second set, "Recalibrated", grades each crossing by the
level its median walker reaches under Jensen 2012's crossing model (walk_comfort.py docstring, RECALIBRATED GRADES).
Checks: both sets' cutoffs fall monotonically, the recalibrated cutoffs are Jensen's rule on his intercepts, known
scores take the expected grade in each set, switching sets leaves no stale grade behind, and meta.json carries both.
"""
import json
import math
import pathlib
import sys

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "lib"))
import unittest  # noqa: E402

import walk_comfort as WC  # noqa: E402

META = ROOT / "site" / "data" / "comfort-map" / "meta.json"


class GradeSets(unittest.TestCase):
    def test_two_sets_labelled(self):
        self.assertEqual(list(WC.GRADE_SETS), ["hcm", "recal"])
        self.assertEqual(WC.GRADE_SET_LABEL, {"hcm": "HCM", "recal": "Recalibrated"})
        self.assertEqual(WC.GRADE_SETS["hcm"], WC.WALK_GRADE_CUTS)

    def test_cutoffs_monotone(self):
        for name, cuts in WC.GRADE_SETS.items():
            self.assertEqual(len(cuts), 5, name)
            self.assertTrue(all(0 < c < 1 for c in cuts), name)
            self.assertTrue(all(a > b for a, b in zip(cuts, cuts[1:])), "%s share cutoffs fall from A to E" % name)
            sc = WC.score_cuts(name)
            self.assertTrue(all(a < b for a, b in zip(sc, sc[1:])), "%s score cutoffs rise from A to E" % name)

    def test_recal_is_jensens_median_rule(self):
        # Jensen 2012 p. 16: LOS A if 50% or more are very satisfied, and so on; under his cumulative logit the
        # median walker crosses level k where U = -alpha_k, so the share at least a little satisfied there is
        # logistic(alpha_ls - alpha_k).
        a = WC.XPED_ALPHA
        want = [1 / (1 + math.exp(-(a["ls"] - a[k]))) for k in ("vs", "ms", "ls", "ld", "md")]
        for w, c in zip(want, WC.RECAL_GRADE_CUTS):
            self.assertAlmostEqual(w, c, places=3)
        self.assertEqual(WC.RECAL_GRADE_CUTS[2], 0.5)   # the C/D edge is the median walker at "a little satisfied"

    def test_known_scores(self):
        # Broadway crossed at Stockton St (a signal) scores 2.493 on the HCM scale; Columbus Ave crossed at Grant Ave
        # (Jensen 2012) 2.313: both B on the HCM's cutoffs, C on the recalibrated ones.
        for score in (2.493, 2.313):
            self.assertEqual(WC.score_grade(score, "hcm"), 1)
            self.assertEqual(WC.score_grade(score, "recal"), 2)
        self.assertEqual(WC.grade(0.80, "recal"), 1)
        self.assertEqual(WC.grade(0.80, "hcm"), 0)
        self.assertEqual(WC.grade(0.95, "recal"), 0)
        self.assertEqual(WC.grade(0.05, "recal"), 5)
        self.assertEqual(WC.grade(0.05, "hcm"), 4)
        self.assertIsNone(WC.grade(None, "recal"))

    def test_grade_set_switches_and_restores(self):
        # each set keeps its own street-grade cache, so no grade computed on one set is read back on the other
        class Net:
            _street_cache = {"hcm": 1}
        net = Net()
        self.assertEqual(WC.grade(0.80), 0)
        with WC.grade_set("recal", net):
            self.assertIsNone(net._street_cache)
            self.assertEqual(WC.grade(0.80), 1)
            net._street_cache = {"recal": 1}
        self.assertEqual(net._street_cache, {"hcm": 1})
        self.assertEqual(WC.grade(0.80), 0)
        with WC.grade_set("recal", net):
            self.assertEqual(net._street_cache, {"recal": 1})
        with self.assertRaises(KeyError):
            with WC.grade_set("nope"):
                pass

    def test_meta_carries_both_sets(self):
        meta = json.loads(META.read_text())
        sets = meta["walk_grades"]["sets"]
        self.assertEqual(sorted(sets), ["hcm", "recal"])
        for name, s in sets.items():
            self.assertEqual(s["label"], WC.GRADE_SET_LABEL[name])
            self.assertEqual(s["cuts"], WC.GRADE_SETS[name])
            self.assertEqual(s["score_cuts"], WC.score_cuts(name))
        self.assertEqual(sets["hcm"]["score_cuts"], [2.0, 2.75, 3.5, 4.25, 5.0])
        by = meta["counts"]["corners_walk_by_grade"], meta["counts"]["corners_walk_by_grade_recal"]
        self.assertEqual(sum(by[0].values()), sum(by[1].values()), "the same corners graded under both sets")
        self.assertEqual(sum(by[0].values()), meta["counts"]["corners_walk_scored"])


if __name__ == "__main__":
    unittest.main()
