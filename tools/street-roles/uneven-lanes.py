#!/usr/bin/env python3
"""Finds two-way blocks whose lanes aren't twice the busier direction's, and settles what it can of the rest.

    python3 tools/street-roles/uneven-lanes.py --cache DIR   # read each source from DIR, downloading the ones not there
    python3 tools/street-roles/uneven-lanes.py --check       # re-check the written files against streets.json, no network

SFMTA's lane layer (MTA.CTA_trafficlanes LANES_OP, built from SFCTA's SF-CHAMP 4 network of 2010) holds one number per
block, the lanes in the busier direction, and street-roles.py doubles it on a two-way street. A street with 3 lanes
north and 1 south then reads as 6 lanes, not 4. lib/comfort.py load_uneven_lanes() puts the corrected counts in the one
network the walking score, the bike score and the Comfort Map's block panel all read.

uneven-lanes.json:
  blocks   the two sources agree on the busier direction: at 3 or more of 5 points along the block, the nearest
           OpenStreetMap way of the same name within 50 ft is one two-way road whose lanes:forward and lanes:backward
           differ, add up (with lanes:both_ways) to its lanes tag, and have LANES_OP as the larger. A block whose
           lane tags are under FRESH_DAYS old on the read date (the way's own history) is held back, so one new
           OpenStreetMap edit can't change a score by itself, unless INRIX counts the same total or an SFMTA page
           states it (BLOCK_PAGES). tags_since: when the way took its lane tags; backed: the other source that agrees.
  settled  the two disagree, and a third source sides with OpenStreetMap (settle()). No score reads these yet, since
           they move the quiet streets the bike score is anchored on (lib/comfort.py SHARED_A):
             an SFMTA project page that states the lanes a finished project left (PAGES), or
             INRIX's lanes a direction (SFCTA's sf_xd_2101, the first 2021 release), both directions within XD_TOL of a
             whole number (a segment's figure is an average along it) and adding up to OpenStreetMap's total, on a
             block with no transit lane, since the sources differ on counting those.
lane-disagreements.csv: every block where the two disagree, settled or not, and every block held back, with each
source's count and the reason. conditions_met, on a settled block: its lane tags are FRESH_DAYS old or more and its
total holds no turn-only lane. Every block here keeps its count. INRIX siding with SFMTA settles nothing: it dates from 2021, so both can predate a
restriping OpenStreetMap has (South Van Ness and Brannan, where SFMTA's own pages say so).
"""
import argparse, collections, csv, datetime, io, json, math, pathlib, re, sys, time, urllib.parse, urllib.request  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
OUT = ROOT / "tools" / "street-roles" / "uneven-lanes.json"
CSV = ROOT / "tools" / "street-roles" / "lane-disagreements.csv"
STREETS = ROOT / "site" / "data" / "street-roles" / "streets.json"
API = "https://overpass-api.de/api/interpreter"
QUERY = ('[out:json][timeout:150];way["highway"~"^(trunk|primary|secondary|tertiary|residential|unclassified|living_street)$"]'
         '["name"](37.70,-122.52,37.835,-122.35);out tags geom;')
FT_LAT, FT_LON = 364000.0, 364000.0 * math.cos(math.radians(37.76))
NEAR_FT, CELL, SPOTS, NEED = 50.0, 50.0, (.1, .3, .5, .7, .9), 3
FLOOR, CEILING = 100, 200     # blocks: 2026-12-22 found 130, and 27 held back
FRESH_DAYS = 90               # an OpenStreetMap lane edit younger than this needs a second source
LANE_TAGS = ("lanes", "lanes:forward", "lanes:backward", "lanes:both_ways")
OSM_WAYS = "https://api.openstreetmap.org/api/0.6/ways.json?ways="
OSM_HISTORY = "https://api.openstreetmap.org/api/0.6/way/%d/history.json"
XD = "https://api.sfcta.org/api/sf_xd_2101"
TRANSIT = ("https://services.sfmta.com/arcgis/rest/services/DataSF/master/MapServer/10/query?where=1%3D1&outFields=ST_NAME,"
           "STATUS&outSR=4326&f=geojson")
XD_TOL = 0.25
# SFMTA project pages, read 2026-12-22: {street: (lanes, a direction, page, what it says, with the stretch)}. Every listed block of the street sits inside the stretch the page names.
PAGES = {
    "SOUTH VAN NESS AVE": (3, 1, "https://www.sfmta.com/projects/south-van-ness-avenue-quick-build-project",
                           "four lanes to three, one each way and a center turn lane, 14th St to Cesar Chavez St"),
    "BRANNAN ST": (3, 1, "https://www.sfmta.com/node/1134",
                   "four lanes to three, one each way and a center turn lane, Division St to The Embarcadero"),
    "CLIPPER ST": (3, 1, "https://www.sfmta.com/node/2082",
                   "four lanes to three with a center turn lane in 2008, Douglass St to Diamond Heights Blvd"),
    "BAY ST": (3, 1, "https://www.sfmta.com/node/874",
               "two lanes each way to one, the center turn lane kept, Fillmore St to Laguna St"),
}
# For the blocks both sources agree on: {cnn: (lanes, page)}, read 2026-12-22. "a roadway reconfiguration from four lanes to
# three was implemented", California St from Arguello Blvd to Park Presidio Blvd, "one lane in each direction, with a
# flexible center turn lane".
BLOCK_PAGES = {c: (3, "https://www.sfmta.com/projects/california-street-safety-project")
               for c in ("3579000", "3580000", "3583000", "3584000", "3585000", "3587000")}
SHORT = {"STREET": "ST", "AVENUE": "AVE", "BOULEVARD": "BLVD", "ALLEY": "ALY", "PLACE": "PL", "LANE": "LN", "DRIVE": "DR",
         "ROAD": "RD", "TERRACE": "TER", "COURT": "CT", "TUNNEL": "TUNL", "HIGHWAY": "HWY", "CIRCLE": "CIR", "DOCTOR": "DR"}


def norm(s):
    return " ".join(SHORT.get(x, x) for x in (re.sub(r"^0+(?=\d)", "", w) for w in re.sub(r"[^A-Z0-9 ]", "", s.upper()).split()))


def num(t, k):
    return int(t[k]) if t.get(k, "").isdigit() else None


def uneven(tags):
    """(lanes in all, the busier direction's) of a two-way way with uneven directions, or None."""
    n, f, b, mid = num(tags, "lanes"), num(tags, "lanes:forward"), num(tags, "lanes:backward"), num(tags, "lanes:both_ways") or 0
    if tags.get("oneway") in ("yes", "-1", "1") or n is None or (f is None and b is None):
        return None
    f, b = (n - b - mid if f is None else f), (n - f - mid if b is None else b)
    return (n, max(f, b)) if min(f, b) > 0 and f != b and f + b + mid == n else None


def lines(S):
    x = y = 0
    d, out, i = S["lines"]["d"], [], 0
    for k in S["lines"]["n"]:
        run = []
        for _ in range(k):
            x += d[i]; y += d[i + 1]; i += 2   # noqa: E702
            run.append((x / 1e5 * FT_LON, y / 1e5 * FT_LAT))
        out.append(run)
    return out


def along(run, share):
    left = share * sum(math.dist(a, b) for a, b in zip(run, run[1:]))
    for a, b in zip(run, run[1:]):
        d = math.dist(a, b)
        if d and d >= left:
            return a[0] + (b[0] - a[0]) * left / d, a[1] + (b[1] - a[1]) * left / d
        left -= d
    return run[-1]


def points(items):
    """{cell: [(x, y, name, item)]}, a point every 15 ft along each (run, name, item)."""
    grid = collections.defaultdict(list)
    for run, name, item in items:
        for a, b in zip(run, run[1:]):
            n = int(math.dist(a, b) // 15) + 1
            for q in range(n + 1):
                x, y = a[0] + (b[0] - a[0]) * q / n, a[1] + (b[1] - a[1]) * q / n
                grid[int(x // CELL), int(y // CELL)].append((x, y, name, item))
    return grid


def around(grid, x, y, name=None, ft=NEAR_FT):
    """[(feet away, item)] within ft of the point, of one street name."""
    return [(math.hypot(a - x, b - y), w) for dx in (-1, 0, 1) for dy in (-1, 0, 1)
            for a, b, n, w in grid[int(x // CELL) + dx, int(y // CELL) + dy]
            if (name is None or n == name) and math.hypot(a - x, b - y) <= ft]


def heading(run, x, y):
    a, b = min(((a, b) for a, b in zip(run, run[1:]) if a != b),
               key=lambda s: min(math.dist(s[0], (x, y)), math.dist(s[1], (x, y))))
    d = math.dist(a, b)
    return (b[0] - a[0]) / d, (b[1] - a[1]) / d


def feet(coords):
    return [(c[0] * FT_LON, c[1] * FT_LAT) for c in coords]


def inrix(xd):
    items = []
    for r in xd:
        g = json.loads(r["geomjson"])
        c = g["coordinates"] if g["type"] == "LineString" else [p for part in g["coordinates"] for p in part]
        items.append((feet(c), norm(r["roadname"] or ""), r))
    return points(items), {r["xdsegid"]: run for run, _n, r in items}


def inrix_lanes(run, name, grid, runs):
    """[lanes one way, lanes the other], fewer first, from the INRIX segments beside the block at NEED or more of the
    SPOTS each way; None where either way is missing."""
    seen, lanes = {1: collections.Counter(), -1: collections.Counter()}, {}
    for share in SPOTS:
        x, y = along(run, share)
        h, best = heading(run, x, y), {}
        for d, r in around(grid, x, y, name):
            k = heading(runs[r["xdsegid"]], x, y)
            c = k[0] * h[0] + k[1] * h[1]
            if abs(c) >= .7:
                side = 1 if c > 0 else -1
                best[side] = min(best.get(side, (99, "")), (d, r["xdsegid"]))
                lanes[r["xdsegid"]] = float(r["lanes"])
        for side, (_d, s) in best.items():
            seen[side][s] += 1
    if any(sum(v.values()) < NEED for v in seen.values()):
        return None
    return sorted(lanes[max(v, key=lambda s: (v[s], s))] for v in seen.values())


def not_through(t):
    """(turn lanes, transit lanes) an OpenStreetMap way's lanes tag counts."""
    turns = num(t, "lanes:both_ways") or 0
    for k in ("turn:lanes", "turn:lanes:forward", "turn:lanes:backward"):
        turns += sum(1 for q in t.get(k, "").split("|") if q and all(w.endswith(("left", "right")) for w in q.split(";")))
    bus = sum(num(t, "lanes:%s%s" % (v, d)) or 0 for v in ("bus", "psv") for d in ("", ":forward", ":backward"))
    for k, v in t.items():
        if re.match(r"(bus|psv):lanes", k):
            bus += int(v) if v.isdigit() else v.split("|").count("designated")
    return turns, bus


def settle(r, tags, xd, transit):
    """(row for "settled" or None, the reason in words) for a block where the two sources disagree. r: cnn, street,
    lanes_op, sfmta (twice it), osm and osm_way."""
    row = {"cnn": r["cnn"], "street": r["street"], "lanes_op": r["lanes_op"], "lanes": r["osm"], "osm_way": r["osm_way"]}
    page = PAGES.get(r["street"])
    if page and page[0] == r["osm"]:
        why = "SFMTA's project page says %s: %s" % (page[3], page[2])
        return dict(row, busier=page[1], basis="SFMTA page", why=why), why
    turns, bus = not_through(tags)
    tot = total(xd)
    if transit or bus:
        return None, "a transit lane, which the sources don't all count"
    if tot == r["osm"]:
        why = "INRIX counts %d and %d lanes a direction, the same total" % (round(xd[1]), round(xd[0]))
        return dict(row, busier=round(xd[1]), basis="INRIX", why=why), why
    if r["osm"] - turns == r["sfmta"]:
        return None, "the same through lanes: OpenStreetMap also counts %d turn lane%s" % (turns, "" if turns == 1 else "s")
    if tot == r["sfmta"]:
        return None, "INRIX (2021) has SFMTA's total, but both could predate a restriping"
    if tot:
        return None, "INRIX has a third total, %d" % tot
    if xd:
        return None, "INRIX averages %.1f and %.1f lanes a direction along a longer segment" % (xd[1], xd[0])
    if r["osm"] == 1:
        return None, "one shared lane in OpenStreetMap, one lane each way at SFMTA, and no third source"
    return None, "no INRIX count for both directions"


def tags_since(versions):
    """The day a way took the lane tags it has now, from [[day, *LANE_TAGS], ...], oldest version first: a way split off
    another counts from the split, since its own history starts there."""
    now = versions[-1][1:]
    since = versions[-1][0]
    for v in reversed(versions):
        if v[1:] != now:
            break
        since = v[0]
    return since


def fresh(day, read):
    return (datetime.date.fromisoformat(read) - datetime.date.fromisoformat(day)).days < FRESH_DAYS


def total(xd):
    """INRIX's lanes both ways, or None where a direction isn't near a whole number."""
    return sum(round(v) for v in xd) if xd and all(abs(v - round(v)) <= XD_TOL for v in xd) else None


def hold(rows, history, xd, read):
    """(the blocks to correct, the ones held back) of build()'s agreed blocks: a row whose lane tags are fresh()
    needs INRIX's total or an SFMTA page. xd: {cnn: [lanes one way, the other] or None}."""
    keep, held = [], []
    for r in rows:
        v, page = history[r["osm_way"]], BLOCK_PAGES.get(r["cnn"])
        backed = "SFMTA page" if page and page[0] == r["lanes"] else "INRIX" if total(xd[r["cnn"]]) == r["lanes"] else None
        r = dict(r, tags_since=tags_since(v), **({"backed": backed} if backed else {}))
        same = v[-1][1] == str(r["lanes"])   # the way still has the count build() read
        (keep if same and (backed or not fresh(r["tags_since"], read)) else held).append(r)
    return keep, held


def build(osm, S):
    grid = points([([(p["lon"] * FT_LON, p["lat"] * FT_LAT) for p in w["geometry"]], norm(w["tags"]["name"]), w)
                   for w in osm["elements"] if w.get("type") == "way"])
    B, rows, other = S["blocks"], [], []
    for i, run in enumerate(lines(S)):
        if B["dir"][i] < 1:
            continue
        name, hits, tot = norm(B["name"][i]), collections.Counter(), []
        for share in SPOTS:
            x, y = along(run, share)
            near = min(((d, w["id"], w) for d, w in around(grid, x, y, name)), default=None, key=lambda r: r[:2])
            if near is None:
                continue
            u, t = uneven(near[2]["tags"]), near[2]["tags"]
            if t.get("oneway") not in ("yes", "-1", "1") and num(t, "lanes"):
                tot.append((num(t, "lanes"), near[1]))
            if u and u[1] == B["dir"][i] and u[0] < B["lanes"][i]:
                hits[u[0], near[1]] += 1
        two_way = B["lanes"][i] == 2 * B["dir"][i]
        by = collections.Counter()
        for (n, _w), c in hits.items():
            by[n] += c
        if two_way and by and by.most_common(1)[0][1] >= NEED:
            n = by.most_common(1)[0][0]
            rows.append({"cnn": B["cnn"][i], "street": B["name"][i], "lanes_op": B["dir"][i], "lanes": n,
                         "osm_way": max((c, -w) for (m, w), c in hits.items() if m == n)[1] * -1})
        elif len(tot) >= NEED and two_way:
            n, c = collections.Counter(n for n, _w in tot).most_common(1)[0]
            if c >= NEED and n != B["lanes"][i]:
                way = max((c, -w) for (m, w), c in collections.Counter(tot).items() if m == n)[1] * -1
                other.append({"cnn": B["cnn"][i], "street": B["name"][i], "lanes_op": B["dir"][i], "sfmta": B["lanes"][i],
                              "osm": n, "osm_way": way, "run": run})
    rows.sort(key=lambda r: int(r["cnn"]))
    other.sort(key=lambda r: int(r["cnn"]))
    return rows, other


def table_row(r, lanes, xd, edited, by, why, since="", turns="", ok=""):
    return [r["cnn"], r["street"], lanes[0], lanes[1], "%g and %g" % (xd[1], xd[0]) if xd else "",
            "https://www.openstreetmap.org/way/%d" % r["osm_way"], edited, since, turns, by, ok, why]


def third_source(other, ways, xd, transit):
    """(the "settled" rows, lane-disagreements.csv's rows) from build()'s disagreeing blocks. xd: inrix()'s pair."""
    segs, runs = xd
    lanes = points([(feet(part), "", 1) for f in transit["features"] if f["geometry"] and
                    not f["properties"]["STATUS"].startswith("Future") for part in
                    ([f["geometry"]["coordinates"]] if f["geometry"]["type"] == "LineString" else f["geometry"]["coordinates"])])
    settled, table = [], []
    for r in other:
        w, run = ways[r["osm_way"]], r.pop("run")
        x = inrix_lanes(run, norm(r["street"]), segs, runs)
        near = sum(1 for s in SPOTS if around(lanes, *along(run, s), ft=40)) >= NEED
        row, why = settle(r, w["tags"], x, near)
        if row and num(w["tags"], "lanes") != r["osm"]:
            row, why = None, "OpenStreetMap's count changed between the two reads"
        settled += [row] if row else []
        table.append(table_row(r, (r["sfmta"], r["osm"]), x, w["timestamp"][:10], row["basis"] if row else "unresolved", why))
    return settled, table


COLUMNS = ["cnn", "street", "sfmta_lanes_doubled", "osm_lanes", "inrix_lanes_each_way", "osm_way", "osm_way_last_edited",
           "lane_tags_since", "turn_only_lanes", "settled_by", "conditions_met", "reason"]
SINCE, TURNS, BY, MET = (COLUMNS.index(c) for c in ("lane_tags_since", "turn_only_lanes", "settled_by", "conditions_met"))


def conditions(settled, table, ways, history, read):
    """Fill in each settled block's lane-tag date, turn-only lanes and whether both let it through."""
    way = {r["cnn"]: r["osm_way"] for r in settled}
    for t in table:
        if t[0] in way:
            w = way[t[0]]
            t[SINCE], t[TURNS] = tags_since(history[w]), not_through(ways[w]["tags"])[0]
            t[MET] = "no" if t[TURNS] or fresh(t[SINCE], read) else "yes"


def table_text(table):
    f = io.StringIO()
    out = csv.writer(f, lineterminator="\n")
    out.writerow(COLUMNS)
    out.writerows(table)
    return f.getvalue()


def checks(d, S, table):
    B, bad, every = S["blocks"], [], d["blocks"] + d["settled"]
    ix = {c: i for i, c in enumerate(B["cnn"])}
    if not FLOOR <= len(d["blocks"]) <= CEILING:
        bad.append("%d blocks, expected %d to %d" % (len(d["blocks"]), FLOOR, CEILING))
    if len({r["cnn"] for r in every}) != len(every):
        bad.append("a block is listed twice")
    for r in d["blocks"]:
        i = ix.get(r["cnn"])
        if i is None:
            bad.append("%s isn't in streets.json" % r["cnn"])
        elif not (B["dir"][i] == r["lanes_op"] and r["lanes_op"] < r["lanes"] < 2 * r["lanes_op"]):
            bad.append("%s %s: %d lanes don't fit %d in the busier direction" % (r["cnn"], r["street"], r["lanes"], r["lanes_op"]))
    for r in d["settled"]:
        i = ix.get(r["cnn"])
        if i is None or not (B["dir"][i] == r["lanes_op"] and r["lanes"] != 2 * r["lanes_op"] and
                             r["lanes"] / 2 - .5 <= r["busier"] < r["lanes"]):
            bad.append("%s %s: %s lanes don't fit" % (r["cnn"], r["street"], r["lanes"]))
    bad += ["%s %s: one OpenStreetMap edit of %s and no second source" % (r["cnn"], r["street"], r["tags_since"])
            for r in d["blocks"] if not r.get("backed") and fresh(r["tags_since"], d["read"])]
    if {t[0] for t in table if t[BY] not in ("unresolved", "held back")} != {r["cnn"] for r in d["settled"]}:
        bad.append("lane-disagreements.csv and the settled blocks differ")
    if sum(t[BY] == "held back" for t in table) != d["held"]:
        bad.append("lane-disagreements.csv doesn't list the %d blocks held back" % d["held"])
    if len(table) != sum(d["disagree"].values()) + d["held"] or {t[0] for t in table} & {r["cnn"] for r in d["blocks"]}:
        bad.append("lane-disagreements.csv has %d blocks" % len(table))
    return bad


def fetch(url, data=None):
    return json.load(urllib.request.urlopen(urllib.request.Request(url, data, {"User-Agent": "street-lanes-check"}), timeout=170))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", type=pathlib.Path, help="a folder of the sources' replies: osm, inrix, transit, ways and history .json")
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    S = json.loads(STREETS.read_text())
    if a.check:
        d = json.loads(OUT.read_text())
        table = list(csv.reader(io.StringIO(CSV.read_text())))[1:]
    else:
        if not a.cache:
            ap.error("--cache or --check")
        a.cache.mkdir(parents=True, exist_ok=True)

        def read(name, get):
            f = a.cache / (name + ".json")
            if not f.exists():
                f.write_text(json.dumps(get()))
            return json.loads(f.read_text())
        osm = read("osm", lambda: fetch(API, urllib.parse.urlencode({"data": QUERY}).encode()))
        xd, transit = read("inrix", lambda: fetch(XD)), read("transit", lambda: fetch(TRANSIT))
        if len(osm["elements"]) < 10000 or len(xd) < 10000 or len(transit["features"]) < 60:
            sys.exit("CHECK FAILED: a source came back short")
        rows, other = build(osm, S)
        ids = sorted({r["osm_way"] for r in other})

        def get_ways():
            out = []
            for k in range(0, len(ids), 200):
                out += fetch(OSM_WAYS + ",".join(map(str, ids[k:k + 200])))["elements"]
                time.sleep(2)
            return out
        ways = {w["id"]: w for w in read("ways", get_ways)}
        more = sum(r["osm"] > r["sfmta"] for r in other)
        segs, runs = inrix(xd)
        settled, table = third_source(other, ways, (segs, runs), transit)
        need = sorted({r["osm_way"] for r in rows + settled})

        def get_history():   # each version's day and lane tags, no mapper's name
            out = {}
            for w in need:
                out[w] = [[v["timestamp"][:10]] + [v.get("tags", {}).get(k) for k in LANE_TAGS]
                          for v in fetch(OSM_HISTORY % w)["elements"]]
                time.sleep(1)
            return out
        history = {int(w): v for w, v in read("history", get_history).items()}
        day = osm["osm3s"]["timestamp_osm_base"][:10]
        ix, run = {c: i for i, c in enumerate(S["blocks"]["cnn"])}, lines(S)
        xl = {r["cnn"]: inrix_lanes(run[ix[r["cnn"]]], norm(r["street"]), segs, runs) for r in rows}
        rows, held = hold(rows, history, xl, day)
        conditions(settled, table, ways, history, day)
        edited = {w["id"]: w["timestamp"][:10] for w in osm["elements"] if w.get("timestamp")}
        table += [table_row(r, (2 * r["lanes_op"], r["lanes"]), xl[r["cnn"]], edited.get(r["osm_way"], history[r["osm_way"]][-1][0]),
                            "held back", "both sources agree on %d in the busier direction, but OpenStreetMap's lane tags date "
                            "from %s, under %d days before the read, and neither INRIX nor an SFMTA page has %d lanes"
                            % (r["lanes_op"], r["tags_since"], FRESH_DAYS, r["lanes"]), r["tags_since"]) for r in held]
        table.sort(key=lambda t: int(t[0]))
        d = {"about": "Two-way blocks whose lanes aren't twice the busier direction's, as streets.json counts them. lanes: the "
                      "whole road's, from OpenStreetMap; lanes_op: SFMTA's busier direction. blocks: both sources agree on the "
                      "busier direction (tags_since: when OpenStreetMap took the count; backed: a third source has it "
                      "too). held: blocks left out because that edit is new and nothing backs it. settled: they don't, and a third source sides with OpenStreetMap (busier: its busier "
                      "direction); no score reads these yet. tools/street-roles/uneven-lanes.py",
             "source": "OpenStreetMap ways via Overpass (https://www.openstreetmap.org/way/<osm_way>); SFMTA MTA.CTA_trafficlanes "
                       "LANES_OP; INRIX XD lanes, SFCTA sf_xd_2101; SFMTA project pages",
             "read": day,
             "disagree": {"OpenStreetMap has fewer lanes": len(other) - more, "OpenStreetMap has more lanes": more},
             "held": len(held), "blocks": rows, "settled": settled}
    bad = checks(d, S, table)
    if bad:
        sys.exit("CHECK FAILED: " + "; ".join(bad[:5]))
    if not a.check:
        OUT.write_text(json.dumps(d, indent=1) + "\n")
        CSV.write_text(table_text(table))
    print("%d uneven two-way blocks, %d held back; %d more disagree, %d settled by a third source, %d of them meeting the "
          "conditions: %s" % (len(d["blocks"]), d["held"], len(table) - d["held"], len(d["settled"]),
                              sum(t[MET] == "yes" for t in table), dict(collections.Counter(t[BY] for t in table))))


if __name__ == "__main__":
    main()
