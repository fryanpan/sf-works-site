#!/usr/bin/env python3
"""The sidewalk widths behind the Comfort Map's walking grade for a block: which ones we show, and that the site's file matches its source and the map's block order.

    python3 tools/travel/tests/test_sidewalks.py
"""
import json, pathlib, sys, unittest  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import paths  # noqa: E402
S = paths.load("sidewalks.py")
D = json.loads((S.MAP / "sidewalks.json").read_text())


P = lambda survey, curbs, side=None, spread=0, least=10, alley=False, only=False: S.pick(survey, side, curbs, spread, least, alley, only)  # noqa: E731


class WhichWidths(unittest.TestCase):
    def test_two_sources_that_match(self):
        self.assertEqual(P(10, 9), (9, "both"))

    def test_both_under_the_minimum_shows_the_wider(self):
        # Kearny St: 5 ft and 8 ft, on a street that needs 12
        self.assertEqual(P(8, 5.2, least=12), (8, "under"))

    def test_a_disagreement_over_the_minimum_is_grey(self):
        # Larkin St: 7 ft and 15 ft, on a street that needs 12
        self.assertEqual(P(7, 15.1, least=12), (None, "disagree"))
        self.assertEqual(P(7, 4, least=0), (None, "disagree"))      # no minimum, so nothing to be under

    def test_one_side_is_never_both(self):
        self.assertEqual(P(10, None, side="east", least=12), (10, "side"))
        self.assertEqual(P(15, None, side="east", least=12), (None, "one_side"))
        self.assertEqual(P(15, None, side="east", least=12, only=True), (15, "side"))      # its roadway has no other sidewalk
        # Stockton St: 15 ft on the east side can't fit in curb lines that leave 7 a side
        self.assertEqual(P(15, 7.2, side="east"), (None, "one_side"))
        self.assertEqual(P(12, 9, side="east"), (None, "one_side") if 2 * 9 - 12 < S.LOW else (9, "curbs"))

    def test_a_lone_curb_line_needs_an_alley_or_six_feet(self):
        self.assertEqual(P(None, 3), (None, "weak"))
        self.assertEqual(P(None, 3, alley=True), (3, "curbs"))
        self.assertEqual(P(None, 9), (9, "curbs"))
        self.assertEqual(P(None, 9, spread=8), (None, "weak"))


class TheSurvey(unittest.TestCase):
    def rows(self, *r):
        return S.surveyed([{"cnn": "1", "side": s, "sidewalk_f": w} for s, w in r])

    def test_a_one_side_row_is_not_doubled(self):
        self.assertEqual(self.rows(("N", 10)), {"1": (10, "north")})

    def test_both_sides(self):
        self.assertEqual(self.rows(("Both", 10)), {"1": (10, None)})
        self.assertEqual(self.rows(("N", 10), ("S", 6)), {"1": (8, None)})

    def test_unknown_and_varying_widths_give_none(self):
        self.assertEqual(self.rows(("Both", 0), ("N", -3)), {})


class ANarrowSideShows(unittest.TestCase):
    M = {"survey": 3, "side": "northeast", "only": False, "curbs": 6.2, "spread": 1, "kind": "Alley", "min": 6, "varies": False}

    def test_a_side_under_the_minimum_beats_an_average_that_meets_it(self):
        self.assertEqual(S.decide(self.M)["width"], 6)      # what the curb lines alone say
        got = S.decide({**self.M, "narrower": (3, "northeast")})
        self.assertEqual((got["from"], got["width"], got["side"]), ("side", 3, "northeast"))

    def test_an_average_already_under_stays(self):
        got = S.decide({**self.M, "curbs": 5, "narrower": (3, "northeast")})
        self.assertEqual((got["from"], got["width"]), ("curbs", 5))

    def test_the_narrowest_named_side(self):
        rows = [{"cnn": "1", "side": s, "sidewalk_f": w} for s, w in (("N", 10), ("S", 6), ("Both", 2), ("E", 0))]
        self.assertEqual(S.narrower(rows), {"1": (6, "south")})


class OneSideTwoSources(unittest.TestCase):
    """The survey gives one side. The curb lines' figure for that same side decides whether we can believe it."""
    M = {"survey": 10, "side": "north", "only": False, "curbs": None, "spread": 1, "kind": "Commercial Throughway", "min": 12, "varies": False, "narrower": (10, "north")}

    def test_under_in_one_source_and_not_the_other_is_grey(self):
        self.assertEqual(S.decide({**self.M, "narrower_curbs": 14}), {"from": "disagree", "kind": "Commercial Throughway", "min": 12})      # 16th St
        self.assertEqual(S.decide({**self.M, "curbs": 15, "narrower_curbs": 14})["from"], "disagree")      # and where the block's average meets the minimum
        self.assertEqual(S.decide({**self.M, "survey": 15, "narrower": (15, "north"), "narrower_curbs": 9})["from"], "disagree")      # the other way round

    def test_sources_that_agree_keep_the_side(self):
        for ft in (8, 11, 12, None):      # 12 meets the minimum, but it's within 2 feet, which is as close as either source gets
            got = S.decide({**self.M, "narrower_curbs": ft})
            self.assertEqual((got["from"], got["width"], got["side"]), ("side", 10, "north"), ft)

    def test_a_curb_figure_near_nothing_proves_nothing(self):
        self.assertFalse(S.clash(15, 0, 12, False))
        self.assertTrue(S.clash(10, 2, 6, True))      # an alley can have one that narrow

    def test_the_named_side_with_the_maps_shift_taken_out(self):
        # a street heading east and one heading north, 10 ft a side, with the right of way drawn 3 ft too far north and 1 ft too far east
        blocks = [((1, 0), 13, 7), ((0, 1), 9, 11)] * 5 + [((1, 0), 40, 5)]
        move = S.shift(blocks)
        self.assertEqual([round(v, 6) for v in move], [1, 3])
        for side, h in (("north", blocks[0]), ("south", blocks[0]), ("west", blocks[1]), ("east", blocks[1])):
            self.assertAlmostEqual(S.one_side(side, *h, move), 10)
        self.assertIsNone(S.one_side("east", *blocks[0], move), "a side named along the street")
        self.assertIsNone(S.one_side("north", (1, 0), None, 7, move))

    def test_the_blocks_the_review_found(self):
        b = json.loads(S.EXTRACT.read_text())["blocks"]
        for c in ("728000", "744000", "138000", "7247000", "8588000", "745000"):      # 16th St, 2nd St, Ingerson, Mabini, and a 16th St block that already read as under
            self.assertEqual((b[c]["from"], "width" in b[c]), ("disagree", False), c)


class TheWidenedBlocks(unittest.TestCase):
    def test_the_list(self):
        doc = json.loads(S.WIDENED.read_text())
        seen = [c for p in doc["projects"] for c in p["blocks"]]
        self.assertEqual(len(seen), len(set(seen)))
        for p in doc["projects"]:
            self.assertTrue(p["limits"] and p["blocks"] and 2017 < int(p["finished"]) <= int(doc["checked"][:4]) and p["url"].startswith("https://"), p["name"])

    def test_transbay_folsom_starts_at_2nd(self):
        self.assertEqual(json.loads(S.EXTRACT.read_text())["blocks"]["5659000"]["from"], "rebuilt")

    def test_each_is_drawn_as_rebuilt_on_its_own_street(self):
        b, m = json.loads(S.EXTRACT.read_text())["blocks"], json.loads((S.MAP / "blocks.json").read_text())
        name = {c: m["names"][m["nm"][i]].upper().lstrip("0") for i, c in enumerate(S.cnns())}
        for p in json.loads(S.WIDENED.read_text())["projects"]:
            for c in p["blocks"]:
                self.assertEqual(b[c]["from"], "rebuilt", c)
                self.assertNotIn("width", b[c])
                self.assertEqual(name[c], p["street"].lstrip("0"), c)


class TheSameSpot(unittest.TestCase):
    """A street that flares: 40 ft of right of way and 20 between the curbs at one end, 80 and 60 at the other. The sidewalks are 10 ft a side all along it."""
    def test_curbs_and_right_of_way_at_one_spot(self):
        street = [[[(0, -20), (100, -20), (100, -40), (200, -40), (200, 40), (100, 40), (100, 20), (0, 20), (0, -20)]]]
        curbs = [((0, -10), (100, -10)), ((100, -30), (200, -30)), ((0, 10), (100, 10)), ((100, 30), (200, 30))]
        for x in (50, 150):
            self.assertEqual([round(v, 6) for v in S.sides_at((x, 0), (1, 0), street, curbs)], [10, 10])
        self.assertEqual(S.sides_at((50, 0), (1, 0), street, curbs[:2]), (None, 10), "no curb on the left gives no left side")

    def test_the_middle_of_a_block(self):
        spots = [o[0] for o, _ in S.along([(0, 0), (100, 0)])]
        self.assertTrue(spots and min(spots) >= 20 and max(spots) <= 80)


class TheSitesFile(unittest.TestCase):
    def test_it_is_up_to_date_and_in_block_order(self):
        self.assertEqual((S.MAP / "sidewalks.json").read_text(), S.site(), "run python3 tools/travel/block-grades.py")

    def test_no_width_without_a_source(self):
        for f, w in zip(D["f"], D["w"]):
            self.assertEqual(f >= 0 and D["from"][f] in S.SHOWN, w is not None)

    def test_one_side_widths_name_their_side(self):
        for f, d in zip(D["f"], D["d"]):
            self.assertEqual(f >= 0 and D["from"][f] in ("side", "one_side"), d > 0)

    def test_blocks_the_review_found(self):
        b = json.loads(S.EXTRACT.read_text())["blocks"]
        self.assertEqual([b[c].get("width") for c in ("4293000", "4300000")], [10, 10])      # Columbus Ave, grey while curbs and right of way were measured apart
        self.assertEqual((b["7776000"]["from"], b["7776000"]["width"]), ("under", 8))      # Kearny St
        self.assertNotIn("width", b["8139000"])      # Larkin St
        self.assertNotIn("width", b["12196000"])      # Stockton St

    def test_no_known_narrow_side_is_hidden(self):
        b = json.loads(S.EXTRACT.read_text())["blocks"]
        self.assertEqual((b["12374000"]["width"], b["12374000"]["side"]), (3, "northeast"))

    def test_every_block_is_counted_once(self):
        c = D["counts"]
        self.assertEqual(c["drawn"], len(S.walked()))
        self.assertTrue(all(0 <= w <= 40 for w in D["w"] if w is not None))

    def test_no_people_counts_and_no_score(self):
        self.assertFalse([k for k in D if "people" in k or "crowd" in k or k == "s"])


if __name__ == "__main__":
    unittest.main()
