"""Main streets the Street Roles map makes local: the blocks of site/data/street-roles/streets.json whose role is
"local" (blocks.role, an index into roles) although the city's street classification calls them a main street
(blocks.cls 2, 3 or 4: major, arterial or collector). Almost all are the map's "par" rule, a main street with a busier
parallel through street within a block. A local-access-only main street keeps every address reachable by car and
takes through trips off the block (diverters, turn rules, through bans at the block ends), the treatment of the
analysis/crash-profiles fix local-access-main-streets.

    blocks(streets, area)    the block indexes, for area None (citywide) or a district name ("District 3")
    districts(streets)       each block's supervisor district, by its drawn line's middle point
    parallel(streets, idx, dist)   the through blocks of the parallel streets those blocks' through traffic moves to

Standard library only; lib/pip.py tests the points."""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STREETS = os.path.join(ROOT, "site", "data", "street-roles", "streets.json")
DISTRICTS = os.path.join(ROOT, "site", "data", "supervisor-districts.json")
MAIN_CLASSES = (2, 3, 4)
DEFAULT_AREA = "District 3"   # Financial District, Union Square, Chinatown, North Beach: downtown's core


def load():
    return json.load(open(STREETS, encoding="utf-8"))


def districts(streets):
    """Each block's supervisor district ("District 1" to "District 11"), by the middle point of its drawn line
    (streets.json lines, offsets in 1e-5 degrees) in DataSF cqbw-m5m3's 2022 lines (site/data/supervisor-districts.json);
    None where the point falls in no district or in two."""
    import pip
    S = json.load(open(DISTRICTS, encoding="utf-8"))
    idx = pip.PolygonIndex([("District %d" % int(x["district"]), x["coords"]) for x in S["districts"]])
    L = streets["lines"]
    out, k, cx, cy = [], 0, 0, 0
    for n_ in L["n"]:
        pts = []
        for _ in range(n_):
            cx += L["d"][k]
            cy += L["d"][k + 1]
            k += 2
            pts.append((cx / 1e5, cy / 1e5))
        a, b = pts[(len(pts) - 1) // 2], pts[len(pts) // 2]
        hit = idx.at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        out.append(hit[0] if len(hit) == 1 else None)
    if len(out) != len(streets["blocks"]["cnn"]):
        raise SystemExit("local_mains.py: streets.json has %d lines for %d blocks" % (len(out), len(streets["blocks"]["cnn"])))
    return out


def parallel(streets, idx, dist):
    """Indexes of the through-role blocks of the parallel through streets the map names for the blocks in idx
    (streets.json parallel.demoted: street -> [feet, parallel street]), in the same districts: where the through
    drivers a local-access street turns away go."""
    B = streets["blocks"]
    through = streets["roles"].index("through")
    want = set()
    for i in idx:
        p = streets["parallel"]["demoted"].get(B["name"][i])
        if p:
            want.add((p[1], dist[i]))
    return [j for j in range(len(B["cnn"])) if B["role"][j] == through and (B["name"][j], dist[j]) in want]


def blocks(streets, area=DEFAULT_AREA, dist=None):
    """Indexes of the local-role main-street blocks, in one district (area) or citywide (area None)."""
    B = streets["blocks"]
    local = streets["roles"].index("local")
    if area is not None and dist is None:
        dist = districts(streets)
    return [i for i in range(len(B["cnn"])) if B["role"][i] == local and B["cls"][i] in MAIN_CLASSES
            and (area is None or dist[i] == area)]
