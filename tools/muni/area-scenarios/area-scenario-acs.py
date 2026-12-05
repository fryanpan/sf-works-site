#!/usr/bin/env python3
"""Car ownership by SF census tract for the area scenario planner's before and after split: ACS 2019-2023 5-year B08141 (workers by vehicles available) and B25044 (households by vehicles available), in data/extract/census-acs/vehicles-tract-2023.json.

    python3 tools/muni/area-scenarios/area-scenario-acs.py           # fetch (light)
    python3 tools/muni/area-scenarios/area-scenario-acs.py --check

From data.census.gov's table endpoint, which needs no key (api.census.gov now does; tools/travel/sf-mode-share.py does
the same). Per tract: workers 16 and over who live there (B08141_001E) and those in households with no vehicle
(B08141_002E); households (B25044_001E) and those with no vehicle, owners (B25044_003E) plus renters (B25044_010E).

Checks (a failure exits 1 and keeps the old file): at least 240 tracts; county sums within 1% of the county's own
5-year figures from the same endpoint (B08141_001E, B25044_001E). Idempotent: the file changes only when the data does.
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import json
import time
import urllib.error
import urllib.request

ROOT = pathlib.Path(paths.ROOT)
OUT = ROOT / "data/extract/census-acs/vehicles-tract-2023.json"
URL = "https://data.census.gov/api/access/data/table?id=ACSDT5Y2023.{t}&g=050XX00US06075{g}"
MIN_TRACTS = 240


def table(t, g):
    req = urllib.request.Request(URL.format(t=t, g=g), headers={"User-Agent": "Mozilla/5.0 (sf-works data fetch)"})
    for k in range(4):   # the endpoint answers 500 now and then
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                d = json.load(r)["response"]["data"]
            break
        except urllib.error.HTTPError:
            if k == 3:
                raise
            time.sleep(10 * (k + 1))
    head = d[0]
    return [dict(zip(head, row)) for row in d[1:]]


def num(x):
    return 0 if x in (None, "", "null") else int(float(x))


def fetch():
    w = {r["GEO_ID"][-11:]: r for r in table("B08141", "$1400000")}
    h = {r["GEO_ID"][-11:]: r for r in table("B25044", "$1400000")}
    recs = []
    for t in sorted(set(w) | set(h)):
        a, b = w.get(t, {}), h.get(t, {})
        recs.append({"tract": t, "workers": num(a.get("B08141_001E")), "workers_no_vehicle": num(a.get("B08141_002E")),
                     "households": num(b.get("B25044_001E")),
                     "households_no_vehicle": num(b.get("B25044_003E")) + num(b.get("B25044_010E"))})
    cw = num(table("B08141", "")[0]["B08141_001E"])
    ch = num(table("B25044", "")[0]["B25044_001E"])
    return {"source": "census-acs", "key": "vehicles-tract-2023",
            "meta": {"tables": ["B08141", "B25044"], "product": "ACS 5-year 2019-2023", "geo": "San Francisco census tracts (2020)",
                     "url": URL.format(t="<table>", g="$1400000"), "county_workers": cw, "county_households": ch},
            "records": recs}


def check(d):
    r = d["records"]
    if len(r) < MIN_TRACTS:
        sys.exit("CHECK FAILED: %d tracts" % len(r))
    for k, c in (("workers", "county_workers"), ("households", "county_households")):
        s = sum(x[k] for x in r)
        if abs(s - d["meta"][c]) > 0.01 * d["meta"][c]:
            sys.exit("CHECK FAILED: %s sum %d against the county's %d" % (k, s, d["meta"][c]))
    if any(x["workers_no_vehicle"] > x["workers"] or x["households_no_vehicle"] > x["households"] for x in r):
        sys.exit("CHECK FAILED: a tract with more carless than total")


def main():
    from lib.stable import write_json
    if "--check" in sys.argv:
        check(json.load(open(OUT)))
        print("ok")
        return
    d = fetch()
    check(d)
    write_json(str(OUT), d, indent=1, sort_keys=True)
    print("wrote %s: %d tracts" % (OUT, len(d["records"])))


if __name__ == "__main__":
    main()
