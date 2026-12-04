#!/usr/bin/env python3
"""Each street block's sidewalk width, curb parking spaces and street trees, the walking comfort score's per-block inputs (lib/comfort.py), in data/extract/walk-inputs/blocks.json.

    ~/.venvs/sf-works-geo/bin/python tools/travel/walk-inputs.py          # reads the held DataSF copies, writes the file
    ~/.venvs/sf-works-geo/bin/python tools/travel/walk-inputs.py --check  # the checks on the file on disk

Reads three DataSF datasets through lib/sfdata.py (the held copy in data/socrata-cache/; pipeline/refresh-socrata.py
re-reads a copy only when the city has updated the dataset, so this step itself fetches nothing new on a quiet day):
  4g86-grxu  Sidewalk Widths (SFMTA, from AECOM's 2014 study). `sidewalk_f` is the "actual sidewalk width in feet.
             Negative number indicates that the width varies, most 0s are unknown" (the data dictionary). One row per
             cnn, `side` naming the side measured or "Both". Kept as feet; zero and negative are written as null.
  9ivs-nf5y  On-Street Parking Census (SFMTA, field surveys 2008-2014, 17 ft per unmarked space). `prkg_sply` is
             the block's spaces, both sides. One cnn appears twice in the portal's copy; its rows are summed.
  tkzw-k3nq  San Francisco Street Tree Inventory (Public Works, updated daily). One row per tree with the cnn of the
             street it stands on. A tree in a front, side or back yard (`siteinfo` begins "Front Yard", "Side Yard",
             "Back Yard") is left out, since Jensen counts trees "on road"; every other tree on the cnn counts (a
             street tree in a pot, or with no location given, among them), and one whose `siteinfo` begins "Median"
             also counts as a median tree. A cnn of 0 is read as no cnn.
cnn is the street centerline id. Socrata gives it with and without leading zeros ("04364000"), so it is written as
an integer string. Nothing here is per walker's side; lib/comfort.py decides how each figure enters the model.

Checks before writing (a failure exits 1 and leaves the old file): the parking spaces sum to within 1% of SFMTA's
published 275,500 (2014 census press release, research/sources/datasf-parking-census.md in sf-works); the sidewalk
rows number at least 16,000 with at least 10,000 positive widths; trees number at least 120,000 (Planning's 2017
census counted 124,795) and at least 95% carry a cnn; cnn keys are unique in the output. Idempotent: no run date is
written, only each dataset's read date, and rows are sorted by cnn.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import collections
import json
import os

sys.path.insert(0, os.path.join(paths.ROOT, "lib"))
import sfdata  # noqa: E402
from lib.stable import write_json  # noqa: E402

OUT_REL = "data/extract/walk-inputs/blocks.json"
SIDEWALKS = ("4g86-grxu", "objectid,cnn,sidewalk_f,side")
PARKING = ("9ivs-nf5y", "objectid,cnn,prkg_sply,year")
TREES = ("tkzw-k3nq", "treeid,cnn,siteinfo")
PARKING_PUBLISHED = 275500   # SFMTA press release on the completed census: "approximately 275,500 on-street parking spaces"
TREES_CENSUS_2017 = 124795   # SF Planning press release, 2017-03-17: "The final results have revealed 124,795 street trees."
YARDS = ("Front Yard", "Side Yard", "Back Yard")


def cnn_key(c):
    if c in (None, ""):
        return None
    k = str(int(float(c)))
    return None if k == "0" else k   # 0 is no centerline


def where(siteinfo):
    """The first part of `siteinfo`, before " : " ("Sidewalk: Curb side : Cutout" -> "Sidewalk: Curb side")."""
    return (siteinfo or "").split(" : ")[0].strip()


def build():
    sw = sfdata.fetch(SIDEWALKS[0], select=SIDEWALKS[1], floor=15000)
    pk = sfdata.fetch(PARKING[0], select=PARKING[1], floor=14000)
    tr = sfdata.fetch(TREES[0], select=TREES[1], floor=120000)
    rec = collections.defaultdict(lambda: {"sw_ft": None, "sw_side": None, "spaces": None, "trees": 0, "median_trees": 0})
    for r in sw.rows:
        k = cnn_key(r.get("cnn"))
        if k is None:
            continue
        f = float(r.get("sidewalk_f") or 0)
        rec[k]["sw_ft"] = f if f > 0 else None
        rec[k]["sw_side"] = (r.get("side") or "").title() or None
    for r in pk.rows:
        k = cnn_key(r.get("cnn"))
        if k is None:
            continue
        rec[k]["spaces"] = (rec[k]["spaces"] or 0) + int(float(r.get("prkg_sply") or 0))
    yard = no_cnn = 0
    for r in tr.rows:
        k = cnn_key(r.get("cnn"))
        w = where(r.get("siteinfo"))
        if k is None:
            no_cnn += 1
            continue
        if w.startswith(YARDS):
            yard += 1
            continue
        rec[k]["trees"] += 1
        if w.startswith("Median"):
            rec[k]["median_trees"] += 1
    keys = sorted(rec, key=int)
    cols = {c: [rec[k][c] for k in keys] for c in ("sw_ft", "sw_side", "spaces", "trees", "median_trees")}
    return {
        "about": __doc__.split("\n")[0],
        "read": {SIDEWALKS[0]: sw.fetched_on.isoformat(), PARKING[0]: pk.fetched_on.isoformat(),
                 TREES[0]: tr.fetched_on.isoformat()},
        "source_rows": {SIDEWALKS[0]: len(sw.rows), PARKING[0]: len(pk.rows), TREES[0]: len(tr.rows)},
        "trees_left_out": {"yard": yard, "no_cnn": no_cnn},
        "cnn": keys,
        **cols,
    }


def checks(d):
    bad = []
    spaces = sum(x or 0 for x in d["spaces"])
    if abs(spaces - PARKING_PUBLISHED) > 0.01 * PARKING_PUBLISHED:
        bad.append("parking spaces %d not within 1%% of SFMTA's published %d" % (spaces, PARKING_PUBLISHED))
    if d["source_rows"][SIDEWALKS[0]] < 16000 or sum(x is not None for x in d["sw_ft"]) < 10000:
        bad.append("sidewalks: %d rows, %d widths" % (d["source_rows"][SIDEWALKS[0]],
                                                      sum(x is not None for x in d["sw_ft"])))
    n_tr = d["source_rows"][TREES[0]]
    if n_tr < 120000 or d["trees_left_out"]["no_cnn"] > 0.05 * n_tr:
        bad.append("trees: %d rows, %d without a cnn" % (n_tr, d["trees_left_out"]["no_cnn"]))
    if sum(d["trees"]) + d["trees_left_out"]["yard"] + d["trees_left_out"]["no_cnn"] != n_tr:
        bad.append("trees counted %d + left out don't sum to the %d rows" % (sum(d["trees"]), n_tr))
    if len(set(d["cnn"])) != len(d["cnn"]):
        bad.append("cnn not unique")
    if any(m > t for m, t in zip(d["median_trees"], d["trees"])):
        bad.append("a block has more median trees than trees")
    return bad


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    path = os.path.join(paths.ROOT, OUT_REL)
    d = json.load(open(path, encoding="utf-8")) if a.check else build()
    bad = checks(d)
    for b in bad:
        print("CHECK FAILED:", b, file=sys.stderr)
    if bad:
        sys.exit(1)
    if not a.check:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        write_json(path, d, separators=(",", ":"), sort_keys=True)
        print("wrote", OUT_REL, len(d["cnn"]), "blocks")


if __name__ == "__main__":
    main()
