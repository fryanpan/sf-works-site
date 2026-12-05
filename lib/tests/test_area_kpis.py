#!/usr/bin/env python3
"""Tests for lib/area_kpis.py, the Muni area dashboard's indicators: minutes anchored to the convenience map's schedule,
the convenient rule at 1.5x and 2x the drive, the delay's two parts, the standing share by stop code and hour,
post-stratified weights, pairs not routed, districts that split a home's people, and a scenario's frequency, speed and
stop changes. Synthetic trips and a synthetic Muni, so no data files are read.

    python3 lib/tests/test_area_kpis.py
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
import unittest  # noqa: E402

from lib import area_kpis as K  # noqa: E402

# stand: stop "b" is full half the time over 6 to 9 AM; the line runs fuller at 8 AM (0.3) than over 6 to 9 (0.2)
M = {"ewt": {("14", 8): 2.0, ("N", 8): 1.0}, "run": {("14", 8): 1.1, ("N", 8): 1.0}, "run_all": {},
     "stand": {("14", 0, "b"): 0.5, ("14", 0, "c"): 0.0}, "stand_hour": {("14", 0, 8): 0.3}, "stand_am": {("14", 0): 0.2},
     "months": ("2025-12", "2026-11")}


def trip(kind="work", n=10, w=None, car=20.0, legs="bus", sched=22.0, district=None):
    lg = {"bus": [["WALK", "", None, None, 5.0, 0.0, []], ["BUS", "14", 0, 8, 10.0, 3.0, ["a", "b", "c"]],
                  ["WALK", "", None, None, 2.0, 0.0, []]],
          "rail": [["WALK", "", None, None, 4.0, 0.0, []], ["TRAM", "N", None, 8, 12.0, 2.0, []]],
          None: None}[legs]
    return {"kind": kind, "n": n, "w": (n if lg else 0) if w is None else w, "car": car, "sched": sched,
            "tract": "06075010100", "hood": "Marina", "district": district or [[2, 1.0]], "dest": "Downtown", "legs": lg}


class TestAreaKpis(unittest.TestCase):
    def test_minutes_anchor_to_the_schedule(self):
        r = K.trip_minutes(trip(), M)
        self.assertAlmostEqual(r["wait"], 5.0)              # 22 on the schedule less walk 7 and ride 10
        self.assertAlmostEqual(r["sched"], 22.0)
        self.assertAlmostEqual(r["ewt"], 2.0)
        self.assertAlmostEqual(r["run"], 1.0)               # 10 min ride, 10% slower
        self.assertAlmostEqual(r["real"], 25.0)

    def test_standing_by_stop_code_and_hour(self):
        r = K.trip_minutes(trip(), M)
        # the stops arrived at after boarding (b, c), each scaled by 0.3 / 0.2: (0.75 + 0) / 2
        self.assertAlmostEqual(r["stand"] / r["known"], 0.375)

    def test_convenient_cut(self):
        k = K.compute([trip(car=16.7), trip(car=16.6)], M)["kinds"]["work"]["city"]
        self.assertEqual(k["convenient"], 10)               # 25 <= 1.5 x 16.7, not 1.5 x 16.6
        self.assertEqual(k["convenient_share"], 0.5)
        self.assertEqual(K.compute([trip(kind="high", car=12.4)], M)["kinds"]["high"]["city"]["convenient_share"], 0.0)
        self.assertEqual(K.compute([trip(kind="high", car=12.5)], M)["kinds"]["high"]["city"]["convenient_share"], 1.0)
        # a pair not routed is judged on its schedule
        self.assertEqual(K.compute([trip(legs=None, car=14.7)], M)["kinds"]["work"]["city"]["convenient_share"], 1.0)

    def test_people_and_weights(self):
        # the routed pair stands for its unrouted twin in the itinerary figures; both count in people and the schedule
        ts = [trip(n=1, w=2), trip(n=1, legs=None, sched=30.0), trip(n=5, legs=None, sched=None)]
        k = K.compute(ts, M)["kinds"]["work"]["city"]
        self.assertEqual(k["people"], 7)
        self.assertEqual(k["muni_people"], 2)
        self.assertEqual(k["sched"], 26.0)                  # (22 + 30) / 2
        self.assertEqual(k["delay"], 3.0)
        self.assertEqual(k["real"], 29.0)
        self.assertEqual(k["pairs"], 1)

    def test_district_split(self):
        k = K.compute([trip(n=10, district=[[1, 0.3], [2, 0.7]])], M)["kinds"]["work"]["district"]
        self.assertEqual(k["1"]["people"], 3)
        self.assertEqual(k["2"]["people"], 7)

    def test_rail_has_no_standing(self):
        k = K.compute([trip(legs="rail", sched=20.0)], M)["kinds"]["work"]["city"]
        self.assertIsNone(k["stand"])
        self.assertEqual(k["stand_cover"], 0.0)

    def test_scenario(self):
        base = K.trip_minutes(trip(), M)
        f = K.trip_minutes(trip(), M, {"14": {"freq": 2.0}})
        self.assertAlmostEqual(f["wait"], base["wait"] / 2)
        self.assertAlmostEqual(f["ewt"], base["ewt"] / 2)
        self.assertAlmostEqual(f["stand"], base["stand"] / 2)
        s = K.trip_minutes(trip(), M, {"14": {"speed": 1.25}})
        self.assertAlmostEqual(s["ride"], 8.0)
        self.assertAlmostEqual(s["run"], 0.8)
        g = K.trip_minutes(trip(), M, {"14": {"stops_removed": ["b"]}})
        self.assertAlmostEqual(g["ride"], 10.0 - K.STOP_SAVE_MIN)
        a = K.trip_minutes(trip(), M, {"14": {"stops_removed": ["a"]}})
        self.assertAlmostEqual(a["walk"], base["walk"] + K.STOP_WALK_MIN)
        self.assertEqual(K.trip_minutes(trip(), M, {"N": {"freq": 3.0}})["real"], base["real"])   # other lines untouched
        k = K.compute([trip(car=16.0)], M, {"14": {"freq": 2.0}})["kinds"]["work"]["city"]
        self.assertEqual(k["convenient_share"], 1.0)       # 22 - 2.5 + 1 + 1 = 21.5 <= 24


if __name__ == "__main__":
    unittest.main()
