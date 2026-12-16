#!/usr/bin/env python3
"""Tests that the Comfort Map can be rebuilt daily: its "Data updated" date follows its sources, and a rebuild on a
newer main with the same scoring code writes the same meta.json (tools/travel/comfort-map.py data_updated(), commit()).

    python3 tools/travel/tests/test_comfort_map_refresh.py

The date was the newer of the Street Roles calm figures' read and the Telraam counts' last day, so new injury data
never moved it. The commit was the checkout's HEAD, which the daily refresh moves every day, so every rebuild would
have rewritten meta.json with nothing else changed.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import subprocess  # noqa: E402
import unittest  # noqa: E402

from lib import paths  # noqa: E402

CM = paths.load("comfort-map.py")
META = {"data_read": "2026-11-27", "hin_read": "2026-11-10", "bci_read": "2026-10-04"}


class DataUpdated(unittest.TestCase):
    def test_injury_query_moves_the_date(self):
        light = {"sources": {"nwes-mmgh": "[DataSF nwes-mmgh — queried 2026-12-11]", "8gtc-pjc6": "[DataSF 8gtc-pjc6 — queried 2026-12-09]"}}
        self.assertEqual(CM.data_updated(META, "2026-12-07", light), "2026-12-11")

    def test_telraam_moves_the_date(self):
        self.assertEqual(CM.data_updated(META, "2026-12-14", {"sources": {}}), "2026-12-14")

    def test_no_source_newer_keeps_the_calm_read(self):
        self.assertEqual(CM.data_updated(META, "2026-11-17", {}), "2026-11-27")


class Commit(unittest.TestCase):
    def test_commit_is_the_scoring_codes_not_head(self):
        if CM.os.environ.get("COMFORT_SOURCE_COMMIT"):
            self.skipTest("COMFORT_SOURCE_COMMIT is set")
        want = subprocess.run(["git", "-C", str(ROOT), "log", "-1", "--format=%h", "--", *CM.SCORE_CODE],
                              capture_output=True, text=True).stdout.strip()
        self.assertTrue(want, "no commit touches the scoring code")
        self.assertEqual(CM.commit().split(" ")[1], want)


if __name__ == "__main__":
    unittest.main()
