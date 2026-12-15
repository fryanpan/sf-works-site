#!/usr/bin/env python3
"""Fetch through-traffic.py's SF-CHAMP inputs: SFCTA's highway network links, their weekday times and volumes by
period, and the model's zones, read in pages from api.sfcta.org, each table checked against the tracked manifest.

    python3 tools/street-safety/through-traffic-fetch-champ.py            # fetch what's missing (about 50 MB), check it
    python3 tools/street-safety/through-traffic-fetch-champ.py --check    # offline: every table present and unchanged
    python3 tools/street-safety/through-traffic-fetch-champ.py --refresh  # read every table again and check it

The API serves rows, not files, so the manifest pins each table's row count and the SHA-256 of its rows as JSON with
sorted keys and no spaces (lib/input_manifest.py sha256_rows), whatever spacing the local copy was written with.
Tables, queries and folders: lib/through_traffic_inputs.py (CHAMP_TABLES; a copy in the prototype's folder PROTO counts,
as through-traffic.py's fetch() reads it first). Pins: data/extract/through-traffic/inputs-manifest.json, section
sfcta-champ. The run is undated and hasn't changed since mid-2019 as far as anyone can tell, so a changed hash stops
the script with the old copy kept unless --accept. The blocks stage's own SF-CHAMP reads (hin-cut-through.py
champ_links()) fetch themselves.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import through_traffic_inputs as TI  # noqa: E402

if __name__ == "__main__":
    TI.fetch_main("sfcta-champ", __doc__)
