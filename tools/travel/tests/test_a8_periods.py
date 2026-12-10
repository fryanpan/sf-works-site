#!/usr/bin/env python3
"""The 2026-12-09 Fable review, fix 1: the Google check (convenience-map-a8-check.py) scores each period against that
period's own page data and drive, at the map's four hours, with no 2 am "night" sample.

    python3 tools/travel/tests/test_a8_periods.py
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import json  # noqa: E402
import tempfile  # noqa: E402
import unittest  # noqa: E402

from lib import paths  # noqa: E402

A8 = paths.load("convenience-map-a8-check.py", "a8_check")
KINDS = [["grocery"], ["library"]]


def page(minutes, kinds=False):
    """A page-data stub: one block, grocery and library rows with Muni (column 1) at `minutes`; only data.json carries
    the trip types (kinds), as in write_html()'s period files."""
    d = {"rows": [[[10, minutes, 30, 31, 12, 13], None]]}
    if kinds:
        d["kinds"] = KINDS
    return d


def site(tmp):
    d = pathlib.Path(tmp) / "site/data/convenience-map"
    d.mkdir(parents=True)
    (d / "data.json").write_text(json.dumps(page(20, kinds=True)))
    for per, m in (("md", 22), ("pm", 24), ("ev", 26)):
        (d / ("data-%s.js" % per)).write_text("window.__cmPeriod=window.__cmPeriod||{};window.__cmPeriod[%s]=%s;\n"
                                               % (json.dumps(per), json.dumps(page(m))))
    return tmp


class Periods(unittest.TestCase):
    def test_the_maps_four_hours(self):
        self.assertEqual(A8.PERIODS, {"am": 8, "noon": 12, "pm": 17, "ev": 20})
        self.assertNotIn("drive-night", A8.JOBS)
        self.assertIn("drive-ev", A8.JOBS)
        self.assertEqual(A8.MAP_PERIOD, {"am": "am", "noon": "md", "pm": "pm", "ev": "ev"})


class OwnDataPerPeriod(unittest.TestCase):
    def test_reads_each_periods_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            s = site(tmp)
            self.assertEqual(A8.load_period("am", s)["rows"][0][0][1], 20)
            self.assertEqual(A8.load_period("noon", s)["rows"][0][0][1], 22)
            self.assertEqual(A8.load_period("ev", s)["rows"][0][0][1], 26)

    def test_transit_by_period(self):
        pairs = [{"kind": "grocery", "block": 0, "ours": {}},
                 {"kind": "library", "block": 0, "ours": {}},
                 {"kind": "work", "block": 0, "ours": {"transit": 40}}]
        with tempfile.TemporaryDirectory() as tmp:
            A8.period_transit(pairs, site(tmp))
        self.assertEqual(pairs[0]["ours"]["transit_by"], {"am": 20, "noon": 22, "pm": 24, "ev": 26})
        self.assertEqual(pairs[1]["ours"]["transit_by"], {"am": None, "noon": None, "pm": None, "ev": None})
        # a work trip's Muni is the AM peak's route file, so it is scored in the AM peak only
        self.assertEqual(pairs[2]["ours"]["transit_by"], {"am": 40, "noon": None, "pm": None, "ev": None})

    def test_scored_against_own_period(self):
        p = {"ours": {"car": 9.0, "car_by": {"am": 9.0, "noon": 7.5}, "transit": 20}}
        self.assertEqual(A8.ours_for(p, "car", "noon"), 7.5)
        self.assertEqual(A8.ours_for(p, "transit", "am"), 20)
        # no per-period figure: never the AM figure stood in for another period
        self.assertIsNone(A8.ours_for(p, "transit", "pm"))


if __name__ == "__main__":
    unittest.main()
