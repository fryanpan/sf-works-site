#!/usr/bin/env bash
# Builds lib/r5_java/<jar> from <Class>.java, with the source's SHA-256 inside (test_fast_mcraptor.py and test_r5_pairs.py
# check it). Needs a JDK (17 or later) and r5py's copy of R5:
#   JAVAC_DIR=/path/to/jdk/bin R5_JAR=~/.cache/r5py/r5-v7.5.1-r5py-all.jar bash lib/r5_java/build.sh [FastMcRaptor|PairMinutes]
set -euo pipefail
cd "$(dirname "$0")"
src="${1:-FastMcRaptor}"
case "$src" in FastMcRaptor) jar=fast-mcraptor.jar ;; PairMinutes) jar=pair-minutes.jar ;; *) echo "no such source: $src" >&2; exit 2 ;; esac
bin="${JAVAC_DIR:+$JAVAC_DIR/}"
out="$(mktemp -d)"
"${bin}javac" --release 17 -cp "${R5_JAR:-$HOME/.cache/r5py/r5-v7.5.1-r5py-all.jar}" -d "$out" "$src.java"
python3 -c 'import hashlib, sys; print(hashlib.sha256(open(sys.argv[1], "rb").read()).hexdigest())' "$src.java" > "$out/sfworks/SOURCE_SHA256"
"${bin}jar" --create --date=2026-01-01T00:00:00Z --file "$jar" -C "$out" sfworks
