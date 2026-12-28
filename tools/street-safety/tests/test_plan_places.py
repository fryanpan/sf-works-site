#!/usr/bin/env python3
"""tools/street-safety/plan-places.py: each person goes to one corner or block, by the crash's own street numbers, and bad reads stop.

    python3 tools/street-safety/tests/test_plan_places.py
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402

pp = paths.load("plan-places.py")
corners, blocks = {20220000: 1, 20661000: 1}, {7260000: 1}
crash = lambda n, s, ix: {"cnn_intrsctn_fkey": n, "cnn_sgmt_fkey": s, "intersection": ix}  # noqa: E731

assert pp.cnn("20220000") == pp.cnn("20220000.0") == 20220000 and pp.cnn("") is None and pp.cnn(None) is None and pp.cnn("0") is None
# at a corner, midblock beside one, a corner with no number, a midblock crash with only a corner, and one with neither
for c, want in ((crash("20220000", "7260000", "Intersection <= 20ft"), ("corner", 20220000)), (crash("20220000", "7260000", "Midblock > 20ft"), ("block", 7260000)),
                (crash(None, "7260000", "Intersection <= 20ft"), ("block", 7260000)), (crash("20661000", None, "Midblock > 20ft"), ("corner", 20661000)),
                (crash("999000", "998000", ""), None), ({}, None)):
    assert pp.place_of(c, corners, blocks) == want, (c, want)
people = [{"case_id_pkey": k} for k in ("a", "a", "b", "c", "gone")]
at, unplaced, no_crash = pp.count(people, {"a": crash("20220000", None, ""), "b": crash("20220000", "7260000", "Midblock > 20ft"), "c": crash(None, None, "")}, corners, blocks)
assert dict(at) == {("corner", 20220000): 2, ("block", 7260000): 1} and (unplaced, no_crash) == (2, 1), "two people in one crash are two people"
assert pp.gaps([115001, 7260000]) == [115001, 7144999] and pp.packed([[-122.4, 37.7], [-122.39999, 37.70002]]) == [-12240000, 3770000, 1, 2]


# A short read stops the run before the file is written.
class Rows:
    rows, tag = [], ""


pp.sfdata.fetch, pp.street_safety_reads.read = (lambda *a, **k: Rows), (lambda name: Rows)
pp.write_json = lambda *a: sys.exit("a bad read was written")
try:
    pp.main()
except AssertionError as e:
    assert "floor" in str(e), e
else:
    sys.exit("an empty read passed the checks")
print("test_plan_places: ok")
