# tools/street-roles

The Street Roles Map (`/transportation/street-roles`): a role for every street block, its bike traffic stress today and with the network, the short commutes connected at stress level 2 or better, and the residents comfortable walking and biking to daily places (lib/comfort.py on tools/travel/residents-travel.py's trips, the comfort score How Residents Travel shows) today and with the roles. The older calm share (lib/calm.py's test) is still built for the files that read it.

    python3 tools/street-roles/street-roles.py prepare --lodes <ca_od_main_JT00_2023.csv.gz>
    tools/street-roles/street-roles-vm.sh          # the route stage, on the GCP VM
    python3 tools/street-roles/street-roles.py calm      # the calm shares, on the laptop: site/data/street-roles/calm.json
    tools/street-roles/street-roles-vm.sh comfort        # the comfort figures, on the GCP VM: site/data/street-roles/comfort.json
    python3 lib/tests/test_street_roles_calm.py    # the calm rules' tests
    node tools/street-roles/parity.mjs             # the browser model against the build

Not on a schedule yet: the map is a snapshot of the sources its script names, and isn't registered in the refresh runner.
