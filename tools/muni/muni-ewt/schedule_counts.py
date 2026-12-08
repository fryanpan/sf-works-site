"""Write site/data/muni-schedule-counts.json: each Muni line's weekday timetabled departures at every stop, each way, by clock hour 5 am to 11 pm, from SFMTA's GTFS.

The site's CI can't read the GTFS zip (it lives in .cache/, outside the repo), so this file is the timetable the
schedule-gap test (site/tests/muni-schedule-gap-test.mjs) reads. That test recomputes each line page's stated gaps
(rush, midday, evening; site_data.py's schedule.gaps) from these raw counts on its own, so a change to how
site_data.py turns the timetable into a gap can't pass by agreeing with itself.

Reads .cache/muni-gtfs/muni_gtfs-current.zip in place (the muni-gtfs step keeps it). Weekday service is what runs on
the feed's last Wednesday, calendar.txt with calendar_dates.txt's exceptions applied, as site_data.py picks it. A
departure counts in the clock hour it leaves; 24:00 and later (the night's owl trips) are left out. Route ids take
site_data.py's renames (C is CA, L-OWL is LOWL, N-OWL is NOWL, LBUS is L).

Output: {"feed": [first, last service date], "day": the Wednesday read, "hours": [5, 23],
"lines": {route: {"<direction_id>:<stop_id>": [departures in hour 5, 6, ... 22]}}}, keys sorted, no run date,
so a rerun on the same feed writes the same bytes. Without the zip it keeps the last file and says so.
Checks before writing: every line has stops, every count is 0 to 60 an hour, the 24 and the 1 are present.
Usage: python3 tools/muni/muni-ewt/schedule_counts.py
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import csv, datetime, io, json, os, zipfile  # noqa: E402

ROOT = paths.ROOT
FEED = os.path.join(ROOT, ".cache", "muni-gtfs", "muni_gtfs-current.zip")
OUT = os.path.join(ROOT, "site", "data", "muni-schedule-counts.json")
H0, H1 = 5, 23
REN = {"C": "CA", "L-OWL": "LOWL", "N-OWL": "NOWL", "LBUS": "L"}


def main():
    if not os.path.exists(FEED):
        print(f"no GTFS feed at {FEED} (run tools/muni/muni-gtfs.py); kept the last {os.path.relpath(OUT, ROOT)}")
        return 0
    z = zipfile.ZipFile(FEED)
    rd = lambda n: csv.DictReader(io.TextIOWrapper(z.open(n), encoding="utf-8-sig", newline=""))  # noqa: E731
    names = set(z.namelist())
    cal = list(rd("calendar.txt"))
    exc = list(rd("calendar_dates.txt")) if "calendar_dates.txt" in names else []
    end = max([r["end_date"] for r in cal] + [r["date"] for r in exc])
    day = datetime.date(int(end[:4]), int(end[4:6]), int(end[6:]))
    day -= datetime.timedelta(days=(day.weekday() - 2) % 7)
    wed = day.strftime("%Y%m%d")
    sv = {r["service_id"] for r in cal if r["wednesday"] == "1" and r["start_date"] <= wed <= r["end_date"]}
    sv |= {r["service_id"] for r in exc if r["date"] == wed and r["exception_type"] == "1"}
    sv -= {r["service_id"] for r in exc if r["date"] == wed and r["exception_type"] == "2"}
    trips = {r["trip_id"]: (REN.get(r["route_id"], r["route_id"]), r["direction_id"]) for r in rd("trips.txt") if r["service_id"] in sv}
    lines = {}
    for r in rd("stop_times.txt"):
        t = trips.get(r["trip_id"])
        if not t or not r["departure_time"]:
            continue
        h = int(r["departure_time"].split(":")[0])
        if H0 <= h < H1:
            row = lines.setdefault(t[0], {}).setdefault(f"{t[1]}:{r['stop_id']}", [0] * (H1 - H0))
            row[h - H0] += 1
    errors = [f"{rt}: no stops" for rt, s in lines.items() if not s]
    errors += [f"{rt} {k}: {max(v)} departures in an hour" for rt, s in lines.items() for k, v in s.items() if max(v) > 60]
    errors += [f"line {rt} missing" for rt in ("24", "1") if rt not in lines]
    if errors:
        print("schedule counts: NOT written:\n  " + "\n  ".join(errors), file=sys.stderr)
        return 1
    iso = lambda d: f"{d[:4]}-{d[4:6]}-{d[6:]}"  # noqa: E731
    out = {"feed": [iso(min(r["start_date"] for r in cal)), iso(end)], "day": iso(wed), "hours": [H0, H1],
           "lines": {rt: dict(sorted(s.items())) for rt, s in sorted(lines.items())}}
    with open(OUT, "w") as f:
        json.dump(out, f, separators=(",", ":"), sort_keys=False)
        f.write("\n")
    print(f"wrote {os.path.relpath(OUT, ROOT)}: {len(lines)} lines, {sum(len(s) for s in lines.values())} stop-directions, weekday {iso(wed)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
