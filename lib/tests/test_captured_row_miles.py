#!/usr/bin/env python3
"""A bikeway SFMTA adds to its layer today does not change how long an archived capture's rows are, so it can't move a
closed year's miles (lib/bikeway_departed.py, captured_row_miles). The case is Avenue of the Palms, 2026-12-29.

    python3 lib/tests/test_captured_row_miles.py
"""
import datetime as dt
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)
from lib.bikeway_departed import captured_row_miles  # noqa: E402

CAPTURED = dt.date(2026, 4, 5)   # the last archived capture


def ms(y, m, d, h=0):
    return dt.datetime(y, m, d, h, tzinfo=dt.timezone.utc).timestamp() * 1000


# The two older lanes on block 14088001, and the three pieces of the new bikeway that landed on it.
lanes = [("14088001", None, 0.4215), ("14088001", ms(2023, 5, 19), 0.4215)]
added = [("14088001", ms(2026, 12, 29), m) for m in (0.0917, 0.0149, 0.0114)]
before = captured_row_miles(lanes, CAPTURED)
assert before == {"14088001": [0.4215, 0.4215]}, before
assert captured_row_miles(lanes + added, CAPTURED) == before, "rows added after the last capture changed its measure"
assert captured_row_miles(added + lanes, CAPTURED) == before, "the layer's row order changed the measure"

# A block with only new rows is still measured, by those rows.
assert captured_row_miles([("1", ms(2026, 12, 29), 0.1)], CAPTURED) == {"1": [0.1]}

# A row created on the capture's own day counts as in it; one from the next day doesn't.
edge = captured_row_miles([("1", ms(2026, 4, 5, 23), 0.2), ("1", ms(2026, 4, 6), 0.9)], CAPTURED)
assert edge == {"1": [0.2]}, edge

# The history measures its captures this way.
src = open(os.path.join(ROOT, "tools", "bike-network", "bike-network-history.py"), encoding="utf-8").read()
assert "live_row_mi = bikeway_departed.captured_row_miles(" in src

print("ok  a bikeway row added after the last capture leaves closed years alone")
