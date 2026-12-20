#!/usr/bin/env python3
"""The trial biking score at corners stays on the maps that show it: no model, convenience figure or other page reads it.

    python3 tools/travel/tests/test_bike_corners_kept_out.py

The layer is new and uncertain, so it may be drawn and nothing may be worked out from it. Every file in the repo that
names the scoring module (lib/bike_corners.py), its generator, its data file (site/data/comfort-map/bike-corners.json)
or its words (site/src/bike-corners.mjs) must be on ALLOWED. The convenience map and every script it loads are checked
by name too, so adding one of them to ALLOWED fails as well.
"""
import pathlib
import re
import subprocess
import unittest

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
NAMES = "bike[-_]corners|bikeCorners|BIKE_CORNERS|test_bike_corners"
ALLOWED = {
    "lib/bike_corners.py", "lib/tests/test_bike_corners.py",                       # the scoring
    "tools/travel/bike-corners.py", "tools/travel/tests/test_bike_corners_kept_out.py",
    "site/src/bike-corners.mjs", "site/tests/bike-corners-test.mjs",               # the words and marks
    "tools/travel/comfort-map.html", "site/data/comfort-map/page.html",            # the Comfort Map, the one page that draws it
    "tools/travel/comfort-map.py", "site/src/pages/transportation-comfort-map.mjs",
    "site/tests/map-contrast-test.mjs", "site/package.json",
}
# what the Convenience Map is made of; kept in step with test_convenience_no_walk_comfort.py
CONVENIENCE = re.compile(r"convenience|residents-travel|full-map|school-sim|corner_waits|lib/comfort\.py|lib/calm\.py")


def readers():
    out = subprocess.run(["git", "grep", "--untracked", "-l", "-I", "-E", NAMES, "--", ":!data/*"],
                         cwd=ROOT, capture_output=True, text=True)
    assert out.returncode in (0, 1), out.stderr
    return set(out.stdout.split())


class KeptOut(unittest.TestCase):
    def test_only_the_maps_that_draw_it_name_it(self):
        self.assertEqual(sorted(readers() - ALLOWED), [], "these files read the trial corner layer")

    def test_search_works(self):
        # the search must find the files we know read it, or an empty answer means nothing
        self.assertLessEqual({"tools/travel/bike-corners.py", "tools/travel/comfort-map.html"}, readers())

    def test_nothing_convenience_is_allowed(self):
        self.assertEqual([p for p in sorted(ALLOWED) if CONVENIENCE.search(p)], [])

    def test_convenience_page_reads_only_blocks(self):
        # the Convenience Map's page takes block scores from the Comfort Map's folder and nothing else
        src = (ROOT / "site/src/pages/transportation-convenience-map.mjs").read_text(encoding="utf-8")
        named = set(re.findall(r'"comfort-map",\s*"([^"]+)"', src)) | set(re.findall(r"comfort-map/([\w./-]+\.json)", src))
        self.assertLessEqual(named, {"blocks.json"})


if __name__ == "__main__":
    unittest.main()
