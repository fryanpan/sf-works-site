#!/usr/bin/env python3
"""Tests for the Street Roles Map's hand-set stretches (tools/street-roles/rulings.json, street-roles.py apply_rulings()):
each one holds over its whole limits, both sides of a divided street included, and no other block's role moves.

    python3 lib/tests/test_street_roles_rulings.py

No network. Reads the tracked streets.json.
"""
import collections
import contextlib
import copy
import importlib.util
import io
import itertools
import json
import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
from lib import local_mains  # noqa: E402

_spec = importlib.util.spec_from_file_location("street_roles", os.path.join(ROOT, "tools", "street-roles", "street-roles.py"))
SR = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(SR)

STREETS = json.load(open(SR.STREETS, encoding="utf-8"))
B = STREETS["blocks"]
ROLE = [STREETS["roles"][r] for r in B["role"]]
AT = {c: i for i, c in enumerate(B["cnn"])}
# Each stretch's street, its role, its number of blocks, and the CNNs at its two ends with the blocks just past them.
WANT = {
    "south-van-ness": ("SOUTH VAN NESS AVE", "through", 26, ["12033000", "12015101", "12015201"], []),
    "mission": ("MISSION ST", "local", 22, ["9128000", "9110000"], ["9129000", "9109101", "9109102", "9109201"]),
    "dolores": ("DOLORES ST", "local", 62, ["4890101", "4890201", "4861101", "4861201"], []),
    "oak": ("OAK ST", "through", 22, ["9770000", "12952000", "9751000"], ["9750000"]),
    "oak-gap": ("OAK ST", "through", 1, ["9750000"], ["9751000"]),   # our choice, to reach Van Ness
    "golden-gate": ("GOLDEN GATE AVE", "through", 18, ["6275000", "6269001", "6269002", "6259000"], ["6276000"]),
    "ninth": ("09TH ST", "through", 11, ["456000", "446000"], ["457000"]),
    "ninth-gap": ("09TH ST", "through", 1, ["457000"], ["456000"]),   # our choice, to fill the gap
    "seventh": ("07TH ST", "local", 8, ["373000", "365000"], ["374000"]),   # the I-80 ramp lands south of Harrison
}


class Rulings(unittest.TestCase):
    def test_each_stretch_holds_over_its_whole_limits(self):
        self.assertEqual({r["id"] for r in SR.load_rulings()}, set(WANT))
        for r in STREETS["rulings"]:
            street, role, n, ends, past = WANT[r["id"]]
            self.assertEqual({ROLE[i] for i in r["blocks"]}, {role}, r["street"])
            self.assertEqual({B["name"][i] for i in r["blocks"]}, {street})
            self.assertEqual(len(r["blocks"]), n, r["street"])
            for c in ends:
                self.assertIn(AT[c], r["blocks"], "%s %s" % (r["street"], c))
            for c in past:
                self.assertNotIn(AT[c], r["blocks"], "%s %s" % (r["street"], c))

    def test_no_other_block_moves(self):
        ruled = {i for r in STREETS["rulings"] for i in r["blocks"]}
        rules = SR.apply_rulings(copy.deepcopy(STREETS), [])["blocks"]
        self.assertEqual([i for i in range(len(ROLE)) if i not in ruled and rules["role"][i] != B["role"][i]], [])
        self.assertFalse(any(w.startswith("set-") for w in rules["why"]))
        # bike streets and stairways are never set by hand
        self.assertEqual([i for i in ruled if STREETS["roles"][rules["role"][i]] not in ("through", "local")], [])

    def test_neighbours_keep_their_roles(self):
        """The streets beside the hand-set ones, blocks by role: a change here is a change of the rules, not a ruling."""
        want = {"GUERRERO ST": {"through": 44, "local": 3}, "SAN JOSE AVE": {"through": 59, "local": 9, "bike": 5},
                "VALENCIA ST": {"bike": 27, "local": 1}, "PAGE ST": {"bike": 20, "local": 1}, "FELL ST": {"through": 24},
                "17TH ST": None, "08TH ST": None, "10TH ST": None, "CHURCH ST": None, "HOWARD ST": None, "TURK ST": None}
        rules = SR.apply_rulings(copy.deepcopy(STREETS), [])["blocks"]
        for name, roles in want.items():
            got = collections.Counter(ROLE[i] for i in range(len(ROLE)) if B["name"][i] == name)
            was = collections.Counter(STREETS["roles"][rules["role"][i]] for i in range(len(ROLE)) if B["name"][i] == name)
            self.assertEqual(got, was, name)
            if roles:
                self.assertEqual(dict(got), roles, name)

    def test_ninth_has_no_local_block_between_through_blocks(self):
        """From the freeway ramp to Market, 9th is through all the way, and the block we added says it's our choice."""
        for c in ("457000", "456000"):
            i = AT[c]
            for end in (B["a"][i], B["b"][i]):
                beside = {ROLE[j] for j in range(len(ROLE)) if B["name"][j] == "09TH ST" and j != i and end in (B["a"][j], B["b"][j])}
                self.assertEqual(beside, {"through"}, c)
            self.assertEqual(ROLE[i], "through", c)

    def test_oak_reaches_a_through_street(self):
        i = AT["9750000"]
        at = {ROLE[j] for j in range(len(ROLE)) if B["name"][j] == "VAN NESS AVE" and {B["a"][i], B["b"][i]} & {B["a"][j], B["b"][j]}}
        self.assertEqual((ROLE[i], at), ("through", {"through"}))

    def test_a_block_we_added_says_so(self):
        ours = {r["id"]: r for r in SR.load_rulings() if r["id"].endswith("-gap")}
        self.assertEqual(set(ours), {"ninth-gap", "oak-gap"})
        for k, r in ours.items():
            self.assertEqual(r["basis"], "our choice")
            self.assertTrue(STREETS["rules"]["set-" + k].startswith("Our choice"), k)

    def test_the_parallel_table_drops_the_streets_we_set(self):
        """demoted names only streets with a block still local beside a bigger one, and kept only streets still through."""
        P = STREETS["parallel"]
        for n in ("SOUTH VAN NESS AVE", "OAK ST", "GOLDEN GATE AVE"):
            self.assertNotIn(n, P["demoted"])
            self.assertIn(n, P["by_rule"]["demoted"])
        self.assertNotIn("DOLORES ST", P["kept"])
        for n, (feet, _) in P["demoted"].items():
            self.assertEqual(feet, sum(f for f, m, w in zip(B["ft"], B["name"], B["why"]) if m == n and w == "par"), n)

    def test_a_card_never_names_a_through_street_that_is_local(self):
        self.assertEqual(SR.unserved_par(STREETS), [])
        self.assertEqual({B["cnn"][i] for i, w in enumerate(B["why"]) if w == "par-set"}, {"4030000", "4031000", "3899000", "7059000"})
        self.assertIn("par-set", STREETS["rules"])

    def test_a_planned_separated_bikeway_counts_whatever_the_role(self):
        """Table 4 alone would rate this local block 3; the plan builds its bikeway either way."""
        b = {"t": 4, "l": 4, "d": 2, "s": 25, "p": "S", "m": 0}
        self.assertEqual([SR.stress_with(r, b) for r in ("through", "local", "bike")], [1, 1, 1])
        self.assertEqual(SR.stress_with("local", dict(b, p="")), 3)

    def test_oaks_bikeway_is_on_oak(self):
        """The plan's index lists Oak, Stanyan to Scott, as a new separated bikeway, apart from the Panhandle Path, so the
        credit on Oak's blocks isn't the path's."""
        with open(os.path.join(ROOT, "out", "north-star", "index.csv"), encoding="utf-8") as f:
            rows = {tuple(x.rstrip("\n").split(",")[:3]): x.rstrip("\n").split(",")[3:] for x in f}
        self.assertEqual(rows[("Oak", "Stanyan", "Scott")][:2], ["None", "Separated"])
        self.assertIn(("Panhandle Path", "Stanyan", "Baker"), rows)

    def test_one_rule_for_miles(self):
        with open(SR.SUMMARY, encoding="utf-8") as f:
            m = json.load(f)
        B, half = STREETS["blocks"], STREETS["half"]
        miles = [ft / (2 if h == "1" else 1) / 5280 for ft, h in zip(B["ft"], half)]
        through = sum(x for x, r in zip(miles, B["role"]) if SR.ROLES[r] == "through")
        self.assertAlmostEqual(m["miles_by_role"]["through"], through, delta=0.06)
        self.assertAlmostEqual(sum(m["through_miles"].values()), through, delta=0.25)
        for r in STREETS["rulings"]:
            want = sum(miles[i] for i in r["blocks"])
            self.assertAlmostEqual(next(x["miles"] for x in m["rulings"] if x["id"] == r["id"]), want, delta=0.006)

    def test_a_divided_street_counts_once(self):
        miles = sum(f / (2 if h == "1" else 1) for f, n, h in zip(B["ft"], B["name"], STREETS["half"]) if n == "DOLORES ST") / SR.MILE
        self.assertAlmostEqual(miles, 2.05, delta=0.02)

    def test_both_sides_of_a_divided_street_count_half(self):
        """Pairs the midpoint test missed: O'Shaughnessy's bend, Broadway by the tunnel, Alemany under the freeway, 13th's
        two lines 5 ft apart. A block that only curves round, or meets its own street end to end, counts whole."""
        for pair in (("9747101", "9747201"), ("3157000", "3158000"), ("2157101", "2157202"), ("548101", "548201")):
            self.assertEqual([STREETS["half"][AT[c]] for c in pair], ["1", "1"], pair)
        for c in ("11580000", "8042000", "12915000", "4341000"):   # Santa Monica Way, Lake Merced Blvd, 20th St, Congo St
            self.assertEqual(STREETS["half"][AT[c]], "0", c)
        for c, i in AT.items():   # the City's own numbers for a divided block's two sides
            if any(B["name"][AT[o]] == B["name"][i] for o in SR.divided_streets.other_sides(c) if o in AT) and B["why"][i] != "walk":
                self.assertEqual(STREETS["half"][i], "1", c)

    def test_the_upper_great_highway_is_one_closed_road(self):
        two = [AT["6436101"], AT["6436201"]]
        for k in ("role", "plan", "today", "why"):
            self.assertEqual(B[k][two[0]], B[k][two[1]], k)
        self.assertEqual({ROLE[i] for i in two}, {"bike"})
        self.assertAlmostEqual(sum(B["ft"][i] / 2 for i in two if STREETS["half"][i] == "1") / SR.MILE, 1.98, delta=0.02)

    def test_the_lower_great_highway_stays_through(self):
        """Bryan, 2026-12-25: "Leave as is"."""
        lower = [i for i, n in enumerate(B["name"]) if n == "GREAT HWY" and B["cls"][i] == 4]
        self.assertEqual((len(lower), {ROLE[i] for i in lower}), (17, {"through"}))

    def test_applying_twice_changes_nothing(self):
        again = SR.apply_rulings(copy.deepcopy(STREETS), SR.load_rulings())
        self.assertEqual(again, STREETS)

    def test_a_ruling_never_covers_a_bike_street(self):
        row = {"id": "x", "street": "GOLDEN GATE AVE", "from": "MASONIC AVE", "to": "DIVISADERO ST", "role": "through"}
        with self.assertRaises(SystemExit):
            SR.apply_rulings(copy.deepcopy(STREETS), [row])
        with self.assertRaises(SystemExit):   # a cross street it never meets
            SR.apply_rulings(copy.deepcopy(STREETS), [dict(row, **{"from": "JUDAH ST"})])

    def test_the_card_has_each_reason(self):
        for r in SR.load_rulings():
            self.assertEqual(STREETS["rules"]["set-" + r["id"]], r["reason"])

    def test_a_bus_line_changes_nothing_about_a_local_street(self):
        """Mission's buses: a local street's filters cut its cars by the same share with a Muni line or without."""
        b = {"t": 3, "l": 4, "d": 2, "s": 25, "p": ""}
        self.assertEqual(SR.role_effect("local", dict(b, m=1), False, 0.68, 0.434), SR.role_effect("local", dict(b, m=0), False, 0.68, 0.434))

    def test_a_local_street_keeps_its_protected_bike_lane(self):
        """7th Street's lane, Harrison to Stevenson: stress 1 with the network, as before."""
        ix = [i for r in STREETS["rulings"] if r["id"] == "seventh" for i in r["blocks"] if B["plan"][i]]
        self.assertEqual(len(ix), 7)
        for i in ix:
            self.assertEqual(SR.stress_with("local", SR.block_inputs(B, i)), 1, B["cnn"][i])
            self.assertEqual(SR.role_effect("local", SR.block_inputs(B, i), False, 0.68, 0.434)[1::2], (1, True), B["cnn"][i])

    def test_local_stretches_name_where_their_traffic_goes(self):
        for name, beside in (("MISSION ST", "SOUTH VAN NESS AVE"), ("DOLORES ST", "GUERRERO ST"), ("07TH ST", "09TH ST")):
            ix = [i for r in STREETS["rulings"] if r["street"] == name for i in r["blocks"]]
            to = local_mains.parallel(STREETS, ix, ["one district"] * len(ROLE))
            self.assertEqual({B["name"][j] for j in to}, {beside})

    def test_route_can_finish_before_calm_and_comfort_are_rebuilt(self):
        """A changed role must not stop at route: the later files are named there, and still fail the full check."""
        with tempfile.TemporaryDirectory() as d:
            k = json.load(open(SR.CALM_FILE, encoding="utf-8"))
            k["streets_sha256"] = "an older streets.json"
            old, SR.CALM_FILE = SR.CALM_FILE, os.path.join(d, "calm.json")
            try:
                json.dump(k, open(SR.CALM_FILE, "w", encoding="utf-8"))
                SR.check("route")
                with self.assertRaises(SystemExit):
                    SR.check("calm")
                with self.assertRaises(SystemExit):
                    SR.check()
            finally:
                SR.CALM_FILE = old


class ParkRoads(unittest.TestCase):
    """A road inside a park or the Presidio's grounds never makes the city street beside it local (park_roads())."""
    def thin(self, layers):
        """SMALL ST's role beside BIG DR, 500 feet north and two lanes wider, with BIG DR's six blocks in these layers."""
        cols = {k: [] for k in ("cnn", "name", "cls", "role", "why", "lanes", "a", "b", "ft")}
        runs, n = [], 6
        fx, fy = 364000 * 0.7905, 364000   # feet a degree at 37.76
        at = lambda row, k: (-122.44 + 400 * k / fx, 37.76 + 500 * row / fy)  # noqa: E731
        node = lambda row, k: row * (n + 1) + k  # noqa: E731
        rows = [(r, k, r, k + 1, name, 4, lanes, "through") for r, name, lanes in ((0, "SMALL ST", 2), (1, "BIG DR", 4)) for k in range(n)]
        rows += [(0, k, 1, k, "CROSS %d ST" % k, 5, 2, "local") for k in range(n + 1)]
        for i, (r0, k0, r1, k1, name, cls, lanes, role) in enumerate(rows):
            for key, v in (("cnn", str(i)), ("name", name), ("cls", cls), ("role", SR.ROLES.index(role)), ("why", "col" if cls == 4 else "loc"),
                           ("lanes", lanes), ("a", node(r0, k0)), ("b", node(r1, k1)), ("ft", 400 if r0 == r1 else 500)):
                cols[key].append(v)
            runs.append([at(r0, k0), at(r1, k1)])
        SR.thin_parallel(cols, runs, set(), SR.park_roads(cols, ["STREETS"] * n + layers + ["STREETS"] * (n + 1)))
        return {SR.ROLES[cols["role"][i]] for i in range(n)}

    def test_a_city_street_makes_its_smaller_neighbor_local(self):
        self.assertEqual(self.thin(["STREETS"] * 6), {"local"})

    def test_a_road_inside_a_park_does_not(self):
        self.assertEqual(self.thin(["PARKS"] * 6), {"through"})
        self.assertEqual(self.thin(["PARKS_NPS_PRESIDIO"] * 6), {"through"})

    def test_a_city_street_along_a_park_for_a_block_still_does(self):
        """Fell and Oak are City streets, though the centerlines put two blocks of each in the park at the Panhandle's end."""
        self.assertEqual(self.thin(["PARKS"] + ["STREETS"] * 5), {"local"})

    def test_the_eight_blocks_beside_park_roads_carry_through_traffic(self):
        """Fulton beside Park Presidio Bypass Drive, 14th to 20th Avenue; Frederick beside Kezar Drive, Willard Street to
        Lincoln Way; Moraga Avenue beside Presidio Boulevard, Funston Avenue to Mesa Street."""
        for name, cnns in (("FULTON ST", ["5921000", "5922000", "5923000", "5924000", "5925000", "5926000"]),
                           ("FREDERICK ST", ["5855000"]), ("MORAGA AVE", ["19563000"])):
            for c in cnns:
                i = AT[c]
                self.assertEqual((B["name"][i], ROLE[i], B["why"][i]), (name, "through", "col"), c)
        self.assertEqual({r for i, r in enumerate(ROLE) if B["name"][i] == "FULTON ST" and B["cls"][i] == 4}, {"through"})
        # Frederick's other block is beside Parnassus, a City street; Kezar's and the access roads' bigger streets are too.
        for c in ("5854000", "12986000", "12987000"):
            self.assertEqual((ROLE[AT[c]], B["why"][AT[c]]), ("local", "par"), c)


class TripEnds(unittest.TestCase):
    """Commutes start and end on a Census block, through any corner around it (trip_ends())."""
    C = json.load(open(SR.COMMUTES, encoding="utf-8"))
    today, net = SR.block_stress(STREETS)

    def test_few_commutes_fail_at_the_door(self):
        calm = [{n for i, s in enumerate(st) if s is not None and s <= SR.LOW for n in (B["a"][i], B["b"][i])} for st in (self.today, self.net)]
        for name, ok, most in (("today", calm[0], 20000), ("with the roles", calm[1], 6000)):
            stuck = {k: [not any(n in ok for n, _ in e) for e in self.C["ends"][k]] for k in ("home", "work")}
            lost = sum(r[1] for o, row in enumerate(self.C["pairs"]) for r in row
                       if r[2] is not None and SR.TRIP_MIN_FT <= r[2] <= SR.TRIP_MAX_FT and (stuck["home"][o] or stuck["work"][r[0]]))
            self.assertLess(lost, most, name)   # one corner each failed 69,600 today and 39,131 with the roles

    def test_near_the_count_by_every_block(self):
        m, e = json.load(open(SR.SUMMARY, encoding="utf-8")), self.C["every_block"]
        for k in ("today", "network"):
            self.assertLess(abs(m["connected_" + k] / m["commuters_in_window"] - e[k] / e["window"]), SR.END_GAP)

    def test_the_hand_set_stretches_connect_no_more_commutes(self):
        """The rise since they were set comes from rating planned separated bikeways on local streets, not from the roles."""
        rules = SR.block_stress(SR.apply_rulings(copy.deepcopy(STREETS), []))[1]
        got, _ = SR.figure(STREETS, self.C, rules)
        self.assertEqual(got, json.load(open(SR.SUMMARY, encoding="utf-8"))["connected_network"])

    def test_a_block_joins_every_corner_beside_its_outline(self):
        xy = {0: (0, 0), 1: (300, 0), 2: (300, 300), 3: (900, 0)}
        ring = [(0, 0), (300, 0), (300, 300), (0, 300), (0, 0)]
        self.assertEqual(SR.block_corners(xy, [ring], (150, 150)), [[0, 212], [1, 212], [2, 212]])
        self.assertEqual(SR.block_corners({3: (900, 0)}, [ring], (150, 150)), [[3, 765]])

    def test_the_typical_block_is_nearest_the_jobs(self):
        self.assertEqual(SR.typical_block({"a": 1, "b": 1, "c": 9}, {"a": (0, 0), "b": (100, 0), "c": (1000, 0)}), "c")


def grid(rows, home, work, jobs=10):
    """A little network from (street, a, b, feet, lanes, mph) rows, and one commute between its ends."""
    k = list(zip(*rows))
    blocks = {"cnn": list(range(len(rows))), "name": k[0], "a": k[1], "b": k[2], "ft": k[3], "lanes": k[4], "mph": k[5], "role": [1] * len(rows)}
    S = {"nodes": 1 + max(k[1] + k[2]), "blocks": blocks}
    C = {"ends": {"home": [home, []], "work": [[], work]}, "home": [home[0][0], None], "work": [None, work[0][0]],
         "pairs": [[[1, jobs, None]], []], "crossings": []}
    SR.trip_feet(SR.adjacency(S, lambda i: True), C)
    return S, C


class WhatCounts(unittest.TestCase):
    C = json.load(open(SR.COMMUTES, encoding="utf-8"))
    Y = json.load(open(SR.SUMMARY, encoding="utf-8"))

    def test_a_commute_with_no_route_counts_as_not_connected(self):
        S, C = grid([("A", 0, 1, 5000, 2, 25), ("B", 2, 3, 5000, 2, 25)], [[0, 0]], [[3, 0]])
        self.assertIsNone(C["pairs"][0][0][2])
        self.assertEqual(SR.figure(S, C, [1, 1]), (0, 10))

    def test_every_job_is_counted_or_left_out_by_name(self):
        self.assertEqual(self.Y["commuters_in_window"] + sum(self.Y["left_out"].values()), self.Y["sf_to_sf_jobs"])
        self.assertGreater(self.Y["no_route"], 0)

    def test_crossing_table(self):
        want = {25: (1, 2, 4), 30: (1, 2, 4), 35: (2, 3, 4), 40: (3, 4, 4)}   # Mekuria, Furth and Nixon, Table 7
        self.assertEqual({m: tuple(SR.crossing_stress(m, x) for x in (3, 5, 6)) for m in want}, want)

    def test_a_wide_street_with_no_signal_breaks_the_route(self):
        S, C = grid([("SIDE", 0, 1, 3000, 2, 25), ("SIDE", 1, 2, 3000, 2, 25), ("WIDE", 3, 1, 900, 6, 35), ("WIDE", 1, 4, 900, 6, 35)],
                    [[0, 0]], [[2, 0]])
        calm = [1, 1, 4, 4]
        for signals, want in ((set(), 0), ({1}, 10)):
            C["crossings"] = SR.crossings(S, signals)
            self.assertEqual(SR.figure(S, C, calm), (want, 10), signals)
        self.assertEqual(SR.crossings(S, set()), [[0, 4], [1, 4]])

    def test_the_signal_list_is_on_this_street_network(self):
        self.assertGreater(len(SR.load_signals(STREETS)), 1200)
        moved = copy.deepcopy(STREETS)
        moved["blocks"]["a"] = [n + 1 for n in moved["blocks"]["a"]]
        with self.assertRaises(SystemExit):
            SR.load_signals(moved)
        self.assertEqual(SR.crossings(STREETS, SR.load_signals(STREETS)), self.C["crossings"])

    def test_market_street_is_one_setting(self):
        S = copy.deepcopy(STREETS)
        moved = [i for i, (x, y) in enumerate(zip(SR.grade_market(S, 2)["blocks"]["today"], B["today"])) if x != y]
        self.assertEqual(({B["name"][i] for i in moved}, {S["blocks"]["today"][i] for i in moved}), ({"MARKET ST"}, {2}))
        self.assertGreater(len(moved), 30)
        self.assertEqual(SR.grade_market(S, None), STREETS)   # and back
        self.assertEqual(SR.MARKET_GRADE, None)
        self.assertEqual(set(self.Y["market_if"]), {"2", "3"})
        today, net = SR.block_stress(SR.grade_market(S, 2))
        self.assertEqual(SR.figure(S, self.C, today)[0], self.Y["market_if"]["2"]["today"])

    def test_the_range_holds_the_count_and_moves_with_it(self):
        for k in ("today", "network"):
            lo, hi = self.Y["range"][k]
            self.assertTrue(lo < self.Y["connected_" + k] < hi, k)
        # The page moves the range as far as a change of roles moves the count. Every street local, the biggest change:
        st = SR.block_stress({"blocks": dict(B, role=[r if ROLE[i] == "walk" else 1 for i, r in enumerate(B["role"])])})[1]
        by = self.Y["connected_all_local"] - self.Y["connected_network"]
        for r, ends in zip(self.Y["range"]["network"], (SR.calm_side(STREETS, self.C["ends"], st), SR.one_block_more(STREETS, self.C["ends"]))):
            got = SR.figure(STREETS, dict(self.C, ends=ends), st)[0]
            self.assertLess(abs(got - r - by), 0.01 * got)

    def test_block_use_routes_from_the_same_ends(self):
        # From the block's other corner the way is shorter, so the long way, from its first, carries nobody.
        S, C = grid([("A", 0, 2, 5000, 2, 25), ("B", 1, 2, 4000, 2, 25)], [[0, 100], [1, 100]], [[2, 0]])
        self.assertEqual(SR.trip_use(S, C, lambda i: True, SR.TRIP_MIN_FT, SR.TRIP_MAX_FT), ([0, 10], 10, 40000))
        self.assertEqual(self.C["use"]["bike_commuters"], self.Y["commuters_in_window"] - self.Y["no_route"])

    def test_the_commute_turns_are_on_the_same_routes(self):
        turns = json.load(open(SR.CALM_INPUTS, encoding="utf-8"))["modes"]
        for m in ("bike", "walk"):
            onto = collections.Counter()
            for _, _, i, n in turns[m]["turns"]:
                onto[i] += n
            self.assertEqual([i for i, n in onto.items() if n > self.C["use"][m][i] + 1], [], m)

    def test_nothing_is_given_by_area(self):
        """One block stands for a block group, and some block groups are far off: citywide figures only."""
        def lists(x):
            if isinstance(x, dict):
                for v in x.values():
                    yield from lists(v)
            elif isinstance(x, list):
                yield len(x)
        self.assertLess(max(lists(self.Y)), 20)   # 41 neighborhoods, 677 block groups
        for f in ("street-roles.mjs", "pages/transportation-street-roles.mjs"):
            src = open(os.path.join(ROOT, "site", "src", f), encoding="utf-8").read()
            self.assertNotRegex(src, r"\b(C|Cm)\.(bg|every_block)\b", f)
        self.assertIn("Citywide use only", self.C["about"])


class SlowStreetsMadeThrough(unittest.TestCase):
    """A Slow Street a reader makes a through street is rated by SFMTA's index, not the 1 for being a Slow Street."""

    def test_file_is_the_index(self):
        held = json.load(open(SR.SLOW_FILE, encoding="utf-8"))
        ratings, unrated, _ = SR.slow_ratings(STREETS)
        self.assertEqual((list(held["ratings"].items()), held["unrated"]), (list(ratings.items()), unrated))

    def test_cars_and_shares(self):
        held = json.load(open(SR.SLOW_FILE, encoding="utf-8"))
        cars = SR.slow_counts()
        self.assertEqual(cars["LAKE ST"], [5310, 820])
        self.assertEqual(held["cars"], {k: v for k, v in cars.items() if k in held["cars"]})
        self.assertEqual(held["shares"], SR.slow_shares(STREETS, held["cars"], new_bikeways=0.005))

    def test_only_a_new_bikeway_is_let_through(self):
        """comfort.json may lag the daily bikeway layer by a few new bikeways, and by nothing else."""
        sys.path.insert(0, os.path.join(ROOT, "lib"))
        import comfort as CF
        cars, load = json.load(open(SR.SLOW_FILE, encoding="utf-8"))["cars"], CF.load
        now, scored = load(), set(itertools.accumulate(json.load(open(SR.COMFORT_FILE, encoding="utf-8"))["el"]["bike"]["c"]))
        plain = [i for i, c in enumerate(B["cnn"]) if i in scored and B["cls"][i] == 5 and ROLE[i] == "local" and not B["plan"][i] and not now.bikeways.get(c)]
        laned = [i for i, c in enumerate(B["cnn"]) if i in scored and (now.bikeways.get(c) or {}).get("m") and c != "14257000"
                 and not B["plan"][i] and i in now.vol and i not in now.pairs and any(t == "lane" for _, t in now.facilities(i))]

        def run(plant):
            net = load()
            plant(net)
            CF.load = lambda *a, **k: net
            out = io.StringIO()
            try:
                with contextlib.redirect_stdout(out):
                    SR.slow_shares(STREETS, cars, new_bikeways=0.005)
            except SystemExit as e:
                return "stopped: %s" % e
            finally:
                CF.load = load
            return out.getvalue()

        def lanes(blocks):
            return lambda net: net.bikeways.update({B["cnn"][i]: {"m": {"4": B["ft"][i] / 2640}} for i in blocks})

        def busier(i):
            return lambda net: net.vol.update({i: net.vol[i] * 3 + 500})
        self.assertIn("block %s let through" % B["cnn"][plain[0]], run(lanes(plain[:1])))
        self.assertIn("stopped", run(lanes(plain[:200])))                # over the cap
        for i, how in ((laned[0], busier(laned[0])),                     # more traffic, on a block with a bikeway
                       (laned[0], lambda net: net.bikeways.pop(B["cnn"][laned[0]]))):   # a bikeway gone
            said = run(how)
            self.assertRegex(said, "stopped: .* 1 of them for another reason than a new bikeway .*%s" % B["cnn"][i])

    def test_rule(self):
        b = {"t": 1, "l": 2, "d": 1, "s": 25, "p": "H", "m": 0, "x": 4}
        self.assertEqual([SR.stress_with(r, b) for r in ("through", "local", "bike")], [4, 1, 1])
        self.assertEqual(SR.stress_with("through", dict(b, p="S")), 1)   # the plan's separated lane is still built
        self.assertEqual(SR.stress_with("through", {k: v for k, v in b.items() if k != "x"}), 1)

    def test_a_block_the_index_leaves_out(self):
        real = SR.bci
        try:
            SR.bci = lambda: ({}, "2026-01-01")
            ratings, unrated, _ = SR.slow_ratings(STREETS)
        finally:
            SR.bci = real
        self.assertEqual(sorted(ratings), unrated)
        self.assertEqual(set(ratings.values()), {2})   # the table without its light-traffic level, never the 1 with it


if __name__ == "__main__":
    unittest.main()
