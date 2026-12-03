#!/usr/bin/env python3
"""Tests for lib/volume_refit.py and its use in tools/street-safety/hin-cut-through.py.

    python3 lib/tests/test_volume_refit.py

Shows the factor counting each street once, the holdout predicting a street from the others, the independent check,
and, on the tracked traffic layer, that the refit reached the main-street rows it should and no others.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import json  # noqa: E402
import math  # noqa: E402
import re  # noqa: E402
import unittest  # noqa: E402

from lib import volume_refit as V  # noqa: E402

LAYER = ROOT / "data/extract/residential-traffic/blocks.json"
SUMMARY = ROOT / "out/hin-cut-through/summary.json"


class Refit(unittest.TestCase):
    def test_street_counts_once(self):
        # seven blocks of one street at 0.1 can't outvote three other streets at 0.5, 0.6 and 0.7
        pairs = [("SILVER", 10, 100)] * 7 + [("A", 50, 100), ("B", 60, 100), ("C", 70, 100)]
        r = V.refit(pairs)
        self.assertAlmostEqual(r["factor"], 0.55)
        self.assertAlmostEqual(r["block_median"], 0.1)
        self.assertEqual((r["streets"], r["blocks"]), (4, 10))

    def test_holdout_uses_other_streets(self):
        pairs = [("A", 50, 100), ("B", 50, 100), ("C", 200, 100)]
        r = V.refit(pairs)
        self.assertAlmostEqual(r["factor"], 0.5)
        # C held out: fitted on A and B (0.5), so C reads 4 times its prediction; A held out: fitted on B and C
        # (median 1.25), so A reads 0.4
        held = sorted([0.5 / 1.25, 0.5 / 1.25, 2.0 / 0.5])
        self.assertAlmostEqual(r["error_holdout"], round(math.exp(sorted(abs(math.log(h)) for h in held)[1]), 3))
        self.assertAlmostEqual(r["error_before"], 2.0)

    def test_interval_brackets_factor(self):
        pairs = [(s, c, 100) for s, c in zip("ABCDEFGH", (30, 40, 45, 50, 55, 60, 70, 90))]
        r = V.refit(pairs)
        self.assertLessEqual(r["ci95"][0], r["factor"])
        self.assertGreaterEqual(r["ci95"][1], r["factor"])
        self.assertEqual(r, V.refit(pairs))     # fixed seed: the same run twice gives the same interval

    def test_needs_two_streets(self):
        with self.assertRaises(ValueError):
            V.refit([("A", 50, 100), ("A", 60, 100)])

    def test_check_against(self):
        c = V.check_against([(50, 100), (40, 100), (60, 100)], 0.5)
        self.assertEqual((c["median_before"], c["median_after"]), (0.5, 1.0))
        self.assertLess(c["error_after"], c["error_before"])
        self.assertEqual(V.check_against([], 0.5), {"blocks": 0})


@unittest.skipUnless(LAYER.exists() and SUMMARY.exists(), "traffic layer not built")
class Layer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.L = json.loads(LAYER.read_text())
        cls.S = json.loads(SUMMARY.read_text())

    def test_main_rows_carry_the_factor(self):
        f = self.L["main_refit"]
        self.assertEqual(f, self.S["main_streets"]["champ_vs_count"]["refit_since_2020"]["factor"])
        A, B = self.L["main_curve"]
        n = 0
        for r in self.L["blocks"]:
            if r.get("road") != "main" or r.get("kind") != "modelled":
                continue
            m = re.search(r"x ([0-9.]+) \(count/model on main", r["src"])
            raw = r["raw_daily"]
            # the scale printed on the row, against the curve with and without the factor (curve held at its range
            # ends, so only rows inside a loose band of the fitted range are tested)
            curve = A * raw ** (B - 1)
            want = curve * f if r["classcode"] == "4" else curve
            if 2000 < raw < 60000:
                self.assertAlmostEqual(float(m.group(1)), want, delta=0.006 + 0.01 * want, msg=r["cnn"])
                n += 1
        self.assertGreater(n, 2000)

    def test_residential_scale_unchanged_by_refit(self):
        c = self.S["champ_vs_count"]
        self.assertFalse(c["refit_since_2020"]["applied"])
        self.assertEqual(self.L["champ_scale"], c["scale_applied"])

    def test_refit_lowers_holdout_and_telraam_error(self):
        r = self.S["main_streets"]["champ_vs_count"]["refit_since_2020"]
        self.assertLess(r["error_holdout"], r["error_before"])
        t = r["telraam_check"]
        self.assertGreaterEqual(t["blocks"], 5)
        self.assertLess(t["error_after"], t["error_before"])


if __name__ == "__main__":
    unittest.main()
