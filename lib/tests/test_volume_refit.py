#!/usr/bin/env python3
"""Tests for lib/volume_refit.py and its use in tools/street-safety/hin-cut-through.py.

    python3 lib/tests/test_volume_refit.py

Shows the factor counting each street once, the holdout predicting a street from the others, the independent check,
and, on the tracked traffic layer, that the refit reached the main-street rows it should and no others.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import importlib.util  # noqa: E402
import json  # noqa: E402
import math  # noqa: E402
import re  # noqa: E402
import unittest  # noqa: E402

from lib import volume_refit as V  # noqa: E402

LAYER = ROOT / "data/extract/residential-traffic/blocks.json"
SUMMARY = ROOT / "out/hin-cut-through/summary.json"
_spec = importlib.util.spec_from_file_location("hin_cut_through", ROOT / "tools/street-safety/hin-cut-through.py")
HCT = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(HCT)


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


class SmallCollectors(unittest.TestCase):
    """hin-cut-through.py small_collectors(), on made-up streets of three 300 ft blocks."""
    TOP = {"count": 8000, "curve": 14000}

    def small(self, cls="4", dirs=(1, 1, 1), curve=(9000, 9000, 9000), counts=None):
        blocks = {str(i): {"cls": cls, "name": "A ST", "len": 300.0} for i in range(3)}
        return HCT.small_collectors(blocks, {str(i): d for i, d in enumerate(dirs)},
                                    {str(i): v for i, v in enumerate(curve) if v}, counts or {}, self.TOP, 0.5)

    def test_rules(self):
        every = {"0", "1", "2"}
        self.assertEqual(self.small(), every)
        self.assertEqual(self.small(cls="3"), set())                              # only collectors
        self.assertEqual(self.small(dirs=(1, 2, 2)), set())                       # two lanes a direction
        self.assertEqual(self.small(dirs=(1, 1, 2)), {"0", "1"})                  # two thirds with one lane
        self.assertEqual(self.small(curve=(9000, 15000, 15000)), set())           # typically above the fit
        self.assertEqual(self.small(curve=(9000, 9000, 15000)), {"0", "1"})       # one block above the fit
        self.assertEqual(self.small(curve=(9000, 9000, None)), {"0", "1"})        # no estimate
        self.assertEqual(self.small(counts={"0": 9000}), set())                   # counted above the fit
        self.assertEqual(self.small(counts={"0": 5000}), every)                   # its count sits nearer half
        self.assertEqual(self.small(counts={"0": 7500}), set())                   # its count sits nearer the estimate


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
            want = curve * f if r.get("refit") else curve
            if 2000 < raw < 60000:
                self.assertAlmostEqual(float(m.group(1)), want, delta=0.006 + 0.01 * want, msg=r["cnn"])
                n += 1
        self.assertGreater(n, 2000)

    def test_refit_stays_on_small_collectors(self):
        """Bryan, 2026-12-10 UTC, "Small streets only": the refit's counts are all on collector streets under about
        8,000 cars a day, so no bigger street takes the factor."""
        top = self.L["main_refit_small"]
        main = [r for r in self.L["blocks"] if r.get("road") == "main"]
        big = {r["street"] for r in main if r.get("classcode") == "4" and r["kind"] == "measured" and not r.get("pandemic")
               and r["source"]["type"] == "sfmta" and r["daily"] > top["max_count"]}
        self.assertIn("16TH ST", big)
        self.assertIn("MISSION ST", big)
        n = 0
        for r in main:
            if not r.get("refit"):
                continue
            n += 1
            self.assertEqual((r["kind"], r["classcode"]), ("modelled", "4"), r["cnn"])
            self.assertNotIn(r["street"], big, r["cnn"])
        self.assertTrue(100 < n < 900, n)   # 1,831 before the rule: every modelled collector block

    def test_16th_and_mission_read_near_their_counts(self):
        """Street Safety showed 16th St's uncounted blocks at 3,500 to 6,500 cars a day where SFMTA counted 13,268 to
        18,596, and Mission St's at about 2,500 to 3,000 in the Mission where it counted 13,585."""
        for street, share in (("16TH ST", 0.45), ("MISSION ST", 1 / 3)):
            rows = [r for r in self.L["blocks"] if r["street"] == street and r.get("road") == "main" and r.get("classcode") == "4"]
            low = min(r["daily"] for r in rows if r["kind"] == "measured")
            mod = [r for r in rows if r["kind"] == "modelled"]
            self.assertGreater(len(mod), 30, street)
            for r in mod:
                self.assertGreaterEqual(r["daily"], share * low, (r["cnn"], street, r["from"], r["to"]))

    def test_the_split_beats_either_rule_alone(self):
        h = self.S["main_streets"]["champ_vs_count"]["refit_since_2020"]["small_holdout"]
        self.assertLess(h["small"]["error_refit"], h["small"]["error_curve"])
        self.assertLess(h["other"]["error_curve"], h["other"]["error_refit"])
        self.assertLess(h["rule_error"], h["refit_everywhere_error"])
        self.assertLess(h["rule_error"], h["curve_everywhere_error"])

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
