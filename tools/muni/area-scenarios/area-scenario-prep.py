#!/usr/bin/env python3
"""Inputs for the area scenario planner's routing on a VM: every populated block's Muni origin points and area, each commute block group's home and work corner, and the high schools, in out/muni-area-scenarios/inputs.json.

    ~/.venvs/sf-works-geo/bin/python tools/muni/area-scenarios/area-scenario-prep.py --cm <convenience map build dir>

Light; runs on the Mac. --cm is the folder holding a convenience map build's high-schools.json (convenience-map.py
--high-schools writes it to out/convenience-map/, which is not tracked), so the schools are the ones the map scores.

The points are the convenience map's own (tools/travel/convenience-map.py transit_only()): a block's Muni trips
start from its street-frontage points (data/full-map/transit-origins.json), a commute from its home block group's
corner and ends at its work block group's corner (site/data/street-roles/commutes.json, corners placed by
tools/travel/residents-travel.py node_xy()). Each block's area is the area holding its 2020 Census interior point
(data/extract/census-blocks/2020.json): SF Planning's 41 Analysis Neighborhoods
(data/extract/neighborhoods/analysis-neighborhoods.geojson), the 2022 supervisor districts
(site/data/supervisor-districts.json) and its 2020 census tract (the first eleven digits of its GEOID). A block group
belongs to the area holding most of its 2020 residents.

Checks (a failure exits 1 and writes nothing): every populated block has origin points and an area of each kind; the
residents sum to the 2020 Census total the convenience map uses (873,965); every block group with commuters has a home
corner. Idempotent: no run date, sorted keys.
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import collections
import json

ROOT = pathlib.Path(paths.ROOT)
OUT = ROOT / "out" / "muni-area-scenarios"
CENSUS_TOTAL = 873965


def read(p):
    return json.load(open(p, encoding="utf-8"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cm", required=True)
    a = ap.parse_args()
    from shapely.geometry import Point, shape
    from shapely.strtree import STRtree
    RT = paths.load("residents-travel.py", "residents_travel")
    S = RT.read(RT.STREETS)
    pts = RT.node_xy(S)
    org = read(ROOT / "data/full-map/transit-origins.json")
    blocks = {r["geoid"]: r for r in read(ROOT / "data/extract/census-blocks/2020.json")["records"]}
    nb = read(ROOT / "data/extract/neighborhoods/analysis-neighborhoods.geojson")["features"]
    nb_geo = [shape(f["geometry"]) for f in nb]
    nb_name = [f["properties"]["nhood"] for f in nb]
    D = read(ROOT / "site/data/supervisor-districts.json")["districts"]
    d_geo = [shape({"type": "MultiPolygon", "coordinates": d["coords"]}) for d in D]
    d_name = [str(d["district"]) for d in D]

    def area_of(geos, names, lon, lat):
        p = Point(lon, lat)
        hit = [n for g, n in zip(geos, names) if g.contains(p)]
        if hit:
            return hit[0]
        return min(zip(geos, names), key=lambda gn: gn[0].distance(p))[1]   # on a shoreline edge: nearest
    out_blocks = []
    for g, ps in org["blocks"]:
        b = blocks[g]
        out_blocks.append([g, b["pop"], [[round(x, 6), round(y, 6)] for x, y in ps],
                           area_of(nb_geo, nb_name, b["lon"], b["lat"]), area_of(d_geo, d_name, b["lon"], b["lat"])])
    pop = sum(b[1] for b in out_blocks)
    if pop != CENSUS_TOTAL or any(not b[2] for b in out_blocks):
        sys.exit("CHECK FAILED: residents %d (want %d) or a block with no origin points" % (pop, CENSUS_TOTAL))
    C = read(ROOT / "site/data/street-roles/commutes.json")
    bg_pop = collections.defaultdict(collections.Counter)
    for g, p, _ps, n, d in out_blocks:
        bg_pop[g[:12]][(n, d)] += p
    bg = []
    for i, gid in enumerate(C["bg"]):
        h, w = C["home"][i], C["work"][i]
        if C["pairs"][i] and h is None:
            sys.exit("CHECK FAILED: block group %s has commuters but no home corner" % gid)
        nd = bg_pop[gid].most_common(1)[0][0] if bg_pop[gid] else (None, None)
        bg.append([gid, None if h is None else [round(pts[h][0], 6), round(pts[h][1], 6)],
                   None if w is None else [round(pts[w][0], 6), round(pts[w][1], 6)], nd[0], nd[1]])
    HS = read(pathlib.Path(a.cm) / "high-schools.json")
    out = {"about": "Area scenario planner inputs (area-scenario-prep.py). blocks: [geoid, 2020 residents, Muni origin "
                    "points, Analysis Neighborhood, supervisor district]; bg: [block group, home corner, work corner, "
                    "neighborhood, district]; pairs: commutes.json's [work bg index, commuters, feet] per home bg; "
                    "schools: [name, lon, lat].",
           "blocks": out_blocks, "bg": bg, "pairs": [[[w, n] for w, n, _f in p] for p in C["pairs"]],
           "schools": HS["schools"], "high_zips": HS["zips"], "block_zip": HS["block_zip"],
           "high_geoid_ok": HS["geoid"] == [b[0] for b in out_blocks]}
    if not out["high_geoid_ok"]:
        sys.exit("CHECK FAILED: high-schools.json lists other blocks than transit-origins.json")
    OUT.mkdir(parents=True, exist_ok=True)
    from lib.stable import write_json
    write_json(str(OUT / "inputs.json"), out, separators=(",", ":"), sort_keys=True)
    print("wrote %s: %d blocks, %d block groups, %d schools" % (OUT / "inputs.json", len(out_blocks), len(bg), len(HS["schools"])))


if __name__ == "__main__":
    main()
