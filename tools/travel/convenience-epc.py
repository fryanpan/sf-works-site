#!/usr/bin/env python3
"""The convenience map's "MTC Equity Priority Communities" region: San Francisco's 2020 census tracts in MTC's Plan Bay
Area 2050+ Equity Priority Communities, both vintages MTC consolidates, written to data/extract/access/epc-pba2050plus.json
and to the region's tract list in tools/travel/convenience-map-core.js (REGIONS, id "epc").

MTC's description of its ACS 2018-2022 layer: "The Plan Bay Area 2050+ Equity Priority Communities incorporate EPCs
identified with 2014-2018 ACS data, as well as EPCs identified with 2018-2022 ACS data into a single consolidated map
... The 2014-2018 vintage EPCs are not part of this data set." MTC's own web map (arcgis.com item 9a3f4786038d487a889465306c69c4e7)
loads both layers:
  ACS 2018-2022, on 2020 tracts: draft_equity_priority_communities_pba2050plus_acs2022a, epc_2050p = 1
  ACS 2014-2018, on 2010 tracts: communities_of_concern_2020_acs2018, epc_2050 = 1
A 2018-2022 tract is in as it stands. A 2014-2018 tract is on 2010 geography, so each populated 2020 block's interior
point (data/extract/census-blocks/2020.json, DataSF p2fw-hsrv) is placed in its polygons, and a 2020 tract is in when
most of its residents' blocks fall inside (a sliver at a moved boundary doesn't bring a tract in).

    ~/.venvs/sf-works-geo/bin/python tools/travel/convenience-epc.py [--write-core]
"""
import datetime
import json
import pathlib
import re
import sys
import urllib.parse
import urllib.request

from shapely.geometry import Point, shape
from shapely.strtree import STRtree

ROOT = pathlib.Path(__file__).resolve().parents[2]
BASE = "https://services3.arcgis.com/i2dkYWmb4wHvYPda/arcgis/rest/services/"
L2022 = BASE + "draft_equity_priority_communities_pba2050plus_acs2022a/FeatureServer/0"
L2018 = BASE + "communities_of_concern_2020_acs2018/FeatureServer/0"
WEBMAP = "https://www.arcgis.com/home/item.html?id=9a3f4786038d487a889465306c69c4e7"
OUT = ROOT / "data/extract/access/epc-pba2050plus.json"
CORE = ROOT / "tools/travel/convenience-map-core.js"


def query(layer, where, geometry):
    q = {"where": where, "outFields": "*", "returnGeometry": "true" if geometry else "false", "outSR": "4326", "f": "geojson"}
    with urllib.request.urlopen(layer + "/query?" + urllib.parse.urlencode(q), timeout=120) as r:
        return json.load(r)["features"]


def check(ok, msg):
    if not ok:
        sys.exit("CHECK FAILED: " + msg)


def main():
    new = query(L2022, "county_fip='075' AND epc_2050p=1", False)
    t2022 = sorted({str(f["properties"]["tract_geoid"])[-6:]
                    for f in new})
    old = query(L2018, "county_fip='075' AND epc_2050=1", True)
    check(len(t2022) >= 50 and len(old) >= 40, "MTC's layers returned %d and %d SF tracts" % (len(t2022), len(old)))
    polys = [shape(f["geometry"]) for f in old]
    tree = STRtree(polys)
    blocks = [b for b in json.loads((ROOT / "data/extract/census-blocks/2020.json").read_text())["records"] if b["pop"] > 0]
    tot, inside = {}, {}
    for b in blocks:
        t = b["geoid"][5:11]
        tot[t] = tot.get(t, 0) + b["pop"]
        pt = Point(b["lon"], b["lat"])
        if any(polys[i].contains(pt) for i in tree.query(pt)):
            inside[t] = inside.get(t, 0) + b["pop"]
    t2018 = sorted(t for t, n in inside.items() if n * 2 > tot[t])
    tracts = sorted(set(t2022) | set(t2018))
    residents = sum(tot.get(t, 0) for t in tracts)
    out = {
        "fetched_on": datetime.date.today().isoformat(),
        "source": "MTC Plan Bay Area 2050+ Equity Priority Communities, the ACS 2018-2022 and ACS 2014-2018 vintages "
                  "consolidated as MTC's web map shows them",
        "layers": {"acs2018_2022": L2022, "acs2014_2018": L2018, "web_map": WEBMAP},
        "rule": "every SF tract with epc_2050p = 1 in the 2018-2022 layer; and every 2020 tract most of whose residents' "
                "blocks (interior points) fall in a 2014-2018 polygon with epc_2050 = 1",
        "tracts_acs2022": t2022, "tracts_acs2018_only": sorted(set(t2018) - set(t2022)),
        "tracts": tracts, "residents_2020": residents,
    }
    OUT.write_text(json.dumps(out, indent=1) + "\n")
    print("%d tracts (%d from 2018-22, %d more from 2014-18), %s residents" % (
        len(tracts), len(t2022), len(out["tracts_acs2018_only"]), "{:,}".format(residents)))
    if "--write-core" in sys.argv:
        s = CORE.read_text()
        pat = re.compile(r'(\{"id":"epc","name":"MTC Equity Priority Communities","t":")[0-9 ]*(")')
        check(len(pat.findall(s)) == 1, "the core's epc region")
        CORE.write_text(pat.sub(lambda m: m.group(1) + " ".join(tracts) + m.group(2), s))
        print("wrote", CORE.relative_to(ROOT))


if __name__ == "__main__":
    main()
