# tools/travel

Daily trips, mode share, access and full-map travel times, neighborhood travel, the walking comfort score's per-block inputs (walk-inputs.py), the Traffic Stress block map (residential-traffic-map.py), the Comfort Map (comfort-map.py: `--site` writes the public map, and without it a review copy goes to the gitignored scratch/embeds/comfort-map/), the OpenStreetMap walk and drive networks they route on, and a prototype Muni area dashboard (muni-area-dashboard.py, its indicators in lib/area_kpis.py for a scenario planner to reuse, written to scratch/embeds/muni-area-dashboard/, run by hand on the VM).

    python3 pipeline/transportation-update.py --only osm-walk-network,osm-drive-network,full-map,daily-trips-site,walk-inputs,residents-travel,city-survey-night,residential-traffic-map,sf-mode-share

The other scripts behind Part 1 of the white paper:

- `crossing-markings.py`: which crossings have a marked crosswalk, for the walking grades.
- `crossing-lanes.py`: the lanes crossed at each crosswalk, for the walking grades.
- `neighborhood-travel.py`: each census tract's residents and how they get around.
- `convenience-map.py`: the convenience map. `muni-actual-waits.py` adds Muni's real waits and crowding to its trips, and `convenience-map-rerun.py` runs every step on a cloud computer.
- `tests/`: the tests for these.

[`docs/part-1.md`](../../docs/part-1.md) says which section uses each, and [`docs/rerun.md`](../../docs/rerun.md) has the steps to rerun them.

The convenience map's route files go to the public site through `convenience-routes-pack.py`: it packs write_routes()' per-block files losslessly (about 15 KB each compressed), publishes them as one GitHub release asset, and writes `site/data/convenience-map/routes.json`, which the site build reads to unpack them beside the page (`site/scripts/convenience-routes.mjs`). Run it after each rebuild of the routes:

    python3 tools/travel/convenience-routes-pack.py --routes <scratch>/embeds/convenience-map/routes --publish
