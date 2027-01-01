#!/usr/bin/env python3
"""Tests for lib/walk_comfort.py, the Comfort Map's walking grade at each corner.

    python3 lib/tests/test_walk_comfort.py

Bryan, 2026-12-08: walking shows an A to F letter grade at corners only, never a percent. Bryan, 2026-12-09: "We want
values comparable across control types". So every crossing takes the HCM 2010 pedestrian score on the HCM 2010
cutoffs: a signal with its wait for the walk and our seniors' points, an all-way stop with no wait, any other crossing
with the HCM's wait for a gap, graded at the worse of its score and its wait (Bryan, 2026-12-09, "Add HCM wait
grade"). Jensen 2012 grades nothing. These tests check each of those rules against figures
worked out here from the HCM's own equations.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "lib"))
sys.path.insert(0, str(ROOT / "lib" / "tests"))
import unittest  # noqa: E402

import walk_comfort as WC  # noqa: E402
import test_comfort as TC  # noqa: E402


def median_level(u, level_keys=("vs", "ms", "ls", "ld", "md")):
    """Jensen 2012's rule worked out from his split: the first level whose cumulative share reaches 50%."""
    import math
    for k, key in enumerate(level_keys):
        if 1.0 / (1.0 + math.exp(-(WC.XPED_ALPHA[key] + u))) >= 0.5:
            return k
    return 5


def fournier_dp(vph, tc, n_th, my):
    """HCM 2010 Chapter 19's pedestrian delay with drivers yielding, transliterated line for line from Fournier's
    complete-streets-los R/pedestrians.R ped.d_twsc() (one walker at a time, so t_cg = t_c), its one- to three-lane
    P(Yi) branches as printed: an implementation apart from lib/signal_comfort.yield_delay_s() to check it against."""
    import math
    v = vph / 3600.0
    pb = 1 - math.exp(-tc * v / n_th)
    pd = 1 - (1 - pb) ** n_th
    dg = (1 / v) * (math.exp(v * tc) - v * tc - 1)
    dgd = dg / pd
    h = ((1 / v) - (tc + (1 / v)) * math.exp(-v * tc)) / (1 - math.exp(-v * tc))
    n = round(1 / math.exp(-v * tc))
    s = t1 = t2 = 0.0
    for i in range(1, n + 1):
        if n_th == 1:
            py = pd * my * (1 - my) ** (i - 1)
        elif n_th == 2:
            py = (pd - s) * ((2 * pb * (1 - pb) * my + pb ** 2 * my ** 2) / pd)
        elif n_th == 3:
            py = (pd - s) * ((pb ** 3 * my ** 3 + 3 * pb ** 2 * (1 - pb) * my ** 2 + 3 * pb * (1 - pb) ** 2 * my) / pd)
        else:   # Fournier's four-lane branch prints 6 Pb (1 - Pb)^2 My^2; the binomial term is 6 Pb^2 (1 - Pb)^2 My^2
            py = (pd - s) * ((pb ** 4 * my ** 4 + 4 * pb ** 3 * (1 - pb) * my ** 3 + 6 * pb ** 2 * (1 - pb) ** 2 * my ** 2
                              + 4 * pb * (1 - pb) ** 3 * my) / pd)
        s += py
        t1 += h * (i - 0.5) * py
        t2 = (pd - s) * dgd
    return t1 + t2


class YieldDelay(unittest.TestCase):
    """Bryan, 2026-12-09, on the yield-rates thread: "Study rates are fine -- for crosswalks at stop signs and signals,
    of course there should be higher rates than that." The wait for a gap is HCM 2010 Chapter 19's delay with drivers
    yielding at US field studies' rates (research/notes/street-safety-2026-12/2026-12-09-driver-yielding-rates.md in
    sf-works): 0.45 plain marked, 0.55 continental at 30 mph or less, 0.80 at a rapid flashing beacon, 0.10 unmarked,
    at uncontrolled crossings only."""

    def test_delay_at_three_yield_rates(self):
        import signal_comfort as S
        # 600 an hour across 35 ft: tc = 35 / 3.5 + 3 = 13 s, v tc = 2.1667, n = round(e^2.1667) = 9 events.
        # My = 0 is the no-yield dg = 6 (e^2.1667 - 2.1667 - 1) = 33.37 s; hand values from the HCM's terms
        tc = 35 / 3.5 + 3
        for lanes, want in ((1, (33.3748, 21.8490, 2.3365)), (2, (33.3748, 26.2930, 2.5574))):
            for my, w in zip((0.0, 0.1, 0.9), want):
                self.assertAlmostEqual(S.yield_delay_s(600, tc, lanes, my), w, places=3, msg=(lanes, my))
                self.assertAlmostEqual(S.yield_delay_s(600, tc, lanes, my), fournier_dp(600, tc, lanes, my), places=6)
                self.assertAlmostEqual(S.gap_delay_s(35, 600, lanes, my), w, places=3)
        # three lanes against Fournier's own branch, and the no-yield wait unchanged
        self.assertAlmostEqual(S.yield_delay_s(900, 16.0, 3, 0.1), fournier_dp(900, 16.0, 3, 0.1), places=6)
        self.assertAlmostEqual(S.gap_delay_s(40, 900), S.gap_delay_s(40, 900, 2, 0.0), places=9)

    def test_rates_are_the_studies(self):
        import signal_comfort as S
        self.assertEqual((S.YIELD_MARKED, S.YIELD_CONTINENTAL, S.YIELD_UNMARKED, S.YIELD_RRFB), (0.45, 0.55, 0.10, 0.80))
        self.assertEqual(S.CONTINENTAL_MAX_MPH, 30)
        # a share of marked legs averages the two legs' waits
        m, u = S.gap_delay_s(35, 600, 2, 0.45), S.gap_delay_s(35, 600, 2, 0.1)
        self.assertAlmostEqual(S.gap_wait_s(35, 600, 2, 1.0), m, places=9)
        self.assertAlmostEqual(S.gap_wait_s(35, 600, 2, 0.0), u, places=9)
        self.assertAlmostEqual(S.gap_wait_s(35, 600, 2, 0.5), (m + u) / 2, places=9)
        self.assertAlmostEqual(S.gap_wait_s(35, 600, 2, None), S.gap_delay_s(35, 600), places=9)
        # a mix of (weight, rate) parts averages their waits by weight
        r = S.gap_delay_s(35, 600, 2, 0.8)
        self.assertAlmostEqual(S.gap_wait_s(35, 600, 2, [(0.25, 0.8), (0.75, 0.1)]), 0.25 * r + 0.75 * u, places=9)

    def test_uncontrolled_marked_corner_gets_45(self):
        import signal_comfort as S
        B = TC.toy().B
        net = self.mk([[2, 2, 1], [3, 2, 1]])
        net.B = dict(B, mph=[25, 25, 35, 35])   # no continental record here anyway; plain marked at any speed
        c = net.crossing_today(0, 2, (2, 3))
        self.assertEqual(c["corner_control"], "uncontrolled")
        self.assertEqual((c["yield_mark"], c["yield_rate"], c["yield_kind"]), ("marked", 0.45, "plain"))
        sig = c["signal"]
        tc = sig["width_ft"] / 3.5 + 3.0
        self.assertAlmostEqual(sig["delay_s"], S.yield_delay_s(sig["vph"], tc, sig["lanes"], 0.45), places=9)

    def test_unmarked_corner_gets_10(self):
        c = self.mk([[2, 2, 0], [3, 2, 0]]).crossing_today(0, 2, (2, 3))
        self.assertEqual((c["yield_mark"], c["yield_rate"], c["yield_kind"]), ("unmarked", 0.10, "none"))

    def test_no_record_corner_gets_25(self):
        """Bryan, 2026-12-10: "Use 25%" where OpenStreetMap doesn't say whether a crossing is marked; a crossing it
        records as unmarked stays at 10%."""
        import signal_comfort as S
        self.assertEqual((S.YIELD_NO_RECORD, S.YIELD_UNMARKED), (0.25, 0.10))
        wait = {}
        for legs, my in (([], 0.25), ([[2, 2, 0], [3, 2, 0]], 0.10)):
            c = self.mk(legs).crossing_today(0, 2, (2, 3))
            sig = c["signal"]
            wait[my] = sig["delay_s"]
            self.assertEqual(c["yield_rate"], my)
            self.assertAlmostEqual(sig["delay_s"], fournier_dp(sig["vph"], sig["width_ft"] / 3.5 + 3.0, sig["lanes"], my), places=6)
        self.assertLess(wait[0.25], wait[0.10])
        # only a crossing with no record on any leg: one leg recorded keeps the recorded rates
        c = self.mk([[2, 2, 0]]).crossing_today(0, 2, (2, 3))
        self.assertEqual((c["yield_mark"], c["yield_rate"]), ("unmarked", 0.10))
        self.assertAlmostEqual(c["signal"]["delay_s"], wait[0.10], places=6)
        # a continental corner is a record, and a beacon stands at a marked crosswalk
        self.assertEqual(self.mk([], continental=[2]).crossing_today(0, 2, (2, 3))["yield_mark"], "continental")
        net = self.mk([])
        net.beacon, net.rrfb = {2}, set()
        self.assertEqual(net.crossing_today(0, 2, (2, 3))["yield_rate"], 0.45)

    def test_continental_only_on_slow_streets(self):
        net = self.mk([[2, 2, 1], [3, 2, 1]], continental=[2])   # the toy's B St is posted 30 mph
        self.assertEqual(net.marked_rate((2, 3), 2), (0.55, "continental"))
        net.B = dict(net.B, mph=[25, 25, 35, 35])
        self.assertEqual(net.marked_rate((2, 3), 2), (0.45, "plain"))   # faster: the plain rate

    def test_rrfb_takes_80_other_beacons_the_marking(self):
        net = self.mk([])
        net.beacon, net.rrfb = {2}, {2}
        c = net.crossing_today(0, 2, (2, 3))
        self.assertEqual((c["corner_control"], c["yield_rate"], c["yield_kind"]), ("beacon", 0.80, "rrfb"))
        net = self.mk([])
        net.beacon, net.rrfb = {2}, set()   # a flasher or lighted crosswalk: a marked crosswalk's rate
        self.assertEqual(net.crossing_today(0, 2, (2, 3))["yield_rate"], 0.45)

    def test_stop_and_signal_never_take_uncontrolled_rates(self):
        """A stop-sign corner's crossing has no wait (its cars stop), and a signal's waits for the walk: neither takes
        a yield rate, and neither wait changes when the crosswalk's yield rates do."""
        import signal_comfort as S
        legs = [[k, 2, 1] for k in range(4)]
        def reads(rates, vph):
            old = (S.YIELD_MARKED, S.YIELD_UNMARKED)
            S.YIELD_MARKED, S.YIELD_UNMARKED = rates
            try:
                out = []
                for setup in ("all_way", "side_stop", "signal"):
                    net = WC.WalkCorners.attach(TC.toy(), markings={"legs": legs, "continental_nodes": [],
                                                                    "ntor_signal_nodes": []})
                    net.vol[2] = net.vol[3] = vph
                    if setup == "all_way":
                        net.stopped = {(k, 2) for k in range(4)}
                        g = (2, 3)
                    elif setup == "side_stop":
                        net.stopped = {(2, 2), (3, 2)}
                        g = (2, 3)
                    else:
                        net.stopped = set()
                        net.signal.add(2)
                        g = (2, 3)
                    c = net.crossing_today(0, 2, g)
                    self.assertEqual(c["corner_control"], setup)
                    self.assertNotIn("yield_rate", c, setup)
                    self.assertNotIn("yield_mark", c, setup)
                    sig = c.get("signal", c)
                    if setup != "signal":
                        self.assertEqual(sig["delay_s"], 0.0, setup)   # its cars stop: no wait for a gap
                    out.append((setup, sig["delay_s"], c["grade"]))
                return out
            finally:
                S.YIELD_MARKED, S.YIELD_UNMARKED = old
        for vph in (900.0, 1600.0):   # a busy four-lane street's stop sign counts too
            self.assertEqual(reads((0.45, 0.10), vph), reads((0.01, 0.01), vph))

    def mk(self, legs, continental=()):
        net = WC.WalkCorners.attach(TC.toy(), markings={"legs": legs, "continental_nodes": list(continental),
                                                        "ntor_signal_nodes": []})
        net.stopped = set()
        return net

    def test_marked_and_unmarked_pick_their_rates(self):
        import signal_comfort as S
        cases = (([[2, 2, 1], [3, 2, 1]], "marked", S.YIELD_MARKED),
                 ([[2, 2, 0], [3, 2, 0]], "unmarked", S.YIELD_UNMARKED),
                 ([], "unknown", S.YIELD_NO_RECORD))
        for legs, mark, my in cases:
            net = self.mk(legs)
            c = net.crossing_today(0, 2, (2,))
            self.assertEqual(c["yield_mark"], mark)
            sig = c["signal"]
            tc = sig["width_ft"] / 3.5 + 3.0
            self.assertAlmostEqual(sig["delay_s"], S.yield_delay_s(sig["vph"], tc, sig["lanes"], my), places=9, msg=mark)
        # one leg marked, one not: each arm alone takes its own rate, and the street takes its worse read
        net = self.mk([[2, 2, 1], [3, 2, 0]])
        self.assertEqual(net.yield_marked((2, 3), 2), (0.5, "part"))
        self.assertEqual(net.crossing_today(0, 2, (3,))["yield_mark"], "unmarked")
        self.assertEqual(net.crossing(0, 2, (2, 3))["grade"], net.crossing_today(0, 2, (3,))["grade"])
        # an untagged leg at a continental corner: the chance OSM's tags give there, labelled as such
        net = self.mk([[0, 2, 1]], continental=[2])
        f, mark = net.yield_marked((2,), 2)
        self.assertEqual(mark, "unknown")   # corner 2 has a tagged marked leg, so the continental row is spent
        net = self.mk([], continental=[2])
        f, mark = net.yield_marked((2,), 2)
        self.assertEqual((mark, f), ("continental", net.continental_share()))


class Grades(unittest.TestCase):
    def test_letters(self):
        self.assertEqual(WC.GRADES, ["A", "B", "C", "D", "E", "F"])
        self.assertEqual(len(WC.GRADE_GLOSS), 6)
        for g in WC.GRADE_GLOSS:
            self.assertNotIn("%", g)

    def test_hcm_cuts_are_hcm_2010(self):
        self.assertEqual(WC.HCM_CUTS, [2.00, 2.75, 3.50, 4.25, 5.00])   # Huff and Liggett Table 2
        self.assertEqual([WC.hcm_grade(x) for x in (1.0, 2.0, 2.01, 2.75, 3.5, 4.25, 5.0, 5.01)], [0, 0, 1, 1, 2, 3, 4, 5])
        self.assertIsNone(WC.hcm_grade(None))

    def test_jensen_cuts_are_his_rule(self):
        self.assertEqual(WC.JENSEN_CUTS, [1.8957, 0.2380, -0.9503, -2.0246, -3.4307])
        for x in range(-500, 300):
            u = x / 100.0
            self.assertEqual(WC.jensen_grade(u), median_level(u), "U = %.2f" % u)
        self.assertIsNone(WC.jensen_grade(None))

    def test_no_conversion_left(self):
        import signal_comfort as S
        for name in ("grade_set", "GRADE_SETS", "RECAL_GRADE_CUTS", "WALK_GRADE_CUTS", "score_from_share", "score_grade"):
            self.assertFalse(hasattr(WC, name), name)
        for name in ("SHARE_A", "SHARE_B", "FIT", "share_from_score", "fit_conversion"):
            self.assertFalse(hasattr(S, name), name)

    def test_busier_street_grades_no_calmer(self):
        quiet, busy = WC.ped_crossing(100), WC.ped_crossing(1500)
        self.assertGreater(quiet, busy)
        self.assertLessEqual(WC.jensen_grade(WC.jensen_utility(quiet)), WC.jensen_grade(WC.jensen_utility(busy)))


class Corners(unittest.TestCase):
    def net(self):
        return WC.WalkCorners.attach(TC.toy(), markings=None)

    def test_signal_and_uncontrolled(self):
        net = self.net()
        net.stopped = set()
        un = net.crossing(0, 2, (2, 3))
        self.assertEqual(un["model"], "signal")   # the HCM score, with the wait for a gap
        self.assertEqual(un["corner_control"], "uncontrolled")
        self.assertIn(un["grade"], range(6))
        net = self.net()   # a fresh network: street grades are cached per network
        net.signal.add(2)
        sig = net.crossing(0, 2, (2, 3))
        self.assertEqual(sig["model"], "signal")
        self.assertIn(sig["grade"], range(6))

    def test_marked_crosswalk_never_worse(self):
        plain = self.net()
        plain.stopped = set()
        marked = WC.WalkCorners.attach(TC.toy(), markings={"legs": [[2, 2, 1.0], [3, 2, 1.0]], "continental_nodes": [],
                                                           "ntor_signal_nodes": []})
        marked.stopped = set()
        # the HCM score has no marking term, but drivers yield more at a marked crosswalk (Bryan, 2026-12-09: 90%
        # against 10%), so its wait for a gap is shorter and it never grades worse than the same crossing unmarked
        m, u = marked.crossing(0, 2, (2, 3)), plain.crossing(0, 2, (2, 3))
        self.assertLessEqual(m["grade"], u["grade"])
        self.assertLess(m["signal"]["delay_s"], u["signal"]["delay_s"])
        self.assertEqual((m["yield_mark"], u["yield_mark"]), ("marked", "unknown"))

    def test_with_changes_keeps_class(self):
        net = self.net()
        self.assertIsInstance(net.with_changes(), WC.WalkCorners)


class OneScale(unittest.TestCase):
    """Bryan, 2026-12-09, "We want values comparable across control types". Every crossing is graded on the HCM 2010
    score and cutoffs, checked from first principles."""

    def test_one_model(self):
        self.assertEqual(list(WC.MODELS), ["signal"])
        self.assertEqual(WC.MODELS["signal"]["cuts"], [2.00, 2.75, 3.50, 4.25, 5.00])

    def test_signal_is_hcm_band_plus_seniors(self):
        import signal_comfort as S
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        net.signal.add(2)
        c = net.crossing(0, 2, (2, 3))
        self.assertEqual(c["model"], "signal")
        pts = S.SENIOR_SHARE * S.senior_cant_finish(c["width_ft"], c["walk_time_s"]) * (5.0 - c["score"])
        self.assertEqual(c["walk_time_s"], max(32.0, S.CW.crossing_s(c["width_ft"])))   # no field timing at this toy
        self.assertAlmostEqual(c["graded_score"], c["score"] + pts, places=9)
        band = next((k for k, top in enumerate([2.00, 2.75, 3.50, 4.25, 5.00]) if c["graded_score"] <= top), 5)
        self.assertEqual(c["grade"], band)
        self.assertNotIn("share", c)   # no share comfortable at a signal

    def test_seniors_points(self):
        import signal_comfort as S
        wide = S.senior_pts(3.0, 100)
        self.assertLess(S.senior_pts(3.0, 30), wide)   # a wider street, more who can't finish
        self.assertAlmostEqual(wide, S.SENIOR_SHARE * S.senior_cant_finish(100) * 2.0, places=9)
        self.assertTrue(0 < wide < 0.5)
        self.assertEqual(S.senior_pts(5.5, 100), 0.0)   # never pulls a score past F back towards it
        c = S.crossing(4, 900, 30, 300, 100)
        self.assertEqual(c["grade"], S.grade(c["score"] + c["senior_pts"]))

    def test_uncontrolled_is_hcm_with_the_gap_wait(self):
        import math
        import signal_comfort as S
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        net.stopped = set()
        c = net.crossing(0, 2, (2, 3))
        sig = c["signal"]
        # the HCM's wait for a gap: tc = L / 3.5 + 3, v the crossed street's 900 an hour, with drivers yielding at the
        # no-record rate, 0.25 (the toy has no marking records: Bryan, 2026-12-10, "Use 25%"; DRIVERS YIELDING)
        v, tc = 900 / 3600.0, sig["width_ft"] / 3.5 + 3.0
        dg = (math.exp(v * tc) - v * tc - 1) / v
        dp = fournier_dp(900, tc, 4, 0.25)
        self.assertAlmostEqual(sig["delay_s"], dp, places=6)
        self.assertLess(dp, dg)   # yielding shortens the no-yield wait
        self.assertAlmostEqual(sig["Fdelay"], 0.0401 * math.log(max(1.0, dp)), places=6)
        # OLDER WALKERS (Bryan, 2026-12-14, "Add slower walkers"): 65+ residents wait for their own longer gap, and the
        # all-ages wait sets the delay term and the wait grade
        self.assertEqual(sig["senior_cant"], 0.0)   # no walk phase, nobody fails to finish one
        self.assertGreater(sig["senior_wait_s"], dp)
        self.assertAlmostEqual(sig["wait_all_s"], (1 - S.SENIOR_SHARE) * dp + S.SENIOR_SHARE * sig["senior_wait_s"])
        self.assertAlmostEqual(sig["senior_pts"], 0.0401 * (math.log(sig["wait_all_s"]) - math.log(dp)), places=9)
        self.assertAlmostEqual(c["terms"]["score"], sig["graded_score"], places=3)
        self.assertEqual(c["grade"], max(WC.hcm_grade(sig["graded_score"]), WC.gap_wait_grade(sig["wait_all_s"])))
        # a quieter street waits less and never grades worse
        self.assertLess(S.gap_delay_s(40, 100), S.gap_delay_s(40, 900))

    def test_short_wait_never_beats_no_wait(self):
        # Fable review, 2026-12-09: a wait under a second gave a negative Fdelay, so a quiet street with no control
        # scored calmer than the same street at an all-way stop (delay 0)
        import signal_comfort as S
        self.assertEqual(S.hcm_terms(2, 30, 25, 3, 0.3)["Fdelay"], 0.0)
        self.assertEqual(S.hcm_terms(2, 30, 25, 3, 0.0)["Fdelay"], 0.0)
        quiet = WC.WalkCorners.attach(TC.toy(), markings=None)
        quiet.stopped = set()
        quiet.vol = {k: 20.0 for k in quiet.vol}
        aw = WC.WalkCorners.attach(TC.toy(), markings=None)
        aw.stopped = {(k, 2) for k in range(4)}
        aw.vol = {k: 20.0 for k in aw.vol}
        self.assertLessEqual(aw.crossing(0, 2, (2, 3))["terms"]["score"], quiet.crossing(0, 2, (2, 3))["terms"]["score"])

    def test_all_way_is_hcm_with_no_wait(self):
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        net.stopped = {(k, 2) for k in range(4)}
        c = net.crossing(0, 2, (2, 3))
        self.assertEqual(c["corner_control"], "all_way")
        self.assertEqual(c["signal"]["Fdelay"], 0.0)
        self.assertEqual(c["signal"]["senior_pts"], 0.0)
        self.assertEqual(c["grade"], WC.hcm_grade(c["signal"]["graded_score"]))
        self.assertNotIn("jensen_grade", c)

    def test_wait_cuts_are_the_hcm_two_way_stop_bands(self):
        # Bryan, 2026-12-09, "Add HCM wait grade": A up to 5 s, B to 10, C to 20, D to 30, E to 45, F over (Main Roads
        # WA Table 5-2, from HCM 2010; FHWA-RD-98-107 Table 20); a wait on a cutoff takes the better grade
        self.assertEqual(WC.WAIT_CUTS, [5, 10, 20, 30, 45])
        self.assertEqual([WC.gap_wait_grade(x) for x in (0, 5, 5.01, 10, 20, 30, 30.5, 45, 45.01, 9000)],
                         [0, 0, 1, 1, 2, 3, 4, 4, 5, 5])
        self.assertIsNone(WC.gap_wait_grade(None))

    def test_busy_gap_wait_sets_the_grade(self):
        # the toy's crossed street carries 900 an hour: its wait for a gap runs past 45 s, so the crossing grades F on
        # the wait whatever its score, and terms say which set the letter
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        net.stopped = set()
        c = net.crossing(0, 2, (2, 3))
        self.assertGreater(c["signal"]["delay_s"], 45)
        self.assertEqual(c["terms"]["wait_grade"], 5)
        self.assertEqual(c["terms"]["score_grade"], WC.hcm_grade(c["signal"]["graded_score"]))
        self.assertLess(c["terms"]["score_grade"], 4)   # the score alone would not grade it E or F
        self.assertEqual(c["grade"], 5)

    def test_quiet_gap_wait_leaves_the_grade(self):
        # 20 cars an hour: a wait of well under 5 s grades A, so the score's band stands
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        net.stopped = set()
        net.vol = {k: 20.0 for k in net.vol}
        c = net.crossing(0, 2, (2, 3))
        self.assertLess(c["signal"]["delay_s"], 5)
        self.assertEqual(c["terms"]["wait_grade"], 0)
        self.assertEqual(c["grade"], WC.hcm_grade(c["signal"]["graded_score"]))

    def test_signal_and_all_way_have_no_wait_grade(self):
        for stopped, signal in (({(k, 2) for k in range(4)}, False), (set(), True)):
            net = WC.WalkCorners.attach(TC.toy(), markings=None)
            net.stopped = stopped
            if signal:
                net.signal.add(2)
            c = net.crossing(0, 2, (2, 3))
            self.assertNotIn("wait_grade", c["terms"])
            self.assertEqual(c["grade"], WC.hcm_grade(c["signal"]["graded_score"] if not signal else c["graded_score"]))

    def test_controls_compare_on_one_scale(self):
        # the same street crossed at a signal, an all-way stop and with no control: one scale, so the all-way stop
        # (no wait) is never worse than the uncontrolled crossing (a wait for a gap) on the same street
        def at(stopped=None, signal=False):
            net = WC.WalkCorners.attach(TC.toy(), markings=None)
            net.stopped = stopped if stopped is not None else set()
            if signal:
                net.signal.add(2)
            return net.crossing(0, 2, (2, 3))
        aw, un, sg = at({(k, 2) for k in range(4)}), at(), at(signal=True)
        self.assertLessEqual(aw["terms"]["score"], un["terms"]["score"])
        self.assertTrue(all(x["model"] == "signal" for x in (aw, un, sg)))


class StopSigns(unittest.TestCase):
    """Fable review of 2026-12-09: "side_stop" is the stopped approach, yet crossing it took the wait
    for a gap in its traffic, as if its cars didn't stop. Only the free street at a two-way stop waits for a gap."""

    def test_stopped_approach_has_no_gap_wait(self):
        net = WC.WalkCorners.attach(TC.toy(), markings=None)   # A St's two approaches face stop signs, B St's don't
        net.vol[0] = net.vol[1] = 700.0   # enough traffic that a wait for a gap in it would grade F
        c = net.crossing(2, 2, (0, 1))
        self.assertEqual(c["corner_control"], "side_stop")
        keys = [x[0] for x in c["terms"]["pts"]]
        self.assertIn("wait", keys)
        self.assertNotIn("gap", keys)
        self.assertNotIn("wait_grade", c["terms"])
        self.assertEqual(c["signal"]["Fdelay"], 0.0)
        self.assertEqual(c["signal"]["senior_pts"], 0.0)
        self.assertEqual(c["grade"], WC.hcm_grade(c["signal"]["graded_score"]))
        self.assertLess(c["grade"], 5)
        # the free street at the same two-way stop still waits for a gap
        b = net.crossing(0, 2, (2, 3))
        self.assertEqual(b["corner_control"], "uncontrolled")
        self.assertIn("wait_grade", b["terms"])

    def test_mixed_read_waits_only_on_the_free_legs(self):
        # one arm of B St faces a stop sign and carries 900 an hour; the other doesn't and carries 30. The street's
        # read on both legs once took the wait for a gap in the stopped arm's 900 (F); its cars stop, so the wait is
        # the free arm's
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        net.stopped = {(2, 2)}
        net.vol[3] = 30.0
        c = net.crossing(0, 2, (2, 3))
        self.assertLess(c["grade"], 5)
        if "wait_grade" in c["terms"]:
            self.assertLess(c["signal"]["vph"], 900)
        self.assertEqual(net.gap_legs(2, (2, 3)), (3,))
        # a busy four-lane street's stop sign stops it too (Bryan, 2026-12-09)
        net.vol[2] = 1200.0
        self.assertEqual(net.gap_legs(2, (2, 3)), (3,))


class NoCrosswalkAtAStopSign(unittest.TestCase):
    """Bryan, on the walking grade at a stop sign with no marked crosswalk: "Lower one letter"."""

    def net(self, vph=700.0, seen=((2, 0), (2, 1))):
        n = WC.WalkCorners.attach(TC.toy(), markings=None)   # A St's two approaches (blocks 0 and 1) face stop signs
        n.vol[0] = n.vol[1] = vph
        n.no_crosswalk = frozenset(seen)
        return n

    def test_one_letter_lower_and_the_score_stays(self):
        was, now = (self.net(seen=s).crossing(2, 2, (0, 1)) for s in ((), ((2, 0), (2, 1))))
        self.assertEqual(was["corner_control"], "side_stop")
        self.assertEqual(now["grade"], was["grade"] + 1)
        self.assertEqual(now["terms"]["score"], was["terms"]["score"])
        self.assertEqual((now["terms"]["score_grade"], now["terms"]["no_crosswalk"]), (was["grade"], True))
        self.assertNotIn("no_crosswalk", was["terms"])

    def test_an_all_way_stop_too_at_every_time_of_day(self):
        was, now = self.net(seen=()), self.net()
        was.stopped = now.stopped = {(k, 2) for k in range(4)}
        a, b = (n.with_changes(factor=[.9] * len(n.B["cnn"]), tod=True).crossing(2, 2, (0, 1)) for n in (was, now))
        self.assertEqual(b["corner_control"], "all_way")
        self.assertEqual(b["grade"], a["grade"] + 1)

    def test_never_worse_than_with_no_stop_sign(self):
        for vph in (2.0, 50.0, 300.0, 700.0):
            free = WC.WalkCorners.attach(TC.toy(), markings={"legs": [[0, 2, 0], [1, 2, 0]]})   # no stop sign, tagged unmarked
            free.vol[0] = free.vol[1] = vph
            free.stopped = set()
            was, now = (self.net(vph=vph, seen=x).crossing(2, 2, (0, 1))["grade"] for x in ((), ((2, 0), (2, 1))))
            self.assertLessEqual(now, max(was, free.crossing(2, 2, (0, 1))["grade"]), vph)
        self.assertEqual(*(self.net(vph=2.0, seen=x).crossing(2, 2, (0, 1))["grade"] for x in ((), ((2, 0), (2, 1)))))

    def test_only_where_every_arm_is_confirmed_and_only_at_a_stop(self):
        self.assertEqual(self.net(seen=[(2, 0)]).crossing_today(2, 2, (0, 1))["grade"], self.net(seen=()).crossing_today(2, 2, (0, 1))["grade"])
        both = self.net(seen=[(2, k) for k in range(4)])   # B St's cars don't stop: its marking already sets its wait
        self.assertEqual(both.crossing(0, 2, (2, 3))["grade"], self.net(seen=()).crossing(0, 2, (2, 3))["grade"])

    def test_the_checked_corners(self):
        import comfort as C
        import json
        net = WC.WalkCorners.attach(C.load())
        net.no_crosswalk = WC.load_no_crosswalk(net.B)
        with open(WC.CROSSWALK_PHOTOS, encoding="utf-8") as f:
            rows = json.load(f)["rows"]
        for r in rows:
            t = net.street_read(r["corner"], r["street"])
            self.assertIn(t[2]["corner_control"], ("all_way", "side_stop"), r["at"])
            self.assertEqual(bool(t[1].get("no_crosswalk")), r["answer"] == "not marked", r["at"])
        g = {(r["at"], r["street"]): "ABCDEF"[net.street_grade(r["corner"], r["street"])] for r in rows}
        self.assertEqual(g["BROADWAY & DIVISADERO ST", "DIVISADERO ST"], "C")    # no marked crosswalk: B before
        self.assertEqual(g["09TH AVE & MORAGA ST", "09TH AVE"], "B")             # no marked crosswalk: A before
        self.assertEqual(g["17TH ST & COLE ST", "17TH ST"], "B")                 # marked: no change
        self.assertEqual(g["21ST AVE & PACHECO ST", "21ST AVE"], "A")            # road work in its photos: no change
        self.assertEqual(g["21ST AVE & ORTEGA ST", "21ST AVE"], "A")             # painted after its photos: no change

    def test_a_file_that_doesnt_fit_the_streets_fails(self):
        import json
        import tempfile
        B = self.net().B
        row = {"corner": 2, "at": "x", "street": B["name"][0], "blocks": [B["cnn"][0], B["cnn"][1]], "answer": "not marked"}
        for change, ok in (({}, True), ({"blocks": [B["cnn"][0]]}, False), ({"answer": "unmarked"}, False)):
            with tempfile.NamedTemporaryFile("w", suffix=".json") as f:
                json.dump({"rows": [dict(row, **change)]}, f)
                f.flush()
                if ok:
                    self.assertEqual(WC.load_no_crosswalk(B, f.name), {(2, 0), (2, 1)})
                else:
                    with self.assertRaises(ValueError):
                        WC.load_no_crosswalk(B, f.name)


class Beacons(unittest.TestCase):
    """Active flashing beacons (DataSF ybh5-27n2 BEACON - RRFB and the like) are their own control, "beacon". Bryan,
    2026-12-09, on yielding: a beacon stands at a marked crosswalk, so its legs with no marking record take a marked
    crosswalk's rate (0.45 plain, 0.80 at a rapid flashing beacon; US field studies, Bryan, 2026-12-09: "Study rates
    are fine"), and the crossing takes a wait grade like any uncontrolled one."""

    def test_beacon_yields_as_marked_and_has_a_wait_grade(self):
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        net.stopped = set()
        net.beacon = {2}
        c = net.crossing(0, 2, (2, 3))
        self.assertEqual(c["corner_control"], "beacon")
        self.assertEqual((c["yield_mark"], c["yield_marked"]), ("marked", 1.0))
        self.assertIn("gap", [x[0] for x in c["terms"]["pts"]])
        tc = c["signal"]["width_ft"] / 3.5 + 3.0
        self.assertAlmostEqual(c["signal"]["delay_s"], fournier_dp(900, tc, 4, 0.45), places=6)   # not an RRFB
        self.assertEqual(c["terms"]["wait_grade"], WC.gap_wait_grade(c["signal"]["delay_s"]))
        self.assertEqual(c["grade"], max(WC.hcm_grade(c["signal"]["graded_score"]), c["terms"]["wait_grade"]))
        plain = WC.WalkCorners.attach(TC.toy(), markings=None)
        plain.stopped = set()
        u = plain.crossing(0, 2, (2, 3))
        self.assertEqual(u["grade"], 5)   # the same crossing with no beacon or record grades F on the 25% wait
        self.assertLess(c["grade"], 5)

    def test_beacon_leg_osm_tags_unmarked_stays_unmarked(self):
        net = WC.WalkCorners.attach(TC.toy(), markings={"legs": [[2, 2, 0], [3, 2, 0]], "continental_nodes": [],
                                                        "ntor_signal_nodes": []})
        net.stopped = set()
        net.beacon = {2}
        self.assertEqual(net.yield_marked((2, 3), 2), (0.0, "unmarked"))
        self.assertEqual(net.yield_marked((2,), 2), (0.0, "unmarked"))


class ShownWait(unittest.TestCase):
    """Fable review, 2026-12-09: 48 rows printed a wait on a cutoff beside the worse grade ("45 s, grade F" for
    45.2 s). The wait the terms carry rounds up, so it grades as the wait itself does."""

    def test_shown_wait_grades_as_the_wait(self):
        for d in (4.96, 5.0, 5.04, 9.99, 10.01, 19.95, 20.04, 29.96, 30.04, 44.96, 45.0, 45.04, 45.2, 123.456):
            self.assertEqual(WC.gap_wait_grade(WC.shown_wait(d)), WC.gap_wait_grade(d), d)
            self.assertGreaterEqual(WC.shown_wait(d), d - 1e-9)
        self.assertEqual(WC.shown_wait(45.04), 45.1)
        self.assertEqual(WC.shown_wait(45.0), 45.0)

    def test_terms_wait_grades_as_its_grade(self):
        import signal_comfort as S
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        net.stopped = set()
        w = net.crossing(0, 2, (2, 3))["signal"]["width_ft"]
        lo, hi = 1.0, 2000.0   # the traffic whose wait for a gap is just over 45 s: printed as 45.0, it read E beside F
        while hi - lo > 1e-6:
            mid = (lo + hi) / 2
            lo, hi = (lo, mid) if S.gap_delay_s(w, mid) > 45.02 else (mid, hi)
        for v in (150.0, 300.0, hi, 600.0):
            net.vol[2] = net.vol[3] = v
            net._street_cache = None
            c = net.crossing(0, 2, (2, 3))
            # the graded wait is the all-ages one (OLDER WALKERS), printed on the Older residents row
            shown = c["terms"]["wait_all"]
            self.assertEqual(WC.gap_wait_grade(shown), c["terms"]["wait_grade"], v)
            self.assertEqual(c["hcm_wait_s"], shown)
            self.assertEqual({x[0]: x[2] for x in c["terms"]["pts"]}["gap"], WC.shown_wait(c["signal"]["delay_s"]))


class ComfortSignals(unittest.TestCase):
    """Fable review, 2026-12-09: the Comfort Map missed the other corners of signal complexes, pedestrian hybrid
    beacons and other agencies' signals, and treated active beacons as no control (lib/signal_sets.py)."""

    # toy corners, lon/lat: corner 2 at the A St and B St junction; 1 and 4 up and down B St, 0 and 3 along A St
    PTS = [(-122.4010, 37.7600), (-122.4000, 37.7610), (-122.4000, 37.7600), (-122.3990, 37.7600),
           (-122.4000, 37.7590)]

    def rows(self, typ, lon=-122.40005, lat=37.76003, s1="A ST", s2="B"):
        return [{"type": typ, "street1": s1, "street2": s2, "shape": {"coordinates": [lon, lat]}}]

    def test_signal_complex_corner_is_a_signal(self):
        import signal_sets as SS
        net = TC.toy()
        # the signal's corner is another one (9, off the toy), 150 ft away; corner 2 is on two of its streets
        add, beacon = SS.comfort_controls(net.B, self.PTS, {9}, self.rows("SIGNAL", lon=-122.40055))
        self.assertIn(2, add)
        self.assertEqual(beacon, set())
        net.signal |= add
        net = WC.WalkCorners.attach(net, markings=None)
        self.assertEqual(net.crossing(0, 2, (2, 3))["corner_control"], "signal")

    def test_hawk_is_a_signal(self):
        import signal_sets as SS
        net = TC.toy()
        add, beacon = SS.comfort_controls(net.B, self.PTS, set(), self.rows("CALTRANS - HAWK"))
        self.assertEqual(add, {2})
        add2, _ = SS.comfort_controls(net.B, self.PTS, set(), self.rows("DALY CITY"))
        self.assertEqual(add2, {2})
        net.signal |= add
        net = WC.WalkCorners.attach(net, markings=None)
        self.assertEqual(net.crossing(0, 2, (2, 3))["corner_control"], "signal")

    def test_rrfb_is_a_beacon_with_a_wait_grade(self):
        import signal_sets as SS
        net = TC.toy()
        net.stopped = set()
        add, beacon = SS.comfort_controls(net.B, self.PTS, set(), self.rows("BEACON - RRFB"))
        self.assertEqual((add, beacon), (set(), {2}))
        net.beacon = beacon
        net = WC.WalkCorners.attach(net, markings=None)
        c = net.crossing(0, 2, (2, 3))
        self.assertEqual(c["corner_control"], "beacon")
        self.assertIn("wait_grade", c["terms"])   # yielding modelled (Bryan, 2026-12-09)
        # an RRFB row marks the corner for the rapid flashing beacon rate; a flasher row doesn't
        self.assertEqual(SS.comfort_rrfb(net.B, self.PTS, beacon, self.rows("BEACON - RRFB")), {2})
        self.assertEqual(SS.comfort_rrfb(net.B, self.PTS, beacon, self.rows("FLASHER")), set())

    def test_pending_midblock_and_far_rows_count_as_nothing(self):
        import signal_sets as SS
        net = TC.toy()
        for rows in (self.rows("PENDING BEACON"), self.rows("FUTURE SIGNAL"), self.rows("PENDING SIGNAL - FLASHER"),
                     self.rows("BEACON - RRFB", s2="MIDBLOCK"), self.rows("BEACON - RRFB", s1="C ST", s2="D ST"),
                     self.rows("CALTRANS - HAWK", lon=-122.3970)):
            self.assertEqual(SS.comfort_controls(net.B, self.PTS, set(), rows), (set(), set()), rows)

    def test_shared_signal_types_unchanged(self):
        # the crash profiles, fix reach and crossing markings read SIGNAL_TYPES: the comfort sets are separate
        sys.path.insert(0, str(ROOT / "pipeline" / "crash-augment" / "street"))
        import street_fields
        self.assertEqual(street_fields.SIGNAL_TYPES, {"SIGNAL", "SIGNAL (CONTRACTOR MAINTAINED)", "CALTRANS",
                                                      "CALTRANS (BY CONTRACTOR CONSORTIUM GLC)"})


def toy_with_stairway():
    """TC.toy() plus block 4, a stairway named B St leaving corner 2, every car approach to corner 2 facing a stop
    sign: an all-way stop where the crossed street's legs include a stairway."""
    import comfort as C
    B = {"cnn": ["1", "2", "3", "4", "5"], "name": ["A ST", "A ST", "B ST", "B ST", "B ST"], "cls": [5, 5, 3, 3, 5],
         "lanes": [2, 2, 4, 4, 0], "dir": [1, 1, 2, 2, 2], "mph": [25, 25, 30, 30, 0], "a": [0, 2, 1, 2, 2],
         "b": [2, 3, 2, 4, 5], "ft": [300, 300, 400, 400, 100]}
    inputs = {"speed": {"1": [22.0, 18.0, 2020, 1, "count"]}, "signal_nodes": [],
              "stopped_approaches": [[0, 2], [1, 2], [2, 2], [3, 2]], "outbound_only": []}
    net = C.ComfortNetwork(B, inputs, {0: 50.0, 1: 50.0, 2: 900.0, 3: 900.0}, {"1": {"m": {"4": 2 * 300 / 5280}}},
                           walk_role=[False, False, False, False, True])
    return WC.WalkCorners.attach(net, markings=None)


class OneClassification(unittest.TestCase):
    """Fable review, 2026-12-09: crossings at corner 325 (Moraga St from 8th Ave) and nine others showed control "none"
    and model "crossing" with the HCM's signal terms and an A. The panel's group held a stairway leg of the crossed
    street, which the stop test counted as an approach with no stop sign, while the grade and terms came from the
    street's read without it. A crossing's control, model, terms and grade must come from one classification."""

    def test_stairway_leg_doesnt_unstop_an_all_way(self):
        net = toy_with_stairway()
        c = net.crossing(0, 2, (2, 3, 4))   # the panel's group: every B St block at the corner, stairway included
        self.assertEqual(c["control"], "stop")
        self.assertEqual(c["corner_control"], "all_way")
        self.assertEqual(c["model"], c["terms"]["model"])
        plain = net.crossing(0, 2, (2, 3))
        self.assertEqual((c["grade"], c["model"], c["control"]), (plain["grade"], plain["model"], plain["control"]))

    def test_label_matches_terms_everywhere(self):
        for stopped in (set(), {(k, 2) for k in range(4)}, {(0, 2), (1, 2)}):
            net = toy_with_stairway()
            net.stopped = stopped
            for g in ((2, 3), (2, 3, 4), (2,), (0, 1)):
                c = net.crossing(0 if 0 not in g else 2, 2, g)
                if c.get("grade") is None:
                    continue
                self.assertEqual(c["model"], c["terms"]["model"], (stopped, g))
                self.assertEqual(c["model"], "signal", (stopped, g))   # one scale for every crossing
                self.assertEqual(c["grade"], max(WC.hcm_grade(c["terms"]["score"]), c["terms"].get("wait_grade", 0)),
                                 (stopped, g))
                keys = [x[0] for x in c["terms"]["pts"]]
                self.assertIn("wait" if c["corner_control"] in ("all_way", "side_stop", "signal") else "gap", keys,
                              (stopped, g))


class SideStreet(unittest.TestCase):
    """A side street that ends at a main street, as Boutwell at Bay Shore or Somerset at San Bruno, took the main street's
    grade under its own name (F for A), because a stopped street was read together with the block straight across from it."""

    def test_a_stopped_side_street_keeps_its_own_grade(self):
        import comfort as C
        B = {"cnn": ["1", "2", "3"], "name": ["BAY SHORE BLVD", "BAY SHORE BLVD", "BOUTWELL ST"], "cls": [3, 3, 5], "lanes": [4, 4, 2], "dir": [2, 2, 1], "mph": [30, 30, 25],
             "a": [0, 2, 1], "b": [2, 3, 2], "ft": [400, 400, 300]}
        inputs = {"speed": {"3": [22.0, 18.0, 2020, 1, "count"]}, "signal_nodes": [], "stopped_approaches": [[2, 2]], "outbound_only": []}
        net = WC.WalkCorners.attach(C.ComfortNetwork(B, inputs, {0: 1500.0, 1: 1500.0, 2: 50.0}, {}, walk_role=[False] * 3), markings=None)
        bear, detail = {(0, 2): (0.0,), (1, 2): (1.5,), (2, 2): (3.1,)}, {}      # block 1 of the main street runs straight on from the side street
        self.assertEqual(WC.straight_across((2,), [0, 1, 2], bear, 2), 0)
        corner = WC.corner_grades(B, net, {2: [0, 1, 2]}, bear, detail)
        self.assertEqual(detail[2][2][0], 0, "Boutwell's own A")
        self.assertGreater(detail[2][0][0], 2, "Bay Shore's grade stays with Bay Shore")
        self.assertEqual(corner[2], detail[2][0][0])


class LanesAtTheCrosswalk(unittest.TestCase):
    """The lanes term counts the lanes at the crosswalk where they've been counted, and nothing else moves with them."""

    def net(self):
        import comfort as C
        B = {"cnn": ["1", "2", "3"], "name": ["GEARY BLVD", "GEARY BLVD", "21ST AVE"], "cls": [3, 3, 5], "lanes": [6, 6, 2], "dir": [3, 3, 1], "mph": [30, 30, 25],
             "a": [0, 2, 1], "b": [2, 3, 2], "ft": [400, 400, 300]}
        inputs = {"speed": {}, "signal_nodes": [2], "stopped_approaches": [], "outbound_only": []}
        return WC.WalkCorners.attach(C.ComfortNetwork(B, inputs, {0: 1500.0, 1: 1500.0, 2: 50.0}, {}, walk_role=[False] * 3), markings=None)

    def test_the_traffic_the_width_and_the_wait_stay(self):
        was = self.net().crossing(2, 2, (0, 1))["terms"]
        n = self.net()
        n.lanes_at = {(2, 0): 4, (2, 1): 4}
        now = n.crossing(2, 2, (0, 1))["terms"]
        a, b = ({q[0]: q for q in t["pts"]} for t in (was, now))
        self.assertEqual((a["lanes"][2], b["lanes"][2]), (6, 4))
        self.assertLess(b["lanes"][1], a["lanes"][1])
        self.assertEqual((a["turns"], a["wait"], a["older"][2]), (b["turns"], b["wait"], b["older"][2]))
        self.assertEqual(a["traffic"][2][:2], b["traffic"][2][:2], "the same cars at the same speed, over fewer lanes")

    def test_the_widest_arm_is_the_one_crossed_and_an_uncounted_one_keeps_its_own(self):
        n = self.net()
        n.lanes_at = {(2, 0): 4}
        self.assertEqual(n.lanes_crossed(2, (0, 1)), 6)
        self.assertEqual(n.lanes_crossed(2, (0,)), 4)

    def test_every_time_of_day_uses_them(self):
        n = self.net()
        n.lanes_at = {(2, 0): 4, (2, 1): 4}
        self.assertEqual(n.with_changes(factor=[.5] * 3, tod=True).crossing(2, 2, (0, 1))["lanes"], 4)

    def test_a_file_that_doesnt_fit_the_streets_fails(self):
        import json
        import tempfile
        B = self.net().B
        with tempfile.NamedTemporaryFile("w", suffix=".json") as f:
            json.dump({"rows": [[2, "1", 4, "osm", 0, 6]]}, f)
            f.flush()
            self.assertEqual(WC.load_lanes(B, f.name), {(2, 0): 4})
            f.seek(0)
            json.dump({"rows": [[3, "1", 4, "osm", 0, 6]]}, f)
            f.flush()
            with self.assertRaises(ValueError):
                WC.load_lanes(B, f.name)


class Terms(unittest.TestCase):
    """Bryan, 2026-12-09: "tool should show where the grade comes from and how each element in the details affect the
    grade". Each graded crossing carries its score on its own model's scale and every input's points, which add to the
    score, and the score's band on that model's cutoffs is the grade the crossing gets, unless its wait for a gap grades
    worse (THE WAIT GRADE)."""

    def check(self, c, model):
        t = c["terms"]
        self.assertEqual(t["model"], model)
        self.assertAlmostEqual(sum(x[1] for x in t["pts"]), t["score"], delta=0.01)
        # the grade's band holds the score, or the wait for a gap sets a worse grade (THE WAIT GRADE)
        self.assertEqual(c["grade"], max(WC.hcm_grade(t["score"]), t.get("wait_grade", 0)))
        return {x[0]: x for x in t["pts"]}

    def test_uncontrolled_gap(self):
        import math
        net = WC.WalkCorners.attach(TC.toy(), markings={"legs": [[2, 2, 1.0], [3, 2, 1.0]], "continental_nodes": [],
                                                        "ntor_signal_nodes": []})
        net.stopped = set()
        c = net.crossing(0, 2, (2, 3))
        p = self.check(c, "signal")
        # the same HCM table as a signal, the wait for a gap in place of the signal wait
        self.assertEqual([x[0] for x in c["terms"]["pts"]], ["base", "lanes", "turns", "traffic", "gap", "older"])
        self.assertAlmostEqual(p["gap"][1], 0.0401 * math.log(max(1.0, c["signal"]["delay_s"])), places=3)
        self.assertEqual(p["gap"][2], WC.shown_wait(c["signal"]["delay_s"]))
        # the older residents' points: the all-ages wait's rise over the 3.5 ft/s wait (OLDER WALKERS)
        self.assertAlmostEqual(p["older"][1], 0.0401 * (math.log(c["signal"]["wait_all_s"]) -
                                                        math.log(max(1.0, c["signal"]["delay_s"]))), places=3)
        self.assertGreater(p["older"][1], 0.0)
        self.assertIsNone(p["older"][2][2])   # no walk time
        self.assertGreater(c["terms"]["wait65"], p["gap"][2])

    def test_signal_hcm(self):
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        net.signal.add(2)
        c = net.crossing(0, 2, (2, 3))
        p = self.check(c, "signal")
        self.assertEqual(set(p), {"base", "lanes", "turns", "traffic", "wait", "older"})
        import math
        import signal_comfort as S
        self.assertAlmostEqual(p["base"][1], S.HCM_CONST)
        self.assertAlmostEqual(p["lanes"][1], S.HCM_W_COEF * 4 ** S.HCM_W_EXP, places=3)
        self.assertEqual(p["lanes"][2], 4)
        # the wait is lib/corner_waits.py's, the one the convenience map charges (test_comfort_convenience_waits.py)
        self.assertAlmostEqual(p["wait"][1], S.HCM_D_COEF * math.log(c["wait_s"]), places=3)
        self.assertAlmostEqual(p["older"][1], c["senior_pts"], places=3)

    def test_all_way_terms(self):
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        net.stopped = {(k, 2) for k in range(4)}
        c = net.crossing(0, 2, (2, 3))
        p = self.check(c, "signal")
        self.assertEqual(p["wait"][1], 0.0)    # no signal cycle at a stop sign
        self.assertEqual(p["older"][1], 0.0)   # no walk time to finish in


if __name__ == "__main__":
    unittest.main()
