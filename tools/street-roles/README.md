# tools/street-roles

The Street Roles Map (`/transportation/street-roles`): a role for every street block, its bike traffic stress today and with the network, the commutes inside SF, up to a 30-minute e-bike ride, connected at stress level 2 or better, and the residents comfortable biking to daily places (lib/comfort.py on tools/travel/residents-travel.py's trips, the comfort score How Residents Travel shows) today and with the roles. The older calm share (lib/calm.py's test) is still built for the files that read it.

    python3 tools/street-roles/street-roles.py prepare --lodes <ca_od_main_JT00_2023.csv.gz>
    python3 tools/street-roles/street-roles.py parallel  # after an edit to the parallel street rule (thin_parallel): the roles alone, from the held streets.json and centerlines
    python3 tools/street-roles/street-roles.py rulings   # after an edit to rulings.json: the roles alone, from the held streets.json
    python3 tools/street-roles/street-roles.py ends --lodes <ca_od_main_JT00_2023.csv.gz>   # after a change to the blocks: the corners each trip starts and ends at, from held files (about 80 seconds)
    tools/street-roles/street-roles-vm.sh          # the route stage, on the GCP VM
    python3 tools/street-roles/street-roles.py slow      # after route and comfort: what a Slow Street is rated when a reader makes it a through street: site/data/street-roles/slow-index.json
    analysis/crash-profiles/trip-pairs-vm.sh       # only after a change to the blocks themselves, not their roles: the calm stage's trip weights, on the VM
    python3 analysis/crash-profiles/calm-inputs.py --turns   # after route: the commute turns, from held files
    python3 tools/street-roles/street-roles.py calm      # the calm shares, on the laptop: site/data/street-roles/calm.json
    tools/street-roles/street-roles-vm.sh comfort        # the comfort figures, on the GCP VM: site/data/street-roles/comfort.json, and residents.json for the page to count again after a change
    node tools/street-roles/residents-cases.mjs    # after comfort: the changed streets that test that count, then street-roles.py recount on the VM to count them (recount --ties redoes only the near-tie figures and the ranges on the About page)
    python3 lib/tests/test_street_roles_calm.py    # the calm rules' tests
    node tools/street-roles/parity.mjs             # the browser model against the build
    python3 tools/street-roles/official-sources.py build --held DIR   # the five official maps of through streets: site/data/street-roles/official-sources.json

`rulings.json` holds the stretches whose role is set by hand, one row each: the street, its two ends, the role, the date and the reason. A row is applied after the rules, so it changes the blocks it names and no others. To add one, add the row, run the `rulings` stage, then every stage below it in the list above, and add the stretch to `lib/tests/test_street_roles_rulings.py`.

`trip-weights.json` says how much each kind of daily place counts, from public travel surveys, with the splits that are our choice marked. After changing it, run `comfort` and `recount`. Its `vary` gives how far each choice could be off, for the range on the About page.

Market Street's bike stress is one setting, `MARKET_GRADE` in `street-roles.py`. After changing it, run `rulings`, then every stage below it. The commute counts are citywide only: one Census block stands for each block group.

Not on a schedule yet: the map is a snapshot of the sources its script names, and isn't registered in the refresh runner.
