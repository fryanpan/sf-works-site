#!/usr/bin/env python3
"""Tests for the Street Roles Map's hand-set stretches (tools/street-roles/rulings.json, street-roles.py apply_rulings()):
each one holds over its whole limits, both sides of a divided street included, and no other block's role moves.

    python3 lib/tests/test_street_roles_rulings.py

No network. Reads the tracked streets.json.
"""
import collections
import copy
import importlib.util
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


if __name__ == "__main__":
    unittest.main()
