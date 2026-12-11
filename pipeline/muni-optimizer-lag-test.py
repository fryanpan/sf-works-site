#!/usr/bin/env python3
"""The muni-optimizer/newest-month check passes while SFMTA's delivered share for the next month is ordinarily late,
and still fails on a month that is genuinely stale.

    python3 pipeline/muni-optimizer-lag-test.py

Upgrade a Bus Line keeps its last month's file until SFMTA posts the next month's Service Delivered rows
(optimizer_build.waiting_on), so its month is SFMTA's newest whole month while it waits. On 2026-12-11 the October 2026
file was 41 days old, SFMTA had not yet posted November, and a 40-day bound stopped the scheduled refresh. The check runs
here on a one-line results file in a temporary root, on the days SF_REFRESH_TODAY names. pipeline/refresh-freshness.py
holds the same file's month to the same bound.
"""

import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import json
import os
import shutil
import tempfile

Q = paths.load("transportation-quality.py")
TMP = tempfile.mkdtemp(prefix="optimizer-lag-test-")


def newest_month(month, today):
    """The muni-optimizer/newest-month result for a results file of `month`, checked as on `today`."""
    d = os.path.join(TMP, "site", "data", "muni-optimizer")
    shutil.rmtree(d, ignore_errors=True)
    os.makedirs(d)
    json.dump({"month": month, "lines": {}}, open(os.path.join(d, month + ".json"), "w"))
    os.environ["SF_REFRESH_TODAY"] = today
    check = [c for c in Q.muni_optimizer_checks(TMP) if c.name == "muni-optimizer/newest-month"]
    assert len(check) == 1, "no muni-optimizer/newest-month check"
    (r,) = check[0].check(TMP)
    return r


def main():
    try:
        # The optimizer's month can lag as long as SFMTA's newest whole month may, not 511's 40 days.
        assert Q.OPTIMIZER_MAX_LAG_DAYS == Q.DELIVERED_MODE_MAX_LAG_DAYS, (Q.OPTIMIZER_MAX_LAG_DAYS, Q.DELIVERED_MODE_MAX_LAG_DAYS)
        assert Q.MUNI_MONTH_MAX_LAG_DAYS == 40, Q.MUNI_MONTH_MAX_LAG_DAYS
        cases = [
            ("2026-10", "2026-12-11", True, "the 2026-12-11 run: October 41 days old, SFMTA's November not posted"),
            ("2026-10", "2027-01-14", True, "October 75 days old, the last day SFMTA's own newest month may be"),
            ("2026-10", "2027-01-15", False, "October 76 days old: SFMTA a month late, or the build stuck"),
            ("2026-08", "2026-12-11", False, "August on 2026-12-11, 102 days old"),
        ]
        for month, today, ok, why in cases:
            r = newest_month(month, today)
            assert r.ok is ok, "%s on %s: expected %s, got %r (%s)" % (month, today, "pass" if ok else "FAIL", r, why)
            print("  %s on %s  %s as it should: %s" % (month, today, "pass" if ok else "FAIL", why))
        fr = paths.load("refresh-freshness.py")
        (row,) = [p for p in fr.PUBLISHED if p[0] == "site/data/muni-optimizer/"]
        assert row[4] == Q.OPTIMIZER_MAX_LAG_DAYS, "refresh-freshness holds the optimizer's month to %s days" % row[4]
        print("  refresh-freshness holds the optimizer's month to the same %d days" % row[4])
    finally:
        os.environ.pop("SF_REFRESH_TODAY", None)
        shutil.rmtree(TMP, ignore_errors=True)
    print("muni-optimizer-lag-test: all cases ok")


if __name__ == "__main__":
    main()
