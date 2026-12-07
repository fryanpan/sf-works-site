#!/usr/bin/env python3
"""Tests for three inputs of the comfort score (lib/comfort.py), from the 2026-12-04 QA checks:

  D3  blocks closed to private cars (tools/street-roles/car-free.json) carry their listed traffic, 0 where no vehicle
      may drive, and stay out of the class medians;
  D5  blocks two-way in the centerlines but one way with LANES_OP lanes in OpenStreetMap (one-way-lanes.json) are
      scored on LANES_OP lanes, not twice it;
  C3  the trip tools' network (comfort.load(period="am")) gives every block the traffic the comfort map shows
      (site/data/comfort-map/blocks.json, its default period);
  and, from Bryan's 2026-12-06 comment on Sunset Dunes ("it's totally car free, even if it looks like a road in some
  data set"), a block closed to every vehicle scores as a path: the same as JFK Promenade, with no drive lanes and no
  crossing of it counted as a road (lib/comfort.py, CAR-FREE PATHS).

    python3 lib/tests/test_car_free_lanes.py
Standard library only.
"""
import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, os.path.join(ROOT, "lib"))
import comfort as C  # noqa: E402


# comfort.load() reads the street lane's held DataSF copies (data/socrata-cache/, gitignored): a clean CI runner
# would fetch them live, so the tests on the held network run only where the copies are
HELD = os.path.isdir(os.path.join(ROOT, "data", "socrata-cache"))
held_only = unittest.skipUnless(HELD, "no held DataSF copies (data/socrata-cache/)")


def jload(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def tiny(lanes=(2, 2, 2), dirs=(1, 1, 1)):
    """Three residential blocks in a row, 0-1-2-3, with figures on blocks 0 and 1."""
    B = {"cnn": ["1", "2", "3"], "a": [0, 1, 2], "b": [1, 2, 3], "cls": [5, 5, 5], "lanes": list(lanes),
         "dir": list(dirs), "mph": [25, 25, 25], "ft": [400, 400, 400], "name": ["A ST", "A ST", "A ST"]}
    inputs = {"speed": {}, "signal_nodes": [], "stopped_approaches": []}
    return B, inputs


class CarFree(unittest.TestCase):
    def test_car_free_block_takes_its_figure_and_leaves_the_medians(self):
        B, inputs = tiny()
        net = C.ComfortNetwork(B, inputs, {0: 400.0, 1: 100.0}, {}, car_free={1: (0.0, "closed")})
        self.assertEqual(net.mot(1), 0.0)
        self.assertEqual(net.mot(0), 400.0)
        # block 2 has no figure: the class median per lane comes from block 0 alone, not from the closed block
        self.assertEqual(net.mot(2), 400.0)
        # a time-of-day factor leaves a closed block closed
        self.assertEqual(net.with_changes(factor=[0.5, 0.5, 0.5], tod=True).mot(1), 0.0)

    def test_no_cars_is_a_path(self):
        B, inputs = tiny(lanes=(4, 4, 4), dirs=(2, 2, 2))
        net = C.ComfortNetwork(B, inputs, {0: 400.0}, {}, car_free={1: (0.0, "closed"), 2: (200.0, "buses")})
        self.assertTrue(net.no_cars([1]))
        self.assertFalse(net.no_cars([2]))   # buses still run
        self.assertFalse(net.no_cars([0, 1]))
        # four lanes, but no car on them: the shared curve at zero traffic, above the bus street's
        self.assertGreater(net.shared_share(1), net.shared_share(2))
        self.assertIsNone(net.crossing_model("walk", 0, 1, [1])["share"])

    def test_a_count_since_the_ban_beats_the_estimate(self):
        B, _ = tiny()
        rows = [{"cnn": "1", "vph": 200, "ban_year": 2020, "vph_source": "estimate"}, {"cnn": "2", "why": "closed"},
                {"cnn": "3", "vph": 200, "ban_year": 2020, "vph_source": "estimate"}]
        path = os.path.join(HERE, "_car_free_test.json")
        try:
            with open(path, "w") as f:
                json.dump({"blocks": rows}, f)
            got = C.load_car_free(B, path, counted={"1": 2026, "3": 2018})
        finally:
            os.remove(path)
        self.assertEqual(sorted(got), [1, 2])   # block 0's 2026 count stands; block 2's count predates the ban
        self.assertEqual(got[1][0], 0.0)
        self.assertEqual(got[2][0], 200.0)

    def test_list(self):
        rows = {r["cnn"]: r for r in jload(C.CAR_FREE)["blocks"]}
        # JFK Promenade, Kezar to Transverse; the Upper Great Highway; Twin Peaks Blvd's east side
        for c in ["75%d000" % k for k in range(31, 41)] + ["6436101", "6436201", "12768000"]:
            self.assertIn(c, rows)
            self.assertEqual(rows[c].get("vph", 0), 0)
        market = [r for r in rows.values() if r["street"] == "MARKET ST"]
        self.assertGreater(len(market), 30)
        for r in market:   # buses, taxis and trucks still run: a sourced figure, and the street keeps its role
            self.assertGreater(r["vph"], 0)
            self.assertTrue(r["vph_source"] and r["vph_url"].startswith("https://"))
            self.assertTrue(r["keep_role"])
            self.assertEqual(r["ban_year"], 2020)

    @held_only
    def test_held_network(self):
        net = C.load()
        ix = net.ix
        for c in ("7535000", "7540000", "6436101", "4356000"):
            self.assertEqual(net.mot(ix[c]), 0.0, c)
        self.assertEqual(net.mot(ix["8745101"]), 200.0)   # Market St, 3rd to Grant, eastbound
        self.assertEqual(net.mot(ix["8750101"]), 105.0)   # Taylor to 7th: Telraam's 2026 count, not the estimate


SUNSET_DUNES = ("6436101", "6436201")   # the old Upper Great Highway, Lincoln Way to Sloat Blvd, both carriageways
JFK_PROMENADE = tuple("75%d000" % k for k in range(31, 41))   # Kezar Drive to Transverse Drive


class CarFreePaths(unittest.TestCase):
    def net(self):
        """Blocks 0-1-2-3-4 in a row: 0 an open street; 1 a car-free two-lane block at 25 mph; 2 and 3 the two
        carriageways of a car-free divided road posted 35 mph with an old count, 4 lanes together; 4 the same divided
        road's name open to cars past corner 3, as the Great Highway runs on past Lincoln Way."""
        B = {"cnn": ["1", "2", "3", "4", "5"], "a": [0, 1, 2, 2, 3], "b": [1, 2, 3, 3, 4], "cls": [5, 5, 3, 3, 3],
             "lanes": [2, 2, 2, 2, 4], "dir": [1, 1, 1, 1, 2], "mph": [25, 25, 35, 35, 35], "ft": [400] * 5,
             "name": ["A ST", "B PATH", "GREAT HWY", "GREAT HWY", "GREAT HWY"]}
        inputs = {"speed": {"3": [40.0, 33.0, 2019, 0, "count"]}, "signal_nodes": [3], "stopped_approaches": [[1, 2], [2, 2]]}
        cf = {1: (0.0, "closed"), 2: (0.0, "closed"), 3: (0.0, "closed")}
        return C.ComfortNetwork(B, inputs, {0: 300.0, 4: 1500.0}, {}, pairs={2: 3, 3: 2}, car_free=cf)

    def test_every_car_free_block_scores_alike(self):
        net = self.net()
        for i in (1, 2, 3):
            self.assertEqual(net.road_lanes(i), 0)
            self.assertTrue(net.car_free_path(i))
        self.assertFalse(net.car_free_path(0))
        self.assertEqual(net.road_lanes(4), 4)
        for mode in ("walk", "bike"):
            self.assertAlmostEqual(net.score(2, mode), net.score(1, mode), places=9)
            self.assertAlmostEqual(net.score(3, mode), net.score(1, mode), places=9)
        # walking a car-free block is walking a path
        self.assertAlmostEqual(net.score(1, "walk"), C.ped_segment(0.0, 0.0, None, 0, net.d, net.level), places=9)
        # a car-free block rides as a Class I path, and beats an open street
        self.assertEqual(net.facilities(1), [(1.0, "rigid")])
        self.assertGreater(net.score(1, "bike"), net.score(4, "bike"))

    def test_car_free_rides_at_the_surveys_share(self):
        """Bryan, 2026-12-06: "Use the survey's 81% — We should score them like car-free streets". A car-free block
        rides at 81%; a Class I path open to cars, which the path model alone puts at about 91%, is held to the same
        81%, because no street beats a car-free one ("20% of people don't want to bike at all", Bryan, 2026-12-06)."""
        net = self.net()
        self.assertEqual(C.CAR_FREE_BIKE_SHARE, 0.81)
        for i in (1, 2, 3):
            self.assertAlmostEqual(net.score(i, "bike"), 0.81, places=9)
        u = C.bike_segment_utility(0.0, net.speed_kmh(0), "rigid", 0, net.d)
        self.assertGreater(C.bike_type_share(u, "rigid", net.level, net.shifts), 0.85)
        path = lambda: C.direction_share("rigid", u, None, net.level, net.shifts)
        self.assertAlmostEqual(path(), 0.81, places=9)
        keep = C.CAR_FREE_BIKE_SHARE
        try:
            C.CAR_FREE_BIKE_SHARE = 0.5
            self.assertAlmostEqual(net.score(1, "bike"), 0.5, places=9)
            self.assertAlmostEqual(path(), 0.5, places=9)
        finally:
            C.CAR_FREE_BIKE_SHARE = keep

    def test_map_car_free_and_park_paths_at_81(self):
        """The published map: every block car-free.json lists with no vehicles shows 81% biking, and so does a Class I
        path on a block open to cars (Lake Merced Blvd's path), which the path model alone puts at 91%."""
        cnn = jload(C.STREETS)["blocks"]["cnn"]
        ix = {c: i for i, c in enumerate(cnn)}
        shown = jload(os.path.join(ROOT, "site/data/comfort-map/blocks.json"))
        for c in SUNSET_DUNES + JFK_PROMENADE:
            self.assertEqual(shown["bike"][ix[c]], [[100, 1, 810]], c)
        self.assertEqual(shown["bike"][ix["8051101"]], [[100, 1, 810]])

    def test_crossing_a_car_free_street_is_crossing_a_path(self):
        net = self.net()
        # a stop sign left on it, or a signal: no car behind either
        for mode in ("walk", "bike"):
            self.assertIsNone(net.crossing_model(mode, 0, 2, [1, 2, 3])["share"])
            self.assertIsNone(net.crossing_model(mode, 4, 3, [2, 3])["share"])
        # at the corner where the name runs on open to cars, the car-free arm is a street of its own
        net.corner_mode = "two"
        keys = net.corner_streets(3)
        self.assertEqual(sorted(keys), ["GREAT HWY", "GREAT HWY (car-free)"])
        self.assertIsNone(net.street_score("walk", 3, "GREAT HWY (car-free)"))
        self.assertIsNone(net.street_score("bike", 3, "GREAT HWY (car-free)"))

    def test_map_sunset_dunes_scores_as_jfk_promenade(self):
        """The published map: Sunset Dunes reads as JFK Promenade for walking and biking, and its panel counts no
        drive lanes (Bryan saw "4 (both carriageways): four or more counts against")."""
        cnn = jload(C.STREETS)["blocks"]["cnn"]
        ix = {c: i for i, c in enumerate(cnn)}
        shown = jload(os.path.join(ROOT, "site/data/comfort-map/blocks.json"))
        self.assertEqual(len(shown["walk"]), len(cnn))
        jfk_walk = {shown["walk"][ix[c]] for c in JFK_PROMENADE}
        jfk_bike = {json.dumps(shown["bike"][ix[c]]) for c in JFK_PROMENADE}
        self.assertEqual(len(jfk_walk), 1, jfk_walk)
        self.assertEqual(len(jfk_bike), 1, jfk_bike)
        for c in SUNSET_DUNES:
            self.assertEqual({shown["walk"][ix[c]]}, jfk_walk, c)
            self.assertEqual({json.dumps(shown["bike"][ix[c]])}, jfk_bike, c)
        # the click panel's rows for those blocks, in the map's tiles
        rows = {}
        for f in sorted(os.listdir(os.path.join(ROOT, "site/data/comfort-map/tiles"))):
            t = jload(os.path.join(ROOT, "site/data/comfort-map/tiles", f))
            for k, v in t.get("b", {}).items():
                if cnn[int(k)] in SUNSET_DUNES:
                    rows[cnn[int(k)]] = json.dumps(v)
        self.assertEqual(sorted(rows), sorted(SUNSET_DUNES))
        for c, text in rows.items():
            self.assertIn("none open to cars", text, c)
            self.assertNotIn("four or more counts against", text, c)
            self.assertNotIn("both carriageways", text, c)

    @held_only
    def test_held_network(self):
        net = C.load()
        ix = net.ix
        for mode in ("walk", "bike"):
            jfk = {round(net.score(ix[c], mode), 9) for c in JFK_PROMENADE}
            self.assertEqual(len(jfk), 1, (mode, jfk))
            for c in SUNSET_DUNES:
                self.assertEqual(round(net.score(ix[c], mode), 9), next(iter(jfk)), (mode, c))
        # Lincoln Way (node 5727) and Sloat Blvd (5728): crossing Sunset Dunes counts no lanes and charges nothing,
        # while the Great Highway open to cars beyond each corner keeps its own score
        for p in (5727, 5728):
            streets = net.corner_streets(p)
            self.assertIn("GREAT HWY (car-free)", streets)
            self.assertEqual(sorted(net.B["cnn"][k] for k in streets["GREAT HWY (car-free)"]), sorted(SUNSET_DUNES))
            for mode in ("walk", "bike"):
                self.assertIsNone(net.street_score(mode, p, "GREAT HWY (car-free)"), (p, mode))
            self.assertIsNotNone(net.street_score("walk", p, "GREAT HWY"))


class OneWayLanes(unittest.TestCase):
    def test_not_doubled(self):
        B, _ = tiny(lanes=(2, 2, 4), dirs=(1, 1, 2))
        rows = [{"cnn": "2", "lanes_op": 1}, {"cnn": "3", "lanes_op": 2}]
        path = os.path.join(HERE, "_one_way_lanes_test.json")
        try:
            with open(path, "w") as f:
                json.dump({"blocks": rows}, f)
            self.assertEqual(C.load_one_way_lanes(B, path), [1, 2])
            self.assertEqual(B["lanes"], [2, 1, 2])
            self.assertEqual(C.load_one_way_lanes(B, path), [])   # a second pass changes nothing
        finally:
            os.remove(path)

    @held_only
    def test_held_network(self):
        net = C.load()
        for r in jload(C.ONE_WAY_LANES)["blocks"]:
            i = net.ix[r["cnn"]]
            self.assertEqual(net.B["lanes"][i], r["lanes_op"], r["cnn"])
        self.assertEqual(net.B["lanes"][net.ix["4077000"]], 1)   # Clarion Alley, one way in OSM


@held_only
class TripsMatchTheMap(unittest.TestCase):
    def test_same_traffic_as_the_comfort_map(self):
        net = C.load(period="am")
        shown = jload(os.path.join(ROOT, "site/data/comfort-map/blocks.json"))["vph"]
        self.assertEqual(len(shown), net.n)
        bad = [i for i in range(net.n) if shown[i] is not None and round(net.mot(i)) != shown[i]]
        self.assertEqual(bad, [])
        # a two-lane residential block with no count of its own: the AM figure, well under the peak hour's
        peak = C.load()
        res = next(i for i in range(net.n) if net.B["cls"][i] == 5 and net.B["lanes"][i] == 2 and not net.walk_role[i]
                   and i not in net.base.vol and i not in net.car_free)
        self.assertEqual(round(net.mot(res)), shown[res])
        self.assertLess(net.mot(res), peak.mot(res))


if __name__ == "__main__":
    unittest.main()
