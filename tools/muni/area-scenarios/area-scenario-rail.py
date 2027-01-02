#!/usr/bin/env python3
"""The Muni planner's R5 runs with BART and Caltrain in the network, on the convenience map's own rail timetables. The map's
trips include them, so where many trips use BART, what more buses save has to be worked out with BART running too.

    python area-scenario-rail.py route BART.zip,CALTRAIN.zip area-scenario-lines.py [its arguments]
    python area-scenario-rail.py route BART.zip,CALTRAIN.zip area-scenario-plans.py [its arguments]
    python area-scenario-rail.py base BART.zip,CALTRAIN.zip LIBRARY PIECES OUT

route runs either script with the rail timetables beside Muni's. A rail timetable the convenience map wasn't routed on stops it. With
area-scenario-plans.py, a student's trip starts where the map starts it, at the block's street point that is fastest to
that school today, before and after the change. The line runs start from the block's middle point.

base puts a lever library on today's minutes with rail, from the pieces the line runs wrote, for the neighborhoods that have
them. Changes no line run replaces (speed, stops, a new route, trains and cable cars) keep the minutes they save on Muni
alone, taken off the new base. Then area-scenario-lines-merge.py puts the line runs in."""
import importlib.util
import json
import pathlib
import sys

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import r5_inputs as N  # noqa: E402
from lib import r5_pairs as P  # noqa: E402

OVER = 90.0   # a trip over 90 minutes counts as one of 90
MAP = ROOT / "site/data/convenience-map/data.json"


def hashes(files):
    return {pathlib.Path(f).name: N.sha(f) for f in files}


def check_map(files, text):
    """Stops when a rail timetable isn't one the map build read. text: the map's data file."""
    for name, h in hashes(files).items():
        if h not in text:
            raise SystemExit("CHECK FAILED: %s (%s) isn't the map's rail timetable" % (name, h))


def fastest_start(real):
    """A stand-in for r5_pairs.Pairs that starts each school trip from its block's fastest street point today."""
    import numpy as np

    class Pairs:
        def __init__(self, net, origins, dests, wanted, *rest):
            F = sys._getframe(2).f_locals   # area-scenario-library.py's own, two calls up
            F = F if "okey" in F else sys._getframe(1).f_locals.get("F", {})
            homes = [i for k, i in F["okey"] if k == "b"]
            self.order = None
            if len(origins) != len(homes) or not homes or any(d < F["nw"] for w in wanted for d in w):
                self.p = real(net, origins, dests, wanted, *rest)   # commute homes
                return
            pts = [(h, q) for h, i in enumerate(homes) for q in F["I"]["blocks"][i][2]]
            every = real(net, [q for _h, q in pts], dests, [wanted[h] for h, _q in pts], *rest).minutes(net)
            best, at, first, use = {}, 0, {}, {}
            for j, (h, _q) in enumerate(pts):
                first.setdefault(h, j)
                for d in wanted[h]:
                    m = every[at]
                    at += 1
                    if m != P.NONE and ((h, d) not in best or m < best[(h, d)][0]):
                        best[(h, d)] = (m, j)
            for h, w in enumerate(wanted):
                for d in w:
                    use.setdefault(best.get((h, d), (0, first[h]))[1], []).append((h, d))
            js = sorted(use)
            slot = {k: n for n, k in enumerate(k for j in js for k in use[j])}
            self.order = np.array([slot[(h, d)] for h, w in enumerate(wanted) for d in w], dtype=int)
            self.p = real(net, [pts[j][1] for j in js], dests, [[d for _h, d in use[j]] for j in js], *rest)

        def minutes(self, net):
            m = self.p.minutes(net)
            return m if self.order is None else m[self.order]
    return Pairs


def route(files, script, rest):
    check_map(files, MAP.read_text())
    net, rec = N.network, N.record
    N.network = lambda osm, gtfs, *a, **k: net(osm, list(gtfs) + files, *a, **k)
    N.record = lambda osm, gtfs, *a, **k: rec(osm, list(gtfs) + files, *a, **k)
    if script == "area-scenario-plans.py":
        P.Pairs = fastest_start(P.Pairs)
    spec = importlib.util.spec_from_file_location("run", pathlib.Path(__file__).with_name(script))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    sys.argv[1:] = rest
    m.main()


def rebase(L, K, rail):
    """A neighborhood's lever library L on the pieces' minutes with rail, K. rail: {file name: hash}. Changes L."""
    old = {q: dict(x) for q, x in L["base"].items()}

    def f(v):
        return OVER if v is None else float(v)
    if len(K["keys"]) != sum(len(x) for x in old.values()):
        raise SystemExit("CHECK FAILED: %s: other trips" % L["area"])
    slower = 0
    for k, m in zip(K["keys"], K["today"]):
        t, key = k.split("|", 1)
        q = {"w": "work", "h": "high"}[t]
        now = None if m < 0 else m
        slower += f(now) > f(old[q][key])
        L["base"][q][key] = now
    if slower:
        raise SystemExit("CHECK FAILED: %s: BART and Caltrain make %d trips slower today" % (L["area"], slower))
    for x in L["variants"].values():
        for q in x:
            for key, m in x[q].items():
                y = max(0.0, f(L["base"][q][key]) + f(m) - f(old[q][key]))
                x[q][key] = None if y > OVER else round(y, 1)
    for z in ("inputs", "inputs_read"):
        L["params"][z] = dict(sorted({**L["params"][z], **rail}.items()))
    return L


def base(files, lib, pieces, out):
    check_map(files, MAP.read_text())
    lib, pieces, out = map(pathlib.Path, (lib, pieces, out))
    out.mkdir(parents=True, exist_ok=True)
    for p in sorted(pieces.glob("*.json")):
        if p.name.endswith(".line.json"):
            continue
        L = rebase(json.loads((lib / p.name).read_text()), json.loads(p.read_text()), hashes(files))
        (out / p.name).write_text(json.dumps(L, separators=(",", ":"), sort_keys=True))
        print("%s: on today's minutes with rail" % p.stem)


if __name__ == "__main__":
    a = sys.argv[1:]
    if a[:1] == ["route"] and len(a) > 2:
        route(a[1].split(","), a[2], a[3:])
    elif a[:1] == ["base"] and len(a) == 5:
        base(a[1].split(","), a[2], a[3], a[4])
    else:
        sys.exit(__doc__)
