#!/usr/bin/env python3
"""Which of the 41 analysis neighborhoods holds each everyday neighborhood name, for the area search on the maps.

    curl -L 'https://data.sfgov.org/resource/gfpk-269f.geojson?$limit=500' -o <file>
    python3 tools/neighborhoods/area-names.py <file>        # needs shapely; writes site/src/area-names.json

The names and their edges are the City's SF Find Neighborhoods (DataSF gfpk-269f, 117 neighborhoods, drawn in 2006). A
name goes to each analysis neighborhood that holds at least a fifth of its land: "whole" where that's 90% or more, and
"part" where the name is split. A name that is a whole analysis neighborhood's own name stays with that one. CORNERS
adds names SF Find doesn't have, each drawn between the street corners listed (our choice of corners), POINTS adds places
with no corners, and SAME adds short forms of an analysis neighborhood's own name. Each pair keeps a point inside both, which site/tests/area-names-test.mjs checks.
"""
import json
import sys
from pathlib import Path

from shapely.geometry import Point, Polygon, shape
from shapely.ops import unary_union

ROOT = Path(__file__).resolve().parents[2]
LEAST, WHOLE = 0.2, 0.9
# corner by corner, each "a street & a street", as streets.json spells them
CORNERS = {
    "Central Sunset": ["19TH AVE & LINCOLN WAY", "36TH AVE & LINCOLN WAY", "36TH AVE & ORTEGA ST", "19TH AVE & ORTEGA ST"],
    "Outer Parkside": ["30TH AVE & QUINTARA ST", "46TH AVE & QUINTARA ST", "46TH AVE & WAWONA ST", "30TH AVE & WAWONA ST"],
    "Central Richmond": ["19TH AVE & FULTON ST", "32ND AVE & FULTON ST", "32ND AVE & CALIFORNIA ST", "19TH AVE & CALIFORNIA ST"],
    "NoPa": ["MASONIC AVE & FELL ST", "MASONIC AVE & TURK BLVD", "DIVISADERO ST & TURK ST", "DIVISADERO ST & FELL ST"],
    "East Cut": ["02ND ST & MISSION ST", "STEUART ST & MISSION ST", "SPEAR ST & HARRISON ST", "02ND ST & HARRISON ST"],
    "Union Square": ["GEARY ST & POWELL ST", "POST ST & POWELL ST", "POST ST & STOCKTON ST", "GEARY ST & STOCKTON ST"],
    "Jackson Square": ["MONTGOMERY ST & WASHINGTON ST", "MONTGOMERY ST & PACIFIC AVE", "SANSOME ST & PACIFIC AVE", "SANSOME ST & WASHINGTON ST"],
    "Yerba Buena": ["03RD ST & MISSION ST", "05TH ST & MISSION ST", "05TH ST & FOLSOM ST", "03RD ST & FOLSOM ST"],
    "Little Saigon": ["LARKIN ST & EDDY ST", "HYDE ST & EDDY ST", "HYDE ST & OFARRELL ST", "LARKIN ST & OFARRELL ST"],
    "Little Italy": ["COLUMBUS AVE & BROADWAY", "COLUMBUS AVE & FILBERT ST", "GRANT AVE & FILBERT ST", "GRANT AVE & BROADWAY"],
    "The Fillmore": ["STEINER ST & MCALLISTER ST", "WEBSTER ST & MCALLISTER ST", "WEBSTER ST & GEARY BLVD", "STEINER ST & GEARY BLVD"],
    "Laurel Village": ["SPRUCE ST & CALIFORNIA ST", "LAUREL ST & CALIFORNIA ST", "LAUREL ST & SACRAMENTO ST", "SPRUCE ST & SACRAMENTO ST"],
    "Dolores Park": ["DOLORES ST & 18TH ST", "CHURCH ST & 18TH ST", "CHURCH ST & 20TH ST", "DOLORES ST & 20TH ST"],
    "Lakeside": ["19TH AVE & OCEAN AVE", "JUNIPERO SERRA BLVD & OCEAN AVE", "JUNIPERO SERRA BLVD & HOLLOWAY AVE", "19TH AVE & HOLLOWAY AVE"],
}
# places with no corners to go by: a point in each
POINTS = {"Lake Merced": (-122.4930, 37.7210), "SF State": (-122.4795, 37.7235), "Fort Mason": (-122.4300, 37.8055), "Aquatic Park": (-122.4235, 37.8062), "Lands End": (-122.5050, 37.7855)}
SAME = {
    "SoMa": "South of Market", "FiDi": "Financial District/South Beach", "The Haight": "Haight Ashbury", "Upper Haight": "Haight Ashbury",
    "Viz Valley": "Visitacion Valley", "Vis Valley": "Visitacion Valley", "Pac Heights": "Pacific Heights", "Sea Cliff": "Seacliff", "Japan Town": "Japantown",
    "OMI": "Oceanview/Merced/Ingleside", "Ocean View": "Oceanview/Merced/Ingleside",
}
# SF Find's own spelling, where people write it another way or it holds two names
RENAME = {
    "Aquatic Park / Ft. Mason": [], "Presidio National Park": [], "Downtown / Union Square": ["Downtown"],
    "Laurel Heights / Jordan Park": ["Laurel Heights", "Jordan Park"], "Lincoln Park / Ft. Miley": ["Fort Miley"],
    "Candlestick Point SRA": ["Candlestick Point"], "Fishermans Wharf": ["Fisherman's Wharf"], "Showplace Square": ["Showplace Square", "Design District"],
    "Lower Nob Hill": ["Lower Nob Hill", "Tendernob"], "Lower Pacific Heights": ["Lower Pacific Heights", "Lower Pac Heights"],
    "St. Francis Wood": ["St. Francis Wood"], "St. Marys Park": ["St. Mary's Park"],
}


def meet():
    """(street, street) -> [lng, lat] where they meet, from the Street Roles map's blocks: a block runs between nodes a and b."""
    d = json.loads((ROOT / "site/data/street-roles/streets.json").read_text())
    b, at, on, k, x, y = d["blocks"], {}, {}, 0, 0, 0   # each point is a step from the one before, from block to block too
    for i, n in enumerate(d["lines"]["n"]):
        step = d["lines"]["d"][k:k + 2 * n]
        k += 2 * n
        for j in range(n):
            x, y = x + step[2 * j], y + step[2 * j + 1]
            if j in (0, n - 1):
                node = b["b" if j else "a"][i]
                at[node] = (x / 1e5, y / 1e5)
                on.setdefault(b["name"][i], set()).add(node)

    def corner(pair):
        one, two = pair.split(" & ")
        both = sorted(on[one] & on[two])
        assert both, f"{pair} don't meet"
        return tuple(sum(at[n][j] for n in both) / len(both) for j in (0, 1))
    return corner


def main():
    hoods = {f["properties"]["nhood"]: shape(f["geometry"]).buffer(0)
             for f in json.loads((ROOT / "data/extract/neighborhoods/analysis-neighborhoods.geojson").read_text())["features"]}
    land = unary_union(list(hoods.values()))
    drawn = {}
    found = json.loads(Path(sys.argv[1]).read_text())["features"]
    assert len(found) == 117, f"SF Find has 117 neighborhoods, this file {len(found)}"
    for f in found:
        name = f["properties"]["name"]
        for n in RENAME.get(name, [name]):
            drawn[n] = shape(f["geometry"]).buffer(0)
    corner = meet()
    drawn.update({n: Polygon([corner(c) for c in at]).buffer(0) for n, at in CORNERS.items()})
    drawn.update({n: Point(p).buffer(0.0008) for n, p in POINTS.items()})   # about 250 feet around it
    out = {}
    for name, g in drawn.items():
        if name in hoods:
            continue
        g = g.intersection(land)
        assert g.area, f"{name}: outside every area"
        for hood, h in hoods.items():
            part = g.intersection(h)
            share = part.area / g.area
            if share >= LEAST:
                p = part.representative_point()
                out.setdefault(name, {})[hood] = {"share": round(share, 2), "how": "whole" if share >= WHOLE else "part", "at": [round(p.x, 5), round(p.y, 5)]}
        assert name in out, f"{name}: no area holds a fifth of it"
    for name, hood in SAME.items():
        p = hoods[hood].representative_point()
        out[name] = {hood: {"share": 1, "how": "same", "at": [round(p.x, 5), round(p.y, 5)]}}
    lines = ",\n".join(f" {json.dumps(n)}: {json.dumps(dict(sorted(v.items())))}" for n, v in sorted(out.items()))
    (ROOT / "site/src/area-names.json").write_text("{\n" + lines + "\n}\n")
    for n in sorted([*CORNERS, *POINTS]):
        print(n, {k: v["share"] for k, v in out[n].items()})
    print(len(out), "names")


if __name__ == "__main__":
    main()
