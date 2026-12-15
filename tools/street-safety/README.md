# tools/street-safety

The High Injury Network, the injury map, speed cameras, and the Street Safety map with its traffic layers: through traffic, where traffic comes from, mode share by place and residents' Telraam counts.

    python3 pipeline/transportation-update.py --only telraam,sfpd-crime,street-safety-cards,injury-map,injury-severe-why,hin-areas,through-traffic,where-traffic-comes-from,where-traffic-modes,street-safety-map
    python3 tools/street-safety/telraam-gates-test.py
    python3 lib/tests/test_hin_areas.py          # the area-based HIN reaches 70% per district, in one piece

Through traffic's raw inputs (MTC's 2023 model run, LODES 2024, SF-CHAMP's network) are public downloads too big to track. Each has a fetch script that checks the files against [`inputs-manifest.json`](../../data/extract/through-traffic/inputs-manifest.json); `--check` runs offline:

    python3 tools/street-safety/through-traffic-fetch-mtc.py
    python3 tools/street-safety/through-traffic-fetch-lodes.py
    python3 tools/street-safety/through-traffic-fetch-champ.py
    python3 tools/street-safety/tests/test_through_traffic_inputs.py
