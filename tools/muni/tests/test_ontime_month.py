"""Tests for tools/muni/muni-ewt/ontime_month.py: a trip's first stop is scored, as SFMTA scores it, and its last stop is not.

Bryan, 2026-12-09: "Let's remove our special case for first stop
to be compatible." SFMTA counts "vehicle timepoint departures", origin terminals included.

  - the rule: the WHERE clauses ontime_month.py scores observations with, run in SQLite on one made-up trip, keeps the
    first stop (511's sequence 1, and the timetable's first stop that 511 numbers 2) and drops the last;
  - end to end (needs duckdb, skipped without it): ontime_month.py on a made-up month of one four-stop trip writes
    three scored departures, the first stop among them, though ewt_month.py builds no stop-hour block there.

Usage: python3 tools/muni/tests/test_ontime_month.py
"""
import ast, csv, gzip, os, re, sqlite3, subprocess, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(os.path.dirname(HERE), "muni-ewt", "ontime_month.py")


def scored_where():
    """The WHERE clauses that pick the scored observations, as one: the other stops (table o2) or the first stops added
    back after cleaning (table f1), with SCORED and FIRST filled in."""
    src = open(SCRIPT).read()
    consts = {t.id: ast.literal_eval(n.value) for n in ast.parse(src).body if isinstance(n, ast.Assign)
              for t in n.targets if isinstance(t, ast.Name) and isinstance(n.value, ast.Constant) and isinstance(n.value.value, str)}
    fill = lambda w: re.sub(r"\{(\w+)\}", lambda g: consts[g.group(1)], w)
    m = re.search(r"CREATE TABLE o2 AS SELECT \* FROM o0 WHERE (.+?) QUALIFY", src)
    assert m, "ontime_month.py no longer builds o2 as expected"
    f = re.search(r"CREATE TABLE f1 AS SELECT \* FROM o0 WHERE (.+?)\n", src)
    return f"({fill(m.group(1))})" + (f" OR ({fill(f.group(1))})" if f else "")


class Rule(unittest.TestCase):
    def test_first_stop_kept_last_dropped(self):
        con = sqlite3.connect(":memory:")
        con.execute("CREATE TABLE o0 (stop TEXT, seq INT, gfirst INT, glast INT, dir TEXT, a INT)")
        con.executemany("INSERT INTO o0 VALUES (?, ?, ?, ?, ?, ?)", [
            ("first_seq1", 1, 1, 0, "0", 28800),       # the trip's first stop, 511 sequence 1
            ("first_seq2", 2, 1, 0, "0", 28800),       # the timetable's first stop, which 511 numbers 2
            ("middle", 3, 0, 0, "0", 29400),
            ("last", 4, 0, 1, "0", 30000),
            ("no_time", 5, 0, 0, "0", None),
        ])
        kept = {r[0] for r in con.execute(f"SELECT stop FROM o0 WHERE {scored_where()}")}
        self.assertEqual(kept, {"first_seq1", "first_seq2", "middle"})


def _gz(path, header, rows):
    with gzip.open(path, "wt", newline="") as f:
        w = csv.writer(f); w.writerow(header); w.writerows(rows)


class EndToEnd(unittest.TestCase):
    def test_month_scores_first_stop(self):
        try:
            import duckdb
        except ImportError:
            self.skipTest("duckdb not installed")
        with tempfile.TemporaryDirectory() as t:
            d, e = os.path.join(t, "x"), os.path.join(t, "ewt")
            os.makedirs(d); os.makedirs(os.path.join(e, "hourly"))
            trip, stops = "SF:T1:20250901", ["A", "B", "C", "D"]
            _gz(f"{d}/trips.csv.gz", ["trip_id", "service_id", "direction_id"], [[trip, "S1", "0"]])
            _gz(f"{d}/calendar_dates.csv.gz", ["service_id", "date", "exception_type"], [["S1", "20250901", "1"]])
            _gz(f"{d}/stop_times.csv.gz", ["trip_id", "arrival_time", "departure_time", "stop_id", "stop_sequence", "timepoint"],
                [[trip, f"08:{10 * i:02d}:00", f"08:{10 * i:02d}:00", s, str(i + 1), "1"] for i, s in enumerate(stops)])
            obs = ["08:00:00", "08:10:30", "08:21:00", "08:30:00"]
            _gz(f"{d}/stop_observations.csv.gz",
                ["trip_id", "service_date", "stop_sequence", "to_stop_id", "route_id", "direction_id", "observed_departure_time",
                 "observed_arrival_time", "scheduled_departure_time", "scheduled_arrival_time"],
                [[trip, "20250901", str(i + 1), s, "SF:25", "0", obs[i], obs[i], f"08:{10 * i:02d}:00", f"08:{10 * i:02d}:00"]
                 for i, s in enumerate(stops)])
            # stop-hour blocks as ewt_month.py builds them: none at the trip's first stop (its cleaning rule 1)
            duckdb.sql(f"""COPY (SELECT '25' route, 0 dir, stop, '20250901' sdate, 8 hr, CAST(NULL AS VARCHAR) excl
              FROM (VALUES ('B'), ('C'), ('D')) v(stop)) TO '{e}/hourly/2025-09.parquet' (FORMAT parquet)""")
            r = subprocess.run([sys.executable, SCRIPT, d, e, "2025-09"], capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)
            rows = list(csv.DictReader(open(f"{e}/ontime/2025-09-stops.csv")))
            self.assertEqual(sorted(x["stop"] for x in rows), ["A", "B", "C"])
            self.assertEqual(sum(int(x["n"]) for x in rows), 3)


if __name__ == "__main__":
    unittest.main()
