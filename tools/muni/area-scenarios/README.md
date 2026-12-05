# tools/muni/area-scenarios

Muni Changes for a Neighborhood (`/transportation/muni/area-planner`): how many more of a neighborhood's residents get a Muni trip convenient compared with driving, for commutes and high school, when the lines serving it change. Each script's docstring has the method.

    python3 tools/muni/area-scenarios/area-scenario-acs.py                                  # car ownership by tract (light)
    ~/.venvs/sf-works-geo/bin/python tools/muni/area-scenarios/area-scenario-prep.py --cm <convenience map build>   # light
    # on a VM (R5): each neighborhood's lever library, then the two calibration checks
    python tools/muni/area-scenarios/area-scenario-library.py --gtfs muni.zip --osm sf.osm.pbf --areas "Bayview Hunters Point" --workers 4 --max-memory 4G
    python tools/muni/area-scenarios/area-scenario-calibrate.py --equity --hist ~/muni-511/history --gtfs muni.zip --osm sf.osm.pbf
    python tools/muni/area-scenarios/area-scenario-calibrate.py --change <A>:<B>:<route> --area "<neighborhood>" --hist ... --gtfs ... --osm ...
    # light, on the Mac: the page data in site/data/muni-area-planner/
    ~/.venvs/sf-works-geo/bin/python tools/muni/area-scenarios/area-scenario-build.py --cm <convenience map build>

`lib/gtfs_levers.py` and `lib/r5_levers.py` hold the levers: the trips, hops and stops each one changes, and the same as Conveyal R5 scenario modifications.
