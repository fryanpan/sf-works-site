#!/usr/bin/env python3
"""Tests for the Street Roles Map's calm shares: the role rules (tools/street-roles/street-roles.py role_effect(),
calm_state()), the crossing table the page runs (lib/calm.py crossing_table(), hits_from_table(), volume_limit())
against CalmNetwork.hits() on a made-up network, and the build's check failing on a bad calm.json.

    python3 lib/tests/test_street_roles_calm.py

No network. The last test reads the tracked streets.json and commutes.json, and a calm.json written in the test.
"""
import importlib.util
import json
import os
import random
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, ROOT)
from lib import calm as CALM  # noqa: E402

_spec = importlib.util.spec_from_file_location("street_roles", os.path.join(ROOT, "tools", "street-roles", "street-roles.py"))
SR = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(SR)

LTN, SLOW_F = 0.68, 0.434


def block(t=2, lanes=2, d=1, mph=25, plan="", muni=0):
    return {"t": t, "l": lanes, "d": d, "s": mph, "p": plan, "m": muni}


def network(vol, stopped=(), signal=(), raw=None):
    """A Street: A ST runs 0 -1- 1 -2- 2 -3- 3 (blocks 0, 1, 2 west to east). B ST crosses at corner 1 (blocks 3 and 4,
    two-way); C ST crosses at corner 2 as a one-way pair (blocks 5 and 6). E ST meets corner 2 too (block 7, two-way,
    no volume figure). vol: {block: two-way peak vehicles an hour}."""
    names = ["A ST", "A ST", "A ST", "B ST", "B ST", "C ST", "C ST", "E ST"]
    a = [0, 1, 2, 1, 1, 2, 2, 2]
    b = [1, 2, 3, 4, 5, 6, 7, 8]
    n = len(names)
    B = {"cnn": [str(100 + i) for i in range(n)], "name": names, "cls": [5] * n, "mph": [25] * n, "dir": [1] * n,
         "lanes": [2, 2, 2, 2, 2, 1, 1, 2], "a": a, "b": b, "ft": [400] * n}
    turns = [[0, 1, 1, 30.0], [1, 2, 2, 20.0], [1, 1, 0, 5.0], [3, 1, 4, 7.0]]
    inputs = {"speed": {}, "humped": [], "signal_nodes": list(signal), "stopped_approaches": [list(x) for x in stopped],
              "outbound_only": [[5, 2], [6, 7]], "modes": {"bike": {"turns": turns}, "walk": {"turns": turns}}}
    raw = raw or [2] * n
    return CALM.CalmNetwork(B, raw, raw, [False] * n, ({}, {}), set(), inputs, dict(vol))


class VolumeLimit(unittest.TestCase):
    def test_delay_at_the_limit_is_the_threshold(self):
        for tc in (5.0, 9.4, 14.0, 22.0):
            lim = CALM.volume_limit(tc)
            self.assertAlmostEqual(CALM.hcm_delay(lim, tc), CALM.CROSS_DELAY, places=6)
            self.assertLessEqual(CALM.hcm_delay(lim * 0.999, tc), CALM.CROSS_DELAY)
            self.assertGreater(CALM.hcm_delay(lim * 1.001, tc), CALM.CROSS_DELAY)

    def test_a_longer_crossing_takes_less_traffic(self):
        self.assertGreater(CALM.volume_limit(8.0), CALM.volume_limit(16.0))


class CrossingTable(unittest.TestCase):
    def check_same(self, C, factor):
        for m in ("bike", "walk"):
            turns = C.turns(m)
            want = C.hits(m, turns, {"block_traffic": {i: f for i, f in enumerate(factor) if f != 1.0}})
            got = CALM.hits_from_table(CALM.crossing_table(C, m, turns), [C.cross_v.get(i, 0) for i in range(C.n)], factor, C.n)
            for i in range(C.n):
                self.assertAlmostEqual(got[i], want[i], places=9, msg="%s block %d factor %s" % (m, i, factor))

    def test_matches_hits_on_random_traffic_and_factors(self):
        rng = random.Random(7)
        for _ in range(300):
            vol = {k: rng.uniform(50, 900) for k in (3, 4, 5, 6) if rng.random() < 0.85}
            stopped = [(k, p) for k, p in ((3, 1), (4, 1), (5, 2), (0, 1), (1, 2)) if rng.random() < 0.3]
            C = network(vol, stopped=stopped, raw=[rng.choice((1, 2, 3, 4)) for _ in range(8)])
            factor = [rng.choice((1.0, 0.68, 1.04, 0.434)) for _ in range(C.n)]
            self.check_same(C, factor)
            self.check_same(C, [1.0] * C.n)

    def test_a_factor_moves_a_crossing_across_the_limit(self):
        lanes = 2
        tc_walk = (CALM.LANE_FT * lanes + CALM.PARK_FT) / CALM.WALK_FPS + CALM.WALK_TS
        lim = CALM.volume_limit(tc_walk)
        C = network({3: lim * 1.2, 4: lim * 0.5})
        table = CALM.crossing_table(C, "walk", C.turns("walk"))
        vol = [C.cross_v.get(i, 0) for i in range(C.n)]
        busy = CALM.hits_from_table(table, vol, [1.0] * C.n, C.n)
        quiet = CALM.hits_from_table(table, vol, [1.0, 1.0, 1.0, LTN, LTN, 1.0, 1.0, 1.0], C.n)
        self.assertEqual(busy[0], 30.0)    # crossing B ST at corner 1 at 1.2 times the limit
        self.assertEqual(quiet[0], 0.0)    # 0.68 of it is under the limit

    def test_a_signal_or_all_way_stop_leaves_the_table(self):
        C = network({3: 5000, 4: 5000}, signal=[1])
        self.assertEqual([r for r in CALM.crossing_table(C, "walk", C.turns("walk")) if r[0] == 0], [])
        C = network({3: 5000, 4: 5000}, stopped=[(3, 1), (4, 1)])
        self.assertEqual([r for r in CALM.crossing_table(C, "walk", C.turns("walk")) if r[0] == 0], [])

    def test_no_volume_and_stress_3_is_always_stressful(self):
        C = network({}, raw=[2, 2, 2, 3, 3, 2, 2, 2])
        table = CALM.crossing_table(C, "walk", C.turns("walk"))
        self.assertEqual([r[2] for r in table if r[0] == 0], [[[-1, [], []]]])
        # block 1 has two turns: west across B ST at corner 1 (stress 3), and east across C ST and E ST at corner 2
        # (no volume, stress 2, so calm and left out)
        self.assertEqual([r[1] for r in table if r[0] == 1], [5.0])


class RoleEffect(unittest.TestCase):
    def test_factors_by_role(self):
        self.assertEqual(SR.role_effect("local", block(), False, LTN, SLOW_F)[0], LTN)
        self.assertEqual(SR.role_effect("through", block(), False, LTN, SLOW_F)[0], SR.BOUNDARY)
        self.assertEqual(SR.role_effect("bike", block(plan="U"), False, LTN, SLOW_F)[0], LTN)
        self.assertEqual(SR.role_effect("bike", block(plan="L"), False, LTN, SLOW_F)[0], 1.0)
        self.assertIsNone(SR.role_effect("walk", block(), False, LTN, SLOW_F))

    def test_new_slow_street(self):
        f, nb, nw, sep, slow = SR.role_effect("bike", block(t=3, plan="H"), False, LTN, SLOW_F)
        self.assertEqual((f, nb, nw, sep, slow), (SLOW_F, 1, 1, False, True))
        # on a Muni line, or two lanes a direction, a shared street isn't a Slow Street
        self.assertFalse(SR.role_effect("bike", block(plan="H", muni=1), False, LTN, SLOW_F)[4])
        self.assertFalse(SR.role_effect("bike", block(plan="H", lanes=4, d=2), False, LTN, SLOW_F)[4])

    def test_a_slow_street_today_keeps_its_traffic_and_speed(self):
        self.assertEqual(SR.role_effect("bike", block(plan="H"), True, LTN, SLOW_F)[0::4], (1.0, False))
        self.assertEqual(SR.role_effect("local", block(), True, LTN, SLOW_F)[0], 1.0)
        self.assertEqual(SR.role_effect("through", block(), True, LTN, SLOW_F)[0], SR.BOUNDARY)

    def test_the_plans_separated_bikeway_counts_whatever_the_role(self):
        for p in ("S", "C", "P"):
            for role in ("through", "local", "bike"):
                e = SR.role_effect(role, block(t=4, lanes=4, d=2, plan=p), False, LTN, SLOW_F)
                self.assertEqual((e[1], e[3]), (1, True))

    def test_a_fast_shared_street_is_no_slow_street(self):
        self.assertFalse(SR.role_effect("bike", block(plan="H", mph=30), False, LTN, SLOW_F)[4])

    def test_a_bike_street_off_the_plan_walks_as_local(self):
        b = block(t=3, lanes=2, d=1, mph=30)
        self.assertEqual(SR.walk_stress("bike", b, True), SR.walk_stress("local", b, True))


class CalmState(unittest.TestCase):
    def setUp(self):
        self.C = network({3: 300})

    def test_todays_effects_give_todays_network(self):
        C = network({3: 300})
        C.peak_b = C.peak_w = [None, 1.5, None, None, None, None, None, None]
        C.bk = [3 if i == 1 else v for i, v in enumerate(C.bk_raw)]
        C.wk = list(C.bk)
        eff = [(1.0, C.bk_raw[i], C.wk_raw[i], False, False) for i in range(C.n)]
        b2, w2, st, factor = SR.calm_state(C, eff, {1: 1.5}, 3.6)
        self.assertEqual(b2, C.bk)
        self.assertEqual(w2, C.wk)
        self.assertEqual(st["block_traffic"], {})

    def test_the_volume_line_moves_with_the_factor(self):
        C = self.C
        eff = [(1.0, 2, 2, False, False)] * C.n
        eff[0] = (LTN, 2, 2, False, False)          # counted at 1.2: 0.68 of it is under the line
        eff[1] = (SR.BOUNDARY, 2, 2, False, False)  # counted at 0.97: 1.04 of it is over
        eff[2] = (SR.BOUNDARY, 2, 2, True, False)   # over, but separated: held for walking only
        b2, w2, st, factor = SR.calm_state(C, eff, {0: 1.2, 1: 0.97, 2: 0.99}, 3.6)
        self.assertEqual((b2[0], w2[0]), (2, 2))
        self.assertEqual((b2[1], w2[1]), (3, 3))
        self.assertEqual((b2[2], w2[2]), (2, 3))
        self.assertEqual(st["separates"], {2})
        self.assertEqual(factor[:3], [LTN, SR.BOUNDARY, SR.BOUNDARY])

    def test_never_rated_worse_than_today_before_the_volume_line(self):
        C = network({}, raw=[1, 2, 2, 2, 2, 2, 2, 2])
        eff = [(1.0, 3, 3, False, False)] * C.n
        b2, w2, _, _ = SR.calm_state(C, eff, {}, 3.6)
        self.assertEqual(b2[0], 1)
        self.assertEqual(w2[0], 1)

    def test_a_new_slow_street_gets_the_speed_cut(self):
        C = self.C
        eff = [(1.0, 2, 2, False, False)] * C.n
        eff[4] = (SLOW_F, 1, 1, False, True)
        _, _, st, _ = SR.calm_state(C, eff, {}, 3.6)
        self.assertEqual(st["cut"], {4: 3.6})


class Check(unittest.TestCase):
    def test_check_fails_on_a_bad_calm_file(self):
        with open(SR.CALM_FILE, encoding="utf-8") as f:
            good = json.load(f)
        bad = json.loads(json.dumps(good))
        bad["w"]["walk"]["local"][0] = 2
        bad["shares"]["bike"]["network"] = 0.01
        keep = SR.CALM_FILE
        with tempfile.TemporaryDirectory() as d:
            SR.CALM_FILE = os.path.join(d, "calm.json")
            try:
                with open(SR.CALM_FILE, "w", encoding="utf-8") as f:
                    json.dump(bad, f)
                with self.assertRaises(SystemExit) as e:
                    SR.check()
                self.assertIn("weights as local", str(e.exception))
                self.assertIn("calm shares out of order", str(e.exception))
                with open(SR.CALM_FILE, "w", encoding="utf-8") as f:
                    json.dump(good, f)
                SR.check()
            finally:
                SR.CALM_FILE = keep


if __name__ == "__main__":
    unittest.main()
