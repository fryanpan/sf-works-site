#!/usr/bin/env python3
"""Tests that the side-street traffic map's modelled blocks are conservative (Bryan, 2026-12-06, on the side-street traffic map:
"I want our modeled streets to be conservative, so can you scale them down enough so that they are conservative").

The rule: at each traffic level, at least 3 in 4 counted residential blocks carry at least the scaled estimate, tested
on neighborhood-held-out estimates with each neighborhood's curve fitted on the other neighborhoods. Then a further
flat cut, cs.EXTRA = 0.65, on every figure (Bryan, 2026-12-06: "Cut another quarter"; 0.65 from 2026-12-16), checked on the quietest counted
blocks, where the curve alone still put 48% of them below their figure. Reads
out/block-volume-model/cv.json and data/extract/residential-traffic/modelled.json from
tools/street-safety/block-volume-model.py; the curve is lib/conservative_scale.py. No numpy, so CI runs it.

    python3 tools/street-safety/tests/test_conservative_scale.py
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import json  # noqa: E402
import unittest  # noqa: E402

from lib import conservative_scale as cs  # noqa: E402

CV = [r for r in json.loads((ROOT / "out/block-volume-model/cv.json").read_text())["blocks"] if r["residential"]]
MOD = json.loads((ROOT / "data/extract/residential-traffic/modelled.json").read_text())


def nested():
    """Each counted residential block's shown figure, from a curve fitted without its neighborhood, times cs.EXTRA."""
    out = []
    for h in sorted({r["hood"] for r in CV}):
        c = cs.fit([(r["modelled"], r["counted"]) for r in CV if r["hood"] != h])
        out += [(cs.shown(c, r["modelled"]), r["counted"]) for r in CV if r["hood"] == h]
    return out


# Quiet blocks: counted under 1,000 cars a day. On the 1,255-block model the 0.75 cut left 35.4% of them over-estimated,
# so Bryan moved the cut to 0.65 (2026-12-16): held out, 27.2% of the 500 quiet blocks and 11.3% of all 1,255 read
# below their figure, the typical figure about 0.38 of the count. The limit sits just over the 27.2% he approved.
QUIET_MAX = 0.275


class Conservative(unittest.TestCase):
    def test_held_out_over_estimate_share_at_most_a_quarter(self):
        est = nested()
        self.assertGreaterEqual(len(est), 850)
        share = sum(e > c for e, c in est) / len(est)
        self.assertLessEqual(share, 0.25, f"{share:.3f} of held-out counted blocks read below their scaled estimate")

    def test_quiet_blocks_over_estimate_share(self):
        quiet = [(e, c) for e, c in nested() if c < 1000]
        self.assertGreaterEqual(len(quiet), 400)
        share = sum(e > c for e, c in quiet) / len(quiet)
        self.assertLessEqual(share, QUIET_MAX, f"{share:.3f} of held-out quiet blocks read below their shown figure")

    def test_extra_cut_applied(self):
        self.assertEqual(cs.EXTRA, 0.65)
        cons = MOD["conservative"]
        self.assertEqual(cons["extra_factor"], cs.EXTRA)
        curve = cons["curve_estimate_factor"]
        for r in MOD["blocks"]:
            # daily is the curve's figure times EXTRA, to two significant figures, never above the raw estimate.
            want = min(r["raw"], cs.EXTRA * cs.scaled(curve, r["raw"]))
            self.assertLessEqual(abs(r["daily"] - want), max(0.05 * want, 10), r["cnn"])
        self.assertLessEqual(cons["held_out_scaled_nested"]["over_share_counted_under_1000"], QUIET_MAX)

    def test_each_estimate_level_at_most_a_quarter_in_sample(self):
        pairs = [(r["modelled"], r["counted"]) for r in CV]
        curve = MOD["conservative"]["curve_estimate_factor"]
        for g in cs._bins(pairs, cs.BINS):
            self.assertLessEqual(cs.over_share(curve, g), 0.25, f"bin from {g[0][0]} to {g[-1][0]}")

    def test_curve_monotone_and_below_raw(self):
        self.assertTrue(cs.is_monotone(MOD["conservative"]["curve_estimate_factor"]))
        for r in MOD["blocks"]:
            self.assertLessEqual(r["daily"], r["raw"], r["cnn"])
            self.assertLessEqual(r["lo"], r["daily"], r["cnn"])

    def test_raw_estimates_were_not_conservative(self):
        # Fails before the change: the forest's own estimates were above the count on about half the blocks.
        share = sum(r["modelled"] > r["counted"] for r in CV) / len(CV)
        self.assertGreater(share, 0.25)


if __name__ == "__main__":
    unittest.main()
