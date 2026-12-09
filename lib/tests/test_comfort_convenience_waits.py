#!/usr/bin/env python3
"""Comfort and convenience give a walker the same wait at the same corner (task t-dCAnEtrfMv8k).

    python3 lib/tests/test_comfort_convenience_waits.py

The convenience map times walks with lib/corner_waits.py's rule: a 65.7 s cycle from Bryan's six timings, SFMTA's
minimum WALK interval for the width crossed, walkers starting only in the WALK interval, and 5 s at a stop corner
whose crossed street carries 300 vehicles an hour or more. The Comfort Map's walking grade (lib/signal_comfort.py,
lib/walk_comfort.py) once took a 60 s cycle and a 7 s MUTCD walk of its own. Here, at sample corners of each kind
(signal, all-way stop, stop sign on the crossed street, none), the wait each walking crossing carries in the Comfort
Map equals the wait tools/travel/convenience-map.py's own corner rule gives, and at a signal the HCM's delay term is
fed that same wait. No data is fetched and numpy isn't needed.

Also the HCM 2010 grade edges: a signal score of exactly 2.00, 2.75, 3.50, 4.25 or 5.00 takes the better grade
(Exhibit 18-4: A is 2.00 or less), which three-decimal cuts got wrong by up to 0.002 points.
"""
import math
import pathlib
import sys
import unittest

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "lib"))
sys.path.insert(0, str(ROOT / "lib" / "tests"))

from lib import corner_waits as CW  # noqa: E402
from lib import paths  # noqa: E402
import signal_comfort as S  # noqa: E402
import test_comfort as TC  # noqa: E402
import walk_comfort as WC  # noqa: E402

CM = paths.load("convenience-map.py")
P = 2   # test_comfort.toy()'s corner: A St (blocks 0, 1; 2 lanes) crosses B St (blocks 2, 3; 4 lanes, 900 an hour)
A_ST, B_ST = (0, 1), (2, 3)


def corner(control):
    """The toy plus as Comfort Map walking corners, its corner made a signal, an all-way stop, a stop on A St only
    (the street crossed in the side-stop sample), or uncontrolled. A St carries 400 an hour, over the stop threshold."""
    net = WC.WalkCorners.attach(TC.toy(), markings=None)
    net.vol[0] = net.vol[1] = 400.0
    net.signal = {P} if control == "signal" else set()
    net.stopped = {(k, P) for k in range(4)} if control == "all_way" else \
        {(0, P), (1, P)} if control == "side_stop" else set()
    net._street_cache = None
    return net


def convenience_wait(net, crossed):
    """The convenience map's walker wait crossing the street named `crossed` at P, from the corner rule its
    crossing_delays() reads, on the same blocks and controls."""
    return CM.corner_waits_on({"blocks": net.B}, net).walk_s(P, [crossed])


class SameWaitAtTheSameCorner(unittest.TestCase):
    SAMPLES = [   # (corner control, street group crossed, its name, the comfort crossing's control)
        ("signal", B_ST, "B ST", "signal"),
        ("signal", A_ST, "A ST", "signal"),
        ("all_way", B_ST, "B ST", "all_way"),
        ("all_way", A_ST, "A ST", "all_way"),
        ("side_stop", A_ST, "A ST", "side_stop"),
        ("uncontrolled", B_ST, "B ST", "uncontrolled"),
    ]

    def test_comfort_wait_equals_convenience_wait(self):
        seen = set()
        for control, g, name, ctl in self.SAMPLES:
            net = corner(control)
            c = net.crossing_today(B_ST[0] if g == A_ST else A_ST[0], P, g)
            self.assertEqual(c.get("corner_control"), ctl, (control, name))
            want = convenience_wait(net, name)
            self.assertAlmostEqual(c["wait_s"], want, places=9, msg="%s corner, crossing %s" % (control, name))
            seen.add(ctl)
        self.assertEqual(seen, {"signal", "all_way", "side_stop", "uncontrolled"})

    def test_waits_are_the_rule_s_figures(self):
        # B St is the wider street (4 lanes, 60 ft by lanes x 11 + 16), so the major one: crossing it goes on A St's
        # phase, SFMTA's minimum for 60 ft, and a walker starts only in its WALK interval
        sig = corner("signal")
        self.assertAlmostEqual(sig.crossing_today(0, P, B_ST)["wait_s"], CW.signal_wait_s("walk", False, 60, 38))
        self.assertAlmostEqual(sig.crossing_today(2, P, A_ST)["wait_s"], CW.signal_wait_s("walk", True, 60, 38))
        g = CW.walk_s(60) + CW.WALK_EFFECTIVE_EXTRA_S
        self.assertAlmostEqual(CW.signal_wait_s("walk", False, 60, 38), (CW.CYCLE_S - g) ** 2 / (2 * CW.CYCLE_S))
        # a stop corner: 5 s for a crossed street at 300 an hour or more, none for a quiet one
        self.assertEqual(corner("all_way").crossing_today(0, P, B_ST)["wait_s"], CW.STOP_S)
        self.assertEqual(corner("side_stop").crossing_today(2, P, A_ST)["wait_s"], CW.STOP_S)
        quiet = corner("side_stop")
        quiet.vol[0] = quiet.vol[1] = 100.0
        self.assertEqual(quiet.crossing_today(2, P, A_ST)["wait_s"], 0.0)
        self.assertEqual(convenience_wait(quiet, "A ST"), 0.0)
        self.assertEqual(corner("uncontrolled").crossing_today(0, P, B_ST)["wait_s"], 0.0)

    def test_signal_delay_is_the_convenience_wait(self):
        # crossing B St, the major street, at the signal: the HCM delay the comfort grade reads is the wait the
        # convenience map charges there, CW.signal_wait_s("walk", along the minor street, 60 ft, 38 ft)
        for g, along_major in ((B_ST, False), (A_ST, True)):
            c = corner("signal").crossing_today(B_ST[0] if g == A_ST else A_ST[0], P, g)
            self.assertAlmostEqual(c["delay_s"], CW.signal_wait_s("walk", along_major, 60, 38), places=9)

    def test_signal_grade_uses_that_wait(self):
        # the HCM's delay term, Fdelay = 0.0401 ln(dp,d), is fed the walker's mean wait from the same rule, and the
        # corner panel's "wait" row shows it
        sig = corner("signal")
        c = sig.crossing_today(0, P, B_ST)
        self.assertAlmostEqual(c["delay_s"], c["wait_s"])
        self.assertAlmostEqual(c["Fdelay"], S.HCM_D_COEF * math.log(c["wait_s"]))
        wait_row = [x for x in c["terms"]["pts"] if x[0] == "wait"][0]
        self.assertEqual(wait_row[2], round(c["wait_s"]))

    def test_no_copied_cycle_or_walk(self):
        # one source of truth: signal_comfort keeps no cycle or walk interval of its own
        for gone in ("CYCLE_S", "WALK_S", "EFFECTIVE_WALK_EXTRA_S"):
            self.assertFalse(hasattr(S, gone), gone)
        src = (ROOT / "tools/travel/convenience-map.py").read_text()
        self.assertIn("corner_waits_on(S, cnet)", src)   # crossing_delays() reads the same corner rule


class GradeEdges(unittest.TestCase):
    def test_score_on_each_threshold_takes_the_better_grade(self):
        for k, (top, _g) in enumerate(S.GRADES):
            self.assertEqual(WC.score_grade(top), k, "a score of exactly %.2f" % top)
            self.assertEqual(WC.score_grade(top + 1e-6), k + 1, "just over %.2f" % top)

    def test_cuts_at_full_precision(self):
        for a, b in zip(WC.WALK_GRADE_CUTS, WC.signal_cuts()):
            self.assertEqual(a, b)


if __name__ == "__main__":
    unittest.main()
