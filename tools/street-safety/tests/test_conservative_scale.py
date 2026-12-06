#!/usr/bin/env python3
"""Tests that the side-street traffic map's modelled blocks are conservative (Bryan, 2026-12-06, on the side-street traffic map:
"I want our modeled streets to be conservative, so can you scale them down enough so that they are conservative").

The rule: at each traffic level, at least 3 in 4 counted residential blocks carry at least the scaled estimate, tested
on neighborhood-held-out estimates with each neighborhood's curve fitted on the other neighborhoods. Reads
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
    """Each counted residential block's estimate scaled by a curve fitted without its neighborhood."""
    out = []
    for h in sorted({r["hood"] for r in CV}):
        c = cs.fit([(r["modelled"], r["counted"]) for r in CV if r["hood"] != h])
        out += [(cs.scaled(c, r["modelled"]), r["counted"]) for r in CV if r["hood"] == h]
    return out


class Conservative(unittest.TestCase):
    def test_held_out_over_estimate_share_at_most_a_quarter(self):
        est = nested()
        self.assertGreaterEqual(len(est), 850)
        share = sum(e > c for e, c in est) / len(est)
        self.assertLessEqual(share, 0.25, f"{share:.3f} of held-out counted blocks read below their scaled estimate")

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
