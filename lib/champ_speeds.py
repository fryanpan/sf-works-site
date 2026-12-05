"""Car speeds by street and time of day from SFCTA's travel model SF-CHAMP, joined to OpenStreetMap's drive network,
so the convenience map times a drive on each street's own modelled speed instead of one flat speed.

Bryan, 2026-12-05, on the convenience map's car times: "Borrow speeds please. I don't want to necessarily be dependent
on Google for routing yet". Google's times stay a check (QA test A8), not an input.

SOURCE. SF-CHAMP's loaded highway network on SFCTA's open API (api.sfcta.org): hwynet_links (each directed link's
geometry, facility type ft and street name) and hwynet_weekday (each link's congested speed cspd_1, mph, after
traffic assignment, for each of the five weekday periods EA 3-6 am, AM 6-9 am, MD 9 am-3:30 pm, PM 3:30-6:30 pm and EV
6:30 pm-3 am). An undated run of mid-2019 or earlier: SFCTA doesn't say which. A link's geometry runs from its b node
to its a node (one-way pairs such as Pine and Bush run against their geometry), so it is reversed here to run a to b.
Centroid connectors (ft 6), bike paths (ft 13) and links with no speed in any period are left out. fetch() reads the API once into a run folder, checks
it, and extract() writes the SF links to EXTRACT, which the build reads.

JOIN. Each OSM drive segment (two consecutive nodes of a way, each direction it may be driven) takes the speed of
the nearest SF-CHAMP link running the same way: its midpoint within MATCH_M of the link, its heading within ANGLE
degrees of the link's, and the same street name with the type word dropped (Franklin Street and FRANKLIN), or, on an
OSM freeway or ramp, a link of the matching freeway type (FT_FOR) within FREEWAY_M, and on an unnamed segment any link within NONAME_M. A link under MIN_MPH in the period is passed over. Where only the opposite direction's link is near (a
street the model drives one way and OSM two), that link's speed is used. A segment with no link takes the median
speed of the matched segments of its OSM class (highway tag), by length; service roads and anything else with no
matched class take the median of every matched local street. matched() reports the shares.
"""
import collections
import json
import math
import os
import urllib.request

API = "https://api.sfcta.org/api/"
PERIODS = ["EA", "AM", "MD", "PM", "EV"]
# The convenience map's periods (lib/traffic_periods.py TRIP_HOURS: am 8, md 12, pm 17, ev 20) in SF-CHAMP's.
MAP_PERIOD = {"am": "AM", "md": "MD", "pm": "PM", "ev": "EV"}
EXTRACT = os.path.join("data", "extract", "sfcta-champ", "sf-link-speeds.json")
SF_BOX = (-122.53, 37.69, -122.35, 37.84)   # lon/lat: the city, Treasure Island and the county line, generously
SKIP_FT = {6, 13}                            # centroid connectors, bike paths
MATCH_M, NONAME_M, ANGLE = 18.0, 12.0, 30.0  # 60 ft (lib/traffic_periods.py MATCH_FT), 40 ft, degrees off the heading
FREEWAY_M = 40.0                             # 130 ft: the model draws a freeway's direction apart from OSM's carriageway
FREEWAY = {"motorway", "motorway_link", "trunk_link"}
# Which SF-CHAMP facility types (ft) each kind of OSM piece may take: 1 freeway-to-freeway connector, 2 freeway,
# 3 expressway, 5 ramp. A ramp takes a ramp (or a connector), a freeway a freeway; ft 3 also codes surface roads
# (Skyline, San Jose Avenue, Junipero Serra), so a surface street takes any type but 1, 2 and 5 [inference — mine].
FT_FOR = {"motorway": {1, 2, 3}, "motorway_link": {1, 5}, "trunk_link": {1, 5}}
NOT_SURFACE_FT = {1, 2, 5}
# A link slower than MIN_MPH in the period is a model artefact here (20th and 22nd Streets east of Illinois under
# 1.5 mph, a Golden Gate Bridge link at 0.55): the piece takes its class's median instead (Fable review, 2026-12-05).
MIN_MPH = 5.0
MIN_LINKS = 60000                            # rows a period must have, network-wide (62,879 when read on 2026-12-05)
MIN_SF = 25000                               # SF links with every period (about 27,000)
TYPE_WORDS = {"STREET", "ST", "AVENUE", "AVE", "BOULEVARD", "BLVD", "DRIVE", "DR", "ROAD", "RD", "WAY", "PLACE", "PL",
              "COURT", "CT", "LANE", "LN", "TERRACE", "TER", "ALLEY", "HIGHWAY", "HWY", "PARKWAY", "PKWY", "PLAZA",
              "CIRCLE", "EXPRESSWAY", "FREEWAY", "LOOP", "ROW", "WALK"}
DIRECTION_WORDS = {"NORTH", "SOUTH", "EAST", "WEST"}   # not N, S, E, W: Treasure Island has Avenue N
# names SF-CHAMP abbreviates or spells another way, after norm_name()'s other steps
# (OSM's on the left, SF-CHAMP's on the right; Frida Kahlo Way was Phelan Avenue until 2018)
ALIASES = {"MARTINLUTHERKINGJUNIOR": "MLK", "MARTINLUTHERKINGJR": "MLK", "LOWERGREATHW": "GREAT",
           "TERRYAFRANCOIS": "TERRYFRANCOIS", "FRIDAKAHLO": "PHELAN", "BLUEHERONLAKE": "HERON"}


def norm_name(s):
    """A street name to compare on: upper case, a trailing direction and then type word dropped (Buena Vista Avenue
    East, BUENA VISTA EAST), no spaces, dots or apostrophes, and ALIASES applied."""
    w = (s or "").upper().replace(".", "").replace("'", "").replace(",", "").split()
    if len(w) > 1 and w[-1] in DIRECTION_WORDS:
        w = w[:-1]
    if len(w) > 1 and w[-1] in TYPE_WORDS:
        w = w[:-1]
    n = "".join(w)
    return ALIASES.get(n, n)


def fetch(run_dir):
    """Read hwynet_links and each period of hwynet_weekday into run_dir once (a fixed model run); a file already there
    is reused. Each read is checked before it is kept."""
    os.makedirs(run_dir, exist_ok=True)

    def get(name, url, floor):
        f = os.path.join(run_dir, name)
        if not os.path.exists(f):
            with urllib.request.urlopen(url, timeout=600) as r:
                rows = json.loads(r.read())
            if len(rows) < floor:
                raise SystemExit("CHECK FAILED: %s has %d rows (want >= %d); the last good copy stays" % (name, len(rows), floor))
            with open(f + ".tmp", "w") as w:
                json.dump(rows, w)
            os.replace(f + ".tmp", f)
        return json.load(open(f))
    links = get("hwynet_links.json", API + "hwynet_links?select=a,b,ft,streetname,geometry&order=a,b&limit=100000", MIN_LINKS)
    per = {tp: get("hwynet_%s.json" % tp, API + "hwynet_weekday?time_period=eq.%s&select=a,b,ft,cspd_1&order=a,b&limit=100000" % tp,
                   MIN_LINKS) for tp in PERIODS}
    return links, per


def extract(links, per):
    """The SF links, a to b, with their speed in each period: {"about", "periods", "links": [[a, b, ft, name,
    [lon, lat, ...], [mph by period]], ...]}, sorted by (a, b). Checks: keys unique, every period present, speeds in
    (0, 75], at least MIN_SF links."""
    spd = {tp: {(r["a"], r["b"]): r["cspd_1"] for r in rows} for tp, rows in per.items()}
    out, seen, closed = [], set(), 0
    for r in links:
        a, b, ft = int(r["a"]), int(r["b"]), int(r["ft"])
        if ft in SKIP_FT or not r.get("geometry"):
            continue
        g = json.loads(r["geometry"]) if isinstance(r["geometry"], str) else r["geometry"]
        c = g.get("coordinates") or []
        if g.get("type") != "LineString" or len(c) < 2:
            continue
        lon, lat = c[len(c) // 2]
        if not (SF_BOX[0] < lon < SF_BOX[2] and SF_BOX[1] < lat < SF_BOX[3]):
            continue
        if (a, b) in seen:
            raise SystemExit("CHECK FAILED: SF-CHAMP link %d_%d appears twice" % (a, b))
        seen.add((a, b))
        v = [spd[tp].get((a, b)) for tp in PERIODS]
        if any(x is None for x in v):
            raise SystemExit("CHECK FAILED: SF-CHAMP link %d_%d has no speed in %s" % (a, b, PERIODS[[x is None for x in v].index(True)]))
        if all(float(x) == 0 for x in v):   # a link with no speed in any period is closed in this run (16 network-wide)
            closed += 1
            continue
        if any(not 0 < float(x) <= 75 for x in v):
            raise SystemExit("CHECK FAILED: SF-CHAMP link %d_%d has a speed out of range: %s" % (a, b, v))
        pts = [round(x, 5) for p in reversed(c) for x in p]   # geometry runs b to a; stored a to b
        name = r.get("streetname")
        out.append([a, b, ft, None if name in (None, "None") else name, pts, [round(float(x), 2) for x in v]])
    if closed > max(50, 0.005 * len(out)):   # 16 when read on 2026-12-05
        raise SystemExit("CHECK FAILED: %d SF links have no speed in any period" % closed)
    if len(out) < MIN_SF:
        raise SystemExit("CHECK FAILED: %d SF links with every period (want >= %d)" % (len(out), MIN_SF))
    out.sort(key=lambda x: (x[0], x[1]))
    return {"about": "SF-CHAMP's SF road links (api.sfcta.org hwynet_links and hwynet_weekday cspd_1, an undated run of "
                     "mid-2019 or earlier), each a to b: [a, b, ft, street name, [lon, lat, ...], [congested mph by "
                     "period]]. Centroid connectors (ft 6) and bike paths (ft 13) left out. lib/champ_speeds.py.",
            "periods": PERIODS, "closed_links": closed, "links": out}


def load(root):
    with open(os.path.join(root, EXTRACT)) as f:
        return json.load(f)


class Matcher(object):
    """Speeds for OSM drive segments from the SF-CHAMP links (load()), in one SF-CHAMP period. xy(lon, lat) is the
    caller's projection to metres, so the segments and the links share one plane."""

    def __init__(self, data, period, xy):
        import numpy
        from scipy.spatial import cKDTree
        self.tp = data["periods"].index(period)
        self.period = period
        P, owner = [], []
        self.links = []
        for k, (a, b, ft, name, pts, v) in enumerate(data["links"]):
            q = [xy(pts[i], pts[i + 1]) for i in range(0, len(pts), 2)]
            # sample the link every 5 m, each sample carrying its piece's heading
            for (x0, y0), (x1, y1) in zip(q, q[1:]):
                L = math.hypot(x1 - x0, y1 - y0)
                if L == 0:
                    continue
                h = math.degrees(math.atan2(y1 - y0, x1 - x0)) % 360
                n = max(1, int(L // 5))
                for j in range(n + 1):
                    t = j / n
                    P.append((x0 + t * (x1 - x0), y0 + t * (y1 - y0)))
                    owner.append((k, h))
            self.links.append((ft, norm_name(name), float(v[self.tp])))
        self.P = numpy.array(P)
        self.owner = owner
        self.tree = cKDTree(self.P)
        self.got = collections.Counter()      # metres matched, by how
        self.cls = collections.defaultdict(list)   # OSM class -> [(mph, metres)] of matched segments
        self.by_cls = collections.defaultdict(lambda: [0.0, 0.0])   # OSM class -> [metres unmatched, matched]
        self.nfill = 0                                              # segment-directions with no link

    def speed(self, tags, p0, p1):
        """The congested mph of the SF-CHAMP link under the segment p0 -> p1 (projected metres), or None."""
        mx, my = (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2
        h = math.degrees(math.atan2(p1[1] - p0[1], p1[0] - p0[0])) % 360
        hw = tags.get("highway")
        nm = norm_name(tags.get("name"))
        free = hw in FREEWAY
        best = {}
        for i in self.tree.query_ball_point((mx, my), FREEWAY_M if free else MATCH_M):
            k, lh = self.owner[i]
            ft, lname, v = self.links[k]
            if v < MIN_MPH or (ft not in FT_FOR[hw] if free else ft in NOT_SURFACE_FT):
                continue
            named = bool(nm) and lname == nm
            d = math.hypot(self.P[i][0] - mx, self.P[i][1] - my)
            if not named and not (free or (not nm and d <= NONAME_M)):
                continue
            off = abs((h - lh + 180) % 360 - 180)
            way = "same" if off <= ANGLE else ("opposite" if off >= 180 - ANGLE else None)
            if way and (way not in best or d < best[way][0]):
                best[way] = (d, v)
        hit = best.get("same") or best.get("opposite")
        L = math.hypot(p1[0] - p0[0], p1[1] - p0[1])
        self.by_cls[hw][hit is not None] += L
        if hit is None:
            self.got["none"] += L
            self.nfill += 1
            return None
        self.got["same" if "same" in best else "opposite"] += L
        self.cls[hw].append((hit[1], L))
        return hit[1]

    def fill(self):
        """{OSM class: length-weighted median mph of its matched segments}, and "*": that of the residential ones (or
        all matched), for segments with no link."""
        def wmed(rows):
            rows = sorted(rows)
            half, acc = sum(L for _v, L in rows) / 2.0, 0.0
            for v, L in rows:
                acc += L
                if acc >= half:
                    return v
            return None
        out = {c: wmed(r) for c, r in self.cls.items() if len(r) >= 20}
        out["*"] = out.get("residential") or wmed([x for r in self.cls.values() for x in r])
        return out

    def coverage(self):
        """{OSM class: [share of its length matched, kilometres]}, and the segment-directions filled."""
        out = {c: [round(m / (u + m), 3), round((u + m) / 1000, 1)] for c, (u, m) in sorted(self.by_cls.items(), key=lambda x: str(x[0]))}
        return {"by_class": out, "filled_segments": self.nfill}

    def matched(self):
        tot = sum(self.got.values()) or 1.0
        return {k: round(v / tot, 4) for k, v in sorted(self.got.items())}


def main():
    """python3 lib/champ_speeds.py [--update]: write EXTRACT from the API (read into scratch/runs/sfcta-champ once;
    --update reads it again into a fresh folder). The checks in fetch() and extract() run first, and a failure leaves
    the last good extract in place; a run that reads the same rows rewrites nothing (lib/stable.py)."""
    import argparse
    import sys
    import tempfile
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    sys.path.insert(0, root)
    from lib.stable import write_json
    ap = argparse.ArgumentParser(description=main.__doc__)
    ap.add_argument("--update", action="store_true", help="read the API again rather than the cached copy")
    a = ap.parse_args()
    run = tempfile.mkdtemp(prefix="sfcta-champ-") if a.update else os.path.join(root, "scratch", "runs", "sfcta-champ")
    d = extract(*fetch(run))
    out = os.path.join(root, EXTRACT)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    write_json(out, d, separators=(",", ":"))
    print("%s: %d SF links, %d closed links left out" % (EXTRACT, len(d["links"]), d["closed_links"]))


if __name__ == "__main__":
    main()
