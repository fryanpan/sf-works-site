# tools/muni

Muni waits, crowding and Upgrade a Bus Line. `muni-ewt/` builds the wait-time and crowding figures from 511's data (on the VM, the `muni-511` step runs `vm_local.sh`, which fetches new months with `pull_all.py`, rebuilds the months that changed with `rerun_all.py` and summarises them with `post_all.sh`); `rt-archive/` is the realtime archive, kept whole because `vm-setup.sh` installs it on its own VM.

The scripts behind Part 1.5 of the white paper ([`docs/part-1.md`](../../docs/part-1.md) lists the data they write):

- `muni-ewt/ewt_month.py`: how long riders wait past the timetable, one month at a time.
- `muni-ewt/crowding_levels.py`, then `muni-ewt/muni_peak_data.py`: how full each line is, then crowding and waits at rush hour on every stretch.
- `crowded-commutes.py`: the crowded minutes and waits on each commute and school trip.
- `tests/`: `sh tools/muni/tests/run-crowding-tests.sh` runs the tests that need duckdb. Run the others with `python3`.

    python3 pipeline/transportation-update.py --only muni-gtfs,muni-frequency,muni-site-data,muni-optimizer
    bash tools/muni/rt-archive/vm-setup.sh                        # on the archive VM
