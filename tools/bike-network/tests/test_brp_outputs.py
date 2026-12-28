#!/usr/bin/env python3
"""The Biking and Rolling Plan Community Action Plan asks (data/community-plans/brp-community-action-plans-requests.json,
from tools/bike-network/brp-community-action-plans-requests.py) keep the rules their script states: counts that match
the rows, unique ids, a legend kind for every ask, an area, an ask type, whether SFMTA adopted it, a PDF page, and a
place inside San Francisco.

    python3 tools/bike-network/tests/test_brp_outputs.py

Standard library only. Rebuilding the file needs shapely and DataSF's street centerlines, so this checks the tracked
output, not a fresh run.
"""
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
SF = (-122.53, 37.70, -122.35, 37.84)   # lon/lat box around San Francisco


def in_sf(p):
    return SF[0] <= p[0] <= SF[2] and SF[1] <= p[1] <= SF[3]


def points(geom):
    t, c = geom["type"], geom["coordinates"]
    if t == "Point":
        return [c]
    if t in ("MultiPoint", "LineString"):
        return c
    if t == "MultiLineString":
        return [p for line in c for p in line]
    raise AssertionError("unexpected geometry " + t)


# --- Community Action Plan asks ---
src = open(os.path.join(ROOT, "lib", "plan_place.py")).read()
KINDS = set(re.findall(r'"([^"]+)"', re.search(r"KINDS = \[(.*?)\]", src, re.S).group(1)))
assert len(KINDS) == 10, KINDS

cap = json.load(open(os.path.join(ROOT, "data", "community-plans", "brp-community-action-plans-requests.json")))
feats = cap["features"]
assert cap["url"].startswith("https://sfmta.com/media/"), cap["url"]
assert cap["counts"]["features"] == len(feats), cap["counts"]
assert cap["counts"]["approx"] == sum(f["properties"]["approx"] for f in feats), cap["counts"]
assert cap["counts"]["unplaced"] == len(cap["unplaced"]), cap["counts"]
assert cap["counts"]["asks_with_no_place"] == len(cap["asks_with_no_place"]), cap["counts"]
ids = [f["properties"]["id"] for f in feats] + [u["id"] for u in cap["unplaced"]]
assert len(ids) == len(set(ids)), "repeated ids"
for f in feats:
    p = f["properties"]
    assert p["id"].startswith("brp-cap-2025:"), p["id"]
    assert p["kind"] in KINDS, (p["id"], p["kind"])
    assert p["area"] in {"Mission", "Excelsior", "Fillmore", "SOMA"}, (p["id"], p["area"])
    assert p["ask_type"] in {"request", "problem named"}, (p["id"], p["ask_type"])
    assert isinstance(p["adopted_by_sfmta"], bool), p["id"]
    assert p["page"].startswith("PDF p"), (p["id"], p["page"])
    pts = points(f["geometry"])
    assert pts and all(in_sf(q) for q in pts), p["id"]

print("ok: %d asks placed in %s" % (len(feats), ", ".join(sorted({f['properties']['area'] for f in feats}))))
