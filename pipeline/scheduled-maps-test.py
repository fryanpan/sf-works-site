#!/usr/bin/env python3
"""Tests that the Comfort Map, the Convenience Map and the crowded-commutes figures are held to an update interval.

    python3 pipeline/scheduled-maps-test.py

The rule (pipeline/README.md, update intervals): a page whose data updates names its interval in its pipeline step,
the scheduled run on the VM runs that step, and pipeline/refresh-freshness.py fails when the page's "Data updated" date
is older than the interval allows. The Comfort Map was rebuilt by hand and its page said so; the Convenience Map's date
was checked by nothing. These cases fail without the comfort-map step and the two PUBLISHED rows.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import datetime as dt
import json
import os
import tempfile
import unittest

TU = paths.load("transportation-update.py")
F = paths.load("refresh-freshness.py")
WEEK = 7


class Steps(unittest.TestCase):
    def test_comfort_map_is_a_scheduled_step(self):
        names = [s[0] for s in TU.STEPS]
        self.assertIn("comfort-map", names)
        step = TU.STEPS[names.index("comfort-map")]
        self.assertIn("--site", step[2], "the step writes the site's copy, site/data/comfort-map/")
        days = TU.interval_days("comfort-map")
        self.assertIsNotNone(days, "comfort-map is MANUAL, so the scheduled run leaves it out")
        self.assertLessEqual(days, WEEK)
        self.assertIn("comfort-map", TU.QUALITY.SPECS, "the step has quality checks")
        self.assertIn("comfort-map", TU.LEAF, "a failed rebuild keeps the last map and stops nothing else")

    def test_comfort_map_runs_after_what_it_reads(self):
        names = [s[0] for s in TU.STEPS]
        for up in TU.AFTER["comfort-map"]:
            self.assertLess(names.index(up), names.index("comfort-map"), "%s runs before comfort-map" % up)

    def test_crowded_commutes_is_daily(self):
        self.assertEqual(TU.interval_days("muni-crowded-commutes"), 1)


def published(rel):
    rows = [p for p in F.PUBLISHED if p[0] == rel]
    return rows[0] if rows else None


class Freshness(unittest.TestCase):
    PAGES = {
        "site/data/comfort-map/meta.json": "comfort-map",
        "site/data/convenience-map/data.json": None,
        "site/data/muni-crowded-commutes.json": "muni-crowded-commutes",
    }

    def test_each_map_is_held_to_a_week_at_most(self):
        for rel, step in self.PAGES.items():
            row = published(rel)
            self.assertIsNotNone(row, "%s is not in refresh-freshness.py PUBLISHED" % rel)
            self.assertIsNotNone(row[1], rel)
            self.assertLessEqual(row[1], WEEK, rel)
            if step:
                self.assertEqual(row[5], step, rel)

    def fixture(self, comfort_updated, telraam_last, transit_read):
        root = tempfile.mkdtemp()
        files = {
            "site/data/comfort-map/meta.json": {"data_updated": comfort_updated, "tod": {"telraam_last": telraam_last}},
            "site/data/convenience-map/data.json": {"updated": {"transit_read": transit_read, "service": "2027-01-13"}},
        }
        for rel, d in files.items():
            os.makedirs(os.path.dirname(os.path.join(root, rel)), exist_ok=True)
            json.dump(d, open(os.path.join(root, rel), "w"))
        return root

    def stale_of(self, root, now):
        rows = [p for p in F.PUBLISHED if p[0] in ("site/data/comfort-map/meta.json", "site/data/convenience-map/data.json")]
        return F.published_stale(now, root=root, rows=rows)

    def test_current_maps_pass(self):
        now = dt.datetime(2026, 12, 16, 15)
        self.assertEqual(self.stale_of(self.fixture("2026-12-14", "2026-12-07", "2026-12-15"), now), [])

    def test_old_maps_fail(self):
        now = dt.datetime(2026, 12, 16, 15)
        bad = self.stale_of(self.fixture("2026-11-27", "2026-11-17", "2026-11-15"), now)
        self.assertEqual(sorted({b[0] for b in bad}), ["site/data/comfort-map/meta.json", "site/data/convenience-map/data.json"])

    def test_a_missing_file_fails(self):
        bad = F.published_stale(dt.datetime(2026, 12, 16), root=tempfile.mkdtemp(), rows=[published("site/data/comfort-map/meta.json")])
        self.assertEqual(len(bad), 1)
        self.assertIn("unreadable", bad[0][1])


D = paths.load("check-dates-forward.py")


class DatesForward(unittest.TestCase):
    """A change that carries a map's older data back onto main fails (pipeline/check-dates-forward.py)."""
    ROW = "site/data/muni-crowded-commutes.json"

    def run_with(self, base_read, head_read):
        root = tempfile.mkdtemp()
        os.makedirs(os.path.join(root, "site/data"))
        json.dump({"read": head_read}, open(os.path.join(root, self.ROW), "w"))
        rows = [published(self.ROW)]
        return D.went_back(rows, "main", root=root, read_base=lambda base, rel: json.dumps({"read": base_read}).encode())

    def test_older_data_fails(self):
        self.assertEqual(self.run_with("2026-12-15", "2026-12-07"), [(self.ROW, "2026-12-15", "2026-12-07")])

    def test_same_or_newer_passes(self):
        self.assertEqual(self.run_with("2026-12-15", "2026-12-15"), [])
        self.assertEqual(self.run_with("2026-12-15", "2026-12-16"), [])


if __name__ == "__main__":
    unittest.main()
