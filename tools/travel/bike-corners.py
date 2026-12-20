#!/usr/bin/env python3
"""Every corner's bike crossing level (Furth 2026) or surveyed share comfortable (Portland State), for the Comfort Map's Intersections view and the corridor maps. Writes site/data/comfort-map/bike-corners.json.

    ~/.venvs/sf-works-geo/bin/python tools/travel/bike-corners.py              # write the file
    ... bike-corners.py --check                                                # the checks on the file on disk
    ... bike-corners.py --points RAW.json                                      # refresh the trimmed DataSF k6qg-djmi copy
    ... bike-corners.py --corner "17th St" "Valencia St"                       # print one corner with every input

A trial layer. The method, its sources and its limits are in lib/bike_corners.py; this script finds each corner's inputs.
Nothing that counts trips may read the output (tools/travel/tests/test_bike_corners_kept_out.py). Fetches nothing.
Run it after tools/travel/comfort-map.py --site: the corners are that map's own list, in its order.

Which crossings a corner has (one per street, its hardest leg):
  - a street counts if a bike can arrive on another street there, and if cars come toward the corner on it
  - a street signed as a ramp isn't scored (Furth has a separate table), and neither is its corner. The network leaves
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
           some approach has none isn't scored (stops_incomplete()): the list is most likely missing a sign
  speed    the 85th percentile: SFMTA's count, else the posted limit times the counted streets' ratio (signal_comfort
           s85())
  island   data/extract/bikeway-points/islands.json, the nine corners DataSF bp3t-bd4t lists. It gives no depth. A
           divided street's median isn't counted, since nobody has recorded whether a bike can wait there; the row
           says what level a median at least 6 ft deep would give ("alt")
Designs at signals: DataSF k6qg-djmi (data/extract/bikeway-points/points.json), placed by place().
  - street1 is taken as the street with the design [our inference: it is on every row we could check]
  - a one-way protected lane: SFMTA's bikeway layer (data/extract/sfmta-bikeway/network.json) has a CLASS IV row on an
    approach, none marked CONTRAFLOW there (the layer draws a two-way track as a pair of rows, one contraflow), and not
    a two-way row on a one-way street
  - cars can turn right from that approach (the leg bearings and one-way directions)
  - the row is as new as the newest change SFMTA's bikeway layer records on the street's blocks there (changed()), and
    a protected intersection is on record as built with curbs (CURBS)
  - a bike signal on the list means there is a signal, even where the May 2024 signal list has none yet
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "lib"))
import argparse  # noqa: E402
import collections  # noqa: E402
import json  # noqa: E402
import math  # noqa: E402
import re  # noqa: E402

from lib import bike_corners as BC  # noqa: E402
from lib import paths  # noqa: E402
from lib import signal_comfort as SC  # noqa: E402
from lib import signal_sets as SS  # noqa: E402
from lib import walk_comfort as WC  # noqa: E402
from lib.stable import write_json  # noqa: E402

OUT = ROOT / "site/data/comfort-map/bike-corners.json"
CORNERS = ROOT / "site/data/comfort-map/corners.json"
STREETS = ROOT / "site/data/street-roles/streets.json"
TRAFFIC = ROOT / "data/extract/residential-traffic/blocks.json"
NETWORK = ROOT / "data/extract/sfmta-bikeway/network.json"
POINTS = ROOT / "data/extract/bikeway-points/points.json"
ISLANDS = ROOT / "data/extract/bikeway-points/islands.json"
MODELLED = ROOT / "data/extract/residential-traffic/modelled.json"
MISSES = ROOT / "out/hin-cut-through/summary.json"   # how far the modelled traffic is from the counts
# How protected intersections are built, where a document says: (street, listed in or after, built with curbs).
CURBS = [("VALENCIA ST", 2025, False)]   # BC.CITE_VALENCIA, page 13
KINDS = {"PROTECTED INTERSECTION": "protected", "MIXING ZONE": "mixing", "BIKE SIGNAL": "bike_signal",
         "PROTECTED CORNER": "corner"}
NEAR_FT = 60          # a point this close to a corner is at it
PLANNED = ("PENDING SIGNAL", "PENDING SIGNAL - FLASHER", "FUTURE SIGNAL")   # the May 2024 signal list's unbuilt rows
TURN_DEG = 50         # a leg this close to square right of the rider's heading is a right turn
WHYS = sorted(BC.WHY)
RESULTS = ["none", "1", "2", "3", "4", "protected", "mixing"]   # the "r" column's codes
SRC = {"measured": "count", "modelled": "model", "estimated": "share", "carried": "carried"}
ALONG = ("first", "stop", "none", "some")   # who goes first for a rider along the crossed street, see along()


def read(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def title(s):
    s = re.sub(r"\b0+(\d)", r"\1", s or "")
    return " ".join(w.lower() if w[:1].isdigit() else w[:1] + w[1:].lower() for w in s.split())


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
        self.lanes_iv, self.changed_yr = collections.defaultdict(list), {}
        for r in read(NETWORK)["records"]:
            if not r["CNN"]:
                continue
            cnn = str(int(r["CNN"]))
            self.changed_yr[cnn] = max(self.changed_yr.get(cnn, 0), r["INSTALL_YR"] or 0, r["UPDATE_YR"] or 0)
            if r["FACILITY_T"] == "CLASS IV":
                self.lanes_iv[cnn].append(r)
        RT = paths.load("residents-travel.py")
        self.bear = RT.leg_bearings(self.streets)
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
        stops = self.stops(p)
        for key, g in streets.items():
            arrive = [k for kk, v in streets.items() if kk != key for k in v
                      if self.ridden[k] and (k, p) not in net.outbound]
            if not arrive or net.no_cars(g):
                continue
            coming = self.legs_in(g, p)
            if not coming:
                continue   # cars only leave on it
            row = {"street": self.B["name"][g[0]], "along": self.along(key, stops)}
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

    @staticmethod
    def along(key, stops):
        """Who goes first for a rider along street `key`: "first" (cross traffic all has a stop sign and this street has
        none), "stop" (this street has the stop sign), "none" (no stop sign on the list here) or "some"."""
        mine, rest = stops.get(key, (0, 0)), [v for k, v in stops.items() if k != key]
        if not mine[0] and not any(a for a, _n in rest):
            return "none"
        if mine[1] and mine[0] == mine[1]:
            return "stop"
        return "first" if not mine[0] and rest and all(a == n for a, n in rest) else "some"

    # ---- the survey's conditions ----
    def one_way_lane(self, k):
        """Block k has a protected bike lane for one direction of travel on each side, not a two-way track."""
        rows = self.lanes_iv.get(self.B["cnn"][k], [])
        if not rows or any(r["CONTRAFLOW"] == "YES" for r in rows):
            return False
        return not (self.net.one_way(k) and k not in self.net.pairs and all(r["DIRECT"] == "2W" for r in rows))

    def right_turn(self, k, p):
        """Cars coming into p on block k can turn right."""
        head = self.bear[(k, p)][0] + math.pi
        for j in self.net.at[p]:
            if j == k or self.net.walk_role[j] or (self.net.one_way(j) and (j, p) not in self.net.outbound):
                continue
            off = (self.bear[(j, p)][0] - (head - math.pi / 2) + math.pi) % (2 * math.pi) - math.pi
            if abs(math.degrees(off)) <= TURN_DEG:
                return True
        return False

    def changed(self, p, street):
        """The newest year SFMTA's bikeway layer says it built or changed the bike lane on `street`'s blocks at p, or 0."""
        want = SS.street_key(street).lstrip("0")
        return max([self.changed_yr.get(self.B["cnn"][k], 0) for k in self.net.at[p]
                    if SS.street_key(self.B["name"][k]).lstrip("0") == want] or [0])

    def fit(self, p, street, signal, kind, listed):
        """survey_fit() for the approaches of `street` at corner p: None if any approach meets every condition.
        listed: the year of the city's newest row for this design here."""
        if listed and self.changed(p, street) > listed:
            return "stale"
        curbs = True
        if kind == "protected":
            curbs = next((c for s, yr, c in CURBS if s == street and (listed or 0) >= yr), None)
            if curbs is not True:
                return BC.survey_fit(signal, True, True, curbs=curbs)
        want = SS.street_key(street).lstrip("0")
        legs = [k for k in self.net.at[p] if SS.street_key(self.B["name"][k]).lstrip("0") == want and
                (k, p) not in self.net.outbound and not self.net.walk_role[k]]
        order = [None, "no_right_turn", "no_lane", "no_signal"]
        got = [BC.survey_fit(signal, self.one_way_lane(k), self.right_turn(k, p)) for k in legs]
        return min(got, key=order.index) if got else "no_lane"


def build():
    N = Net()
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
    names = sorted({n for n in N.B["name"] if n} | {r["street1"] for rs in designs.values() for r in rs})
    nix = {n: i for i, n in enumerate(names)}
    res, why, rows, des, st = [], [], [], [], []
    full = {}
    for p in nodes:
        control = N.net.corner_control(p)
        got = designs.get(p, [])
        if any(r["kind"] == "bike_signal" for r in got):
            control = "signal"
        ds = []
        for kind in sorted({r["kind"] for r in got}):
            same = [r for r in got if r["kind"] == kind]
            for street in sorted({r["street1"] for r in same}):
                mine = [r for r in same if r["street1"] == street]
                listed = max((r["year"] or 0 for r in mine), default=0)
                fit = N.fit(p, street, control == "signal", kind, listed) if kind in BC.SURVEY else None
                # an unrated design older than the lane is stale too; a bike signal's timing is unknown either way
                if kind == "corner" and listed and N.changed(p, street) > listed:
                    fit = "stale"
                ds.append({"kind": kind, "street": street, "why": fit, "changed": N.changed(p, street) if fit == "stale" else 0,
                           "corners": sorted({c.strip() for r in mine for c in (r["corner"] or "").split(",")
                                              if c.strip() in ("N", "S", "E", "W", "NE", "NW", "SE", "SW")})})
        cr = [] if control == "signal" else N.crossings(p, p in isl)
        r = BC.corner_result(cr, control, ds, p in N.pending, BC.stops_incomplete(N.stops(p).values()))
        full[p] = {"control": control, "result": r, "crossings": cr, "designs": ds}
        code = str(r["level"]) if r["kind"] == "level" else r["design"] if r["kind"] == "share" else "none"
        res.append(RESULTS.index(code))
        why.append(WHYS.index(r["why"]) if r["kind"] == "none" else -1)
        rows.append([row_cell(c, nix) for c in cr] if r["kind"] == "level" else None)
        des.append([[d["kind"], nix[d["street"]], d["corners"], d["why"], d["changed"]] for d in ds] or None)
        st.append(sorted(nix[s] for s in {N.B["name"][k] for k in N.net.at[p] if N.B["name"][k]}))
    off = [{"id": r["id"], "kind": r["kind"], "streets": title(r["street1"]) + " and " + title(r["street2"])}
           for r in P["rows"] if placed[r["id"]][0] is None or placed[r["id"]][0] not in set(nodes)]
    count = collections.Counter(RESULTS[x] for x in res)
    meta = {
        "levels": {str(k): v for k, v in BC.LEVELS.items()}, "survey": BC.SURVEY, "bike_signal_share": BC.BIKE_SIGNAL_SHARE,
        "cite": {"level": BC.CITE_LEVEL, "share": BC.CITE_SHARE, "points": BC.CITE_POINTS, "valencia": BC.CITE_VALENCIA},
        "read": {"points": P["data_loaded"], "bikeways": read(NETWORK)["fetched_on"], "islands": isl_doc["read"], "signals": "2024-05-28"},
        "counts": {"corners": len(nodes), "by_result": {k: count[k] for k in RESULTS},
                   "why": {w: sum(1 for x in why if x == i) for i, w in enumerate(WHYS)},
                   "points": len(P["rows"]), "points_placed": dict(sorted(collections.Counter(h for _p, h in placed.values()).items())),
                   "points_off_map": len(off),
                   "range_crosses_a_step": sum(1 for p in nodes if full[p]["result"]["kind"] == "level"
                                               and len(set(ends(full[p]["crossings"]))) > 1),
                   "estimated": sum(1 for p in nodes if full[p]["result"]["kind"] == "level" and full[p]["crossings"][0]["kind"] == "gap"
                                    and full[p]["crossings"][0]["adt_src"] != "count"),
                   "median_could_lower": sum(1 for p in nodes if full[p]["result"]["kind"] == "level" and full[p]["crossings"][0].get("alt")
                                             and full[p]["crossings"][0]["alt"] < full[p]["crossings"][0]["level"])},
        "off_map": off,
    }
    return {"meta": meta, "results": RESULTS, "why_codes": WHYS, "why_text": [BC.WHY[w] for w in WHYS], "names": names,
            "control": [["uncontrolled", "side_stop", "all_way", "signal"].index(full[p]["control"]) for p in nodes],
            "node": nodes, "pt": [[round(N.pts[p][0] * 1e5), round(N.pts[p][1] * 1e5)] for p in nodes],
            "r": res, "why": why, "x": rows, "d": des, "s": st}, full, N


def ends(crossings):
    """[the corner's level at the low end of its crossings' traffic, and at the high end]."""
    return [max((c.get("range") or [c["level"]] * 2)[e] for c in crossings if c["level"]) for e in (0, 1)]


def row_cell(c, nix):
    """[street, level or 0, "gap", "priority" or "ramp", along() for a rider on that street, lanes, vehicles a day to the nearest 10, its source, mph,
    its source, island (1) or not, the level with a 6 ft median or 0, [level at the low and high traffic figure] or 0]"""
    base = [nix[c["street"]], c["level"] or 0, c["kind"], c["along"]]
    if c["kind"] != "gap":
        return base
    return base + [c["lanes"], int(round(c["adt"], -1)), c["adt_src"], int(round(c["mph"])), c["mph_src"], int(c["island"]),
                   c["alt"] or 0, c.get("range") or 0]


def checks(d):
    bad = []
    n = len(d["node"])
    for k in ("pt", "control", "r", "why", "x", "d", "s"):
        if len(d[k]) != n:
            bad.append("%s has %d rows for %d corners" % (k, len(d[k]), n))
    if len(set(d["node"])) != n:
        bad.append("a corner is listed twice")
    if d["node"] != read(CORNERS)["node"]:
        bad.append("the corners differ from corners.json; rerun after comfort-map.py --site")
    for i in range(n):
        code = d["results"][d["r"][i]]
        if (code == "none") != (d["why"][i] >= 0):
            bad.append("corner %d: a reason with a result, or neither" % d["node"][i])
        if code in "1234" and (not d["x"][i] or str(max(x[1] for x in d["x"][i])) != code):
            bad.append("corner %d: its level isn't its hardest crossing" % d["node"][i])
    c = d["meta"]["counts"]["by_result"]
    if sum(c[str(k)] for k in (1, 2, 3, 4)) < 2000:
        bad.append("only %d corners have a level" % sum(c[str(k)] for k in (1, 2, 3, 4)))
    if not c["mixing"]:
        bad.append("no surveyed design placed")
    for i in range(n):
        for x in d["x"][i] or []:
            if x[3] not in ALONG:
                bad.append("corner %d: no word on who goes first" % d["node"][i])
            if x[2] == "gap" and x[6] in ("model", "share") and not x[11]:
                bad.append("corner %d: estimated traffic with no range" % d["node"][i])
            if x[2] == "gap" and x[11] and not x[11][0] <= x[1] <= x[11][1]:
                bad.append("corner %d: a level outside its own range" % d["node"][i])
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
