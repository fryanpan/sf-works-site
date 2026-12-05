# tools/travel

Daily trips, mode share, access and full-map travel times, neighborhood travel, the walking comfort score's per-block inputs (walk-inputs.py) and its marked crosswalks and no-turn-on-red signals (crossing-markings.py), the Traffic Stress block map (residential-traffic-map.py), a private citywide review map of the comfort scores (comfort-map.py, written to the gitignored scratch/embeds/comfort-map/, run by hand), the OpenStreetMap walk and drive networks they route on, and a prototype Muni area dashboard (muni-area-dashboard.py, its indicators in lib/area_kpis.py for a scenario planner to reuse, written to scratch/embeds/muni-area-dashboard/, run by hand on the VM).

    python3 pipeline/transportation-update.py --only osm-walk-network,osm-drive-network,full-map,daily-trips-site,walk-inputs,crossing-markings,residents-travel,residential-traffic-map,sf-mode-share
