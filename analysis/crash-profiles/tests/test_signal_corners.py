#!/usr/bin/env python3
"""Tests for calm-inputs.py's signal corners (signal_corners(): a DataSF ybh5-27n2 row goes to the corner its point is
at, not only the one its cnn names), on made-up rows, and on the held calm-inputs.json at two corners the cnn alone
missed (QA, 2026-12-04): Cook and Geary, whose row carries 2692400 for node 26924000, and Gough, Haight and Market,
a split intersection whose row names one of its two corners.

    python3 analysis/crash-profiles/tests/test_signal_corners.py
Standard library only."""
import importlib.util
import json
import os
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
_spec = importlib.util.spec_from_file_location("calm_inputs", os.path.join(os.path.dirname(HERE), "calm-inputs.py"))
CI = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(CI)

# three corners on a line of longitude: 0 and 1 about 60 ft apart (a split intersection), 2 about 600 ft north
DEG_FT = 1 / 364000.0
N_XY = {0: (-122.42, 37.77), 1: (-122.42, 37.77 + 60 * DEG_FT), 2: (-122.42, 37.77 + 660 * DEG_FT)}
N_CNN = {0: "100", 1: "101", 2: "102"}


def row(cnn, lon, lat, typ="SIGNAL", street2="X ST"):
    return {"cnn": cnn, "type": typ, "street1": "A ST", "street2": street2,
            "shape": {"type": "Point", "coordinates": [lon, lat]}}


class SignalCorners(unittest.TestCase):
    def test_wrong_cnn_placed_by_point(self):   # Cook and Geary: a cnn that is no node
        got, tally = CI.signal_corners([row("10", -122.42, 37.77 + 655 * DEG_FT)], N_CNN, N_XY)
        self.assertEqual(got, [2])
        self.assertEqual(tally, {"by_point": 1})

    def test_split_intersection_keeps_both(self):   # Gough and Market: the row names the neighbouring corner
        got, _ = CI.signal_corners([row("100", -122.42, 37.77 + 55 * DEG_FT)], N_CNN, N_XY)
        self.assertEqual(got, [0, 1])

    def test_far_cnn_not_kept(self):   # a cnn 600 ft from the signal is a typo, not the corner
        got, _ = CI.signal_corners([row("102", -122.42, 37.77 + 5 * DEG_FT)], N_CNN, N_XY)
        self.assertEqual(got, [0])

    def test_complex_keeps_named_corner(self):   # 12th St, Market and Franklin: the cnn's corner 170 ft off, same street
        xy = dict(N_XY, **{}); xy[3] = (-122.42, 37.77 + 170 * DEG_FT)
        cn = dict(N_CNN); cn[3] = "103"
        r = row("103", -122.42, 37.77 + 5 * DEG_FT)   # streets A ST and X ST
        self.assertEqual(CI.signal_corners([r], cn, xy, n_names={3: {"A ST", "B ST"}})[0], [0, 3])
        self.assertEqual(CI.signal_corners([r], cn, xy, n_names={3: {"B ST", "C ST"}})[0], [0])   # not its street
        self.assertTrue(CI.on_street({"DOLORES"}, {"DOLORES ST", "SAN JOSE AVE"}))
        self.assertTrue(CI.on_street({"3RD ST"}, {"03RD ST"}))

    def test_fallbacks(self):
        rows = [{"cnn": "101", "type": "SIGNAL"},                                   # no point: its cnn
                row("102", -122.42, 37.77, street2="MIDBLOCK"),                     # midblock: its cnn, not the point
                row("100", -122.40, 37.77),                                         # no corner near, cnn used
                row("999", -122.40, 37.77)]                                         # nothing: unplaced
        got, tally = CI.signal_corners(rows, N_CNN, N_XY)
        self.assertEqual(got, [0, 1, 2])
        self.assertEqual(tally, {"by_cnn": 2, "midblock": 1, "unplaced": 1})

    def test_pending_counted_only_when_osm_shows_it(self):
        rows = [row("10", -122.42, 37.77, typ="PENDING SIGNAL")]
        self.assertEqual(CI.signal_corners(rows, N_CNN, N_XY)[0], [])
        self.assertEqual(CI.signal_corners(rows, N_CNN, N_XY, built={"10"})[0], [0])
        self.assertEqual(CI.signal_corners([row("10", -122.42, 37.77, typ="RADAR SPEED SIGN")], N_CNN, N_XY,
                                           built={"10"})[0], [])


class ConfirmedCorners(unittest.TestCase):
    def test_wrong_corner_stops_the_run(self):   # a mistyped cnn must not signalize another corner
        rows = json.load(open(CI.CONFIRMED, encoding="utf-8"))["rows"]
        n_cnn = {i: r["cnn"] for i, r in enumerate(rows)}
        names = {i: set(r["streets"]) for i, r in enumerate(rows)}
        self.assertEqual(CI.confirmed_corners(n_cnn, names)[0], list(range(len(rows))))
        with self.assertRaises(SystemExit):
            CI.confirmed_corners(n_cnn, {**names, 0: {"OTHER ST"}})
        with self.assertRaises(SystemExit):
            CI.confirmed_corners({i: c for i, c in n_cnn.items() if i}, names)


class HeldInputs(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with open(os.path.join(ROOT, "site/data/street-roles/streets.json"), encoding="utf-8") as f:
            B = json.load(f)["blocks"]
        with open(os.path.join(ROOT, "data/extract/calm-inputs/calm-inputs.json"), encoding="utf-8") as f:
            cls.signal = set(json.load(f)["signal_nodes"])
        cls.names = {}
        for i, nm in enumerate(B["name"]):
            for n in (B["a"][i], B["b"][i]):
                cls.names.setdefault(n, set()).add(nm)

    def corners(self, *streets):
        return [n for n, s in self.names.items() if set(streets) <= s]

    def test_cook_and_geary(self):
        c = self.corners("COOK ST", "GEARY BLVD")
        self.assertEqual(len(c), 1)
        self.assertTrue(c[0] in self.signal, c)

    def test_gough_and_market(self):
        c = self.corners("GOUGH ST", "HAIGHT ST")   # the split intersection's two corners, one also on Market
        self.assertEqual(len(c), 2)
        self.assertTrue(any("MARKET ST" in self.names[n] for n in c))
        for n in c:
            self.assertTrue(n in self.signal, n)

    def test_signals_switched_on_since_the_city_list(self):
        """The city's list stops at May 2024, so Skyline and Great Highway graded as an all-way stop two years after
        Caltrans turned its signal on. Every corner confirmed-signals.json lists is a signal, at the corner it names,
        and says when and on whose word."""
        with open(CI.CONFIRMED, encoding="utf-8") as f:
            rows = json.load(f)["rows"]
        self.assertTrue({"GREAT HWY", "SKYLINE BLVD"} in [set(r["streets"]) for r in rows])
        for r in rows:
            c = self.corners(*r["streets"])
            self.assertEqual(len(c), 1, r["streets"])
            self.assertTrue(c[0] in self.signal, r["streets"])
            self.assertRegex(r["on"], r"^20\d\d-\d\d(-\d\d)?$")
            self.assertTrue(r["source"].startswith("https://www.sfmta.com/") and r["says"], r["streets"])


if __name__ == "__main__":
    unittest.main()
