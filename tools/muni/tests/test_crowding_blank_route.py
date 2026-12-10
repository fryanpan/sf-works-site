#!/usr/bin/env python3
"""The Muni crowding summaries leave out a read whose trip came with no route.

511 sent one Vehicle Positions snapshot on 8 Dec 2026 (23:09 UTC) in which all 540 vehicles had an empty route_id and
no direction_id, though the same trip_ids ran on named lines in every other snapshot. crowding_by_hour.py and
crowding_levels.py counted those reads as a line called "", which the muni-crowding quality step failed
(by-hour.required[line], levels-hour.required[line], levels-along.required[line]) and so stopped the 9 Dec site refresh.

This builds a two-weekday archive for one Rapid line, with one snapshot of blank-route reads, and checks that every row
crowding_by_hour.py, crowding_levels.py and optimizer_crowding.py write names a line, and that the blank snapshot's
reads are not counted. Needs duckdb and numpy (optimizer_build.py imports it); run-crowding-tests.sh finds or makes a
Python with both, and site/package.json's `check` runs it, in CI too.

    sh tools/muni/tests/run-crowding-tests.sh
"""
import csv
import datetime as dt
import json
import pathlib
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools" / "muni" / "muni-ewt"))
import duckdb  # noqa: E402
import crowding_by_hour  # noqa: E402
import crowding_levels  # noqa: E402
import optimizer_crowding  # noqa: E402

LINE = "38R"
METRO = "N"
BLANK = dt.datetime(2026, 12, 8, 15, 9)  # Pacific: 23:09 UTC, the snapshot 511 sent with no routes
VEHICLES = {0: "8898", 1: "8899"}  # motor coaches, one a direction


def archive(path):
    """Snapshots every 3 minutes, 7 Dec 03:00 to 9 Dec 02:00 Pacific, covering service days 7 and 8 Dec (Mon, Tue)
    whole. Each direction runs one 20-read trip an hour from 04:00 to 01:00, alternating seated and standing; between
    01:00 and 04:00 the buses report with no trip. Returns the number of reads in the blank snapshot."""
    rows, t, blank = [], dt.datetime(2026, 12, 7, 3, 0), 0
    while t < dt.datetime(2026, 12, 9, 2, 0):
        sday = (t - dt.timedelta(hours=4)).strftime("%Y%m%d")
        in_service = not (1 <= t.hour < 4)
        for d, veh in VEHICLES.items():
            seq = t.minute // 3 + 1
            trip = f"{sday}_{t.hour:02d}_{d}" if in_service else None
            route, direction = (LINE, d) if in_service else (None, None)
            if t == BLANK:
                route, direction = "", None
                blank += 1
            st = ("STANDING_ROOM_ONLY" if seq % 2 else "MANY_SEATS_AVAILABLE") if in_service else None
            rows.append((t.strftime("%Y-%m-%d %H:%M:%S"), trip, sday if in_service else None, route, direction, veh,
                         seq if in_service else None, f"s{seq}" if in_service else None, st))
        t += dt.timedelta(minutes=3)
    # a Muni Metro train, which the stop-level crowding files count and the hour and tenth files leave out
    rows += [(*r[:1], r[1] and r[1] + "_n", r[2], r[3] and METRO, r[4], "2016", *r[6:]) for r in rows if r[5] == "8898"]
    con = duckdb.connect()
    con.execute("""CREATE TABLE r (lt VARCHAR, trip_id VARCHAR, start_date VARCHAR, route_id VARCHAR, direction_id INTEGER,
        vehicle_id VARCHAR, current_stop_sequence INTEGER, stop_id VARCHAR, occupancy_status VARCHAR)""")
    con.executemany("INSERT INTO r VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", rows)
    con.execute(f"""COPY (SELECT timezone('America/Los_Angeles', lt::TIMESTAMP) snapshot_time, trip_id, start_date, route_id,
        direction_id, vehicle_id, current_stop_sequence, stop_id, occupancy_status FROM r) TO '{path}' (FORMAT parquet)""")
    return blank


def read_csv(path):
    with open(path, encoding="utf-8") as f:
        return list(csv.DictReader(f))


class BlankRoute(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.dir = pathlib.Path(cls.tmp.name)
        cls.files = [str(cls.dir / "vp.parquet")]
        cls.blank = archive(cls.files[0])

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_fixture_has_the_blank_snapshot(self):
        self.assertEqual(self.blank, 2)

    def test_by_hour_rows_all_name_a_line(self):
        out, js = self.dir / "by_hour.csv", self.dir / "by_hour.json"
        self.assertEqual(crowding_by_hour.summarise(self.files, str(out), str(js)), 0)
        rows = read_csv(out)
        self.assertTrue(rows)
        self.assertEqual([r for r in rows if not r["line"]], [])
        self.assertEqual({r["line"] for r in rows}, {LINE})
        # the 15:00 weekday hour holds 20 reads a direction on 7 Dec and 19 on 8 Dec, the blank one left out
        h15 = {r["direction"]: int(r["reads"]) for r in rows if r["day_type"] == "weekday" and r["hour"] == "15"}
        self.assertEqual(h15, {"0": 39, "1": 39})
        self.assertEqual(json.loads(js.read_text())["complete_days"], ["20261207", "20261208"])

    def test_levels_rows_all_name_a_line(self):
        hours, along, js = self.dir / "lv_hour.csv", self.dir / "lv_along.csv", self.dir / "lv.json"
        peak = self.dir / "lv_peak.csv"
        self.assertEqual(crowding_levels.summarise(self.files, str(hours), str(along), str(js), peak_path=str(peak)), 0)
        for path in (hours, along, peak):
            rows = read_csv(path)
            self.assertTrue(rows, path.name)
            self.assertEqual([r for r in rows if not r["line"]], [], path.name)
            self.assertEqual({r["line"] for r in rows}, {LINE, METRO} if path == peak else {LINE}, path.name)

    def test_optimizer_rows_all_name_a_line(self):
        rows, errors, _ = optimizer_crowding.summarise(self.files, [LINE])
        self.assertEqual(errors, [])
        self.assertEqual({r["line"] for r in rows}, {LINE, METRO})


if __name__ == "__main__":
    unittest.main()
