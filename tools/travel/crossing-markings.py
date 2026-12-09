#!/usr/bin/env python3
"""Which crossing legs of the Street Roles network have a marked crosswalk, and which signals forbid turns on red, for the walking comfort score (lib/comfort.py, lib/signal_comfort.py), in data/extract/crossing-markings/crossing-markings.json.

    ~/.venvs/sf-works-geo/bin/python tools/travel/crossing-markings.py           # held copies only, writes the file
    ~/.venvs/sf-works-geo/bin/python tools/travel/crossing-markings.py --update  # re-reads OpenStreetMap first
    ~/.venvs/sf-works-geo/bin/python tools/travel/crossing-markings.py --check   # the checks on the file on disk

SOURCES
  OpenStreetMap crossing nodes (Overpass API, every node in the SF bounding box with highway=crossing or a crossing
  tag). The held copy, data/extract/crossing-markings/osm-crossings.json, keeps id, position and the two tags read.
  OSM has no cheap change marker for a tag query, so --update is a bounded re-read of the whole box (about 21,000
  nodes, one request); a re-read under 90% of the held rows, one that fails, or one whose output fails the checks
  below keeps the held copy. --update also re-reads the two DataSF tables (lib/sfdata.py, refresh). SFMTA publishes
  no citywide inventory of marked crosswalks: DataSF g9zy-srvv (below) holds continental crosswalks only, at the
  intersection, and leaves out pre-2015 ones off the High Injury Network.
  DataSF g9zy-srvv, Continental Crosswalks (SFMTA): one row per intersection (cnn = the centerline node) with at least
  one continental crosswalk, `continental` "YES" or "UNDETERMINED". Only YES counts.
  DataSF m48z-6ji4, Street Signs (SFMTA Sign Shop inventory): no-turn-on-red signs, sign_code R13A* or R10-11A*,
  status IS (in service). The legends that forbid only a LEFT on red (R13A(SF).0012, .0014, .0015) are left out,
  since the HCM term they would change is right turns on red.
  DataSF 3psu-pn9h (street centerlines, the street lane's held copy) for each block's line and end-node cnns, and
  DataSF ybh5-27n2 (signals, held copy) for the signal corners.

MARKED  An OSM node is marked when crossing:markings is present and not "no" or "surface" (zebra, ladder, lines,
  yes, dashes ...), or, with no crossing:markings, when crossing is "marked", "zebra" or "uncontrolled"; a value
  with ";" is read part by part, and "no" among the markings, or "zebra;no" on crossing=unmarked, reads unmarked. OSM's older
  convention used crossing=uncontrolled for a marked crossing without a signal (iD's "Marked Crosswalk" preset wrote
  it until 2024) [inference — mine: from the OSM wiki's crossing=* page, not re-read this session]. Unmarked:
  crossing:markings=no, or crossing=unmarked. Anything else (crossing=traffic_signals with no markings tag, a bare
  highway=crossing) is unknown and not used.

JOIN  A node joins the block whose centerline lies nearest, when that is within LINE_M metres and every block of
  another street lies at least GAP_M farther: the node sits on the road it crosses. It is that block's leg at its
  nearer end, when that end is within NODE_M metres (a node farther from both ends is a mid-block crossing, which
  the corner model doesn't score). Two nodes on one leg that disagree resolve to marked [inference — mine: a second
  node is usually a duplicate drawn on the other side of a median or a sidewalk-mapped footway].

Output (indexes are streets.json's block and node indexes, as calm-inputs.json uses):
  legs                [[block, node, 1 marked or 0 unmarked], ...] sorted
  continental_nodes   node indexes with a g9zy-srvv YES row
  ntor_signal_nodes   signal node indexes with an in-service no-turn-on-red sign at their cnn

Checks (exit 1 and keep the old file): at least 15,000 OSM nodes; at least 60% of the classified non-signal nodes
join a leg; at least 3,000 continental YES rows and 2,500 of them on a network corner; at least 800 in-service
no-turn-on-red signs and 250 signal corners matched; the joined marked share at continental YES corners above the
share elsewhere (the two sources should agree in direction). Idempotent: no run date, rows sorted.
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import collections
import json
import math
import os
import urllib.parse

sys.path.insert(0, os.path.join(paths.ROOT, "lib"))
sys.path.insert(0, os.path.join(paths.ROOT, "pipeline", "crash-augment", "street"))
import sfdata  # noqa: E402
import street_sources  # noqa: E402
from street_fields import SIGNAL_TYPES  # noqa: E402
from lib.fetch import read as http_read  # noqa: E402
from lib.stable import write_json  # noqa: E402

ROOT = paths.ROOT
OUT_REL = "data/extract/crossing-markings/crossing-markings.json"
OSM_REL = "data/extract/crossing-markings/osm-crossings.json"
STREETS = os.path.join(ROOT, "site", "data", "street-roles", "streets.json")
BBOX = (37.70, -122.52, 37.835, -122.35)   # south, west, north, east
OVERPASS = "https://overpass-api.de/api/interpreter"
CONTINENTAL = ("g9zy-srvv", "cnn,continental,nodelayer,yr_install")
SIGNS = ("m48z-6ji4", "objectid,cnn,sign_code,legend,status_code")
LEFT_ONLY = ("R13A(SF).0012", "R13A(SF).0014", "R13A(SF).0015")
LINE_M, GAP_M, NODE_M = 8.0, 3.0, 40.0
MARKED_CROSSING = ("marked", "zebra", "uncontrolled")
NOT_MARKINGS = ("no", "surface")


def cnn(v):
    s = str(v or "").split(".")[0].lstrip("0")
    return s or None


def classify(crossing, markings):
    """1 marked, 0 unmarked, None unknown (docstring, MARKED)."""
    mk = set((markings or "").split(";")) - {""}
    cr = set((crossing or "").split(";")) - {""}
    if mk:
        if "no" in mk or (cr == {"unmarked"} and mk & set(NOT_MARKINGS)):
            return 0   # "zebra;no" on an unmarked crossing reads unmarked
        return None if mk <= set(NOT_MARKINGS) else 1
    if cr & set(MARKED_CROSSING):
        return 1
    if cr == {"unmarked"}:
        return 0
    return None


def read_osm(update):
    path = os.path.join(ROOT, OSM_REL)
    held = json.load(open(path, encoding="utf-8")) if os.path.exists(path) else None
    if held is not None and not update:
        return held
    q = ('[out:json][timeout:180];(node["highway"="crossing"](%s);node["crossing"](%s););out qt;'
         % ((",".join(str(x) for x in BBOX),) * 2))
    try:
        d = json.loads(http_read(OVERPASS + "?" + urllib.parse.urlencode({"data": q}), timeout=240))
        rows = sorted([e["id"], round(e["lon"], 7), round(e["lat"], 7), e["tags"].get("crossing"),
                       e["tags"].get("crossing:markings"), e["tags"].get("highway")] for e in d["elements"])
        if held is not None and len(rows) < 0.9 * len(held["rows"]):
            raise RuntimeError("re-read gave %d nodes, under 90%% of the held %d" % (len(rows), len(held["rows"])))
    except Exception as exc:  # noqa: BLE001
        if held is None:
            raise
        print("  osm: re-read failed, keeping the held copy of %s: %s" % (held["osm_base"], exc), file=sys.stderr)
        return held
    new = {"about": "OpenStreetMap crossing nodes in the SF box %s: id, lon, lat, crossing, crossing:markings, highway"
                    % (BBOX,), "osm_base": d.get("osm3s", {}).get("timestamp_osm_base", "")[:10], "rows": rows}
    if held is not None and held["rows"] == rows:
        return held   # same rows: keep the held base date, so a quiet rerun changes nothing
    new["_pending"] = True   # main() writes it only once the checks pass
    return new


def xy(lon, lat):
    """Metres east and north of a fixed SF origin (equirectangular, fine across 12 km)."""
    return ((lon + 122.44) * 111320.0 * math.cos(math.radians(37.76)), (lat - 37.76) * 110540.0)


def seg_dist(p, a, b):
    ax, ay = a
    bx, by = b
    dx, dy = bx - ax, by - ay
    L = dx * dx + dy * dy
    t = 0.0 if L == 0 else max(0.0, min(1.0, ((p[0] - ax) * dx + (p[1] - ay) * dy) / L))
    return math.hypot(p[0] - ax - t * dx, p[1] - ay - t * dy)


def build(update=False):
    S = json.load(open(STREETS, encoding="utf-8"))
    B = S["blocks"]
    rows = {cnn(r.get("cnn")): r for r in street_sources.held("streets").rows}
    lines, n_cnn, n_xy = {}, {}, {}
    for i, c in enumerate(B["cnn"]):
        r = rows.get(cnn(c))
        co = ((r or {}).get("line") or {}).get("coordinates") or []
        if len(co) < 2 or B["a"][i] == B["b"][i]:
            continue
        lines[i] = [xy(*pt[:2]) for pt in co]
        n_cnn.setdefault(B["a"][i], cnn(r.get("f_node_cnn")))
        n_cnn.setdefault(B["b"][i], cnn(r.get("t_node_cnn")))
        n_xy.setdefault(B["a"][i], lines[i][0])
        n_xy.setdefault(B["b"][i], lines[i][-1])
    node_of = {v: k for k, v in n_cnn.items() if v}
    grid = collections.defaultdict(set)
    G = 50.0
    for i, pts in lines.items():
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            for gx in range(int(min(x0, x1) // G) - 1, int(max(x0, x1) // G) + 2):
                for gy in range(int(min(y0, y1) // G) - 1, int(max(y0, y1) // G) + 2):
                    grid[(gx, gy)].add(i)

    osm = read_osm(update)
    stats = collections.Counter()
    leg_votes = collections.defaultdict(list)
    for _id, lon, lat, crossing, markings, highway in osm["rows"]:
        m = classify(crossing, markings)
        signal = crossing == "traffic_signals" or highway == "traffic_signals"
        kind = "signal" if signal else "other"
        if m is None:
            stats["unknown_" + kind] += 1
            continue
        stats["classified_" + kind] += 1
        p = xy(lon, lat)
        cand = grid.get((int(p[0] // G), int(p[1] // G)), ())
        best = sorted((min(seg_dist(p, a, b) for a, b in zip(lines[i], lines[i][1:])), i) for i in cand)
        if not best or best[0][0] > LINE_M:
            stats["far_" + kind] += 1
            continue
        d1, k = best[0]
        other = [d for d, i in best[1:] if B["name"][i] != B["name"][k]]
        if other and other[0] < d1 + GAP_M:
            stats["ambiguous_" + kind] += 1
            continue
        da, db = math.dist(p, n_xy[B["a"][k]]), math.dist(p, n_xy[B["b"][k]])
        node, dn = (B["a"][k], da) if da <= db else (B["b"][k], db)
        if dn > NODE_M:
            stats["midblock_" + kind] += 1
            continue
        stats["joined_" + kind] += 1
        leg_votes[(k, node)].append(m)
    legs = []
    for (k, node), v in sorted(leg_votes.items()):
        if len(set(v)) > 1:
            stats["legs_disagree"] += 1
        legs.append([k, node, max(v)])

    cont = sfdata.fetch(CONTINENTAL[0], select=CONTINENTAL[1], floor=9000, refresh=update)
    yes = {cnn(r.get("cnn")) for r in cont.rows if r.get("continental") == "YES" and cnn(r.get("cnn"))}
    cont_nodes = sorted(node_of[c] for c in yes if c in node_of)

    signs = sfdata.fetch(SIGNS[0], select=SIGNS[1], where="sign_code like 'R13A%' or sign_code like 'R10-11A%'", refresh=update,
                         floor=900)
    ntor_all = [r for r in signs.rows if r.get("status_code") == "IS"]
    ntor = [r for r in ntor_all if (r.get("sign_code") or "").split()[0] not in LEFT_ONLY]
    sig = {cnn(r.get("cnn")) for r in street_sources.held("signals").rows if r.get("type") in SIGNAL_TYPES}
    ntor_cnn = {cnn(r.get("cnn")) for r in ntor if cnn(r.get("cnn"))}
    ntor_sig = sig & ntor_cnn
    ntor_nodes = sorted(node_of[c] for c in ntor_sig if c in node_of)

    # agreement: marked share of joined legs at continental corners vs elsewhere
    cs = set(cont_nodes)
    agree = {"at_continental": [0, 0], "elsewhere": [0, 0]}
    for k, node, m in legs:
        key = "at_continental" if node in cs else "elsewhere"
        agree[key][0] += m
        agree[key][1] += 1
    pending = osm if osm.get("_pending") else None
    return pending, {
        "about": __doc__.split("\n")[0],
        "sources": {"osm": "OpenStreetMap via Overpass, data as of %s (%s)" % (osm["osm_base"], OSM_REL),
                    "continental": "DataSF %s, read %s" % (CONTINENTAL[0], cont.fetched_on.isoformat()),
                    "signs": "DataSF %s, read %s" % (SIGNS[0], signs.fetched_on.isoformat()),
                    "centerlines": "DataSF 3psu-pn9h, street lane held copy, read %s" % street_sources.held("streets").read_on,
                    "signals": "DataSF ybh5-27n2, street lane held copy, read %s" % street_sources.held("signals").read_on},
        "rule": {"line_m": LINE_M, "gap_m": GAP_M, "node_m": NODE_M, "marked_crossing": list(MARKED_CROSSING),
                 "left_only_signs_left_out": list(LEFT_ONLY)},
        "legs": legs,
        "continental_nodes": cont_nodes,
        "ntor_signal_nodes": ntor_nodes,
        "stats": dict(sorted(stats.items()), osm_nodes=len(osm["rows"]), legs=len(legs),
                      legs_marked=sum(m for _, _, m in legs), continental_yes=len(yes),
                      continental_rows=len(cont.rows), continental_on_network=len(cont_nodes),
                      ntor_signs_in_service=len(ntor_all), ntor_signs_right=len(ntor), ntor_cnns=len(ntor_cnn),
                      signals=len(sig), ntor_signals=len(ntor_sig), ntor_signal_nodes=len(ntor_nodes),
                      agreement=agree),
    }


def checks(d):
    s, bad = d["stats"], []
    if s["osm_nodes"] < 15000:
        bad.append("only %d OSM crossing nodes" % s["osm_nodes"])
    if s.get("joined_other", 0) < 0.6 * s.get("classified_other", 1):
        bad.append("only %d of %d classified non-signal OSM nodes joined a leg" % (s.get("joined_other", 0),
                                                                                    s.get("classified_other", 0)))
    if s["continental_yes"] < 3000 or s["continental_on_network"] < 2500:
        bad.append("continental: %d YES, %d on the network" % (s["continental_yes"], s["continental_on_network"]))
    if s["ntor_signs_in_service"] < 800 or s["ntor_signal_nodes"] < 250:
        bad.append("no turn on red: %d signs, %d signal corners" % (s["ntor_signs_in_service"], s["ntor_signal_nodes"]))
    a = s["agreement"]
    if not (a["at_continental"][1] and a["elsewhere"][1]
            and a["at_continental"][0] / a["at_continental"][1] > a["elsewhere"][0] / a["elsewhere"][1]):
        bad.append("OSM marked share at continental corners is not above the share elsewhere: %s" % a)
    if len({(k, n) for k, n, _ in d["legs"]}) != len(d["legs"]):
        bad.append("legs not unique")
    return bad


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--update", action="store_true")
    a = ap.parse_args()
    path = os.path.join(ROOT, OUT_REL)
    pending, d = (None, json.load(open(path, encoding="utf-8"))) if a.check else build(a.update)
    bad = checks(d)
    for b in bad:
        print("CHECK FAILED:", b, file=sys.stderr)
    if bad:
        sys.exit(1)
    if not a.check:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        if pending is not None:   # the new OSM read, kept only now that its checks have passed
            write_json(os.path.join(ROOT, OSM_REL), {k: v for k, v in pending.items() if k != "_pending"},
                       separators=(",", ":"), sort_keys=True)
        write_json(path, d, separators=(",", ":"), sort_keys=True)
        print("wrote", OUT_REL, json.dumps(d["stats"]))


if __name__ == "__main__":
    main()
