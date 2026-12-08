#!/usr/bin/env python3
"""Tests that the convenience map's "Major grocery store" list holds only full-line supermarkets.

    python3 tools/travel/tests/test_major_grocery_list.py

Bryan, 2026-12-07, on the convenience map: "How does Bi-Rite count as a Major grocery store?" Bi-Rite Market and
Nijiya Market are small specialty markets, not full supermarkets, so they are off MAJOR_GROCERY. T&T Supermarket, a
full-line store that opened recently, is on it (Bryan, same thread: "Also T&T is the new one on the list."). Standard library only.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "lib"))
import unittest  # noqa: E402

from lib import paths  # noqa: E402

CM = paths.load("convenience-map.py")


class MajorGroceryList(unittest.TestCase):
    def test_no_specialty_markets(self):
        for name in ("Bi-Rite Market", "Bi-Rite", "Nijiya Market"):
            self.assertNotIn(name, CM.MAJOR_GROCERY)

    def test_full_line_supermarkets_kept(self):
        for name in ("Safeway", "Trader Joe's", "Whole Foods Market", "Foods Co", "Lucky", "T&T Supermarket"):
            self.assertIn(name, CM.MAJOR_GROCERY)


class NearestNotThird(unittest.TestCase):
    """Bryan, 2026-12-07: "for major grocery and all groceries, you don't go to third nearest. For doctors,
    restaurants, pizza, and coffee, yes do third nearest." """
    def test_groceries_use_nearest(self):
        self.assertNotIn("major", CM.NTH)
        self.assertNotIn("grocery", CM.NTH)

    def test_food_and_doctors_stay_third(self):
        for k in ("clinic", "restaurant", "pizza", "coffee"):
            self.assertEqual(CM.NTH.get(k), 3)


if __name__ == "__main__":
    unittest.main()
