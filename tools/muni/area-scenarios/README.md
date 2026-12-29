# tools/muni/area-scenarios

Muni Planner by Budget (`/transportation/muni/area-planner`): how many more San Francisco commuters get a safe, convenient trip by Muni, walking or a comfortable ride compared with driving, for money a year spent on buses, by neighborhood or supervisor district; Advanced edits any line. Each script's docstring has the method.

    python3 tools/muni/area-scenarios/area-scenario-acs.py                                  # car ownership by tract (light)
    ~/.venvs/sf-works-geo/bin/python tools/muni/area-scenarios/area-scenario-prep.py --cm <convenience map build>   # light
    # on a VM (R5): each neighborhood's lever library, then the two calibration checks
    python tools/muni/area-scenarios/area-scenario-library.py --gtfs muni.zip --osm sf.osm.pbf --areas "Bayview Hunters Point" --threads 3 --max-memory 3G
    # each line on its own at 1.25, 1.5, 2 and 3 times the buses, on the same VM, then put into the library
    python tools/muni/area-scenarios/area-scenario-lines.py PIECES --lines all --set A --gtfs muni.zip --osm sf.osm.pbf --areas "Bayview Hunters Point" --only none
    # the same through area-scenario-rail.py for the neighborhoods where many trips use BART; then set B for the lines that gain on set A
    python tools/muni/area-scenarios/area-scenario-rail.py route bart.zip,caltrain.zip area-scenario-lines.py PIECES --lines all --set A ...
    python tools/muni/area-scenarios/area-scenario-rail.py base bart.zip,caltrain.zip LIBRARY PIECES RAIL_LIBRARY
    python tools/muni/area-scenarios/area-scenario-lines-merge.py PIECES LIBRARY OUT --set A   # and --set B; the plans are chosen on A and counted on B
    # --against-r5py all routes the same changes with r5py's own matrix too, and fails on any pair that differs
    python tools/muni/area-scenarios/area-scenario-calibrate.py --equity --hist ~/muni-511/history --gtfs muni.zip --osm sf.osm.pbf
    python tools/muni/area-scenarios/area-scenario-calibrate.py --change <A>:<B>:<route> --area "<neighborhood>" --hist ... --gtfs ... --osm ...
    # light, on the Mac: the page data in site/data/muni-area-planner/
    ~/.venvs/sf-works-geo/bin/python tools/muni/area-scenarios/area-scenario-build.py --cm <convenience map build> --choose <the set A library>
    # then the budget plan, site/data/muni-area-planner/budget.json (about 20 minutes; --check exits 1 when stale)
    node site/scripts/muni-budget-build.mjs
    # the full check: the budget's plans routed whole with rail, on a VM, then scored into site/data/muni-area-planner/routed-plans.json
    python tools/muni/area-scenarios/area-scenario-rail.py route bart.zip,caltrain.zip area-scenario-plans.py PLANS.json OUTDIR ...
    node site/scripts/muni-routed-plans.mjs DIR

All of it is about 12 to 13 VM hours. The line runs are matched to a saved run by the line's own timetable only, so after any change to Muni's schedule start from an empty PIECES folder.

## Slower Trips

The library script fails when more than 1% of a neighborhood's results are over 1.5 minutes slower under a change that should only help (`MAX_SLOWER`). Treasure Island alone may have 2% (`MAX_SLOWER_IN`). It has 28 of 1,674, all from making the 25 faster, its only line. We traced all 28 (17 different trips) at each of the 60 departure minutes. In every one, a faster 25 leaves the rider's stops sooner, so someone leaving home at 6 to 15 of those minutes misses it and arrives 12 to 31 minutes later. Nobody arrives later for any other reason. Many who still catch it wait longer downtown for the same next bus or train, so the faster ride doesn't make up for the missed ones. All 28 trips take 60 minutes or more today.

`lib/gtfs_levers.py` and `lib/r5_levers.py` hold the levers: the trips, hops and stops each one changes, and the same as Conveyal R5 scenario modifications.
