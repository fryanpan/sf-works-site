# tools/street-safety

The High Injury Network, the injury map, speed cameras, and the Street Safety map with its traffic layers: through traffic, where traffic comes from, mode share by place and residents' Telraam counts.

    python3 pipeline/transportation-update.py --only telraam,sfpd-crime,street-safety-cards,injury-map,injury-severe-why,hin-areas,through-traffic,where-traffic-comes-from,where-traffic-modes,street-safety-map
    python3 tools/street-safety/telraam-gates-test.py
    python3 lib/tests/test_hin_areas.py          # the area-based HIN reaches 70% per district, in one piece

The white paper's front page trend chart and Part 1.8's programs table:

    python3 tools/street-safety/intro-trends-embed.py               # front page chart, from data/extract/enforcement/ (manifest.json there)
    python3 tools/street-safety/parse-tvr.py                        # SFPD's monthly reports, as text, into tvr-monthly.json
    python3 tools/street-safety/program-coverage.py --check         # the programs table; needs numpy and DataSF reads (data/extract/program-coverage/inputs-manifest.json)
    python3 tools/street-safety/tests/test_intro_trends.py
    python3 tools/street-safety/tests/test_program_coverage.py
