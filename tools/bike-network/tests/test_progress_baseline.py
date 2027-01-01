#!/usr/bin/env python3
"""A block's miles added since the plan are the new rows' own lengths, not their share of the row count
(tools/bike-network/bike-progress.py, baseline_metres). Lengths are SFMTA's layer, read 2026-12-30.

    python3 tools/bike-network/tests/test_progress_baseline.py
"""
import importlib.util
import os

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("bike_progress", os.path.join(os.path.dirname(HERE), "bike-progress.py"))
bp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bp)


def added(rows, before, met_m=None):
    met_m = sum(m for m, _ in rows) if met_m is None else met_m
    return met_m - bp.baseline_metres(met_m, rows, before)


# Avenue of the Palms, block 14088001: two lanes from 2002, then three pieces of the bikeway installed in 2025.
palms = [(678, False), (678, False), (148, True), (24, True), (18, True)]
assert round(added(palms, 2)) == 190, added(palms, 2)
assert round(added(palms[::-1], 2)) == 190, "the layer's row order changed the answer"
# The plan covers 93.3% of the block, and so of its new rows.
assert round(added(palms, 2, met_m=1443)) == round(190 * 1443 / 1546)

# Bay Shore Blvd, block 2799102: the path's two rows and one of the two lanes (both re-dated 2026-02) were there.
assert round(added([(40, True), (84, False), (84, False), (40, True)], 3)) == 40

# Rows of one length split as before: Folsom St, one lane of two.
assert added([(138, True), (138, True)], 1) == 138

print("ok  miles added since the plan are measured by length")
