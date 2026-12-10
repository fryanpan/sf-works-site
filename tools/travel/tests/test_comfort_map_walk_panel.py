#!/usr/bin/env python3
"""Tests for the Comfort Map's walking panel rows and build stamp (tools/travel/comfort-map.py).

    python3 tools/travel/tests/test_comfort_map_walk_panel.py

Fable review of 2026-12-09: 27 panel rows showed a crossed street's traffic different from the traffic
its grade was read on (Carroll Ave at Bay Shore Blvd among them), because the row took the panel group's volume while
the grade came from the street's worst read (lib/walk_comfort.py, ONE SCORE PER STREET). And meta.json named the VM
checkout's commit with "(uncommitted changes)" in place of the commit the copied code came from.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "lib"))
sys.path.insert(0, str(ROOT / "lib" / "tests"))
import os  # noqa: E402
import unittest  # noqa: E402

from lib import paths  # noqa: E402
import test_comfort as TC  # noqa: E402
import walk_comfort as WC  # noqa: E402

CM = paths.load("comfort-map.py")


class PanelVolume(unittest.TestCase):
    def test_row_volume_is_the_grades(self):
        # B St's arm 2 faces a stop sign and carries 900 an hour, arm 3 doesn't and carries 30: the panel group (both
        # arms) has 900 by crossed_volume(), while the grade is read on whichever read sets the street's grade
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        net.stopped = {(2, 2)}
        net.vol[3] = 30.0
        c = net.crossing(0, 2, (2, 3))
        lanes, v, src = CM.graded_volume(c)
        self.assertEqual((lanes, v), (c["signal"]["lanes"], c["signal"]["vph"]))
        traffic = {x[0]: x[2] for x in c["terms"]["pts"]}["traffic"][0]
        self.assertEqual(round(v), traffic)
        self.assertEqual(src, "figure")
        # at a signal the read's own figures
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        net.signal.add(2)
        s = net.crossing(0, 2, (2, 3))
        self.assertEqual(CM.graded_volume(s)[:2], (s["lanes"], s["vph"]))
        # an ungraded crossing falls back to the group's volume
        self.assertIsNone(CM.graded_volume({"control": "stop", "grade": None}))


class YieldMark(unittest.TestCase):
    """Bryan, 2026-12-09: drivers yield at US field studies' rates ("Study rates are fine"), 45% at a plain marked
    crosswalk and 10% without one. The panel's crosswalk row reads the crossing's marking and rate from its cell
    (comfort-map.html yieldNote())."""

    def test_cell_carries_the_marking(self):
        net = WC.WalkCorners.attach(TC.toy(), markings={"legs": [[2, 2, 1], [3, 2, 1]], "continental_nodes": [],
                                                        "ntor_signal_nodes": []})
        net.stopped = set()
        cell = CM.crossing_cell(net.crossing(0, 2, (2, 3)))
        self.assertEqual(cell[3]["yield_mark"], "marked")
        self.assertEqual((cell[3]["yield_rate"], cell[3]["yield_kind"]), (0.45, "plain"))
        self.assertEqual(cell[3]["terms"]["wait_grade"], WC.gap_wait_grade(cell[2]))
        # a stopped street waits for no gap, so it names no yield marking (the toy's A St faces stop signs)
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        stop = CM.crossing_cell(net.crossing(2, 2, (0, 1)))
        self.assertEqual(stop[3]["corner_control"], "side_stop")
        self.assertNotIn("yield_mark", stop[3])
        self.assertNotIn("yield_rate", stop[3])


class Stamp(unittest.TestCase):
    def test_copied_code_names_its_commit(self):
        os.environ["COMFORT_SOURCE_COMMIT"] = "board-review abc1234"
        try:
            self.assertEqual(CM.commit(), "board-review abc1234")
        finally:
            del os.environ["COMFORT_SOURCE_COMMIT"]
        self.assertNotIn("abc1234", CM.commit())


if __name__ == "__main__":
    unittest.main()
