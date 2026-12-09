#!/usr/bin/env python3
"""Residents 65 and over per 2020 census block group in San Francisco, from the Census 2020 DHC table P12.

    tools/travel/census-seniors.py            # read the extract, fetching it once if absent
    tools/travel/census-seniors.py --update   # the same: see INCREMENTAL
    tools/travel/census-seniors.py --refresh  # re-read the table

Task t-RBF_F1oItK-g (Bryan, 2026-12-09, on the Comfort Map's seniors' term: "Can we use senior share within some
radius as the most likely walkers"). lib/signal_comfort.py weights each signal crossing's seniors' points by the 65+
share of residents within a quarter mile, read from this extract. P12 is "Sex by Age for Selected Age Categories";
the columns read are P12_001N (total), P12_020N to P12_025N (male 65 and 66 years to 85 years and over) and
P12_044N to P12_049N (female, the same bands), labels confirmed against
https://api.census.gov/data/2020/dec/dhc/groups/P12.json on 2026-12-09. The table comes from data.census.gov's keyless
table API, as tools/school-trips/census-children.py reads the same table by block.

The published total it reproduces (research/sources/census-dhc-p12-block-groups.md): the 681 block groups add to
San Francisco County's 873,965 residents, 65,137 men and 76,962 women 65 and over, 16.3%, the county figures
lib/signal_comfort.py carries.

INCREMENTAL. The 2020 DHC is a final release: its counts never change, so there is no change marker to ask, and
--update re-reads nothing once the extract is on disk with at least FLOOR block groups. A failed read keeps the copy on
disk. The check is recorded in data/pipeline-state/sources.json. The checks in pipeline/transportation-quality.py
(census-seniors) run after every update: the row floor, unique GEOIDs, 65+ within each total, and the county sums
equal to the published figures.

Writes data/extract/census-dhc/p12-blockgroups.json: one record per block group, {"geoid" (12 digits), "total", "a65"}.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402,F401
import argparse  # noqa: E402
import json  # noqa: E402
import urllib.request  # noqa: E402

from extract import Extract  # noqa: E402
from lib import pipeline_state  # noqa: E402

URL = "https://data.census.gov/api/access/data/table?id=DECENNIALDHC2020.P12&g=050XX00US06075$1500000"
UA = "Mozilla/5.0 (research client; census-seniors.py)"
A65 = ["P12_%03dN" % i for i in range(20, 26)] + ["P12_%03dN" % i for i in range(44, 50)]
MARKER = "census:dhc2020-p12-bg"
FLOOR = 670   # San Francisco has 681 block groups in 2020
# San Francisco County, Census 2020 DHC P12 (lib/signal_comfort.py SENIOR_MEN, SENIOR_WOMEN, SF_RESIDENTS)
COUNTY = {"total": 873965, "a65": 65137 + 76962}


def fetch():
    req = urllib.request.Request(URL, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=300) as fh:
        rows = json.load(fh)["response"]["data"]
    head, body = rows[0], rows[1:]
    col = {c: i for i, c in enumerate(head)}
    out = []
    for r in body:
        gid = r[col["GEO_ID"]]
        assert gid.startswith("1500000US"), gid
        out.append({"geoid": gid[len("1500000US"):], "total": int(r[col["P12_001N"]]),
                    "a65": sum(int(r[col[c]]) for c in A65)})
    out.sort(key=lambda x: x["geoid"])
    # A short or wrong read must never replace a good copy.
    if len(out) < FLOOR:
        raise ValueError("P12 read returned %d block groups, under the floor of %d" % (len(out), FLOOR))
    sums = {k: sum(x[k] for x in out) for k in COUNTY}
    if sums != COUNTY:
        raise ValueError("P12 block groups add to %s, not the county's %s" % (sums, COUNTY))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--update", action="store_true")
    ap.add_argument("--refresh", action="store_true")
    a = ap.parse_args()
    ex = Extract("census-dhc")
    have = ex.read("p12-blockgroups")
    refresh = a.refresh or not have or len(have.records) < FLOOR
    try:
        r = ex.fetch_or_read("p12-blockgroups", fetch, refresh=refresh,
                             meta={"source": "Census 2020 Demographic and Housing Characteristics (DHC), table P12, "
                                             "San Francisco County block groups, via data.census.gov's table API (no key)",
                                   "url": URL, "a65": A65})
    except Exception as exc:  # noqa: BLE001
        if not (a.update and have):
            raise
        pipeline_state.record(MARKER, "failed", detail="re-read failed, copy of %s kept: %s" % (have.fetched_on, exc))
        print("  P12 block group re-read failed (%s); keeping the copy read %s" % (exc, have.fetched_on))
        return
    if a.update:
        pipeline_state.record(MARKER, "changed" if refresh else "unchanged", version="2020 DHC",
                              detail="a final decennial release; re-read only when the copy is missing or short")
    tot = sum(x["total"] for x in r.records)
    a65 = sum(x["a65"] for x in r.records)
    print("  P12 block groups: %d (read %s); residents %d; 65+ %d (%.1f%%)" % (
        len(r.records), r.fetched_on, tot, a65, 100.0 * a65 / tot))


if __name__ == "__main__":
    main()
