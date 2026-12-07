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


TOL = 3   # per mille: blocks.json rounds each direction part's fraction to a percent and its share to a per mille


def block_shares(parts_list, fracs):
    """[block biking share per mille or None]: each block's direction parts weighted by their fractions, as
    comfort.py bike_block_share() gives it."""
    out = []
    for parts, fr in zip(parts_list, fracs):
        out.append(None if not parts else sum(f * sh for f, sh in zip(fr, parts)) / sum(fr))
    return out


def scored_moves():
    """{corner node: [(arriving block, leaving block, share per mille)]}: the moves a corner's biking score is the
    lowest of, from the corner panel tiles (mv: through 0 and left 1, share -1 where none is scored)."""
    out = {}
    for f in sorted((DATA / "tiles").glob("*.json")):
        for node, c in read(f).get("c", {}).items():
            out[int(node)] = [(r[0], r[1], r[3]) for r in c.get("mv") or [] if r[2] in (0, 1) and r[3] >= 0]
    return out


class StreetCap(unittest.TestCase):
    """Bryan, 2026-12-07, on the biking view: "Why are so many intersections 81% comfortable biking when they're on
    streets with cars? ... I see a bunch that are where alleys meet main roads." Riding along a main road past a
    stop-controlled alley had scored the car-free street's 81%, whatever the main road's own traffic. A biking move
    through a corner is never scored above the blocks it rides, arriving and leaving, in any time of day."""

    @classmethod
    def setUpClass(cls):
        b = read(DATA / "blocks.json")
        cls.fracs = [[p[0] for p in parts] if parts else None for parts in b["bike"]]
        cls.blk = {"default": block_shares([[p[2] for p in parts] if parts else None for parts in b["bike"]], cls.fracs)}
        for f in sorted((DATA / "periods").glob("*.json")):
            ps = read(f)
            cls.blk[f.stem] = (block_shares(ps["bike"], cls.fracs), ps["cb"])
        cls.corners = read(DATA / "corners.json")
        cls.moves = scored_moves()

    def test_moves_read(self):
        self.assertGreater(sum(len(v) for v in self.moves.values()), 5000)

    def test_no_move_above_its_blocks(self):
        blk = self.blk["default"]
        bad = [(p, j, i, v, round(min(blk[j], blk[i]))) for p, mv in self.moves.items() for j, i, v in mv
               if v > min(blk[j], blk[i]) + TOL]
        self.assertEqual(bad[:5], [], "%d moves score above the blocks they ride" % len(bad))

    def test_corner_is_no_higher_than_its_lowest_move(self):
        # its lowest move, or lower where a ridden block at it reads lower (bike_crossing_min())
        c = self.corners
        bad = []
        for node, v in zip(c["node"], c["bike"]):
            mv = self.moves.get(node) or []
            if v is not None and mv and v > min(x[2] for x in mv) + TOL:
                bad.append((node, v, min(x[2] for x in mv)))
        self.assertEqual(bad[:5], [], "%d corners score above their lowest move" % len(bad))

    def test_no_corner_above_its_blocks_in_any_period(self):
        bad = []
        for pid, (blk, cb) in sorted((k, v) for k, v in self.blk.items() if k != "default"):
            for node, v in zip(self.corners["node"], cb):
                mv = self.moves.get(node) or []
                if v is None or not mv:
                    continue
                top = min(min(blk[j], blk[i]) for j, i, _ in mv)
                if v > top + TOL:
                    bad.append((pid, node, v, round(top)))
        self.assertEqual(bad[:5], [], "%d period corners score above the blocks their moves ride" % len(bad))


class PanelLowestRow(unittest.TestCase):
    """Bryan, 2026-12-07, at Howard St and Washburn St: a biking corner showed 41% while every crossing row in its
    panel read higher. A ridden block can hold the corner under every crossing (bike_crossing_min()), so the panel
    adds that block as a row and its lowest row is the corner's score. A corner can also be held by a left turn,
    which the map doesn't rate (About, Corners), and those are counted apart."""

    @classmethod
    def setUpClass(cls):
        corners = read(DATA / "corners.json")
        blocks = read(DATA / "blocks.json")
        score = dict(zip(corners["node"], corners["bike"]))
        low_block = [None if not parts else min(p[2] for p in parts) for parts in blocks["bike"]]
        cls.by_block, cls.by_left, cls.unexplained = [], [], []
        for f in sorted((DATA / "tiles").glob("*.json")):
            for node, c in read(f).get("c", {}).items():
                b = score.get(int(node))
                if b is None:
                    continue
                rows = [x[7][1] for x in c.get("r") or [] if x[7] and x[7][1] is not None]
                if rows and b >= min(rows) - TOL:
                    continue   # the panel's crossing rows already reach the corner's score
                mv = c.get("mv") or []
                blk = [low_block[i] for m in mv for i in (m[0], m[1]) if low_block[i] is not None]
                left = [m[3] for m in mv if m[2] == 1 and m[3] >= 0]
                if blk and abs(min(blk) - b) <= TOL:
                    cls.by_block.append(int(node))
                elif left and abs(min(left) - b) <= TOL:
                    cls.by_left.append(int(node))
                else:
                    cls.unexplained.append((int(node), b, min(rows) if rows else None))
        cls.page = (DATA / "page.html").read_text(encoding="utf-8")

    def test_some_corners_are_held_by_a_block(self):
        self.assertGreater(len(self.by_block), 0)

    def test_every_corner_below_its_crossings_is_held_by_a_block_or_a_left_turn(self):
        self.assertEqual(self.unexplained[:5], [], "%d corners score below every row their panel can show"
                         % len(self.unexplained))

    def test_the_panel_lists_the_holding_block(self):
        self.assertRegex(self.page, r'M\.push\(\["Riding " \+ ', "the corner panel has no row for a ridden block")


class StubNet:
    """Two streets crossing at corner 9: A St (blocks 0, 1) and B St (blocks 2, 3). B St's crossing has the control
    and share given."""

    def __init__(self, control, share, blocks=(0.81, 0.81, 0.81, 0.81)):
        self.walk_role = [False] * 4
        self.control, self.share, self.blocks = control, share, blocks

    def crossing(self, mode, j, p, g):
        return {"control": self.control, "share": self.share}

    def bike_block_share(self, i):
        return self.blocks[i]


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

    def test_stopped_alley_on_a_main_road_takes_the_main_road(self):
        # A ST is a main road (blocks 0, 1 at 25%), B ST an alley (block 2 at 40%, the stem of a T) that stops.
        # Riding along A ST past the alley is no more comfortable than A ST itself, and nor is turning out of it.
        net = StubNet("stop", None, (0.25, 0.25, 0.40, 0.40))
        turns = {(0, 9, 1): "T", (1, 9, 0): "T", (2, 9, 1): "L", (2, 9, 0): "R", (0, 9, 2): "R", (1, 9, 2): "L"}
        lefts = {(2, 9, 1): {"share": 0.5}, (1, 9, 2): {"share": 0.6}}
        moves = {}
        got = CM.bike_crossing_min(B, net, [0, 1, 2], 9, {0, 1, 2}, turns, lefts, moves=moves)
        self.assertAlmostEqual(got, 0.25)
        self.assertEqual({k: round(v, 2) for k, v in moves.items()}, {(0, 1): 0.25, (1, 0): 0.25, (2, 1): 0.25})

    def test_alley_with_an_uncharged_turn_still_holds_the_corner(self):
        # Howard St (blocks 0, 1) a protected lane at 81%, Washburn St (block 2) an alley at 41% that stops and whose
        # only move, a right turn onto Howard, is uncharged: the corner reads Washburn's 41%, not Howard's 81%
        # (Bryan, 2026-12-07: "I see 81% still at Howard and Washburn").
        net = StubNet("stop", None, (0.81, 0.81, 0.41, 0.41))
        turns = {(0, 9, 1): "T", (1, 9, 0): "T", (2, 9, 1): "R", (0, 9, 2): "R"}
        got = CM.bike_crossing_min(B, net, [0, 1, 2], 9, {0, 1, 2}, turns, {})
        self.assertAlmostEqual(got, 0.41)

    def test_car_free_streets_still_reach_81(self):
        got = CM.bike_crossing_min(B, StubNet("stop", None), [0, 1, 2, 3], 9, {0, 1, 2, 3})
        self.assertAlmostEqual(got, 0.81)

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
