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
        self.assertEqual(round(self.r["deaths_avoided"]), 40)
        self.assertEqual(round(self.r["health"] / 1e6), 548)

    def test_no_switch_no_deaths_avoided(self):
        self.assertEqual(E.results(dict(self.i, car_share_then=self.i["car_share_today"]))["deaths_avoided"], 0)

    def test_every_switched_trip_is_counted_once(self):
        self.assertAlmostEqual(sum(self.r["health_detail"]["trips"].values()), 0.13 * self.i["trips_a_weekday"])

    def test_switched_trips_come_from_all_car_trips_in_proportion(self):
        """Only the inside-SF share of switched trips can be walked or biked; the rest cross the city line and take
        transit. The old allocation gave every switched trip the inside-SF distance mix, and fails this."""
        t = self.r["health_detail"]["trips"]
        switched = 0.13 * self.i["trips_a_weekday"]
        self.assertAlmostEqual(t["walk"] + t["bike"], switched * self.i["inside_sf_share"] * self.i["share_under_3_miles"], delta=1)
        self.assertGreater(t["transit"], switched * (1 - self.i["inside_sf_share"]))
        self.assertEqual(round(t["walk"], -3), 96_000)
        self.assertEqual(round(t["bike"], -3), 147_000)
        self.assertEqual(round(t["transit"], -3), 337_000)

    def test_overdose_deaths_leave_the_baseline(self):
        with_them = E.health(dict(self.i, overdoses_25_64=0, overdoses_65_74=0))["net"]
        self.assertEqual(round(with_them), 57)
        self.assertLess(self.r["deaths_avoided"], with_them)

    def test_new_crash_deaths_are_taken_off(self):
        h = self.r["health_detail"]
        self.assertEqual({k: round(v, 1) for k, v in h["new_crash_deaths"].items()}, {"walk": 1.2, "transit": 1.6, "bike": 1.9})
        # a bike trip today: 4 deaths in 3 years over 2.37% of trips, about 0.038 in a million
        trips = self.i["trips_a_weekday"] * self.i["weekdays_a_year"] * self.i["crash_years"]
        self.assertAlmostEqual(h["new_crash_deaths"]["bike"] / (h["trips"]["bike"] * self.i["weekdays_a_year"]) * 1e6, 0.038, places=3)
        # no new transit trips, no walking crash risk on the way to transit
        none = E.health(dict(self.i, car_share_then=self.i["car_share_today"]))
        self.assertEqual(none["new_crash_deaths"]["transit"], 0)
        self.assertAlmostEqual(h["net"], sum(h["deaths"].values()) - sum(h["new_crash_deaths"].values()))
        # a walk trip today: 62 deaths in 3 years over the walk trips (30.6%) and the walking on transit trips (14.4% at
        # 6 of a walk trip's 16 minutes), about 0.039 in a million
        self.assertAlmostEqual(h["new_crash_deaths"]["walk"] / (h["trips"]["walk"] * self.i["weekdays_a_year"]) * 1e6, 0.039, places=3)
        self.assertLess(h["new_crash_deaths"]["walk"] / (h["trips"]["walk"] * self.i["weekdays_a_year"]), self.i["walkers_killed"] / (self.i["walk_share_now"] * trips))

    def test_old_model_is_75(self):
        """With every switched trip from inside SF, all-cause deaths and no crash deaths, the model gives the old 75."""
        old = dict(self.i, inside_sf_share=1, overdoses_25_64=0, overdoses_65_74=0, walkers_killed=0, riders_killed=0)
        self.assertEqual(round(E.health(old)["net"]), 75)


class Inputs(unittest.TestCase):
    def test_each_names_its_source(self):
        for k, v in json.loads((HERE / "inputs.json").read_text(encoding="utf-8"))["inputs"].items():
            self.assertTrue(v["what"] and v["source"], k)
            self.assertTrue(v["url"].startswith("https://"), k)
            self.assertTrue(re.fullmatch(r"\d{4}-\d{2}-\d{2}", v["read"]), k)


class HealthRange(unittest.TestCase):
    """About 40 fewer deaths a year (16 to 52, median 33), $0.2 to $0.7 billion."""

    @classmethod
    def setUpClass(cls):
        cls.i = E.load()
        cls.r = E.health_range(cls.i)

    def test_deaths(self):
        self.assertEqual(round(self.r["deaths"]["p5"]), 16)
        self.assertEqual(round(self.r["deaths"]["p50"]), 33)
        self.assertEqual(round(self.r["deaths"]["p95"]), 52)
        self.assertLess(self.r["deaths"]["p5"], self.r["deaths"]["p50"])
        self.assertLess(self.r["deaths"]["p50"], self.r["deaths"]["p95"])

    def test_dollars(self):
        self.assertEqual(round(self.r["dollars"]["p5"] / 1e9, 1), 0.2)
        self.assertEqual(round(self.r["dollars"]["p95"] / 1e9, 1), 0.7)

    def test_same_draws_every_run(self):
        self.assertEqual(E.health_range(self.i), self.r)

    def test_central_case_unchanged(self):
        r = E.results(self.i)
        self.assertEqual(round(r["deaths_avoided"]), 40)
        self.assertEqual(round(r["health"] / 1e9, 1), 0.5)

    def test_every_input_at_one_end(self):
        low, high = E.health_corners(self.i)
        self.assertEqual(round(low), -1)
        self.assertEqual(round(high), 98)

    def test_each_range_holds_its_central_value(self):
        for k, v in json.loads((HERE / "inputs.json").read_text(encoding="utf-8"))["inputs"].items():
            if "low" in v or "high" in v:
                self.assertIn(k, E.UNCERTAIN, k)
                self.assertTrue(v["low"] <= v["value"] <= v["high"], k)
                self.assertTrue(v["range_source"], k)
        self.assertEqual(len(E.UNCERTAIN), len(E.ranges()))


if __name__ == "__main__":
    unittest.main()
