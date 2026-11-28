#!/usr/bin/env python3
"""Street miles of the 16 frequent bus lines that a Muni corridor package could still treat, for fixes/mode-shift.json
and fixes/lanes/fill.json's muni-corridor-package.

    analysis/crash-profiles/corridor-miles.py          # writes analysis/crash-profiles/fixes/corridor-miles.json

Each line's path is its most common weekday shape in each direction, from SFMTA's GTFS feed held in
.cache/muni-gtfs/muni_gtfs-current.zip (tools/muni/muni-gtfs.py keeps it). The path is cut into STEP_FT pieces. A piece
is a street mile already counted when it lies within SAME_FT of a counted piece running within PARALLEL_DEG of the same
way, so the two directions of one street count once and a street two lines share counts once; a crossing street does
not. A piece is built when it lies within BUILT_FT of a built transit lane in data/muni-ewt/lever/lanes.geojson (SFMTA's
layer, status Existing; optimizer_build.py's 80 ft buffer). That layer was last edited in 2021 and lacks later lanes
(outer Geary, Hyde, San Jose Avenue, Ocean Avenue), and other Muni Forward work (bulbs, signal priority, stop changes)
has no layer, so the unbuilt miles are the most a package could reach.

Output, per line: its street miles and unbuilt street miles (its own path, both directions once). For all 16: the
street miles and unbuilt street miles with a shared street counted once. The lever model's corridor package is priced
and measured per street mile on one line (data/muni-ewt/lever/out/car_miles_by_line.csv), so a program's cost is the
shared unbuilt miles times the cost a mile, and its car miles are each line's own unbuilt miles times its car miles a
mile. Standard library only; a second run writes the same bytes.
"""

import collections
import csv
import io
import json
import math
import os
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
ZIP = os.path.join(ROOT, ".cache", "muni-gtfs", "muni_gtfs-current.zip")
LANES = os.path.join(ROOT, "data", "muni-ewt", "lever", "lanes.geojson")
LEVER = os.path.join(ROOT, "data", "muni-ewt", "lever", "out", "car_miles_by_line.csv")
OUT = os.path.join(HERE, "fixes", "corridor-miles.json")
STEP_FT, SAME_FT, PARALLEL_DEG, BUILT_FT, CELL_FT = 25.0, 150.0, 30.0, 80.0, 200.0
FT_LAT = 364000.0
FT_LON = FT_LAT * math.cos(math.radians(37.77))
MILE = 5280.0


def rows(zf, name):
    with zf.open(name) as f:
        yield from csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig"))


def xy(lon, lat):
    return float(lon) * FT_LON, float(lat) * FT_LAT


def pieces(line):
    """(x, y, heading degrees 0-180, length) every STEP_FT along a polyline in feet."""
    for (x1, y1), (x2, y2) in zip(line, line[1:]):
        d = math.hypot(x2 - x1, y2 - y1)
        if not d:
            continue
        h = math.degrees(math.atan2(y2 - y1, x2 - x1)) % 180
        n = max(1, int(round(d / STEP_FT)))
        for i in range(n):
            t = (i + 0.5) / n
            yield x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, h, d / n


class Grid(object):
    def __init__(self):
        self.cells = collections.defaultdict(list)

    def near(self, x, y, h, r, parallel=True):
        cx, cy = int(x // CELL_FT), int(y // CELL_FT)
        for i in (-1, 0, 1):
            for j in (-1, 0, 1):
                for a, b, g in self.cells[(cx + i, cy + j)]:
                    if math.hypot(x - a, y - b) < r:
                        dh = abs(h - g) % 180
                        if not parallel or min(dh, 180 - dh) <= PARALLEL_DEG:
                            return True
        return False

    def add(self, x, y, h):
        self.cells[(int(x // CELL_FT), int(y // CELL_FT))].append((x, y, h))


def main():
    lever = [r for r in csv.DictReader(open(LEVER, encoding="utf-8")) if r["lever"] == "Corridor package"]
    lines = sorted({r["line"] for r in lever}, key=lambda s: (int("".join(c for c in s if c.isdigit())), s))
    if len(lines) != 16:
        raise SystemExit("corridor-miles: expected the lever model's 16 frequent bus lines, found %d" % len(lines))
    zf = zipfile.ZipFile(ZIP)
    rid = {r["route_short_name"]: r["route_id"] for r in rows(zf, "routes.txt")}
    weekday = {r["service_id"] for r in rows(zf, "calendar.txt") if r["monday"] == "1"}
    count = collections.Counter()
    for t in rows(zf, "trips.txt"):
        if t["service_id"] in weekday:
            count[(t["route_id"], t["direction_id"], t["shape_id"])] += 1
    best = {}
    for (r, d, s), n in sorted(count.items()):
        if n > best.get((r, d), ("", 0))[1]:
            best[(r, d)] = (s, n)
    want = {best[k][0] for k in best}
    shape_pts = collections.defaultdict(list)
    for p in rows(zf, "shapes.txt"):
        if p["shape_id"] in want:
            shape_pts[p["shape_id"]].append((int(p["shape_pt_sequence"]), xy(p["shape_pt_lon"], p["shape_pt_lat"])))
    built = Grid()
    for f in json.load(open(LANES, encoding="utf-8"))["features"]:
        if "Existing" not in (f["properties"].get("STATUS") or ""):
            continue
        g = f["geometry"]
        for ln in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]):
            for x, y, h, _ in pieces([xy(*c[:2]) for c in ln]):
                built.add(x, y, h)
    shared = Grid()
    out_lines, tot, tot_unb = {}, 0.0, 0.0
    for name in lines:
        r = rid.get(name)
        dirs = sorted(d for (rr, d) in best if rr == r)
        if r is None or len(dirs) != 2:
            raise SystemExit("corridor-miles: line %s has %s weekday directions in the feed" % (name, len(dirs)))
        own = Grid()
        shared_add = []
        miles = unb = 0.0
        for d in dirs:
            pts = [p for _, p in sorted(shape_pts[best[(r, d)][0]])]
            mine = list(pieces(pts))
            # a path is checked against the paths counted before it, never against itself, so its own next piece
            # does not hide it; its pieces join the grids once it is done
            for x, y, h, ln in mine:
                is_built = built.near(x, y, h, BUILT_FT, parallel=False)
                new_here = not own.near(x, y, h, SAME_FT)
                if new_here:
                    miles += ln
                    unb += 0 if is_built else ln
                if new_here and not shared.near(x, y, h, SAME_FT):
                    tot += ln
                    tot_unb += 0 if is_built else ln
            for x, y, h, _ in mine:
                own.add(x, y, h)
                shared_add.append((x, y, h))
        for x, y, h in shared_add:
            shared.add(x, y, h)
        out_lines[name] = {"street_miles": round(miles / MILE, 2), "unbuilt_street_miles": round(unb / MILE, 2)}
    cpm = {q: float(lever[0]["cost_" + q]) for q in ("low", "mid", "high")}
    if any(float(r["cost_mid"]) != cpm["mid"] for r in lever):
        raise SystemExit("corridor-miles: the lever's cost a mile differs by line")
    car = {q: sum(float(r["car_miles_" + q]) * out_lines[r["line"]]["unbuilt_street_miles"] for r in lever)
           for q in ("low", "mid", "high")}
    unique_unb = round(tot_unb / MILE, 2)
    out = {
        "about": __doc__.split("\n\n")[0].replace("\n", " "),
        "feed": os.path.basename(ZIP), "lanes": "data/muni-ewt/lever/lanes.geojson, status Existing",
        "rules": {"step_ft": STEP_FT, "same_street_ft": SAME_FT, "parallel_deg": PARALLEL_DEG, "built_lane_ft": BUILT_FT},
        "lines": out_lines,
        "line_street_miles_summed": round(sum(v["street_miles"] for v in out_lines.values()), 2),
        "street_miles_shared_once": round(tot / MILE, 2),
        "unbuilt_street_miles_shared_once": unique_unb,
        "cost_a_year": {q: round(cpm[q] * unique_unb) for q in ("low", "mid", "high")},
        "car_miles_a_year": {q: round(v) for q, v in car.items()},
    }
    text = json.dumps(out, indent=1) + "\n"
    old = open(OUT, encoding="utf-8").read() if os.path.exists(OUT) else None
    if text != old:
        open(OUT, "w", encoding="utf-8").write(text)
    print("corridor-miles: %.1f street miles summed by line, %.1f shared once, %.1f unbuilt; wrote %s%s"
          % (out["line_street_miles_summed"], out["street_miles_shared_once"], unique_unb,
             os.path.relpath(OUT, ROOT), "" if text != old else " (unchanged)"))


if __name__ == "__main__":
    sys.exit(main())
