#!/usr/bin/env python3
"""Tests for the Protected bike lanes picture's colours (fix-explorer.py bikeway_colours()): a road closed to cars whose
path the bikeway data draws on one side only is built on both, and no other block's colour changes for it.

    python3 analysis/crash-profiles/tests/test_bikeway_picture.py

No network. Reads the tracked streets.json and components.json."""
import importlib.util
import json
import os
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
_spec = importlib.util.spec_from_file_location("fix_explorer", os.path.join(os.path.dirname(HERE), "fix-explorer.py"))
FE = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(FE)


def read(*p):
    with open(os.path.join(ROOT, "site", "data", *p), encoding="utf-8") as f:
        return json.load(f)


STREETS, BIKEWAYS = read("street-roles", "streets.json"), read("bike-history", "components.json")["blocks"]
CNN = STREETS["blocks"]["cnn"]


class UpperGreatHighway(unittest.TestCase):
    def colours(self, bikeways=BIKEWAYS):
        return dict(zip(CNN, FE.bikeway_colours(STREETS, bikeways)))

    def test_both_sides_are_built(self):
        c = self.colours()
        self.assertEqual((c["6436101"], c["6436201"]), ("b", "b"))

    def test_only_because_the_other_side_is(self):
        c = self.colours({k: v for k, v in BIKEWAYS.items() if k.split(".")[0] != "6436101"})
        self.assertEqual((c["6436101"], c["6436201"]), ("p", "p"))

    def test_every_other_block_keeps_its_own_colour(self):
        own = {k.split(".")[0] for k, v in BIKEWAYS.items() if set(v.get("m", {})) & {"1", "4"}}
        self.assertEqual([k for k, v in self.colours().items() if (v == "b") != (k in own)], ["6436201"])


if __name__ == "__main__":
    unittest.main()
