#!/usr/bin/env python3
"""The area-based High Injury Network: in each Supervisor district, the smallest contiguous area of eighth-mile squares that holds 70% of the district's people killed or severely injured over the last five full years, for the Street Safety map's "Area based" network layer.

    python3 tools/street-safety/hin-areas.py            # writes site/data/street-safety/hin-areas.json

Bryan, 2026-12-04: "let's share a better HIN ... make the HIN area-based rather than segment based. Pick areas by
district and identify a contiguous area where 70% of the injuries occur." The shape follows New York City DOT's
Vision Zero Priority Zones, which rank areas in each borough by pedestrian KSI density and take them densest first
until they hold half of the borough's pedestrian KSI (data.gov "VZV Priority Zones"). Here the unit is a Supervisor
district, the people are everyone killed or severely injured (not only people walking, so the layer counts what the
city's HIN counts), the share is 70%, and the area must be one piece.

PEOPLE. DataSF nwes-mmgh (police crash reports, one row per person hurt) through lib/street_safety_reads.py's
"densest-victims" read, the same read tools/street-safety/hin-densest-stretches.py ranks the HIN with: victim_degree_of_injury
'Fatal Injury' or 'Severe Injury'. A person's place is tb_latitude and tb_longitude, and their district is the one
whose outline holds that point, or the nearest for a point in none: the map's own rule, so a district's count here is
the count the map shows with that district picked (the report's supervisor_district differs for a few dozen people on
boundary streets; the file counts them). Years are calendar years of collision_datetime: the five full years before
the newest complete one, a year being complete once reports reach 1 February of the next and no report later than the
read date counting (window()), so 2021 to 2025 today, moving forward on its own each February. People with no point in
San Francisco are left out; the file says how many.

AREA. site/data/supervisor-districts.json, DataSF cqbw-m5m3 (2022 lines) as the site already holds it. Grid, clipping
and the search are lib/hin_areas.py's. A person whose square holds none of their own district's land (a point a few
feet over a district line that runs down a street) goes to the nearest square that does; the file counts them. A
square costs its whole land, whichever districts share it, because the map draws whole squares: so a district's
"share of land" is the land the drawn squares cover, and the city's is the land under every drawn square, counted once,
with the people in it whatever their district.

CHECKS, which stop the run and keep the last file: at least 1,000 people in the window, every year of it present
with 150 or more, unique person keys, at least 97% of people with a point, every district with 30 or more people,
each district's area holding its target and in one piece, the squares' land adding up to the neighborhoods' own area
within 0.1%, and the districts' land adding up to it within 1% (the simplified district lines leave small gaps).

STATUS UNDER THE INCREMENTAL-UPDATER RULE. A build step: it fetches nothing of its own (street-safety-crashes keeps
the crash reads current) and writes sorted JSON through lib/stable.py, so a run on unchanged data rewrites nothing.
It is in pipeline/transportation-update.py after street-safety-crashes, daily with the scheduled run.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402,F401
import collections
import json
import math
import os

ROOT = str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file()))
sys.path.insert(0, os.path.join(ROOT, "lib"))
from lib import hin_areas as H  # noqa: E402
from lib import street_safety_reads  # noqa: E402
from lib.stable import write_json  # noqa: E402

OUT = os.path.join(ROOT, "site", "data", "street-safety", "hin-areas.json")
DISTRICTS = os.path.join(ROOT, "site", "data", "supervisor-districts.json")
LAND = os.path.join(ROOT, "data", "extract", "neighborhoods", "analysis-neighborhoods.geojson")
YEARS_BACK = 5
SEVERE = ("Fatal Injury", "Severe Injury")
SQFT_PER_SQMI = 5280.0 ** 2


class Stop(Exception):
    pass


def window(rows, fetched_on):
    """The five full years before the newest complete one. The newest report counts only if it's no later than the
    read date, and its year is complete only once reports reach 1 February of the next year (reports trail the crash)."""
    dates = sorted(r["collision_datetime"][:10] for r in rows if r["collision_datetime"][:10] <= fetched_on)
    if not dates:
        raise Stop("no report dated on or before the read date %s" % fetched_on)
    newest = dates[-1]
    last = int(newest[:4]) - (1 if newest[5:] >= "02-01" else 2)
    return list(range(last - YEARS_BACK + 1, last + 1))


def district_of(x, y, shapes):
    """The district whose outline holds the point, or, for a point in none, the one with the nearest vertex: the map's
    own rule (site/src/safety-map/map.js districtOf), so the build and the map's district filter count the same people."""
    for num, sh in shapes:
        b = sh.box
        if b[0] <= x <= b[2] and b[1] <= y <= b[3] and sh.contains(x, y):
            return num
    best, bd = None, None
    for num, sh in shapes:
        for rings in sh.polys:
            for q in rings[0]:
                e = (q[0] - x) ** 2 + (q[1] - y) ** 2
                if bd is None or e < bd:
                    best, bd = num, e
    return best


def people_by_district(rows, shapes, fetched_on):
    """(window years, {district: [(x, y, killed)]}, counts of the people left out and of reports naming another district)."""
    keys = [(r["case_id_pkey"], r["victim_id"]) for r in rows]
    if len(set(keys)) != len(keys):
        raise Stop("duplicate (case, victim) keys in densest-victims")
    years = window(rows, fetched_on)
    by_year = collections.Counter(int(r["collision_datetime"][:4]) for r in rows if r["victim_degree_of_injury"] in SEVERE)
    for y in years:
        if by_year[y] < 150:
            raise Stop("only %d people severely hurt or killed in %d" % (by_year[y], y))
    out, left = collections.defaultdict(list), collections.Counter()
    n = 0
    for r in sorted(rows, key=lambda r: (r["case_id_pkey"], r["victim_id"])):
        if r["victim_degree_of_injury"] not in SEVERE or int(r["collision_datetime"][:4]) not in years:
            continue
        n += 1
        try:
            lon, lat = float(r["tb_longitude"]), float(r["tb_latitude"])
            ok = -122.53 < lon < -122.35 and 37.70 < lat < 37.84
        except (KeyError, TypeError, ValueError):
            ok = False
        if not ok:
            left["no_point"] += 1
            continue
        x, y = H.to_ft(lon, lat)
        d = district_of(x, y, shapes)
        if str(r.get("supervisor_district") or "") != str(d):
            left["report_names_another_district"] += 1
        out[d].append((x, y, r["victim_degree_of_injury"] == "Fatal Injury"))
    if n < 1000:
        raise Stop("only %d people severely hurt or killed in %d to %d" % (n, years[0], years[-1]))
    if left["no_point"] / n > 0.03:
        raise Stop("%d of %d people have no point" % (left["no_point"], n))
    return years, out, left, n


def land_rings():
    with open(LAND, encoding="utf-8") as fh:
        g = json.load(fh)
    coords = []
    for f in sorted(g["features"], key=lambda f: f["properties"]["nhood"]):
        geom = f["geometry"]
        coords.extend(geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]])
    return H.polygon_rings_ft(coords)


def area_of(polys):
    return sum(abs(H.ring_area(rings[0])) - sum(abs(H.ring_area(h)) for h in rings[1:]) for rings in polys)


def district_result(num, polys, pts, land, land_sq):
    """One district's area. A square is the district's to use where any of the district's land is in it, and costs its
    whole land (any district's), since the map draws the whole square."""
    mine = H.district_cells(polys, land)
    own = sum(mine.values())
    cost = {c: land_sq.get(c, a) for c, a in mine.items()}
    count, snapped, killed = collections.Counter(), 0, collections.Counter()
    centres = sorted(mine)
    for x, y, k in pts:
        c = H.cell_of(x, y)
        if c not in mine:
            c = min(centres, key=lambda q: ((q[0] + 0.5) * H.CELL_FT - x) ** 2 + ((q[1] + 0.5) * H.CELL_FT - y) ** 2)
            snapped += 1
        count[c] += 1
        killed[c] += k
    if len(pts) < 30:
        raise Stop("district %d: only %d people" % (num, len(pts)))
    cells, have, target = H.smallest_area(count, cost)
    if have < target or have < H.SHARE * len(pts) - 1e-9:
        raise Stop("district %d: the area holds %d of %d, short of %d" % (num, have, len(pts), target))
    if not H.connected(cells):
        raise Stop("district %d: the area is not one piece" % num)
    a_in = sum(cost[c] for c in cells)
    return {
        "district": num,
        "people": len(pts), "killed": sum(1 for p in pts if p[2]),
        "target": target, "people_in": have, "killed_in": sum(killed[c] for c in cells),
        "share_people": round(have / len(pts), 4),
        "area_sqmi": round(own / SQFT_PER_SQMI, 3), "area_in_sqmi": round(a_in / SQFT_PER_SQMI, 3),
        "share_area": round(a_in / own, 4),
        "squares": len(cells), "empty_squares": sum(1 for c in cells if not count[c]), "snapped": snapped,
        "cells": sorted([list(c) for c in cells]),
    }


def build(rows, fetched_on, tag, districts, land):
    districts = sorted(districts, key=lambda d: d["district"])
    polys = [(d["district"], H.polygon_rings_ft(d["coords"])) for d in districts]
    shapes = [(num, H.Shape(p)) for num, p in polys]
    years, ppl, left, n = people_by_district(rows, shapes, fetched_on)
    land_sq = H.land_cells(land)
    land_sqmi = area_of(land) / SQFT_PER_SQMI
    if abs(sum(land_sq.values()) / SQFT_PER_SQMI - land_sqmi) > 0.001 * land_sqmi:
        raise Stop("the squares' land adds up to %.3f sq mi, the neighborhoods' to %.3f" % (sum(land_sq.values()) / SQFT_PER_SQMI, land_sqmi))
    res = [district_result(num, p, ppl.get(num, []), land, land_sq) for num, p in polys]
    tot_area = sum(r["area_sqmi"] for r in res)
    if abs(tot_area - land_sqmi) > 0.01 * land_sqmi:
        raise Stop("the districts' land adds up to %.2f sq mi, the neighborhoods' to %.2f" % (tot_area, land_sqmi))
    # The whole city as the map draws it: every square any district chose, counted once, its whole land, and every
    # person in one of them whichever district they are in.
    union = {tuple(c) for r in res for c in r["cells"]}
    everyone = [H.cell_of(x, y) for pts in ppl.values() for x, y, _ in pts]
    people_in = sum(1 for c in everyone if c in union)
    city = {"people": len(everyone), "people_in": people_in, "squares": len(union),
            "area_sqmi": round(land_sqmi, 3), "area_in_sqmi": round(sum(land_sq.get(c, 0.0) for c in union) / SQFT_PER_SQMI, 3)}
    city["share_people"] = round(people_in / len(everyone), 4)
    city["share_area"] = round(city["area_in_sqmi"] / land_sqmi, 4)
    return {
        "source": "DataSF nwes-mmgh, people killed or severely injured, read through densest-victims",
        "tag": tag, "fetched_on": fetched_on,
        "districts_source": "DataSF cqbw-m5m3, Current Supervisor Districts (2022 redistricting), on land as SF's 41 analysis neighborhoods draw it",
        "years": [years[0], years[-1]], "share": H.SHARE,
        "grid": {"cell_ft": H.CELL_FT, "lon0": H.LON0, "lat0": H.LAT0, "ft_per_deg_lon": round(H.FT_PER_DEG_LON, 4),
                 "ft_per_deg_lat": round(H.FT_PER_DEG_LAT, 4)},
        "left_out": {"no_point": left["no_point"], "in_window": n, "report_names_another_district": left["report_names_another_district"]},
        "city": city,
        "districts": res,
    }


def main():
    V = street_safety_reads.read("densest-victims")
    with open(DISTRICTS, encoding="utf-8") as fh:
        D = json.load(fh)
    try:
        out = build(V.rows, V.fetched_on.isoformat(), V.tag, D["districts"], land_rings())
    except Stop as e:
        print("hin-areas: check failed, keeping the last file: %s" % e, file=sys.stderr)
        sys.exit(1)
    wrote = write_json(OUT, out, sort_keys=True, separators=(",", ":"))
    print("hin-areas: %s %s" % ("wrote" if wrote else "unchanged", os.path.relpath(OUT, ROOT)))
    for r in out["districts"]:
        print("  District %2d: %4.1f%% of its land holds %4.1f%% of %d people (%d squares, %d with nobody, %d snapped)" % (
            r["district"], 100 * r["share_area"], 100 * r["share_people"], r["people"], r["squares"], r["empty_squares"], r["snapped"]))
    c = out["city"]
    print("  All eleven: %4.1f%% of the city's land holds %4.1f%% of %d people, %d to %d" % (
        100 * c["share_area"], 100 * c["share_people"], c["people"], *out["years"]))


if __name__ == "__main__":
    main()
