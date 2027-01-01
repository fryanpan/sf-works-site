#!/usr/bin/env python3
"""Projects that reach their end date may leave the street work list; one that hasn't ended may not drop off the
North Star network (tools/projects/street-work-list.py, network_match_problems).

Runs the whole script on made-up rows shaped like the year-end read: 26 projects matched by geometry, 19 of them
ending 2026-12-31, and the city's list without those 19 on 2027-01-01.

    python3 tools/projects/tests/test_street_work_network.py
"""
import csv
import datetime as dt
import importlib.util
import os
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
sys.path[:0] = [ROOT, os.path.join(ROOT, "lib")]
spec = importlib.util.spec_from_file_location("street_work_list", os.path.join(os.path.dirname(HERE), "street-work-list.py"))
swl = importlib.util.module_from_spec(spec)
spec.loader.exec_module(swl)

NEW_YEAR = dt.date(2027, 1, 1)
LINE = {"type": "LineString", "coordinates": [[-122.42, 37.76], [-122.421, 37.76]]}
FAR = {"type": "LineString", "coordinates": [[-122.50, 37.70], [-122.501, 37.70]]}


def project(i, end, cnn="[]", line=LINE):
    return {"dotmapsid": str(i), "name": "Project %d" % i, "cnn": cnn, "co_ordinatelinestring": line,
            "start_date": "2026-01-01T00:00:00.000", "end_date": end + "T00:00:00.000"}


ENDING = [project(i, "2026-12-31") for i in range(19)]
STAYING = [project(i, "2028-09-30") for i in range(19, 26)]
CENTERLINE = [project(i, "2028-09-30", cnn="1000") for i in range(26, 30)]


def run(out, projects, today, vertices=20744):
    """The script's own main() on these rows. Returns the projects written, or the message it stopped with."""
    feeds = {"btxj-k9uh": projects, "ygmz-vaxd": [], "5wbp-dwzt": []}

    def fetch(fxf, floor, cache_dir=None, update=False):
        swl.READ_ON[:] = [today]
        return feeds[fxf]

    swl.fetch = fetch
    swl.fetch_mpf = lambda *a: [{"CNN": 1000.0, "CORE_BIKING": "High"}]
    swl.rows_updated_at = lambda fxf: today
    swl.load_north_star = lambda: ({"1000": "Shared"}, "test")
    x, y = LINE["coordinates"][0]
    cell = (int(x / swl._NS_CELL), int(y / swl._NS_CELL))
    swl.load_north_star_geometry = lambda: ({cell: [(x, y, "Shared")]}, vertices)
    sys.argv = ["street-work-list.py", "--update", "--out", out]
    try:
        swl.main()
    except SystemExit as e:
        return str(e)
    with open(os.path.join(out, "street-work.csv"), newline="") as fh:
        return {r["DotMaps id"]: r["Matched by"] for r in csv.DictReader(fh)}


def after_december(projects, **kw):
    with tempfile.TemporaryDirectory() as out:
        first = run(out, ENDING + STAYING + CENTERLINE, dt.date(2026, 12, 30))
        assert len(first) == 30, first
        return run(out, projects, NEW_YEAR, **kw)


# The year end: 19 ended and left, 7 by geometry remain. Nothing was lost, so the list is written.
got = after_december(STAYING + CENTERLINE)
assert isinstance(got, dict), got
assert sorted(got.values()) == ["centerline"] * 4 + ["geometry"] * 7, got

# The city fills in a centerline id: matched the other way, not lost.
got = after_december([project(19, "2028-09-30", cnn="1000")] + STAYING[1:] + CENTERLINE)
assert isinstance(got, dict) and got["19"] == "centerline", got

# A project with years to run leaves the city's list, by either kind of match.
for short, name in ((STAYING[1:] + CENTERLINE, "Project 19"), (STAYING + CENTERLINE[1:], "Project 26")):
    got = after_december(short)
    assert isinstance(got, str) and name in got and "gone from btxj-k9uh" in got, got

# A project is still listed but its line no longer reaches the network.
got = after_december([project(19, "2028-09-30", line=FAR)] + STAYING[1:] + CENTERLINE)
assert isinstance(got, str) and "Project 19" in got and "no longer matches" in got, got

# The city stops publishing lines, or the network file is cut short, on a first run with no list to compare.
with tempfile.TemporaryDirectory() as out:
    got = run(out, [dict(r, co_ordinatelinestring=None) for r in STAYING + CENTERLINE], NEW_YEAR)
    assert isinstance(got, str) and "co_ordinatelinestring" in got, got
with tempfile.TemporaryDirectory() as out:
    got = run(out, STAYING + CENTERLINE, NEW_YEAR, vertices=0)
    assert isinstance(got, str) and "vertices" in got, got

print("ok: ended projects leave the list, and one that hasn't ended can't drop off the network")
