#!/usr/bin/env python3
"""Each street block's curb-to-curb width in feet, right of way less sidewalks, for the seniors' walk-time term at signals (lib/signal_comfort.py), in data/extract/curb-widths/curb-widths.json.

    ~/.venvs/sf-works-geo/bin/python -I tools/street-safety/curb-widths.py --cache <sf-works>/.cache/lane-room

The rule is sf-works' scripts/muni-ewt/lane_room.py, read from its cache (default ../sf-works/.cache/lane-room):
  - DataSF h8n7-e4ns, Right of Way Polygons (https://data.sfgov.org/d/h8n7-e4ns, rows updated 2024-02-07, "based off
    of an analysis run in 2014"): each polygon's short side, the rectangle with its area and perimeter, the median
    over a CNN's polygons.
  - DataSF 4g86-grxu, Sidewalk Widths (2014) (https://data.sfgov.org/d/4g86-grxu, rows updated 2024-06-17): a "both"
    row counts twice, else the widest pair of opposite sides, else one side doubled. Zero and negative widths are
    unknown ("most 0s are unknown", negative means it varies).
Curb to curb = right of way less sidewalks. On a divided street each carriageway has its own polygon but the
sidewalk row covers the whole street, so a carriageway the traffic layer pairs (data/extract/residential-traffic,
divided_with) loses one sidewalk, half the pair's total, not both. Under MIN_FT or above MAX_FT is a polygon or sidewalk error (divided
roadways and odd shapes give these) and is left out, so lib/signal_comfort.py falls back to lanes x 11 ft + 16 ft.
lane_room.py's next-block sidewalk fallback and its hand-measured blocks are not carried over.

Both sources are 2014 surveys the city hasn't refreshed, so this is a one-off read, not an updater: rerun it if
either dataset's rows-updated date moves. Checks before writing (a failure exits 1 and keeps the old file): at least
MIN_BLOCKS widths; the median between 25 and 45 ft; Fillmore St from Page to Oak (CNN 5535000) within 1 ft of the
44.7 ft lane_room.py says the 2014 data gives there. Sorted and rounded to 0.1 ft, so a rerun on the same cache writes the same file.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import json
import math
import os

from lib.stable import write_json  # noqa: E402

OUT_REL = "data/extract/curb-widths/curb-widths.json"
CRS = 2227   # California State Plane III, US feet
MIN_FT, MAX_FT = 10.0, 200.0
MIN_BLOCKS = 8000


def short_side(g):
    a, p = g.area, g.length
    h = p / 2
    return (h - math.sqrt(max(h * h - 4 * a, 0))) / 2


def divided():
    """CNNs of carriageways the traffic layer pairs as a divided street."""
    lay = json.load(open(os.path.join(paths.ROOT, "data", "extract", "residential-traffic", "blocks.json")))
    out = set()
    for r in lay["blocks"]:
        if r.get("divided_with"):
            out.update((str(r["cnn"]), str(r["divided_with"])))
    return out


def build(cache):
    import geopandas as gpd
    import pandas as pd
    row = gpd.read_file(os.path.join(cache, "h8n7-e4ns.geojson")).to_crs(CRS)
    row["cnn"] = pd.to_numeric(row.cnn, errors="coerce")
    row["w"] = row.geometry.apply(short_side)
    roww = row.dropna(subset=["cnn"]).groupby("cnn").w.median()
    sw = gpd.read_file(os.path.join(cache, "4g86-grxu.geojson"))
    sw["cnn"] = pd.to_numeric(sw.cnn, errors="coerce")
    sw["w"] = pd.to_numeric(sw.sidewalk_f, errors="coerce")
    walks = {}
    for c, g in sw.dropna(subset=["cnn"]).groupby("cnn"):
        both = sorted(w for s, w in zip(g.side, g.w) if str(s).lower() == "both" and w and w > 0)
        sides = {}
        for s, w in zip(g.side, g.w):
            if isinstance(s, str) and s.lower() != "both" and w and w > 0:
                sides[s] = max(sides.get(s, 0), w)
        if both:
            walks[int(c)] = 2 * both[0]
        elif len(sides) >= 2:
            walks[int(c)] = sum(sorted(sides.values(), reverse=True)[:2])
        elif len(sides) == 1:
            walks[int(c)] = 2 * next(iter(sides.values()))
    ft, dropped = {}, 0
    pair = divided()
    for c, rw in roww.items():
        c = int(c)
        if c not in walks or pd.isna(rw):
            continue
        w = rw - (walks[c] / 2.0 if str(c) in pair else walks[c])
        if MIN_FT <= w <= MAX_FT:
            ft[str(c)] = round(float(w), 1)
        else:
            dropped += 1
    meta = {}
    for k in ("h8n7-e4ns", "4g86-grxu"):
        m = os.path.join(cache, "m_%s.json" % k)
        if os.path.exists(m):
            meta[k] = json.load(open(m)).get("rowsUpdatedAt")
    return {"about": __doc__.split("\n")[0], "rows_updated_at": meta, "dropped_out_of_range": dropped,
            "ft": dict(sorted(ft.items()))}


def checks(d):
    bad = []
    v = sorted(d["ft"].values())
    if len(v) < MIN_BLOCKS:
        bad.append("only %d widths" % len(v))
    elif not 25 <= v[len(v) // 2] <= 45:
        bad.append("median %.1f ft" % v[len(v) // 2])
    return bad


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--cache", default=os.path.join(os.path.dirname(paths.ROOT), "sf-works", ".cache", "lane-room"))
    a = ap.parse_args()
    d = build(a.cache)
    bad = checks(d)
    f = d["ft"].get("5535000")
    if f is None or abs(f - 44.7) > 1:
        bad.append("Fillmore Page to Oak: %s ft, lane_room.py's 2014 figure 44.7" % f)
    for b in bad:
        print("CHECK FAILED:", b, file=sys.stderr)
    if bad:
        sys.exit(1)
    write_json(os.path.join(paths.ROOT, OUT_REL), d, separators=(",", ":"), sort_keys=True)
    print("wrote %s: %d blocks" % (OUT_REL, len(d["ft"])))


if __name__ == "__main__":
    main()
