#!/usr/bin/env python3
"""A comfortable walk or ride counts on the convenience map only if it is at most 25% longer than the shortest route
by the same mode from the same home (convenience-map.py DETOUR_CAP, capped(), cap_variants()). Bryan, 2026-12-07:
"Add the cap — Add a 25% cap only and change the text".

On one synthetic home: the fastest walk on any street is 10 minutes; the 10% tier's walk is 12 minutes (20% longer,
its worst block 35% comfortable) and the 20% to 40% tiers' is 13 minutes (30% longer, 45% comfortable). The 20%-longer
route counts at its level and the 30%-longer one doesn't, so with a 10-minute drive the share is 35%, not 45%. The
cap is against the shortest route to the place the comfortable route reaches, not to the nearest place of the kind.
Standard library only (CI's Python has no numpy).

    python3 tools/travel/tests/test_detour_cap.py
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import math  # noqa: E402
import unittest  # noqa: E402

from lib import paths  # noqa: E402

CM = paths.load("convenience-map.py")
sys.modules.setdefault(CM.__name__, CM)   # run_variants()' forked workers find their functions by module name
INF = math.inf


def synthetic_cols():
    """run_variants()' output for one home and one source set: minutes, and each route's level (LEVEL_KEY)."""
    mins = {"walk": 10.0, "walk_t10": 12.0, "walk_t20": 13.0, "walk_t30": 13.0, "walk_t40": 13.0}
    lev = {"walk": 15, "walk_t10": 35, "walk_t20": 45, "walk_t30": 45, "walk_t40": 45}
    cols = {}
    for name, _m, _r in CM.variant_names():
        cols[name] = [[mins.get(name, INF)]]
        cols[CM.LEVEL_KEY % name] = [[lev.get(name, CM.NO_LIMIT_LEVEL)]]
    return cols


class DetourCap(unittest.TestCase):
    def test_constant(self):
        self.assertEqual(CM.DETOUR_CAP, 1.25)

    def test_twenty_percent_counts_thirty_does_not(self):
        self.assertEqual(CM.capped([12.0], [10.0]), [12.0])
        self.assertEqual(CM.capped([13.0], [10.0]), [INF])
        self.assertEqual(CM.capped([12.5], [10.0]), [12.5])   # exactly 25% longer counts
        self.assertEqual(CM.capped([0.0], [0.0]), [0.0])      # a home at the place's own corner

    def test_share_counts_only_the_capped_route(self):
        cols = synthetic_cols()
        uncapped = CM.with_any(10.0, [CM.r1(float(cols["walk_t%d" % r][0][0])) for r in CM.TIERS],
                               CM.band_levels(cols, "walk", 0, 0))
        self.assertAlmostEqual(CM.tier_share(uncapped, 10.0, "grocery"), 0.45)
        CM.cap_variants(cols)
        rows = CM.tier_rows(cols, 1, 1)
        self.assertEqual(rows["walk"][0][0][:4], [12.0, None, None, None])
        self.assertEqual(rows[CM.CF % "walk"][0][0][:5], [15, 35, None, None, None])
        capped = CM.with_any(10.0, rows["walk"][0][0], rows[CM.CF % "walk"][0][0])
        self.assertAlmostEqual(CM.tier_share(capped, 10.0, "grocery"), 0.35)

    def test_second_nearest_store(self):
        """A comfortable route to the second-nearest store, 10% longer than the shortest route to that store but 40%
        longer than the route to the nearest store, counts; one 30% longer than the shortest route to its own store
        doesn't."""
        # two homes; store A joins corner 3, store B corners 7 and 8 (its block's two ends); the merged source set
        stores = [{3: 50.0}, {7: 40.0, 8: 120.0}]
        merged = {3: 50.0, 7: 40.0, 8: 120.0}
        idx = CM.place_index(stores, merged)
        self.assertEqual(idx, {3: [0], 7: [1], 8: [1]})
        base = [10.0, 10.0]               # each home's shortest walk, to store A
        tier = [14.0, 14.0]               # the 10% tier's walk, 40% over base, to store B
        roots = [7, 8]                    # the corner each tier route reaches
        dany = {1: [14.0 / 1.1, 14.0 / 1.3]}   # each home's shortest walk to store B
        refs = CM.place_refs(tier, base, roots, idx, dany)
        cols = synthetic_cols()
        cols["walk"], cols["walk_t10"] = [base], [tier]
        for r in CM.TIERS[1:]:
            cols["walk_t%d" % r] = [[INF, INF]]
        CM.cap_variants(cols, {"walk_t10": {0: refs}})
        self.assertEqual(cols["walk_t10"][0], [14.0, INF])

    def test_work_pairs(self):
        w = {name: [INF] for name, _m, _r in CM.variant_names()}
        w["bike"], w["bike_t10"], w["bike_t20"] = [8.0], [9.6], [10.4]   # 20% and 30% longer
        CM.cap_work(w)
        self.assertEqual((w["bike_t10"], w["bike_t20"]), ([9.6], [INF]))


try:
    import numpy  # noqa: F401
    HAVE_NUMPY = True
except ImportError:
    HAVE_NUMPY = False


class FakeNet:
    """Three corners: a home at 0, a store at 1 (block vertex 3, 0 to 1, 1000 ft, 80% comfortable) and a store at 2
    (block vertex 4, 0 to 2, 500 ft, 20% comfortable)."""

    def __init__(self):
        import numpy as np
        self.nn, self.nv = 3, 5
        self.src, self.dst = np.array([0, 0]), np.array([3, 4])
        self.cost, self.level = np.array([1000.0, 500.0]), np.array([80, 20])
        self.arrive = np.array([-1, -1, -1, 1, 2])
        self.corner_level = np.array([0, 0, 0])
        self._rev_index = None


@unittest.skipUnless(HAVE_NUMPY, "needs numpy")
class DetourCapSearch(unittest.TestCase):
    def test_roots_are_the_store_reached(self):
        import numpy as np
        net = FakeNet()
        h, hg = np.array([0]), np.array([0.0])
        m0, _l0, r0 = CM.tier_home_minutes(net, "walk", None, {1: 0.0, 2: 0.0}, h, hg, levels=True, roots=True)
        m5, l5, r5 = CM.tier_home_minutes(net, "walk", 50, {1: 0.0, 2: 0.0}, h, hg, levels=True, roots=True)
        self.assertEqual((r0.tolist(), r5.tolist(), l5.tolist()), ([2], [1], [80]))
        self.assertAlmostEqual(float(m5[0]) / float(m0[0]), 2.0)

    def test_run_variants_caps_to_the_store_reached(self):
        import numpy as np
        net = FakeNet()
        homes = {m: (np.array([0]), np.array([0.0])) for m in ("walk", "bike")}
        srcs = {m: [{1: 0.0, 2: 0.0}] for m in ("walk", "bike")}
        stores = {m: [[{1: 0.0}, {2: 0.0}]] for m in ("walk", "bike")}
        exact = CM.run_variants({"walk": net, "bike": net}, homes, srcs, 2, places=stores)
        nearest = CM.run_variants({"walk": net, "bike": net}, homes, srcs, 2)
        fin = lambda cols: [r for r in CM.TIERS if np.isfinite(cols["walk_t%d" % r][0][0])]  # noqa: E731
        # the 80% route to store 1 is direct to it: it counts against store 1, not against store 2's shorter walk
        self.assertEqual(fin(exact), [10, 20, 30, 40, 50, 60, 70, 80])
        self.assertEqual(fin(nearest), [10, 20])


if __name__ == "__main__":
    unittest.main()
