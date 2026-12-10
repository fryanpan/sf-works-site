#!/usr/bin/env python3
"""How Residents Travel's Traffic Stress block map: every residential block, with its two-way rush-hour car count where it has a real figure (counted, modelled or carried along the street) and gray where it has none, in site/data/residential-traffic-map.json.

    python3 tools/travel/residential-traffic-map.py          # writes site/data/residential-traffic-map.json
    python3 tools/travel/residential-traffic-map.py --check  # the checks on the file on disk

Bryan, 2026-11-30, choosing "Counted blocks only": "A block map of the residential streets that have a real figure,
coloured by whether they're over 100 cars at the peak, with uncounted streets gray."

Every input is another step's output; this step fetches nothing.
  streets   site/data/street-roles/streets.json: the Street Roles network's blocks, their centerline classcode, length
            in feet and line. A residential block is classcode 5 (DataSF 3psu-pn9h's residential street class).
  traffic   data/extract/residential-traffic/blocks.json from tools/street-safety/hin-cut-through.py, joined by cnn.
            Its `kind` says how the block's peak was found. A real figure is kind "measured" (an SFMTA corridor count,
            SFMTA's 2023 Slow Streets evaluation or a resident's Telraam counter), "modelled" (SF-CHAMP, scaled to
            the counts) or "carried" (a count walked along the same street). Kind "estimated", 10% of the parallel
            main street, has almost no skill on SF's own counts (hin-cut-through.py, "calibration") and is drawn gray
            with the blocks that have nothing. A classcode 5 block the traffic layer reads as a main street's
            (road "main") keeps its measured or modelled figure; one missing from the layer is gray.
Peak is two-way vehicles in the busier rush hour (hin-cut-through.py, RULES "Peak hour"). Over OVER cars is the line
the map draws.

Output: the block lines (sfMap's delta encoding, 1e-5 degrees), and per block its street name, peak (null: no real
figure), kind (0 counted, 1 modelled, 2 carried, null) and a short source; plus miles, miles with a real figure and
miles of those over OVER, and the count years.

Checks before writing (a failure exits 1 and leaves the old file): at least 9,000 residential blocks and 700 miles;
the share of miles with a real figure between 20% and 50%; every peak a whole number of 0 or more with a kind and every
null peak with none; cnn unique; line count equal to block count; the counted, modelled and carried miles within 1
mile of what the traffic layer itself gives for the residential blocks it holds (no join drops or duplicates rows).
Idempotent: no run date is written and blocks keep streets.json's order.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import json
import os
import re

from lib.stable import write_json  # noqa: E402

STREETS = "site/data/street-roles/streets.json"
TRAFFIC = "data/extract/residential-traffic/blocks.json"
OUT_REL = "site/data/residential-traffic-map.json"
OVER = 100
REAL = {"measured": 0, "modelled": 1, "carried": 2}
STEP = 1e5


def read(rel):
    return json.load(open(os.path.join(paths.ROOT, rel), encoding="utf-8"))


def title(n):
    """"03RD AVE" to "3rd Ave", as site/src/street-name.mjs prints it."""
    t = re.sub(r"\b([a-z])", lambda m: m.group(1).upper(), n.lower())
    t = re.sub(r"\b(\d+)(St|Nd|Rd|Th)\b", lambda m: m.group(1) + m.group(2).lower(), t)
    return re.sub(r"\b0+(\d)", r"\1", t)


def source(r):
    """A short source for the block's popover."""
    src, k = r.get("src", ""), r["kind"]
    if k == "modelled":
        return "SF-CHAMP model"
    if k == "carried":
        m = re.match(r"carried from the count on ([^,]+),", src)
        return "From a %s count further along %s" % (r.get("year", ""), title(m.group(1)) if m else "the same street")
    if src.startswith("Telraam"):
        return "Telraam counter, %s" % r.get("year", "")
    if "Slow Streets" in src:
        return "SFMTA Slow Streets count, %s" % r.get("year", "")
    return "SFMTA count, %s" % r.get("year", "")


def decode(lines):
    out, x, y, k = [], 0, 0, 0
    for n in lines["n"]:
        run = []
        for _ in range(n):
            x += lines["d"][k]; y += lines["d"][k + 1]; k += 2
            run.append((x, y))
        out.append(run)
    return out


def encode(runs):
    n, d, x, y = [], [], 0, 0
    for run in runs:
        n.append(len(run))
        for px, py in run:
            d += [px - x, py - y]; x, y = px, py
    return {"n": n, "d": d}


def build():
    S, T = read(STREETS), read(TRAFFIC)
    B = S["blocks"]
    lay = {r["cnn"]: r for r in T["blocks"]}
    runs = decode(S["lines"])
    names, name_ix = [], {}
    out = {"cnn": [], "name": [], "peak": [], "kind": [], "src": []}
    keep = []
    miles = real = over = 0.0
    years = set()
    for i, c in enumerate(B["cnn"]):
        if B["cls"][i] != 5:
            continue
        r = lay.get(c)
        kind = REAL.get(r["kind"]) if r else None
        peak = int(round(r["peak"])) if kind is not None and r.get("peak") is not None else None
        if peak is None:
            kind = None
        mi = B["ft"][i] / 5280.0
        miles += mi
        if peak is not None:
            real += mi
            if peak > OVER:
                over += mi
            if kind == 0 and r.get("year"):
                years.add(int(r["year"]))
        nm = title(B["name"][i])
        if nm not in name_ix:
            name_ix[nm] = len(names); names.append(nm)
        out["cnn"].append(c)
        out["name"].append(name_ix[nm])
        out["peak"].append(peak)
        out["kind"].append(kind)
        out["src"].append(source(r) if peak is not None else None)
        keep.append(runs[i])
    # what the traffic layer itself gives for the residential blocks it holds, for the join check
    layer_real = sum(r["ft"] for r in T["blocks"] if r["road"] == "res" and r["kind"] in REAL) / 5280.0
    return {
        "about": "How Residents Travel's Traffic Stress block map, by tools/travel/residential-traffic-map.py. Columns "
                 "are parallel lists; name indexes names; kind 0 counted, 1 modelled, 2 carried, null no real figure; "
                 "peak is two-way cars in the busier rush hour.",
        "over": OVER,
        "miles": round(miles, 1), "real_miles": round(real, 1), "over_miles": round(over, 1),
        "layer_res_real_miles": round(layer_real, 1),
        "count_years": [min(years), max(years)] if years else None,
        "names": names,
        **out,
        "lines": encode(keep),
    }


def checks(d):
    bad = []
    n = len(d["cnn"])
    if n < 9000 or d["miles"] < 700:
        bad.append("%d residential blocks, %.1f miles" % (n, d["miles"]))
    if not 0.2 <= d["real_miles"] / d["miles"] <= 0.5:
        bad.append("real-figure share %.3f outside 20%% to 50%%" % (d["real_miles"] / d["miles"]))
    if len(set(d["cnn"])) != n:
        bad.append("cnn not unique")
    if len(d["lines"]["n"]) != n or any(len(d[k]) != n for k in ("name", "peak", "kind", "src")):
        bad.append("columns or lines not one per block")
    for p, k, s in zip(d["peak"], d["kind"], d["src"]):
        if (p is None) != (k is None) or (p is None) != (s is None) or (p is not None and (not isinstance(p, int) or p < 0)):
            bad.append("a block's peak, kind and source disagree: %r %r %r" % (p, k, s))
            break
    # the map's classcode-5 set also holds blocks the layer reads as a main street's, so its real miles may run over the
    # layer's residential ones by those, never under
    if d["real_miles"] + 1 < d["layer_res_real_miles"]:
        bad.append("real miles %.1f under the traffic layer's %.1f: the join dropped blocks"
                   % (d["real_miles"], d["layer_res_real_miles"]))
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
    print("%d blocks, %.1f miles, %.1f with a real figure (%.1f%%), %.1f of those over %d (%.1f%%)" % (
        len(d["cnn"]), d["miles"], d["real_miles"], 100 * d["real_miles"] / d["miles"], d["over_miles"], OVER,
        100 * d["over_miles"] / d["real_miles"]))
    if not a.check:
        write_json(path, d, separators=(",", ":"))
        print("wrote", OUT_REL)


if __name__ == "__main__":
    main()
