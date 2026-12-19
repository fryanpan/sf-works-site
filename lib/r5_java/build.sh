#!/usr/bin/env bash
# Builds lib/r5_java/fast-mcraptor.jar from FastMcRaptor.java, with the source's SHA-256 inside (test_fast_mcraptor.py
# checks it). Needs a JDK (17 or later) and r5py's copy of R5:
#   JAVAC_DIR=/path/to/jdk/bin R5_JAR=~/.cache/r5py/r5-v7.5.1-r5py-all.jar bash lib/r5_java/build.sh
set -euo pipefail
cd "$(dirname "$0")"
bin="${JAVAC_DIR:+$JAVAC_DIR/}"
out="$(mktemp -d)"
"${bin}javac" --release 17 -cp "${R5_JAR:-$HOME/.cache/r5py/r5-v7.5.1-r5py-all.jar}" -d "$out" FastMcRaptor.java
python3 -c 'import hashlib; print(hashlib.sha256(open("FastMcRaptor.java", "rb").read()).hexdigest())' > "$out/sfworks/SOURCE_SHA256"
"${bin}jar" --create --date=2026-01-01T00:00:00Z --file fast-mcraptor.jar -C "$out" sfworks
