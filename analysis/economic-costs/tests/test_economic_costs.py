#!/usr/bin/env python3
"""Tests that economic_costs.py gives the figures the white paper's Costs section publishes.

    python3 analysis/economic-costs/tests/test_economic_costs.py"""
import importlib.util
import json
import pathlib
import re
import unittest

HERE = pathlib.Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("economic_costs", HERE / "economic_costs.py")
E = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(E)


class Published(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.i = E.load()
        cls.r = E.results(cls.i)

    def millions(self, k):
        return round(self.r[k] / 1e6)

    def test_crashes(self):
        self.assertEqual(self.millions("ksi_collisions"), 847)
        self.assertEqual(self.millions("other_collisions"), 682)

    def test_driving(self):
        self.assertEqual(self.millions("driving"), 705)
        self.assertEqual({k: round(v / 1e6) for k, v in self.r["driving_by_cause"].items()},
                         {"congestion": 377, "climate": 290, "air": 33, "noise": 5})

    def test_total(self):
        self.assertEqual(round(self.r["total"] / 1e9, 1), 2.2)

    def test_health(self):
        self.assertEqual(round(self.r["deaths_avoided"]), 75)
        self.assertEqual(round(self.r["health"] / 1e9, 1), 1.0)

    def test_no_switch_no_deaths_avoided(self):
        self.assertEqual(E.results(dict(self.i, car_share_then=self.i["car_share_today"]))["deaths_avoided"], 0)

    def test_every_switched_trip_is_counted_once(self):
        self.assertAlmostEqual(sum(self.r["health_detail"]["trips"].values()), 0.13 * self.i["trips_a_weekday"])


class Inputs(unittest.TestCase):
    def test_each_names_its_source(self):
        for k, v in json.loads((HERE / "inputs.json").read_text(encoding="utf-8"))["inputs"].items():
            self.assertTrue(v["what"] and v["source"], k)
            self.assertTrue(v["url"].startswith("https://"), k)
            self.assertTrue(re.fullmatch(r"\d{4}-\d{2}-\d{2}", v["read"]), k)


class HealthRange(unittest.TestCase):
    """The page's range: about 75 fewer deaths a year (45 to 95), $0.6 to $1.3 billion."""

    @classmethod
    def setUpClass(cls):
        cls.i = E.load()
        cls.r = E.health_range(cls.i)

    def test_deaths(self):
        self.assertIn(round(self.r["deaths"]["p5"]), (44, 45, 46))
        self.assertIn(round(self.r["deaths"]["p95"]), (94, 95, 96))
        self.assertLess(self.r["deaths"]["p5"], self.r["deaths"]["p50"])
        self.assertLess(self.r["deaths"]["p50"], self.r["deaths"]["p95"])

    def test_dollars(self):
        self.assertEqual(round(self.r["dollars"]["p5"] / 1e9, 1), 0.6)
        self.assertEqual(round(self.r["dollars"]["p95"] / 1e9, 1), 1.3)

    def test_same_draws_every_run(self):
        self.assertEqual(E.health_range(self.i), self.r)

    def test_central_case_unchanged(self):
        r = E.results(self.i)
        self.assertEqual(round(r["deaths_avoided"]), 75)
        self.assertEqual(round(r["health"] / 1e9, 1), 1.0)

    def test_every_input_at_one_end(self):
        low, high = E.health_corners(self.i)
        self.assertEqual(round(low), 11)
        self.assertEqual(round(high), 149)

    def test_each_range_holds_its_central_value(self):
        for k, v in json.loads((HERE / "inputs.json").read_text(encoding="utf-8"))["inputs"].items():
            if "low" in v or "high" in v:
                self.assertIn(k, E.UNCERTAIN, k)
                self.assertTrue(v["low"] <= v["value"] <= v["high"], k)
                self.assertTrue(v["range_source"], k)
        self.assertEqual(len(E.UNCERTAIN), len(E.ranges()))


if __name__ == "__main__":
    unittest.main()
