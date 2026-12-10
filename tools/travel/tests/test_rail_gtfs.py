#!/usr/bin/env python3
"""Tests for tools/travel/rail-gtfs.py, BART's and Caltrain's timetables for the convenience map, on small made-up
feeds (no network, no R5).

    python3 tools/travel/tests/test_rail_gtfs.py
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import datetime as dt  # noqa: E402
import hashlib  # noqa: E402
import json  # noqa: E402
import tempfile  # noqa: E402
import unittest  # noqa: E402
import zipfile  # noqa: E402

from lib import paths  # noqa: E402

RG = paths.load("rail-gtfs.py")
DAY = dt.date(2027, 1, 13)   # the convenience map's service date (out/full-map/muni-stops.json, 2026-12-08)
SMALL = {"stops.txt": 2, "routes.txt": 1, "trips.txt": 2, "stop_times.txt": 4, "day_trips": 2}


def feed(path, end="20270108", flex=False):
    """A two-route, two-trip BART-like feed whose weekday service ends on `end`. Its route ids are "1" and "2", the
    same strings as two Muni routes."""
    files = {
        "agency.txt": "agency_id,agency_name,agency_url,agency_timezone\nBART,BART,https://www.bart.gov/,America/Los_Angeles\n",
        "stops.txt": "stop_id,stop_name,stop_lat,stop_lon\nBALB,Balboa Park,37.7215,-122.4474\nMONT,Montgomery St,37.7894,-122.4011\n",
        "routes.txt": "route_id,route_short_name,route_type\n1,Yellow-S,1\n2,Yellow-N,1\n",
        "trips.txt": "route_id,service_id,trip_id\n1,WK,t1\n2,WK,t2\n",
        "stop_times.txt": ("trip_id,arrival_time,departure_time,stop_id,stop_sequence\n"
                           "t1,08:00:00,08:00:00,MONT,1\nt1,08:12:00,08:12:00,BALB,2\n"
                           "t2,08:05:00,08:05:00,BALB,1\nt2,08:17:00,08:17:00,MONT,2\n"),
        "calendar.txt": ("service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n"
                         "WK,1,1,1,1,1,0,0,20260810,%s\nOLD,0,0,0,0,0,1,0,20260815,20260926\n" % end),
        "transfers.txt": "from_stop_id,to_stop_id,transfer_type,from_route_id,to_route_id\nBALB,BALB,2,1,2\n",
    }
    if flex:
        files["frequencies.txt"] = "trip_id,start_time,end_time,headway_secs,exact_times\n"
        files["booking_rules.txt"] = "booking_rule_id,booking_type\nb,0\n"
    with zipfile.ZipFile(path, "w") as z:
        for n, t in files.items():
            z.writestr(n, t)
    return path


class Feeds(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.tmp.name)
        self.floors = RG.FEEDS["bart"]["floors"]
        RG.FEEDS["bart"]["floors"] = SMALL

    def tearDown(self):
        RG.FEEDS["bart"]["floors"] = self.floors
        self.tmp.cleanup()

    def test_feed_missing_the_service_date_fails(self):
        raw = feed(self.root / "in.zip", end="20270108")
        bad = RG.adopt("bart", raw, {"sha256": "x"}, carry=False, root=self.root, day=DAY)
        self.assertTrue(any(r.check == "rail-gtfs/bart/service-date.each" for r in bad), bad)
        self.assertFalse(RG.zip_path("bart", self.root).exists(), "a feed that misses the date must not be held")

    def test_feed_covering_the_service_date_is_held_with_prefixed_routes(self):
        raw = feed(self.root / "in.zip", end="20270131")
        self.assertEqual(RG.adopt("bart", raw, {"sha256": "x"}, carry=False, root=self.root, day=DAY), [])
        with zipfile.ZipFile(RG.zip_path("bart", self.root)) as z:
            routes = [r["route_id"] for r in RG.rows(z, "routes.txt")]
            trips = {r["route_id"] for r in RG.rows(z, "trips.txt")}
            tr = RG.rows(z, "transfers.txt")[0]
        self.assertEqual(routes, ["BART:Yellow-S", "BART:Yellow-N"])   # never "1", Muni's 1 California
        self.assertEqual(trips, set(routes))
        self.assertEqual((tr["from_route_id"], tr["to_route_id"]), ("BART:Yellow-S", "BART:Yellow-N"))
        self.assertEqual(RG.trips_on(RG.zip_path("bart", self.root), DAY), 2)

    def test_carry_forward_is_explicit_and_recorded(self):
        raw = feed(self.root / "in.zip", end="20270108")
        self.assertEqual(RG.adopt("bart", raw, {"sha256": "x"}, carry=True, root=self.root, day=DAY), [])
        m = json.loads((RG.cache(self.root) / "meta.json").read_text())["bart"]
        self.assertEqual(m["carried"], ["20270108", "20270113"])
        with zipfile.ZipFile(RG.zip_path("bart", self.root)) as z:
            ends = {r["service_id"]: r["end_date"] for r in RG.rows(z, "calendar.txt")}
        self.assertEqual(ends, {"WK": "20270113", "OLD": "20260926"})   # only the services running in the last week

    def test_carry_forward_leaves_a_covering_feed_alone(self):
        raw = feed(self.root / "in.zip", end="20270131")
        RG.adopt("bart", raw, {"sha256": "x"}, carry=True, root=self.root, day=DAY)
        self.assertIsNone(json.loads((RG.cache(self.root) / "meta.json").read_text())["bart"]["carried"])

    def test_pipeline_step_carries_an_ended_feed_forward(self):
        # 2026-12-10: the refresh VM held no copy, BART's calendar ended before the service date, and the step failed
        src = (ROOT / "pipeline" / "transportation-update.py").read_text(encoding="utf-8")
        step = next(line for line in src.splitlines() if line.strip().startswith('("rail-gtfs", "source"'))
        self.assertIn('"--carry-forward"', step)

    def test_clean_drops_flex_files_and_is_byte_stable(self):
        raw = feed(self.root / "in.zip", end="20270131", flex=True)
        a, b = self.root / "a.zip", self.root / "b.zip"
        info = RG.clean(raw, a, "BART")
        RG.clean(raw, b, "BART")
        self.assertNotIn("frequencies.txt", info["files"])
        self.assertNotIn("booking_rules.txt", info["files"])
        self.assertEqual(hashlib.sha256(a.read_bytes()).digest(), hashlib.sha256(b.read_bytes()).digest())

    def test_repeated_short_names_fall_back_to_route_ids(self):
        rn = RG.route_names([{"route_id": "7", "route_short_name": "Local"}, {"route_id": "8", "route_short_name": "Local"}], "CT")
        self.assertEqual(rn, {"7": "CT:7", "8": "CT:8"})


if __name__ == "__main__":
    unittest.main()
