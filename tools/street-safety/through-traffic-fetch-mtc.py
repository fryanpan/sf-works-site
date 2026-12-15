#!/usr/bin/env python3
"""Fetch through-traffic.py's MTC inputs: Travel Model 1.6's 2023 run (2023_TM161_IPA_35) trip tables, land use and
zone polygons, from MTC's public Box folder and ArcGIS layer, each checked against the tracked manifest.

    python3 tools/street-safety/through-traffic-fetch-mtc.py            # fetch what's missing (about 345 MB), check it
    python3 tools/street-safety/through-traffic-fetch-mtc.py --check    # offline: every file present and unchanged
    python3 tools/street-safety/through-traffic-fetch-mtc.py --refresh  # download every file again and check it

Files, URLs and the local folder: lib/through_traffic_inputs.py (MTC_FILES, MTC). Pins: data/extract/through-traffic/
inputs-manifest.json, section mtc-tm16-2023. The run is fixed (Box shows its folder last changed 2026-06-15), so a
changed hash means MTC replaced a file: the old copy stays and the script stops unless --accept.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import through_traffic_inputs as TI  # noqa: E402

if __name__ == "__main__":
    TI.fetch_main("mtc-tm16-2023", __doc__)
