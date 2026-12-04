#!/usr/bin/env python3
"""Tests that the crash fix map keeps a spot or site study's effect to the places its study measured.

    python3 lib/tests/test_fix_scope.py

Shows analysis/crash-profiles/fix-map.py's share parser refusing a text that limits the reach to a treated area,
reading "H / K of BH / BK" as H of BH and K of BK, and check_study_scope stopping the run when a site-scoped fix
reaches a crash outside its study's place, when a step carries a figure of its own, and when the camera network's
reach is wider than the corridors its priced locations cover. No data is read: the crashes are made up here.
"""
import importlib.util
import itertools
import pathlib
import re
import sys
import types
import unittest

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "lib"))
HERE = ROOT / "analysis" / "crash-profiles"


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


FM = _load("fix_map", HERE / "fix-map.py")
FR = _load("fix_reach", HERE / "fix-reach.py")


def crashes(tag_sets):
    """A stand-in for fix-map's Crashes: one crash per tag set, with fix-reach.py's own place expression evaluator."""
    return types.SimpleNamespace(fr=FR, tags=[set(t) for t in tag_sets], case=["c%d" % i for i in range(len(tag_sets))])


def factors(ix):
    return {q: (list(ix), [0.9] * len(ix), [0.9] * len(ix)) for q in FM.Q}


class FakeReach(object):
    def __init__(self, scale, corridor=9.9, ac=232.1):
        self.cfg = {FM.CAMERA_NETWORK: {"share_scale": scale}}
        self.data = {"units": {"speed_camera_corridor_miles": {"value": corridor},
                               "arterial_collector_miles": {"value": ac}}}


class ShareText(unittest.TestCase):
    def test_treated_area_only_is_not_computed(self):
        t = ("Only the treated area | residential 1,010 / 102 + collector 828 / 86 = 1,838 of 2,491 hurt and 188 of "
             "274 KSI people on these street classes")
        sh, sk, why = FM.parse_share(t, 2491, 274, None, {})
        self.assertIsNone(sh)
        self.assertIn("narrower", why)

    def test_hurt_and_ksi_over_both_totals(self):
        sh, sk, _ = FM.parse_share("lane change, merge, pass, entering 873 / 31 of 3,974 / 208 (size_families)",
                                   3974, 208, None, {})
        self.assertAlmostEqual(sh, 873 / 3974)
        self.assertAlmostEqual(sk, 31 / 208)

    def test_hurt_ksi_killed_over_both_totals(self):
        sh, sk, _ = FM.parse_share("turning left 873 / 31 / 5 of 3,974 / 208 (size_families)", 3974, 208, None, {})
        self.assertAlmostEqual(sh, 873 / 3974)
        self.assertAlmostEqual(sk, 31 / 208)

    def test_lead_with_no_tail(self):
        sh, sk, _ = FM.parse_share("turning left 873 / 31 of 3,974 people hurt", 3974, 208, None, {})
        self.assertAlmostEqual(sh, 873 / 3974)
        self.assertNotAlmostEqual(sk or 0, 31 / 3974)

    def test_plain_a_of_b_unchanged(self):
        sh, sk, _ = FM.parse_share("going straight 3,658 / 247: 3,658 of 4,611 hurt and 247 of 298 KSI people",
                                   4611, 298, None, {})
        self.assertAlmostEqual(sh, 3658 / 4611)
        self.assertAlmostEqual(sk, 247 / 298)


class MobileSites(unittest.TestCase):
    def test_half_a_kilometre(self):
        import collections
        grid = collections.defaultdict(list)
        FR.add_mobile_site(grid, 10000.0, 10000.0)
        self.assertTrue(FR.near_mobile_site_xy(grid, 10000.0 + 1600, 10000.0))
        self.assertFalse(FR.near_mobile_site_xy(grid, 10000.0 + 1700, 10000.0))
        self.assertTrue(FR.near_mobile_site_xy(grid, 10000.0 - 1131, 10000.0 - 1131))   # 1,600 ft on a diagonal
        self.assertFalse(FR.near_mobile_site_xy(grid, 10000.0 + 1203, 10000.0 + 1203))  # 1,701 ft


class StudyScope(unittest.TestCase):
    def test_inside_scope_passes(self):
        c = crashes([{"mobile_site_500m", "intersection"}, {"mobile_site_500m", "midblock"}])
        FM.check_study_scope("rotating-mobile-camera-coverage", None, factors([0, 1]), c, True)

    def test_crash_beyond_study_place_stops_the_run(self):
        # a crash more than 0.5 km from any site, and one in today's camera corridors
        c = crashes([{"mobile_site_500m"}, {"midblock"}, {"mobile_site_500m", "camera_corridor"}])
        with self.assertRaises(SystemExit) as e:
            FM.check_study_scope("rotating-mobile-camera-coverage", None, factors([0, 1, 2]), c, True)
        self.assertIn("2 crashes outside", str(e.exception))

    def test_hierarchy_never_reaches_a_collector(self):
        c = crashes([{"residential"}, {"collector"}])
        with self.assertRaises(SystemExit):
            FM.check_study_scope("street-hierarchy-through-network", None, factors([0, 1]), c, True)
        FM.check_study_scope("street-hierarchy-through-network", None, factors([0]), c, True)

    def test_step_with_a_figure_stops_the_run(self):
        step = sorted(FM.STEP_IDS)[0]
        with self.assertRaises(SystemExit):
            FM.check_study_scope(step, None, None, crashes([]), True)
        FM.check_study_scope(step, None, None, crashes([]), False)

    def test_equipment_fix_with_a_figure_stops_the_run(self):
        with self.assertRaises(SystemExit):
            FM.check_study_scope("bike-running-lights", None, None, crashes([]), True)

    def test_camera_network_reach_no_wider_than_its_corridors(self):
        c = crashes([{"arterial"}])
        want = FM.camera_network_scale(FakeReach(1.0).data["units"])
        self.assertLess(want, 1.0)
        FM.check_study_scope(FM.CAMERA_NETWORK, FakeReach(round(want, 4)), factors([0]), c, True)
        with self.assertRaises(SystemExit):
            FM.check_study_scope(FM.CAMERA_NETWORK, FakeReach(1.0), factors([0]), c, True)

    def test_reach_json_matches_the_scope_table(self):
        cfg = FM.load(FM.REACH_FILE)["fixes"]
        for cid, (expr, _) in FM.STUDY_SCOPE.items():
            self.assertIn(cid, cfg, cid)
            place = cfg[cid]["place"]
            # every crash the placed expression can reach satisfies the study's: tried on every mix of their tags
            toks = sorted({t.lstrip("!") for e in (place, expr) for t in re.split(r"[&|]", e)})
            for bits in itertools.product((0, 1), repeat=len(toks)):
                one = {t for t, b in zip(toks, bits) if b}
                if FR.evaluate(place, one):
                    self.assertTrue(FR.evaluate(expr, one), (cid, place, sorted(one)))
        self.assertNotIn("share_scale", cfg[FM.CAMERA_NETWORK])   # computed in fix-map.py, never hand-copied

    def test_camera_network_counts_new_locations_only(self):
        self.assertEqual(FM.camera_network_locations(), 497)
        self.assertAlmostEqual(FM.camera_network_scale(FakeReach(1.0).data["units"]), 0.6707, places=3)

    def test_spot_fix_with_no_place_stops_the_run(self):
        with self.assertRaises(SystemExit):
            FM.check_study_scope("some-corner-fix", FakeReach(1.0), None, crashes([]), True, "corner")
        FM.check_study_scope("some-corner-fix", FakeReach(1.0), None, crashes([]), True, None)
        FM.check_study_scope("some-corner-fix", FakeReach(1.0), None, crashes([]), False, "corner")


if __name__ == "__main__":
    unittest.main()
