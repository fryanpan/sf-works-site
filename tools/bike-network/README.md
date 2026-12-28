# tools/bike-network

Bike network history, plans and progress, the North Star network and its build order, walk and parking reach, and the repaving lever.

    python3 pipeline/transportation-update.py --only bike-network-history,bike-progress,walk-reach,parking-reach,repave-lever,north-star-index

## Biking and Rolling Plan

| Script | Writes |
| --- | --- |
| `brp-draft-trace.py` | `data/community-plans/brp-draft-extents.json`: the lines SFMTA's November 2024 draft drew that the adopted plan dropped |
| `brp-community-action-plans-requests.py` | `data/community-plans/brp-community-action-plans-requests.json`: the asks in the plan's 2025 Community Action Plans (Mission, Excelsior, Fillmore, SOMA), placed on DataSF street centerlines with `lib/plan_place.py` |

    python3 tools/bike-network/brp-community-action-plans-requests.py   # needs shapely; fetches DataSF 3psu-pn9h once
    python3 tools/bike-network/tests/test_brp_outputs.py
