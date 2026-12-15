"""Injuries before and after SF's 33 speed camera locations, by blocks out from the camera, along the camera's street alone and along every street.

    python3 tools/street-safety/speed-camera-distance-bands.py   # writes data/extract/speed-cameras/camera-distance-bands.json

Bryan's question (2026-11-10): should the "within about two blocks"
of the camera figure run along the enforced street only, or along both streets, and does the effect reach further?

The brief's figure (people hurt near the cameras fell 13%, ratio 0.87 against the rest of the city) came from
an earlier working script. Its "two blocks" is a street-network area, not a radius: the camera's block, every
block touching the camera block's two corners (the next block along the camera street and the first block of each
cross street), and one more block straight on along each of those streets. This script rebuilds that method from the
same cached inputs and checks it reproduces the published counts (682 to 600, ratio 0.87, 0.75 to 1.00) before it
reports anything else. It then counts the same people in bands, one block at a time out to BANDS blocks, two ways:

  street  the camera's own street only: its block (both carriageways of a divided street), then the next block along
          the same street in each direction, and so on, with crashes at the street's own intersections. Crashes
          midblock on a cross street are left out.
  both    the brief's definition carried further: the camera street and each cross street at the camera block's two
          corners, k blocks out along each.

A "block" is one centerline segment (CNN) of DataSF 3psu-pn9h, as in the brief; a block cut by an alley or a T
junction is two segments, so "6 blocks" is six segments and can be shorter on the ground. Band 0 is the camera's own
block and its two corners.

Everything else is the brief's method unchanged: DataSF nwes-mmgh injured victims (No Injury left out), snapped to
the nearest surface centerline within 150 ft, an intersection crash (or one within 50 ft of a node) held at the node;
each location's before and after windows of equal length from its first day in DataSF d5uh-bk84 (about 17 months
each, to the data's last full month); a Mantel-Haenszel ratio over the 33 locations against the rest of the city in
the same windows; a bootstrap 95% interval that resamples crashes (BOOT reps, fixed seed); p from the bootstrap's
spread of the log ratio; a placebo one window earlier. A person near two locations counts once, split evenly across
the locations where they sit in the nearest band. For the band series the rest of the city is everything outside
every location's widest `both` area (BANDS blocks), so no camera's surroundings sit in the comparison (pipeline review
2026-11-10: the brief's comparison, outside only the location's own two blocks, is about a quarter other cameras'
surroundings). Each band also carries `wide`, the comparison outside only its own location's area. The reproduction
uses the brief's own comparison. Within two blocks also carries `vsPre`, the after window against the window before
the before window, because the before window ran high near the cameras (placebo above 1).

Because a block is a segment, band k is not a fixed distance: alleys split blocks, divided streets drift out of step
and bands stop where a street changes name. The `streetFt` and `bothFt` versions count the same people by straight-
line distance from the nearest camera point in BIN_FT bins instead.

Direction split (`direction` in the output; Bryan, 2026-11-10: which street the
cameras face down, and how far the drop reaches along that direction). Each of the 56 cameras is its own stratum, with
its location's windows and camera-free comparison. Its block (the nearest segment of its street, plus a divided street's
other carriageway) is band 0, cut at the camera point across the block's axis, pointed the compass way its d5uh-bk84
label (NB, SB, EB, WB) says. `down` is ahead of the camera in its direction of travel, `up` behind it, each walked
DIR_BANDS blocks along the camera street from the block's ends on that side. A person reachable both ways goes to the
nearer, on a tie to the side of the camera point they sit on. Pooling: at a two-camera location the EB camera's
downstream is the WB camera's upstream, so the same person is counted once in `down` (for one camera) and once in `up`
(for the other); within each series a person counts once, split across strata where their band is lowest, as above.
Because of that mirror, `down` and `up` differ only at the 10 single-camera locations (`oneWay` pools just those).
`downDrv` and `upDrv` keep only people in crashes with a driver on the camera street heading the camera's way (DataSF
8gtc-pjc6 parties, street_of_travel and dir_of_travel): drivers who have passed the camera against drivers approaching
it, which separates the two directions at two-camera locations too.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import collections, datetime, json, math, os, re, sys

ROOT = paths.ROOT
import numpy as np  # noqa: E402
import sfdata  # noqa: E402

OUT = os.path.join(ROOT, "data", "extract", "speed-cameras", "camera-distance-bands.json")
NODE_FT, SNAP_FT, PAIR_FT, CELL, CAM_PAIR_FT = 50, 150, 160, 500, 3000
WINDOW_YEARS = 3
BANDS = 6
DIR_BANDS = 20   # the direction split runs to twenty blocks out along the camera street
COMPASS = {"NB": (0, 1), "SB": (0, -1), "EB": (1, 0), "WB": (-1, 0)}
TRAVEL = {"NB": "North", "SB": "South", "EB": "East", "WB": "West"}
BIN_FT = 500   # straight-line distance bins from the camera point, for the Ft versions
# The brief pairs a divided street's two carriageways by segment midpoints within PAIR_FT, and its midpoint function
# returns a segment's first node whenever no single vertex-to-vertex piece reaches halfway. That moves the site at
# three locations (Broadway, Ocean Ave, Bayshore Blvd). Default: the brief's rule, so the figures stay comparable;
# --true-midpoint runs the corrected rule as a sensitivity check and writes no file.
TRUE_MIDPOINT = "--true-midpoint" in sys.argv
BOOT, BOOT_SEED = 2000, 20261020
GROUPS = ("all", "ped")
FT_LAT = 364000.0
FT_LON = FT_LAT * math.cos(math.radians(37.76))
SEVERE = {"Severe Injury", "Fatal Injury"}
D = datetime.date
INF = 99
# the brief's published pooled figure for people hurt within two blocks (the brief's camera pool "near")
BRIEF = {"before": 682, "after": 600, "rr": 0.87}


def xy(lon, lat):
    return ((lon + 122.44) * FT_LON, (lat - 37.76) * FT_LAT)


def norm(s):
    """Centerline spelling: no apostrophes, zero-padded numbered streets, BAY SHORE."""
    s = s.upper().replace("'", "").replace(".", "").strip()
    s = re.sub(r"\b(\d)(ST|ND|RD|TH)\b", r"0\1\2", s)
    s = s.replace("BAYSHORE", "BAY SHORE").replace("GREAT HIGHWAY", "GREAT HWY")
    return re.sub(r"\s+", " ", s)


SUFFIX = {"ST", "STREET", "AVE", "AV", "AVENUE", "BLVD", "BOULEVARD", "WAY", "DR", "DRIVE", "RD", "ROAD"}


def base(s):
    """A street's name without its type or a leading THE, so a party's "MISSION STREET" matches "MISSION ST"."""
    w = [t for t in norm(s).split() if t != "THE"]
    while len(w) > 1 and w[-1] in SUFFIX:
        w.pop()
    return " ".join(w)


def seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    with np.errstate(divide="ignore", invalid="ignore"):
        t = np.where(L2 > 0, ((px - ax) * dx + (py - ay) * dy) / np.where(L2 > 0, L2, 1), 0.0)
    t = np.clip(t, 0, 1)
    return np.hypot(px - (ax + t * dx), py - (ay + t * dy))


class Streets(object):
    """Active centerlines as a graph, the same query and rules as the brief's method."""

    def __init__(self):
        C = sfdata.fetch("3psu-pn9h", select="cnn,streetname,street,st_type,f_st,t_st,f_node_cnn,t_node_cnn,classcode,layer,oneway,line",
                         where="active='true'", floor=15000)
        self.fetched = C.fetched_on.isoformat()
        self.seg, self.node_xy, self.at_node, self.by_street = {}, {}, collections.defaultdict(set), collections.defaultdict(list)
        grid = collections.defaultdict(list)
        for r in C.rows:
            if not r.get("line") or not r.get("f_node_cnn") or not r.get("t_node_cnn"):
                continue
            cnn = int(float(r["cnn"]))
            g = r["line"] if isinstance(r["line"], dict) else json.loads(r["line"].replace("'", '"'))
            lines = [g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]
            P = [xy(*p) for ln in lines for p in ln]
            f, t = int(float(r["f_node_cnn"])), int(float(r["t_node_cnn"]))
            s = {"cnn": cnn, "street": norm(r.get("streetname") or ""), "f": f, "t": t, "P": P,
                 "ft": sum(math.dist(a, b) for a, b in zip(P, P[1:])), "layer": r.get("layer") or ""}
            L = [math.dist(a, b) for a, b in zip(P, P[1:])]
            half, run, mid = sum(L) / 2, 0.0, P[0]
            for (a, b), l in zip(zip(P, P[1:]), L):
                if l and run + l >= half:
                    u = (half - run) / l
                    mid = (a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1])); break
                if TRUE_MIDPOINT:
                    run += l   # the brief's midpoint never advances `run`, so a bent segment's "midpoint" is its first node
            s["mid"] = mid
            self.seg[cnn] = s
            self.node_xy.setdefault(f, P[0]); self.node_xy.setdefault(t, P[-1])
            self.at_node[f].add(cnn); self.at_node[t].add(cnn)
            self.by_street[s["street"]].append(cnn)
            if s["layer"].startswith(("FREEWAYS", "PAPER", "PSEUDO")):
                continue
            for a, b in zip(P, P[1:]):
                for cx in range(int(min(a[0], b[0]) // CELL), int(max(a[0], b[0]) // CELL) + 1):
                    for cy in range(int(min(a[1], b[1]) // CELL), int(max(a[1], b[1]) // CELL) + 1):
                        grid[(cx, cy)].append((a[0], a[1], b[0], b[1], cnn))
        self.cells = {k: np.array(v) for k, v in grid.items()}

    def nearest(self, x, y):
        cx, cy = int(x // CELL), int(y // CELL)
        best = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                A = self.cells.get((cx + dx, cy + dy))
                if A is None:
                    continue
                d = seg_dist(x, y, A[:, 0], A[:, 1], A[:, 2], A[:, 3])
                i = int(np.argmin(d))
                if best is None or d[i] < best[1]:
                    best = (int(A[i, 4]), float(d[i]))
        if best is None:
            return None
        s = self.seg[best[0]]
        nf, nt = math.dist((x, y), self.node_xy[s["f"]]), math.dist((x, y), self.node_xy[s["t"]])
        return best[0], best[1], (s["f"] if nf <= nt else s["t"]), min(nf, nt)

    def bands(self, site_segs, site_nodes, k, cross):
        """Band of each segment and node out to k blocks. Band 0 is the site's segments and end nodes. With cross, band
        1 is every segment at a site node; otherwise only the site street's segments there. Each later band continues
        each segment of the band before along its own street, from its far end."""
        sb = {c: 0 for c in site_segs}
        nb = {n: 0 for n in site_nodes}
        street = {self.seg[c]["street"] for c in site_segs}
        prev = set(site_segs)
        for j in range(1, k + 1):
            cur = set()
            for c in prev:
                s = self.seg[c]
                for m in (s["f"], s["t"]):
                    if nb.get(m, INF) < j - 1:
                        continue   # the end we came in by
                    for c2 in self.at_node[m]:
                        if c2 in sb:
                            continue
                        st2 = self.seg[c2]["street"]
                        if j == 1 and (cross or st2 in street):
                            cur.add(c2)
                        elif j > 1 and st2 == s["street"]:
                            cur.add(c2)
            for c in cur:
                sb[c] = j
            for c in cur:
                for m in (self.seg[c]["f"], self.seg[c]["t"]):
                    nb.setdefault(m, j)
            prev = cur
        return sb, nb

    def walk(self, own, start, behind, k):
        """One direction along the camera street: band 0 is the `start` nodes (the camera block's ends on this side);
        band j is each same-street segment reached from the band j-1 frontier, and its far node. Never re-enters the
        camera block or passes a node on the other side (`behind`), so the walk can't loop back."""
        street = {self.seg[c]["street"] for c in own}
        sb, nb = {}, {m: 0 for m in start}
        seen, front = set(own), set(start)
        for j in range(1, k + 1):
            nxt = set()
            for m in sorted(front):
                for c in sorted(self.at_node[m]):
                    if c in seen or self.seg[c]["street"] not in street:
                        continue
                    seen.add(c); sb[c] = j
                    for m2 in (self.seg[c]["f"], self.seg[c]["t"]):
                        if m2 not in nb and m2 not in behind:
                            nb[m2] = j; nxt.add(m2)
            front = nxt
        return sb, nb


def victims():
    V = sfdata.fetch("nwes-mmgh", select="case_id_pkey,victim_id,victim_age,victim_degree_of_injury,victim_role,collision_datetime,"
                     "collision_time,tb_latitude,tb_longitude,primary_rd,secondary_rd,intersection,distance,ped_action,street_of_travel,"
                     "move_pre_acc,party_type,party_number_ckey,type_of_collision,vz_pcf_code", floor=80000)
    out, months = [], collections.Counter()
    for v in V.rows:
        if v.get("victim_degree_of_injury") in (None, "No Injury"):
            continue
        dts = v.get("collision_datetime") or ""
        try:
            la, lo = float(v["tb_latitude"]), float(v["tb_longitude"])
        except (KeyError, TypeError, ValueError):
            continue
        if not dts or not (37.6 < la < 37.85 and -122.53 < lo < -122.35):
            continue
        dd = D.fromisoformat(dts[:10])
        months[(dd.year, dd.month)] += 1
        if dd.year < 2021:
            continue   # the earliest placebo window opens in 2022; older rows can't enter any count
        out.append({"d": dd, "lon": lo, "lat": la, "role": v.get("victim_role"), "case": v.get("case_id_pkey"),
                    "ix": (v.get("intersection") or "").startswith("Intersection"),
                    "rds": {norm(v.get("primary_rd") or ""), norm(v.get("secondary_rd") or "")}})
    return out, months, V.fetched_on.isoformat(), len(V.rows)


def in_group(v, g):
    return g == "all" or (g == "ped" and v["role"] == "Pedestrian")


def main():
    S = Streets()
    V, months, vdate, nrows = victims()
    last = max(months)
    prior = [months[m] for m in sorted(months)[-13:-1]]
    END = (D(last[0], last[1], 1) + datetime.timedelta(days=31)).replace(day=1) - datetime.timedelta(days=1)
    if months[last] < 0.7 * min(prior):
        END = D(last[0], last[1], 1) - datetime.timedelta(days=1)

    unsnapped = 0
    for v in V:
        x, y = xy(v["lon"], v["lat"])
        n = S.nearest(x, y)
        if n is None or n[1] > SNAP_FT:
            v["seg"] = v["node"] = None; unsnapped += 1
            continue
        v["seg"] = n[0]
        v["node"] = n[2] if (v["ix"] or n[3] <= NODE_FT) else None

    # camera locations: the brief's grouping, by street and 3,000 ft
    cam = sfdata.fetch("d5uh-bk84", floor=1000)
    cams = {}
    for x in cam.rows:
        m = re.match(r"(NB|SB|EB|WB) (\d+) (.*)", x["location"])
        s = cams.setdefault(x["site_id"], {"id": x["site_id"], "street": norm(m.group(3)), "dir": m.group(1), "addr": m.group(2),
                                           "lon": float(x["longitude"]), "lat": float(x["latitude"]), "first": x["date"][:10]})
        s["first"] = min(s["first"], x["date"][:10])
    locs = []
    for s in sorted(cams.values(), key=lambda s: s["id"]):
        p = xy(s["lon"], s["lat"])
        for L in locs:
            if L["street"] == s["street"] and math.dist(p, xy(L["lon"], L["lat"])) <= CAM_PAIR_FT:
                L["cams"].append(s); L["first"] = min(L["first"], s["first"]); break
        else:
            locs.append({"street": s["street"], "lon": s["lon"], "lat": s["lat"], "first": s["first"], "cams": [s], "addr": s["addr"]})
    assert len(locs) == 33, len(locs)

    rows = []
    for L in locs:
        site_segs, cam_geo, cam_dir = set(), [], []
        for c0 in L["cams"]:
            px0, py0 = xy(c0["lon"], c0["lat"])
            cands = [(min(float(seg_dist(px0, py0, a[0], a[1], b[0], b[1])) for a, b in zip(S.seg[c]["P"], S.seg[c]["P"][1:])), c)
                     for c in S.by_street.get(L["street"], []) if len(S.seg[c]["P"]) > 1]
            dseg, cnn = min(cands)
            own = {cnn}
            for c in S.by_street.get(L["street"], []):
                if c != cnn and math.dist(S.seg[c]["mid"], S.seg[cnn]["mid"]) <= PAIR_FT:
                    own.add(c)
            site_segs |= own
            s = S.seg[cnn]
            # travel direction: the camera block's own axis, pointed the compass way the camera's label says
            ax, ay = S.node_xy[s["t"]][0] - S.node_xy[s["f"]][0], S.node_xy[s["t"]][1] - S.node_xy[s["f"]][1]
            n_ = math.hypot(ax, ay) or 1.0
            ax, ay = ax / n_, ay / n_
            cx_, cy_ = COMPASS[c0["dir"]]
            cosc = ax * cx_ + ay * cy_
            if cosc < 0:
                ax, ay, cosc = -ax, -ay, -cosc
            cam_dir.append({"site": c0["id"], "dir": c0["dir"], "xy": (px0, py0), "u": (ax, ay), "own": own, "cos": cosc})
            cam_geo.append({"site": c0["id"], "dir": c0["dir"], "address": "%s %s" % (c0["addr"], L["street"]), "offStreetFt": round(dseg),
                            "toCornerFt": round(min(math.dist((px0, py0), S.node_xy[s["f"]]), math.dist((px0, py0), S.node_xy[s["t"]]))),
                            "blockFt": round(s["ft"])})
        site_nodes = {S.seg[c]["f"] for c in site_segs} | {S.seg[c]["t"] for c in site_segs}
        start = D.fromisoformat(L["first"])
        days = min(round(WINDOW_YEARS * 365.25), (END - start).days + 1)
        span = datetime.timedelta(days=days)
        win = {"after": (start, start + span - datetime.timedelta(days=1)), "before": (start - span, start - datetime.timedelta(days=1)),
               "pre": (start - 2 * span, start - span - datetime.timedelta(days=1))}
        bnd = {"street": S.bands(site_segs, site_nodes, BANDS, cross=False), "both": S.bands(site_segs, site_nodes, BANDS, cross=True),
               "brief": S.bands(site_segs, site_nodes, 2, cross=True)}
        rows.append({"label": "%s, %s block" % (L["street"].title(), L["addr"]), "street": L["street"], "start": L["first"],
                     "camxy": [xy(c["lon"], c["lat"]) for c in L["cams"]],
                     "days": days, "win": win, "bnd": bnd, "cams": cam_geo,
                     "dirs": sorted({c["dir"] for c in L["cams"]}), "camdir": cam_dir})

    # one stratum per camera for the direction split: its own block (both carriageways of a divided street) is band 0,
    # cut at the camera point; down runs on from the block's ends ahead of the camera, up from the ends behind it
    CAMS = []
    for i, r in enumerate(rows):
        for c in r["camdir"]:
            nodes = {S.seg[x]["f"] for x in c["own"]} | {S.seg[x]["t"] for x in c["own"]}
            ahead = lambda q: (q[0] - c["xy"][0]) * c["u"][0] + (q[1] - c["xy"][1]) * c["u"][1]
            dn = {m for m in nodes if ahead(S.node_xy[m]) > 0}
            un = nodes - dn
            assert dn and un, (r["label"], c["dir"])
            CAMS.append(dict(c, row=i, street=r["street"], ahead=ahead, oneway=len(r["camdir"]) == 1, label=r["label"],
                             down=S.walk(c["own"], dn, un, DIR_BANDS), up=S.walk(c["own"], un, dn, DIR_BANDS)))
    assert len(CAMS) == 56, len(CAMS)
    assert min(c["cos"] for c in CAMS) > 0.3, min((c["cos"], c["label"]) for c in CAMS)   # Embarcadero, NB on a NW-running street, is lowest at 0.47

    def band_of(v, b):
        sb, nb = b
        x = sb.get(v["seg"], INF)
        if v["node"] is not None:
            x = min(x, nb.get(v["node"], INF))
        return x

    def window(v, r):
        for k, (a, b) in r["win"].items():
            if a <= v["d"] <= b:
                return k
        return None

    def side_band(v, c):
        """(down|up, band) for a person against one camera, or None if off its street within DIR_BANDS blocks."""
        seg, node = v["seg"], v["node"]
        if seg in c["own"]:
            if node is not None:
                return ("down", 0) if node in c["down"][1] else ("up", 0)
            return ("down", 0) if c["ahead"](xy(v["lon"], v["lat"])) > 0 else ("up", 0)
        best = []
        for side in ("down", "up"):
            sb, nb = c[side]
            k = min(sb.get(seg, INF), nb.get(node, INF) if node is not None else INF)
            if k < INF:
                best.append((k, side))
        if not best:
            return None
        best.sort()
        if len(best) == 2:   # reachable both ways (a loop or a divided street rejoining): nearer way, and on a tie the
            TIES[best[0][0] == best[1][0]] += 1   # side of the camera the crash point sits on
            if best[0][0] == best[1][0]:
                return ("down" if c["ahead"](xy(v["lon"], v["lat"])) > 0 else "up"), best[0][0]
        return best[0][1], best[0][0]

    TIES = collections.Counter()
    # crashes with a driver on the camera's street heading the camera's way (DataSF 8gtc-pjc6 parties)
    P = sfdata.fetch("8gtc-pjc6", select="case_id_pkey,party_number_ckey,party_type,street_of_travel,dir_of_travel", floor=100000)
    DRV = collections.defaultdict(set)
    for p_ in P.rows:
        if p_.get("party_type") == "Driver" and p_.get("dir_of_travel") in TRAVEL.values():
            DRV[p_.get("case_id_pkey")].add((base(p_.get("street_of_travel") or ""), p_["dir_of_travel"]))

    # where each person sits for each row and version; comparison counts per row
    W = collections.defaultdict(dict)   # (version, vi) -> {row: band}
    comp = {key: [{g: collections.Counter() for g in GROUPS} for _ in rows] for key in ("brief", "wide", "free")}
    for vi, v in enumerate(V):
        bbs = []
        for i, r in enumerate(rows):
            if v["seg"] is None:
                bb = {"street": INF, "both": INF, "brief": INF}
            else:
                bb = {ver: band_of(v, r["bnd"][ver]) for ver in ("street", "both", "brief")}
            for ver, x in bb.items():
                if x < INF:
                    W[(ver, vi)][i] = x
            # straight-line distance bins from the location's nearest camera point, for the people in each area
            dft = min(math.dist(xy(v["lon"], v["lat"]), p) for p in r["camxy"])
            k = int(dft // BIN_FT)
            if k <= BANDS:
                for ver in ("street", "both"):
                    if bb[ver] < INF:
                        W[(ver + "Ft", vi)][i] = k
            bbs.append(bb)
        if v["seg"] is not None:
            drv = DRV.get(v["case"], set())
            for ci, c in enumerate(CAMS):
                x = side_band(v, c)
                if x is None:
                    continue
                side, k = x
                W[(side, vi)][ci] = k
                if (base(c["street"]), TRAVEL[c["dir"]]) in drv:
                    W[(side + "Drv", vi)][ci] = k
        near_any = any(bb["both"] < INF for bb in bbs)
        for i, (r, bb) in enumerate(zip(rows, bbs)):
            w = window(v, r)
            if w:
                for g in GROUPS:
                    if in_group(v, g):
                        if bb["brief"] == INF:
                            comp["brief"][i][g][w] += 1
                        if bb["both"] == INF:
                            comp["wide"][i][g][w] += 1
                        if not near_any:
                            comp["free"][i][g][w] += 1

    def pooled(ver, select, g, compkey, tier=None, placebo=False, vs_pre=False, strata=None, keep=None):
        """MH ratio over strata for the people of version `ver` whose band (or tier(band)) is in `select`. A stratum is
        a location, or for the direction versions a camera (strata[i] names its location, for windows and comparison);
        `keep` limits the pool to some strata. A person counts once: split evenly across the strata where their band,
        or tier, is lowest."""
        strata = strata or list(range(len(rows)))
        nS = len(strata)
        ka, kb = ("before", "pre") if placebo else ("after", "pre") if vs_pre else ("after", "before")
        M_rows, cases = collections.defaultdict(lambda: np.zeros(2 * nS)), {}
        for (vv, vi), where in W.items():
            if vv != ver or not in_group(V[vi], g):
                continue
            t = {i: (tier(x) if tier else x) for i, x in where.items() if keep is None or i in keep}
            if not t:
                continue
            lo = min(t.values())
            if lo not in select:
                continue
            homes = [i for i, x in t.items() if x == lo]
            for i in homes:
                w = window(V[vi], rows[strata[i]])
                if w == ka:
                    M_rows[V[vi]["case"] or "v%d" % vi][i] += 1 / len(homes)
                elif w == kb:
                    M_rows[V[vi]["case"] or "v%d" % vi][nS + i] += 1 / len(homes)
        keys = sorted(M_rows)
        M = np.array([M_rows[k] for k in keys]) if keys else np.zeros((1, 2 * nS))
        c = np.array([comp[compkey][strata[i]][g][ka] for i in range(nS)], float)
        d = np.array([comp[compkey][strata[i]][g][kb] for i in range(nS)], float)
        if keep is not None:   # strata outside the pool carry no people and no comparison
            off = np.array([i not in keep for i in range(nS)])
            c[off] = d[off] = 0

        def mhv(a, b):
            N = a + b + c + d
            N = np.where(N == 0, 1, N)
            return (a * d / N).sum(-1) / np.maximum((b * c / N).sum(-1), 1e-9)
        obs = M.sum(0)
        a, b = obs[:nS], obs[nS:]
        o = {"before": round(float(b.sum()), 1), "after": round(float(a.sum()), 1), "crashes": len(keys)}
        if not (a.sum() and b.sum()):
            return o
        est = float(mhv(a, b))
        rng = np.random.default_rng(BOOT_SEED)   # seeded per call, so one pool gives one interval wherever it is asked for
        Wt = rng.multinomial(len(keys), np.full(len(keys), 1 / len(keys)), size=BOOT)
        B = Wt @ M
        bs = mhv(B[:, :nS], B[:, nS:])
        bs = bs[bs > 0]
        lo_, hi_ = np.percentile(bs, [2.5, 97.5])
        se = float(np.std(np.log(bs)))
        o.update(rr=[round(est, 3), round(float(lo_), 3), round(float(hi_), 3)],
                 p=round(math.erfc(abs(math.log(est)) / se / math.sqrt(2)), 4) if se > 0 else 1.0)
        return o

    out = {"about": __doc__.splitlines()[0], "victimsFetched": vdate, "victimRows": nrows, "streetsFetched": S.fetched,
           "camerasFetched": cam.fetched_on.isoformat(), "end": END.isoformat(), "unsnapped": unsnapped, "bands": BANDS}
    # 1. reproduce the brief: site plus two blocks, its own comparison and its tier rule (site first, then near)
    rep = {g: pooled("brief", {0, 1}, g, "brief", tier=lambda x: 0 if x == 0 else 1) for g in GROUPS}
    out["reproduce"] = rep
    if not TRUE_MIDPOINT:
        assert round(rep["all"]["before"]) == BRIEF["before"] and round(rep["all"]["after"]) == BRIEF["after"], rep["all"]
        assert round(rep["all"]["rr"][0], 2) == BRIEF["rr"], rep["all"]
    # 2. two blocks, both versions: against the camera-free city (main), the location's own outside (wide), and
    #    after against the window before the before window (vsPre), which steps over a high before window
    out["withinTwo"] = {ver: {g: dict(pooled(ver, {0, 1, 2}, g, "free"), wide=pooled(ver, {0, 1, 2}, g, "wide"),
                                      vsPre=pooled(ver, {0, 1, 2}, g, "free", vs_pre=True)) for g in GROUPS} for ver in ("street", "both")}
    # 3. bands and cumulative, both versions, plus straight-line BIN_FT bins from the camera inside each version's area
    out["band"], out["cumulative"] = {}, {}
    for ver in ("street", "both", "streetFt", "bothFt"):
        out["band"][ver], out["cumulative"][ver] = {}, {}
        for g in GROUPS:
            out["band"][ver][g] = [dict(pooled(ver, {k}, g, "free"), band=k, placebo=pooled(ver, {k}, g, "free", placebo=True),
                                        wide=pooled(ver, {k}, g, "wide")) for k in range(BANDS + 1)]
            out["cumulative"][ver][g] = [dict(pooled(ver, set(range(k + 1)), g, "free"), upTo=k) for k in range(BANDS + 1)]
    # 3b. direction split: one stratum per camera, down (ahead of its direction of travel) and up, bands 0..DIR_BANDS;
    #     Drv keeps only crashes with a driver on the camera street heading the camera's way. oneWay pools only the 10
    #     single-camera locations, where down and up are different stretches of street rather than mirror images
    cam_rows = [c["row"] for c in CAMS]
    one = {i for i, c in enumerate(CAMS) if c["oneway"]}
    out["direction"] = {"partiesFetched": P.fetched_on.isoformat(), "cameras": len(CAMS), "oneWayCameras": len(one), "bands": DIR_BANDS}
    for ver in ("down", "up", "downDrv", "upDrv"):
        out["direction"][ver] = {}
        for g in GROUPS:
            out["direction"][ver][g] = [dict(pooled(ver, {k}, g, "free", strata=cam_rows), band=k,
                                             placebo=pooled(ver, {k}, g, "free", strata=cam_rows, placebo=True),
                                             oneWay=pooled(ver, {k}, g, "free", strata=cam_rows, keep=one)) for k in range(DIR_BANDS + 1)]
            out["direction"][ver][g + "WithinTwo"] = pooled(ver, {0, 1, 2}, g, "free", strata=cam_rows)
    # checks on the split: ties (a person as close one way as the other), driver-direction match rate, and at
    # single-camera locations whether down + up add back to the street version's band
    dchk = {"ties": [TIES[True], TIES[True] + TIES[False]]}
    n_side = n_drv = n_any = 0
    for (ver, vi), where in W.items():
        if ver not in ("down", "up"):
            continue
        for ci in where:
            if window(V[vi], rows[CAMS[ci]["row"]]) in ("before", "after"):
                n_side += 1
                n_drv += ci in W.get((ver + "Drv", vi), {})
                n_any += any(st == base(CAMS[ci]["street"]) for st, _ in DRV.get(V[vi]["case"], ()))
    dchk["personCameraPairs"] = n_side
    dchk["withDriverOnCameraStreet"] = n_any
    dchk["withDriverHeadingCameraWay"] = n_drv
    add = [[0, 0] for _ in range(DIR_BANDS + 1)]
    for i, c in enumerate(CAMS):
        if not c["oneway"]:
            continue
        r = c["row"]
        for (ver, vi), where in W.items():
            if ver in ("down", "up") and i in where and window(V[vi], rows[r]) in ("before", "after"):
                add[where[i]][0] += 1
            if ver == "street" and r in where and where[r] <= DIR_BANDS and window(V[vi], rows[r]) in ("before", "after"):
                add[where[r]][1] += 1
    dchk["oneWayDownPlusUpVsStreet"] = add
    out["direction"]["checks"] = dchk
    # 4. checks: along-street people whose report names the camera street; the area each band covers
    chk = collections.Counter()
    for (ver, vi), where in W.items():
        if ver != "street":
            continue
        i = min(where, key=lambda j: (where[j], j))
        if window(V[vi], rows[i]) in ("before", "after"):
            chk["n"] += 1
            st = rows[i]["street"]
            chk["named"] += any(st in r or r in st for r in V[vi]["rds"] if r)
    out["checks"] = {"streetBandsNameCameraStreet": [chk["named"], chk["n"]]}
    miles = {ver: [0.0] * (BANDS + 1) for ver in ("street", "both")}
    for r in rows:
        for ver in ("street", "both"):
            for c, k in r["bnd"][ver][0].items():
                miles[ver][k] += S.seg[c]["ft"] / 5280
    out["checks"]["milesPerBand"] = {ver: [round(m, 1) for m in ms] for ver, ms in miles.items()}
    # each location's own counts by band (summed: a person near two locations shows at both), for finding what drives a band
    per = [{ver: [[0, 0] for _ in range(BANDS + 1)] for ver in ("street", "both")} for _ in rows]
    for (ver, vi), where in W.items():
        if ver not in ("street", "both"):
            continue
        for i, k in where.items():
            w = window(V[vi], rows[i])
            if w in ("before", "after"):
                per[i][ver][k][0 if w == "before" else 1] += 1
    out["locations"] = [{"label": r["label"], "start": r["start"], "days": r["days"], "directions": r["dirs"], "cameras": r["cams"],
                         "bandCounts": per[i]} for i, r in enumerate(rows)]
    if not TRUE_MIDPOINT:
        with open(OUT, "w") as f:
            json.dump(out, f, indent=1, sort_keys=True)
            f.write("\n")
    print("data to", END, "| victims fetched", vdate, "| unsnapped", unsnapped)
    print("reproduce brief (all):", rep["all"])
    for ver in ("street", "both", "streetFt", "bothFt"):
        for g in GROUPS:
            print("\n%s / %s   band: before after rr [lo hi] p   | cumulative" % (ver, g))
            for b_, c_ in zip(out["band"][ver][g], out["cumulative"][ver][g]):
                print("  %d  %7.1f %7.1f  %s p=%s  placebo %s  |  %7.1f %7.1f %s" % (b_["band"], b_["before"], b_["after"], b_.get("rr"), b_.get("p"),
                      b_["placebo"].get("rr"), c_["before"], c_["after"], c_.get("rr")))
    print("checks", out["checks"])
    for ver in ("down", "up", "downDrv", "upDrv"):
        for g in GROUPS:
            print("\n%s / %s   band: before after rr p  placebo | one-way only" % (ver, g))
            for b_ in out["direction"][ver][g]:
                print("  %d  %7.1f %7.1f  %s p=%s  placebo %s  |  %s %s %s" % (b_["band"], b_["before"], b_["after"], b_.get("rr"), b_.get("p"),
                      b_["placebo"].get("rr"), b_["oneWay"]["before"], b_["oneWay"]["after"], b_["oneWay"].get("rr")))
            print("  within two:", out["direction"][ver][g + "WithinTwo"])
    print("direction checks", out["direction"]["checks"])


if __name__ == "__main__":
    main()
