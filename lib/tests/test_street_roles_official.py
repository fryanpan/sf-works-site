#!/usr/bin/env python3
"""Tests for how tools/street-roles/official-sources.py reads Caltrans' road classes, on made-up lines and the tracked file.

    python3 lib/tests/test_street_roles_official.py

No network.
"""
import importlib.util
import json
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
_spec = importlib.util.spec_from_file_location("official_sources", os.path.join(ROOT, "tools", "street-roles", "official-sources.py"))
OS_ = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(OS_)

A, B_ = (-122.42, 37.77), (-122.42, 37.772)   # one block running north


def line(sys_, route, dx=0.0):
    return {"attributes": {"F_System": sys_, "RouteID": route}, "geometry": {"paths": [[(A[0] + dx, A[1]), (B_[0] + dx, B_[1])]]}}


def read(*features):
    return OS_.caltrans({"why": ["art"]}, [[OS_.ft(A), OS_.ft(B_)]], features)[0]


class Caltrans(unittest.TestCase):
    def test_classes_3_and_4(self):
        self.assertEqual([read(line(k, "SF_SF_X ST_P")) for k in (3, 4, 5, 7)], [1, 2, 0, 0])

    def test_a_highway_on_a_city_street_is_a_principal_arterial(self):
        self.assertEqual(read(line(2, "SHS_101._S")), 1)

    def test_a_freeway_over_a_street_leaves_it_alone(self):
        self.assertEqual(read(line(2, "SHS_101._S"), line(7, "SF_SF_13TH ST_P", 0.0001)), 0)
        self.assertEqual(read(line(2, "SHS_101._S"), line(4, "SF_SF_13TH ST_P", 0.0001)), 2)

    def test_interstates_ramps_and_merges_stay_out(self):
        for f in (line(1, "SHS_280._S"), line(2, "RAMP_119475_P"), line(2, "RAMP_YIELD_119475_P"), line(2, "MERGE_101@080_1_P")):
            self.assertEqual(read(f), 0)

    def test_the_tracked_file(self):
        with open(OS_.OUT, encoding="utf-8") as f:
            o = json.load(f)
        got = dict(zip(o["cnn"], o["class"]["caltrans"]))
        for c in ("12016101", "12016201", "12017101", "12017201", "12017202", "12018101", "12018201", "12019101"):
            self.assertEqual(got[c], "1", "South Van Ness %s" % c)
        for c in ("548101", "549101", "550201"):
            self.assertEqual(got[c], "0", "13th under the Central Freeway %s" % c)


if __name__ == "__main__":
    unittest.main()
