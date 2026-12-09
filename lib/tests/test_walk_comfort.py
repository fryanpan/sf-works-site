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
        # the HCM score has no marking term, so a marked crosswalk grades the same as an unmarked one
        self.assertEqual(marked.crossing(0, 2, (2, 3))["grade"], plain.crossing(0, 2, (2, 3))["grade"])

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
        # the HCM's wait for a gap: tc = L / 3.5 + 3, dp = (1/v)(e^(v tc) - v tc - 1), v the crossed street's 900 an hour
        v, tc = 900 / 3600.0, sig["width_ft"] / 3.5 + 3.0
        dp = (math.exp(v * tc) - v * tc - 1) / v
        self.assertAlmostEqual(sig["delay_s"], dp, places=6)
        self.assertAlmostEqual(sig["Fdelay"], 0.0401 * math.log(max(1.0, dp)), places=6)
        self.assertEqual(sig["senior_pts"], 0.0)   # no walk phase, no seniors' term
        self.assertAlmostEqual(c["terms"]["score"], sig["score"], places=3)
        self.assertEqual(c["grade"], max(WC.hcm_grade(sig["graded_score"]), WC.gap_wait_grade(dp)))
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
    """Fable review of t-nmBcy8NB7Iyo, 2026-12-09: "side_stop" is the stopped approach, yet crossing it took the wait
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
        # a big street's stop sign at a corner that isn't an all-way stop reads as not stopping it, in a mixed read too
        net.B["lanes"][2] = 4
        net.vol[2] = 1200.0
        self.assertEqual(net.gap_legs(2, (2, 3)), (2, 3))


class Beacons(unittest.TestCase):
    """Fable review of t-nmBcy8NB7Iyo: active flashing beacons (DataSF ybh5-27n2 BEACON - RRFB and the like) are their
    own control, "beacon": the crossing keeps its score and gets no wait grade."""

    def test_beacon_keeps_the_score_and_has_no_wait_grade(self):
        net = WC.WalkCorners.attach(TC.toy(), markings=None)
        net.stopped = set()
        net.beacon = {2}
        c = net.crossing(0, 2, (2, 3))
        self.assertEqual(c["corner_control"], "beacon")
        self.assertIn("gap", [x[0] for x in c["terms"]["pts"]])
        self.assertNotIn("wait_grade", c["terms"])
        self.assertEqual(c["grade"], WC.hcm_grade(c["signal"]["graded_score"]))
        plain = WC.WalkCorners.attach(TC.toy(), markings=None)
        plain.stopped = set()
        u = plain.crossing(0, 2, (2, 3))
        self.assertEqual(u["grade"], 5)   # the same crossing with no beacon grades F on the wait
        self.assertAlmostEqual(u["terms"]["score"], c["terms"]["score"], places=6)


class ShownWait(unittest.TestCase):
    """Fable review of t-nmBcy8NB7Iyo: 48 rows printed a wait on a cutoff beside the worse grade ("45 s, grade F" for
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
            shown = {x[0]: x[2] for x in c["terms"]["pts"]}["gap"]
            self.assertEqual(WC.gap_wait_grade(shown), c["terms"]["wait_grade"], v)
            self.assertEqual(c["hcm_wait_s"], shown)


class ComfortSignals(unittest.TestCase):
    """Fable review of t-nmBcy8NB7Iyo: the Comfort Map missed the other corners of signal complexes, pedestrian hybrid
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

    def test_rrfb_is_a_beacon_with_no_wait_grade(self):
        import signal_sets as SS
        net = TC.toy()
        net.stopped = set()
        add, beacon = SS.comfort_controls(net.B, self.PTS, set(), self.rows("BEACON - RRFB"))
        self.assertEqual((add, beacon), (set(), {2}))
        net.beacon = beacon
        net = WC.WalkCorners.attach(net, markings=None)
        c = net.crossing(0, 2, (2, 3))
        self.assertEqual(c["corner_control"], "beacon")
        self.assertNotIn("wait_grade", c["terms"])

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
        self.assertEqual(p["older"][1], 0.0)
        self.assertIsNone(p["older"][2][2])   # no walk time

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
