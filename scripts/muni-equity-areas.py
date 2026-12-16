"""Write site/data/muni-equity-areas.json: which rider-map areas are on an equity list, for the Muni dashboard's
"Equity Priority only" filter (Bryan, 2026-12-15).

    python3 scripts/muni-equity-areas.py [--cache path/to/epc-tracts-geom.json]

Two lists:
  - MTC Equity Priority Communities, Plan Bay Area 2050+ (ACS 2018-2022), published by MTC on 2020 census tracts, so
    each of the dashboard's 241 tracts (site/data/neighborhood-travel.json geoid) reads its own epc_2050p flag with no
    crosswalk. Read from the cached layer (data/socrata-cache/epc-tracts-geom.json, written by
    scripts/speed-camera-epc.py; scripts/access-inputs.py fetches the same layer) or fetched from MTC's FeatureServer when no cache is given or found.
  - SFMTA's nine Muni Service Equity Strategy neighborhoods (FY 26-27 & FY 27-28 update, report printed p. 12),
    matched to the Analysis Neighborhoods the dashboard draws. See HOODS below.
Output is sorted and carries no run stamp, so a rerun with the same inputs changes nothing.
"""
import argparse, json, os, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EPC = ("https://services3.arcgis.com/i2dkYWmb4wHvYPda/arcgis/rest/services/"
       "draft_equity_priority_communities_pba2050plus_acs2022a/FeatureServer/0/query")
OUT = os.path.join(ROOT, "site", "data", "muni-equity-areas.json")
READ = "2026-12-15"

# SFMTA, Muni Service Equity Strategy Update FY 26-27 & FY 27-28 (MTA Board, 2026-04-07, item 10.5;
# data/archive/sfmta-muni-service-equity-strategy-fy27-28/report.txt). Printed p. 12 lists "The current neighborhoods
# and routes identified by the Muni Equity Strategy": Bayview, Chinatown, Excelsior/Outer Mission, Inner Mission,
# Oceanview/Ingleside, Tenderloin/SoMa, Treasure Island, Visitacion Valley, Western Addition (and Citywide
# Accessibility routes, which are not an area). The report draws each as a set of census tracts of its own ("Equity
# neighborhood census tract centroids | SFMTA", Appendix B data sources, printed p. 50) and shows them only as a map
# (Figure 3); the tract list is not published. So each is matched by name to the Planning Department Analysis
# Neighborhood(s) the dashboard draws. [inference - ours] The edges will not match SFMTA's tract sets exactly
# (e.g. whether SFMTA's Western Addition takes in Japantown is not stated).
HOODS = {
    "Bayview": ["Bayview Hunters Point"],
    "Chinatown": ["Chinatown"],
    "Excelsior/Outer Mission": ["Excelsior", "Outer Mission"],
    "Inner Mission": ["Mission"],
    "Oceanview/Ingleside": ["Oceanview/Merced/Ingleside"],
    "Tenderloin/SoMa": ["South of Market", "Tenderloin"],
    "Treasure Island": ["Treasure Island"],
    "Visitacion Valley": ["Visitacion Valley"],
    "Western Addition": ["Western Addition"],
}


def epc_flags(cache):
    if cache and os.path.exists(cache):
        feats = json.load(open(cache))["features"]
    else:
        q = {"where": "tract_geoid LIKE '06075%'", "outFields": "tract_geoid,epc_2050p", "returnGeometry": "false",
             "f": "json", "resultRecordCount": 2000}
        with urllib.request.urlopen(EPC + "?" + urllib.parse.urlencode(q), timeout=120) as r:
            feats = json.load(r)["features"]
    return {f["attributes"]["tract_geoid"]: int(f["attributes"]["epc_2050p"] or 0) == 1 for f in feats}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=os.path.join(ROOT, "data", "socrata-cache", "epc-tracts-geom.json"))
    a = ap.parse_args()
    ours = json.load(open(os.path.join(ROOT, "site", "data", "neighborhood-travel.json")))["geoid"]
    flags = epc_flags(a.cache)
    missing = [g for g in ours if g not in flags]
    assert not missing, f"tracts with no EPC flag: {missing}"
    hoods = {h["name"] for h in json.load(open(os.path.join(ROOT, "site", "data", "muni-crowded-commutes.json")))["hoods"]}
    bad = [n for ns in HOODS.values() for n in ns if n not in hoods]
    assert not bad, f"not an Analysis Neighborhood on the dashboard: {bad}"
    out = {
        "mtc_epc": {
            "source": "MTC Equity Priority Communities, Plan Bay Area 2050 Plus (ACS 2018-2022), on 2020 census tracts",
            "url": EPC.rsplit("/query", 1)[0],
            "item": "https://www.arcgis.com/home/item.html?id=1ae2ccc15b4a4fe9a6d0cd84ae47f2a5",
            "read": READ,
            "rule": "A tract is on the list when MTC's own epc_2050p flag is 1. MTC publishes the list on 2020 tracts, "
                    "so each of the dashboard's 2020 tracts reads its own flag; no 2010-to-2020 crosswalk.",
            "tracts": {g: flags[g] for g in sorted(ours)},
        },
        "sfmta_equity": {
            "source": "SFMTA, Muni Service Equity Strategy Update FY 26-27 & FY 27-28, MTA Board 2026-04-07 item 10.5, "
                      "printed p. 12",
            "url": "https://www.sfmta.com/media/44786/download?inline",
            "read": READ,
            "rule": "SFMTA's nine equity neighborhoods matched by name to Planning Department Analysis Neighborhoods. "
                    "SFMTA draws each as its own set of census tracts, which it does not publish, so edges are approximate.",
            "neighborhoods": {k: HOODS[k] for k in sorted(HOODS)},
            "hoods": sorted({n for ns in HOODS.values() for n in ns}),
        },
    }
    with open(OUT, "w") as f:
        json.dump(out, f, indent=1, sort_keys=False)
        f.write("\n")
    print(f"wrote {OUT}: {sum(out['mtc_epc']['tracts'].values())} of {len(ours)} tracts EPC, "
          f"{len(out['sfmta_equity']['hoods'])} Analysis Neighborhoods SFMTA equity")


if __name__ == "__main__":
    main()
