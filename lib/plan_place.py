"""Place a community plan's requests on DataSF street centerlines: intersections, corridors between cross streets, mid-block points; shared by the *-requests.py extractors.

One placement method, shared so every plan is placed the same way:

    from lib.plan_place import Place, feature, write_plan
    pl = Place()
    pt, note, approx = pl.intersection("Eddy St", "Jones St")
    ml, note, approx = pl.corridor("Golden Gate Ave", "Divisadero St", "Gough St")
    pt, note, approx = pl.block_mid("Turk St", "Fillmore St", "Webster St")   # a mid-block crossing

Every call returns (geometry coordinates, geocode note, approx flag), or (None, reason, None) when the
centerlines can't place it. Street names may be written as a plan prints them ("3rd Street", "Third St",
"Stockton"); norm() turns them into DataSF's upper-case names ("03RD ST", "STOCKTON ST"). A name with no
suffix that matches more than one street ("Geary" -> GEARY BLVD, GEARY ST) is resolved by the cross street
it meets, and the note says so.

An intersection is the centerline node the two streets share. Where they share more than one, the node
nearest `near` (a point or another intersection) is used, else the lowest node id, and approx is True.
A corridor is the walk along the street's own blocks between its corners with the two limit streets.
Anything placed by something other than an exact intersection or the named limits carries approx True.

KINDS is the legend vocabulary. The first eight are the Bayview file's; "transit" (bus lanes, signal
priority, stop consolidation along a line) and "street redesign" (road diets, streetscapes, plazas, shared
streets) were added 2026-11-16 for plans whose asks are corridor-wide, which makes ten, one per Observable 10
colour.

Geometry: DataSF street centerlines 3psu-pn9h, every row, read through lib/sfdata.py's cache
(data/socrata-cache/3psu-pn9h-c873c3a6a2b6.json), which fetches it on first use.
"""
import json
import math
import os
import re
from collections import defaultdict, deque

from shapely.geometry import LineString

R = os.path.dirname(os.path.dirname(os.path.abspath(__file__))) + os.sep
CENTERLINES = "3psu-pn9h"


def _centerline_rows(src):
    """Rows from a cache file path, or from lib/sfdata.py by dataset id (fetched and cached on first use)."""
    if os.path.exists(str(src)):
        return json.load(open(src))["rows"]
    import sys
    sys.path.insert(0, R + "lib")
    import sfdata
    return list(sfdata.fetch(src))

KINDS = ["crossing", "traffic calming", "bikeway", "bus stop", "sidewalk or walkway", "lighting", "parking",
         "quick-build", "transit", "street redesign"]

SUFFIX = {"STREET": "ST", "AVENUE": "AVE", "BOULEVARD": "BLVD", "DRIVE": "DR", "PLACE": "PL", "ROAD": "RD",
          "LANE": "LN", "TERRACE": "TER", "COURT": "CT", "ALLEY": "ALY", "CIRCLE": "CIR", "PLAZA": "PLZ",
          "WAY": "WAY", "ST.": "ST", "AVE.": "AVE", "BLVD.": "BLVD", "AV": "AVE", "STR": "ST", "HWY": "HWY"}
ORD = {"FIRST": 1, "SECOND": 2, "THIRD": 3, "FOURTH": 4, "FIFTH": 5, "SIXTH": 6, "SEVENTH": 7, "EIGHTH": 8,
       "NINTH": 9, "TENTH": 10, "ELEVENTH": 11, "TWELFTH": 12}


def _ordinal(n):
    n = int(n)
    suf = "TH" if 10 <= n % 100 <= 20 else {1: "ST", 2: "ND", 3: "RD"}.get(n % 10, "TH")
    return f"{n:02d}{suf}"


def ft(p, q):
    """Feet between two lon/lat points (flat-earth at SF's latitude)."""
    return math.hypot((p[0] - q[0]) * 288200, (p[1] - q[1]) * 364000)


def rnd(p):
    return [round(p[0], 5), round(p[1], 5)]


class Place:
    def __init__(self, path=CENTERLINES):
        self.rows = [r for r in _centerline_rows(path) if r.get("active") and r.get("line")]
        self.by_st = defaultdict(list)
        for r in self.rows:
            self.by_st[r["streetname"]].append(r)
        for st in self.by_st:
            self.by_st[st].sort(key=lambda r: r["cnn"])
        self.NODE = {}
        for r in self.rows:
            c = self.coords(r)
            self.NODE.setdefault(r["f_node_cnn"], c[0])
            self.NODE.setdefault(r["t_node_cnn"], c[-1])
        self.names = set(self.by_st)
        self.base = defaultdict(set)  # "GEARY" -> {"GEARY BLVD", "GEARY ST"}
        for n in self.names:
            parts = n.split()
            self.base[" ".join(parts[:-1]) if len(parts) > 1 else n].add(n)

    # ---- names
    def candidates(self, name):
        """DataSF street names a plan's written name can mean, best first."""
        s = name.upper().strip().replace("’", "'")
        s = re.sub(r"\s+", " ", re.sub(r"[,]", "", s))
        s = re.sub(r"^BAYSHORE\b", "BAY SHORE", s)  # DataSF spells it as two words
        if s in self.names:
            return [s]
        if s in ("EMBARCADERO", "THE EMBARCADERO"):
            return ["THE EMBARCADERO"]
        parts = s.split()
        if parts and parts[0] in ORD:
            parts[0] = _ordinal(ORD[parts[0]])
        m = re.match(r"^(\d+)(ST|ND|RD|TH)?$", parts[0]) if parts else None
        if m:
            parts[0] = _ordinal(m.group(1))
        if len(parts) > 1 and parts[-1] in SUFFIX:
            parts[-1] = SUFFIX[parts[-1]]
        s = " ".join(parts)
        if s in self.names:
            return [s]
        if s in self.base:
            # bare name: prefer ST, AVE, BLVD over the alleys and courts that share it
            order = ["ST", "AVE", "BLVD", "DR", "WAY", "RD", "LN", "PL", "TER", "CT", "ALY"]
            return sorted(self.base[s], key=lambda n: order.index(n.split()[-1]) if n.split()[-1] in order else 99)
        return []

    def norm(self, name):
        c = self.candidates(name)
        return c[0] if c else None

    def nice(self, name):
        n = self.norm(name) or name
        t = re.sub(r"\bMc([a-z])", lambda m: "Mc" + m.group(1).upper(), n.title())
        t = re.sub(r"\b0(\d)(St|Nd|Rd|Th)\b", lambda m: m.group(1) + m.group(2).lower(), t)
        return re.sub(r"\b(\d+)(St|Nd|Rd|Th)\b", lambda m: m.group(1) + m.group(2).lower(), t)

    # ---- graph
    @staticmethod
    def coords(r):
        g = r["line"]
        return g["coordinates"] if g["type"] == "LineString" else [p for c in g["coordinates"] for p in c]

    def nodes(self, st):
        return {n for r in self.by_st[st] for n in (r["f_node_cnn"], r["t_node_cnn"])}

    def _pair(self, a, b):
        """The DataSF names (A, B) for two written names that share a node, and a note if a bare name was resolved."""
        ca, cb = self.candidates(a), self.candidates(b)
        for x in ca:
            for y in cb:
                if self.nodes(x) & self.nodes(y):
                    note = None
                    if len(ca) > 1 or len(cb) > 1:
                        note = f"'{a}' / '{b}' read as {x} / {y}, the pair that meet"
                    return x, y, note
        return (ca[0] if ca else None), (cb[0] if cb else None), None

    def meet(self, a, b, near=None):
        """(node, multi-note) for the node DataSF names a and b share."""
        m = sorted(self.nodes(a) & self.nodes(b))
        if not m:
            return None, None
        if len(m) == 1:
            return m[0], None
        spread = max(ft(self.NODE[x], self.NODE[y]) for x in m for y in m)
        n = min(m, key=lambda x: ft(self.NODE[x], near)) if near else m[0]
        return n, (f"{self.nice(a)} and {self.nice(b)} meet at {len(m)} centerline nodes {spread:.0f} ft apart; drawn at the one "
                   + ("nearest the reference point" if near else "with the lower node id"))

    def _walk(self, st, s, t):
        adj = defaultdict(list)
        for r in self.by_st[st]:
            adj[r["f_node_cnn"]].append((r["t_node_cnn"], r))
            adj[r["t_node_cnn"]].append((r["f_node_cnn"], r))
        prev, q = {s: None}, deque([s])
        while q:
            u = q.popleft()
            for v, r in adj[u]:
                if v not in prev:
                    prev[v] = (u, r)
                    q.append(v)
        if t not in prev:
            return None
        segs, u = [], t
        while prev[u]:
            u, r = prev[u]
            segs.append(r)
        return segs[::-1]

    def blocks(self, st, a, b):
        """(segments, note) for the blocks of st between its corners with a and b; where a limit meets st at more than
        one node, the pair of corners giving the shortest walk by length."""
        S, A, n1 = self._pair(st, a)
        S2, B, n2 = self._pair(S or st, b)
        if not S or not A or not B:
            return None, f"no DataSF street for {[x for x, y in ((st, S), (a, A), (b, B)) if not y]}"
        sa, sb = sorted(self.nodes(S) & self.nodes(A)), sorted(self.nodes(S) & self.nodes(B))
        if not sa or not sb:
            return None, f"{self.nice(S)} does not meet {self.nice(A) if not sa else self.nice(B)} in the centerlines"
        best, best_len = None, None
        for s in sa:
            for t in sb:
                segs = self._walk(S, s, t)
                if segs:
                    n = sum(LineString(self.coords(r)).length for r in segs)
                    if best is None or n < best_len:
                        best, best_len = segs, n
        if not best:
            return None, f"no centerline path along {self.nice(S)} from {self.nice(A)} to {self.nice(B)}"
        notes = [n for n in (n1, n2) if n]
        if len(sa) > 1 or len(sb) > 1:
            notes.append(f"a limit street meets {self.nice(S)} at more than one node; the corners giving the shortest walk are used")
        return best, "; ".join(notes) or None

    # ---- placements: (coords, note, approx) or (None, reason, None)
    def intersection(self, a, b, near=None):
        A, B, n0 = self._pair(a, b)
        if not A or not B:
            return None, f"no DataSF street named {a if not A else b}", None
        if isinstance(near, tuple) and len(near) == 2 and isinstance(near[0], str):
            ref, _, _ = self.intersection(*near)
            near = ref
        n, multi = self.meet(A, B, near)
        if n is None:
            return None, f"{self.nice(A)} and {self.nice(B)} share no centerline node", None
        notes = [x for x in (n0, multi) if x]
        return rnd(self.NODE[n]), "; ".join(["intersection node in DataSF centerlines"] + notes), bool(multi)

    def corridor(self, st, a, b):
        segs, note = self.blocks(st, a, b)
        if not segs:
            return None, note, None
        approx = bool(note and "more than one node" in note)
        return ([[rnd(p) for p in self.coords(r)] for r in segs],
                "DataSF centerline blocks between the two limit streets" + (f"; {note}" if note else ""), approx)

    def midpoint(self, segs):
        """Point halfway along the blocks, each block turned to run on from the end of the one before."""
        pts = []
        for r in segs:
            c = list(self.coords(r))
            if pts:
                if ft(c[-1], pts[-1]) < ft(c[0], pts[-1]):
                    c = c[::-1]
            elif len(segs) > 1:
                nxt = self.coords(segs[1])
                if min(ft(c[0], nxt[0]), ft(c[0], nxt[-1])) < min(ft(c[-1], nxt[0]), ft(c[-1], nxt[-1])):
                    c = c[::-1]
            pts += c
        g = LineString(pts)
        p = g.interpolate(0.5, normalized=True)
        return rnd((p.x, p.y))

    def block_mid(self, st, a, b, why="the plan gives the block, not a spot"):
        segs, note = self.blocks(st, a, b)
        if not segs:
            return None, note, None
        return self.midpoint(segs), f"middle of {self.nice(st)} between {self.nice(a)} and {self.nice(b)}; {why}", True

    def whole(self, st, why="the plan names the street, not a block"):
        S = self.norm(st)
        if not S:
            return None, f"no DataSF street named {st}", None
        return self.midpoint(self.by_st[S]), f"middle of {self.nice(S)}; {why}", True

    def whole_line(self, st, why="the plan names the whole street"):
        S = self.norm(st)
        if not S:
            return None, f"no DataSF street named {st}", None
        return [[rnd(p) for p in self.coords(r)] for r in self.by_st[S]], f"every DataSF block of {self.nice(S)}; {why}", True


def feature(plan, fid, name, kind, source, page, geom, note, approx, **extra):
    """One request as a GeoJSON feature in the shared schema. geom is a point [x, y] or a list of lines."""
    assert kind in KINDS, kind
    gtype = "Point" if isinstance(geom[0], (int, float)) else "MultiLineString"
    props = {"id": f"{plan['id']}:{fid}", "plan_id": plan["id"], "plan": plan["title"], "year": plan["year"],
             "name": name, "kind": kind, "source": source, "page": page, "geocode": note, "approx": bool(approx)}
    props.update({k: v for k, v in extra.items() if v is not None})
    return {"type": "Feature", "properties": props, "geometry": {"type": gtype, "coordinates": geom}}


def unplaced(plan, fid, name, kind, source, page, reason, **extra):
    d = {"id": f"{plan['id']}:{fid}", "plan_id": plan["id"], "name": name, "kind": kind, "source": source,
         "page": page, "reason": reason}
    d.update({k: v for k, v in extra.items() if v is not None})
    return d


def write_plan(path, plan, method, features, unplaced_rows, no_place=(), read="2026-11-16"):
    """Write data/community-plans/<plan>-requests.json. Fails if ids repeat or a kind is outside KINDS."""
    ids = [f["properties"]["id"] for f in features] + [u["id"] for u in unplaced_rows]
    assert len(ids) == len(set(ids)), "duplicate ids"
    out = {"read": read, "plan": plan["title"], "plan_id": plan["id"], "year": plan["year"], "agency": plan.get("agency"),
           "url": plan["url"], "community_source": plan.get("community_source"), "method": method,
           "counts": {"features": len(features), "approx": sum(1 for f in features if f["properties"]["approx"]),
                      "unplaced": len(unplaced_rows), "asks_with_no_place": len(no_place)},
           "type": "FeatureCollection", "features": features, "unplaced": list(unplaced_rows),
           "asks_with_no_place": list(no_place)}
    with open(path, "w") as fh:
        json.dump(out, fh, indent=1)
        fh.write("\n")
    return out["counts"]
