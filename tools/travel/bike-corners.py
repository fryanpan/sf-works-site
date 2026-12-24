#!/usr/bin/env python3
"""Who each corner suits when someone bikes across it (Furth 2026, in three classes), for the Comfort Map's Intersections view and the corridor maps. Writes site/data/comfort-map/bike-corners.json.

    ~/.venvs/sf-works-geo/bin/python tools/travel/bike-corners.py              # write the file
    ... bike-corners.py --check                                                # the checks on the file on disk
    ... bike-corners.py --points RAW.json                                      # refresh the trimmed DataSF k6qg-djmi copy
    ... bike-corners.py --corner "17th St" "Valencia St"                       # print one corner with every input

A trial layer. The method, its sources and its limits are in lib/bike_corners.py; this script finds each corner's inputs.
Nothing that counts trips may read the output (tools/travel/tests/test_bike_corners_kept_out.py). Fetches nothing of its
own: it reads the city's stop sign list (DataSF 4542-gpa3) from the copy analysis/crash-profiles/calm-inputs.py holds, and
asks the city only where there's no copy.
Run it after tools/travel/comfort-map.py --site: the corners are that map's own list, in its order.

Which crossings a corner has (one per street, its hardest leg):
  - a street counts if a bike can arrive on another street there, and if cars come toward the corner on it
  - a street signed as a ramp isn't rated (Furth has a separate table), and neither is its corner. The network leaves
    out most freeway ramps altogether, so a corner beside one can be harder than it shows
  - every car approach stops, and the corner isn't an all-way stop: the rider has priority, level 1
  - otherwise the street's traffic doesn't stop, and lib/bike_corners.py crossing_level() scores each leg
Inputs, the Comfort Map's own network (lib/comfort.py, lib/walk_comfort.py, lib/signal_sets.py):
  lanes    the crossed leg's through lanes, both halves of a divided street added
  traffic  vehicles a day both ways: data/extract/residential-traffic/blocks.json "daily" (a count, or a model's
           estimate with a range, lib/bike_corners.py daily_range()), else the typical figure for the street's class and lanes (comfort mot() over the file's k). The
           same at every time of day, since Furth's table takes a daily figure. The typical figure takes the 80% range
           of the block's own estimate in modelled.json. That file's figures are cut low on purpose for the side-street
           traffic map; this script reads only its range, never the cut figure
  stops    the city's stop sign list, as lib/comfort.py places it. A corner where every street has a stop sign and
           some approach has none isn't rated (stops_incomplete()): the list is most likely missing a sign
  speed    the 85th percentile: SFMTA's count, else the posted limit times the counted streets' ratio (signal_comfort
           s85())
  island   data/extract/bikeway-points/islands.json, the nine corners DataSF bp3t-bd4t lists. It gives no depth. A
           divided street's median isn't counted, since nobody has recorded whether a bike can wait there; the row
           says what level a median at least 6 ft deep would give ("alt")
Signals: the May 2024 signal list, and a bike signal on DataSF k6qg-djmi (data/extract/bikeway-points/points.json, placed by
place()), which means there is a signal even where that list has none yet. Every signal and all-way stop is rated without
its crossings (lib/bike_corners.py corner_result()).
Nothing to cross: a corner where the city lists a stop sign on a street whose every leg only leads away (lists_disagree())
isn't rated, since the sign says cars arrive there. Neither is one a ramp joins.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "lib"))
import argparse  # noqa: E402
import collections  # noqa: E402
import importlib.util  # noqa: E402
import json  # noqa: E402
import math  # noqa: E402

from lib import bike_corners as BC  # noqa: E402
from lib import signal_comfort as SC  # noqa: E402
from lib import sfdata  # noqa: E402
from lib import signal_sets as SS  # noqa: E402
from lib import walk_comfort as WC  # noqa: E402
from lib.stable import write_json  # noqa: E402

OUT = ROOT / "site/data/comfort-map/bike-corners.json"
CORNERS = ROOT / "site/data/comfort-map/corners.json"
CALM_INPUTS = ROOT / "analysis/crash-profiles/calm-inputs.py"
STREETS = ROOT / "site/data/street-roles/streets.json"
TRAFFIC = ROOT / "data/extract/residential-traffic/blocks.json"
POINTS = ROOT / "data/extract/bikeway-points/points.json"
ISLANDS = ROOT / "data/extract/bikeway-points/islands.json"
MODELLED = ROOT / "data/extract/residential-traffic/modelled.json"
MISSES = ROOT / "out/hin-cut-through/summary.json"   # how far the modelled traffic is from the counts
KINDS = {"PROTECTED INTERSECTION": "protected", "MIXING ZONE": "mixing", "BIKE SIGNAL": "bike_signal",
         "PROTECTED CORNER": "corner"}
NEAR_FT = 60          # a point this close to a corner is at it
PLANNED = ("PENDING SIGNAL", "PENDING SIGNAL - FLASHER", "FUTURE SIGNAL")   # the May 2024 signal list's unbuilt rows
RESULTS = ["off", "empty", "none"] + list(BC.RANK)   # the "r" column's codes
MAX_UNRATED = 0.03   # of the corners with a street to cross, the most that may have no color
SRC = {"measured": "count", "modelled": "model", "estimated": "share", "carried": "carried"}
SOURCES = {"count", "carried", "model", "share", "typical"}


def read(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


# ---------------------------------------------------------------- the city's list of corner designs
def trim_points(raw_path):
    """The raw k6qg-djmi pull's four corner designs, one row each, sorted by id."""
    raw = read(raw_path)
    rows = []
    for r in raw:
        if r.get("descript") in KINDS:
            lon, lat = r["shape"]["coordinates"]
            rows.append({"id": int(r["objectid"]), "cnn": r.get("cnn"), "kind": KINDS[r["descript"]],
                         "street1": r["street1"], "street2": r["street2"], "corner": r.get("corner"),
                         "year": int(r["install_yr"]) if r.get("install_yr") else None,
                         "lon": round(lon, 6), "lat": round(lat, 6)})
    rows.sort(key=lambda r: r["id"])
    loaded = max(r["data_loaded_at"] for r in raw)[:10]
    write_json(str(POINTS), {"source": BC.CITE_POINTS, "data_loaded": loaded, "all_rows": len(raw),
                             "rows_with_no_design": sum(1 for r in raw if not r.get("descript")), "rows": rows}, indent=0)
    print("wrote %s: %d of %d rows" % (POINTS, len(rows), len(raw)))


def place(rows, pts, names):
    """{row id: (corner or None, how)} for the list's rows. "exact": both streets meet within NEAR_FT of the point.
    "id": the row's intersection id is one an exact row fixed (its point or a name is off). "point": one of its streets
    is at the corner the point sits on, so the point is right and the other name is off or another name for it. "near":
    no corner at the point; the nearest within 150 ft on one of its streets (midblock rows beside a corner stay out).
    None: not at any corner we have, such as a midblock crossing."""
    xy = [SS.fxy(*p) if p else None for p in pts]

    def look(r):
        x, y = SS.fxy(r["lon"], r["lat"])
        want = {SS.street_key(s).lstrip("0") for s in (r["street1"], r["street2"])}
        got = []
        for p, q in enumerate(xy):
            if q and abs(q[0] - x) < 1500 and abs(q[1] - y) < 1500:
                have = {n.lstrip("0") for n in names.get(p, ())}
                got.append((math.hypot(q[0] - x, q[1] - y), p, len(want & have)))
        return sorted(got)
    seen, by_id = {}, {}
    for r in rows:
        seen[r["id"]] = look(r)
        both = [p for d, p, n in seen[r["id"]] if d <= NEAR_FT and n == 2]
        if both and r["cnn"]:
            by_id.setdefault(r["cnn"], both[0])
    out = {}
    for r in rows:
        got = seen[r["id"]]
        mid = "MID" in (r["street2"] or "").upper()
        both = [p for d, p, n in got if d <= NEAR_FT and n == 2]
        if both:
            out[r["id"]] = (both[0], "exact")
        elif r["cnn"] in by_id:
            out[r["id"]] = (by_id[r["cnn"]], "id")
        else:
            one = [p for d, p, n in got if d <= NEAR_FT and n]
            near = [p for d, p, n in got if d <= 150 and n and not mid]
            out[r["id"]] = (one[0], "point") if one else (near[0], "near") if near else (None, "off")
    return out


# ---------------------------------------------------------------- the network and its inputs
class Net:
    def __init__(self):
        import comfort
        self.streets = read(STREETS)
        net = comfort.load()
        sig = SS.read_rows()
        added, beacon = SS.comfort_controls(net.B, net.node_pts, net.signal, sig)
        net.signal |= added
        net.beacon, net.rrfb = beacon, SS.comfort_rrfb(net.B, net.node_pts, beacon, sig)
        self.net = WC.WalkCorners.attach(net)
        self.B = net.B
        self.pts = net.node_pts
        self.names = SS.corner_names(self.B)
        self.pending = SS.placed_nodes(self.B, self.pts, sig, PLANNED)
        lay = read(TRAFFIC)
        self.k = float(lay["k"])
        self.layer = {r["cnn"]: r for r in lay["blocks"]}
        self.around = {r["cnn"]: (r["lo"], r["hi"]) for r in read(MODELLED)["blocks"]}
        miss = read(MISSES)
        res = miss["champ_vs_count"]
        self.err = {"main": miss["main_streets"]["champ_vs_count"]["refit_since_2020"]["small_holdout"]["rule_error"],
                    "res": (res["ratio_p25"] * res["scale_applied"], res["ratio_p75"] * res["scale_applied"])}
        self.ridden = [not net.walk_role[i] and not self.B["name"][i].endswith(" RAMP") and net.score(i, "bike") is not None
                       for i in range(net.n)]

    def daily(self, k):
        """(vehicles a day both ways, where from, low, high) for block k."""
        r = self.layer.get(self.B["cnn"][k], {})
        if r.get("daily") is not None:
            src, adt, low, high = SRC[r["kind"]], float(r["daily"]), None, None
            if src == "share" and r.get("low") is not None:
                low, high = r["low"] / self.k, r["high"] / self.k
            got = None if src == "count" else BC.daily_range(adt, src, r["road"] == "main", self.err, low, high)
        else:
            adt, src = self.net.mot(k) / self.k, "typical"
            got = BC.daily_range(adt, src, False, self.err, *self.around.get(self.B["cnn"][k], (None, None)))
        return (adt, src) + (got or (None, None))

    def legs_in(self, g, p):
        return [k for k in g if (k, p) not in self.net.outbound]

    def arm(self, arm):
        """One crossed leg's inputs, a divided street's halves together."""
        net = self.net
        figs = sorted((self.daily(k) for k in arm), key=lambda x: x[0])
        adt, src, lo, hi = figs[-1]
        if len(arm) == 1 and arm[0] in net.pairs:   # half of a divided street: one direction's traffic
            adt, lo, hi = adt / 2, lo and lo / 2, hi and hi / 2
        sp = max((SC.s85(net, k) for k in arm), key=lambda x: x[0])
        return {"lanes": sum(self.B["lanes"][k] for k in arm), "adt": adt, "adt_src": src, "lo": lo, "hi": hi,
                "mph": sp[0], "mph_src": sp[1], "median": len(arm) > 1 or arm[0] in net.pairs}

    def crossings(self, p, island=False):
        """One row per street a rider crosses at corner p: its hardest leg."""
        import calm
        net = self.net
        streets = net.corner_streets(p)
        out = []
        for key, g in streets.items():
            arrive = [k for kk, v in streets.items() if kk != key for k in v
                      if self.ridden[k] and (k, p) not in net.outbound]
            if not arrive or net.no_cars(g):
                continue
            coming = self.legs_in(g, p)
            if not coming:
                continue   # cars only leave on it
            row = {"street": self.B["name"][g[0]]}
            stopped = [k for k in coming if (k, p) in net.stopped]
            if len(stopped) == len(coming):
                out.append(dict(row, kind="priority", level=1))
                continue
            if key.endswith(" RAMP"):
                out.append(dict(row, kind="ramp", level=None, why="ramp"))
                continue
            trail = all(net.car_free_path(k) for k in arrive)
            legs = []
            for arm in calm.street_arms([k for k in g if k not in stopped], net.pairs):
                a = self.arm(arm)
                if not a["lanes"]:
                    continue
                isl = "unknown" if island else None
                def level(adt, a=a, isl=isl):
                    if trail:
                        return BC.trail_level(a["lanes"], adt, a["mph"], p in net.rrfb, isl)
                    return BC.crossing_level(a["lanes"], adt, a["mph"], isl)
                a["level"] = level(a["adt"])
                a["alt"] = BC.crossing_level(a["lanes"], a["adt"], a["mph"], BC.DEEP_FT) if a["median"] else None
                a["range"] = [level(x) for x in (a["lo"], a["hi"])] if a["lo"] is not None else None
                legs.append(a)
            if legs:
                top = max(legs, key=lambda a: (a["level"], a["adt"]))
                # the street's range is its hardest leg's at each end; a counted leg is the same at both
                ends = [max((a["range"] or [a["level"]] * 2)[e] for a in legs) for e in (0, 1)]
                top["range"] = ends if any(a["range"] for a in legs) else None
                out.append(dict(row, kind="gap", island=island, **top))
        return sorted(out, key=lambda r: (-(r["level"] or 0), -(r.get("adt") or 0), r["street"]))

    def stops(self, p):
        """{street key: (approaches with a stop sign, approaches)} for the streets cars arrive on at corner p."""
        out = {}
        for key, g in self.net.corner_streets(p).items():
            coming = [] if self.net.no_cars(g) else self.legs_in(g, p)
            if coming:
                out[key] = (sum(1 for k in coming if (k, p) in self.net.stopped), len(coming))
        return out

    def meet(self, p):
        return BC.streets_meet([self.B["name"][k] for k in self.net.at[p] if not self.net.walk_role[k]])

    def ramp(self, p):
        return any(self.B["name"][k].endswith(" RAMP") for k in self.net.at[p])

    def lists_disagree(self):
        """The corners where the city lists a stop sign for traffic our one-way data says never arrives: a sign on a
        street whose every leg there only leads away, or one calm-inputs.py could only match to such a leg."""
        sp = importlib.util.spec_from_file_location("calm_inputs", CALM_INPUTS)
        CI = importlib.util.module_from_spec(sp)
        sp.loader.exec_module(CI)
        signs = collections.defaultdict(set)   # corner CNN -> the street names on its signs
        for r in sfdata.fetch("4542-gpa3", select="cnn,street,x_street,st_facing,status", floor=10000).rows:
            if r.get("status") != "L" and r.get("street"):
                signs[CI.cnn(r.get("cnn"))].add(r["street"])
        out = {p for k, p in self.net.stopped & self.net.outbound}
        for p, c in CI.network(self.B)[0].items():
            for g in self.net.corner_streets(p).values():
                if all((k, p) in self.net.outbound for k in g) and any(CI.same_street(s, self.B["name"][g[0]]) for s in signs.get(c, ())):
                    out.add(p)
        return out


def build():
    N = Net()
    disagree = N.lists_disagree()
    nodes = read(CORNERS)["node"]
    P = read(POINTS)
    placed = place(P["rows"], N.pts, N.names)
    designs = collections.defaultdict(list)
    for r in P["rows"]:
        p, _how = placed[r["id"]]
        if p is not None:
            designs[p].append(r)
    isl_doc = read(ISLANDS)
    isl = set()
    for r in isl_doc["corners"]:
        x, y = SS.fxy(r["lon"], r["lat"])
        d, p = min((math.hypot(q[0] - x, q[1] - y), p) for p, q in ((p, SS.fxy(*c)) for p, c in enumerate(N.pts) if c))
        if d > NEAR_FT:
            sys.exit("bike-corners: no corner within %d ft of the island at %s" % (NEAR_FT, r))
        isl.add(p)
    names = sorted({n for n in N.B["name"] if n})
    nix = {n: i for i, n in enumerate(names)}
    res, why, rows, st = [], [], [], []
    full = {}
    for p in nodes:
        control = N.net.corner_control(p)
        if any(r["kind"] == "bike_signal" for r in designs.get(p, [])):
            control = "signal"
        cr = N.crossings(p, p in isl)
        r, basis = BC.corner_result(cr, control, p in N.pending, BC.stops_incomplete(N.stops(p).values()),
                                    N.ramp(p), p in disagree, N.meet(p))
        full[p] = {"control": control, "result": r, "basis": basis, "crossings": cr}
        res.append(RESULTS.index(r))
        why.append(BC.BASIS.index(basis))
        rows.append([row_cell(c, nix) for c in cr] if basis == "crossing" else None)
        st.append(sorted(nix[s] for s in {N.B["name"][k] for k in N.net.at[p] if N.B["name"][k]}))
    rated = [full[p]["crossings"] for p in nodes if full[p]["basis"] == "crossing"]
    meta = {
        "cite": {"level": BC.CITE_LEVEL, "all_way": BC.CITE_BNA, "points": BC.CITE_POINTS},
        "read": {"points": P["data_loaded"], "islands": isl_doc["read"], "signals": "2024-05-28"},
        "counts": {"corners": len(nodes), "by_result": {k: sum(1 for x in res if RESULTS[x] == k) for k in RESULTS},
                   "basis": {b: sum(1 for x in why if BC.BASIS[x] == b) for b in BC.BASIS},
                   "estimated": sum(1 for x in rated if x[0]["kind"] == "gap" and x[0]["adt_src"] != "count"),
                   "estimate_could_change_class": sum(1 for x in rated if len({BC.CLASS[e] for e in ends(x)}) > 1),
                   "planned_signal_harder_without_it": sum(1 for p in nodes if full[p]["basis"] == "pending" and
                                                           max(c["level"] or 0 for c in full[p]["crossings"]) > 2)},
    }
    return {"meta": meta, "results": RESULTS, "why_codes": list(BC.BASIS), "names": names,
            "control": [["uncontrolled", "side_stop", "all_way", "signal"].index(full[p]["control"]) for p in nodes],
            "node": nodes, "pt": [[round(N.pts[p][0] * 1e5), round(N.pts[p][1] * 1e5)] for p in nodes],
            "r": res, "why": why, "x": rows, "s": st}, full, N


def ends(crossings):
    """[the corner's level at the low end of its crossings' traffic, and at the high end]."""
    return [max((c.get("range") or [c["level"]] * 2)[e] for c in crossings if c["level"]) for e in (0, 1)]


def row_cell(c, nix):
    """[street, level, "gap" or "priority", lanes, vehicles a day to the nearest 10, its source, mph, island (1) or not,
    the level with a 6 ft median or 0, [level at the low and high traffic figure] or 0]"""
    base = [nix[c["street"]], c["level"], c["kind"]]
    if c["kind"] != "gap":
        return base
    return base + [c["lanes"], int(round(c["adt"], -1)), c["adt_src"], int(round(c["mph"])), int(c["island"]),
                   c["alt"] or 0, c.get("range") or 0]


def checks(d):
    bad = []
    n = len(d["node"])
    for k in ("pt", "control", "r", "why", "x", "s"):
        if len(d[k]) != n:
            bad.append("%s has %d rows for %d corners" % (k, len(d[k]), n))
    if len(set(d["node"])) != n:
        bad.append("a corner is listed twice")
    if d["node"] != read(CORNERS)["node"]:
        bad.append("the corners differ from corners.json; rerun after comfort-map.py --site")
    got = [d["results"][x] for x in d["r"]]
    for i in range(n):
        basis = d["why_codes"][d["why"][i]]
        if basis in ("signal", "all_way") and got[i] != "fine":
            bad.append("corner %d: a signal or all-way stop that isn't fine" % d["node"][i])
        if (basis == "crossing") != bool(d["x"][i]):
            bad.append("corner %d: crossings without a rating from them, or the other way round" % d["node"][i])
        if d["x"][i] and BC.CLASS[max(x[1] for x in d["x"][i])] != got[i]:
            bad.append("corner %d: its class isn't its hardest crossing's" % d["node"][i])
        for x in d["x"][i] or []:
            if x[2] != "gap":
                continue
            if x[5] not in SOURCES:
                bad.append("corner %d: traffic from no known source" % d["node"][i])
            if x[5] in ("model", "share") and not x[9]:
                bad.append("corner %d: estimated traffic with no range" % d["node"][i])
            if x[9] and not x[9][0] <= x[1] <= x[9][1]:
                bad.append("corner %d: a level outside its own range" % d["node"][i])
    drawn, unrated = sum(1 for r in got if r not in ("off", "empty")), got.count("none")
    if unrated > MAX_UNRATED * drawn:
        bad.append("%d of %d corners with a street to cross have no color" % (unrated, drawn))
    for k, floor in (("fine", 5000), ("confident", 100), ("assertive", 50)):
        if got.count(k) < floor:
            bad.append("only %d corners are %s" % (got.count(k), k))
    return bad


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--points", metavar="RAW")
    ap.add_argument("--corner", nargs=2)
    a = ap.parse_args()
    if a.points:
        return trim_points(a.points)
    if a.check:
        d = read(OUT)
    else:
        d, full, N = build()
    if a.corner:
        want = {SS.street_key(s).lstrip("0") for s in a.corner}
        for p, f in full.items():
            if want <= {x.lstrip("0") for x in N.names[p]}:
                print(p, json.dumps(f, indent=1, default=str))
        return
    bad = checks(d)
    for b in bad[:20]:
        print("CHECK FAILED:", b, file=sys.stderr)
    if bad:
        sys.exit(1)
    if not a.check:
        write_json(str(OUT), d, separators=(",", ":"), sort_keys=True)
    print(json.dumps(d["meta"]["counts"], indent=1))


if __name__ == "__main__":
    main()
