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


class OneWaitRule(unittest.TestCase):
    """Today's minutes and a change's saving count the first wait the same way (planner-settings.json)."""
    def trip(self, rule, adj, g):
        MM = object.__new__(BUILD.MapTrips)
        MM.cost = 0.65
        MM.rule, MM.wi, MM.R = rule, {(0, 1): 0}, {"car_moving": [9]}
        MM.TO, MM.A, MM.legs = {"work": [40]}, {"work": [adj]}, {"w": {"0": g}, "h": {}}
        BUILD.CM.MADJ = {"on": 1}
        return MM.waits("w", 0, 1)

    G = {"min": 41.0, "adj": None, "legs": [["WALK", "", [], "", 10.0, 0.0], ["BUS", "15", [], "", 20.0, 4.0], ["BUS", "22", [], "", 3.0, 2.0]]}

    def test_today_is_counted_by_the_rule(self):
        adj = [1.0, 2.0, 0.5, -4.7]   # excess wait, crowding, crowding on MTC's bands, timed arrival
        up, timed = self.trip("show-up", adj, self.G), self.trip("timed", adj, self.G)
        self.assertEqual((up["muni"], timed["muni"]), (43.5, 38.8))   # 40 whole minutes read as 40.5
        self.assertAlmostEqual(up["wait"], 9.0)     # 41 less 33 of walking and riding, and 1 of excess wait
        self.assertAlmostEqual(timed["wait"], 4.3)  # and less the 4.7 the map takes off
        self.assertEqual((up["hold"], timed["hold"], up["rides"]), (0.0, 4.7, ["15", "22"]))

    def test_a_timed_saving_is_only_past_the_wait_the_map_counts(self):
        f = BUILD.timed_minutes
        self.assertEqual(f(40, 36, 3, 6.7, 4.7, ["15"], "15"), 40)            # 4 minutes off a 6.7 minute wait the map counts as 2
        self.assertAlmostEqual(f(40, 34, 3, 6.7, 4.7, ["15"], "15"), 38.7)
        self.assertEqual(f(40, 36, 3, 6.7, 4.7, ["22", "15"], "15"), 36)      # a transfer's wait was never timed
        self.assertAlmostEqual(f(40, 36, 1.5, 15, 13, ["15"], "15"), 40)      # still every 20 minutes: still timed
        self.assertEqual(f(40, 36, 3, 4, 0, ["8"], "8"), 36)                  # a frequent line
        self.assertEqual(f(40, 42, 3, 6.7, 4.7, ["15"], "15"), 42)

    def test_the_gap_rule_adds_to_today_and_to_a_saving_alike(self):
        from lib import first_wait as F
        up, gap = self.trip("show-up", [1.0, 2.0, 0.5, -4.7], self.G), self.trip("gap", [1.0, 2.0, 0.5, -4.7], self.G)
        self.assertAlmostEqual(gap["half"], 6.0)                    # 8 minutes of waits, 2 of them for the 22
        self.assertAlmostEqual(gap["muni"] - up["muni"], 1.8)       # 0.65 x 12 = 7.8 in place of 6
        self.assertAlmostEqual(gap["wait"] - up["wait"], 1.8)
        f = lambda after, k, line, cost=0.65: round(F.felt_after(40, after, k, line, ["15", "22"], 6.0, cost), 6)   # noqa: E731
        self.assertEqual(f(37, 2, "15"), 36.1)          # a gap 6 minutes shorter saves 3.9, not 3
        self.assertEqual(f(39, 2, "15"), 38.7)          # another bus already covered most of it
        self.assertEqual(f(37, 2, "22"), 37)            # a transfer counts as before
        self.assertEqual(f(37, 2, "8"), 37)             # a line the trip doesn't use today
        self.assertEqual(f(41, 2, "15"), 41)
        self.assertEqual(f(37, 2, "15", 0.5), 37)       # at 0.5 the rule is half the gap
        self.assertAlmostEqual(f(34, 1e9, "15") , 40 - 7.8)   # with no gap left, all of 0.65 x 12 is saved

    def test_the_gap_has_no_cap(self):
        from lib import first_wait as F
        self.assertAlmostEqual(30 + F.extra(30), 0.65 * 60)


if __name__ == "__main__":
    unittest.main()
