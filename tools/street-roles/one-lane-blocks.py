#!/usr/bin/env python3
"""Checks the one-way and divided blocks streets.json gives one lane, and corrects the ones other sources count more on.

    python3 tools/street-roles/one-lane-blocks.py --cache DIR --layer FILE --older FILE --curbs FILE
    python3 tools/street-roles/one-lane-blocks.py --check     # re-check the written files against streets.json, no network

street-roles.py gives a block one lane where SFMTA's lane layer (MTA.CTA_trafficlanes LANES_OP, from SFCTA's SF-CHAMP 4 network of 2010) has no row
or a 0. One lane is then a default and not a count: Gough at Market, Richardson Ave and Junipero Serra Blvd at the county line read as one-lane roads.
The layer also counts one lane on a few blocks where newer sources count two or more.

INPUTS, read and never fetched here. --cache: osm, inrix and transit .json as uneven-lanes.py saves them. --layer: SFMTA's lane layer
(pipeline/crash-augment). --older: an OpenStreetMap read 60 days or more before --cache's. --curbs: measured curb-to-curb feet.
WHICH BLOCKS: every block drawn one way, one-way streets and the halves of divided ones, that streets.json gives one lane.
THROUGH LANES, as SFMTA's layer counts them: an OpenStreetMap way's lanes, less its turn-only and transit lanes. Where
every lane turns, they all count. At 6 of 10 points along the block the nearest way of the same name within 50 ft has to be one-way with that count, in
both reads. INRIX's count (sf_xd_2101, 2021) is an average
along a longer segment: within 0.25 of a whole number it's that number, and otherwise it's rounded down.

VERDICTS
  wrong       no count in the layer, and OpenStreetMap has 2 or more (INRIX's count where that's lower, and 2 or more); or the layer has 1, and OpenStreetMap and INRIX have the same larger count.
  right       OpenStreetMap has 1, or doesn't count it and INRIX has 1.
  can't tell  anything else: one source against another, SFMTA's count with nothing beside it, no source at all, or a transit lane OpenStreetMap
              doesn't split out. These keep one lane. basis: "SFMTA" where that's SFMTA's own count, "default" where nobody has counted it.
HELD streets stay "can't tell" whatever the other sources have, until someone looks at them.
A curb-to-curb width under MIN_FT a lane turns a "wrong" into "can't tell". PIECES are short pieces matched by hand, each with its source.

one-lane-blocks.json: blocks, the wrong ones with their lanes and source (lib/comfort.py load_one_lane_blocks()); default, the ones still at one lane
that nobody has counted. one-lane-blocks.csv: every block checked, each source's count, the verdict and the reason.
"""
import argparse, collections, csv, io, json, math, pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import paths  # noqa: E402
U = paths.load("uneven-lanes.py")
OUT, CSV = (ROOT / "tools" / "street-roles" / ("one-lane-blocks" + x) for x in (".json", ".csv"))
MIN_FT, SPOTS, NEED = 9, tuple(k / 20 for k in range(1, 20, 2)), 6
FLOOR, CEILING = 20, 200      # blocks corrected; 2027-01-01 found 65
# {cnn: (lanes, OpenStreetMap way, why)}
PIECES = {"159000": (2, 8917120, "71 feet between Lincoln Way's two roadways, which carry Lincoln's turn onto Kezar Drive: OpenStreetMap maps them as "
                                 "Kezar Drive, one way with two left-turn lanes")}
# SFMTA counts one lane each way, OpenStreetMap and INRIX two, and two lanes barely fit beside the bike lane and parked cars
HELD = {"MANSELL ST", "HOLLOWAY AVE"}
COLUMNS = ["cnn", "street", "feet_long", "curb_to_curb_ft", "sfmta_lanes", "osm_through_lanes", "osm_turn_lanes", "osm_transit_lanes", "inrix_lanes",
           "verdict", "lanes", "basis", "osm_way", "reason"]


def one_lane(S):
    """Block indexes drawn one way at one lane, without stairways, paths and streets closed to cars."""
    B, walk = S["blocks"], S["roles"].index("walk")
    shut = {r["cnn"] for r in json.loads((ROOT / "tools" / "street-roles" / "car-free.json").read_text())["blocks"]}
    return [i for i in range(len(B["cnn"])) if B["lanes"][i] == B["dir"][i] == 1 and B["role"][i] != walk and B["cnn"][i] not in shut]


def through(tags):
    """(through lanes, turn-only, transit) of a one-way way, or None."""
    n = U.num(tags, "lanes")
    if n is None or tags.get("oneway") not in ("yes", "-1", "1"):
        return None
    turns, bus = U.not_through(tags)
    turns = 0 if turns >= n - bus else turns     # every lane turns: the street ends here, and they're all its lanes
    return max(1, n - turns - bus), turns, bus


def ways(osm):
    items = [([(p["lon"] * U.FT_LON, p["lat"] * U.FT_LAT) for p in w["geometry"]], U.norm(w["tags"]["name"]), w)
             for w in osm["elements"] if w.get("type") == "way" and w.get("geometry") and w["tags"].get("name")]
    return U.points(items), {w["id"]: run for run, _n, w in items}


def heading(run, x, y):
    """The direction of the segment nearest the point. uneven-lanes.py's takes the nearest vertex's, which a hook at a block's corner throws off."""
    def off(s):
        (ax, ay), (bx, by) = s
        q = min(1, max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / math.dist(*s) ** 2))
        return math.hypot(ax + q * (bx - ax) - x, ay + q * (by - ay) - y)
    a, b = min(((a, b) for a, b in zip(run, run[1:]) if a != b), key=off)
    d = math.dist(a, b)
    return (b[0] - a[0]) / d, (b[1] - a[1]) / d


def nearest(run, name, grid, runs, key):
    """The nearest segment running along the block at each of the SPOTS that has one."""
    out = []
    for share in SPOTS:
        x, y = U.along(run, share)
        h, best = heading(run, x, y), {}
        for d, w in U.around(grid, x, y, name):
            k = heading(runs[w[key]], x, y)
            if abs(k[0] * h[0] + k[1] * h[1]) >= .7:
                best[d, w[key]] = w
        if best:
            out.append(best[min(best)])
    return out


def osm_count(run, name, grid, runs):
    """((through, turn-only, transit), way) where NEED or more of the SPOTS have that through count, or None."""
    hits = collections.Counter((through(w["tags"]), w["id"]) for w in nearest(run, name, grid, runs, "id") if through(w["tags"]))
    by = collections.Counter()
    for (t, _w), c in hits.items():
        by[t[0]] += c
    if not by or max(by.values()) < NEED:
        return None
    n = max(by, key=by.get)
    return max((k for k in hits if k[0][0] == n), key=lambda k: (hits[k], -k[1]))


def inrix_count(run, name, grid, runs):
    seen = collections.Counter((r["xdsegid"], float(r["lanes"])) for r in nearest(run, name, grid, runs, "xdsegid"))
    return max(seen, key=lambda k: (seen[k], k))[1] if sum(seen.values()) >= NEED else None


def whole(v):
    return round(v) if v is not None and abs(v - round(v)) <= U.XD_TOL else None


def least(v):
    """INRIX's average as a count of lanes: the whole number it's close to, or else rounded down."""
    return None if v is None else whole(v) or math.floor(v)


def judge(sfmta, osm, older, inrix, transit, curb):
    """(verdict, lanes, basis, reason). sfmta: the layer's count, 0 for none. osm: (through, turn-only, transit) or None; older: the earlier read's
    through count. transit: SFMTA has a transit lane here. curb: feet, or None."""
    n, xd = (osm[0] if osm else None), least(inrix)
    ours = "SFMTA" if sfmta else "default"
    average = "%d" % xd if whole(inrix) else "averages %g, rounded down to %d" % (inrix, xd) if xd else ""

    def cant(why):
        return "can't tell", 1, ours, why
    if n and n > 1:
        if transit and not osm[2] and not sfmta and n > 2:
            return "wrong", n - 1, "OpenStreetMap", "SFMTA's layer has no count. OpenStreetMap has %d, less SFMTA's transit lane" % n
        if transit and not osm[2]:
            return cant("SFMTA has a transit lane here, and OpenStreetMap's %d lanes don't say whether they include it" % n)
        if older != n:
            return cant("OpenStreetMap's %d lanes are new since the earlier read" % n)
        if curb and curb < MIN_FT * (n + osm[1] + osm[2]):
            return cant("OpenStreetMap's %d lanes don't fit in %g feet" % (n + osm[1] + osm[2], curb))
        if not sfmta and xd and xd < n:
            if xd == 1:
                return cant("SFMTA's layer has no count, OpenStreetMap has %d and INRIX 1" % n)
            return "wrong", xd, "OpenStreetMap and INRIX", "SFMTA's layer has no count. OpenStreetMap has %d and INRIX %s, so the lower" % (n, average)
        if not sfmta:
            return "wrong", n, "OpenStreetMap" + (" and INRIX" if xd == n else ""), "SFMTA's layer has no count, and OpenStreetMap has %d" % n
        if xd == n:
            return "wrong", n, "OpenStreetMap and INRIX", "SFMTA's layer has 1, and OpenStreetMap and INRIX both have %d" % n if whole(inrix) else \
                "SFMTA's layer has 1, OpenStreetMap has %d and INRIX %s" % (n, average)
        return cant("SFMTA has 1, OpenStreetMap %d and INRIX %s" % (n, "no count" if inrix is None else "%g" % inrix))
    if n == 1:
        return "right", 1, "OpenStreetMap", "OpenStreetMap has one through lane"
    if whole(inrix) == 1:     # an average between 1 and 2 doesn't show one lane
        return "right", 1, "INRIX", "INRIX has one lane, and OpenStreetMap has no one-way count"
    if sfmta:
        return cant("SFMTA has 1, and nothing else has one count for the block" if inrix is None else "SFMTA has 1, INRIX averages %g, and OpenStreetMap has no one count along the block" % inrix)
    return cant("no source has one count for the block" if inrix is None else "INRIX averages %g, and OpenStreetMap has no one count along the block" % inrix)


def layer_counts(path):
    out = {}
    for f in json.loads(path.read_text())["features"]:
        a = f.get("attributes") or f
        out[str(a.get("CNN") or "").split(".")[0]] = int(a.get("LANES_OP") or 0)
    return out


def build(S, osm, older, xd, transit, layer, curbs):
    B, runs, rows = S["blocks"], U.lines(S), []
    now, then, (segs, segrun) = ways(osm), ways(older), U.inrix(xd)
    lanes = U.points([(U.feet(part), "", 1) for f in transit["features"] if f["geometry"] and not f["properties"]["STATUS"].startswith("Future")
                      for part in ([f["geometry"]["coordinates"]] if f["geometry"]["type"] == "LineString" else f["geometry"]["coordinates"])])
    for i in one_lane(S):
        cnn, run, name = B["cnn"][i], runs[i], U.norm(B["name"][i])
        o, was, x = osm_count(run, name, *now), osm_count(run, name, *then), inrix_count(run, name, segs, segrun)
        bus = sum(1 for s in SPOTS if U.around(lanes, *U.along(run, s), ft=40)) >= NEED
        curb, t, way = (curbs.get(cnn) or [None])[0], o[0] if o else None, o[1] if o else None
        v = judge(layer.get(cnn, 0), t, was and was[0][0], x, bus, curb)
        if B["name"][i] in HELD and v[0] == "wrong":
            v = "can't tell", 1, "SFMTA", "SFMTA has 1. OpenStreetMap and INRIX have %d, which barely fit beside the bike lane and parked cars, and nobody has looked" % v[1]
        if cnn in PIECES:
            n, way, why = PIECES[cnn]
            v = "wrong", n, "OpenStreetMap", why
        rows.append([cnn, B["name"][i], B["ft"][i], "" if curb is None else curb, layer.get(cnn) or "", *(t or ("", "", "")),
                     "" if x is None else "%g" % x, v[0], v[1], v[2], way or "", v[3]])
    return sorted(rows, key=lambda r: int(r[0]))


def table_text(rows):
    f = io.StringIO()
    csv.writer(f, lineterminator="\n").writerows([COLUMNS, *rows])
    return f.getvalue()


def checks(d, rows, S):
    B, bad = S["blocks"], []
    R = [dict(zip(COLUMNS, map(str, r))) for r in rows]
    have, want = [r["cnn"] for r in R], {B["cnn"][i] for i in one_lane(S)}
    if len(set(have)) != len(have) or set(have) != want:
        bad.append("the table has %d blocks and streets.json %d at one lane" % (len(have), len(want)))
    wrong = {r["cnn"]: int(r["lanes"]) for r in R if r["verdict"] == "wrong"}
    if wrong != {r["cnn"]: r["lanes"] for r in d["blocks"]}:
        bad.append("one-lane-blocks.json and the table's wrong blocks differ")
    if not FLOOR <= len(wrong) <= CEILING:
        bad.append("%d blocks corrected, expected %d to %d" % (len(wrong), FLOOR, CEILING))
    bad += ["%s %s: no source" % (r["cnn"], r["street"]) for r in d["blocks"] if not (r["lanes"] > 1 and r["osm_way"] and r["why"])]
    if d["default"] != [r["cnn"] for r in R if r["verdict"] == "can't tell" and r["basis"] == "default"]:
        bad.append("one-lane-blocks.json's uncounted blocks and the table's differ")
    return bad


def main():
    ap = argparse.ArgumentParser()
    for k in ("cache", "layer", "older", "curbs"):
        ap.add_argument("--" + k, type=pathlib.Path)
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    S = json.loads(U.STREETS.read_text())
    if a.check:
        d, rows = json.loads(OUT.read_text()), list(csv.reader(io.StringIO(CSV.read_text())))[1:]
    else:
        if not (a.cache and a.layer and a.older and a.curbs):
            ap.error("--check, or all of --cache, --layer, --older and --curbs")
        osm, xd, transit = (json.loads((a.cache / (k + ".json")).read_text()) for k in ("osm", "inrix", "transit"))
        older, layer = json.loads(a.older.read_text()), layer_counts(a.layer)
        if min(len(osm["elements"]), len(older["elements"]), len(xd), len(layer)) < 10000 or len(transit["features"]) < 60:
            sys.exit("CHECK FAILED: a source is short")
        rows = build(S, osm, older, xd, transit, layer, json.loads(a.curbs.read_text())["blocks"])
        R = [dict(zip(COLUMNS, r)) for r in rows]
        d = {"about": "One-way and divided blocks streets.json gives one lane that other sources count more on (blocks: lanes, each with its source), and "
                      "the ones still at one lane that nobody has counted (default). tools/street-roles/one-lane-blocks.py",
             "source": "OpenStreetMap ways via Overpass (https://www.openstreetmap.org/way/<osm_way>); SFMTA MTA.CTA_trafficlanes LANES_OP; INRIX XD lanes, "
                       "SFCTA sf_xd_2101",
             "read": osm["osm3s"]["timestamp_osm_base"][:10], "earlier_read": older["osm3s"]["timestamp_osm_base"][:10],
             "blocks": [{"cnn": r["cnn"], "street": r["street"], "lanes": r["lanes"], "osm_way": r["osm_way"], "basis": r["basis"], "why": r["reason"]}
                        for r in R if r["verdict"] == "wrong"],
             "default": [r["cnn"] for r in R if r["verdict"] == "can't tell" and r["basis"] == "default"]}
    bad = checks(d, rows, S)
    if bad:
        sys.exit("CHECK FAILED: " + "; ".join(bad[:5]))
    if not a.check:
        OUT.write_text(json.dumps(d, indent=1) + "\n")
        CSV.write_text(table_text(rows))
    print("%d one-lane blocks checked: %s" % (len(rows), dict(collections.Counter(r[COLUMNS.index("verdict")] for r in rows))))


if __name__ == "__main__":
    main()
