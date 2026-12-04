#!/usr/bin/env python3
"""Tests for market-street-result.py's crash-clustered range, on made-up crash lists; no crash table needed.

    python3 analysis/crash-profiles/tests/test_market_street_result.py"""
import importlib.util
import math
import os
import random
import statistics
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
_spec = importlib.util.spec_from_file_location("market_street_result", os.path.join(os.path.dirname(HERE), "market-street-result.py"))
M = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(M)


def width(r):
    return math.log(r["high"] / r["low"])


class ClusteredRange(unittest.TestCase):
    def test_one_person_a_crash_is_the_poisson_range(self):
        a, b, c, d = [1] * 120, [1] * 200, [1] * 2000, [1] * 1500
        r = M.ratio(a, b, c, d)
        se = math.sqrt(1 / 120 + 1 / 200 + 1 / 2000 + 1 / 1500)
        rr = (120 / 200) / (2000 / 1500)
        self.assertAlmostEqual(r["mid"], round(rr, 3))
        self.assertAlmostEqual(r["low"], round(rr * math.exp(-M.Z * se), 3))
        self.assertAlmostEqual(r["high"], round(rr * math.exp(M.Z * se), 3))

    def test_people_in_the_same_crashes_do_not_narrow_the_range(self):
        # every crash hurting two people: the same information as the crash count, so the same range, where a
        # Poisson range on the people counts would be narrower by a factor of the square root of two
        crashes = M.ratio([1] * 120, [1] * 200, [1] * 2000, [1] * 1500)
        pairs = M.ratio([2] * 120, [2] * 200, [2] * 2000, [2] * 1500)
        self.assertEqual(crashes, pairs)
        naive_se = math.sqrt(1 / 240 + 1 / 400 + 1 / 4000 + 1 / 3000)
        self.assertGreater(width(pairs), 2 * M.Z * naive_se * 1.3)

    def test_uneven_crash_sizes_widen_the_range(self):
        # the log variance of a compound Poisson total is (1 + CV^2) / n, CV the people per crash's coefficient of
        # variation: wider than a Poisson range on the people, and wider than one on the crashes once sizes vary
        rng = random.Random(1)
        cells = [[rng.choice((1, 1, 1, 2, 3)) for _ in range(n)] for n in (120, 200, 2000, 1500)]
        r = M.ratio(*cells)
        poisson_people = 2 * M.Z * math.sqrt(sum(1 / sum(c) for c in cells))
        poisson_crashes = 2 * M.Z * math.sqrt(sum(1 / len(c) for c in cells))
        clustered = 2 * M.Z * math.sqrt(sum((1 + statistics.pvariance(c) / statistics.fmean(c) ** 2) / len(c) for c in cells))
        self.assertGreater(width(r), poisson_people)
        self.assertGreater(width(r), poisson_crashes)
        self.assertAlmostEqual(width(r), clustered, places=2)

    def test_mid_is_the_centre_estimate(self):
        r = M.ratio([1, 2, 3] * 40, [1, 1, 2] * 70, [1, 2] * 1000, [1] * 1500)
        rr = (240 / 280) / (3000 / 1500)
        self.assertAlmostEqual(r["mid"], round(rr, 3))
        self.assertAlmostEqual(math.log(r["mid"]), (math.log(r["low"]) + math.log(r["high"])) / 2, places=2)

    def test_bootstrap_over_crashes_matches_the_formula(self):
        rng = random.Random(2)
        cells = [[rng.choice((1, 1, 1, 1, 2, 2, 3, 6)) for _ in range(n)] for n in (140, 160, 2100, 1300)]
        r, bs = M.ratio(*cells), M.bootstrap(*cells, reps=3000, seed=3)
        self.assertEqual(bs["draws"], 3000)
        self.assertLess(abs(math.log(bs["low"] / r["low"])), 0.04)
        self.assertLess(abs(math.log(bs["high"] / r["high"])), 0.04)

    def test_poisson_draws_have_the_right_mean_and_variance(self):
        rng = random.Random(4)
        for lam in (1, 7, 40, 2500):
            xs = [M.poisson(rng, lam) for _ in range(20000)]
            self.assertLess(abs(statistics.fmean(xs) - lam), 4 * math.sqrt(lam / 20000))
            self.assertLess(abs(statistics.variance(xs) / lam - 1), 0.05)

    def test_an_empty_cell_has_no_ratio(self):
        self.assertIsNone(M.ratio([], [1], [1], [1]))


if __name__ == "__main__":
    unittest.main()
