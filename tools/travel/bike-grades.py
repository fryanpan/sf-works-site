#!/usr/bin/env python3
"""Elevation along every Street Roles block, a end to b end, from the USGS 3DEP 1 m lidar DEM, for the convenience map's hill-aware bike times.

    python tools/travel/bike-grades.py            # write data/street-grades/block-profiles.json (fetches DEM tiles once)
    python tools/travel/bike-grades.py --check    # the checks on the file on disk

WHY. Bryan, 2026-12-06, on the convenience map: "Bike routes should consider slope both up and down and that should
change speed". lib/bike_grade.py turns each profile into a riding time each way.

SOURCES. The blocks are site/data/street-roles/streets.json's, the graph the convenience map routes on, each line
running from its a corner to its b corner, so a profile's direction is the graph's. Elevation is the same USGS 3DEP
bare-earth DEM tools/school-trips/street-grades.py reads (its tiles, its cache in .cache/street-grades/, its bilinear
sampling every STEP_M), resampled here to every PROFILE_M metres. Bridges, viaducts and tunnels take the ground's
elevation, not the deck's; lib/bike_grade.py clips the grades that produces.

OUTPUT. {"unit_m": 0.1, "step_m": PROFILE_M, "blocks": {cnn: [first elevation, then each step's change]}} in units of
unit_m (decimetres), so the file stays small and exact. Sorted keys, no run date: a rerun on the same tiles writes the
same bytes.

CHECKS (a failure exits 1 and leaves the old file):
  * every rideable block (a != b, length over 0) has a profile, and no profile is empty;
  * the end-to-end grade agrees with data/street-grades/grades.json's avg_grade (the city's 3psu-pn9h centerlines on
    the same DEM) within 2 points on at least 95% of the blocks both files hold;
  * the famous steep blocks (Filbert between Hyde and Leavenworth, 22nd between Church and Vicksburg) climb more than
    20% over their steepest 100 ft piece, and Lake St between 6th and 7th Ave less than 5%.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import importlib.util
import json
import math
import os

import numpy as np

ROOT = pathlib.Path(paths.ROOT)
OUT = ROOT / "data" / "street-grades" / "block-profiles.json"
GRADES = ROOT / "data" / "street-grades" / "grades.json"
STREETS = ROOT / "site" / "data" / "street-roles" / "streets.json"
PROFILE_M = 10.0
UNIT_M = 0.1
STEEP = [("FILBERT ST", ("HYDE ST", "LEAVENWORTH ST")), ("22ND ST", ("CHURCH ST", "VICKSBURG ST"))]
FLAT = [("LAKE ST", ("06TH AVE", "07TH AVE"))]


def street_grades():
    spec = importlib.util.spec_from_file_location("street_grades", ROOT / "tools/school-trips/street-grades.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def block_lines(S):
    """[[(lon, lat), ...]] per block, a end first (sfMap encodeRuns, 1e-5 degrees, offsets running across runs)."""
    L = S["lines"]
    d, k, cx, cy, out = L["d"], 0, 0, 0, []
    for n in L["n"]:
        run = []
        for _ in range(n):
            cx += d[k]; cy += d[k + 1]; k += 2
            run.append((cx / 1e5, cy / 1e5))
        out.append(run)
    return out


def build():
    from pyproj import Transformer
    SG = street_grades()
    S = json.load(open(STREETS, encoding="utf-8"))
    B = S["blocks"]
    lines = block_lines(S)
    tr = Transformer.from_crs(4326, 26910, always_xy=True)
    proj = []
    for run in lines:
        a = np.array(run, dtype=float)
        x, y = tr.transform(a[:, 0], a[:, 1])
        proj.append(np.column_stack([x, y]))
    allxy = np.vstack(proj)
    tiles = [SG.Tile(SG.fetch_tile(bb, False)) for bb in SG.tile_grid(*allxy.min(axis=0), *allxy.max(axis=0))]
    out = {}
    for i, xy in enumerate(proj):
        x, y, d = SG.densify(xy)
        if x is None:
            continue
        z = SG.sample_all(tiles, x, y)
        good = ~np.isnan(z)
        if good.sum() < 2:
            continue
        z = np.interp(d, d[good], z[good])
        n = max(1, int(math.ceil(d[-1] / PROFILE_M)))
        zs = np.round(np.interp(np.linspace(0.0, d[-1], n + 1), d, z) / UNIT_M).astype(int).tolist()
        out[str(B["cnn"][i])] = [zs[0]] + [b - a for a, b in zip(zs, zs[1:])]
    return {"note": ("Elevation along each Street Roles block (site/data/street-roles/streets.json), a end to b end: "
                     "the first sample, then each %g m step's change, in units of unit_m metres. USGS 3DEP bare-earth "
                     "DEM (1 m lidar, CA_SanFrancisco_B23, 2023), sampled as tools/school-trips/street-grades.py does. "
                     "Bridges and tunnels take the ground's elevation. Built by tools/travel/bike-grades.py." % PROFILE_M),
            "source": {"blocks": "site/data/street-roles/streets.json",
                       "elevation": SG.SERVICE + " (exportImage, EPSG:26910, %g m bilinear)" % SG.RES_M},
            "unit_m": UNIT_M, "step_m": PROFILE_M, "blocks": out}, S


def elevations(v, unit):
    z, acc = [], 0
    for k, dz in enumerate(v):
        acc = dz if k == 0 else acc + dz
        z.append(acc * unit)
    return z


def max_piece_pct(z, ft):
    """The steepest piece of about 100 ft, as lib/bike_grade.py times them."""
    n = max(1, int(round(ft / 100.0)))
    m = len(z) - 1
    at = lambda x: np.interp(x, range(len(z)), z)  # noqa: E731
    return max(abs(at(m * (k + 1) / n) - at(m * k / n)) * 3.28084 / (ft / n) * 100 for k in range(n))


def named(B, street, cross):
    """Block indexes of street whose two ends touch the two cross streets' corners, in either order."""
    corners = {}
    for i, nm in enumerate(B["name"]):
        for p in (B["a"][i], B["b"][i]):
            corners.setdefault(p, set()).add(nm)
    return [i for i, nm in enumerate(B["name"]) if nm == street and
            {frozenset(corners[B["a"][i]] & set(cross)), frozenset(corners[B["b"][i]] & set(cross))} ==
            {frozenset([cross[0]]), frozenset([cross[1]])}]


def checks(doc, S):
    fails, notes = [], []
    B = S["blocks"]
    P = doc["blocks"]
    need = [str(c) for i, c in enumerate(B["cnn"]) if B["a"][i] != B["b"][i] and B["ft"][i] > 0]
    miss = [c for c in need if c not in P or len(P[c]) < 2]
    if miss:
        fails.append("%d rideable blocks have no profile, e.g. %s" % (len(miss), miss[:5]))
    G = json.load(open(GRADES, encoding="utf-8"))["blocks"]
    ft = {str(c): B["ft"][i] for i, c in enumerate(B["cnn"])}
    both = [c for c in P if c in G and ft[c] >= 100]
    ok = 0
    for c in both:
        z = elevations(P[c], doc["unit_m"])
        ok += abs(abs(z[-1] - z[0]) * 3.28084 / ft[c] * 100 - G[c][0]) <= 2.0
    share = ok / max(1, len(both))
    notes.append("end-to-end grade within 2 points of grades.json on %d of %d blocks (%.1f%%)" % (ok, len(both), 100 * share))
    if share < 0.95:
        fails.append("only %.1f%% of blocks agree with grades.json within 2 points" % (100 * share))
    for street, cross in STEEP + FLAT:
        ix = named(B, street, cross)
        if not ix:
            fails.append("could not find %s between %s" % (street, " and ".join(cross)))
            continue
        g = max(max_piece_pct(elevations(P[str(B["cnn"][i])], doc["unit_m"]), B["ft"][i]) for i in ix)
        notes.append("%s %s: steepest piece %.1f%%" % (street, "-".join(cross), g))
        if (street, cross) in STEEP and g <= 20:
            fails.append("%s %s is %.1f%%, not over 20%%" % (street, "-".join(cross), g))
        if (street, cross) in FLAT and g >= 5:
            fails.append("flat control %s %s is %.1f%%" % (street, "-".join(cross), g))
    return fails, notes


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    if a.check:
        doc, S = json.load(open(OUT, encoding="utf-8")), json.load(open(STREETS, encoding="utf-8"))
    else:
        doc, S = build()
    fails, notes = checks(doc, S)
    for n in notes:
        print("  " + n)
    if fails:
        for f in fails:
            print("FAIL " + f)
        print("checks failed; %s left as it was" % OUT.relative_to(ROOT))
        return 1
    if not a.check:
        from lib.stable import write_json
        OUT.parent.mkdir(parents=True, exist_ok=True)
        wrote = write_json(str(OUT), doc, separators=(",", ":"), sort_keys=True)
        print("%s %s: %d blocks" % ("wrote" if wrote else "unchanged", OUT.relative_to(ROOT), len(doc["blocks"])))
    print("all checks pass")
    return 0


if __name__ == "__main__":
    sys.exit(main())
