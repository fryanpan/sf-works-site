#!/usr/bin/env python3
"""Every San Francisco corner and block by its city street number (CNN), with the people reported hurt there from 2018 to 2025, for links that outline a street plan on the Street Safety and Comfort maps.

    python3 tools/street-safety/plan-places.py

Writes site/data/street-safety/plan-places.json, which site/src/plan-places.js reads only when a map's address names a
plan (plan=...). Runs daily as step plan-places in pipeline/transportation-update.py. The crash reads go through
lib/street_safety_reads.py, which step street-safety-crashes keeps current.

WHAT IT COUNTS. The people tools/street-safety/street-safety-light.py counts (nwes-mmgh, every level from a complaint of
pain to a death, one row per person), so the figure on a plan's label counts the same people as the map's dots at every
level for these years. Each person goes to one place, by the crash's own street numbers in DataSF ubvf-ztfx:
  corner  cnn_intrsctn_fkey, unless `intersection` says the crash was midblock
  block   cnn_sgmt_fkey, for a midblock crash or one with no corner number
A crash with neither number on a street in use is counted in `unplaced`, never guessed at from its point.

2018 to 2025 are the eight full years after the police moved to today's crash reporting system; YEARS changes them.

THE FILE. ids are the gaps between sorted CNNs. corners.d holds each corner's point and blocks.lines each block's line, in
sfMap's packed form (site/src/maplibre.mjs points() and decode()), and n the people hurt at each.

CHECKS that stop the run and keep the last file: a floor on corners, blocks and people; at most 3% unplaced; every person
at one place or unplaced; and every victim's crash found in the crash read, but for 0.5%.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import collections
from pathlib import Path

import sfdata  # noqa: E402
from lib import street_safety_reads  # noqa: E402
from lib.stable import write_json  # noqa: E402

OUT = Path(paths.ROOT) / "site/data/street-safety/plan-places.json"
YEARS = (2018, 2025)
FLOOR = {"corners": 7000, "blocks": 14000, "people": 27000}
MAX_UNPLACED, MAX_NO_CRASH = 0.03, 0.005


def cnn(v):
    """A CNN as an int, or None: DataSF writes them as "20220000", "20220000.0" or nothing."""
    try:
        return int(float(v)) or None
    except (TypeError, ValueError):
        return None


def place_of(crash, corners, blocks):
    """("corner" | "block", cnn) for a crash, or None: the rule in the docstring."""
    n, s = cnn(crash.get("cnn_intrsctn_fkey")), cnn(crash.get("cnn_sgmt_fkey"))
    if n in corners and not (crash.get("intersection") or "").startswith("Midblock"):
        return "corner", n
    if s in blocks:
        return "block", s
    return ("corner", n) if n in corners else None


def count(people, crashes, corners, blocks):
    """(people hurt by (kind, cnn), how many have no place, how many have no crash row)."""
    at, unplaced, no_crash = collections.Counter(), 0, 0
    for p in people:
        c = crashes.get(p["case_id_pkey"])
        no_crash += c is None
        w = place_of(c or {}, corners, blocks)
        if w:
            at[w] += 1
        else:
            unplaced += 1
    return at, unplaced, no_crash


def packed(points):
    """Points as sfMap's gaps between whole hundred-thousandths of a degree."""
    out, x, y = [], 0, 0
    for lon, lat in points:
        a, b = round(lon * 1e5), round(lat * 1e5)
        out += [a - x, b - y]
        x, y = a, b
    return out


def gaps(ids):
    return [b - a for a, b in zip([0] + ids, ids)]


def main():
    C = sfdata.fetch("3psu-pn9h", select="cnn,streetname,street,st_type,f_st,t_st,f_node_cnn,t_node_cnn,classcode,layer,oneway,line",
                     where="active='true'", floor=15000)
    blocks, corners = {}, {}
    for r in sorted(C.rows, key=lambda r: cnn(r["cnn"]) or 0):
        line = (r.get("line") or {}).get("coordinates")
        if not line or not cnn(r["cnn"]):
            continue
        if isinstance(line[0][0], list):   # a line in parts: one run through them
            line = [p for part in line for p in part]
        blocks[cnn(r["cnn"])] = line
        for node, pt in ((r.get("f_node_cnn"), line[0]), (r.get("t_node_cnn"), line[-1])):
            if cnn(node):
                corners.setdefault(cnn(node), pt)
    day = lambda r: YEARS[0] <= int(r["collision_datetime"][:4]) <= YEARS[1]  # noqa: E731
    V, K = street_safety_reads.read("light-victims"), street_safety_reads.read("light-cards")
    people = [r for r in V.rows + K.rows if day(r)]
    assert len({(r["case_id_pkey"], r["victim_id"]) for r in people}) == len(people), "a person counted twice"
    X = street_safety_reads.read("plan-places-crashes")
    at, unplaced, no_crash = count(people, {r["case_id_pkey"]: r for r in X.rows}, corners, blocks)
    assert sum(at.values()) + unplaced == len(people), "people counted at places don't add up"
    assert no_crash <= MAX_NO_CRASH * len(people), f"{no_crash} of {len(people)} people have no crash row"
    assert unplaced <= MAX_UNPLACED * len(people), f"{unplaced} of {len(people)} people have no place"
    for k, n in (("corners", len(corners)), ("blocks", len(blocks)), ("people", len(people))):
        assert n >= FLOOR[k], f"{n} {k}, floor {FLOOR[k]}"
    ci, bi = sorted(corners), sorted(blocks)
    lines = {"n": [len(blocks[i]) for i in bi], "d": packed([p for i in bi for p in blocks[i]])}
    write_json(str(OUT), {
        "years": list(YEARS), "people": len(people), "unplaced": unplaced,
        "sources": {"nwes-mmgh": V.tag, "ubvf-ztfx": X.tag, "3psu-pn9h": "[DataSF 3psu-pn9h]"},
        "corners": {"ids": gaps(ci), "d": packed([corners[i] for i in ci]), "n": [at["corner", i] for i in ci]},
        "blocks": {"ids": gaps(bi), "lines": lines, "n": [at["block", i] for i in bi]}})
    print(f"{len(people)} people hurt {YEARS[0]} to {YEARS[1]}, {unplaced} with no place, at {len(ci)} corners and {len(bi)} blocks -> {OUT.relative_to(paths.ROOT)}")


if __name__ == "__main__":
    main()
