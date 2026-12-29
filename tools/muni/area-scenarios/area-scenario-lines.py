#!/usr/bin/env python3
"""Routes each Muni line on its own in R5 at more buses, in every neighborhood it serves: the page's line runs. Runs on a VM through
area-scenario-library.py's own setup, on the same homes, jobs, schools and schedule.

    python area-scenario-lines.py PIECES --lines all|12,14R|LIST.json [--set A|B|AB] [--slow] [area-scenario-library.py's arguments]

A line's timetable is written again at each of LEVELS times the buses (gtfs_levers.spaced(): today's rhythm, every gap shorter by the
same factor, each stretch rounded to the nearest trip, no trips in a break other lines cover). Nobody knows which minute a new timetable
starts on, so each level and today's own timetable are both routed at evenly spaced moves over the line's usual gap, and a level's gain is
measured against today at the same move. There are 8 moves in two sets of 4: every line runs on set A, and set B runs only the levels in
SMALL, for the lines LIST.json names, {area slug: [lines]}, so a plan can be chosen on one set and its gain read off the other. A line with a break is also routed with trips in it ("x" versions).

FASTER, SAME ANSWERS  Two runs bound every version of a line: without the line, and with every version's trips at once. Adding trips
never makes a trip slower at any departure minute, so a pair with the same median in both has it in every version. Only the pairs
that differ are routed again. Every version is checked against both bounds, and --slow routes every pair too and stops at any
difference.

Writes PIECES/<area>/<line>.npz, an array of minutes over the area's trips for each distinct timetable, named by the timetable's hash ("none": without the line).
A timetable already there is not routed again, so a stopped run carries on, and a corrected line costs only itself. PIECES/<area>.json
holds the trips and today's minutes (-1 over 90 minutes), PIECES/<line>.line.json what each hash is."""
import argparse
import hashlib
import importlib.util
import json
import os
import pathlib
import sys
import tempfile
import time

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import gtfs_levers as G  # noqa: E402

LEVELS = (1.25, 1.5, 2, 3)
SMALL = (1.25, 1.5)
SETS = {"A": (0, 2, 4, 6), "B": (1, 3, 5, 7), "AB": tuple(range(8))}
CARRY = 0.5   # a stretch rounds to the nearest trip


def starts(which):
    """[(name, move as a share of the usual gap)] of a set."""
    return [("s%d" % j, (j + 0.5) / 8 - 0.5) for j in SETS[which]]


def versions(feed, route, which, breaks):
    """{name: [(source trip id, whole seconds shifted)]}: "s0|1" today at the first move, "s0|1.25" to "s0|3", "s0|x3" with trips in the break."""
    out = {}
    for s, move in starts(which):
        out[s + "|1"] = G.moved(feed, route, 1.0, move)
        for k in SMALL if which == "B" else LEVELS:
            out["%s|%g" % (s, k)] = G.spaced(feed, route, k, move, CARRY, breaks)
            if breaks:
                out["%s|x%g" % (s, k)] = G.spaced(feed, route, k, move, CARRY, breaks, True)
    return {k: sorted((t, int(round(o))) for t, o in v) for k, v in out.items()}


def name_of(trips):
    return hashlib.sha256(json.dumps(trips).encode()).hexdigest()[:12]


def main():
    import numpy as np
    from lib import r5_levers, r5_pairs
    ap = argparse.ArgumentParser()
    ap.add_argument("pieces")
    ap.add_argument("--lines", default="all")
    ap.add_argument("--set", default="A", choices=sorted(SETS))
    ap.add_argument("--slow", action="store_true")
    a, rest = ap.parse_known_args()
    sys.argv[1:] = rest
    listed = json.loads(pathlib.Path(a.lines).read_text()) if a.lines.endswith(".json") else None
    out = pathlib.Path(a.pieces)
    out.mkdir(parents=True, exist_ok=True)
    spec = importlib.util.spec_from_file_location("asl", pathlib.Path(__file__).with_name("area-scenario-library.py"))
    A = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(A)
    A.LIB_DIR = pathlib.Path(tempfile.mkdtemp())   # the library's own output, not wanted here
    real, made = r5_pairs.Pairs, {}
    far = lambda m: np.where(m == r5_pairs.NONE, 9999, m)   # no trip is longer than any  # noqa: E731

    class Lines:
        """Stands in for the library's Pairs: routes the lines the first time it's asked for today's minutes."""
        def __init__(self, net, origins, dests, wanted, *rest):
            self.F, self.args = sys._getframe(1).f_locals, (net, origins, dests, wanted, rest)

        def minutes(self, net):
            F, (_n, origins, dests, wanted, rest), t0 = self.F, self.args, time.time()
            slug, feed, fid = A.slug(F["area"]), F["base"], F["slim_zip"].stem
            where, about = out / slug, out / (slug + ".json")
            where.mkdir(exist_ok=True)
            keys = ["%s|%d|%d" % tuple(k) for k in F["keys"]]
            named = {F["rname"][r]: r for r in F["lines"]}
            lines = [n for n in sorted(named) if a.lines == "all" or n in (a.lines.split(",") if listed is None else listed.get(slug, listed.get("every", [])))]
            if "breaks" not in made:
                made["breaks"] = G.breaks(feed)
            todo = {}
            for n in lines:
                if n not in made:
                    v = versions(feed, named[n], a.set, made["breaks"].get(named[n], ()))
                    made[n] = {name_of(t): t for t in v.values()}
                    p = out / (n + ".line.json")
                    old = json.loads(p.read_text()) if p.exists() else {}
                    p.write_text(json.dumps({**old, **{k: name_of(t) for k, t in v.items()}}, indent=0, sort_keys=True))
                p = where / (n + ".npz")
                have = dict(np.load(p)) if p.exists() else {}
                miss = {h: t for h, t in made[n].items() if h not in have}
                if miss:
                    todo[n] = (p, have, miss)
            if about.exists():
                doc = json.loads(about.read_text())
                if doc["keys"] != keys:
                    raise RuntimeError("%s: the trips have changed since the pieces were made" % slug)
                base = np.array(doc["today"], dtype=np.int32)
                if not todo:
                    print("%s: done before" % slug, flush=True)
                    return base
            every = real(net, origins, dests, wanted, *rest)
            if not about.exists():
                base = every.minutes(net)
                part = about.with_suffix(".part")
                part.write_text(json.dumps({"keys": keys, "today": [int(x) for x in base]}, separators=(",", ":")))
                part.rename(about)
            first = np.concatenate([[0], np.cumsum([len(w) for w in wanted])]).astype(int)
            print("%s: %d homes, %d trips, %d lines to route, ready in %.0fs" % (slug, len(origins), len(keys), len(todo), time.time() - t0), flush=True)
            for n, (p, have, miss) in todo.items():
                t1, r = time.time(), named[n]

                def route(P, trips):
                    return P.minutes(r5_levers.apply(net, feed, fid, [{"lever": "timetable", "route": r, "trips": trips}])[0])
                asis = [(t, 0) for t in sorted(feed["trips"][feed["trips"]["route_id"] == r]["trip_id"])]
                none = have["none"].astype(np.int32) if "none" in have else route(every, [])
                have["none"] = none.astype(np.int16)
                full = route(every, sorted({x for t in list(miss.values()) + [asis] for x in t}))
                if (far(full) > far(base)).any() or (far(base) > far(none)).any():
                    raise RuntimeError("%s %s: today's minutes fall outside the bounds" % (slug, n))
                differs = none != full
                want = [[k for k in range(first[i], first[i + 1]) if differs[k]] for i in range(len(origins))]
                homes = [i for i, w in enumerate(want) if w]
                t2 = time.time()
                if homes:
                    at = np.concatenate([want[i] for i in homes]).astype(int)
                    some = real(net, [origins[i] for i in homes], dests, [[wanted[i][k - first[i]] for k in want[i]] for i in homes], *rest)
                for h, trips in sorted(miss.items()):
                    m = none.copy()
                    if homes:
                        m[at] = route(some, trips)
                    if (far(full) > far(m)).any() or (far(m) > far(none)).any():
                        raise RuntimeError("%s %s: a timetable's minutes fall outside the bounds" % (slug, n))
                    have[h] = m.astype(np.int16)
                t3 = time.time()
                if a.slow:
                    for h, trips in sorted(miss.items()):
                        if (route(every, trips) != have[h]).any():
                            raise RuntimeError("%s %s: the faster way differs" % (slug, n))
                    print("  SAME %s %s: %d timetables, faster %.0fs, slow %.0fs" % (slug, n, len(miss), t3 - t1, time.time() - t3), flush=True)
                part = p.with_name(p.stem + ".part.npz")
                np.savez_compressed(part, **have)
                os.replace(part, p)
                print("  %s %s: %d timetables, %d of %d homes, %d trips can change, bounds %.0fs, rest %.0fs" % (slug, n, len(miss), len(homes), len(origins), differs.sum(), t2 - t1, t3 - t2), flush=True)
            print("AREA %s: %d lines (%.0fs)" % (slug, len(todo), time.time() - t0), flush=True)
            return base

    r5_pairs.Pairs = Lines
    A.main()
    print("LINES_OK", flush=True)


if __name__ == "__main__":
    main()
