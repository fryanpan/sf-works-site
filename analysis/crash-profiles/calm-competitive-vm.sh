#!/usr/bin/env bash
# Builds the calm test per block and corner on the laptop (analysis/crash-profiles/calm-competitive.py state), runs the competitive-route draws on the routing VM twice, checks the second run is byte-identical, and copies the result back.
#
# Usage: analysis/crash-profiles/calm-competitive-vm.sh
# The VM is the ROUTE_VM setting and its zone ROUTE_VM_ZONE (lib/settings.py); ASIM_PY a Python there with numpy,
# pandas and scipy (default asim-env/bin/python). Needs data/extract/all-trips/ from trip-pairs-vm.sh first.
set -euo pipefail
REPO=$(cd "$(dirname "$0")/../.." && pwd)
setting() { python3 -c 'import sys; sys.path.insert(0, sys.argv[1]); from lib import settings; print(settings.get(sys.argv[2]) or "")' "$REPO" "$1"; }
VM=$(setting ROUTE_VM)
ZONE=$(setting ROUTE_VM_ZONE)
[ -n "$VM" ] && [ -n "$ZONE" ] || { echo "calm-competitive-vm: set ROUTE_VM and ROUTE_VM_ZONE (see lib/settings.py)" >&2; exit 1; }
PY=${ASIM_PY:-asim-env/bin/python}
DIR=calm-competitive-run
ssh_vm() { gcloud compute ssh "$VM" --zone "$ZONE" --command "$1"; }

PYTHONHASHSEED=0 python3 "$REPO/analysis/crash-profiles/calm-competitive.py" state
tmp=$(mktemp -d)
COPYFILE_DISABLE=1 tar -czf "$tmp/cc.tgz" -C "$REPO" analysis/crash-profiles/calm-competitive.py lib/__init__.py lib/paths.py lib/stable.py \
  lib/trip_weights.py site/data/street-roles/streets.json data/extract/all-trips/pairs.csv.gz out/all-trips/calm-state.json
gcloud compute scp --zone "$ZONE" "$tmp/cc.tgz" "$VM":~/cc.tgz
rm -rf "$tmp"
ssh_vm "set -e; rm -rf $DIR; mkdir -p $DIR && tar -xzf cc.tgz -C $DIR && cd $DIR; export PYTHONHASHSEED=0
  for k in 1 2; do s=\$(date +%s); ~/$PY analysis/crash-profiles/calm-competitive.py run > run-\$k.log 2>&1 || { tail -30 run-\$k.log; exit 1; }
    echo run \$k \$(( \$(date +%s) - s )) s; sha256sum out/all-trips/calm-competitive.json > run-\$k.sha; done
  diff run-1.sha run-2.sha && echo second run byte-identical"
gcloud compute scp --zone "$ZONE" "$VM":~/$DIR/out/all-trips/calm-competitive.json "$REPO/out/all-trips/calm-competitive.json"
