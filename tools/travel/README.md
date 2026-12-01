# tools/travel

Daily trips, mode share, access and full-map travel times, neighborhood travel, the walking comfort score's per-block inputs (walk-inputs.py), the Traffic Stress block map (residential-traffic-map.py), and the OpenStreetMap walk and drive networks they route on.

    python3 pipeline/transportation-update.py --only osm-walk-network,osm-drive-network,full-map,daily-trips-site,walk-inputs,residents-travel,residential-traffic-map,sf-mode-share
