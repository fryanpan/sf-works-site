# Google Routes time checks

We check our trip times against Google's. The numbers we fit from that are in this repo. Google's answers aren't, so you need your own key to get them.

## Don't commit Google's answers

Both scripts below write to gitignored folders. Leave the answers there. CI fails if one is tracked (`pipeline/check-google-results.py`). Nothing on the site, in its build or in the daily refresh needs them.

## Set up a key

1. In a Google Cloud project with billing on, enable the **Routes API**.
2. Make an API key and restrict it to the Routes API.
3. Put it in the environment: `export GOOGLE_ROUTES_KEY=...`. Don't write it to a file in this repo.

## School trips

`google-routes-school-check.py` asks for drive and bike times on SF home-to-school trips. From the repo root, with `out/school-sim/blocks.json` built by `school-sim.py` and a future school day as the last argument:

    S=tools/school-trips/google-routes/google-routes-school-check.py
    python3 -I $S 200 drive dropoff 2027-01-12
    python3 -I $S 200 drive pickup  2027-01-12
    python3 -I $S 100 bike  dropoff 2027-01-12

- **Output:** `research/school-trips-2026-10/google-check/results-<mode>-<bell>.jsonl`. `tools/travel/felt-minutes-chart.py` reads the two drive files.
- **Requests:** one a trip, so 500 for the three commands. A rerun asks only for what's missing.
- **Cost:** about $4.50 at October 2026 list prices, before Google's free monthly allowance: about 1 cent a drive and half a cent a bike ride.
- **Comparing with the sim:** the sim's times now include the October 2026 fit, so a new run tests that fit. To refit, run the sim without it first.

## Convenience map

`tools/travel/convenience-map-a8-check.py` checks the convenience map's times by car, Muni, bike and foot. It uses the same key and API, and its docstring has the commands.

- **Output:** `scratch/runs/a8-google-check/`.
- **Requests:** 360 to 570 a run so far. It stops if a run would pass 600, so a run costs about $6 at most if each request costs a cent, as a drive does.
