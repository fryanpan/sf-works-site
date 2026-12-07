#!/usr/bin/env python3
"""Tests that no biking share on the comfort map is above a car-free street's 81%.

    python3 tools/travel/tests/test_comfort_bike_cap.py

Bryan, 2026-12-06, on the comfort map's biking view: "Nothing should be in the 80% plus range. So anything that's up
there is wrong. 20% of people don't want to bike at all. So please add tests to check that we're never over 85%."
A crossing of a street with a stop sign had scored 100%, and an off-street Class I path up to 95.6%. lib/comfort.py
now holds every biking share to CAR_FREE_BIKE_SHARE (bike_cap()), and a stop-controlled crossing scores that 81%.

The data tests read the files the page serves (site/data/comfort-map/): blocks.json, corners.json, every
periods/*.json and the corner panel rows in tiles/*.json. Shares there are per mille. Standard library only.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "lib"))
import json  # noqa: E402
import math  # noqa: E402
import unittest  # noqa: E402

import comfort as C  # noqa: E402
from lib import paths  # noqa: E402

CM = paths.load("comfort-map.py")
DATA = ROOT / "site" / "data" / "comfort-map"
BRYAN_MAX = 850   # "never over 85%"
CAP = round(C.CAR_FREE_BIKE_SHARE * 1000)   # 810, the survey's car-free street


def read(p):
    return json.loads(p.read_text(encoding="utf-8"))


def bike_shares():
    """[(where, share per mille)] for every biking share the comfort map's files hold."""
    out = []
    b = read(DATA / "blocks.json")
    out += [("blocks.json", p[2]) for parts in b["bike"] if parts for p in parts]
    out += [("corners.json", v) for v in read(DATA / "corners.json")["bike"]]
    for f in sorted((DATA / "periods").glob("*.json")):
        ps = read(f)
        out += [(f.name, v) for x in ps["bike"] if x for v in x]
        out += [(f.name + " corners", v) for v in ps["cb"]]
    for f in sorted((DATA / "tiles").glob("*.json")):
        for c in read(f).get("c", {}).values():
            out += [("tile left turn", r[2]) for r in c.get("lt") or []]
            out += [("tile move", r[3]) for r in c.get("mv") or [] if r[3] >= 0]
            for r in c.get("r") or []:
                cell = r[7]   # [control, share, HCM wait, {other figures}], the biking crossing
                if cell:
                    out.append(("tile crossing", cell[1]))
                    out += [("tile crossing " + k, round(v * 1000)) for k, v in (cell[3] or {}).items()
                            if k.endswith("_share") and isinstance(v, (int, float))]
    return [(w, v) for w, v in out if v is not None]


class Files(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.shares = bike_shares()

    def test_some_shares_read(self):
        self.assertGreater(len(self.shares), 20000)

    def over(self, top):
        bad = [(w, v) for w, v in self.shares if v > top]
        return "%d biking shares above %d per mille, the highest %s" % (len(bad), top, max(bad, key=lambda x: x[1])) \
            if bad else None

    def test_never_over_85(self):
        self.assertIsNone(self.over(BRYAN_MAX))

    def test_never_over_car_free_street(self):
        self.assertIsNone(self.over(CAP))


class StubNet:
    """Two streets crossing at corner 9: A St (blocks 0, 1) and B St (blocks 2, 3). B St's crossing has the control
    and share given."""

    def __init__(self, control, share):
        self.walk_role = [False] * 4
        self.control, self.share = control, share

    def crossing(self, mode, j, p, g):
        return {"control": self.control, "share": self.share}


B = {"name": ["A ST", "A ST", "B ST", "B ST"]}


class Rules(unittest.TestCase):
    def test_cap_is_the_car_free_street(self):
        self.assertEqual(C.CAR_FREE_BIKE_SHARE, 0.81)
        self.assertEqual(CM.BIKE_CAP, C.CAR_FREE_BIKE_SHARE)

    def test_stop_controlled_crossing_scores_81(self):
        # biking across a stopped street: the model leaves the share None; the corner reads the car-free street's 81%
        got = CM.bike_crossing_min(B, StubNet("stop", None), [0, 1, 2, 3], 9, {0, 1, 2, 3})
        self.assertAlmostEqual(got, 0.81)

    def test_uncontrolled_crossing_keeps_its_share(self):
        got = CM.bike_crossing_min(B, StubNet("none", 0.42), [0, 1, 2, 3], 9, {0, 1, 2, 3})
        self.assertAlmostEqual(got, 0.42)

    def test_path_block_held_to_81(self):
        # a quiet off-street Class I path: the path model alone puts it near 95%
        u = C.bike_segment_utility(0.0, 20 * C.KMH_PER_MPH, "rigid", 0)
        raw = C.bike_type_share(u, "rigid")
        self.assertGreater(raw, 0.85)
        self.assertAlmostEqual(C.direction_share("rigid", u), 0.81)

    def test_bike_cap(self):
        self.assertIsNone(C.bike_cap(None))
        self.assertEqual(C.bike_cap(0.5), 0.5)
        self.assertEqual(C.bike_cap(1.0), 0.81)
        got = C.cap_bike_shares({"control": "signal", "share": 0.97, "model_share": 0.9, "today_share": 0.3, "vph": 900.0})
        self.assertEqual(got, {"control": "signal", "share": 0.81, "model_share": 0.81, "today_share": 0.3, "vph": 900.0})

    def test_car_free_block_reads_81(self):
        u = math.log(0.81 / 0.19) - C.BIKE_ALPHA["ls"] - C.BIKE_TYPE_SHIFT["rigid"]
        self.assertAlmostEqual(C.direction_share("rigid", u), 0.81)


if __name__ == "__main__":
    unittest.main(verbosity=1)
