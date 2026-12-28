#!/usr/bin/env python3
"""What five official sources call each street block, for the Street Roles Map's Compare With layer: site/data/street-roles/official-sources.json.

    python3 tools/street-roles/official-sources.py build --held DIR [--map6 FILE]
    python3 tools/street-roles/official-sources.py check          # the checks on the tracked file, no other input

A source calls a block a through street when it gives it one of the classes in SOURCES. The page compares that with the
roles it is showing (site/src/street-roles.mjs compare()), so nothing here depends on our roles.

INPUTS, in DIR, each a JSON file saved from the address below by hand:
  art.json   DataSF 3wks-ifmi, every row: Public Works staff's list of arterials, October 2023. Joined on CNN.
  bsp.json   SFMTA Multimodal/multimodal/MapServer/4, THROUGHWAY='Y', attributes only: the Better Streets Plan's
             throughways, the 2013 layer. Joined on CNN.
  crs.json   Caltrans CHhighway/CRS_Functional_Classification/MapServer/0, County_label='SAN FRANCISCO', with F_System
             and lines in EPSG:4326: federal road classes, July 2024. It has no CNNs, so a block takes the class of the
             nearest line within 60 ft of its midpoint that runs within 25 degrees of its direction, freeways left out.
Public Works' classes are the street centerlines' (DataSF 3psu-pn9h), already in streets.json (cls).
Map 6 of the General Plan's Transportation Element is a scan of a 1995 map with no data behind it, so its classes were
read by eye, each street with its two ends, and matched to CNNs. --map6 is that reading, {CNN: class}. Without it the
build keeps the classes in the tracked file.

REFRESH. None of these changes on a schedule: a plan is amended, or an agency posts a new list. To refresh, save the
files again, run build, read what it says changed, and update the source's date in SOURCES. A build that moves more
than 5% of any source's blocks stops unless it's run with --accept. After a change to the blocks themselves
(street-roles.py prepare), run build again: check fails until the block order matches.

DIVIDED STREETS are drawn as two lines. "half" marks a block with a block of its own street 10 to 200 ft beside it, and
the page counts those at half their length, so a street's miles are counted once.
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths, stable, trip_weights  # noqa: E402
import argparse
import collections
import json
import math

ROOT = pathlib.Path(paths.ROOT)
STREETS = ROOT / "site/data/street-roles/streets.json"
OUT = ROOT / "site/data/street-roles/official-sources.json"
FX, FY = 364567.2 * math.cos(math.radians(37.76)), 364567.2
LINE_FT, LINE_DEG, FREEWAY = 60, 25, 2
# id, name, date line, address, class names (code 1, 2), and a floor on the blocks it should have
SOURCES = [
    ("map6", "General Plan Map 6", "1995, read by eye from a scan", "https://generalplan.sfplanning.org/images/I4.transportation/tra_map6.pdf", ["Major arterial", "Secondary arterial"], 1500),
    ("pw", "Public Works", "read December 2026", "https://data.sfgov.org/d/3psu-pn9h", ["Major or arterial", "Collector"], 3000),
    ("datasf", "DataSF Arterials", "October 2023", "https://data.sfgov.org/d/3wks-ifmi", ["Arterial"], 1300),
    ("caltrans", "Caltrans", "July 2024", "https://caltrans-gis.dot.ca.gov/arcgis/rest/services/CHhighway/CRS_Functional_Classification/MapServer/0", ["Principal arterial", "Minor arterial"], 2000),
    ("bsp", "Better Streets Plan", "2013 layer", "https://services.sfmta.com/arcgis/rest/services/Multimodal/multimodal/MapServer/4", ["Throughway"], 1500),
]


def ft(p):
    return (p[0] + 122.44) * FX, (p[1] - 37.76) * FY


def cid(x):
    return str(int(float(x)))


def seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    n = dx * dx + dy * dy
    t = 0 if not n else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n))
    return math.dist(p, (a[0] + t * dx, a[1] + t * dy))


def beside(p, a, b):
    """p is 10 to 200 ft off the side of the segment, not past its end."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    n = dx * dx + dy * dy
    return bool(n) and 0 < ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n < 1 and 10 < seg_dist(p, a, b) < 200


def mid(line):
    half = sum(map(math.dist, line, line[1:])) / 2
    for a, b in zip(line, line[1:]):
        d = math.dist(a, b)
        if d >= half and d:
            return a[0] + (b[0] - a[0]) * half / d, a[1] + (b[1] - a[1]) * half / d
        half -= d
    return line[-1]


def lines(streets):
    """Each block's line in feet, from streets.json's offsets."""
    out, k, x, y = [], 0, 0, 0
    d = streets["lines"]["d"]
    for n in streets["lines"]["n"]:
        run = []
        for _ in range(n):
            x, y, k = x + d[k], y + d[k + 1], k + 2
            run.append(ft((x / 1e5, y / 1e5)))
        out.append(run)
    return out


def halves(B, runs):
    """1 for each block with a block of its own street beside it. The Lower Great Highway (the collector) counts apart
    from the Great Highway it runs beside."""
    name = ["LOWER GREAT HWY" if n == "GREAT HWY" and c == 4 else n for n, c in zip(B["name"], B["cls"])]
    by = collections.defaultdict(list)
    for i, n in enumerate(name):
        if B["why"][i] != "walk":
            by[n].append(i)
    out = [0] * len(name)
    for ids in by.values():
        for i in ids:
            p = mid(runs[i])
            out[i] = int(any(beside(p, a, b) for j in ids if j != i for a, b in zip(runs[j], runs[j][1:])))
    return out


def caltrans(B, runs, features):
    """Each block's F_System (3 principal arterial, 4 minor), 0 where no surface road's line runs beside it."""
    bearing = lambda a, b: math.degrees(math.atan2(b[1] - a[1], b[0] - a[0])) % 180  # noqa: E731
    grid = collections.defaultdict(list)
    for f in features:
        sys_ = f["attributes"]["F_System"]
        for path in (f.get("geometry") or {}).get("paths", ()):
            pts = [ft(p) for p in path]
            for a, b in zip(pts, pts[1:]):
                n = math.dist(a, b)
                if n < 1:
                    continue
                for k in {(int((a[0] + t * (b[0] - a[0])) // 500), int((a[1] + t * (b[1] - a[1])) // 500))
                          for t in (min(1, i * 250 / n) for i in range(int(n // 250) + 2))}:
                    grid[k].append((sys_, a, b))
    out = []
    for i, run in enumerate(runs):
        if B["why"][i] == "walk":
            out.append(0)
            continue
        p = mid(run)
        w = bearing(*min(zip(run, run[1:]), key=lambda s: seg_dist(p, *s)))
        best = (LINE_FT, 0)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for sys_, a, b in grid.get((int(p[0] // 500) + dx, int(p[1] // 500) + dy), ()):
                    off = abs(bearing(a, b) - w)
                    if sys_ > FREEWAY and min(off, 180 - off) < LINE_DEG:
                        best = min(best, (seg_dist(p, a, b), sys_)) if seg_dist(p, a, b) < LINE_FT else best
        out.append(best[1])
    return out


def build(args):
    S = json.loads(STREETS.read_text())
    B = S["blocks"]
    runs = lines(S)
    held = lambda f: json.loads((pathlib.Path(args.held) / f).read_text())  # noqa: E731
    old = json.loads(OUT.read_text()) if OUT.exists() else None
    ix = {c: i for i, c in enumerate(B["cnn"])}
    ride = [w != "walk" for w in B["why"]]
    listed = {"datasf": {cid(r["cnn"]) for r in held("art.json")}, "bsp": {cid(r["CNN"]) for r in held("bsp.json")}}
    for k, cnns in listed.items():
        lost = len([c for c in cnns if c not in ix])
        print("%s: %d blocks listed, %d not on our map (freeways, ramps and retired blocks)" % (k, len(cnns), lost))
        if lost > 0.1 * len(cnns):
            raise SystemExit("official-sources: over 10%% of %s's blocks aren't on our map" % k)
    if args.map6:
        names = {"major": 1, "secondary": 2}
        map6 = {c: names.get(v, 0) for c, v in json.loads(pathlib.Path(args.map6).read_text()).items()}
    elif old:
        map6 = {c: int(x) for c, x in zip(old["cnn"], old["class"]["map6"])}
    else:
        raise SystemExit("official-sources: no Map 6 reading; pass --map6")
    state = caltrans(B, runs, held("crs.json"))
    cls = {"map6": [map6.get(c, 0) for c in B["cnn"]],
           "pw": [1 if c in (2, 3) else 2 if c == 4 else 0 for c in B["cls"]],
           "datasf": [int(c in listed["datasf"]) for c in B["cnn"]],
           "caltrans": [{3: 1, 4: 2}.get(s, 0) for s in state],
           "bsp": [int(c in listed["bsp"]) for c in B["cnn"]]}
    out = {"about": "What five official sources call each block of streets.json, by tools/street-roles/official-sources.py. "
                    "class[source] has one digit a block, in streets.json's order: 0 not a through street there, else "
                    "the class's place in sources[].classes. half: 1 where the block is one side of a divided street, "
                    "whose length counts at half. network: lib/trip_weights.py network_sha() of the streets.json read.",
           "network": trip_weights.network_sha(),
           "sources": [{"id": i, "name": n, "when": w, "url": u, "classes": c} for i, n, w, u, c, _ in SOURCES],
           "class": {k: "".join(str(x if r else 0) for x, r in zip(v, ride)) for k, v in cls.items()},
           "half": "".join(map(str, halves(B, runs))), "cnn": B["cnn"]}
    fails = problems(out, S)
    if old and not args.accept:
        was = {k: dict(zip(old["cnn"], v)) for k, v in old["class"].items()}
        for k, v in out["class"].items():
            moved = sum(was[k].get(c, "0") != x for c, x in zip(B["cnn"], v))
            if moved > 0.05 * sum(x != "0" for x in v):
                fails.append("%s: %d blocks changed class; look at them, then run with --accept" % (k, moved))
    if fails:
        raise SystemExit("official-sources: checks failed, the file is left as it was:\n  " + "\n  ".join(fails))
    stable.write_json(str(OUT), out, separators=(",", ":"))
    check()


def problems(o, S):
    """Every check the file must pass against streets.json."""
    B = S["blocks"]
    n, fails = len(B["cnn"]), []
    if o["cnn"] != B["cnn"] or o["network"] != trip_weights.network_sha():
        fails.append("built from another street network; run build again")
    if [s["id"] for s in o["sources"]] != [s[0] for s in SOURCES] or set(o["class"]) != {s[0] for s in SOURCES}:
        fails.append("the sources aren't the five SOURCES lists")
    if len(o["half"]) != n or set(o["half"]) - set("01"):
        fails.append("half isn't one 0 or 1 a block")
    for i, _n, _w, _u, names, floor in SOURCES:
        v = o["class"].get(i, "")
        if len(v) != n or set(v) - set("012"[:len(names) + 1]):
            fails.append("%s isn't one class a block" % i)
        elif sum(x != "0" for x in v) < floor:
            fails.append("%s has only %d blocks, below its floor of %d" % (i, sum(x != "0" for x in v), floor))
        elif any(x != "0" and w == "walk" for x, w in zip(v, B["why"])):
            fails.append("%s classes a stairway or path" % i)
    return fails


def check():
    S, o = json.loads(STREETS.read_text()), json.loads(OUT.read_text())
    fails = problems(o, S)
    if fails:
        raise SystemExit("official-sources check failed:\n  " + "\n  ".join(fails))
    B = S["blocks"]
    miles = {k: sum(f / (2 if h == "1" else 1) for f, h, x in zip(B["ft"], o["half"], v) if x != "0") / 5280
             for k, v in o["class"].items()}
    print("official-sources check: %d blocks, street miles %s, passed" % (len(o["cnn"]), {k: round(v, 1) for k, v in miles.items()}))


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build")
    b.add_argument("--held", required=True)
    b.add_argument("--map6")
    b.add_argument("--accept", action="store_true")
    sub.add_parser("check")
    a = ap.parse_args()
    build(a) if a.cmd == "build" else check()
