# tools/street-safety

The High Injury Network, the injury map, speed cameras, and the Street Safety map with its traffic layers: through traffic, where traffic comes from, mode share by place and residents' Telraam counts.

The scripts behind Part 1 of the white paper ([`docs/part-1.md`](../../docs/part-1.md) lists the data they write):

- `hin-cut-through.py` and `block-volume-model.py`: rush-hour cars on each block, counted or modeled. The comfort scores use them too.
- `side-street-traffic.py`: the rush-hour traffic map.
- `street-safety-crashes.py`: reads the crash records. `street-safety-map.py` and `hin-people-map.py` build the injury map from them, and `street-safety-cards.py` each crash's card.
- `program-coverage.py`, with `speed-camera-distance-bands.py`: the programs table in Part 1.8.

    python3 pipeline/transportation-update.py --only telraam,sfpd-crime,street-safety-cards,injury-map,injury-severe-why,hin-areas,through-traffic,where-traffic-comes-from,where-traffic-modes,street-safety-map
    python3 tools/street-safety/telraam-gates-test.py
    python3 lib/tests/test_hin_areas.py          # the area-based HIN reaches 70% per district, in one piece

Part 1.8's programs table:

    python3 tools/street-safety/program-coverage.py --check         # needs numpy and DataSF reads (data/extract/program-coverage/inputs-manifest.json)
    python3 tools/street-safety/tests/test_program_coverage.py

The white paper's front page trend chart:

    python3 tools/street-safety/intro-trends-embed.py               # from data/extract/enforcement/ (manifest.json there)
    python3 tools/street-safety/parse-tvr.py                        # SFPD's reports into tvr-monthly.json; download them first, they aren't in this repo
    python3 tools/street-safety/tests/test_intro_trends.py
