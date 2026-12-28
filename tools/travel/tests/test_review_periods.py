#!/usr/bin/env python3
"""The 2026-12-09 Fable review of the four-period rerun, fixes 2, 4 and 5:

  * High school is timed at the 8 AM bell in every period (high_inputs()), and the About text says so.
  * The About text says Muni's R5 walk legs have no corner waits, says the car drives each period's SF-CHAMP speeds
    (not "the car keeps its morning drive times") and that only the AM peak's drive times are checked against Google.
  * map.json's 2x block carries no work share (work is never counted at 2x), and the About text names BART's
    calendar carried to the day we route on.
  * Fix 3: an itinerary's record keeps the departure minutes R5's search listed (itin_meta()), and the About text's
    check of the one-search timing is the 300-pair one, stratified by period.

    python3 tools/travel/tests/test_review_periods.py
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import json  # noqa: E402
import tempfile  # noqa: E402
import unittest  # noqa: E402

from lib import paths  # noqa: E402

CM = paths.load("convenience-map.py")
SRC = (ROOT / "tools/travel/convenience-map.py").read_text()


def am_dir(tmp, geoid):
    d = pathlib.Path(tmp)
    for name, obj in (("high.json", {"geoid": geoid, "minutes": {"walk": [[30.0]]}, "tag": "am"}),
                      ("transit-only.json", {"geoid": geoid, "high": [[25.0]], "tag": "am"}),
                      ("muni-adjust.json", {"high": [[[1.0, 0.5, 0.2]]], "tag": "am"}),
                      ("muni-walk.json", {"high": {}, "levels": {"high": {}}, "tag": "am"})):
        (d / name).write_text(json.dumps(obj))
    return d


class HighSchoolAtTheBell(unittest.TestCase):
    def test_the_am_peak_scores_its_own_trips(self):
        own = ("hm", "to", "madj", "mw")
        self.assertIs(CM.high_inputs("am", own, ["b1"]), own)

    def test_another_period_takes_the_am_peaks_trips(self):
        with tempfile.TemporaryDirectory() as t:
            got = CM.high_inputs("md", ({"tag": "md"}, {"tag": "md"}, {"tag": "md"}, {"tag": "md"}), ["b1"], am_dir(t, ["b1"]))
            self.assertEqual([x["tag"] for x in got], ["am"] * 4)

    def test_on_the_schedule_no_waits_file_is_read(self):
        with tempfile.TemporaryDirectory() as t:
            got = CM.high_inputs("ev", ({}, {}, None, {}), ["b1"], am_dir(t, ["b1"]))
            self.assertIsNone(got[2])

    def test_am_files_for_other_blocks_fail(self):
        with tempfile.TemporaryDirectory() as t:
            with self.assertRaises(SystemExit):
                CM.high_inputs("pm", ({}, {}, {}, {}), ["b1", "b2"], am_dir(t, ["b1"]))

    def test_the_build_reads_high_school_from_high_inputs(self):
        self.assertIn('HHM, HTO, HMADJ, HMW = high_inputs(TRIP_PERIOD, (HM, TO, MADJ, MW), R["geoid"])', SRC)
        self.assertIn('tpair(HTO["high"][bi][j], HMADJ and HMADJ["high"][bi][j])', SRC)
        self.assertNotIn('tpair(TO["high"][bi][j]', SRC)

    def test_about_says_so(self):
        self.assertIn("High school trips keep the 8 am bell's trip in every", SRC)


class AboutText(unittest.TestCase):
    def test_muni_walk_legs_have_no_corner_waits(self):
        self.assertIn("but R5 times them itself, with no waits at corners, unlike the page's walks", SRC)

    def test_car_is_each_periods_speeds_checked_only_in_the_am(self):
        self.assertNotIn("The car keeps its morning drive times", SRC)
        self.assertNotIn("The car keeps its 8 AM fit", SRC)
        self.assertIn("The car drives at SF-CHAMP's congested speeds for that period; only the", SRC)
        self.assertIn("AM peak's drive times are checked against Google.", SRC)

    def test_bart_calendar_carried(self):
        rail = {"set": "both", "feeds": {"bart": {"carried": ["20270110", "20270113"]}, "caltrain": {"carried": None}}}
        s = CM.rail_carried(rail, "2027-01-13T08:00:00")
        self.assertIn("BART's published calendar ends on January 10, 2027", s)
        self.assertIn("Wednesday, January 13, 2027", s)
        self.assertNotIn("Caltrain", s)
        self.assertEqual(CM.rail_carried({"set": "both", "feeds": {}}, "2027-01-13T08:00:00"), "")


class NoWorkShareAtTwiceTheCar(unittest.TestCase):
    def test_the_build_leaves_work_out_of_the_2x_block(self):
        self.assertIn("**({} if a == ALT_CUT else {", SRC)

    def test_rail_compare_reads_a_map_with_no_2x_work(self):
        m = {"geoid": ["b1"], "headline": {"grocery": 1}, "tshare": {"1.5": {"grocery": [[1, 2, 3]]}},
             "cut2": {"high_share": {"best": [0.5], "transit": [0.1]}},
             "cut1.1": {"work_share": [0.3], "high_share": {"best": [0.4], "transit": [0.1]}}}
        s = CM.rail_series(m)
        self.assertNotIn("work@2", s)
        self.assertIn("work@1.1", s)

    def test_built_map_has_no_2x_work_share(self):
        m = ROOT / "out/convenience-map/map.json"
        if m.exists() and m.stat().st_size > 1000:   # not an LFS pointer
            d = json.loads(m.read_text())
            self.assertNotIn("work_commuter_share", d["cut2"])
            self.assertNotIn("work_share", d["cut2"])
            self.assertIn("work_commuter_share", d["cut1.1"])


class ListedMinutes(unittest.TestCase):
    def test_listed_kept(self):
        m = {"sched": 12.34, "ewt": 13.0, "crowd": 13.5, "ukdft": 13.2, "cov": {"x": 1}, "listed": [12, 480, 538]}
        self.assertEqual(CM.itin_meta(m, adj=True), {"min": 12.3, "cov": {"x": 1}, "adj": [0.66, 0.5, 0.2, 0.0],
                                                     "listed": [12, 480, 538]})
        self.assertEqual(CM.itin_meta(m, adj=False), {"min": 12.3, "listed": [12, 480, 538]})
        self.assertEqual(CM.itin_meta(None, adj=True), {})
        # timed arrival (lib/timed_wait.py): the excess wait counts from the timed trip, the timing fourth
        m["timed"] = 10.34
        self.assertEqual(CM.itin_meta(m, adj=True)["adj"], [2.66, 0.5, 0.2, -2.0])

    def test_about_names_the_300_pair_check(self):
        self.assertIn("On 300 sampled trips (75 in each period", SRC)
        self.assertNotIn("On 30 sampled trips", SRC)


if __name__ == "__main__":
    unittest.main()
