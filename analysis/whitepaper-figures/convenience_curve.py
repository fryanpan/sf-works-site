#!/usr/bin/env python3
"""The points of Part 1's "Share for whom a trip is competitive, by scenario" chart (part-1/convenience.mdx): for each
driving choice the convenience map offers, the share of people its curve counts as free to not drive, at time ratios
from 0.25x to 4x the drive.

    python3 analysis/whitepaper-figures/convenience_curve.py         # write out/whitepaper-figures/convenience-curve.json
    python3 analysis/whitepaper-figures/convenience_curve.py --json  # print it, write nothing

Each point is tools/travel/convenience-map.py p_curve(r, centre) x 100, to one decimal: 1 / (1 + (r / centre)^slope),
with the slope and each choice's centre from tools/travel/convenience-mode-choice.json (Easy Car Access "easy",
Typical "typical", Expensive Paid Parking "paid"). The same function counts every trip on the map, so the chart is
the map's own curve. Offline.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import json

from lib import stable

ROOT = pathlib.Path(paths.ROOT)
OUT = ROOT / "out/whitepaper-figures/convenience-curve.json"
SCENARIOS = [("Easy Car Access", "easy"), ("Typical Scenario", "typical"), ("Expensive Paid Parking", "paid")]
RATIOS = [0.25, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.35, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.5, 4]


def build():
    CM = paths.load("convenience-map.py")
    M = CM.mode_choice()
    a = [{"k": k, "r": r, "p": round(100 * CM.p_curve(r, M["centres"][c]), 1)} for k, c in SCENARIOS for r in RATIOS]
    last = RATIOS[-1]
    lab = [dict(next(x for x in a if x["k"] == k and x["r"] == last), lab=k) for k, _c in SCENARIOS]
    return {"about": "The convenience map's ratio curve for each driving choice (tools/travel/convenience-map.py "
                     "p_curve(), tools/travel/convenience-mode-choice.json). Written by "
                     "analysis/whitepaper-figures/convenience_curve.py.",
            "slope": M["slope"], "centres": {k: M["centres"][c] for k, c in SCENARIOS},
            "chart": {"a": a, "l": lab}}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--json", action="store_true", help="print the result and write nothing")
    a = ap.parse_args()
    doc = build()
    if a.json:
        print(json.dumps(doc, indent=1, sort_keys=True))
        return
    stable.write_json(OUT, doc, indent=1, sort_keys=True)
    print("wrote %s: centres %s, slope %s" % (OUT.relative_to(ROOT), doc["centres"], doc["slope"]))


if __name__ == "__main__":
    main()
