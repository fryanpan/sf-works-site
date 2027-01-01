#!/usr/bin/env python3
"""The walking grade of a block: the manual's score, our rule on narrow sidewalks, and the step that writes the map's letters.

    python3 tools/travel/tests/test_block_grades.py
"""
import contextlib, io, json, math, pathlib, sys, tempfile, unittest  # noqa: E401
from unittest import mock
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import paths  # noqa: E402
T = paths.load("block-grades.py")
G = T.G
D, W = (json.loads((T.MAP / f).read_text()) for f in ("block-grades.json", "sidewalks.json"))
OUT, BAD = T.texts()


class TheRule(unittest.TestCase):
    def test_two_feet_under_keeps_its_a_and_three_drops_to_b(self):
        self.assertEqual([G.grade(0, w, 12) for w in (13, 12, 11, 10, 9, 8, 0)], [0, 0, 0, 0, 1, 1, 1])

    def test_nothing_else_moves(self):
        for h in range(1, 6):
            self.assertEqual(G.grade(h, 0, 12), h)
        self.assertEqual(G.grade(0, None, 12), 0)      # a width we don't know
        self.assertEqual(G.grade(0, 3, 0), 0)          # no minimum in the plan
        self.assertIsNone(G.grade(None, 3, 12))


class TheScore(unittest.TestCase):
    def test_worked_by_hand(self):
        # 8 ft sidewalk, 12 ft lane, 400 cars an hour in one lane, 30 mph, no parking and no bike lane. Room: 12 + 8 x (6 - 2.4) = 40.8
        self.assertAlmostEqual(G.score(8, 12, 400, 1, 30), 6.0468 - 1.2276 * math.log(40.8) + 0.91 + 0.36, 9)

    def test_width_counts_to_ten_feet_only(self):
        self.assertEqual(G.score(10, 12, 400, 1, 30), G.score(20, 12, 400, 1, 30))
        self.assertGreater(G.score(5, 12, 400, 1, 30), G.score(10, 12, 400, 1, 30))

    def test_more_cars_and_speed_are_worse_and_parked_cars_and_a_bike_lane_help(self):
        base = G.score(8, 12, 400, 1, 30)
        self.assertGreater(G.score(8, 12, 800, 1, 30), base)
        self.assertGreater(G.score(8, 12, 400, 1, 40), base)
        self.assertLess(G.score(8, 12, 400, 1, 30, parked=.5), base)
        self.assertLess(G.score(8, 12, 400, 1, 30, bike_ft=5), base)

    def test_no_jump_as_a_quiet_street_gets_busier(self):
        s = [G.score(8, 12, v, 1, 25) for v in range(100, 260)]
        self.assertTrue(all(0 < b - a < .02 for a, b in zip(s, s[1:])))

    def test_cutoffs(self):
        self.assertEqual([G.letter(s) for s in (2.0, 2.01, 2.76, 3.51, 4.26, 5.01)], [0, 1, 2, 3, 4, 5])

    def test_each_direction_of_a_two_way_or_divided_street_carries_half_the_cars(self):
        args = dict(sidewalk_ft=8, curb_ft=40, parked=0, bike_ft=0, mph=30)
        one = G.block_score(lanes=1, sides=1, divided=False, cars_both=400, **{**args, "curb_ft": 20})
        self.assertAlmostEqual(G.block_score(lanes=2, sides=2, divided=False, cars_both=800, **args), one)
        self.assertAlmostEqual(G.block_score(lanes=1, sides=1, divided=True, cars_both=800, **{**args, "curb_ft": 20}), one)


class TheStep(unittest.TestCase):
    def test_passes_its_own_checks(self):
        self.assertEqual(BAD, [])

    def test_a_second_run_writes_the_same_bytes(self):
        self.assertEqual(T.texts()[0], OUT)

    def periods(self):
        return {p: T.load(T.MAP / "periods" / (p + ".json")) for p in D["hcm"]}

    def run_on(self, periods):
        return T.build(T.network(), json.loads(OUT["sidewalks.json"]), T.load(T.CURBS)["blocks"], periods)[1]

    def test_bad_traffic_fails_the_checks(self):
        bad = self.periods()
        bad["am"] = {**bad["am"], "vph": [10 * (v or 0) for v in bad["am"]["vph"]]}
        self.assertTrue(any(b.startswith("am:") for b in self.run_on(bad)))
        none = self.periods()
        none["am"] = {**none["am"], "vph": [0] * len(none["am"]["vph"])}
        self.assertTrue(any(b.startswith("am:") for b in self.run_on(none)))

    def test_missing_curb_widths_fail_the_checks(self):
        self.assertTrue(any("no curb width" in b for b in T.build(T.network(), json.loads(OUT["sidewalks.json"]), {}, self.periods())[1]))

    def test_a_failed_check_keeps_both_old_files(self):
        with tempfile.TemporaryDirectory() as d:
            d = pathlib.Path(d)
            for f in OUT:
                (d / f).write_text("old")
            with mock.patch.object(T, "MAP", d), mock.patch.object(T, "texts", lambda: (OUT, ["a bad update"])), mock.patch.object(sys, "argv", ["x"]), \
                    contextlib.redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
                T.main()
            self.assertEqual({(d / f).read_text() for f in OUT}, {"old"})


class TheSitesFile(unittest.TestCase):
    def test_a_letter_for_every_block_at_every_time_of_day(self):
        n = len(T.load(T.MAP / "blocks.json")["nm"])
        self.assertEqual({len(r) for r in D["hcm"].values()} | {len(W["f"])}, {n})
        self.assertEqual(list(D["hcm"]), [p["id"] for p in T.load(T.MAP / "meta.json")["periods"]])
        self.assertEqual(D["under_ft"], G.UNDER_FT)

    def test_it_matches_the_maps_own_traffic(self):
        # a day's refresh that failed this step keeps the last letters, so a few may be a day old
        new = json.loads(OUT["block-grades.json"])
        for p, row in D["hcm"].items():
            self.assertLess(sum(a != b for a, b in zip(row, new["hcm"][p])), .05 * len(row), p)

    def test_the_counts(self):
        least = [W["kinds"][k - 1][1] if k else 0 for k in W["k"]]
        for p, row in D["hcm"].items():
            h = [None if c == "-" else G.LETTERS.index(c) for c in row]
            self.assertEqual(D["counts"][p]["hcm"], [h.count(k) for k in range(6)])
            low = [i for i, v in enumerate(h) if G.grade(v, W["w"][i], least[i]) != v]
            self.assertEqual(D["counts"][p]["lowered"], len(low))
            self.assertTrue(all(row[i] == "A" and least[i] - W["w"][i] >= 3 for i in low))

    def test_no_block_closed_to_cars_is_graded(self):
        net = T.network()
        self.assertTrue(all(c == "-" for i, c in enumerate(D["hcm"]["am"]) if net.car_free_path(i) or net.walk_role[i]))

    def test_the_curb_widths_say_where_they_came_from(self):
        c = T.load(T.CURBS)
        self.assertRegex(c["made"], r"^\d{4}-\d{2}-\d{2}$")
        self.assertEqual({v[1] for v in c["blocks"].values()}, set(c["sources"]))
        self.assertTrue(all(8 <= v[0] <= 200 for v in c["blocks"].values()))


if __name__ == "__main__":
    unittest.main()
