#!/usr/bin/env python3
"""The lanes at each crosswalk (tools/travel/crossing-lanes.py): which roads count, and that the published file holds together.

    python3 tools/travel/tests/test_crossing_lanes.py
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import json  # noqa: E402
import unittest  # noqa: E402

from lib import paths  # noqa: E402

M, U = paths.load("crossing-lanes.py"), paths.load("uneven-lanes.py")


KNOWN = (("GEARY BLVD", "21ST AVE", {4}), ("MARKET ST", "05TH ST", {4}), ("VAN NESS AVE", "OFARRELL ST", {6}),
         ("VAN NESS AVE", "UNION ST", {6}), ("VALENCIA ST", "24TH ST", {3}), ("SUNSET BLVD", "TARAVAL ST", {6}),
         ("19TH AVE", "JUDAH ST", {6}), ("PIERCE ST", "WALLER ST", {2}), ("DUBOCE AVE", "STEINER ST", {2}),
         ("HOWARD ST", "03RD ST", {3}), ("BAY ST", "LAGUNA ST", {3}), ("MARKET ST", "CLAYTON ST", {4, 5}),
         ("01ST ST", "GUY PL", {4}), ("MANSELL ST", "BOWDOIN ST", {4}))      # (street crossed, at, lanes)


class Lanes(unittest.TestCase):
    def test_the_spot_is_out_from_the_corner_whichever_way_the_block_is_drawn(self):
        self.assertEqual(M.out_from([(0, 0), (300, 0)], (0, 0), 35), ((35.0, 0.0), (1.0, 0.0)))
        self.assertEqual(M.out_from([(300, 0), (0, 0)], (0, 0), 35), ((35.0, 0.0), (1.0, 0.0)))
        self.assertEqual(M.out_from([(0, 0), (50, 0)], (0, 0), 35)[0], (20.0, 0.0))

    def test_both_halves_count_and_a_split_road_counts_once(self):
        a, b, c, x = {"id": 1}, {"id": 2}, {"id": 3}, {"id": 4}
        ways = [([(0, 10), (35, 10)], a), ([(35, 10), (300, 10)], b), ([(300, -15), (0, -15)], c), ([(35, -50), (35, 50)], x)]
        ids = {w["id"] for _s, w, _u in M.roads_at(ways, (35, 0), (1.0, 0.0))}
        self.assertEqual((len(ids & {1, 2}), 3 in ids, 4 in ids), (1, True, False))

    def test_one_direction_alone_is_not_the_whole_street(self):
        one, two = {"oneway": "yes"}, {}
        self.assertFalse(M.both_ways([(one, (1, 0))], (1, 0)))
        self.assertTrue(M.both_ways([(one, (1, 0)), (one, (-1, 0))], (1, 0)))
        self.assertTrue(M.both_ways([(two, (1, 0))], (1, 0)))

    def test_turn_lanes_and_bus_lanes_count(self):
        self.assertEqual(M.lanes_of({"lanes": "4", "lanes:psv": "1", "turn:lanes": "left|||right"}, U), (4, 2))
        self.assertIsNone(M.lanes_of({"highway": "secondary"}, U))

    def test_a_road_with_no_markings_keeps_the_older_count(self):      # Pierce at Waller
        self.assertEqual(M.judged(4, 0, 2, [{"lanes": "4", "lane_markings": "no"}], 36, []), (2, "unmarked"))

    def test_tagged_bike_lanes_arent_car_lanes(self):      # Valencia at 25th and 26th: 5 tagged, one a turn lane
        self.assertEqual(M.judged(5, 1, 2, [{"cycleway": "lane"}], 52, []), (3, "bike"))
        self.assertEqual(M.judged(4, 0, 2, [{"cycleway": "lane"}], 60, []), (4, "osm"), "wide enough to hold them")

    def test_a_tag_its_street_doesnt_back_is_doubted(self):      # Duboce at Steiner
        self.assertEqual(M.judged(4, 0, 2, [{}], None, [2, 2, 2, 2]), (2, "doubted"))
        self.assertEqual(M.judged(4, 0, 2, [{}], None, [4]), (4, "osm"))
        self.assertEqual(M.judged(4, 0, 2, [{}], None, []), (4, "osm"), "nothing says otherwise")
        self.assertEqual(M.judged(4, 0, 2, [{}], 39, []), (2, "doubted"), "too narrow")

    def test_a_lower_tag_stands_unless_the_street_says_otherwise(self):      # Mission lost lanes since 2010
        self.assertEqual(M.judged(2, 0, 4, [{}], 52, [2]), (2, "osm"))
        self.assertEqual(M.judged(2, 0, 4, [{}], 60, [4, 4, 4, 4]), (4, "doubted"))
        self.assertEqual(M.judged(2, 0, 4, [{}], 60, [4, 4, 2, 4]), (2, "osm"))

    def test_a_divided_streets_roads_say_what_is_crossed(self):
        two = [{"oneway": "yes"}, {"oneway": "yes"}]
        self.assertEqual(M.judged(4, 0, 6, two, None, [6, 6, 6]), (4, "osm"))

    def test_a_lane_that_ends_isnt_a_turn_lane(self):
        self.assertEqual(M.lanes_of({"lanes": "4", "turn:lanes:forward": "|merge_to_left"}, U), (4, 0))

    def test_halves_listed_apart_are_one_crossing(self):      # Van Ness at Post
        way = {1: (0, 1), 2: (.1, .99), 3: (0, -1), 4: (0, 1)}
        self.assertEqual(M.joined([[1], [2], [3], [4]], lambda k: "B" if k == 4 else "A", lambda k: True, way.get), [(1, 2), (3,), (4,)])
        self.assertEqual(M.joined([[1], [2]], lambda k: "A", lambda k: False, way.get), [(1,), (2,)])

    def test_half_a_street_counts_its_own_side(self):      # Van Ness at Larch
        r = lambda x, u, o="yes": (x, {"tags": {"oneway": o}}, u)  # noqa: E731
        near, far_ = r(2, (0, 1)), r(40, (0, -1))
        self.assertEqual(M.this_half([near, far_]), [near])
        self.assertEqual(M.this_half([near, r(12, (0, 1))]), [near, r(12, (0, 1))])
        self.assertEqual(len(M.this_half([r(2, (0, 1), "no"), far_])), 2)

    def test_half_a_divided_street_points_down_the_street(self):      # Van Ness at Union: the halves fan out from one point, so 35 feet out the line is still 45 degrees off
        half = [(0, 0), (30, 30), (30, 300)]
        road = [([(35, 0), (35, 300)], {"id": 1})]
        pt, way = M.out_from(half, (0, 0), 35)
        self.assertEqual(M.roads_at(road, pt, way, 100), [])
        line = M.settled(half, (0, 0), pt, way)
        self.assertGreater(line[1], .99)
        self.assertEqual([w["id"] for _s, w, _u in M.roads_at(road, pt, line, 100)], [1])
        self.assertEqual(M.settled([(0, 0), (0, 300)], (0, 0), (0, 35), (0.0, 1.0)), (0.0, 1.0))

    def test_a_road_that_widens_between_the_halves_counts_once(self):      # Market at Clayton: 3 + 2 + 3 was read as 8
        one = lambda n: {"oneway": "yes", "lanes": str(n)}  # noqa: E731
        near, far_ = {1: one(3), 2: one(2)}, {2: one(2), 3: one(3)}
        seen, whole = M.one_spot([(near, True), (far_, True)], 4, U)
        self.assertTrue(whole)
        self.assertEqual(sum(M.lanes_of(t, U)[0] for t in seen.values()), 5)
        self.assertEqual(M.one_spot([({1: one(3)}, False), ({2: one(2)}, False)], 4, U), ({1: one(3), 2: one(2)}, False), "each half finds its own road")
        self.assertEqual(M.one_spot([({1: one(2), 2: one(2)}, True), ({1: one(3), 4: one(3)}, True)], 6, U)[0], {1: one(3), 4: one(3)}, "nearer the City's count")

    def test_lanes_at_known_corners(self):
        B = json.loads((ROOT / "site/data/street-roles/streets.json").read_text())["blocks"]
        ix, at = {c: i for i, c in enumerate(B["cnn"])}, {}
        for i, n in enumerate(B["name"]):
            for p in (B["a"][i], B["b"][i]):
                at.setdefault(p, set()).add(n)
        rows, got = json.loads(M.OUT.read_text())["rows"], {}
        for r in rows:
            self.assertIn(r[0], (B["a"][ix[r[1]]], B["b"][ix[r[1]]]), "the block ends at its corner")
            got.setdefault((r[0], B["name"][ix[r[1]]]), set()).add(r[2])
        for street, cross, want in KNOWN:
            here = [got[p, street] for p, n in at.items() if {street, cross} <= n and (p, street) in got]
            self.assertEqual(set().union(*here), want, (street, cross))
        middle = {str(c) for c, n in zip(B["cnn"], B["name"]) if n == "OCTAVIA ST"}
        for cross in ("FELL ST", "OAK ST", "PAGE ST", "HAIGHT ST", "MARKET ST"):      # Octavia Boulevard's middle lanes: the City's 4
            for p in (p for p, n in at.items() if {"OCTAVIA ST", cross} <= n):
                self.assertFalse([r for r in rows if r[0] == p and r[1] in middle and r[2] != r[5]], cross)
        for block, cross in M.HELD_BLOCKS:
            self.assertEqual([r for r in rows if r[1] == block and cross in at[r[0]]], [], (block, cross))
            self.assertTrue([p for p in (B["a"][ix[block]], B["b"][ix[block]]) if cross in at[p]], (block, cross))
        for street, cross in M.HELD:
            here = [p for p, n in at.items() if {street, cross} <= n]
            self.assertEqual(len(here), 1, (street, cross))
            self.assertEqual([r[1] for r in rows if r[0] == here[0] and B["name"][ix[r[1]]] == street and r[1] not in M.SHOWN], [], (street, cross))
        for pair in M.HELD_CORNERS:
            here = [p for p, n in at.items() if set(pair) <= n]
            self.assertEqual(len(here), 1, pair)
            self.assertEqual([r for r in rows if r[0] == here[0]], [], pair)

    def test_the_written_file(self):
        self.assertEqual(M.checks(json.loads(M.OUT.read_text())), [])
        self.assertTrue(any("out of range" in e for e in M.checks({"rows": [[1, "7", 13, "osm", 0, 2]]})))


if __name__ == "__main__":
    unittest.main()
