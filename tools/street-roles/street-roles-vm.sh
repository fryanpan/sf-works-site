#!/usr/bin/env bash
# Runs the Street Roles Map's citywide routing stages on a GCP VM and copies their outputs back: route (every commute pair's shortest path, and the connected counts today and with the network) or comfort (every resident's 15-minute trips to daily places scored by lib/comfort.py, today, with the roles and on two check maps).
#
# Usage: tools/street-roles/street-roles-vm.sh [route|comfort]     (route by default)
# comfort needs python3 with numpy and scipy on the VM.
# The VM's name is the ROUTE_VM setting (environment or local-settings.json, lib/settings.py), and its zone
# ROUTE_VM_ZONE. Needs gcloud signed in to the project that holds the VM. The VM is started if it is stopped
# and left running (other jobs share it). prepare runs on the laptop first, since it only reads held copies.
set -euo pipefail
REPO=$(cd "$(dirname "$0")/../.." && pwd)
setting() { python3 -c 'import sys; sys.path.insert(0, sys.argv[1]); from lib import settings; print(settings.get(sys.argv[2]) or "")' "$REPO" "$1"; }
VM=$(setting ROUTE_VM)
ZONE=$(setting ROUTE_VM_ZONE)
[ -n "$VM" ] && [ -n "$ZONE" ] || { echo "street-roles-vm: set ROUTE_VM and ROUTE_VM_ZONE (see lib/settings.py)" >&2; exit 1; }
STAGE=${1:-route}
DIR=street-roles-run
ssh_vm() { gcloud compute ssh "$VM" --zone "$ZONE" --command "$1"; }

status=$(gcloud compute instances describe "$VM" --zone "$ZONE" --format="value(status)")
if [ "$status" != "RUNNING" ]; then
  gcloud compute instances start "$VM" --zone "$ZONE"
  for _ in $(seq 1 30); do ssh_vm true 2>/dev/null && break; sleep 10; done
fi
tmp=$(mktemp -d)
if [ "$STAGE" = route ]; then
  tar -czf "$tmp/sr.tgz" -C "$REPO" tools/street-roles/street-roles.py tools/street-roles/rulings.json lib/__init__.py lib/paths.py lib/stable.py \
    site/data/street-roles/streets.json site/data/street-roles/commutes.json
  OUTS="site/data/street-roles/commutes.json out/street-roles/summary.json"
elif [ "$STAGE" = comfort ]; then
  # lib/comfort.py's inputs (comfort.load()), the trips (tools/travel/residents-travel.py trip_set()) and their code
  ( cd "$REPO" && tar -czf "$tmp/sr.tgz" lib tools/street-roles tools/travel/residents-travel.py \
      analysis/crash-profiles/crash-profiles.py analysis/crash-profiles/outcomes.py pipeline/crash-augment/street \
      data/extract/calm-inputs/calm-inputs.json data/extract/census-blocks/2020.json \
      data/extract/residential-traffic/blocks.json data/extract/walk-inputs/blocks.json data/full-map/destinations.json \
      data/socrata-cache/crash-augment-street data/pipeline-state/sources.json site/data/bike-history/components.json \
      site/data/street-roles site/data/residents-travel.json )
  OUTS="site/data/street-roles/comfort.json site/data/street-roles/residents.json"
else
  echo "street-roles-vm: stage is route or comfort" >&2; exit 1
fi
gcloud compute scp --zone "$ZONE" "$tmp/sr.tgz" "$VM":~/sr.tgz
ssh_vm "set -e; rm -rf $DIR; mkdir -p $DIR && tar -xzf sr.tgz -C $DIR && cd $DIR && PYTHONHASHSEED=0 python3 tools/street-roles/street-roles.py $STAGE > $STAGE.log 2>&1 || { tail -20 $STAGE.log; exit 1; }; tail -15 $STAGE.log"
mkdir -p "$REPO/out/street-roles"
for f in $OUTS; do gcloud compute scp --zone "$ZONE" "$VM":~/$DIR/$f "$REPO/$f"; done
rm -rf "$tmp"
# the later stages rebuild calm.json and comfort.json, so route only names them here
python3 -c 'import runpy, sys; runpy.run_path(sys.argv[1])["check"](sys.argv[2])' "$REPO/tools/street-roles/street-roles.py" "$STAGE"
