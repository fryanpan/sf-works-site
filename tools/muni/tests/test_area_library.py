"""The area scenario planner's lever libraries (tools/muni/area-scenarios/): one routing limit and one slow-trip limit for
every neighborhood but Treasure Island, and the page files' compact lists read back as written."""
import json
import pathlib
import sys
import unittest
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import paths  # noqa: E402

LIB = paths.load("area-scenario-library.py", "area_scenario_library")
BUILD = paths.load("area-scenario-build.py", "area_scenario_build")
AREAS = [json.loads(p.read_text()) for p in sorted((ROOT / "out/muni-area-scenarios/library").glob("*.json")) if not p.name.endswith(".timing.json")]


def slower(L):
    return L["params"]["slower_pairs"] / ((len(L["base"]["work"]) + len(L["base"]["high"])) * len(L["variants"]))


class Library(unittest.TestCase):
    def test_only_treasure_island_has_another_limit_on_slower_trips(self):
        self.assertEqual(LIB.MAX_SLOWER, 0.01)
        self.assertEqual(LIB.MAX_SLOWER_IN, {"Treasure Island": 0.02})
        self.assertEqual(len(AREAS), 41)
        for L in AREAS:
            self.assertLessEqual(slower(L), 0.02 if L["area"] == "Treasure Island" else 0.01, L["area"])

    def test_the_readme_has_the_traced_count(self):
        n = next(L["params"]["slower_pairs"] for L in AREAS if L["area"] == "Treasure Island")
        self.assertIn("It has %d of 1,674" % n, (ROOT / "tools/muni/area-scenarios/README.md").read_text())

    def test_every_library_is_routed_to_ninety_minutes(self):
        self.assertEqual({L["params"]["max_minutes"] for L in AREAS}, {LIB.LIMIT_MIN})
        self.assertEqual(LIB.LIMIT_MIN, BUILD.ROUTED_MIN)


class Compact(unittest.TestCase):
    def test_a_list_of_changes_reads_back_the_same(self):
        rows = [(0, 26), (2, None), (11, 0), (4000, 89.5)]
        self.assertEqual(BUILD.rows_of(json.loads(json.dumps(BUILD.flat(rows[::-1])))), rows)
        self.assertEqual(BUILD.rows_of(BUILD.flat([])), [])


if __name__ == "__main__":
    unittest.main()
