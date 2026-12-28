#!/usr/bin/env python3
"""Program coverage: for SF's speed cameras, red light cameras, daylighting and no right turn on red, the share of the city each reaches and the people hurt there, including every figure in the Part 1.6 Injuries page's programs table.

    python3 tools/street-safety/program-coverage.py [--cache-dir DIR] [--write | --check | --manifest]

--write rewrites out/program-coverage/program-coverage.json. --check reruns, compares every figure with that tracked
file and with the figures the page prints today (PAGE below), and exits 1 on any drift. With neither, it prints.
--cache-dir points sfdata at another Socrata cache. The published table read the victims on 2026-10-20 and the other
datasets on the dates in data/extract/program-coverage/inputs-manifest.json, which records each read's dataset, query,
date, row count and the SHA-256 of its rows. DataSF serves only the current rows, so a fresh run reads newer data and
the figures can move; --check then names every figure that moved. --manifest prints the manifest for the cache in use,
so a rerun can show whether it read the same rows.

Bryan, on the injury story page (2026-12-14): "What fraction of injuries might these address?", then "Point is to come up with a maximum effect size".
And on the speed camera row (2026-12-14): "Right, cameras should count all causes that might be
speed related". So each program gets its reach and the people hurt a year inside it, under up to three counting rules:
the coded cause the program targets, (cameras only) every speed-related cause, and all causes. Programs are not combined.

Inputs, all cached reads:
  3psu-pn9h  active centerlines (the camera-band script's query). A segment is one centerline (CNN) on a STREETS* layer,
             leaving out freeways, paper streets, park roads, private roads and pedestrian ways. An intersection is a
             node where segments of two or more street names meet.
  nwes-mmgh  people hurt (the camera-band script's query), snapped to the nearest surface centerline within 150 ft and
             held at the node when the report says intersection or the point is within 50 ft of one, exactly as
             tools/street-safety/speed-camera-distance-bands.py does. A year is the mean of 2021 to 2025.
  ubvf-ztfx  crashes: at-fault party, control device.
  8gtc-pjc6  parties: type, street and direction of travel, movement, and the other associated factor (OAF) violation.
  d5uh-bk84  speed camera points, grouped into the 33 locations by the camera-band script's rule.
  data/muni-ewt/lever/signals.json  SFMTA signal inventory (ybh5-27n2, data_as_of 2024-05-28).
  data/extract/program-coverage/red-light-cameras.json  SFMTA's list at sfmta.com/RedLight, read 2026-12-14.

Speed camera reach, as the table prints it: the camera block(s) of each of the 33 locations plus two blocks each way
along the camera street. A block is one street between two intersections: segments of one street chained through nodes
where only that street meets, and the two carriageways of a divided street (same street, same cross streets, midpoints
within 300 ft) one block. "block" ends a block at every intersection, alleys and T-junctions included (the table's
rule); "blockThrough" ends one only where another street continues through. blockThrough is known to collapse The
Embarcadero location to one block far from its cameras (found in review, 2026-12-14).

Speed-related causes (SPEED_SECTIONS, speed_related()). NHTSA "considers a traffic crash to be speeding-related if any
driver in the crash was charged with a speeding-related offense or if a police officer indicated that racing, driving
too fast for conditions, or exceeding the posted speed limit was a contributing factor in the crash" (Speeding: 2022
Data, DOT HS 813 582). SafeTREC's California fact sheets, on SWITRS: "crashes where speed was a primary or contributing
factor". In SF's crash data a speed violation shows up two ways: the crash's primary collision factor (vz_pcf_code) and
a party's other associated factor violation (8gtc-pjc6 oaf_viol_section). Sections counted: the Vehicle Code's Speed
Laws chapter (Division 11, Chapter 7: Article 1, 22348 to 22366, and Article 2, 22401 to 22413), less 22400, the
minimum speed law, which is driving too slowly; plus 23109, speed contests and exhibitions of speed (NHTSA's
"racing"). A person counts as speed-related when the primary factor is one of these and the at-fault party was a driver
or not recorded (a camera cites only a motor vehicle), or when any driver in the crash has one as an other associated
factor. Left out: 21950(c), 23103 and 23104 (reckless driving), 2800.1 to 2800.4 (fleeing police), 21703 (following
too closely); speedRelatedSensitivity counts what each would add.

Cause groups for the other rows are the injury page's own, from cause() in the site's tools/street-safety/injury-map.py:
speed is 22350 and 22348 to 22356; xwalk is 21950(a) and (c). The camera pools' red light running is 21453(a), (c) and
the city's "21453cvc" (RED).
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import collections, hashlib, importlib.util, json, math, os, pathlib, re, sys

ROOT = paths.ROOT
import sfdata  # noqa: E402

if "--cache-dir" in sys.argv:
    if sys.argv.index("--cache-dir") + 1 >= len(sys.argv):
        sys.exit("program-coverage: --cache-dir needs a folder")
    sfdata.CACHE_ROOT = pathlib.Path(os.path.abspath(sys.argv[sys.argv.index("--cache-dir") + 1]))

B = None   # tools/street-safety/speed-camera-distance-bands.py, loaded by compute() (it needs numpy; the CI test does not)


def load_bands():
    global B
    spec = importlib.util.spec_from_file_location("bands", paths.script("speed-camera-distance-bands.py"))
    B = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(B)

OUT = os.path.join(ROOT, "out", "program-coverage", "program-coverage.json")
MANIFEST = os.path.join(ROOT, "data", "extract", "program-coverage", "inputs-manifest.json")

# Every DataSF read this run makes, recorded so a rerun can show whether it read the rows the published table did.
READS = {}
_fetch = sfdata.fetch


def _recorded_fetch(fxf, *a, **kw):
    r = _fetch(fxf, *a, **kw)
    blob = json.dumps(r.rows, sort_keys=True, separators=(",", ":")).encode()
    READS[sfdata._key(fxf, r.params)] = {
        "dataset": fxf, "url": "https://data.sfgov.org/d/%s" % fxf, "query": r.params,
        "fetched_on": r.fetched_on.isoformat(), "rows": len(r.rows), "sha256": hashlib.sha256(blob).hexdigest()}
    return r


sfdata.fetch = _recorded_fetch


def manifest():
    return {"note": "The DataSF reads behind out/program-coverage/program-coverage.json: dataset, query, the date read, "
                    "the row count and the SHA-256 of the rows as JSON with sorted keys and no spaces. Written by "
                    "tools/street-safety/program-coverage.py --write.",
            "reads": [READS[k] for k in sorted(READS)]}
YEARS = ("2021", "2022", "2023", "2024", "2025")
KSI = {"Severe Injury", "Fatal Injury"}
STREET_LAYERS = ("STREETS", "STREETS_TI", "STREETS_YBI", "STREETS_HUNTERSP")
RECOVER_FT = 100
RED = ("21453(a)", "21453(c)", "21453cvc")   # the page's red light group; 21453cvc is the city's "Unknown" subsection
RLC = json.load(open(os.path.join(ROOT, "data", "extract", "program-coverage", "red-light-cameras.json")))["sites"]


def cause(code):
    c = (code or "").strip()
    if not c or c.lower() in ("unknown", "na", "other than driver", "other improper driving"):
        return "unknown"
    m = re.match(r"(\d+(?:\.\d+)?)(?:\(([a-z])\))?", c)
    if not m:
        return "other"
    sec, sub = m.group(1), m.group(2)
    if sec == "22350" or (sec.isdigit() and 22348 <= int(sec) <= 22356):
        return "speed"
    if sec == "21453":
        return "ped" if sub == "d" else "red"
    if sec == "21950":
        return "ped" if sub in ("b", "e") else "xwalk"
    if sec == "21801":
        return "left"
    if sec == "22450":
        return "stop"
    if sec == "22107":
        return "turn"
    if sec == "21703":
        return "follow"
    if sec in ("23152", "23153"):
        return "dui"
    if sec in ("21954", "21955", "21456") and not (sec == "21954" and sub == "b"):
        return "ped"
    return "other"


def victims(S):
    V = sfdata.fetch("nwes-mmgh", select="case_id_pkey,victim_id,victim_age,victim_degree_of_injury,victim_role,collision_datetime,"
                     "collision_time,tb_latitude,tb_longitude,primary_rd,secondary_rd,intersection,distance,ped_action,street_of_travel,"
                     "move_pre_acc,party_type,party_number_ckey,type_of_collision,vz_pcf_code", floor=80000)
    out, seen, unsnapped = [], set(), 0
    for v in V.rows:
        y = (v.get("collision_datetime") or "")[:4]
        if y not in YEARS or v.get("victim_degree_of_injury") in (None, "No Injury"):
            continue
        k = (v.get("case_id_pkey"), v.get("victim_id"))
        assert k not in seen, k
        seen.add(k)
        r = {"case": v.get("case_id_pkey"), "pcf": (v.get("vz_pcf_code") or "").strip(), "y": y, "ksi": v.get("victim_degree_of_injury") in KSI, "role": v.get("victim_role"), "cause": cause(v.get("vz_pcf_code")),
             "ix": (v.get("intersection") or "").startswith("Intersection"), "ix20": v.get("intersection") == "Intersection <= 20ft",
             "seg": None, "node": None, "ped_action": v.get("ped_action")}
        try:
            la, lo = float(v["tb_latitude"]), float(v["tb_longitude"])
            ok = 37.6 < la < 37.85 and -122.53 < lo < -122.35
        except (KeyError, TypeError, ValueError):
            ok = False
        if ok:
            n = S.nearest(*B.xy(lo, la))
            if n is not None and n[1] <= B.SNAP_FT:
                r["seg"] = n[0]
                r["node"] = n[2] if (r["ix"] or n[3] <= B.NODE_FT) else None
        if r["seg"] is None:
            unsnapped += 1
        out.append(r)
    return out, unsnapped, V.fetched_on.isoformat()


# Speed-related sections (docstring): the Vehicle Code's Speed Laws chapter less the minimum speed law, plus 23109.
SPEED_SECTIONS = "22348-22366, 22401-22413, 23109"
# Sections a reader might call speed-related that are left out, each counted in speedRelatedSensitivity.
SPEED_LEFT_OUT = {
    "21950(c)": "driver's duty to use due care and reduce speed for a pedestrian in a crosswalk; the city groups it with "
                "21950(a), failure to yield (vz_pcf_group '21950(a,c)'), and NHTSA's definition names only racing, too fast "
                "for conditions and over the limit",
    "23103/23104": "reckless driving; a separate offense from speeding in the Vehicle Code (Division 11, Chapter 12) and in "
                   "NHTSA's definition",
    "2800.1-2800.4": "fleeing a peace officer; an evasion offense, not a speed law",
    "21703": "following too closely; a spacing rule, not a speed law",
}


def sections(code):
    """Vehicle Code section numbers in a coded violation ("22350", "22350cvc", "21200/22350", "2800.2(a)")."""
    return re.findall(r"(?<![\d.])(\d{4,5}(?:\.\d+)?)(?!\d)", (code or "").strip())


def is_speed_section(sec):
    n = int(sec.split(".")[0])
    return (22348 <= n <= 22366 or 22401 <= n <= 22413 or n == 23109)


def speed_code(code):
    """A speed law in the code. "21200/..." is a bicyclist's violation (21200, a bicyclist's duties), so it is not one."""
    return not (code or "").strip().startswith("21200") and any(is_speed_section(x) for x in sections(code))


def left_out_group(code):
    c = (code or "").strip().lower()
    if c.startswith("21950(c)"):
        return "21950(c)"
    secs = sections(code)
    if any(x.split(".")[0] in ("23103", "23104") for x in secs):
        return "23103/23104"
    if any(x in ("2800.1", "2800.2", "2800.3", "2800.4") for x in secs):
        return "2800.1-2800.4"
    if "21703" in secs:
        return "21703"
    return None


def camera_locations():
    """The 33 speed camera locations: d5uh-bk84 camera sites, same-street sites within CAM_PAIR_FT grouped."""
    cam = sfdata.fetch("d5uh-bk84", floor=1000)
    cams = {}
    for x in cam.rows:
        m = re.match(r"(NB|SB|EB|WB) (\d+) (.*)", x["location"])
        cams.setdefault(x["site_id"], {"id": x["site_id"], "street": B.norm(m.group(3)), "addr": m.group(2), "dir": m.group(1),
                                       "lon": float(x["longitude"]), "lat": float(x["latitude"])})
    locs = []
    for s in sorted(cams.values(), key=lambda s: s["id"]):
        p = B.xy(s["lon"], s["lat"])
        for L in locs:
            if L["street"] == s["street"] and math.dist(p, B.xy(L["lon"], L["lat"])) <= B.CAM_PAIR_FT:
                L["cams"].append(s); break
        else:
            locs.append({"street": s["street"], "lon": s["lon"], "lat": s["lat"], "cams": [s]})
    assert len(locs) == 33, len(locs)
    return locs, cam.fetched_on.isoformat()


def camera_segment(S, c0, street, allowed=None):
    """The centerline segment of `street` nearest camera c0 (optionally only among `allowed`)."""
    px, py = B.xy(c0["lon"], c0["lat"])
    cands = [(min(float(B.seg_dist(px, py, a[0], a[1], b[0], b[1])) for a, b in zip(S.seg[c]["P"], S.seg[c]["P"][1:])), c)
             for c in S.by_street.get(street, []) if len(S.seg[c]["P"]) > 1 and (allowed is None or c in allowed)]
    return min(cands)[1]


def camera_zones(S, k, locs):
    """The 33 locations' segments and nodes within k segments along the camera street (cross=False) and along both."""
    zone = {"street": (set(), set()), "both": (set(), set())}
    for L in locs:
        site = set()
        for c0 in L["cams"]:
            cnn = camera_segment(S, c0, L["street"])
            site |= {cnn} | {c for c in S.by_street.get(L["street"], []) if math.dist(S.seg[c]["mid"], S.seg[cnn]["mid"]) <= B.PAIR_FT}
        nodes = {S.seg[c]["f"] for c in site} | {S.seg[c]["t"] for c in site}
        for name, cross in (("street", False), ("both", True)):
            sb, nb = S.bands(site, nodes, k, cross)
            zone[name][0].update(c for c, j in sb.items() if j <= k)
            zone[name][1].update(n for n, j in nb.items() if j <= k)
    return zone


MERGE_FT = 300   # the two carriageways of a divided street: same street, same cross streets, midpoints within this


def build_blocks(S, segs, through):
    """Blocks, one street between two intersections (docstring). through=True ends a block only where another street
    continues through the node, so T-junctions and dead-end alleys do not split one."""
    names = collections.defaultdict(set)
    for c in segs:
        s = S.seg[c]; names[s["f"]].add(s["street"]); names[s["t"]].add(s["street"])
    ix = {n for n, ns in names.items() if len(ns) >= 2}
    if through:
        deg = collections.Counter((S.seg[c]["street"], n) for c in segs for n in (S.seg[c]["f"], S.seg[c]["t"]))
        ix = {n for n in ix if sum(1 for st in names[n] if deg[(st, n)] >= 2) >= 2}
    par = {c: c for c in segs}

    def find(c):
        while par[c] != c:
            par[c] = par[par[c]]; c = par[c]
        return c
    at = collections.defaultdict(list)
    for c in sorted(segs):
        at[S.seg[c]["f"]].append(c); at[S.seg[c]["t"]].append(c)
    for n, cs in at.items():
        if n in ix:
            continue
        first = {}
        for c in cs:
            st = S.seg[c]["street"]
            if st in first:
                par[find(c)] = find(first[st])
            else:
                first[st] = c
    chains = collections.defaultdict(set)
    for c in sorted(segs):
        chains[find(c)].add(c)
    groups = collections.defaultdict(list)
    for r in sorted(chains):
        cs = chains[r]
        st = S.seg[r]["street"]
        deg = collections.Counter(n for c in cs for n in (S.seg[c]["f"], S.seg[c]["t"]))
        ends = {n for n, d in deg.items() if n in ix or d == 1}
        key = (st, frozenset(frozenset(names[n] - {st}) for n in ends if n in ix))
        pts = [S.seg[c]["mid"] for c in cs]
        groups[key].append([(sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)), set(cs)])
    blocks = []
    for key, lst in groups.items():
        merged = []
        for mid, cs in lst:
            for m in merged:
                if key[1] and math.dist(m[0], mid) <= MERGE_FT:
                    m[1] |= cs; break
            else:
                merged.append([mid, cs])
        blocks += [(key[0], frozenset(cs)) for _, cs in merged]
    return blocks


def block_reach(S, blocks, locs, k):
    """Segments and nodes of the camera block(s) of every location plus k blocks each way along the camera street."""
    blk_of = {c: i for i, (_, cs) in enumerate(blocks) for c in cs}
    blk_nodes = [{n for c in cs for n in (S.seg[c]["f"], S.seg[c]["t"])} for _, cs in blocks]
    by_node = collections.defaultdict(set)
    for i, ns in enumerate(blk_nodes):
        for n in ns:
            by_node[n].add(i)
    union, streets_at = set(), collections.defaultdict(set)
    for L in locs:
        got = {blk_of[camera_segment(S, c0, L["street"], blk_of)] for c0 in L["cams"]}
        front = set(got)
        for _ in range(k):
            nxt = {j for i in front for n in blk_nodes[i] for j in by_node[n] if j not in got and blocks[j][0] == L["street"]}
            got |= nxt; front = nxt
        union |= got
        for i in got:
            for c in blocks[i][1]:
                streets_at[("seg", c)].add(B.base(L["street"]))
            for n in blk_nodes[i]:
                streets_at[("node", n)].add(B.base(L["street"]))
    segs = {c for i in union for c in blocks[i][1]}
    nodes = {n for i in union for n in blk_nodes[i]}
    return len(union), segs, nodes, streets_at


def node_for(S, a, b):
    """The node where streets a and b meet (centerline spelling), or None."""
    A = {n for c in S.by_street.get(a, []) for n in (S.seg[c]["f"], S.seg[c]["t"])}
    Bn = {n for c in S.by_street.get(b, []) for n in (S.seg[c]["f"], S.seg[c]["t"])}
    hit = sorted(A & Bn)
    return hit[0] if hit else None


def compute():
    load_bands()
    S = B.Streets()
    V, unsnapped, vdate = victims(S)
    n_years = len(YEARS)
    allp = len(V) / n_years
    allk = sum(v["ksi"] for v in V) / n_years
    R = {"victimsFetched": vdate, "streetsFetched": S.fetched, "years": "2021-2025", "unsnapped": unsnapped,
         "all": {"hurt": round(allp, 1), "ksi": round(allk, 1)}}

    # City denominators.
    street_segs = {c for c, s in S.seg.items() if s["layer"] in STREET_LAYERS}
    names_at = collections.defaultdict(set)
    for c in street_segs:
        s = S.seg[c]
        names_at[s["f"]].add(s["street"]); names_at[s["t"]].add(s["street"])
    legs = collections.Counter()
    for c in street_segs:
        legs[S.seg[c]["f"]] += 1; legs[S.seg[c]["t"]] += 1
    ixs = {n for n, ns in names_at.items() if len(ns) >= 2}
    sig = json.load(open(os.path.join(ROOT, "data", "muni-ewt", "lever", "signals.json")))
    sig_cnn = {int(s["cnn"]) for s in sig if s.get("type") in ("SIGNAL", "CALTRANS") and s.get("cnn")}
    sig_ix = sig_cnn & set(names_at)
    # A signal whose cnn is not a street node is matched to the nearest intersection node within RECOVER_FT.
    ix_xy = [(n, S.node_xy[n]) for n in ixs if n in S.node_xy]
    recovered = 0
    for s_ in sig:
        if s_.get("type") not in ("SIGNAL", "CALTRANS") or not s_.get("cnn") or int(s_["cnn"]) in names_at or not s_.get("shape"):
            continue
        p_ = B.xy(*s_["shape"]["coordinates"][:2])
        d_, n_ = min((math.dist(p_, q), n) for n, q in ix_xy)
        if d_ <= RECOVER_FT and n_ not in sig_ix:
            sig_ix.add(n_); recovered += 1
    miles = sum(S.seg[c]["ft"] for c in street_segs) / 5280
    R["city"] = {"blocks": len(street_segs), "streetMiles": round(miles, 1), "intersections": len(ixs),
                 "signals": len(sig_cnn), "signalsOnStreetNodes": len(sig_cnn & set(names_at)), "signalsRecoveredByLocation": recovered, "signalIntersections": len(sig_ix), "signalApproaches": sum(legs[n] for n in sig_ix)}

    def pool(pred):
        rows = [v for v in V if pred(v)]
        return {"hurt": round(len(rows) / n_years, 1), "ksi": round(sum(v["ksi"] for v in rows) / n_years, 1),
                "shareHurt": round(len(rows) / len(V), 4), "shareKsi": round(sum(v["ksi"] for v in rows) / max(1, sum(v["ksi"] for v in V)), 4)}

    # Crash and party fields. A camera cites only a motor vehicle, so a camera's cause pool keeps people whose crash's
    # at-fault party was a Driver (motorcyclists are Drivers in CHP coding) or was not recorded, and drops crashes a
    # bicyclist, pedestrian or "Other" party (mostly scooters) was blamed for (second pipeline review, 2026-12-14).
    C = sfdata.fetch("ubvf-ztfx", select=("case_id_pkey,collision_datetime,vz_pcf_code,vz_pcf_description,control_device,intersection,"
                     "cnn_intrsctn_fkey,primary_rd,secondary_rd,party_at_fault,number_injured,unique_id,data_updated_at"),
                     where="collision_datetime >= '2021-01-01T00:00:00'", floor=15000)
    crash = {}
    for c in sorted(C.rows, key=lambda c: c.get("data_updated_at") or ""):
        crash[c["case_id_pkey"]] = c
    fault = {k: c.get("party_at_fault") for k, c in crash.items()}
    P = sfdata.fetch("8gtc-pjc6", select="case_id_pkey,party_number_ckey,party_type,street_of_travel,dir_of_travel", floor=100000)
    ptrav = {(p_["case_id_pkey"], p_.get("party_number_ckey")): (B.base(p_.get("street_of_travel") or ""), p_.get("dir_of_travel")) for p_ in P.rows}
    ptype = {(p_["case_id_pkey"], p_.get("party_number_ckey")): p_.get("party_type") for p_ in P.rows}
    # Right-turning drivers: the no right turn on red script's party query (a working script, not in this repo).
    P2 = sfdata.fetch("8gtc-pjc6", select="case_id_pkey,party_number_ckey,party_type,at_fault,move_pre_acc,dir_of_travel,stwd_vehicle_type,unique_id,data_updated_at",
                      where="collision_datetime >= '2021-01-01T00:00:00'", floor=30000)
    right_turn = {p_["case_id_pkey"] for p_ in P2.rows if p_.get("party_type") == "Driver" and p_.get("move_pre_acc") == "Making Right Turn"}

    def fault_type(v):
        return ptype.get((v["case"], fault.get(v["case"]))) or "none recorded"

    citable = lambda v: fault_type(v) in ("Driver", "none recorded")

    # Signalized: in SFMTA's inventory, or an intersection where a crash coded red light running (21453) recorded a
    # functioning control device, since a red light violation needs a signal (second pipeline review: 20 people a year coded
    # red light at intersections missing from the 2024 inventory, 99 of 100 with control Functioning).
    extra = {v["node"] for v in V if v["ix20"] and v["node"] in ixs and v["node"] not in sig_ix and v["pcf"].startswith("21453")
             and (crash.get(v["case"]) or {}).get("control_device") == "Functioning"}
    sig_ix = sig_ix | extra
    R["city"]["signalIntersectionsFromCrashes"] = len(extra)
    R["city"]["signalIntersections"] = len(sig_ix)
    R["city"]["signalApproaches"] = sum(legs[n] for n in sig_ix)

    # Speed cameras: within 1 and 2 blocks of the 33 locations.
    R["speed"] = {}
    locs, cdate = camera_locations()
    R["camerasFetched"] = cdate
    for k in (1, 2):
        zone = camera_zones(S, k, locs)
        for name, (segs, nodes) in zone.items():
            segs_s = segs & street_segs
            inz = lambda v, segs=segs, nodes=nodes: (v["node"] in nodes) if v["node"] is not None else (v["seg"] in segs)
            R["speed"]["%s%d" % (name, k)] = {
                "blocks": len(segs_s), "blockShare": round(len(segs_s) / len(street_segs), 4),
                "miles": round(sum(S.seg[c]["ft"] for c in segs_s) / 5280, 1),
                "all": pool(inz), "speedCause": pool(lambda v, f=inz: f(v) and v["cause"] == "speed"),
                "speedCauseCitable": pool(lambda v, f=inz: f(v) and v["cause"] == "speed" and citable(v)),
                "speedAtFault": {t: pool(lambda v, f=inz, t=t: f(v) and v["cause"] == "speed" and fault_type(v) == t)
                                 for t in sorted({fault_type(v) for v in V if v["cause"] == "speed"})},
                "byCause": {g: pool(lambda v, f=inz, g=g: f(v) and v["cause"] == g) for g in sorted({v["cause"] for v in V})}}
    R["speedCauseCity"] = pool(lambda v: v["cause"] == "speed")

    # Here "at" an intersection is the report's own "Intersection <= 20ft" and a snap to that node, for every intersection
    # program alike (the no right turn on red note uses the same field).
    at20 = lambda nodes: (lambda v: v["ix20"] and v["node"] in nodes)

    # Red light cameras: SFMTA's intersections. The pool a camera can touch is people hurt where the officer coded red
    # light running, 21453(a) or (c), at the camera intersection; 21453(b), a right turn on red, only where SFMTA lists a
    # right-turn-lane camera (Oak and Octavia). Market and Octavia's camera enforces a turn ban, so its red pool is empty.
    # "Enforced approach" further keeps people whose crash's at-fault party was travelling the camera's direction on one
    # of the two streets (DataSF 8gtc-pjc6 street_of_travel and dir_of_travel; ubvf-ztfx party_at_fault).
    WORD = {"NB": "North", "SB": "South", "EB": "East", "WB": "West"}
    rl_nodes, missing = {}, []
    for site in RLC:
        n = node_for(S, B.norm(site["a"]), B.norm(site["b"]))
        if n is None:
            missing.append(site); continue
        e = rl_nodes.setdefault(n, {"streets": set(), "dirs": set(), "redLight": False, "rtor": False})
        e["streets"] |= {B.base(site["a"]), B.base(site["b"])}
        dirs = set(re.findall(r"\b(NB|SB|EB|WB)\b", site["as_listed"]))
        if "no right turn" not in site["as_listed"]:
            e["redLight"] = True
            e["dirs"] |= {WORD[d] for d in dirs}
            e["rtor"] |= "right-turn" in site["as_listed"]
    assert not missing, missing

    def red_at(nodes_map):
        def f(v):
            if not (v["ix20"] and v["node"] in nodes_map):
                return False
            e = nodes_map[v["node"]]
            if not citable(v):
                return False
            if e is None:
                return v["pcf"] in RED
            return e["redLight"] and (v["pcf"] in RED or (e["rtor"] and v["pcf"] == "21453(b)"))
        return f

    def on_approach(v):
        e = rl_nodes[v["node"]]
        st, d = ptrav.get((v["case"], fault.get(v["case"])), ("", None))
        return d in e["dirs"] and st in e["streets"]

    red18 = red_at(rl_nodes)
    R["redLight"] = {"intersections": len(rl_nodes), "approaches": sum(x["approaches"] for x in RLC),
                     "approachShare": round(sum(x["approaches"] for x in RLC) / R["city"]["signalApproaches"], 4),
                     "intersectionsSignalized": len(set(rl_nodes) & sig_ix),
                     "all": pool(at20(set(rl_nodes))), "redCause": pool(red18),
                     "redCauseOnApproach": pool(lambda v: red18(v) and on_approach(v)),
                     "redCauseCity": pool(lambda v: v["pcf"] in RED), "redCauseCityCitable": pool(lambda v: v["pcf"] in RED and citable(v)),
                     "redCauseNoFaultParty": pool(lambda v: red18(v) and (v["case"], fault.get(v["case"])) not in ptrav),
                     "everySignal": {"all": pool(at20(sig_ix)), "redCause": pool(red_at({n: None for n in sig_ix}))},
                     "faultCasesFound": round(sum(1 for v in V if red18(v) and (v["case"], fault.get(v["case"])) in ptrav) / max(1, sum(1 for v in V if red18(v))), 3)}

    # No right turn on red and daylighting: signalized intersections; every intersection.
    R["signals"] = {"share": round(len(sig_ix) / len(ixs), 4), "all": pool(at20(sig_ix)),
                    "walkBike": pool(lambda v: at20(sig_ix)(v) and v["role"] in ("Pedestrian", "Bicyclist"))}
    # No right turn on red: pedestrians hurt at a signal where any driver was turning right (Utah's effect is on right-turn
    # pedestrian crashes). The Tenderloin has had NTOR signs since fall 2021, so its share (2022 to 2025) is taken out.
    tl_cnn = {int(x["cnn"]) for x in sig if x.get("analysis_neighborhood") == "Tenderloin" and x.get("cnn")}
    ntor = lambda v: at20(sig_ix)(v) and v["case"] in right_turn
    R["ntor"] = {"walkBike": pool(lambda v: ntor(v) and v["role"] in ("Pedestrian", "Bicyclist")), "walk": pool(lambda v: ntor(v) and v["role"] == "Pedestrian")}
    for nm, roles in (("walkBike", ("Pedestrian", "Bicyclist")), ("walk", ("Pedestrian",))):
        tl = [v for v in V if ntor(v) and v["role"] in roles and v["node"] in tl_cnn and v["y"] >= "2022"]
        R["ntor"][nm + "Tenderloin"] = {"hurt": round(len(tl) / 4, 1), "ksi": round(sum(v["ksi"] for v in tl) / 4, 1)}
        R["ntor"][nm + "OutsideTenderloin"] = {k: round(R["ntor"][nm][k] - R["ntor"][nm + "Tenderloin"][k], 1) for k in ("hurt", "ksi")}
    R["intersections"] = {"all": pool(at20(ixs)),
                          "walk": pool(lambda v: at20(ixs)(v) and v["role"] == "Pedestrian"),
                          "walkBike": pool(lambda v: at20(ixs)(v) and v["role"] in ("Pedestrian", "Bicyclist")),
                          "xwalk": pool(lambda v: at20(ixs)(v) and v["cause"] == "xwalk"),
                          "unsignalized": pool(lambda v: at20(ixs)(v) and v["node"] not in sig_ix),
                          "unsignalizedWalk": pool(lambda v: at20(ixs)(v) and v["node"] not in sig_ix and v["role"] == "Pedestrian")}
    R["ix20City"] = pool(lambda v: v["ix20"])
    R["ix20Walk"] = pool(lambda v: v["ix20"] and v["role"] == "Pedestrian")
    R["xwalkCity"] = pool(lambda v: v["cause"] == "xwalk")

    # Maximum effect: the high end of each measured effect, applied to the pool it was measured on. Not combined.
    T, K = len(V) / n_years, sum(v["ksi"] for v in V) / n_years
    rows = []
    def row(program, reach, all_, cause_, hi, reasoning):
        """all_ is every person hurt in the reach; cause_ the people whose coded cause the program targets (None when the
        effect's own unit is already cause-specific). The table figure is the effect on all_, capped at cause_."""
        un = {k: hi[k] * all_[kk] for k, kk in (("hurt", "hurt"), ("ksi", "ksi"))}
        cap = {k: min(un[k], cause_[k]) for k in un} if cause_ else un
        rows.append({"program": program, "reach": reach,
                     "reach_injuries_per_yr": all_["hurt"], "reach_ksi_per_yr": all_["ksi"],
                     "reach_injuries_pct": round(100 * all_["hurt"] / T, 1), "reach_ksi_pct": round(100 * all_["ksi"] / K, 1),
                     "cause_injuries_per_yr": cause_["hurt"] if cause_ else None, "cause_ksi_per_yr": cause_["ksi"] if cause_ else None,
                     "cause_injuries_pct": round(100 * cause_["hurt"] / T, 1) if cause_ else None,
                     "cause_ksi_pct": round(100 * cause_["ksi"] / K, 1) if cause_ else None,
                     "max_effect": hi, "uncapped_injuries_n_per_yr": round(un["hurt"], 1), "uncapped_ksi_n_per_yr": round(un["ksi"], 1),
                     "injuries_n_per_yr": round(cap["hurt"], 1), "ksi_n_per_yr": round(cap["ksi"], 1),
                     "injuries_pct_max": round(100 * cap["hurt"] / T, 1), "ksi_pct_max": round(100 * cap["ksi"] / K, 1),
                     "reasoning": reasoning})
    z = R["speed"]["street2"]
    row("Speed cameras, 33 locations", "%d blocks within 2 blocks along the camera street, %.1f%% of %d blocks" % (z["blocks"], 100 * z["blockShare"], len(street_segs)),
        z["all"], z["speedCauseCitable"], {"hurt": 0.24, "ksi": 0.29},
        "Reaches people hurt within two blocks along the 33 camera streets. Our recheck measured 0.88 (0.76 to 0.99) for all people hurt there, "
        "so the max is 24% of them (KSI: Tilahun 2023's high end, 29%), capped at the people coded unsafe speed in crashes a driver (or no one recorded) was blamed for.")
    rl = R["redLight"]
    row("Red light cameras, 25 approaches at 18 intersections", "%d approaches, %.2f%% of %d signal approaches" % (rl["approaches"], 100 * rl["approachShare"], R["city"]["signalApproaches"]),
        rl["all"], rl["redCause"], {"hurt": 0.32, "ksi": 0.32},
        "Reaches the 18 camera intersections. The Campbell review's high end, 32% of all injury crashes at the site, is capped at the people coded red light running there with a driver (or no one recorded) at fault.")
    row("Red light cameras at every signal", "%d signalized intersections" % len(sig_ix), rl["everySignal"]["all"], rl["everySignal"]["redCause"], {"hurt": 0.32, "ksi": 0.32},
        "The same effect and cap at every signal, a ceiling for a citywide program nobody has proposed.")
    row("No right turn on red at every signal", "%d signalized intersections, %.1f%% of %d intersections" % (len(sig_ix), 100 * R["signals"]["share"], len(ixs)),
        R["ntor"]["walkOutsideTenderloin"], None, {"hurt": 0.79, "ksi": 0.79},
        "Reaches people walking hurt at a signal where a driver was turning right, outside the Tenderloin's existing ban. Utah DOT 2023's upper bound, 79% fewer right-turn pedestrian crashes, is the max.")
    row("Daylighting at every intersection", "%d intersections, 100%%" % len(ixs), R["ix20Walk"], None, {"hurt": 0.32, "ksi": 0.32},
        "Reaches every pedestrian hurt at an intersection (coded within 20 ft). NYC DOT 2025 found hardened daylighting about 32% fewer pedestrian injuries, with no interval published; SF's is paint, not hardened.")
    R["rows"] = rows
    R["denominators"] = {"injuries_per_yr": round(T, 1), "ksi_per_yr": round(K, 1), "years": "2021-2025"}

    # Speed-related causes (docstring): the primary factor, or any driver's other associated factor (OAF) violation.
    P3 = sfdata.fetch("8gtc-pjc6", select="case_id_pkey,party_number_ckey,party_type,oaf_viol_section,collision_datetime",
                      where="collision_datetime >= '2021-01-01T00:00:00'", floor=30000)
    R["partiesOafFetched"] = P3.fetched_on.isoformat()
    oaf_driver_party = collections.defaultdict(set)
    for p_ in P3.rows:
        if p_.get("party_type") == "Driver" and speed_code(p_.get("oaf_viol_section")):
            oaf_driver_party[p_["case_id_pkey"]].add(p_.get("party_number_ckey"))
    oaf_driver = set(oaf_driver_party)
    oaf_any = {p_["case_id_pkey"] for p_ in P3.rows if speed_code(p_.get("oaf_viol_section"))}
    oaf_left = collections.defaultdict(set)
    for p_ in P3.rows:
        g = left_out_group(p_.get("oaf_viol_section"))
        if g and p_.get("party_type") == "Driver":
            oaf_left[g].add(p_["case_id_pkey"])
    pcf_speed = lambda v: speed_code(v["pcf"])
    speed_related = lambda v: (pcf_speed(v) and citable(v)) or v["case"] in oaf_driver
    speed_any = lambda v: pcf_speed(v) or v["case"] in oaf_any
    coded = lambda v: v["cause"] == "speed" and citable(v)
    R["speedRelatedCity"] = {
        "sections": SPEED_SECTIONS,
        "codedCause": pool(coded), "speedRelated": pool(speed_related), "speedRelatedAnyParty": pool(speed_any),
        "pcfOnly": pool(lambda v: pcf_speed(v) and citable(v)), "oafDriverOnly": pool(lambda v: v["case"] in oaf_driver and not (pcf_speed(v) and citable(v))),
        "pcfCodes": {c: pool(lambda v, c=c: v["pcf"] == c and citable(v)) for c in sorted({v["pcf"] for v in V if pcf_speed(v)})}}
    R["speedRelatedSensitivity"] = {g: {"why": SPEED_LEFT_OUT[g],
                                        "addsCity": pool(lambda v, g=g: not speed_related(v) and ((left_out_group(v["pcf"]) == g and citable(v)) or v["case"] in oaf_left[g]))}
                                    for g in SPEED_LEFT_OUT}

    # Speed cameras in blocks (the table's reach): camera block plus two blocks each way along the camera street.
    R["speedBlocks"] = {}
    for mode, through in (("block", False), ("blockThrough", True)):
        blocks = build_blocks(S, street_segs, through)
        nb, segs, nodes, streets_at = block_reach(S, blocks, locs, 2)
        inz = lambda v, segs=segs, nodes=nodes: (v["node"] in nodes) if v["node"] is not None else (v["seg"] in segs)

        def on_street(v, parties, streets_at=streets_at):
            """A speeding party was travelling the camera street (party street_of_travel; "EMBARCADERO NORTH" matches
            "EMBARCADERO"), not a cross street. Second pipeline review, 2026-12-14: 4 of the 25 KSI were on a cross street."""
            cams = streets_at[("node", v["node"]) if v["node"] is not None else ("seg", v["seg"])]
            for pn in parties:
                st = ptrav.get((v["case"], pn), ("", None))[0]
                if st and any(st == c or st.startswith(c + " ") or c.startswith(st + " ") for c in cams):
                    return True
            return False
        speeders = lambda v: ({fault.get(v["case"])} if pcf_speed(v) and citable(v) else set()) | oaf_driver_party.get(v["case"], set())
        R["speedBlocks"][mode] = {
            "cityBlocks": len(blocks), "blocks": nb, "blockShare": round(nb / len(blocks), 4),
            "codedCause": pool(lambda v, f=inz: f(v) and coded(v)),
            "speedRelated": pool(lambda v, f=inz: f(v) and speed_related(v)),
            "codedCauseOnCameraStreet": pool(lambda v, f=inz, o=on_street: f(v) and coded(v) and o(v, {fault.get(v["case"])})),
            "speedRelatedOnCameraStreet": pool(lambda v, f=inz, o=on_street: f(v) and speed_related(v) and o(v, speeders(v))),
            "speedRelatedAnyParty": pool(lambda v, f=inz: f(v) and speed_any(v)),
            "allCauses": pool(inz),
            "sensitivity": {g: pool(lambda v, f=inz, g=g: f(v) and not speed_related(v) and ((left_out_group(v["pcf"]) == g and citable(v)) or v["case"] in oaf_left[g]))
                            for g in SPEED_LEFT_OUT}}

    # Daylighting, the table's rule: pedestrians hurt within 20 ft of an intersection; at a corner without a signal every
    # cause but impaired driving; at a signal only where a driver was turning right, left or U, and not red light running.
    left_turn = {p_["case_id_pkey"] for p_ in P2.rows if p_.get("party_type") == "Driver" and p_.get("move_pre_acc") in ("Making Left Turn", "Making U Turn")}
    def daylight(v, red=("21453(a)", "21453(c)")):
        """red: the codes treated as red light running. The table's figure leaves out 21453(a) and (c) only; Codex review,
        2026-12-14: the city's "21453cvc" is red light running too (RED), reported as ruleGAllRedCodes."""
        if not (v["ix20"] and v["role"] == "Pedestrian") or v["cause"] == "dui":
            return False
        if v["node"] not in sig_ix:
            return True
        return (v["case"] in right_turn or v["case"] in left_turn) and not v["pcf"].startswith(red)
    R["daylighting"] = {"ruleG": pool(daylight), "ruleGAllRedCodes": pool(lambda v: daylight(v, RED)),
                        "atRealIntersections": pool(lambda v: daylight(v) and v["node"] in ixs),
                        "pedestriansAt20ft": pool(lambda v: v["ix20"] and v["role"] == "Pedestrian")}

    # The table's figures: KSI a year as a share of all KSI a year, 2021 to 2025, one decimal.
    pct = lambda x: round(100 * x / K, 1)
    def three(p):
        """Per year, share, and people over the five years (a one-decimal share of ~1,500 KSI moves with one person)."""
        return {"ksiPerYr": p["ksi"], "hurtPerYr": p["hurt"], "ksiPct": round(100 * p["shareKsi"], 1), "hurtPct": round(100 * p["shareHurt"], 1),
                "ksiPeople": round(p["ksi"] * n_years), "hurtPeople": round(p["hurt"] * n_years)}
    dl = [v for v in V if daylight(v)]
    R["table"] = {
        "denominators": {"ksiPerYr": round(K, 1), "hurtPerYr": round(T, 1), "ksiPeople": round(K * n_years), "years": "2021-2025"},
        "speedCameras": {mode: {"blocks": R["speedBlocks"][mode]["blocks"],
                                **{rule: three(R["speedBlocks"][mode][rule]) for rule in ("codedCause", "codedCauseOnCameraStreet", "speedRelated",
                                                                         "speedRelatedOnCameraStreet", "speedRelatedAnyParty", "allCauses")}}
                         for mode in ("block", "blockThrough")},
        "redLightCameras": {"codedCause": three(R["redLight"]["redCause"]), "allCauses": three(R["redLight"]["all"])},
        "noRightTurnOnRed": {"ksiPerYr": R["ntor"]["walkOutsideTenderloin"]["ksi"], "ksiPct": pct(R["ntor"]["walkOutsideTenderloin"]["ksi"])},
        "daylighting": {"ksiPerYr": round(sum(v["ksi"] for v in dl) / n_years, 1), "ksiPct": pct(sum(v["ksi"] for v in dl) / n_years)}}

    # Checks: the snap reaches almost everyone; the signal inventory matches the centerline nodes.
    assert unsnapped / len(V) < 0.01, unsnapped
    assert R["city"]["signalIntersections"] / R["city"]["signals"] > 0.9, R["city"]
    sb = R["speedBlocks"]["block"]
    assert sb["codedCause"]["ksi"] <= sb["speedRelated"]["ksi"] <= sb["speedRelatedAnyParty"]["ksi"] <= sb["allCauses"]["ksi"], sb
    return R


# The figures the Injuries page's programs table prints today (site/content/transportation/safer-streets-whitepaper/
# part-1/injuries.mdx, read 2026-12-18). --check fails if the pipeline stops producing them.
PAGE = {("speedCameras", "block", "speedRelated", "ksiPct"): 1.7, ("speedCameras", "block", "allCauses", "ksiPct"): 8.7,
        ("redLightCameras", "codedCause", "ksiPct"): 0.4, ("redLightCameras", "allCauses", "ksiPct"): 1.4,
        ("noRightTurnOnRed", "ksiPct"): 1.6, ("daylighting", "ksiPct"): 12.6}


def get(d, path):
    for k in path:
        d = d[k]
    return d


def drift(old, new, path=()):
    """Every leaf that differs between two JSON values, as (path, old, new)."""
    if isinstance(old, dict) and isinstance(new, dict):
        out = []
        for k in sorted(set(old) | set(new)):
            if (k in old) != (k in new):
                out.append(("/".join(map(str, path + (k,))), old.get(k, "(missing)"), new.get(k, "(missing)")))
            else:
                out += drift(old[k], new[k], path + (k,))
        return out
    if isinstance(old, list) and isinstance(new, list) and len(old) == len(new):
        return [x for i, (a, b) in enumerate(zip(old, new)) for x in drift(a, b, path + (i,))]
    return [] if old == new else [("/".join(map(str, path)), old, new)]


def main():
    R = compute()
    s = json.dumps(R, indent=1, sort_keys=True) + "\n"
    page = [(k, v, get(R["table"], k)) for k, v in PAGE.items() if get(R["table"], k) != v]
    for k, want, got in page:
        print("page figure %s: page prints %s, pipeline gives %s" % ("/".join(k), want, got), file=sys.stderr)
    if "--write" in sys.argv and "--check" in sys.argv:
        sys.exit("program-coverage: pass --write or --check, not both")
    if "--manifest" in sys.argv:
        print(json.dumps(manifest(), indent=1, sort_keys=True))
    if "--write" in sys.argv:
        os.makedirs(os.path.dirname(OUT), exist_ok=True)
        open(OUT, "w").write(s)
        open(MANIFEST, "w").write(json.dumps(manifest(), indent=1, sort_keys=True) + "\n")
        sys.exit(1 if page else 0)
    elif "--check" in sys.argv:
        old = json.load(open(OUT)) if os.path.exists(OUT) else {}
        d = drift(old, json.loads(s))
        if os.path.exists(MANIFEST):
            had = {(x["dataset"], x["sha256"]) for x in json.load(open(MANIFEST))["reads"]}
            for x in manifest()["reads"]:
                if (x["dataset"], x["sha256"]) not in had:
                    print("input %s (%s rows, read %s) is not the read the tracked output used; figures may move"
                          % (x["dataset"], x["rows"], x["fetched_on"]), file=sys.stderr)
        for path, a, b in d[:40]:
            print("drift %s: tracked %s, now %s" % (path, a, b), file=sys.stderr)
        if d or page:
            sys.exit(1)
        print("program-coverage: %s unchanged; the table's %d figures reproduce" % (os.path.relpath(OUT, ROOT), len(PAGE)))
        return
    print(json.dumps(R["table"], indent=1, sort_keys=True))
    if page:
        sys.exit(1)


if __name__ == "__main__":
    main()
