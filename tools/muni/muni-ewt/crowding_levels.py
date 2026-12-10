"""How full Muni buses are, by occupancy level: each line and direction by hour of day and by tenth of the route, from our 511 vehicle-position archive.

Bryan, 2026-11-16 on a line's page: "Do we have a sense of where the
crowding is along the line too?", then "Can we show the live crowding level instead as an area chart showing all four
types, and use a separate chart for inbound vs. outbound". The line pages and the overview draw these as stacked areas.

Levels. Every occupancy_status SFMTA's feed can send is its own column, unmerged (Bryan, 2026-11-16, thread
1b9on6wr4q9i: "is there a separate rating for full? Please keep all of the original categories"): empty, many_seats,
few_seats, standing_room, crushed, full, not_accepting. On 8 to 16 November 2026 the feed sent EMPTY, MANY_SEATS,
FEW_SEATS and STANDING_ROOM_ONLY for nearly every read, FULL and NOT_ACCEPTING_PASSENGERS a few hundred times, and
CRUSHED_STANDING_ROOM_ONLY never. A read with any other level stops the run.

Rules are crowding_by_hour.py's and optimizer_crowding.py's, imported, not restated: an in-service read has a trip_id
and an occupancy_status; lines with no passenger counter (NO_COUNTER) and vehicles that read EMPTY at every in-service
read are left out; buses (trolley and motor coaches, MODE_SQL) and, in the three stop and route files only (--peak-stops,
--bell-stops, --route-periods), Muni Metro trains (crowding_by_hour.COUNTED_SQL), whose one reading per train stands
for the whole train; the hour and tenth files stay buses only, as crowding_by_hour.py's, for the optimizer and the
bus pages; a clock hour counts when the archive holds SNAP_HOUR
of its 20 snapshots, a service day when MIN_GOOD_HOURS of its 21 hours 04:00 to 01:00 do, and a counted day's short
hours are dropped with the rest of the day kept (optimizer_crowding.service_hours). Hours are Pacific wall-clock hours.
The hours CSV's `days` is the counted days of that day type with in-service reads in that hour, as crowding_by_hour.py's;
the along CSV's is the counted weekdays, and its tenths hold the reads of their good hours.
crowding_by_hour.csv stays as it is for the optimizer; this writes its own files.

Position along the route (weekdays only): a read's current_stop_sequence over the trip's highest in the archive, as
optimizer_crowding.py reads it, rescaled so the first stop is 0 and the last 1, (seq - 1) / (max - 1), and binned into
tenths 0 to 9 (1.0 in tenth 9), the bins the line page's other along-the-line charts use. A trip is one (trip_id,
start_date, vehicle_id) with at least MIN_READS reads and a highest sequence above 1, both taken over all its in-service
reads, short hours included, so a trip that crosses a short hour keeps its true length. [inference — mine] The highest
sequence seen stands in for the trip's last stop; a trip whose last reads were lost is stretched a little.

Peak hours at each stop (--peak-stops): weekday reads in SFMTA's peak periods only, "AM (6am-9am) and PM (4pm-7pm)"
(SFMTA, 2025 Title VI Program Update, Vehicle Load methodology, PDF p. 55, sfmta.com/media/43785/download, read
2026-12-04), Pacific clock hours 6 to 8 and 16 to 18, by line, direction, AM or PM, and the stop the bus is at or
heading to (the feed's stop_id, SFMTA's five-digit stop code), so a map can colour the stretch that ends at that stop
without rescaling stop sequences across a line's short-turn patterns. Weekdays exclude the holidays Muni runs a Sunday
timetable on (optimizer_build.known_holidays: Thanksgiving, Labor Day, Christmas, New Year's), as ewt_month.py's
day types do. Both directions are kept; SFMTA's own count takes the peak direction only. For the map of peak-hour
crowding along each line (Bryan, 2026-12-04: "the thing I want to see is peak hour crowding along each line on a map").

School bell hours (--bell-stops, --route-periods): the same reads cut to SFUSD's school bell windows on SFUSD school
days, school_bells.py's rule (data/muni-ewt/sfusd-bells.json: morning 7:55 to 9:30 AM, afternoon 3:35 to 4:45 PM and
1:15 to 3:30 PM on Wednesdays, from the middle and high school bells less or plus 45 minutes; the school calendar's
holidays and recesses left out). A read counts in a window by its Pacific clock minute and its trip's service day.
--bell-stops is --peak-stops' table for the two bell periods (bell_am, bell_pm), so the peak map's stretches can be
coloured the same way; its `days` is the counted school days. With under MIN_SCHOOL_DAYS counted school days in the
window (summer, a long recess) none of the three bell files is written and the last term's stay, so a summer run fails nothing. --route-periods counts trips, both directions together,
for each line in four periods: SFMTA's peak hours (am, pm, as --peak-stops) and the two bell periods, all four on
school days only, so the readout compares clock windows on the same days (days = school days). --bell-json writes the
school days the two files cover. A trip is one
(trip_id, start_date, vehicle_id) with MIN_READS or more reads in the period, and it is crowded when standing room or
fuller at TRIP_SHARE (10%) or more of them, optimizer_crowding.py's rule (SFMTA's "crowded at 10% of stops", applied to
the feed's levels), counted on the period's reads alone. Columns: line, period, days, trips, crowded_trips, reads,
crowded_reads. Bryan asked for the 29 and 14R by name (a supervisor's note: the 29 "serves youth who travel across the
city to get to school. It is often extremely packed").

Run on the GCP VM (team rule: heavy reads stay off the laptop), over the day parquets the archive and its backfill hold.
Outputs, sorted, no run stamp: --hours CSV (line, direction, day_type, hour), --along CSV (line, direction, tenth),
optional --peak-stops CSV (line, direction, period, stop), each with days, reads and a count at each level; --json, the counted days by day type (complete_days, the name the quality
check reads) and each one's short hours of day (short_hours).
Checks before writing (a failure exits 1 and writes nothing): at least two counted weekdays; no level outside the
seven above; the level counts add up to reads on every row; every tenth 0 to 9.
Usage: python3 crowding_levels.py DIR/*.parquet --hours H.csv --along A.csv --json OUT.json [--peak-stops P.csv]
         [--bell-stops B.csv --route-periods R.csv --bell-json BJ.json]
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import csv, datetime as dt, io, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, paths.ROOT)  # for optimizer_crowding.py's lib import

MIN_READS = 4  # optimizer_crowding.py's trip floor
MIN_SCHOOL_DAYS = 5  # counted school days before the bell files are written; fewer (summer, winter recess) keeps the old ones
PEAKS = {"am": (6, 7, 8), "pm": (16, 17, 18)}  # SFMTA's weekday peak periods, 6-9 am and 4-7 pm (docstring)
LEVELS = {"EMPTY": "empty", "MANY_SEATS_AVAILABLE": "many_seats", "FEW_SEATS_AVAILABLE": "few_seats", "STANDING_ROOM_ONLY": "standing_room",
          "CRUSHED_STANDING_ROOM_ONLY": "crushed", "FULL": "full", "NOT_ACCEPTING_PASSENGERS": "not_accepting"}


def write(path, rows):
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=list(rows[0]), lineterminator="\n")
    w.writeheader()
    w.writerows(rows)
    with open(path, "w", encoding="utf-8") as f:
        f.write(buf.getvalue())


def bell_sql(W, col="mins", day="wd"):
    """A SQL CASE naming each read's bell period from school_bells.windows() (weekday 0 = Monday), or NULL."""
    return "CASE " + " ".join(f"WHEN {day} = {k} AND {col} >= {a} AND {col} < {b} THEN '{p}'"
                              for p, w in sorted(W.items()) for k, (a, b) in sorted(w.items())) + " END"


def summarise(files, hours_path, along_path, json_path, peak_path=None, bell_path=None, route_path=None, bell_json=None):
    import duckdb
    from optimizer_crowding import CROWDED, GOOD_SQL, NO_COUNTER, READ_SQL, service_hours
    from crowding_by_hour import MODE_SQL, COUNTED_SQL
    con = duckdb.connect()
    con.execute("SET threads=1")
    src = ", ".join(f"'{f}'" for f in sorted(files))
    con.execute(f"""CREATE TABLE v AS SELECT DISTINCT snapshot_time AT TIME ZONE 'America/Los_Angeles' lt, trip_id, start_date,
        route_id, direction_id, vehicle_id, current_stop_sequence seq, stop_id, occupancy_status st,
        hour(snapshot_time AT TIME ZONE 'America/Los_Angeles') hr
      FROM read_parquet([{src}])""")
    complete, short, _ = service_hours(con)
    kind = lambda d: "weekend" if dt.datetime.strptime(d, "%Y%m%d").weekday() >= 5 else "weekday"
    ndays = {k: sum(kind(d) == k for d in complete) for k in ("weekday", "weekend")}
    errors = []
    if ndays["weekday"] < 2:
        errors.append(f"fewer than two counted weekdays: {complete}")
    inl = ", ".join(f"'{d}'" for d in complete) or "''"
    nc = ", ".join(f"'{c}'" for c in NO_COUNTER)
    if set(CROWDED) - set(LEVELS):
        errors.append(f"optimizer_crowding.CROWDED has levels this script doesn't count: {set(CROWDED) - set(LEVELS)}")
    known = ", ".join(f"'{c}'" for c in LEVELS)
    # each trip's read count and highest stop over all its in-service reads, short hours included
    con.execute(f"""CREATE TABLE trips AS SELECT trip_id, start_date, vehicle_id, count(*) n_trip, max(seq) mx FROM v
        WHERE {READ_SQL} AND start_date IN ({inl}) GROUP BY ALL""")
    con.execute(f"""CREATE TABLE s AS SELECT *, {MODE_SQL} AS vmode, CASE WHEN dayofweek(strptime(start_date, '%Y%m%d')) IN (0, 6)
        THEN 'weekend' ELSE 'weekday' END dtype FROM v WHERE {READ_SQL} AND start_date IN ({inl})
        AND {GOOD_SQL}""")
    hdays = dict(((k, int(h)), n) for k, h, n in con.execute("SELECT dtype, hr, count(DISTINCT start_date) FROM s GROUP BY 1, 2").fetchall())  # as crowding_by_hour.py's
    other = con.execute(f"SELECT DISTINCT st FROM s WHERE st NOT IN ({known})").fetchall()
    if other:
        errors.append(f"occupancy levels this script doesn't know: {other}")
    con.execute("CREATE TABLE nocount AS SELECT vehicle_id FROM s GROUP BY 1 HAVING bool_and(st = 'EMPTY')")
    # buses and Muni Metro trains; bus marks the buses, which the hour and tenth files keep to (docstring)
    con.execute(f"""CREATE TABLE b AS SELECT s.*, trips.n_trip, trips.mx, vmode IN ('trolley', 'motor') AS bus
        FROM s JOIN trips USING (trip_id, start_date, vehicle_id)
        WHERE route_id NOT IN ({nc}) AND vehicle_id NOT IN (SELECT vehicle_id FROM nocount) AND {COUNTED_SQL}""")
    cols = ", ".join(f"sum((st = '{k}')::int) AS \"{v}\"" for k, v in LEVELS.items())
    counts = f"count(*) n, {cols}"

    def rows_of(q, key, nd):
        out = []
        for r in con.execute(q).fetchall():
            line, d, *rest = r
            k, n, lv = rest[:len(key)], rest[len(key)], [int(x) for x in rest[len(key) + 1:]]
            if sum(lv) != n:
                errors.append(f"{line} {d} {k}: levels add to {sum(lv)}, reads {n}")
            out.append({"line": line, "direction": "" if d is None else int(d), **dict(zip(key, (int(x) if isinstance(x, (int, float)) else x for x in k))),
                        "days": nd(k), "reads": int(n), **dict(zip(LEVELS.values(), lv))})
        return out

    hours = rows_of(f"SELECT route_id, direction_id, dtype, hr, {counts} FROM b WHERE bus GROUP BY ALL ORDER BY 1, 2, 3, 4",
                    ("day_type", "hour"), lambda k: hdays[(k[0], int(k[1]))])
    along = rows_of(f"""SELECT route_id, direction_id, least(9, floor(10 * (seq - 1) / (mx - 1)))::int tenth, {counts} FROM b
          WHERE bus AND dtype = 'weekday' AND seq IS NOT NULL AND seq >= 1 AND n_trip >= {MIN_READS} AND mx > 1 GROUP BY ALL ORDER BY 1, 2, 3""",
                    ("tenth",), lambda k: ndays["weekday"])
    peak = []
    if peak_path:
        from optimizer_build import known_holidays
        hol = sorted({h for d in complete for h in known_holidays(f"{d[:4]}-{d[4:6]}")} & set(complete))
        per = " ".join(f"WHEN hr IN ({', '.join(map(str, h))}) THEN '{k}'" for k, h in PEAKS.items())
        hx = ", ".join(f"'{d}'" for d in hol) or "''"
        peak = rows_of(f"""SELECT route_id, direction_id, CASE {per} END period, stop_id, {counts} FROM b
              WHERE dtype = 'weekday' AND start_date NOT IN ({hx}) AND stop_id IS NOT NULL
              AND hr IN ({', '.join(str(h) for v in PEAKS.values() for h in v)}) GROUP BY ALL ORDER BY 1, 2, 3, 4""",
                       ("period", "stop"), lambda k: ndays["weekday"] - len(hol))
        if not peak:
            errors.append("no peak-hour rows")
        from crowding_by_hour import METRO_LINES
        if not {r["line"] for r in peak} & set(METRO_LINES):
            errors.append("no Muni Metro rows in the peak-hour stop file (its trains send readings; did the vehicle filter drop them?)")
    bell, routes, school = [], [], []
    if bell_path or route_path:
        import school_bells
        from optimizer_build import known_holidays
        from optimizer_crowding import TRIP_SHARE
        errors += school_bells.check()
        try:
            school = [d for d in complete if school_bells.is_school_day(d)]
        except ValueError as e:
            errors.append(str(e))
        hol = sorted({h for d in complete for h in known_holidays(f"{d[:4]}-{d[4:6]}")} & set(complete))
        wkd = [d for d in complete if kind(d) == "weekday" and d not in hol]
        sx = ", ".join(f"'{d}'" for d in school) or "''"
        wx = ", ".join(f"'{d}'" for d in wkd) or "''"
        con.execute(f"""CREATE TABLE bp AS SELECT *, hour(lt) * 60 + minute(lt) mins,
            isodow(strptime(start_date, '%Y%m%d')) - 1 wd FROM b""")
        per = " ".join(f"WHEN hr IN ({', '.join(map(str, h))}) THEN '{k}'" for k, h in PEAKS.items())
        # every read in a period, once per period it falls in (a bell window and a weekday peak overlap)
        con.execute(f"""CREATE TABLE inper AS
            SELECT *, {bell_sql(school_bells.windows())} period FROM bp WHERE start_date IN ({sx})
            UNION ALL SELECT *, CASE {per} END period FROM bp WHERE start_date IN ({wx})""")
        con.execute("DELETE FROM inper WHERE period IS NULL")
        nd = {"am": len(wkd), "pm": len(wkd), "bell_am": len(school), "bell_pm": len(school)}
        # the readout compares clock windows on the same days: its peaks are counted on school days too
        con.execute(f"""CREATE TABLE inper_s AS SELECT * FROM inper WHERE period LIKE 'bell%'
            UNION ALL SELECT *, CASE {per} END period FROM bp WHERE start_date IN ({sx})""")
        con.execute("DELETE FROM inper_s WHERE period IS NULL")
        if bell_path:
            bell = rows_of(f"""SELECT route_id, direction_id, period, stop_id, {counts} FROM inper
                  WHERE period LIKE 'bell%' AND stop_id IS NOT NULL GROUP BY ALL ORDER BY 1, 2, 3, 4""",
                           ("period", "stop"), lambda k: nd[k[0]])
        if route_path:
            cr = " OR ".join(f"st = '{c}'" for c in CROWDED)
            for line, p, nt, ct, n, c in con.execute(f"""WITH t AS (SELECT route_id, period, trip_id, start_date, vehicle_id,
                    count(*) n, sum(({cr})::int) c FROM inper_s GROUP BY ALL)
                SELECT route_id, period, count(*) FILTER (WHERE n >= {MIN_READS}),
                    count(*) FILTER (WHERE n >= {MIN_READS} AND c >= {TRIP_SHARE} * n), sum(n), sum(c)
                FROM t GROUP BY ALL ORDER BY 1, 2""").fetchall():
                if ct > nt or c > n:
                    errors.append(f"{line} {p}: {ct} crowded of {nt} trips, {c} crowded of {n} reads")
                routes.append({"line": line, "period": p, "days": len(school), "trips": int(nt), "crowded_trips": int(ct),
                               "reads": int(n), "crowded_reads": int(c)})
        if len(school) < MIN_SCHOOL_DAYS:   # summer or a long recess: keep the last school-term files, fail nothing
            print(f"crowding_levels: {len(school)} counted SFUSD school days, under {MIN_SCHOOL_DAYS}; bell files not written")
            bell_path = route_path = bell_json = None
    for r in along:
        if not 0 <= r["tenth"] <= 9:
            errors.append(f"{r['line']} {r['direction']}: tenth {r['tenth']}")
    if not hours or not along:
        errors.append("no rows")
    if errors:
        for e in errors:
            print(f"crowding_levels: FAIL {e}")
        return 1
    hours.sort(key=lambda r: (r["line"], str(r["direction"]), r["day_type"], r["hour"]))
    along.sort(key=lambda r: (r["line"], str(r["direction"]), r["tenth"]))
    write(hours_path, hours)
    write(along_path, along)
    if peak_path:
        peak.sort(key=lambda r: (r["line"], str(r["direction"]), r["period"], r["stop"]))
        write(peak_path, peak)
    if bell_path:
        bell.sort(key=lambda r: (r["line"], str(r["direction"]), r["period"], r["stop"]))
        write(bell_path, bell)
    if route_path:
        routes.sort(key=lambda r: (r["line"], r["period"]))
        write(route_path, routes)
    if bell_json:   # the school days the two bell files cover, written with them so all three stay one term's
        with open(bell_json, "w", encoding="utf-8") as f:
            json.dump({"school_days": school}, f, indent=1)
            f.write("\n")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump({"complete_days": {k: [d for d in complete if kind(d) == k] for k in ("weekday", "weekend")}, "short_hours": short,
                   "school_days": school},
                  f, indent=1, sort_keys=True)
        f.write("\n")
    tot = {v: sum(r[v] for r in hours) for v in LEVELS.values()}
    print(f"crowding_levels: counted days {complete}, short hours {short or 'none'}; {len(hours)} hour rows, {len(along)} tenth rows; reads by level {tot}")
    return 0


def main(argv):
    if any(k not in argv for k in ("--hours", "--along", "--json")):
        print(__doc__)
        return 2
    arg = lambda k: argv[argv.index(k) + 1]
    return summarise([a for a in argv if a.endswith(".parquet")], arg("--hours"), arg("--along"), arg("--json"),
                     arg("--peak-stops") if "--peak-stops" in argv else None,
                     arg("--bell-stops") if "--bell-stops" in argv else None,
                     arg("--route-periods") if "--route-periods" in argv else None,
                     arg("--bell-json") if "--bell-json" in argv else None)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
