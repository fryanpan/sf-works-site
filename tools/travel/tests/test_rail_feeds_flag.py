#!/usr/bin/env python3
"""The convenience map's --rail flag (tools/travel/convenience-map.py): which GTFS zips R5 routes on, what the outputs
record of them, the About sentence, and --rail-compare's check that adding a feed never lowers a block's share. Light:
made-up feeds and map files, no R5. The routing itself is tested on the VM (test_rail_routing_r5.py).

    python3 tools/travel/tests/test_rail_feeds_flag.py
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import argparse  # noqa: E402
import copy  # noqa: E402
import json  # noqa: E402
import tempfile  # noqa: E402
import unittest  # noqa: E402

from lib import paths  # noqa: E402

CM = paths.load("convenience-map.py")
RG = paths.load("rail-gtfs.py")
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from test_rail_gtfs import feed  # noqa: E402

DAY = json.loads((ROOT / "out/full-map/muni-stops.json").read_text())["feed"]["serviceDate"]


def ns(rail, d):
    return argparse.Namespace(gtfs="muni.zip", rail=rail, rail_dir=str(d))


class Flag(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.d = pathlib.Path(self.tmp.name)
        end = DAY.replace("-", "")
        for n in ("bart", "caltrain"):
            RG.clean(feed(self.d / ("%s-in.zip" % n), end=end), self.d / ("%s.zip" % n), RG.FEEDS[n]["prefix"])

    def tearDown(self):
        self.tmp.cleanup()

    def test_each_setting_routes_on_its_feeds(self):
        self.assertEqual(CM.feeds(ns("muni", self.d)), ["muni.zip"])
        self.assertEqual(CM.feeds(ns("bart", self.d)), ["muni.zip", str(self.d / "bart.zip")])
        self.assertEqual(CM.feeds(ns("both", self.d)), ["muni.zip", str(self.d / "bart.zip"), str(self.d / "caltrain.zip")])

    def test_the_published_map_rides_both_by_default(self):
        self.assertEqual(CM.RAIL_SETS[CM.RAIL_DEFAULT], ["bart", "caltrain"])

    def test_muni_only_records_nothing_new(self):
        self.assertEqual(CM.rail_params(ns("muni", self.d)), {})

    def test_rail_runs_record_each_feed(self):
        r = CM.rail_params(ns("both", self.d))["rail"]
        self.assertEqual(r["set"], "both")
        self.assertEqual(sorted(r["feeds"]), ["bart", "caltrain"])

    def test_a_feed_missing_the_service_date_stops_the_run(self):
        RG.clean(feed(self.d / "old.zip", end="20260901"), self.d / "bart.zip", "BART")
        with self.assertRaises(SystemExit):
            CM.feeds(ns("bart", self.d))

    def test_a_missing_feed_stops_the_run(self):
        (self.d / "caltrain.zip").unlink()
        with self.assertRaises(SystemExit):
            CM.feeds(ns("both", self.d))

    def test_about_says_rail_is_uncrowded_in_one_sentence(self):
        for rail, head in (("both", "BART and Caltrain"), ("bart", "BART")):
            w = CM.rail_words({"set": rail})
            s = ("<b>%s</b>: trips can ride %s too, on %s published timetable%s, and we don't add late running or "
                 "crowding to %s yet." % w)
            self.assertTrue(s.startswith("<b>%s</b>" % head))
            self.assertEqual(s.count("."), 1)


def mapfile(transit, best, work, head):
    """A two-block map.json with only what --rail-compare reads."""
    return {"geoid": ["b1", "b2"], "headline": {"grocery": head, "work": head},
            "tshare": {"1.5": {"grocery": [[t, 50, 40] if t is not None else None for t in transit]}},
            "cut2": {"work_share": work, "high_share": {"best": best, "transit": best}}}


class Compare(unittest.TestCase):
    def test_adding_a_feed_that_only_helps_passes(self):
        muni = mapfile([10, 0], [0.5, 0.2], [0.4, 0.1], 100)
        bart = mapfile([30, 0], [0.6, 0.2], [0.5, 0.1], 120)
        self.assertEqual(CM.rail_compare([("muni", muni), ("bart", bart)])["drops"], [])

    def test_adding_a_feed_that_lowers_a_block_fails(self):
        muni = mapfile([10, 0], [0.5, 0.2], [0.4, 0.1], 100)
        both = copy.deepcopy(muni)
        both["cut2"]["work_share"] = [0.4, 0.05]
        drops = CM.rail_compare([("muni", muni), ("both", both)])["drops"]
        self.assertEqual(drops, [["both", "b2", "work@2", 0.1, 0.05]])

    def test_a_lower_headline_fails(self):
        muni = mapfile([10, 0], [0.5, 0.2], [0.4, 0.1], 100)
        bart = mapfile([10, 0], [0.5, 0.2], [0.4, 0.1], 99)
        self.assertIn(["bart", "headline", "grocery", 100, 99], CM.rail_compare([("muni", muni), ("bart", bart)])["drops"])


if __name__ == "__main__":
    unittest.main()
