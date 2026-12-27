# tools/muni/area-scenarios

Muni Planner by Budget (`/transportation/muni/area-planner`): how many more San Francisco commuters get a safe, convenient trip by Muni, walking or a comfortable ride compared with driving, for money a year spent on buses, by neighborhood or supervisor district; Advanced edits the lines serving one neighborhood. Each script's docstring has the method.

    python3 tools/muni/area-scenarios/area-scenario-acs.py                                  # car ownership by tract (light)
    ~/.venvs/sf-works-geo/bin/python tools/muni/area-scenarios/area-scenario-prep.py --cm <convenience map build>   # light
    # on a VM (R5): each neighborhood's lever library, then the two calibration checks
    python tools/muni/area-scenarios/area-scenario-library.py --gtfs muni.zip --osm sf.osm.pbf --areas "Bayview Hunters Point" --workers 4 --max-memory 4G
    # --long-only adds library-long/<area>.json, today's minutes past the hour, to a library already routed
    python tools/muni/area-scenarios/area-scenario-calibrate.py --equity --hist ~/muni-511/history --gtfs muni.zip --osm sf.osm.pbf
    python tools/muni/area-scenarios/area-scenario-calibrate.py --change <A>:<B>:<route> --area "<neighborhood>" --hist ... --gtfs ... --osm ...
    # light, on the Mac: the page data in site/data/muni-area-planner/
    ~/.venvs/sf-works-geo/bin/python tools/muni/area-scenarios/area-scenario-build.py --cm <convenience map build>
    # then the budget plan, site/data/muni-area-planner/budget.json (about six minutes; --check exits 1 when stale)
    node site/scripts/muni-budget-build.mjs

`lib/gtfs_levers.py` and `lib/r5_levers.py` hold the levers: the trips, hops and stops each one changes, and the same as Conveyal R5 scenario modifications.
