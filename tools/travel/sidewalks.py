#!/usr/bin/env python3
"""How wide each block's sidewalks are against the City plan's minimum, for the walking grade of each block on the Comfort Map.

    python3 tools/travel/sidewalks.py --read FOLDER      # rewrites data/extract/sidewalks/blocks.json, about a minute

tools/travel/block-grades.py then writes the map's copy, site/data/comfort-map/sidewalks.json, with site() below. The daily refresh runs that step and not this one: the
City hasn't redone either source, so this is read by hand, and the day it was read is in blocks.json.

FOLDER holds four City downloads as GeoJSON:
  4g86-grxu    Sidewalk Widths, a 2014 survey (https://data.sfgov.org/d/4g86-grxu), with the Better Streets Plan's minimum for each kind of street
  h8n7-e4ns    right-of-way polygons (https://data.sfgov.org/d/h8n7-e4ns)
  3psu-pn9h    street centerlines (https://data.sfgov.org/d/3psu-pn9h)
  curbs-sf13   curb lines the City likely traced from 2017 and 2018 aerial photos (SFMTA's FinalCurbwithEVRules, layer 0, on ArcGIS)

A width is feet on one side, property line to curb, the average of the block's two sides, to the nearest foot. Trees, poles, tables and bins aren't taken off.
  survey   the 2014 survey's figure. A row that names one side is that side's width and never stands for the other side
  curbs    every 10 feet along the middle 60% of the block we cut straight across, and take the right of way less the feet between the curbs at that same spot. The
           middle of those cuts, halved. Not used on a street the City maps as two roadways, where the curb lines stop at the island
WHICH WIDTHS WE SHOW, by pick():
  both       the two are within 2 feet of each other: the curb lines' width
  under      they're further apart, but both are under the plan's minimum: the wider one, so we never overstate how narrow it is
  survey     the survey covers both sides and there's no curb width
  curbs      only the curb lines cover both sides, and it's a kind that matches the survey about 9 times in 10 where both exist: cuts within 2 feet of each other, on an
             alley or 6 to 25 feet wide. Where the survey gives one side, what's left for the other has to pass too
  side       the survey gives one side, and that's under the minimum, or is the only sidewalk its roadway has. Shown and named as that side. The same where the survey
             gives a side under the minimum on a block whose average meets it. Never where the curb lines say otherwise about that same side, below
and which have no width, so the map draws the block dashed:
  disagree   the two are over 2 feet apart, and at least one meets the minimum. Where the survey gives one side, the curb lines' figure is for that same side, and there's no width
             when one of them meets the minimum and the other doesn't, by clash(). A street mapped as two roadways has no curb figure to compare
  one_side   the survey gives one side, which meets the minimum, so the other could still be too narrow
  weak       only a curb width of a kind that's often wrong, or nothing at all
  rebuilt    the City has widened the block's sidewalks since both sources were made, by data/extract/sidewalks/widened.json
One side by itself needs a correction: the curb lines and the right of way sit about 3 feet apart on the ground. That cancels out over a block's two sides, and shift() takes it
out of one side.
The plan gives no minimum for park roads, freeway ramps and streets the survey left out. 

CROWDING isn't here on purpose. Our model of how many people walk each block is off by 0.29 to 3.5 times at 8 in 10 of the 14 corners with counts, and by more on single blocks.
"""
import argparse, collections, json, math, pathlib, statistics, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
EXTRACT, WIDENED, MAP = ROOT / "data/extract/sidewalks/blocks.json", ROOT / "data/extract/sidewalks/widened.json", ROOT / "site/data/comfort-map"
SHOWN, GREY = ["both", "under", "survey", "curbs", "side"], ["disagree", "one_side", "weak", "rebuilt"]
SIDES = {"N": "north", "S": "south", "E": "east", "W": "west", "NE": "northeast", "NW": "northwest", "SE": "southeast", "SW": "southwest", "STH": "south"}
COMPASS = {"north": (0, 1), "south": (0, -1), "east": (1, 0), "west": (-1, 0), "northeast": (1, 1), "northwest": (-1, 1), "southeast": (1, -1), "southwest": (-1, -1)}
NEAR, EVEN, LOW, HIGH = 2.0, 2.0, 6.0, 25.0      # feet: how close two sources must be, how much a block's cuts may vary (both sides together), and the widths a lone curb line is trusted for off alleys
FT = (289098.0, 364148.0)      # feet in a degree of longitude and latitude at 37.76 north
CELL, REACH = 150.0, 130.0


def pick(survey, side, curbs, spread, least, alley, only=False):
    """(feet or None, where it's from) for one block. survey: the 2014 feet on one side or None, side: the one side it covers, None for both. curbs: feet from the curb lines or
    None, spread: how much its cuts vary. least: the plan's minimum or 0. only: that side is the only sidewalk this roadway has."""
    sure = curbs is not None and spread <= EVEN and curbs <= HIGH and (alley or curbs >= LOW)
    if side:      # a one-side figure is never doubled, averaged or compared with the two sides' average
        if only:
            return survey, "side"
        other = 2 * curbs - survey if curbs is not None else 0      # what the curb lines leave for the other side: trusted under the same rule
        return (curbs, "curbs") if sure and (alley and other >= 0 or other >= LOW) else (survey, "side") if round(survey) < least else (None, "one_side")
    if survey is not None and curbs is not None:
        if abs(survey - curbs) <= NEAR:
            return curbs, "both"
        return (max(survey, curbs), "under") if round(max(survey, curbs)) < least else (None, "disagree")
    if survey is not None:
        return (survey, "survey") if survey <= HIGH else (None, "weak")
    return (curbs, "curbs") if sure else (None, "weak")


def clash(survey, curbs, least, alley):
    """Whether the survey and the curb lines disagree about one side meeting the minimum. Within 2 feet of each other they agree, and off an
    alley a curb figure under 6 feet isn't trusted, both as in pick()."""
    return curbs is not None and (alley or curbs >= LOW) and abs(survey - curbs) > NEAR and (round(survey) < least) != (round(curbs) < least)


def cuts(o, u, segs):
    """Where the line square to heading u through point o crosses each segment, feet to the left of o."""
    out = []
    for a, z in segs:
        p, q = (((v[0] - o[0]) * u[0] + (v[1] - o[1]) * u[1], (v[1] - o[1]) * u[0] - (v[0] - o[0]) * u[1]) for v in (a, z))
        if (p[0] > 0) != (q[0] > 0):
            out.append(p[1] + (q[1] - p[1]) * -p[0] / (q[0] - p[0]))
    return out


def sides_at(o, u, polygons, curbs):
    """Feet of sidewalk left and right of heading u at one spot: from the nearest curb there to the edge of the right of way. None for a side with no curb, and for both off the right of way."""
    t = [v for v in cuts(o, u, curbs) if abs(v) < REACH]; left, right = [v for v in t if v > 0], [v for v in t if v < 0]  # noqa: E702
    for rings in polygons:
        x = sorted(cuts(o, u, [e for r in rings for e in zip(r, r[1:])]))
        for a, z in zip(x[::2], x[1::2]):
            if a <= 0 <= z:
                return (z - min(left) if left else None), (max(right) - a if right else None)
    return None, None


def shift(blocks):
    """How far the right of way sits from the curb lines, feet east and north, from (heading, left, right) of many blocks: the one move that best evens out their two sides."""
    xx = yy = xy = xd = yd = 0.0
    for u, left, right in blocks:
        x, y, d = -u[1], u[0], (left - right) / 2
        if abs(d) < 7:      # further apart is a street with two different sidewalks
            xx += x * x; yy += y * y; xy += x * y; xd += x * d; yd += y * d  # noqa: E702
    det = xx * yy - xy * xy
    return ((xd * yy - yd * xy) / det, (yd * xx - xd * xy) / det) if det else (0.0, 0.0)


def one_side(side, u, left, right, move):
    """Feet of sidewalk on the side the survey names, from a block's (left, right) with shift() taken out. None where the name runs along the street and not across it."""
    x, y = -u[1], u[0]; across = (x * COMPASS[side][0] + y * COMPASS[side][1]) / math.hypot(*COMPASS[side]); d = x * move[0] + y * move[1]  # noqa: E702
    w = left if across > 0 else right
    return None if w is None or abs(across) < .5 else max(0.0, w - d if across > 0 else w + d)


def along(line):
    """A spot every 10 feet along the middle 60% of a block, and the street's heading there."""
    size, at = sum(map(math.dist, line, line[1:])), 0.0
    for a, z in zip(line, line[1:]):
        n = math.dist(a, z)
        if n:
            u, k = ((z[0] - a[0]) / n, (z[1] - a[1]) / n), max(1, round(n / 10))
            for i in range(k):
                s = (i + .5) / k * n
                if .2 * size <= at + s <= .8 * size:
                    yield (a[0] + u[0] * s, a[1] + u[1] * s), u
        at += n


def surveyed(rows):
    """{block: (feet on one side, the one side covered or None)} from the survey's rows. 0 is unknown and a negative width varies, so neither gives one."""
    by = collections.defaultdict(dict)
    for p in rows:
        w = float(p.get("sidewalk_f") or 0)
        if p.get("cnn") and p.get("side") and w > 0:
            by[key(p["cnn"])][p["side"].upper()] = w
    out = {}
    for c, r in by.items():
        if "BOTH" in r:
            out[c] = (r["BOTH"], None)
        elif len(r) >= 2:
            out[c] = (sum(sorted(r.values())[-2:]) / 2, None)
        else:
            (s, w), = r.items(); out[c] = (w, SIDES[s])  # noqa: E702
    return out


def narrower(rows):
    """{block: (feet, side)} for the narrowest side the survey names on its own."""
    out = {}
    for p in rows:
        w, s = float(p.get("sidewalk_f") or 0), (p.get("side") or "").upper()
        if p.get("cnn") and s in SIDES and w > 0:
            out[key(p["cnn"])] = min(out.get(key(p["cnn"]), (math.inf, "")), (w, SIDES[s]))
    return out


def key(v):
    return str(int(float(v)))


def lines(g):
    return [[(x * FT[0], y * FT[1]) for x, y, *_ in r] for r in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"])]


def read(folder):
    load = lambda n: json.loads((folder / (n + ".geojson")).read_text())["features"]  # noqa: E731
    rows = [f["properties"] for f in load("4g86-grxu")]; survey, thin = surveyed(rows), narrower(rows)  # noqa: E702
    kinds = {key(p["cnn"]): (p.get("class"), max(0, int(float(p.get("width_min") or 0)))) for p in rows if p.get("cnn")}
    varies = {key(p["cnn"]) for p in rows if p.get("cnn") and float(p.get("sidewalk_f") or 0) < 0}
    middle = {key(f["properties"]["cnn"]): max(lines(f["geometry"]), key=lambda r: sum(map(math.dist, r, r[1:]))) for f in load("3psu-pn9h") if f["geometry"] and f["properties"].get("active")}
    street, grid = collections.defaultdict(list), collections.defaultdict(list)
    for f in load("h8n7-e4ns"):
        g, c = f["geometry"], f["properties"].get("cnn")
        if g and c:
            street[key(c)] += [[[(x * FT[0], y * FT[1]) for x, y, *_ in r] for r in poly] for poly in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"])]
    for f in load("curbs-sf13"):
        if f["geometry"] and f["properties"]["CBB_TYPE"] != "ISL":
            for r in lines(f["geometry"]):
                for a, z in zip(r, r[1:]):
                    for x in range(int(min(a[0], z[0]) // CELL), int(max(a[0], z[0]) // CELL) + 1):
                        for y in range(int(min(a[1], z[1]) // CELL), int(max(a[1], z[1]) // CELL) + 1):
                            grid[x, y].append((a, z))
    twin, out = {}, {}
    for q in json.loads((ROOT / "data/extract/residential-traffic/blocks.json").read_text())["blocks"]:
        if q.get("divided_with"):
            a, z = str(q["cnn"]), str(q["divided_with"]); twin[a], twin[z] = z, a  # noqa: E702
    halves = {}
    for c in walked():
        w, spread, got, each = None, 99.0, [], ([], [])
        if c not in twin and c in street and c in middle:
            for o, u in along(middle[c]):
                near = {e for x in range(int((o[0] - REACH) // CELL), int((o[0] + REACH) // CELL) + 1) for y in range(int((o[1] - REACH) // CELL), int((o[1] + REACH) // CELL) + 1) for e in grid.get((x, y), ())}
                v = sides_at(o, u, street[c], near)
                for k in (0, 1):
                    if v[k] is not None:
                        each[k].append(v[k])
                if None not in v:
                    got.append(sum(v))
            a, z = middle[c][0], middle[c][-1]; n = math.dist(a, z)  # noqa: E702
            if n:
                halves[c] = ((z[0] - a[0]) / n, (z[1] - a[1]) / n), *(statistics.median(e) if len(e) >= 2 else None for e in each)
            if len(got) >= 2:
                got.sort(); w = statistics.median(got) / 2; spread = got[3 * len(got) // 4] - got[len(got) // 4]  # noqa: E702
                w = None if w < -2 else max(0.0, w)
        s, side = survey.get(c, (None, None)); only = False  # noqa: E702
        if c in twin:
            if s is None:      # the other roadway's row speaks for this one only when it covers both sides of the street
                s, side = survey.get(twin[c], (None, None)); s = None if side else s; side = None  # noqa: E702
            elif side and c in middle and twin[c] in middle:
                here, there = (tuple(sum(v) / len(v) for v in zip(*middle[k])) for k in (c, twin[c]))
                only = sum(d * (a - b) for d, a, b in zip(COMPASS[side], here, there)) > 0
        kind, least = kinds.get(c, (None, 0))
        out[c] = {"survey": s, "side": side, "only": only, "curbs": None if w is None else round(w, 2), "spread": round(spread, 1), "kind": kind, "min": least, "varies": c in varies, "divided": c in twin, "narrower": thin.get(c), "narrower_curbs": None}
    move = shift([h for h in halves.values() if None not in h])
    for c, m in out.items():
        if m["narrower"] and c in halves:
            m["narrower_curbs"] = one_side(m["narrower"][1], *halves[c], move)
    return out


def cnns():
    """The City block number of every block on the map, in the map's order."""
    at = {}
    for f in (MAP / "tiles").glob("*.json"):
        for i, d in json.loads(f.read_text())["b"].items():
            at[int(i)] = str(d["i"]["cnn"])
    n = len(json.loads((MAP / "blocks.json").read_text())["bt"])
    assert sorted(at) == list(range(n)), "the map's tiles don't hold every block"
    return [at[i] for i in range(n)]


def walked():
    """The blocks with sidewalks to rate: every one on the map but stairways and paths."""
    return sorted({c for c, parts in zip(cnns(), json.loads((MAP / "blocks.json").read_text())["bike"]) if parts}, key=int)


def decide(m):
    """One block's row for the map from what read() measured."""
    w, src = pick(m["survey"], m["side"], m["curbs"], m["spread"], m["min"], m["kind"] == "Alley", m["only"]); side = m["side"]  # noqa: E702
    if w is not None and m.get("narrower") and round(m["narrower"][0]) < m["min"] <= round(w):      # an average that meets the minimum can't hide a side that doesn't
        (w, side), src = m["narrower"], "side"
    if (m["side"] or src == "side") and m.get("narrower") and clash(m["narrower"][0], m.get("narrower_curbs"), m["min"], m["kind"] == "Alley"):
        w, src = None, "disagree"
    return {"from": src, **({"width": round(w)} if w is not None else {}), **({"side": side} if src in ("side", "one_side") else {}), **({"kind": m["kind"], "min": m["min"]} if m["kind"] and m["min"] else {}),
            **({"varies": 1} if m["varies"] else {})}


def rebuilt():
    """{block: its project's place in the list} for the blocks widened since they were measured."""
    return {c: i for i, p in enumerate(json.loads(WIDENED.read_text())["projects"]) for c in p["blocks"]}


def save(measured):
    out = {c: decide(m) for c, m in measured.items()}
    for c in rebuilt():
        out[c] = {"from": "rebuilt", **{k: v for k, v in out[c].items() if k in ("kind", "min")}}
    if len(out) < 14000 or sum("width" in v for v in out.values()) < 11000:
        sys.exit("sidewalks: %d blocks, %d with a width, so the old copy stays" % (len(out), sum("width" in v for v in out.values())))
    EXTRACT.write_text("{\"about\": \"Feet of sidewalk on one side of each City block (CNN), by tools/travel/sidewalks.py\", \"read\": \"2026-12-24\", \"blocks\": {\n"
                       + ",\n".join(json.dumps(c) + ": " + json.dumps(out[c]) for c in sorted(out, key=int)) + "\n}}\n")


def site():
    """The map's file. f: where the width is from (from), -1 for a block that isn't drawn, w: feet or null, k: kind of street in kinds, 0 for no minimum, d: the one side a
    figure covers, in sides, 0 for both, v: 1 where the survey says the width varies along the block. rebuilt: the projects that widened a block, [name, year finished, page], and the
    project of each block."""
    doc = json.loads(EXTRACT.read_text()); rows = [doc["blocks"].get(c) for c in cnns()]; names = SHOWN + GREY  # noqa: E702
    kinds = sorted({(b["kind"], b["min"]) for b in rows if b and "kind" in b}); sides = sorted({b["side"] for b in rows if b and "side" in b})  # noqa: E702
    new = rebuilt(); order = cnns()  # noqa: E702
    return json.dumps({
        "read": doc["read"], "from": names, "kinds": [list(k) for k in kinds], "sides": sides,
        "f": [names.index(b["from"]) if b else -1 for b in rows], "w": [b.get("width") if b else None for b in rows],
        "k": [kinds.index((b["kind"], b["min"])) + 1 if b and "kind" in b else 0 for b in rows], "d": [sides.index(b["side"]) + 1 if b and "side" in b else 0 for b in rows],
        "v": [b.get("varies", 0) if b else 0 for b in rows],
        "rebuilt": {"projects": [[p["name"], p["finished"], p["url"]] for p in json.loads(WIDENED.read_text())["projects"]], "blocks": {str(i): new[c] for i, c in enumerate(order) if c in new}},
        "counts": {"drawn": sum(b is not None for b in rows), "rebuilt": sum(1 for b in rows if b and b["from"] == "rebuilt")},
    }, separators=(",", ":")) + "\n"


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--read", type=pathlib.Path, metavar="FOLDER", required=True)
    save(read(ap.parse_args().read))
