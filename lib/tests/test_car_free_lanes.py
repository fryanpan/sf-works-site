#!/usr/bin/env python3
"""Tests for three inputs of the comfort score (lib/comfort.py), from the 2026-12-04 QA checks:

  D3  blocks closed to private cars (tools/street-roles/car-free.json) carry their listed traffic, 0 where no vehicle
      may drive, and stay out of the class medians;
  D5  blocks two-way in the centerlines but one way with LANES_OP lanes in OpenStreetMap (one-way-lanes.json) are
      scored on LANES_OP lanes, not twice it;
  C3  the trip tools' network (comfort.load(period="am")) gives every block the traffic the comfort map shows
      (site/data/comfort-map/blocks.json, its default period).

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
