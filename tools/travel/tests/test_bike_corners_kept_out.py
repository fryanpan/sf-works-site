#!/usr/bin/env python3
"""The trial biking score at corners stays on the maps that show it: no model, convenience figure or other page reads it.

    python3 tools/travel/tests/test_bike_corners_kept_out.py

The layer is new and uncertain, so it may be drawn and nothing may be worked out from it. Every file in the repo that
names the scoring module (lib/bike_corners.py), its generator, its data file (site/data/comfort-map/bike-corners.json)
or its words (site/src/bike-corners.mjs) must be on ALLOWED. The convenience map and every script it loads are checked
by name too, so adding one of them to ALLOWED fails as well.

A script can also read the file without naming it, by listing the folder it's in. So every file that names the folder
site/data/comfort-map and lists folders must be on LISTS_FOLDER, with what it does with the listing.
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
    "site/src/pages/transportation-comfort-map-about.mjs",                          # its About page prints how many corners carry each mark
    "site/tests/map-contrast-test.mjs", "site/package.json",
    "pipeline/transportation-update.py", "pipeline/transportation-quality.py", "pipeline/scheduled-maps-test.py",   # the daily step
    "tools/travel/tests/test_bike_corners_places.py", "site/tests/bike-corners-browser-test.mjs",
}
FOLDER = re.compile(r"""data/comfort-map(?![\w-])|["']comfort-map["']""")
LISTING = re.compile(r"\b(?:r?glob|iglob|iterdir|listdir|scandir|os\.walk|readdir(?:Sync)?|opendir(?:Sync)?|expand|dataFiles)\s*\(")
TEST = re.compile(r"(^|/)tests/|-test\.")   # a test works nothing out for a page
LISTS_FOLDER = {
    "tools/travel/comfort-map.py",                          # writes the folder
    "site/src/pages/transportation-comfort-map.mjs",        # the Comfort Map's own page publishes its files
    "pipeline/transportation-update.py", "pipeline/transportation-quality.py", "pipeline/refresh-freshness.py",   # list other folders
}
# what the Convenience Map is made of; kept in step with test_convenience_no_walk_comfort.py
CONVENIENCE = re.compile(r"convenience|residents-travel|full-map|school-sim|corner_waits|lib/comfort\.py|lib/calm\.py")


def readers():
    out = subprocess.run(["git", "grep", "--untracked", "-l", "-I", "-E", NAMES, "--", ":!data/*"],
                         cwd=ROOT, capture_output=True, text=True)
    assert out.returncode in (0, 1), out.stderr
    return set(out.stdout.split())


def lists_folder(text):
    """The text names the Comfort Map's data folder and lists folders."""
    return bool(FOLDER.search(text) and LISTING.search(text))


def folder_listers():
    out = subprocess.run(["git", "ls-files", "--cached", "--others", "--exclude-standard", "--", "*.py", "*.mjs", "*.js", "*.sh", "*.ts"],
                         cwd=ROOT, capture_output=True, text=True, check=True).stdout.split("\n")
    return {f for f in out if f and not TEST.search(f) and (ROOT / f).is_file() and lists_folder((ROOT / f).read_text(encoding="utf-8", errors="ignore"))}


class KeptOut(unittest.TestCase):
    def test_no_script_reads_it_by_listing_the_folder(self):
        self.assertEqual(sorted(folder_listers() - set(LISTS_FOLDER)), [], "these list site/data/comfort-map, which holds the trial layer")

    def test_a_folder_reader_is_caught(self):
        for s in ('for f in (ROOT / "site/data/comfort-map").glob("*.json"): total += 1', 'fs.readdirSync(path.join(DATA, "comfort-map"))',
                  'glob.glob("site/data/comfort-map/*.json")'):
            self.assertTrue(lists_folder(s), s)
        self.assertFalse(lists_folder('read("site/data/comfort-map/blocks.json")'))

    def test_nothing_convenience_lists_the_folder(self):
        self.assertEqual([p for p in LISTS_FOLDER if CONVENIENCE.search(p)], [])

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
