#!/usr/bin/env python3
"""Blocks on one side of a divided street get half of a two-way traffic figure, and blocks with no row in SFMTA's tables get their own limit and parking.

    python3 lib/tests/test_street_gaps.py

Standard library only, and no held DataSF copies, so the site's CI runs every test here.
"""
import json
import pathlib
import sys
import unittest

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path[:0] = [str(ROOT), str(ROOT / "lib")]
import comfort as C  # noqa: E402
from lib import paths  # noqa: E402

HC, SG, T = (paths.load(f) for f in ("hin-cut-through.py", "street-gaps.py", "block-grades.py"))
ROWS = {r["cnn"]: r for r in json.loads(pathlib.Path(C.TRAFFIC).read_text())["blocks"]}
STREETS = json.loads(pathlib.Path(C.STREETS).read_text())
GAPS = json.loads(SG.OUT.read_text())
NET = T.network()
# one direction's lanes with both directions' cars: Richardson, 19th Ave, Skyline, Alemany at 101, Alemany, Font, Roosevelt
HALVES = ["15173000", "924201", "11944201", "11944102", "2152000", "2156000", "2181202", "5717101", "5717201", "11146101"]
# one-way streets, whose every car is in their own lanes
WHOLE = {"5817000": "Franklin", "3422001": "Bush", "6110000": "Geary St", "9768000": "Oak", "1028000": "20th St", "11176000": "Rousseau"}


def link(out, back, line=((0, 0), (100, 0))):
    return {"out": out, "back": back, "P": list(line)}


class BothDirections(unittest.TestCase):
    def test_the_named_halves_get_half(self):
        for c in HALVES:
            self.assertEqual(ROWS[c].get("both_ways"), 1, c)
            self.assertNotIn("divided_with", ROWS[c])
            self.assertTrue(T.one_side(NET, NET.ix[c]), c)

    def test_a_one_way_street_keeps_all_its_cars(self):
        for c, name in WHOLE.items():
            self.assertNotIn("both_ways", ROWS[c], name)
            self.assertFalse(T.one_side(NET, NET.ix[c]), name)

    def test_two_directions(self):
        self.assertTrue(HC.two_directions([link(900, 1000)]))
        self.assertFalse(HC.two_directions([link(900, 50)]))                                   # a few buses against the flow
        self.assertFalse(HC.two_directions([link(0, 0)]))
        self.assertTrue(HC.two_directions([link(900, 0), link(800, 0, ((100, 0), (0, 0)))]))   # a link for each direction
        self.assertFalse(HC.two_directions([link(900, 0), link(0, 800, ((100, 0), (0, 0)))]))  # two links the same way, drawn opposite ways

    def test_counts_both(self):
        m = lambda dirs, note="", **k: dict(dirs=set(dirs), note=note, **k)  # noqa: E731
        self.assertTrue(HC.counts_both(m("NS")))
        self.assertFalse(HC.counts_both(m("N")))
        self.assertTrue(HC.counts_both(m("N", "one direction counted, doubled")))
        self.assertTrue(HC.counts_both(m(["both"], flags=[])))
        self.assertFalse(HC.counts_both(m(["both"], flags=["one side"])))

    def test_a_row_is_marked_only_on_a_half_with_no_pair(self):
        rows = [dict(cnn=c, kind="modelled", daily=10, source={"link": "1_2"}, **k) for c, k in (("1", {}), ("2", {"divided_with": "3"}), ("4", {}), ("5", {"frontage_of": "6"}))]
        HC.mark_one_side(rows, {"1", "2", "5"}, {"1_2": link(5, 15)}, {}, {c: {"oneway": "F", "P": [(0, 0), (50, 1)]} for c in "1245"})
        self.assertEqual([r["cnn"] for r in rows if r.get("both_ways")], ["1"])
        self.assertEqual(rows[0]["side_share"], 0.25)

    def test_no_figure_sums_a_link_twice(self):
        self.assertEqual(HC.repeated_links(ROWS.values()), [])
        row = lambda c, link: {"cnn": c, "kind": "modelled", "source": {"link": link}}  # noqa: E731
        self.assertEqual(HC.repeated_links([row("1", "5_6+6_5"), row("2", "5_6+5_6"), row("3", "5_6+6_7")]), ["1", "2"])

    def test_a_share_is_the_blocks_own_direction(self):
        self.assertEqual(HC.link_share([link(30, 70)], 0), 0.3)
        self.assertEqual(HC.link_share([link(30, 70)], 180), 0.7)
        self.assertEqual(HC.link_share([link(30, 0), link(70, 0, ((100, 0), (0, 0)))], 10), 0.3)      # a link for each direction
        self.assertIsNone(HC.link_share([link(0, 0)], 0))
        by = {"by_dir": {"N": 600, "S": 400}}
        self.assertEqual([HC.count_share(by, w) for w in (90, 200 + 90, 0)], [0.6, 0.4, None])       # across the street, a label says nothing
        self.assertEqual(HC.count_share({"by_dir": {"E": 1, "W": 3}}, 170), 0.75)
        self.assertIsNone(HC.count_share({"by_dir": {"N": 600}}, 90))
        self.assertIsNone(HC.count_share({}, 90))

    def test_the_two_sides_shares_make_one(self):
        for a, b in (("8640101", "8640201"), ("9817101", "9817201"), ("2152000", "2156000"), ("11950104", "11950204"), ("11468101", "11468201"), ("5716101", "5716201")):
            self.assertAlmostEqual(ROWS[a]["side_share"] + ROWS[b]["side_share"], 1, 2, a)
        for c, want in {"3240202": 0.25, "2181202": 0.32, "924201": 0.54}.items():
            self.assertAlmostEqual(ROWS[c]["side_share"], want, 1, c)
            self.assertEqual(NET.halved[NET.ix[c]], ROWS[c]["side_share"])
        self.assertEqual({NET.halved[NET.ix[c]] for c, r in ROWS.items() if r.get("both_ways") and "side_share" not in r and c in NET.ix}, {0.5})


class Gaps(unittest.TestCase):
    def test_the_file_passes_its_checks(self):
        self.assertEqual(SG.checks(GAPS, STREETS), [])

    def test_busy_blocks_have_their_posted_limit(self):
        for c, mph in {"15173000": 30, "7710206": 45, "7710207": 45, "11944102": 45, "15106101": 35, "924102": 30, "8049101": 40}.items():
            self.assertEqual(STREETS["blocks"]["mph"][NET.ix[c]], 25, c)     # the default
            self.assertEqual(NET.B["mph"][NET.ix[c]], mph, c)

    def test_no_one_parks_on_a_freeway_or_where_openstreetmap_says_so(self):
        park = T.parking(NET)
        for c in ("7710206", "7710202", "11944201", "12275101", "12276201"):      # Junipero Serra, Skyline, Sunset
            self.assertEqual(park[NET.ix[c]], 0, c)

    def test_one_census_row_covers_both_roadways(self):
        park = T.parking(NET)
        a, b = NET.ix["6051101"], NET.ix["6051201"]                               # Geary, Spruce to Parker: 14 spaces, filed on the second
        self.assertEqual(park[a], park[b])
        self.assertAlmostEqual(park[b], 14 * 17 / NET.B["ft"][b] / 2 * NET.occupancy, 2)

    def test_a_row_under_an_old_number_names_the_same_street(self):
        self.assertFalse({"12935001", "12935002"} & set(GAPS["parked"]))                 # Craig Ln, whose old number is 22nd St's
        self.assertTrue(SG.same_street("22ND ST", {"22ND"}) and SG.same_street("MUSIC CONCOURSE DR", {"CONCOURSE"}))
        self.assertFalse(SG.same_street("CRAIG LN", {"22ND"}) or SG.same_street("CRAIG LN", {"22ND", "CRAIG"}) or SG.same_street("CRAIG LN", set()))
        rows = [{"cnn": "7000.0", "n": "22ND", "prkg": "13"}]
        self.assertEqual(SG.rows_by(rows, "prkg", "n")[2], {"7000": {"22ND"}})

    def test_limits_and_parking_tags(self):
        self.assertEqual([SG.limit(v) for v in ("0", "99", "35")], [25, 45, 35])
        self.assertEqual([SG.posted({"maxspeed": v}) for v in ("30 mph", "25", "signals", "70 mph")], [30, 25, None, None])
        self.assertTrue(SG.no_parking({"parking:both": "no"}) and SG.no_parking({"parking:left": "no", "parking:lane:right": "no_stopping"}))
        self.assertFalse(SG.no_parking({"parking:left": "no", "parking:right": "lane"}) or SG.no_parking({}))


if __name__ == "__main__":
    unittest.main()
