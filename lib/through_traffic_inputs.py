"""Where tools/street-safety/through-traffic.py's raw inputs live, where each comes from, and the manifest that pins them.

Three public sources, each too big to track, each with its own fetch script:

  MTC Travel Model 1.6, run 2023_TM161_IPA_35   tools/street-safety/through-traffic-fetch-mtc.py    -> MTC
  LEHD LODES 8, California, 2024                tools/street-safety/through-traffic-fetch-lodes.py  -> LODES
  SFCTA SF-CHAMP network (api.sfcta.org)        tools/street-safety/through-traffic-fetch-champ.py  -> RUNS (or PROTO)

MANIFEST (tracked) records each file's URL, read date, size and SHA-256 (for the API tables, the row count and the
rows' SHA-256), so a fresh clone fetches the same bytes and the fetch proves they are the same. through-traffic.py's
prep stage checks the local copies against it before it reads them.

The local copies sit in the gitignored scratch/ folder: a worktree reads the main checkout's scratch.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import subprocess
from pathlib import Path

ROOT = Path(paths.ROOT)
SCR = ROOT / "scratch"
if not (SCR / "runs/trip-flows").exists():
    # A worktree reads the main checkout's scratch; on the VM (no repo) route takes every path as an argument.
    _git = subprocess.run(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], cwd=ROOT, capture_output=True, text=True)
    if _git.returncode == 0:
        SCR = Path(_git.stdout.strip()).parent / "scratch"
RUNS = SCR / "runs/through-traffic"
PROTO = SCR / "runs/network-flows-2026-11-19"   # the prototype's cached SF-CHAMP tables, same queries
LODES = SCR / "runs/trip-flows/raw"
MTC = RUNS / "mtc-2023"   # MTC Travel Model 1.6, 2023 run 2023_TM161_IPA_35 (Box, PBA50plus-travelModelData)
API = "https://api.sfcta.org/api/"
MANIFEST = ROOT / "data/extract/through-traffic/inputs-manifest.json"

# MTC's public Box folder PBA50plus-travelModelData, folder "TM 1.6 Data" / 2023_TM161_IPA_35, no login
# (https://mtcdrive.app.box.com/v/PBA50plus-travelModelData/folder/331817075309); each file by its Box id. The zone
# polygons are MTC's ArcGIS layer transportation_analysis_zones_1454, queried whole as GeoJSON.
BOX = "https://mtcdrive.app.box.com/index.php?rm=box_download_shared_file&vanity_name=PBA50plus-travelModelData&file_id=f_%s"
TAZ1454 = ("https://services3.arcgis.com/i2dkYWmb4wHvYPda/ArcGIS/rest/services/transportation_analysis_zones_1454/"
           "FeatureServer/0/query?where=1%3D1&outFields=*&outSR=4326&f=geojson")
MTC_FILES = {
    "indivTripData.zip": BOX % "1929449639475",   # one row per person trip (332 MB)
    "jointTripData.zip": BOX % "1929449317590",   # one row per trip by a household party travelling together
    "tazData.csv": BOX % "1929439590229",         # the run's land use by zone, with each zone's superdistrict
    "Readme.txt": BOX % "1929422398842",          # the folder's file list, each linked to its data dictionary
    "taz1454.geojson": TAZ1454,                   # MTC's 1,454 zones
}

# LEHD Origin-Destination Employment Statistics, version 8: California's main OD file for primary jobs (JT01), 2024,
# and the state's block crosswalk (each 2020 block's point and county).
LODES_FILES = {
    "ca_od_main_JT01_2024.csv.gz": "https://lehd.ces.census.gov/data/lodes/LODES8/ca/od/ca_od_main_JT01_2024.csv.gz",
    "ca_xwalk.csv.gz": "https://lehd.ces.census.gov/data/lodes/LODES8/ca/ca_xwalk.csv.gz",
}

# SF-CHAMP's network on SFCTA's PostgREST API, read in pages of CHAMP_PAGE as through-traffic.py's fetch() reads them:
# file -> (table, select, order).
CHAMP_TABLES = {
    "links.json": ("hwynet_links", "a,b,ft,streetname,geometry", "a,b"),
    "weekday.json": ("hwynet_weekday", "a,b,time_period,time_1,v_1", "a,b,time_period"),
    "taz.json": ("taz_boundaries", "taz,county,nhood,geometry", "taz"),
}
CHAMP_PAGE = 50000


def champ_url(table, select, order, page=CHAMP_PAGE, offset=0):
    return f"{API}{table}?select={select}&order={order}&limit={page}&offset={offset}"


def champ_dir(name):
    """The folder holding a SF-CHAMP table's local copy, as through-traffic.py's fetch() looks: RUNS, then PROTO; RUNS
    for a table neither holds."""
    return next((d for d in (RUNS, PROTO) if (d / name).exists()), RUNS)


SOURCES = {
    "mtc-tm16-2023": ("MTC Travel Model 1.6, run 2023_TM161_IPA_35: trip tables, land use and zones", MTC_FILES),
    "lodes8-ca-2024": ("LEHD LODES 8, California: 2024 main OD file for primary jobs and the block crosswalk", LODES_FILES),
    "sfcta-champ": ("SFCTA SF-CHAMP highway network on api.sfcta.org (an undated run of mid-2019 or earlier)",
                    {k: champ_url(*v) for k, v in CHAMP_TABLES.items()}),
}


def source_dir(source, name):
    return {"mtc-tm16-2023": lambda n: MTC, "lodes8-ca-2024": lambda n: LODES, "sfcta-champ": champ_dir}[source](name)


def check_local(sources=SOURCES, manifest=MANIFEST):
    """Offline: every input the manifest pins is present locally with its pinned hash, and every input in SOURCES is
    pinned. Returns a list of problems, empty when all is well."""
    from lib import input_manifest as IM
    bad = []
    for src in sources:
        m = IM.Manifest(manifest, src)
        listed = {e["path"] for e in m.sec["files"]}
        bad += ["%s: %s isn't in %s (run its fetch script)" % (src, n, manifest) for n in sorted(set(SOURCES[src][1]) - listed)]
        for e in m.sec["files"]:
            bad += m.check_files(source_dir(src, e["path"]), only=e["path"])
    return bad


def champ_rows(name, timeout=300):
    """A SF-CHAMP table read whole from the API, page by page, as through-traffic.py's fetch() reads it."""
    import json
    import urllib.request
    table, select, order = CHAMP_TABLES[name]
    rows = []
    while True:
        req = urllib.request.Request(champ_url(table, select, order, offset=len(rows)), headers={"User-Agent": "curl/8"})
        chunk = json.load(urllib.request.urlopen(req, timeout=timeout))
        rows += chunk
        if len(chunk) < CHAMP_PAGE:
            return rows


def fetch_main(source, doc):
    """The command line every fetch script shares: fetch what's missing and check it against the manifest (--refresh
    fetches every file again, --accept takes changed bytes and records them, --check reads nothing from the network)."""
    import argparse
    from lib import input_manifest as IM
    ap = argparse.ArgumentParser(description=doc.split("\n")[0])
    ap.add_argument("--check", action="store_true", help="offline: every file present and matching the manifest")
    ap.add_argument("--refresh", action="store_true", help="download every file again and check it")
    ap.add_argument("--accept", action="store_true", help="take a changed file and record its new hash")
    a = ap.parse_args()
    if a.check:
        bad = check_local([source])
        for b in bad:
            print("FAIL " + b, file=sys.stderr)
        print("%s: %s" % (source, "%d problem(s)" % len(bad) if bad else "every file matches %s" % MANIFEST.relative_to(ROOT)))
        sys.exit(1 if bad else 0)
    about, files = SOURCES[source]
    m = IM.Manifest(MANIFEST, source, about=about)
    try:
        for name, url in files.items():
            d = source_dir(source, name)
            if source == "sfcta-champ":
                st = m.fetch_rows(name, url, lambda: champ_rows(name), d, refresh=a.refresh, accept=a.accept)
            else:
                st = m.fetch_file(name, url, d, refresh=a.refresh, accept=a.accept)
            print("%-28s %s (%s)" % (name, st, d))
    except IM.Mismatch as e:
        sys.exit("CHECK FAILED: %s" % e)
    m.save()
