#!/usr/bin/env python3
"""Fetch through-traffic.py's LODES inputs: LEHD LODES 8's 2024 California main origin-destination file for primary
jobs (JT01) and the state's 2020 block crosswalk, from lehd.ces.census.gov, each checked against the tracked manifest.

    python3 tools/street-safety/through-traffic-fetch-lodes.py            # fetch what's missing (about 97 MB), check it
    python3 tools/street-safety/through-traffic-fetch-lodes.py --check    # offline: every file present and unchanged
    python3 tools/street-safety/through-traffic-fetch-lodes.py --refresh  # download every file again and check it

through-traffic.py splits each of MTC's San Francisco zones over the SF-CHAMP zones inside it by their LODES homes plus
jobs. Files, URLs and the local folder: lib/through_traffic_inputs.py (LODES_FILES, LODES). Pins: data/extract/
through-traffic/inputs-manifest.json, section lodes8-ca-2024. The Census Bureau republishes LODES files now and then,
so a changed hash stops the script with the old copy kept unless --accept.

After the fetch it writes the small table prep's LODES step comes down to, tracked so it can be checked without the
97 MB download: data/extract/through-traffic/lodes-sf-blocks-2024.csv, one row per 2020 San Francisco block that has a
home or a job in the OD file (block, its crosswalk point, primary jobs of the people living there and of the people
working there, S000). prep adds the two to weight each SF-CHAMP zone. Checks: every block in San Francisco County,
and the totals at least 350,000 homes and 600,000 jobs.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import through_traffic_inputs as TI  # noqa: E402
import collections  # noqa: E402
import csv  # noqa: E402
import gzip  # noqa: E402
import io  # noqa: E402

from lib import stable  # noqa: E402

DERIVED = TI.ROOT / "data/extract/through-traffic/lodes-sf-blocks-2024.csv"
SF = "06075"


def derive():
    """lodes-sf-blocks-2024.csv from the two raw files (see the docstring)."""
    pts = {}
    with gzip.open(TI.LODES / "ca_xwalk.csv.gz", "rt") as f:
        for r in csv.DictReader(f):
            if r["cty"] == SF:
                pts[r["tabblk2020"]] = (r["blklatdd"], r["blklondd"])
    homes, jobs = collections.Counter(), collections.Counter()
    with gzip.open(TI.LODES / "ca_od_main_JT01_2024.csv.gz", "rt") as f:
        for r in csv.DictReader(f):
            if r["h_geocode"] in pts:
                homes[r["h_geocode"]] += int(r["S000"])
            if r["w_geocode"] in pts:
                jobs[r["w_geocode"]] += int(r["S000"])
    blocks = sorted(set(homes) | set(jobs))
    if not all(b.startswith(SF) for b in blocks) or sum(homes.values()) < 350000 or sum(jobs.values()) < 600000:
        sys.exit("CHECK FAILED: SF blocks %d, homes %d, jobs %d" % (len(blocks), sum(homes.values()), sum(jobs.values())))
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\n")
    w.writerow(["block", "lat", "lon", "homes", "jobs"])
    for b in blocks:
        w.writerow([b, pts[b][0], pts[b][1], homes[b], jobs[b]])
    stable.write_text(DERIVED, out.getvalue())
    print("%s: %d blocks, %d homes, %d jobs" % (DERIVED.relative_to(TI.ROOT), len(blocks), sum(homes.values()),
                                                sum(jobs.values())))


if __name__ == "__main__":
    TI.fetch_main("lodes8-ca-2024", __doc__)
    derive()
