#!/usr/bin/env python3
"""Tests that the traffic factors How Residents Travel scores its trips on are in the repo, for the right time of day
and the right blocks.

    python3 lib/tests/test_period_factors.py

tools/travel/residents-travel.py calls lib/comfort.py load(period=TRIP_PERIOD), which reads
data/extract/traffic-periods/factors.json. tools/travel/comfort-map.py writes that file, and the scheduled refresh
does not run it, so the file must be tracked: a fresh checkout without it fails the residents-travel step
(FileNotFoundError). Reads streets.json (Git LFS) and the factors file; no network.
"""
import json
import pathlib
import re
import subprocess
import sys
import unittest

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT / "lib"))
import comfort  # noqa: E402
import traffic_periods  # noqa: E402


def trip_period():
    """residents-travel.py's TRIP_PERIOD, read from its source (importing it loads the whole trip model)."""
    src = (ROOT / "tools" / "travel" / "residents-travel.py").read_text(encoding="utf-8")
    return re.search(r'^TRIP_PERIOD = "([a-z]+)"', src, re.M).group(1)


class PeriodFactors(unittest.TestCase):
    def test_trip_period_reads_the_tracked_default_file(self):
        period = trip_period()
        self.assertEqual(period, traffic_periods.DEFAULT)
        path = comfort.period_factors_path(period)
        self.assertEqual(pathlib.Path(path), ROOT / "data" / "extract" / "traffic-periods" / "factors.json")
        rel = str(pathlib.Path(path).relative_to(ROOT))
        tracked = subprocess.run(["git", "ls-files", "--error-unmatch", rel], cwd=ROOT, capture_output=True)
        self.assertEqual(tracked.returncode, 0, "%s is not tracked; the refresh cannot build it" % rel)

    def test_factors_match_streets_blocks(self):
        B = json.load(open(comfort.STREETS, encoding="utf-8"))["blocks"]
        f, g = comfort.period_factors(B, trip_period())   # raises on a wrong period or block list
        self.assertEqual(len(f), len(B["cnn"]))
        self.assertEqual(len(g), len(B["cnn"]))
        self.assertTrue(all(x >= 0 for x in f) and all(x > 0 for x in g))


if __name__ == "__main__":
    unittest.main()
