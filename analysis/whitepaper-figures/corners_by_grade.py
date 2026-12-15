#!/usr/bin/env python3
"""The counts in Part 1's "San Francisco Corners by Walking Grade, Weekday Morning Rush" chart and the sentence under it
(part-1/comfort-score.mdx): how many of the comfort map's graded corners get each walking grade, A to F, in the AM peak.

    python3 analysis/whitepaper-figures/corners_by_grade.py         # write out/whitepaper-figures/corners-by-grade.json
    python3 analysis/whitepaper-figures/corners_by_grade.py --json  # print it, write nothing

The comfort map (tools/travel/comfort-map.py) writes each corner's grade per period into
site/data/comfort-map/periods/<period>.json ("cw": 0 for A to 5 for F, null for a corner with no grade) and the
citywide counts into site/data/comfort-map/meta.json (tod.citywide.<period>.walk.corners_by_grade). This script counts
the corners itself and stops if the two disagree, so the chart reads the map the site serves. Offline.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import json

from lib import stable

ROOT = pathlib.Path(paths.ROOT)
MAP = ROOT / "site/data/comfort-map"
OUT = ROOT / "out/whitepaper-figures/corners-by-grade.json"
PERIOD = "am"
GRADES = "ABCDEF"


def build():
    cw = json.loads((MAP / "periods" / ("%s.json" % PERIOD)).read_text())["cw"]
    meta = json.loads((MAP / "meta.json").read_text())
    counts = [sum(1 for g in cw if g == k) for k in range(len(GRADES))]
    if any(g is not None and g not in range(len(GRADES)) for g in cw):
        sys.exit("CHECK FAILED: a corner grade outside 0..5 in %s.json" % PERIOD)
    want = meta["tod"]["citywide"][PERIOD]["walk"]["corners_by_grade"]
    if counts != want:
        sys.exit("CHECK FAILED: periods/%s.json counts %s, meta.json says %s" % (PERIOD, counts, want))
    return {"about": "Corners by walking grade, %s peak, from site/data/comfort-map (tools/travel/comfort-map.py). "
                     "Written by analysis/whitepaper-figures/corners_by_grade.py." % PERIOD.upper(),
            "period": PERIOD, "corners": len(cw), "graded": sum(counts),
            "by_grade": dict(zip(GRADES, counts)),
            "chart": {"a": [{"k": g, "v": n, "lab": "{:,}".format(n)} for g, n in zip(GRADES, counts)]},
            "data_read": meta.get("data_read"), "commit": meta.get("commit")}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--json", action="store_true", help="print the result and write nothing")
    a = ap.parse_args()
    doc = build()
    if a.json:
        print(json.dumps(doc, indent=1, sort_keys=True))
        return
    stable.write_json(OUT, doc, indent=1, sort_keys=True)
    print("wrote %s: %s of %s graded" % (OUT.relative_to(ROOT), doc["by_grade"], doc["graded"]))


if __name__ == "__main__":
    main()
