"""Excess wait at each stop of each frequent Muni line in SFMTA's weekday peak hours, for one month: ewt_stop_hours.py on weekdays only.

For the white paper's map of peak-hour excess wait along each line (Bryan, 2026-12-04: "And peak hour excess wait times
along each line on a map"). Peak hours are SFMTA's weekday peak periods, "AM (6am-9am) and PM (4pm-7pm)" (SFMTA, 2025
Title VI Program Update, Vehicle Load methodology, PDF p. 55, sfmta.com/media/43785/download, read 2026-12-04): clock
hours 6, 7, 8, 16, 17 and 18 of service dates ewt_month.py types 'weekday' (its holiday rule moves a holiday to Sunday).

Nothing about the excess wait is restated here. The month's hourly blocks are cut to those weekday hours, every column
kept, and ewt_stop_hours.py runs on the cut unchanged, so its rules (frequent lines, the excl set, service-date hours
where Muni ran under half its scheduled departures, the 30-minute guard, TfL's weights) apply as they do to the
all-day file. Cutting by whole service-date hours keeps each date-hour's every row, so the under-half rule sees the
same rows it sees in the full month.

Input: one month's hourly/<YYYY-MM>.parquet (ewt_month.py). Output: gzipped CSV in ewt_stop_hours.py's layout (route,
dir, stop, hr, eb, ob, swt, awt, blocks), peak hours only. Check: the output's departures at each route, stop and hour
are no more than the all-day stophours file's, when that file is given. Runs on the VM from post_all.sh; reads no
network.
Usage: python3 ewt_stop_peak.py <hourly YYYY-MM.parquet> <out.csv.gz> [all-day stophours YYYY-MM.csv.gz to check against]
"""
import os, subprocess, sys, tempfile
import duckdb

PEAK_HOURS = (6, 7, 8, 16, 17, 18)  # SFMTA's weekday peak periods, 6-9 am and 4-7 pm (docstring)
HERE = os.path.dirname(os.path.abspath(__file__))


def main(argv):
    if len(argv) < 2:
        print(__doc__)
        return 2
    src, out = argv[:2]
    check = argv[2] if len(argv) > 2 else None
    con = duckdb.connect()
    with tempfile.TemporaryDirectory(prefix="ewt-peak-") as tmp:
        cut = os.path.join(tmp, "peak.parquet")
        con.execute(f"""COPY (SELECT * FROM read_parquet('{src}') WHERE daytype = 'weekday'
            AND hr IN ({', '.join(map(str, PEAK_HOURS))})) TO '{cut}' (FORMAT parquet)""")
        days = con.execute(f"SELECT count(DISTINCT sdate) FROM read_parquet('{cut}')").fetchone()[0]
        if days < 5:
            print(f"ewt_stop_peak: FAIL {src}: {days} weekdays with peak-hour blocks, fewer than 5")
            return 1
        r = subprocess.run([sys.executable, os.path.join(HERE, "ewt_stop_hours.py"), cut, out], capture_output=True, text=True)
        sys.stdout.write(r.stdout)
        if r.returncode:
            sys.stderr.write(r.stderr)
            return r.returncode
    hrs = {h for (h,) in con.execute(f"SELECT DISTINCT hr FROM read_csv('{out}', header=true)").fetchall()}
    if not hrs or not hrs <= set(PEAK_HOURS):
        print(f"ewt_stop_peak: FAIL {out}: hours {sorted(hrs)} outside the peak hours {PEAK_HOURS}")
        return 1
    if check:
        bad = con.execute(f"""SELECT count(*) FROM read_csv('{out}', header=true, types={{'stop': 'VARCHAR'}}) p
            LEFT JOIN read_csv('{check}', header=true, types={{'stop': 'VARCHAR'}}) a USING (route, dir, stop, hr)
            WHERE a.eb IS NULL OR p.eb > a.eb OR p.ob > a.ob""").fetchone()[0]
        if bad:
            print(f"ewt_stop_peak: FAIL {out}: {bad} route-stop-hours with more departures than {check}, or missing from it")
            return 1
    print(f"ewt_stop_peak: {out}: {days} weekdays, peak hours {sorted(hrs)}" + (f", within {check}" if check else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
