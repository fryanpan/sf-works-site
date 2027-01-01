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

    def test_every_letter_can_come_out(self):
        # a 10 ft sidewalk, a 12 ft lane, 30 mph and more and more cars in the lane; the A is a quiet street with parked cars
        self.assertEqual(G.letter(G.score(10, 12, 50, 1, 20, parked=.4)), 0)
        self.assertEqual([G.LETTERS[G.letter(G.score(10, 12, v, 1, 30))] for v in (200, 500, 800, 1200, 1600)], list("BCDEF"))

    def test_each_direction_of_a_two_way_or_divided_street_carries_half_the_cars(self):
        args = dict(sidewalk_ft=8, curb_ft=40, parked=0, bike_ft=0, mph=30)
        one = G.block_score(lanes=1, sides=1, divided=False, cars_both=400, **{**args, "curb_ft": 20})
        self.assertAlmostEqual(G.block_score(lanes=2, sides=2, divided=False, cars_both=800, **args), one)
        self.assertAlmostEqual(G.block_score(lanes=1, sides=1, divided=True, cars_both=800, **{**args, "curb_ft": 20}), one)


class TheCause(unittest.TestCase):
    calm = dict(sidewalk_ft=12, curb_ft=60, lanes=2, sides=2, divided=False, parked=.5, bike_ft=0, cars_both=60, mph=18)

    def test_names_the_one_input_that_is_bad(self):
        for bad, cause in (({"cars_both": 2400}, "H"), ({"cars_both": 500}, "T"), ({"mph": 45}, "S"), ({"parked": 0}, "P"), ({"sidewalk_ft": 2}, "W"), ({"curb_ft": 34}, "L")):
            self.assertEqual(G.main_cause(**{**self.calm, **bad}), cause, bad)

    def test_a_calm_block_has_nothing_to_drop(self):
        self.assertEqual({round(v, 9) for v in G.drops(**self.calm).values()}, {0})

    def test_parked_cars_need_room(self):
        alley = {**self.calm, "curb_ft": 14, "lanes": 1, "sides": 1, "parked": 0}
        self.assertEqual(G.drops(**alley)["P"], 0)

    def test_every_block_below_an_a_names_the_input_that_lowers_it_most(self):
        """Each block's score worked out again with one input at a time put back to a calm street's: the cause is the one that helps most."""
        seen, real = [], G.main_cause

        def spy(**b):
            seen.append((b, real(**b)))
            return seen[-1][1]
        with mock.patch.object(G, "main_cause", spy):
            doc = json.loads(T.texts()[0]["block-grades.json"])
        C = G.CALM
        for b, cause in seen:
            s = G.block_score(**b)
            self.assertGreater(G.letter(s), 0)
            fix = {"cars": {"cars_both": min(b["cars_both"], C["cars"] * (2 if b["divided"] or b["sides"] == 2 else 1))}, "mph": {"mph": min(b["mph"], C["mph"])},
                   "sidewalk": {"sidewalk_ft": max(b["sidewalk_ft"], C["sidewalk"])}, "lane": {"least_lane": C["lane"]}}
            drop = {k: s - G.block_score(**{**b, **v}) for k, v in fix.items()}
            named = {"H": "cars", "T": "cars", "S": "mph", "W": "sidewalk", "L": "lane"}.get(cause)
            if named:
                self.assertAlmostEqual(drop[named], max(drop.values()), 9)
                self.assertGreater(drop[named], 0)
        for p, row in doc["hcm"].items():
            self.assertEqual([c != "-" for c in doc["cause"][p]], [c in "BCDEF" for c in row])
            self.assertLessEqual(set(doc["cause"][p]), set(doc["causes"]) | {"-"})
        self.assertEqual(len(seen), sum(c in "BCDEF" for row in doc["hcm"].values() for c in row))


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

    def test_too_many_cars_in_a_lane_needs_a_reason(self):
        named = T.load(T.BUSY)
        self.assertEqual(T.hard_checks({"1": 900}, {"1": 3}, named), [])
        self.assertEqual(len(T.hard_checks({"1": 901}, {"1": 3}, named)), 1)
        self.assertEqual(T.hard_checks({"1": 901}, {"1": 3}, {"cars": {"1": [950, "why"]}, "grades": {}, "narrow": {}}), [])
        self.assertEqual(len(T.hard_checks({"1": 951}, {"1": 3}, {"cars": {"1": [950, "why"]}, "grades": {}, "narrow": {}})), 1)

    def test_each_named_block_has_a_cap_near_its_figure(self):
        full = {}
        with mock.patch.object(T, "hard_checks", lambda f, w, n, t: full.update(f) or []):
            T.texts()
        for c, (most, why) in T.load(T.BUSY)["cars"].items():
            self.assertTrue(full[c] <= most <= 1.25 * full[c] and why, (c, full[c], most))

    def test_lanes_that_dont_fit_between_the_curbs_need_a_reason(self):
        none = {"cars": {}, "grades": {}, "narrow": {}}
        self.assertEqual(len(T.hard_checks({}, {}, none, {"1": 8.9})), 1)
        self.assertEqual(T.hard_checks({}, {}, {**none, "narrow": {"1": [8.9, "why"]}}, {"1": 8.9}), [])
        self.assertEqual(len(T.hard_checks({}, {}, {**none, "narrow": {"1": [8.9, "why"]}}, {"1": 7.6})), 1)     # a lane added to a named block

    def test_a_lane_too_many_is_caught(self):
        curbs, net = T.load(T.CURBS)["blocks"], T.network()
        i = net.ix["5817000"]      # Franklin, Myrtle to Geary: three lanes between curbs 50 feet apart, so six take 54
        net.B["lanes"][i] += 3
        bad = T.build(net, json.loads(OUT["sidewalks.json"]), curbs, self.periods())[1]
        self.assertEqual([b.split()[0] for b in bad if "feet for each lane" in b], ["5817000"])
        j = net.ix["5174000"]      # Ellis is named already, at six lanes, and a seventh is caught too
        net.B["lanes"][j] += 1
        bad = T.build(net, json.loads(OUT["sidewalks.json"]), curbs, self.periods())[1]
        self.assertEqual([b.split()[0] for b in bad if "feet for each lane" in b], ["5817000", "5174000"])

    def test_an_e_needs_a_reason_and_an_f_never_passes(self):
        named = {"cars": {}, "grades": {str(k): "why" for k in range(9)}, "narrow": {}}
        self.assertEqual(T.hard_checks({}, {"1": 4}, named), [])
        self.assertEqual(len(T.hard_checks({}, {"1": 4}, {"cars": {}, "grades": {}, "narrow": {}})), 1)
        self.assertEqual(len(T.hard_checks({}, {str(k): 4 for k in range(6)}, named)), 1)
        self.assertEqual(len(T.hard_checks({}, {"1": 5}, named)), 1)

    def test_lane_cars(self):
        b = dict(cars_both=1200, divided=False)
        self.assertEqual([T.lane_cars({**b, "lanes": n, "sides": s, "divided": d}) for n, s, d in ((2, 1, False), (2, 2, False), (2, 1, True))], [600, 600, 300])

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
