#!/usr/bin/env python3
"""The comfort score's detour cap is 25% longer than the shortest route, with no fixed-feet alternative
(residents-travel.py detour_cap()). Bryan, 2026-12-07, and on 2026-12-14: "Yes, drop the 1,760 feet and rerun".

Checks: detour_cap() is 1.25x at short and long distances (a 1,000 ft trip may run 1,250 ft, not 2,760 ft); the
script has no DETOUR_FT; and the output file's params carry detour_pct 25 and no detour_ft (skipped when the file
is an LFS pointer).

    python3 tools/travel/tests/test_comfort_detour_cap.py
"""
import json
import pathlib
import sys
import unittest

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import paths  # noqa: E402

RT = paths.load("residents-travel.py")


class DetourCap(unittest.TestCase):
    def test_cap_is_25_percent_only(self):
        self.assertEqual(RT.DETOUR_PCT, 25)
        for d, want in ((1000, 1250), (2000, 2500), (8000, 10000)):
            self.assertAlmostEqual(float(RT.detour_cap(d)), want, places=6)

    def test_no_fixed_feet_allowance(self):
        self.assertFalse(hasattr(RT, "DETOUR_FT"))

    def test_output_params(self):
        f = ROOT / RT.OUT_REL
        head = f.read_bytes()[:64]
        if head.startswith(b"version https://git-lfs"):
            self.skipTest("output is an LFS pointer")
        params = json.loads(f.read_text())["params"]
        self.assertEqual(params["detour_pct"], 25)
        self.assertNotIn("detour_ft", params)


if __name__ == "__main__":
    unittest.main()
