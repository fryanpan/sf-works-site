#!/usr/bin/env python3
"""Routes the Muni planner's budget plans whole in R5: every line with added buses changed at once, in every neighborhood, to
check the page, which adds up each line's change on its own. Runs on a VM through area-scenario-library.py's own setup, on the
same homes, jobs, schools and schedule.

    python area-scenario-plans.py PLANS.json OUTDIR [area-scenario-library.py's arguments]

PLANS.json: {"city": {"w22": {line name: times as often}}, "own": {area slug: {"own5": {line name: times as often}}},
"keep": [area slugs whose own plans also get a low and a high case]}. "w" and "own" plans count commutes, "h" plans trips to high school.

Nobody knows which minute a new timetable starts on, so each plan is routed at STARTS random starts. In each one, every line
the plan changes moves by its own random time, up to half its usual gap either way. Lines it doesn't change stay as they are.
At each start, with the same lines moved by the same times:
  today  today's trips, all moved together
  plan   each changed line's own timetable run more often: today's rhythm, every gap shorter by the same factor, no trips in a
         break when other lines cover its stops (gtfs_levers.breaks()). Our assumption: Muni writes a line a new timetable when
         it adds buses
  high   the same, with trips in those breaks too (citywide plans and "keep")
  kept   the low case: today's trips stay in place and the added ones go evenly into some of the gaps (the same plans)
A plan that adds no buses gains exactly nothing against today. Each area checks that and stops if it fails: at start 0 today's
timetable, rebuilt, gives today's minutes for every trip, and at every start each line's trips all move by the same time.

Writes OUTDIR/<area>.json: {"keys": {"w": ["w|home|work"], "h": [...]}, "today": {"w": minutes, "h": minutes}, "runs":
{"w22": {"today": [minutes for each start], "plan": ..., "kept": ..., "high": ...}}, "plans": {"w22": {line name: times as often}}}, null over 90 minutes. An area already in
OUTDIR is skipped, so a stopped run picks up where it left off."""
import importlib.util
import json
import pathlib
import random
import sys
import tempfile
import time

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import gtfs_levers as G  # noqa: E402
from lib import r5_levers  # noqa: E402
from lib import r5_pairs  # noqa: E402

STARTS = 8


def draw(line, start):
    """(move, carry) of a line at a random start, the same in every neighborhood; (0, 0) at start 0."""
    r = random.Random("%s|%d" % (line, start))
    return (r.random() - 0.5, r.random()) if start else (0.0, 0.0)


def main():
    import numpy
    plans, out = json.load(open(sys.argv[1])), pathlib.Path(sys.argv[2])
    del sys.argv[1:3]
    out.mkdir(parents=True, exist_ok=True)
    spec = importlib.util.spec_from_file_location("asl", pathlib.Path(__file__).with_name("area-scenario-library.py"))
    A = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(A)
    A.LIB_DIR = pathlib.Path(tempfile.mkdtemp())   # the library's own output, not wanted here

    real, caught = r5_pairs.Pairs, {}

    class Plans:
        """Stands in for the library's Pairs: routes the plans the first time it's asked for today's minutes."""
        def __init__(self, net, origins, dests, wanted, *rest):
            self.F = F = sys._getframe(1).f_locals
            self.slug = A.slug(F["area"])
            self.done = (out / (self.slug + ".json")).exists()
            if not self.done:   # commute homes and school homes searched apart, so a commuter plan routes only commutes
                self.side = {}
                for t, kind in (("w", "g"), ("h", "b")):
                    at = [i for i, (k, _n) in enumerate(F["okey"]) if k == kind]
                    if any(wanted[i] for i in at):
                        self.side[t] = real(net, [origins[i] for i in at], dests, [wanted[i] for i in at], *rest)

        def minutes(self, net):
            F, slug = self.F, self.slug
            if self.done:
                print("%s: done before" % slug, flush=True)
                return self.back(json.loads((out / (slug + ".json")).read_text())["today"])
            feed, fid = F["base"], F["slim_zip"].stem
            ids = {n: r for r, n in F["rname"].items() if r in F["lines"]}
            own = plans.get("own", {}).get(slug, {})
            todo = {p: {ids[n]: k for n, k in x.items() if n in ids} for p, x in {**plans.get("city", {}), **own}.items()}
            t0, cache, runs = time.time(), {}, {}
            if not caught:
                caught.update(G.breaks(feed))
                for r, x in caught.items():
                    for b in x:
                        print("BREAK %s direction %s: %d minutes, %.0f%% of stops covered by %s" % (F["rname"][r], b["direction"], b["minutes"], 100 * b["share"], " ".join(sorted(F["rname"][q] for q in b["by"]))), flush=True)
            say = lambda m: [None if x == r5_pairs.NONE else int(x) for x in m]

            def route(t, how, levels, start, across=False):
                across = across and any(r in caught for r in levels)   # no breaks, no difference
                key = (t, how, tuple(sorted(levels.items())), start, across)
                if key not in cache:
                    mods = [dict(zip(("start", "carry"), draw(F["rname"][r], start)), lever=how, route=r, mult=k, breaks=caught.get(r, ()), across=across) for r, k in sorted(levels.items())]
                    cache[key] = say(self.side[t].minutes(r5_levers.apply(net, feed, fid, mods)[0]))
                return cache[key]
            today = {t: say(q.minutes(net)) for t, q in self.side.items()}
            lines = sorted({r for x in todo.values() for r in x})
            for t in self.side if lines else ():
                if route(t, "moved", {r: 1.0 for r in lines}, 0) != today[t]:
                    raise RuntimeError("%s: today's timetable rebuilt doesn't give today's minutes" % slug)
            for r in lines:
                for s in range(1, STARTS + 1):
                    if len({o for _t, o in G.moved(feed, r, 1.0, *draw(F["rname"][r], s))}) != 1:
                        raise RuntimeError("line %s: no buses added, yet its trips move apart" % F["rname"][r])
            for p, x in sorted(todo.items()):
                t = "h" if p.startswith("h") else "w"
                if not x or t not in self.side:
                    continue
                same, starts = {r: 1.0 for r in x}, range(1, STARTS + 1)
                runs[p] = {"today": [route(t, "moved", same, s) for s in starts], "plan": [route(t, "spaced", x, s) for s in starts]}
                if p not in own or slug in plans.get("keep", []):
                    runs[p].update(kept=[route(t, "moved", x, s) for s in starts], high=[route(t, "spaced", x, s, True) for s in starts])
            doc = {"keys": {t: ["%s|%d|%d" % tuple(k) for k in F["keys"] if k[0] == t] for t in self.side}, "today": today, "runs": runs,
                   "plans": {p: {n: k for n, k in sorted(x.items()) if n in ids} for p, x in {**plans.get("city", {}), **own}.items()}}
            (out / (slug + ".part")).write_text(json.dumps(doc, separators=(",", ":")))
            (out / (slug + ".part")).rename(out / (slug + ".json"))
            print("PLANS %s: %d lines, %d plans, %d runs (%.0fs)" % (slug, len(lines), len(runs), len(cache), time.time() - t0), flush=True)
            return self.back(today)

        def back(self, today):
            """Today's minutes in the library's own order, for its check that Muni reaches the area's trips."""
            at = {t: iter(m) for t, m in today.items()}
            return numpy.array([r5_pairs.NONE if x is None else x for x in (next(at[k[0]]) for k in self.F["keys"])])

    r5_pairs.Pairs = Plans
    A.main()
    print("PLANS_OK", flush=True)


if __name__ == "__main__":
    main()
