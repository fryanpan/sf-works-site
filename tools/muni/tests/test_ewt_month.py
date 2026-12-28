"""Tests for tools/muni/muni-ewt/ewt_month.py, the script behind every Muni wait on the site: a made-up month of one
line goes in, and the waits that come out match the formula worked by hand.

Average wait is sum(h^2) / (2 sum(h)) over the gaps h between buses (Transport for London's QSI method). Buses every 10
minutes give 5 minutes. The same buses bunched into gaps of 5 and 15 minutes give 6.25, so 1.25 minutes are excess.

Needs duckdb. Usage: python3 tools/muni/tests/test_ewt_month.py
"""
import csv, gzip, json, os, subprocess, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(os.path.dirname(HERE), "muni-ewt", "ewt_month.py")
DAYS = ["20250902", "20250903", "20250904"]   # a Tuesday to a Thursday
STOPS = ["A", "B", "C"]
BUNCHED, DARK = DAYS[0], DAYS[2]              # buses run bunched on the first day, and the feed goes quiet on the last


def gz(path, header, rows):
    with gzip.open(path, "wt", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def hms(s):
    return "%02d:%02d:%02d" % (s // 3600, s // 60 % 60, s % 60)


class Waits(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import duckdb
        cls.tmp = tempfile.TemporaryDirectory()
        d, out = os.path.join(cls.tmp.name, "x"), os.path.join(cls.tmp.name, "ewt")
        os.makedirs(d)
        # a bus leaves A every 10 minutes from 7:00 to 10:50, and reaches B and C 5 and 10 minutes later
        trips = [("SF:T%02d:2025" % i, 7 * 3600 + 600 * i) for i in range(24)]
        gz(f"{d}/trips.csv.gz", ["trip_id", "route_id", "service_id", "direction_id"], [[t, "SF:25", "S", "0"] for t, _ in trips])
        gz(f"{d}/calendar_dates.csv.gz", ["service_id", "date", "exception_type"], [["S", day, "1"] for day in DAYS])
        gz(f"{d}/stop_times.csv.gz", ["trip_id", "arrival_time", "departure_time", "stop_id", "stop_sequence"],
           [[t, hms(t0 + 300 * k), hms(t0 + 300 * k), s, k + 1] for t, t0 in trips for k, s in enumerate(STOPS)])
        obs = []
        for day in DAYS:
            for i, (t, t0) in enumerate(trips):
                if day == DARK and i >= 12:
                    continue                                        # nothing from 9:00 on
                late = 300 if day == BUNCHED and i % 2 else 0       # every other bus 5 minutes late: gaps of 15, 5, 15, 5
                for k, s in enumerate(STOPS):
                    at = t0 + 300 * k
                    row = [t, day, k + 1, s, "SF:25", "0", hms(at + late), hms(at + late), hms(at), hms(at), "0"]
                    obs += [row, list(row)] if (i, k) == (3, 1) else [row]   # 511 repeats some rows, and a repeat isn't a second bus
        gz(f"{d}/stop_observations.csv.gz",
           ["trip_id", "service_date", "stop_sequence", "to_stop_id", "route_id", "direction_id", "observed_departure_time",
            "observed_arrival_time", "scheduled_departure_time", "scheduled_arrival_time", "uncertainty"], obs)
        r = subprocess.run([sys.executable, SCRIPT, d, out, "2025-09"], capture_output=True, text=True)
        assert r.returncode == 0, r.stderr
        cur = duckdb.sql(f"SELECT * FROM '{out}/hourly/2025-09.parquet'")
        cls.rows = {(x["sdate"], x["stop"], x["hr"]): x for x in (dict(zip(cur.columns, v)) for v in cur.fetchall())}
        with open(f"{out}/diag/2025-09.json") as f:
            cls.diag = json.load(f)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_even_buses_wait_half_the_gap(self):
        b = self.rows[DAYS[1], "B", 8]
        self.assertEqual((b["eb"], b["ob"]), (6, 6))
        self.assertAlmostEqual(b["hswt"], 5)
        self.assertAlmostEqual(b["hawt"], 5)

    def test_bunched_buses_wait_longer(self):
        b = self.rows[BUNCHED, "B", 8]
        self.assertAlmostEqual(b["hswt"], 5)
        self.assertAlmostEqual(b["hawt"], (5 ** 2 + 15 ** 2) / (2 * (5 + 15)))
        self.assertAlmostEqual(b["hawt"] - b["hswt"], 1.25)

    def test_the_first_bus_has_no_wait_and_the_first_stop_no_block(self):
        self.assertFalse([k for k in self.rows if k[1] == "A"])
        self.assertEqual(self.rows[DAYS[1], "B", 7]["eb"], 6)
        self.assertAlmostEqual(self.rows[DAYS[1], "B", 7]["ssh"], 5 * 600)   # six buses, five gaps

    def test_a_repeated_row_is_one_bus(self):
        self.assertEqual(self.diag["after_first_stop_and_nulls"] - self.diag["after_dedupe"], 3)
        self.assertEqual(self.rows[DAYS[1], "B", 7]["ob"], 6)

    def test_an_outage_is_left_out(self):
        self.assertEqual(self.rows[DARK, "B", 10]["excl"], "feed_outage")
        self.assertIsNone(self.rows[DARK, "B", 8]["excl"])
        self.assertIsNone(self.rows[BUNCHED, "B", 10]["excl"])


if __name__ == "__main__":
    unittest.main()
