#!/bin/sh
# Runs the Muni crowding and wait tests, which need duckdb and numpy: with $SF_WORKS_PY (default ~/.venvs/sf-works-geo) when it
# has both, else in a venv made once under ${TMPDIR:-/tmp} (CI). Called from site/package.json's `check`.
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
P=${SF_WORKS_PY:-$HOME/.venvs/sf-works-geo/bin/python}
if ! { [ -x "$P" ] && "$P" -c "import duckdb, numpy" 2>/dev/null; }; then
  V=${TMPDIR:-/tmp}/sf-works-crowding-venv
  [ -x "$V/bin/python" ] && "$V/bin/python" -c "import duckdb, numpy" 2>/dev/null || {
    python3 -m venv "$V" && "$V/bin/pip" install --quiet duckdb==1.5.6 numpy; }
  P=$V/bin/python
fi
"$P" -W ignore "$HERE/test_crowding_blank_route.py"
"$P" -W ignore "$HERE/test_ewt_month.py"
