#!/usr/bin/env python3
"""Tests that every time of day label a map shows names the hours its figures are computed over.

    python3 lib/tests/test_period_labels.py

Bryan, 2026-12-05, on the comfort map's When picker: "For when can you show time range in parentheses after each option
(4PM-7PM) or whatever". The labels come from lib/traffic_periods.py label() and trip_label(), built from the same hours
the traffic factors use (WEEKDAY, WEEKEND_WINDOWS, TRIP_HOURS), so a changed hour changes its label. These tests check
the formatter, and that the published comfort and convenience map data carry those labels for those hours. The comfort
map's picker turns "Weekday AM peak, 6 to 9 am" into "Weekday AM peak (6 to 9 am)"; site/tests/map-pages-browser-test.mjs
checks that in a browser. No network.
"""
import json
import pathlib
import sys
import unittest

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT / "lib"))
import traffic_periods as tp  # noqa: E402


class Formatter(unittest.TestCase):
    def test_hours(self):
        self.assertEqual(tp.fmt_hours(6, 9), "6 to 9 am")
        self.assertEqual(tp.fmt_hours(9, 15.5), "9 am to 3:30 pm")
        self.assertEqual(tp.fmt_hours(15.5, 18.5), "3:30 to 6:30 pm")
        self.assertEqual(tp.fmt_hours(22, 30), "10 pm to 6 am")
        self.assertEqual(tp.fmt_hours(12, 13), "noon to 1 pm")
        self.assertEqual(tp.fmt_hours(18, 24), "6 pm to midnight")


class ComfortMap(unittest.TestCase):
    """site/data/comfort-map/meta.json, which the published page reads."""

    def setUp(self):
        self.meta = json.loads((ROOT / "site/data/comfort-map/meta.json").read_text(encoding="utf-8"))
        self.periods = {p["id"]: p for p in self.meta["periods"]}

    def test_every_label_names_its_own_hours(self):
        for p in self.meta["periods"]:
            name = p["label"].split(", ")[0]
            self.assertEqual(p["label"], tp.label(name, p["hours"]), p["id"])

    def test_weekday_hours_are_the_factor_hours(self):
        for pid, name, _day, hours, _speed in tp.WEEKDAY:
            self.assertEqual(self.periods[pid]["hours"], list(hours), pid)
            self.assertEqual(self.periods[pid]["label"], tp.label(name, hours), pid)

    def test_weekend_hours_are_the_windows_scored(self):
        day_w, night_w = tp.WEEKEND_WINDOWS
        self.assertEqual(self.periods["wd"]["hours"], list(day_w))
        self.assertEqual(self.periods["wn"]["hours"], list(night_w))


class ConvenienceMap(unittest.TestCase):
    """The convenience map's picker: each period's name and the hour its trips depart in."""

    def test_page_labels(self):
        d = json.loads((ROOT / "site/data/convenience-map/data.json").read_text(encoding="utf-8"))
        # the map now shows the AM peak only (its time-of-day picker was dropped once the other periods moved every
        # citywide share by about a point at most); a page that carries periods again names each one the same way
        for pid, lab in d.get("periods") or []:
            self.assertEqual(lab, tp.trip_label(pid), pid)
        self.assertEqual(tp.trip_label("pm"), "Weekday PM peak (5 to 6 pm)")


if __name__ == "__main__":
    unittest.main()
