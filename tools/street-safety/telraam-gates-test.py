#!/usr/bin/env python3
"""Tests the two gates on a Telraam counter with made-up input: the override gate in tools/street-safety/hin-cut-through.py (a counter replaces SFMTA's count only with 20 valid April to September days) and the one-side check (tools/street-safety/telraam-sf.py flags it, hin-cut-through.py fails it off a one-way street), and hin-cut-through.py's one-pair rule for SFMTA count rows (one_pair() and the check_pairs() stop).

    python3 tools/street-safety/telraam-gates-test.py

site/tests/safety-map-test.mjs runs it, so `npm run check` and the pull request checks do too. Reads no file and no API.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import datetime as dt
import importlib.util
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))


def load(name):
    return paths.load(name + ".py")


H, T = load("hin-cut-through"), load("telraam-sf")
READ = "2026-11-19"
SFMTA = {"peak": 88, "daily": 900, "year": 2017, "pandemic": False}


def fig(season_days, last_valid):
    """A counter's figure as telraam_fig() builds it, from a segment with these days."""
    s = {"id": "1", "peak": 50.0, "valid_days": 60, "first": "2025-12-02", "last": last_valid, "full_days": 0,
         "daylight_days": season_days}
    if season_days >= 5:
        s.update(peak_daylight=48.0, daylight_first="2026-04-07", daylight_last=min(last_valid, "2026-09-30"))
    return H.telraam_fig(s, 0.1)


def test_six_season_days_do_not_override():
    f = fig(6, "2026-11-17")
    assert not f["overrides"] and H.choose_count(SFMTA, f) == "sfmta"
    assert H.choose_count(None, f) == "telraam", "a block with only the counter keeps it"


def test_a_counter_last_valid_80_days_ago_with_65_season_days_overrides():
    last = (dt.date.fromisoformat(READ) - dt.timedelta(days=80)).isoformat()      # 2026-08-31
    f = fig(65, last)
    assert f["overrides"] and H.choose_count(SFMTA, f) == "telraam"
    assert H.choose_count(dict(SFMTA, pandemic=True, year=2021), f) == "telraam"
    old = fig(65, "2026-05-01")          # stopped in spring: still newer than any SFMTA count
    assert H.choose_count(SFMTA, old) == "telraam"


def test_twenty_recent_season_days_override():
    assert H.choose_count(SFMTA, fig(20, "2026-11-17")) == "telraam"
    assert H.choose_count(SFMTA, fig(19, "2026-11-17")) == "sfmta"
    assert H.choose_count(SFMTA, fig(0, "2026-11-17")) == "sfmta", "a winter-only counter has no season days"


def test_the_gate_counts_season_days_only():
    assert H.overrides(20) and not H.overrides(19) and not H.overrides(0) and not H.overrides(None)


def hours(left, right):
    """Hourly rows for every Tuesday to Thursday from March to August 2026, all 24 hours up, `left` and `right` cars
    each way an hour."""
    rows, day = [], dt.date(2026, 3, 3)
    while day < dt.date(2026, 9, 1):
        if day.weekday() in (1, 2, 3):
            for h in range(24):
                t = dt.datetime(day.year, day.month, day.day, h, tzinfo=T.LA).astimezone(dt.timezone.utc)
                rows.append({"date": t.strftime("%Y-%m-%dT%H:%M:%S.000Z"), "uptime": 1, "car": left + right, "heavy": 0,
                             "night": 0, "bike": 1, "pedestrian": 1, "car_lft": left, "car_rgt": right})
        day += dt.timedelta(days=1)
    return rows


def summary(left, right):
    geom = {"type": "LineString", "coordinates": [[-122.45, 37.77], [-122.451, 37.77]]}
    return T.summarise("1", geom, hours(left, right), dt.date(2025, 11, 19), dt.date(2026, 11, 19))


TWO_WAY, ONE_WAY = {"oneway": "B"}, {"oneway": "F"}


def test_a_two_tenths_percent_side_fails_on_a_two_way_street_and_passes_on_a_one_way_street():
    s = summary(998, 2)
    assert s["kept"] and "one side" in s["flags"] and s["side_share"] == 0.002, s
    assert H.sees_one_side(s, TWO_WAY, False), "two-way street: the counter sees one side and fails"
    assert not H.sees_one_side(s, ONE_WAY, False), "one-way street: one side is the whole street"
    assert H.sees_one_side(s, ONE_WAY, True), "one carriageway of a divided road carries the road's two-way figure"


def test_an_exact_zero_side_is_flagged_not_failed_by_the_segment_script():
    s = summary(1000, 0)
    assert s["kept"] and "one side" in s["flags"] and s["side_share"] == 0.0, s
    assert H.sees_one_side(s, TWO_WAY, False) and not H.sees_one_side(s, ONE_WAY, False)


def test_a_counter_seeing_both_sides_passes_anywhere():
    for left, right in ((500, 500), (970, 30)):          # 3% is over the 2% line
        s = summary(left, right)
        assert s["kept"] and "one side" not in s["flags"], s
        assert not H.sees_one_side(s, TWO_WAY, False)


def test_hampshire_is_matched_as_the_counts_file_spells_it():
    assert H.base("HAMPHIRE ST") == H.base("HAMPSHIRE ST") == "HAMPSHIRE"


# SFMTA count rows as read_counts() queues them: (direction, 24-hour volume, AM peak, PM peak, weekday, has a CNN)
EW_BLOCK, NS_BLOCK = 5.0, 90.0   # bearing(): degrees off east


def pair(rows, brg=EW_BLOCK):
    import collections
    return H.one_pair(rows, brg, collections.Counter())


def test_blank_cnn_rows_repeating_the_cnn_rows_are_dropped():
    # 22nd St, Bartlett to Valencia, 20 February 2020: WB 3,000 and EB 2,715, then the same two under NB and SB
    rows = [("W", 3000, None, None, "THURSDAY", True), ("E", 2715, None, None, "THURSDAY", True),
            ("N", 3000, None, None, "THURSDAY", False), ("S", 2715, None, None, "THURSDAY", False)]
    out = pair(rows)
    assert sorted(r[0] for r in out) == ["E", "W"] and sum(r[1] for r in out) == 5715, out


def test_a_blank_row_matching_one_cnn_row_is_not_kept_beside_it():
    # Pacific Ave, Franklin to Van Ness: CNN NB 1,672 and EB 2,800; blank WB 1,672 and EB 2,800
    rows = [("N", 1672, None, None, "WEDNESDAY", True), ("E", 2800, None, None, "WEDNESDAY", True),
            ("W", 1672, None, None, "WEDNESDAY", False), ("E", 2800, None, None, "WEDNESDAY", False)]
    out = pair(rows)
    assert len(out) == 2 and sum(r[1] for r in out) == 4472 and {r[0] for r in out} == {"E", "W"}, out


def test_four_distinct_readings_keep_the_block_axis():
    rows = [("N", 1386, None, None, "TUESDAY", False), ("S", 1085, None, None, "TUESDAY", False),
            ("W", 1107, None, None, "TUESDAY", False), ("E", 1397, None, None, "TUESDAY", False)]
    out = pair(rows, NS_BLOCK)
    assert sorted(r[0] for r in out) == ["N", "S"], out


def test_the_copy_with_peak_columns_wins_a_repeat():
    rows = [("N", 1427, None, None, "WEDNESDAY", True), ("N", 1427, 271, 104, "WEDNESDAY", True)]
    assert pair(rows, NS_BLOCK) == [("N", 1427, 271, 104, "WEDNESDAY")]


def test_more_than_one_pair_stops_the_run():
    days = {"1192000": {(2020, 2, 20): {"W": (3000, None, None, "THURSDAY"), "E": (2715, None, None, "THURSDAY"),
                                        "N": (3000, None, None, "THURSDAY"), "S": (2715, None, None, "THURSDAY")}}}
    try:
        H.check_pairs(days)
    except SystemExit as e:
        assert "opposing pair" in str(e), e
    else:
        raise AssertionError("check_pairs passed a block-day with four directions")
    H.check_pairs({"1192000": {(2020, 2, 20): {"W": (3000, None, None, "THURSDAY"), "E": (2715, None, None, "THURSDAY")}}})


if __name__ == "__main__":
    tests = sorted((n, f) for n, f in globals().items() if n.startswith("test_"))
    for n, f in tests:
        f()
        print("ok  " + n)
    print("%d tests passed" % len(tests))
