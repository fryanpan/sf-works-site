#!/usr/bin/env python3
"""Speed limits and parked cars for blocks SFMTA's own tables have no row for, from sources we already hold.

    python3 tools/street-roles/street-gaps.py --osm FILE     # reads the held DataSF copies and an OpenStreetMap read; fetches nothing else
    python3 tools/street-roles/street-gaps.py --check        # re-check the written file against streets.json, no network

A block with no row in SFMTA's speed limits (DataSF 3t7b-gebn) was read as 25 mph, and one with no row in its parking census (9ivs-nf5y, 2008-2014)
as parked like the middle of its kind of street. Most of them do have a row, under the number the block had before the City split it: 15106101 was
made later than the table, 3155001 and 3155002 were 3155000.

SPEED, first that applies
  same block   every row of the same street under the block's old number, or its sister pieces' (the number without its last three digits), has one limit
  osm          OpenStreetMap's maxspeed on the way of the same name along the block (one-lane-blocks.py nearest()), where SFMTA has no row at all
  0 is the 25 mph default and 99 a freeway, read as 45, as street-roles.py speed_limits() does. Only limits other than 25 are listed.
PARKED, for a block with no census row, nor its other side
  same block   the spaces under the block's old number, where that row names the same street, over the length of the pieces it became
  freeway      SFMTA's speed table marks the block a freeway (99): no parking
  osm          OpenStreetMap says no parking on both sides
  as spaces for each 100 meters of street, both curbs, as lib/comfort.py walk_inputs() counts them. A block with none of these keeps the middle of its kind.

OUT  tools/street-roles/street-gaps.json: mph {cnn: [limit, source]} (lib/comfort.py load_speed_gaps()) and parked {cnn: [spaces, source]}
(tools/travel/block-grades.py parking()).
"""
import argparse, collections, json, pathlib, re, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import divided_streets, paths, sfdata  # noqa: E402
L = paths.load("one-lane-blocks.py")
U = L.U
OUT, STREETS = ROOT / "tools/street-roles/street-gaps.json", ROOT / "site/data/street-roles/streets.json"
M_PER_FT = 0.3048
MPH, PARKED = (20, 150), (40, 400)       # blocks listed; 2027-01-01 found 89 and 212
LIMITS = {15, 20, 25, 30, 35, 40, 45, 50, 55}


def cnn(v):
    return str(v or "").split(".")[0]


def limit(v):
    v = int(float(v or 0))
    return 25 if v == 0 else 45 if v == 99 else v


def rows_by(rows, field, street):
    """{CNN: [values]} and {CNN without its last three digits: {CNN: [values]}}, and {CNN: the names its rows give the street}."""
    one, family, names = collections.defaultdict(list), collections.defaultdict(dict), collections.defaultdict(set)
    for r in rows:
        one[cnn(r.get("cnn"))].append(float(r.get(field) or 0))
        names[cnn(r.get("cnn"))].add(U.norm(r.get(street) or ""))
    for c, v in one.items():
        family[c[:-3]][c] = v
    return one, family, names


def same_street(name, names):
    """Whether SFMTA's rows, whose names leave off the type of street and sometimes more (CONCOURSE), are for the block's street (MUSIC CONCOURSE DR). Craig Ln took 22nd St's number."""
    return bool(names) and all(n and " %s " % n in " %s " % name for n in names)


def no_parking(tags):
    side = lambda s: tags.get("parking:" + s) or tags.get("parking:lane:" + s)  # noqa: E731
    shut = {"no", "no_parking", "no_stopping", "none"}
    return side("both") in shut or (side("left") in shut and side("right") in shut)


def osm_tag(run, name, grid, runs, read):
    """(value, way) where at least NEED of the block's SPOTS give one value of read(tags), or None."""
    hits = collections.Counter()
    for w in L.nearest(run, name, grid, runs, "id"):
        v = read(w["tags"])
        if v is not None and not w["tags"].get("tunnel"):
            hits[v, w["id"]] += 1
    by = collections.Counter()
    for (v, _w), n in hits.items():
        by[v] += n
    if not by or max(by.values()) < L.NEED:
        return None
    v = max(by, key=by.get)
    return v, max((k for k in hits if k[0] == v), key=lambda k: (hits[k], -k[1]))[1]


def posted(tags):
    m = re.fullmatch(r"(\d+)(?: mph)?", tags.get("maxspeed", ""))
    return int(m[1]) if m and int(m[1]) in LIMITS else None


def build(S, speeds, spaces, osm):
    B, walk = S["blocks"], S["roles"].index("walk")
    grid, runs = L.ways(osm)
    lines = U.lines(S)
    sp, sp_family, sp_names = rows_by(speeds, "speedlimit", "street")
    pk, _pk_family, pk_names = rows_by(spaces, "prkg_sply", "st_name")
    feet = collections.Counter()
    for c, f in zip(B["cnn"], B["ft"]):
        feet[c[:-3]] += f
    mph, parked = {}, {}
    for i, c in enumerate(B["cnn"]):
        if B["role"][i] == walk:
            continue
        name = U.norm(B["name"][i])
        family = {k: v for k, v in sp_family.get(c[:-3], {}).items() if same_street(name, sp_names[k])}
        if c not in sp:
            had = {limit(x) for v in family.values() for x in v}
            if len(had) == 1:
                got = had.pop(), "SFMTA, block %s" % min(family, key=int)
            elif not had:
                got = osm_tag(lines[i], name, grid, runs, posted)
                got = got and (got[0], "OpenStreetMap way %d" % got[1])
            else:
                got = None
            if got and got[0] != 25:
                mph[c] = list(got)
        if c not in pk and not any(o in pk for o in divided_streets.other_sides(c)):
            old = c[:-3] + "000"
            if old in pk and same_street(name, pk_names[old]):
                parked[c] = [round(sum(pk[old]) * 100 / (feet[c[:-3]] * M_PER_FT), 1), "SFMTA, block %s" % old]
            elif 99 in {x for v in ([sp[c]] if c in sp else family.values()) for x in v}:
                parked[c] = [0, "a freeway in SFMTA's speed limits"]
            else:
                shut = osm_tag(lines[i], name, grid, runs, lambda t: no_parking(t) or None)
                if shut:
                    parked[c] = [0, "OpenStreetMap way %d" % shut[1]]
    return mph, parked


def checks(d, S):
    have = dict(zip(S["blocks"]["cnn"], S["blocks"]["mph"]))
    bad = ["%s isn't in streets.json" % c for k in ("mph", "parked") for c in d[k] if c not in have]
    for k, (lo, hi) in (("mph", MPH), ("parked", PARKED)):
        if not lo <= len(d[k]) <= hi:
            bad.append("%d blocks in %s, outside %d to %d" % (len(d[k]), k, lo, hi))
    bad += ["%s: a limit of %s" % (c, v) for c, (v, _w) in d["mph"].items() if v not in LIMITS]
    return bad + ["%s: %s spaces" % (c, v) for c, (v, _w) in d["parked"].items() if not 0 <= v <= 120]


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--osm", type=pathlib.Path)
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    S = json.loads(STREETS.read_text())
    if a.check:
        d = json.loads(OUT.read_text())
    else:
        osm, sp, pk = json.loads(a.osm.read_text()), sfdata.fetch("3t7b-gebn", floor=15000), sfdata.fetch("9ivs-nf5y")
        mph, parked = build(S, sp.rows, pk.rows, osm)
        order = lambda t: {c: t[c] for c in sorted(t, key=int)}  # noqa: E731
        d = {"about": "Speed limits (mph) and parking spaces for each 100 meters of street, both curbs (parked), for blocks SFMTA's tables have no row for, each with its source. "
                      "tools/street-roles/street-gaps.py", "source": "SFMTA speed limits, DataSF 3t7b-gebn; SFMTA on-street parking census, DataSF 9ivs-nf5y; "
                      "OpenStreetMap contributors via Overpass (ODbL)", "read": {"speed": sp.fetched_on.isoformat(), "parking": pk.fetched_on.isoformat(),
                                                                                  "osm": osm["osm3s"]["timestamp_osm_base"][:10]},
             "mph": order(mph), "parked": order(parked)}
    bad = checks(d, S)
    for b in bad:
        print("CHECK FAILED:", b, file=sys.stderr)
    if bad:
        sys.exit(1)
    if not a.check:
        text = json.dumps(d, indent=1, ensure_ascii=False)
        OUT.write_text(re.sub(r"\[\n\s+([^\n]+)\n\s+([^\n]+)\n\s+\]", r"[\1 \2]", text) + "\n")
    print("street gaps: %d speed limits, %d blocks' parking" % (len(d["mph"]), len(d["parked"])))


if __name__ == "__main__":
    main()
