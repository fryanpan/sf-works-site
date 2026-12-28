#!/usr/bin/env python3
"""The lanes a person crosses at each crosswalk, turn lanes and bus lanes included, for the Comfort Map's walking grades (lib/walk_comfort.py).

    python3 tools/travel/crossing-lanes.py --osm osm.json --busways busways.json
        # osm.json: the reply tools/street-roles/uneven-lanes.py saves in its --cache folder. busways.json: BUSWAYS below, from the same service
    python3 tools/travel/crossing-lanes.py --check                               # checks the written file, no network

WHY. The Highway Capacity Manual's formula behind the grades takes every lane a person crosses. The network's own count is SFMTA's lane layer, which was built from SFCTA's 2010
model, holds one number a block for the busier direction and has no turn lanes at the corner. So it still counts four lanes on streets since rebuilt.

HOW. 35 feet out from the corner on each street, or 40% of a shorter block, it takes the OpenStreetMap roads of the same name that run the same way within 50 feet, and adds up
their lanes tags, which count turn lanes and bus lanes. A divided street's two roads both count, looked for within 100 feet, and a two-way street where only one direction turns up
isn't used. On Van Ness the buses' own road between the car roads adds one lane each way.
A tag is one volunteer's reading, so four kinds aren't taken as they stand:
  unmarked  a road tagged as having no lane markings, with more lanes than SFMTA counts, keeps SFMTA's count
  bike      a two-way road with a bike lane tagged, more through lanes than SFMTA counts and no curb width to hold them: SFMTA's count plus the tagged turn lanes
  doubted   a two-way road's tag 2 or more through lanes above SFMTA's, where the curb width or the same street's other tags nearby say otherwise: the nearby tags where they
            agree, else SFMTA's, plus the tagged turn lanes. Or a tag 2 or more lanes below SFMTA's where 3 or more nearby tags all say SFMTA's: SFMTA's. Any other lower tag
            stands, since SFMTA's count is from 2010 and many streets have lost lanes since
  closed    every road there is closed to private cars, as Market Street is east of 10th: SFMTA's count, or on Market 4, a lane and a bus lane each way
A divided street's halves fan out from one point at each corner, so 35 feet out a half can still point 45 degrees off the street. Its direction is taken from there to 150 feet out.
The two halves' spots aren't side by side either, so each is read on its own (one_spot()).
A road in a tunnel isn't crossed, so Geary's lanes under Masonic don't count.
A ramp or slip road of the same name isn't added up, so where one runs beside the street and the sum is under SFMTA's count, as on 1st St south of Folsom, SFMTA's count stands.
  osm     every road there carries a lanes tag
  street  OpenStreetMap has no tag there, SFMTA has 3 or more lanes, and the street's tagged corners nearest it that are the same kind (SFMTA's count, one-way or not; 2 or more
          within half a mile) agree on one count
A divided street's two halves count together even where the network lists two crossings, and a street with cars both ways has at least 2 lanes.
Every other crosswalk keeps SFMTA's count and isn't listed, and so do the ones in HELD, HELD_BLOCKS and HELD_CORNERS, where nothing on file settles the count.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path[:0] = [str(ROOT), str(ROOT / "lib")]
from lib import paths  # noqa: E402
import argparse  # noqa: E402
import collections  # noqa: E402
import json  # noqa: E402
import math  # noqa: E402

OUT = ROOT / "data/extract/crossing-lanes/crossing-lanes.json"
BUSWAYS = """[out:json][timeout:150];(way["highway"="busway"]B;way["highway"="service"]["bus"~"yes|designated"]B;way["highway"="service"]["service"="busway"]B;
way["highway"="service"]["psv"~"yes|designated"]B;way["highway"="bus_guideway"]B;);out tags geom;"""      # B: (37.70,-122.52,37.835,-122.355)
SOURCES = ("osm", "unmarked", "bike", "doubted", "closed", "street")
HELD = {      # (street crossed, the corner's other street): why its tags aren't used, so it keeps SFMTA's count
    ("01ST ST", "LANSING ST"): "OpenStreetMap maps most of the street there as freeway ramp links, so the tags add up to 1 lane",
    ("VAN NESS AVE", "SOUTH VAN NESS AVE"): "at Market one direction isn't found, and the tags there give 3 or 4 lanes a side, not the 2 of the blocks north",
    ("GEARY BLVD", "PRESIDIO AVE"): "the surface roads and the underpass share a name",
    ("STOCKTON ST", "WASHINGTON ST"): "tagged 4 and 3 lanes, SFMTA has 2, and 46 feet of street fits either",
    ("GEARY ST", "TAYLOR ST"): "tagged 1 lane on one side of the corner and 3 on the other, SFMTA has 1",
    ("POST ST", "MASON ST"): "tagged 1 lane on one side of the corner and 3 on the other, SFMTA has 1",
    ("BAY ST", "LAGUNA ST"): "tagged 2 lanes toward Octavia, where SFMTA has 6",
    **{("CALIFORNIA ST", x): "tagged 4 lanes, and which of them the bus lane takes isn't settled" for x in ("SCOTT ST", "PIERCE ST", "DIVISADERO ST")},
    **{("OCEAN AVE", x): "the train shares the middle lanes, so whether a tag of 2 leaves them out isn't settled" for x in
       ("APTOS AVE", "SAN BENITO WAY", "PALOMA AVE", "SANTA ANA AVE", "SAN LEANDRO WAY", "SAN FERNANDO WAY")},
    **{("GEARY BLVD", x): "the through roads and the side roads share a name, and the tags don't say which are crossed" for x in ("FILLMORE ST", "STEINER ST")},
    **{("07TH ST", x): "the drop from 4 to 2 rests on one bus lane tag" for x in ("HOWARD ST", "FOLSOM ST")},
}
HELD_BLOCKS = {      # (a block of the arm crossed, the corner's other street): the same, for one side of a corner
    ("7708102", "HOLLOWAY AVE"): "the road beside Junipero Serra has the same name and is crossed on its own, so the tags add up to 10 lanes",
    ("10535000", "42ND AVE"): "tagged 4 lanes one way where Geary splits in two, and 2 on every block beyond",
    ("11950102", "LAGUNITAS DR"): "tagged for the 5 lanes at the far end of the block, on 44 feet of street",
    ("4538101", "PARK PRESIDIO BYPASS DR"): "two roads the same way 10 feet apart, where a ramp joins",
    **{("3168000", x): "the tunnel's lanes and the side roads share a name at its mouth" for x in ("LARKIN ST", "HYDE ST")},
    ("8465101", "RICHARDSON AVE"): "tagged 2 lanes here and 7 at the other end of the block",
    ("11960101", "39TH AVE"): "one of its two roads has no lanes tag here",
    ("12274000", "IRVING ST"): "one of its two roads has no lanes tag here",
    ("15173000", "FRANCISCO ST"): "one of its two roads has no lanes tag here",
    **{(k, x): "tagged 5 lanes where SFMTA has 2, and nothing on file settles it" for k, x in (("6191000", "03RD ST"), ("6184000", "EARL ST"), ("6185000", "EARL ST"))},
    ("8671102", "VISITACION AVE"): "one of its two roads isn't found, and the other goes from 2 lanes to 1 there",
}
HELD_CORNERS = (      # the City's lists or OpenStreetMap disagree about whether there's a signal, so nothing else about the crossing changes either
    ("18TH ST", "DANVERS ST"), ("BAKER ST", "POST ST"), ("BRODERICK ST", "POST ST"), ("GOUGH ST", "GREEN ST"), ("GREAT HWY", "SKYLINE BLVD"), ("MISSION ROCK ST", "TERRY A FRANCOIS BLVD"))
MAIN_NAME = {"OCTAVIA ST": "OCTAVIA BLVD"}      # SFMTA's name for the whole street, where OpenStreetMap keeps that name for the side roads and calls the middle lanes this. They keep SFMTA's count
CLOSED = {"MARKET ST": 4}      # lanes crossed where the street is closed to private cars, a lane and a bus lane each way, the same from 10th to Main
SHOWN = {"2789000": "https://www.sfmta.com/node/874"}      # blocks at a held corner whose tag a City page backs: Bay St went to 3 lanes from Fillmore to Laguna
TYPES = {"ST", "AVE", "BLVD", "WAY", "DR", "RD", "TER", "PL", "LN", "CT", "ALY", "HWY", "CIR", "PARK"}
OUT_FT, NEAR, SAME = 35.0, 50.0, 8.0      # feet: out from the corner, to look for roads, and between two roads that count as one


def core(name, U):
    """A street's name without its type, so SFMTA's "Judah Ave" and "O'Farrell St." are JUDAH ST and OFARRELL ST. "South Van Ness" stays apart from "Van Ness"."""
    w = U.norm(name or "").split()
    return " ".join(w[:-1] if len(w) > 1 and w[-1] in TYPES else w)


def held(street, names, blocks=()):
    """Why a crossing of `street` at a corner of the streets `names` keeps SFMTA's count, or None. blocks: the centerline numbers of the arm crossed."""
    if any(set(pair) <= set(names) for pair in HELD_CORNERS):
        return "the corner's control isn't settled"
    return next((why for (s, x), why in (*HELD.items(), *HELD_BLOCKS.items()) if (s == street or s in blocks) and x in names), None)


def out_from(run, start, ft):
    """The point ft along run from its end nearest start (or 40% of a shorter run), and the direction there."""
    if math.dist(run[0], start) > math.dist(run[-1], start):
        run = run[::-1]
    left = min(ft, .4 * sum(math.dist(a, b) for a, b in zip(run, run[1:])))
    for a, b in zip(run, run[1:]):
        d = math.dist(a, b)
        if d and d >= left:
            return (a[0] + (b[0] - a[0]) * left / d, a[1] + (b[1] - a[1]) * left / d), ((b[0] - a[0]) / d, (b[1] - a[1]) / d)
        left -= d
    return run[-1], (1.0, 0.0)


def settled(run, start, pt, way):
    """The way half a divided street runs once it's clear of the corner: from pt to 150 feet out, where `way` at pt is more than 15 degrees off that."""
    far_ = out_from(run, start, 150)[0]
    d = math.dist(pt, far_)
    line = ((far_[0] - pt[0]) / d, (far_[1] - pt[1]) / d) if d > 1 else way
    return line if line[0] * way[0] + line[1] * way[1] < .966 else way


def roads_at(ways, pt, way, near=NEAR):
    """[(feet to the side, way, its direction there)] of the roads passing beside pt and running the way the block does. ways: [(run, item)]. Two pieces meeting there count once."""
    found = []
    for run, w in ways:
        for a, b in zip(run, run[1:]):
            d = math.dist(a, b)
            if not d:
                continue
            u = ((b[0] - a[0]) / d, (b[1] - a[1]) / d)
            t = (pt[0] - a[0]) * u[0] + (pt[1] - a[1]) * u[1]
            if not -1 <= t <= d + 1 or abs(u[0] * way[0] + u[1] * way[1]) < .85:
                continue
            q = (a[0] + u[0] * t, a[1] + u[1] * t)
            side = (q[0] - pt[0]) * -way[1] + (q[1] - pt[1]) * way[0]
            if math.dist(q, pt) <= near:
                found.append((side, w, u))
                break
    keep = []
    for side, w, u in sorted(found, key=lambda r: abs(r[0])):
        if all(abs(side - q[0]) > SAME for q in keep):
            keep.append((side, w, u))
    return keep


def both_ways(roads, way):
    """Whether the roads carry cars in both directions: a two-way road, or one-way roads running against each other. roads: [(tags, its direction there)]."""
    d = {0 if t.get("oneway") not in ("yes", "1", "-1") else (1 if u[0] * way[0] + u[1] * way[1] > 0 else -1) * (-1 if t.get("oneway") == "-1" else 1) for t, u in roads}
    return 0 in d or {1, -1} <= d


def lanes_of(tags, U):
    """(lanes with turn lanes and bus lanes, turn lanes) of one road, or None with no lanes tag."""
    n = U.num(tags, "lanes")
    if n is None:
        return None
    turns = U.not_through(tags)[0] - sum(str(v).count("merge_to_") for k, v in tags.items() if k in ("turn:lanes", "turn:lanes:forward", "turn:lanes:backward"))      # a lane that ends isn't a turn lane
    return n, turns


def joined(arms, name, one_way, way):
    """The arms with a divided street's two halves put together where the network lists them apart: two one-way blocks of one street leaving the corner the same way."""
    out = []
    for arm in arms:
        k = arm[0]
        twin = next((i for i, q in enumerate(out) if len(q) == len(arm) == 1 and name(q[0]) == name(k) and one_way(q[0]) and one_way(k)
                     and way(q[0])[0] * way(k)[0] + way(q[0])[1] * way(k)[1] > .9), None)
        if twin is None:
            out.append(tuple(arm))
        else:
            out[twin] += (k,)
    return out


def this_half(roads):
    """Of the roads found beside one half of a divided street, the ones running the nearest one's way. roads: roads_at()'s, nearest first."""
    if not roads or roads[0][1]["tags"].get("oneway") not in ("yes", "1", "-1"):
        return roads
    way = lambda r: [x * (-1 if r[1]["tags"].get("oneway") == "-1" else 1) for x in r[2]]  # noqa: E731
    a = way(roads[0])
    return [r for r in roads if r[1]["tags"].get("oneway") in ("yes", "1", "-1") and way(r)[0] * a[0] + way(r)[1] * a[1] > 0]


def one_spot(spots, was, U):
    """(the roads a walker meets, whether they carry cars both ways) from the spots looked at, one on each half of a divided street. The two halves' spots aren't side by side, so a road
    that widens between them shows up as two. So where a spot finds both directions its roads stand alone, and where both spots do, the one nearer SFMTA's count. spots: [({way id: tags}, whole)]."""
    total = lambda s: sum(q[0] if q else 99 for q in (lanes_of(t, U) for t in s.values()))  # noqa: E731
    whole = [s for s, w in spots if w and s]
    if whole:
        return min(whole, key=lambda s: (abs(total(s) - was), -total(s))), True
    return {i: t for s, _w in spots for i, t in s.items()}, any(w for _s, w in spots)


def judged(n, turns, was, tags, width, near):
    """(lanes, source) of a crosswalk tagged n lanes, `turns` of them turn lanes. was: SFMTA's count. tags: each road's tags there. width: the block's curb to curb feet or None. near:
    the through lanes the same street's other tags nearby give, for the same kind of block."""
    two_way = len(tags) == 1 and tags[0].get("oneway") not in ("yes", "1", "-1")
    if not was:
        return n, "osm"
    if n > was and any(t.get("lane_markings") == "no" for t in tags):
        return was, "unmarked"
    if not two_way:
        return n, "osm"      # a divided street's two roads, or a one-way street: the roads themselves say what's crossed
    fits = width is not None and width >= 10 * n + 8
    if n - turns > was and not fits and any(tags[0].get(k) in ("lane", "track") for k in ("cycleway", "cycleway:both", "cycleway:left", "cycleway:right")):
        return was + turns, "bike"
    mid = sorted(near)[len(near) // 2] if near else None
    if n - turns - was >= 2 and not fits and (width is not None or near) and not (near and abs(mid - (n - turns)) <= 1):
        return (mid if len(near) >= 2 and len(set(near)) == 1 else was) + turns, "doubted"
    if was - n >= 2 and len(near) >= 3 and min(near) >= was:
        return was, "doubted"
    return n, "osm"


def build(osm, busways):
    """Every crosswalk whose lanes can be counted, as rows for the file."""
    import comfort
    import walk_comfort as WC
    U = paths.load("uneven-lanes.py")
    S = json.loads((ROOT / "site/data/street-roles/streets.json").read_text())
    B, runs = S["blocks"], U.lines(S)
    net = WC.WalkCorners.attach(comfort.load())
    by, ramps = collections.defaultdict(list), collections.defaultdict(list)
    for w in osm["elements"]:
        if w.get("type") == "way" and w["tags"].get("name") and w["tags"].get("tunnel") != "yes":
            (ramps if w["tags"]["highway"].endswith("_link") else by)[U.norm(w["tags"]["name"])].append(([(p["lon"] * U.FT_LON, p["lat"] * U.FT_LAT) for p in w["geometry"]], w))
    grid = {}
    for n, l in by.items():
        g = grid[n] = collections.defaultdict(set)
        for i, (run, _w) in enumerate(l):
            for a, b in zip(run, run[1:]):
                k = int(math.dist(a, b) // 100) + 1
                for q in range(k + 1):
                    g[int((a[0] + (b[0] - a[0]) * q / k) // 200), int((a[1] + (b[1] - a[1]) * q / k) // 200)].add(i)
    own = [([(p["lon"] * U.FT_LON, p["lat"] * U.FT_LAT) for p in w["geometry"]], w) for w in busways["elements"] if w.get("type") == "way"]
    widths = json.loads((ROOT / "data/extract/curb-widths/curb-widths.json").read_text())["ft"]
    corner = RT_legs(S)
    got, sf, kind, tags_at = {}, {}, {}, {}
    ramped, keep = set(), set()
    for p, legs in corner.items():
        at = net.node_pts[p]
        if not at:
            continue
        at = (at[0] * U.FT_LON, at[1] * U.FT_LAT)
        for arm in joined(WC.CALM.street_arms(legs, net.pairs), lambda k: B["name"][k], lambda k: B["lanes"][k] == B["dir"][k], lambda k: out_from(runs[k], at, 100)[1]):
            spots, ok, ramp, busway = [], True, False, False
            pt = None
            for k in arm:
                if net.walk_role[k]:
                    ok = False
                    break
                pt, way = out_from(runs[k], at, OUT_FT)
                if len(arm) == 2 or B["lanes"][k] == B["dir"][k]:
                    way = settled(runs[k], at, pt, way)
                n = U.norm(B["name"][k])
                cell = (int(pt[0] // 200), int(pt[1] // 200))
                near = sorted({i for dx in (-1, 0, 1) for dy in (-1, 0, 1) for i in grid.get(n, {}).get((cell[0] + dx, cell[1] + dy), ())})
                one_way = len(arm) == 1 and B["lanes"][k] == B["dir"][k]
                for ft in (NEAR, 2 * NEAR):
                    here = roads_at([by[n][i] for i in near], pt, way, ft)
                    if one_way:
                        here = this_half(here)
                    if one_way or both_ways([(w["tags"], u) for _s, w, u in here], way):
                        break
                spots.append(({w["id"]: w["tags"] for _s, w, _u in here}, one_way or both_ways([(w["tags"], u) for _s, w, u in here], way)))
                if n in MAIN_NAME and roads_at(by.get(MAIN_NAME[n], ()), pt, way, NEAR):
                    keep.add((p, arm[0]))
                ramp = ramp or bool(roads_at(ramps.get(n, ()), pt, way, 2 * NEAR))
                busway = busway or any(U.norm(w["tags"].get("name", "")) == core(n, U) + " BUS RAPID TRANSIT" for _s, w, _u in roads_at(own, pt, way, 2 * NEAR))
            if not ok:
                continue
            was = sum(net.B["lanes"][k] for k in arm)
            seen, whole = one_spot(spots, was, U)
            sf[p, arm[0]] = (was, B["name"][arm[0]], pt, arm)
            each = [lanes_of(t, U) for t in seen.values()]
            kind[p, arm[0]] = (was, one_way)
            if ramp:
                ramped.add((p, arm[0]))
            if seen and all(t.get("motor_vehicle") == "no" for t in seen.values()):
                got[p, arm[0]] = (max(was, CLOSED.get(B["name"][arm[0]], 0) // (2 if one_way else 1)), "closed", 0)
                continue
            if each and None not in each and whole:
                n = sum(q[0] for q in each)
                if busway:      # the buses' own road, one lane each way: some of its pieces are tagged 2 lanes one way, which would make 4
                    n += 1 if one_way else 2
                got[p, arm[0]] = (n, "osm", sum(q[1] for q in each))
                tags_at[p, arm[0]] = (list(seen.values()), widths.get(B["cnn"][arm[0]]) if len(arm) == 1 else None, frozenset(seen))
    raw = collections.defaultdict(list)
    for key, (n, _s, turns) in got.items():
        if key in tags_at:
            raw[sf[key][1], kind[key]].append((sf[key][2], max(1, n - turns), tags_at[key][2]))
    for key, (tags, width, ids) in tags_at.items():
        n, _s, turns = got[key]
        was, name, pt, _arm = sf[key]
        near = [v for _d, v in sorted((math.dist(q, pt), v) for q, v, i in raw[name, kind[key]] if not i & ids and math.dist(q, pt) < 2640)[:4]]
        got[key] = (*judged(n, turns, was, tags, width, near), turns)
    tagged = collections.defaultdict(list)
    for key, (n, src, _t) in got.items():
        if src == "osm":
            tagged[sf[key][1], kind[key]].append((sf[key][2], n))
    for key, (was, name, pt, arm) in sf.items():
        if key in got or was < 3:
            continue
        near = sorted((math.dist(q, pt), n) for q, n in tagged[name, kind[key]] if math.dist(q, pt) < 2640)[:4]
        if len(near) >= 2 and len({n for _, n in near}) == 1:
            got[key] = (near[0][1], "street", 0)
    for key, (n, src, turns) in list(got.items()):
        if not kind[key][1] and n < 2:
            got[key] = (2, src, turns)      # traffic both ways needs a lane each way
    for p, k in list(got):
        if (p, k) in keep:
            del got[p, k]
        elif (p, k) in ramped and got[p, k][0] < sf[p, k][0]:
            del got[p, k]
        elif B["cnn"][k] not in SHOWN and held(B["name"][k], {B["name"][j] for j in corner[p]}, {B["cnn"][j] for j in sf[p, k][3]}):
            del got[p, k]
    rows = [[p, B["cnn"][j], n, src, turns, sf[p, k][0]] for (p, k), (n, src, turns) in got.items() for j in sf[p, k][3]]
    return {"about": __doc__.split("\n")[0], "osm": osm["osm3s"]["timestamp_osm_base"][:10], "columns": ["corner", "block", "lanes", "source", "turn lanes tagged", "SFMTA's lanes"],
            "rows": sorted(rows, key=lambda r: (r[0], int(r[1]))), "crosswalks": len(sf)}


def RT_legs(S):
    return paths.load("residents-travel.py").corner_legs(S)


def checks(d):
    bad = []
    if len(d["rows"]) < 8000:
        bad.append("only %d rows" % len(d["rows"]))
    if any(not 1 <= r[2] <= 12 or r[3] not in SOURCES for r in d["rows"]):
        bad.append("a lane count or source out of range: %s" % [r for r in d["rows"] if not 1 <= r[2] <= 12 or r[3] not in SOURCES][:5])
    if len({(r[0], r[1]) for r in d["rows"]}) != len(d["rows"]):
        bad.append("a crosswalk is listed twice")
    return bad


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--osm")
    ap.add_argument("--busways")
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    if a.check:
        d = json.loads(OUT.read_text())
    else:
        d = build(json.load(open(a.osm)), json.load(open(a.busways)))
    bad = checks(d)
    if bad:
        sys.exit("CHECK FAILED: " + "; ".join(bad))
    if not a.check:
        OUT.parent.mkdir(parents=True, exist_ok=True)
        OUT.write_text(json.dumps(d, separators=(",", ":")) + "\n")
    c = collections.Counter(r[3] for r in d["rows"])
    print(len(d["rows"]), "legs of", d["crosswalks"], "crosswalks", dict(c), "against SFMTA", collections.Counter("same" if r[2] == r[5] else "more" if r[2] > r[5] else "fewer" for r in d["rows"]))


if __name__ == "__main__":
    main()
