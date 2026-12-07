#!/usr/bin/env python3
"""The ride a tap draws on the convenience map is the most comfortable ride at most 1.25x the shortest one
(convenience-map.py MOST_CAP, best_levels(), walkbike_paths()' bike_m). Bryan, 2026-12-06, on a block whose map said
40 to 50% of people could ride while the ride drawn had a block only 15% comfortable: "show the most comfortable route
that's available from that source location that still no more than 25% longer than the direct route".

On a fixture street graph, for every home: the route drawn (best_levels() picks the level, then the shortest route on
that level's edges, as walkbike_paths() draws it) is at most 1.25x the shortest route, and no route within 1.25x,
found by trying every simple path, has a higher worst-block share; of those that tie, it is the shortest.

    python3 tools/travel/tests/test_bike_route_most_comfortable.py
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import heapq  # noqa: E402
import unittest  # noqa: E402

from lib import paths  # noqa: E402

CM = paths.load("convenience-map.py")

# corners 0..8 on a 3 x 3 grid plus a detour corner 9; the place is at corner 8. Each street: (a, b, feet, level),
# level the whole-point share of people comfortable on it. The direct streets are short and stressful, the
# side streets longer and calmer, and one very calm street (to corner 9) is far too long to take.
STREETS = [
    (0, 1, 400, 15), (1, 2, 400, 15), (3, 4, 400, 60), (4, 5, 400, 20), (6, 7, 400, 80), (7, 8, 400, 75),
    (0, 3, 400, 70), (3, 6, 400, 85), (1, 4, 400, 30), (4, 7, 400, 45), (2, 5, 400, 15), (5, 8, 400, 25),
    (0, 9, 1500, 95), (9, 8, 1500, 95), (2, 8, 650, 10),
]
PLACE, HOMES, N = 8, [0, 1, 2, 3, 4, 5, 6, 7], 10


def search(level):
    """Shortest feet from every corner to the place on the streets at level or above, and each corner's next corner
    toward it (plain Dijkstra: CI's Python has no numpy)."""
    adj = {}
    for a, b, ft, lv in STREETS:
        if level is None or lv >= level:
            adj.setdefault(a, []).append((b, ft)); adj.setdefault(b, []).append((a, ft))  # noqa: E702
    d, pr, q = [float("inf")] * N, [-1] * N, [(0, PLACE)]
    d[PLACE] = 0
    while q:
        du, u = heapq.heappop(q)
        if du > d[u]:
            continue
        for v, ft in adj.get(u, []):
            if du + ft < d[v]:
                d[v], pr[v] = du + ft, u
                heapq.heappush(q, (d[v], v))
    return d, pr


def drawn_routes():
    """{home: (feet, worst level)} for the route best_levels() and the level's shortest search draw."""
    base = [search(None)[0][h] for h in HOMES]
    levels = sorted({lv for *_x, lv in STREETS})
    pick = CM.best_levels(lambda lv: [search(lv)[0][h] for h in HOMES], levels, base)
    out = {}
    for h, lv in zip(HOMES, pick):
        d, pr = search(lv)
        seq = [h]
        while seq[-1] != PLACE:
            seq.append(int(pr[seq[-1]]))
        lv_of = {frozenset((a, b)): (ft, x) for a, b, ft, x in STREETS}
        legs = [lv_of[frozenset((u, v))] for u, v in zip(seq, seq[1:])]
        out[h] = (sum(f for f, _ in legs), min(x for _, x in legs), float(base[HOMES.index(h)]))
    return out


def every_route(h):
    """[(feet, worst level)] of every simple path from h to the place."""
    adj = {}
    for a, b, ft, lv in STREETS:
        adj.setdefault(a, []).append((b, ft, lv)); adj.setdefault(b, []).append((a, ft, lv))  # noqa: E702
    out = []

    def walk(u, seen, ft, worst):
        if u == PLACE:
            out.append((ft, worst)); return  # noqa: E702
        for v, f, lv in adj.get(u, []):
            if v not in seen:
                walk(v, seen | {v}, ft + f, min(worst, lv))
    walk(h, {h}, 0, 101)
    return out


class MostComfortableRide(unittest.TestCase):
    def test_cap_is_25_percent(self):
        self.assertEqual(CM.MOST_CAP, 1.25)

    def test_drawn_route_is_the_most_comfortable_within_cap(self):
        drawn = drawn_routes()
        for h in HOMES:
            ft, worst, base = drawn[h]
            self.assertLessEqual(ft, 1.25 * base + 1e-6, "home %d: drawn route %d ft, over 1.25x the shortest %d ft" % (h, ft, base))
            fit = [r for r in every_route(h) if r[0] <= 1.25 * base + 1e-6]
            top = max(w for _f, w in fit)
            self.assertEqual(worst, top, "home %d: drawn route's worst block is %d%%, a route within 1.25x reaches %d%%" % (h, worst, top))
            self.assertEqual(ft, min(f for f, w in fit if w == top), "home %d: a shorter route ties on comfort" % h)

    def test_fixture_has_a_detour_worth_taking(self):
        # the case Bryan found: the shortest ride's worst block is far below a calmer ride a little longer
        drawn = drawn_routes()
        short_worst = {h: min(w for f, w in every_route(h) if abs(f - drawn[h][2]) < 1e-6) for h in HOMES}
        self.assertTrue(any(drawn[h][1] > short_worst[h] for h in HOMES))


if __name__ == "__main__":
    unittest.main()
