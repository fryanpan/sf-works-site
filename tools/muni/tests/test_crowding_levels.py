#!/usr/bin/env python3
"""tools/muni/muni-ewt/crowding_levels.py: which vehicles its files count.

Bryan, 2026-12-09: "Does nobody take BART? or Muni train lines?" Muni Metro's trains send
occupancy readings, one per train, so the stop and route files the crowding maps read (--peak-stops, and through them
muni-peak.json and crowded-commutes.py) count them; the hour and tenth files stay buses only, as crowding_by_hour.py's,
for the line optimizer and the bus pages. The F (no working counter) and a car that reads EMPTY at every read are left
out everywhere.

Two synthetic weekdays, every three minutes from 4 AM to 1 AM: a 14R bus, an N train, an F car and a K car that reads
EMPTY all day.

    python3 tools/muni/tests/test_crowding_levels.py     # needs duckdb; skips without it
"""
import csv
import datetime as dt
import pathlib
import sys
import tempfile
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools" / "muni" / "muni-ewt"))
try:
    import duckdb  # noqa: F401
except ImportError:
    duckdb = None

VEHICLES = [("5701", "14R"), ("2005", "N"), ("1050", "F"), ("2006", "K")]
DAYS = ["20261117", "20261118"]  # a Tuesday and a Wednesday, no holiday timetable


def rows():
    out = []
    for d in DAYS:
        t0 = dt.datetime.strptime(d, "%Y%m%d").replace(hour=4)
        for i in range(21 * 20 + 1):  # through 1 AM, so the archive spans the whole service day
            t = t0 + dt.timedelta(minutes=3 * i)
            for v, r in VEHICLES:
                seq = i % 20 + 1
                st = "EMPTY" if v == "2006" else ("STANDING_ROOM_ONLY" if i % 3 == 0 else "MANY_SEATS_AVAILABLE")
                out.append((t.strftime("%Y-%m-%d %H:%M:%S"), f"{r}-{d}-{i // 20}", d, r, 0, v, seq, str(10000 + seq), st))
    return out


@unittest.skipIf(duckdb is None, "duckdb not installed")
class Counted(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import crowding_levels as CL
        cls.tmp = tempfile.TemporaryDirectory()
        p = pathlib.Path(cls.tmp.name)
        con = duckdb.connect()
        con.execute("""CREATE TABLE r (lt VARCHAR, trip_id VARCHAR, start_date VARCHAR, route_id VARCHAR, direction_id INT,
            vehicle_id VARCHAR, current_stop_sequence INT, stop_id VARCHAR, occupancy_status VARCHAR)""")
        con.executemany("INSERT INTO r VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", rows())
        con.execute(f"""COPY (SELECT timezone('America/Los_Angeles', lt::TIMESTAMP) snapshot_time, * EXCLUDE (lt) FROM r)
            TO '{p / "vp.parquet"}' (FORMAT parquet)""")
        cls.out = {k: p / f"{k}.csv" for k in ("hours", "along", "peak")}
        cls.rc = CL.summarise([str(p / "vp.parquet")], str(cls.out["hours"]), str(cls.out["along"]), str(p / "levels.json"),
                              str(cls.out["peak"]))
        cls.lines = {k: {r["line"] for r in csv.DictReader(open(v))} for k, v in cls.out.items()}

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_runs(self):
        self.assertEqual(self.rc, 0)

    def test_peak_stops_count_metro(self):
        self.assertEqual(self.lines["peak"], {"14R", "N"})

    def test_hours_and_tenths_stay_buses(self):
        self.assertEqual(self.lines["hours"], {"14R"})
        self.assertEqual(self.lines["along"], {"14R"})

    def test_metro_readings_kept_as_sent(self):
        n = [r for r in csv.DictReader(open(self.out["peak"])) if r["line"] == "N"]
        reads = sum(int(r["reads"]) for r in n)
        self.assertGreater(reads, 0)
        self.assertEqual(sum(int(r["standing_room"]) for r in n) + sum(int(r["many_seats"]) for r in n), reads)


if __name__ == "__main__":
    unittest.main()
