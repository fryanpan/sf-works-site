#!/usr/bin/env bash
# Builds the all-trip pairs (analysis/crash-profiles/trip-pairs.py) and their block weights (lib/trip_weights.py) on the routing VM, twice each, checks the second run is byte-identical, and copies the outputs back.
#
# Usage: analysis/crash-profiles/trip-pairs-vm.sh [pairs|weights|all]   (default all)
# The VM is the ROUTE_VM setting and its zone ROUTE_VM_ZONE (lib/settings.py). ASIM_RUN is the ActivitySim output
# folder on the VM (default asim-fit/output-8, the last fitted round of sf-works' scripts/asim-fit.py), ASIM_PY a
# Python there with numpy, pandas and scipy (default asim-env/bin/python). Heavy work runs only on the VM; the
# laptop drives gcloud. The VM is started if stopped and left running (other jobs share it).
set -euo pipefail
REPO=$(cd "$(dirname "$0")/../.." && pwd)
setting() { python3 -c 'import sys; sys.path.insert(0, sys.argv[1]); from lib import settings; print(settings.get(sys.argv[2]) or "")' "$REPO" "$1"; }
VM=$(setting ROUTE_VM)
ZONE=$(setting ROUTE_VM_ZONE)
[ -n "$VM" ] && [ -n "$ZONE" ] || { echo "trip-pairs-vm: set ROUTE_VM and ROUTE_VM_ZONE (see lib/settings.py)" >&2; exit 1; }
RUN=${ASIM_RUN:-asim-fit/output-8}
PY=${ASIM_PY:-asim-env/bin/python}
DIR=all-trips-run
OUT=data/extract/all-trips
ssh_vm() { gcloud compute ssh "$VM" --zone "$ZONE" --command "$1"; }

status=$(gcloud compute instances describe "$VM" --zone "$ZONE" --format="value(status)")
if [ "$status" != "RUNNING" ]; then
  gcloud compute instances start "$VM" --zone "$ZONE"
  for _ in $(seq 1 30); do ssh_vm true 2>/dev/null && break; sleep 10; done
fi

push() {
  local tmp; tmp=$(mktemp -d)
  # shellcheck disable=SC2046
  COPYFILE_DISABLE=1 tar -czf "$tmp/at.tgz" -C "$REPO" analysis/crash-profiles/trip-pairs.py lib/__init__.py lib/paths.py lib/stable.py \
    lib/trip_weights.py site/data/street-roles/streets.json data/asim/zones/land_use_maz.csv \
    $(cd "$REPO" && ls $OUT/* 2>/dev/null)
  gcloud compute scp --zone "$ZONE" "$tmp/at.tgz" "$VM":~/at.tgz
  ssh_vm "set -e; rm -rf $DIR; mkdir -p $DIR && tar -xzf at.tgz -C $DIR"
  rm -rf "$tmp"
}

# twice <name> <command>: run, hash the outputs, run again, and fail unless the hashes match.
twice() {
  ssh_vm "set -e; cd $DIR; export PYTHONHASHSEED=0
    s=\$(date +%s); ~/$PY $2 > $1-1.log 2>&1 || { tail -30 $1-1.log; exit 1; }; echo $1 first run \$(( \$(date +%s) - s )) s
    tail -3 $1-1.log; sha256sum $OUT/* | sort > $1-1.sha
    s=\$(date +%s); ~/$PY $2 > $1-2.log 2>&1 || { tail -30 $1-2.log; exit 1; }; echo $1 second run \$(( \$(date +%s) - s )) s
    sha256sum $OUT/* | sort > $1-2.sha; diff $1-1.sha $1-2.sha && echo $1: second run byte-identical"
}

fetch() {
  mkdir -p "$REPO/$OUT"
  gcloud compute scp --zone "$ZONE" "$VM":~/$DIR/$OUT/'*' "$REPO/$OUT/"
}

case "${1:-all}" in
  pairs) push; twice pairs "analysis/crash-profiles/trip-pairs.py build --run ~/$RUN"; fetch ;;
  weights) push; twice weights "lib/trip_weights.py build"; fetch ;;
  all) push; twice pairs "analysis/crash-profiles/trip-pairs.py build --run ~/$RUN"
       twice weights "lib/trip_weights.py build"; fetch ;;
  *) echo "usage: $0 [pairs|weights|all]" >&2; exit 2 ;;
esac
