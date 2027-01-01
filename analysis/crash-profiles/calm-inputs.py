#!/usr/bin/env python3
"""Inputs for the crash fix explorer's calm routes measure (lib/calm.py, outcomes.py): the turns walking and biking
commutes make at each corner, each corner's control, and each block's measured car speed.

    python3 analysis/crash-profiles/calm-inputs.py   # writes data/extract/calm-inputs/calm-inputs.json
    python3 analysis/crash-profiles/calm-inputs.py --turns   # the commute turns alone, from held files, after street-roles.py route

Bryan, 2026-11-29: "calm means 100 cars at peak at under 20mph ... so changes that affect speed distribution are also
important." The crossing part of the measure needs to know where routes go straight across a street, so this routes
the trips again and keeps their turns.

TRIPS  The Street Roles Map's commutes (site/data/street-roles/commutes.json: SF residents who work in SF, LODES 8
  2023, by block group), on the same shortest routes tools/street-roles/street-roles.py's trip_use() takes: bike
  commutes half a mile to a 30-minute e-bike ride on every block but stairways and paths, walking commutes up to a
  30-minute walk on every block. The block use this gives must equal commutes.json's own, or the run stops.

TURNS  For every route, each corner it passes through gives (block in, corner, block out, trips): the route arrives
  on `block in` and leaves on `block out`. outcomes.py decides from these which street the route crosses.

CONTROL  Each corner's signal (DataSF ybh5-27n2, the types SIGNAL_TYPES counts, plus the PENDING and FUTURE SIGNAL
  rows osm-built-signals.json lists because OpenStreetMap shows them built, plus the corners confirmed-signals.json
  lists because a city page says their signal is on though the list leaves it out or calls it pending) and, for
  each block meeting it, whether traffic arriving on that block faces a stop sign (DataSF 4542-gpa3, one row per sign
  with the corner's CNN, its street and cross street, and the direction of traffic it faces; status L left out, as
  fix-reach.py does). A sign stops arms of one street only (match_stops()). The facing is only ever N, S, E or W, so
  on SoMa's 45-degree grid it is as near an alley's arm as the arterial's beside it, and the street names decide: of
  the arms whose direction of travel toward the corner is within 50 degrees of the facing, the sign goes to those on
  its street, else (when its street meets the corner, and not only from the far side) those on its cross street,
  since some rows name the street the pole stands on (23RD AVE at Kirkham facing WB); else the nearest arm of its
  street within 90 degrees (an alley a little off the facing, a street that bends). An arm whose traffic only leaves
  the corner is passed over for one that brings traffic in. A sign left over goes, once every other sign is placed,
  to the one arm within 50 degrees that no sign stops and that isn't on its cross street, when its street or cross
  street meets the corner: a street that changes name across it (15th St becomes 8th St at Carolina). A sign naming
  no street at the corner stops nothing: its approach isn't on the network or its row is wrong, and handing it to
  whatever arm is nearest its facing is how an alley's sign stopped 3rd St. A one-way block (3psu-pn9h oneway) whose
  traffic only leaves a corner is listed in outbound_only: no car arrives on it to stop.
  A signal row goes to a corner by its point, not its cnn: the nearest network corner within SIGNAL_SNAP_FT
  (signal_corners()). Its cnn's corner keeps the signal too when it is also that near, since a split intersection
  (Gough, Haight and Market) is two corners under one signal, or when it is within SIGNAL_KEEP_FT and one of the
  row's two streets meets it: a signal complex such as 12th St, Market and Franklin, or Alemany and Crescent, whose
  point sits at one corner and whose cnn names another (Fable review, 2026-12-04: six such corners lost their signal
  at 100 ft). The cnn alone places a row with no point, no corner
  that near, or a MIDBLOCK cross street, whose point should not move it to the next corner. The cnn
  alone missed 24 signalled corners (QA, 2026-12-04): rows carrying the neighbouring node's cnn at a split intersection
  (Gough and Market, Franklin and Market, Gough and Haight), rows whose cnn is no node (Cook and Geary's 2692400 for
  26924000), and rows whose node sits 80 ft or more from the signal.

SPEED  SFMTA Corridor Counts (sfmta.com/media/40635, the file tools/street-safety/hin-cut-through.py reads): a block's
  85th percentile and mean speed are the means over its count rows with a speed, in its latest count year outside March
  2020 to December 2021 (those years only when nothing else; the rule scripts/injury-exponents.py in sf-works uses),
  both directions together. A row counts for a block when its CNN is the block's and its street is the block's street;
  a row with no CNN, or one on another street, is placed by its street and cross streets, as hin-cut-through.py places
  volume rows. On a block that is an Implemented Slow Street today, a count from before the year it opened, or that
  same year, is left out, as the calm volume rule does; such a block takes SFMTA's 2023 Slow Streets evaluation instead
  (slow_speeds() says how). On a block with humps, a count from before the year of its first hump, or that year, is
  left out too, and one with an undated hump keeps no count. The file is fixed (its rows run 2010 to 2023), so the
  output records its size and SHA-256: a changed file shows as a changed hash.

HUMPS  Blocks with a Complete speed hump, cushion, table or bump in SFMTA's traffic calming layer: the hump fixes
  leave them out, and lib/calm.py pools them apart.

Checks (stop on failure): block use equal to commutes.json's for both modes, route trips times route feet equal to
block use times block feet, at least 900 blocks with a counted speed, at least 90% of stop sign corners on the
network, and at least 97% of the signs on network corners matched to an approach. Standard library only; a second run writes the same bytes.
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import collections
import csv
import difflib
import hashlib
import heapq
import importlib.util
import json
import math
import os
import re

ROOT = pathlib.Path(paths.ROOT)
HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "lib"))
sys.path.insert(0, str(ROOT / "pipeline" / "crash-augment" / "street"))
import sfdata  # noqa: E402
import street_sources  # noqa: E402
from street_fields import SIGNAL_TYPES  # noqa: E402
from lib.stable import write_text  # noqa: E402

STREETS = ROOT / "site/data/street-roles/streets.json"
COMMUTES = ROOT / "site/data/street-roles/commutes.json"
OUT = ROOT / "data/extract/calm-inputs/calm-inputs.json"
FACING_DEG = {"NB": 0, "NE": 45, "EB": 90, "SE": 135, "SB": 180, "SW": 225, "WB": 270, "NW": 315}
SIGNAL_SNAP_FT = 100   # a signal's point to its corner: the nearest network corner this near (signal_corners())
SIGNAL_KEEP_FT = 250   # its cnn's corner keeps the signal up to this far when it is on one of the row's streets
OSM_BUILT = HERE / "osm-built-signals.json"
CONFIRMED = HERE / "confirmed-signals.json"
FACING_TOL = 50   # degrees between a sign's facing and an arm's direction of travel toward the corner
OWN_TOL = 70      # the same, for an arm of the sign's own street bringing traffic in, before its cross street
NAMED_TOL = 90    # the same, for an arm of the sign's own street, when nothing nearer matched
STREET_SUFFIX = {"ST", "STREET", "AVE", "AV", "AVENUE", "BLVD", "BL", "WAY", "WY", "DR", "TER", "PL", "CT", "LN",
                 "RD", "ALY", "AL", "HWY", "HIGHWAY", "CIR", "PLZ", "STWY", "LOOP", "ROW", "SQ", "EXPY", "RAMP",
                 "PATH", "TI", "JR"}
STREET_ALIAS = {"ST": "SAINT", "MT": "MOUNT"}   # a first word only: ST JOSEPHS is SAINT JOSEPHS AVE
STREET_SIDE = {"N": "NORTH", "S": "SOUTH", "E": "EAST", "W": "WEST"}   # a last word only: MISSION BAY BLVD N
COVID = ((2020, 3), (2021, 12))
SLOW_EVAL = ROOT / "data/slow-streets/evaluations.csv"
TURN_MIN = 0.05

_spec = importlib.util.spec_from_file_location("hct", ROOT / "tools/street-safety/hin-cut-through.py")
HCT = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(HCT)
_spec = importlib.util.spec_from_file_location("street_roles", ROOT / "tools/street-roles/street-roles.py")
HCT_SR = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(HCT_SR)
_spec = importlib.util.spec_from_file_location("cp", HERE / "crash-profiles.py")
CP = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(CP)


def check(ok, what):
    if not ok:
        raise SystemExit("calm-inputs: check failed: " + what)


def cnn(v):
    return str(v or "").split(".")[0]


def bearing(a, b):
    """Compass bearing in degrees from lon/lat a to b."""
    dx = (b[0] - a[0]) * math.cos(math.radians((a[1] + b[1]) / 2))
    dy = b[1] - a[1]
    return math.degrees(math.atan2(dx, dy)) % 360


def network(B):
    """Node CNNs and coordinates for the Street Roles node indexes, and each block's travel bearing toward each end,
    from the street lane's held 3psu-pn9h copy."""
    rows = {cnn(r.get("cnn")): r for r in street_sources.held("streets").rows}
    n_cnn, n_xy = {}, {}
    toward = {}   # (block index, node index) -> bearing of travel along the block arriving at that node
    miss = 0
    for i, c in enumerate(B["cnn"]):
        r = rows.get(c)
        g = (r or {}).get("line") or {}
        co = g.get("coordinates") or []
        if not r or len(co) < 2:
            miss += 1
            continue
        a, b = B["a"][i], B["b"][i]
        n_cnn.setdefault(a, cnn(r.get("f_node_cnn")))
        n_cnn.setdefault(b, cnn(r.get("t_node_cnn")))
        n_xy.setdefault(a, co[0])
        n_xy.setdefault(b, co[-1])
        toward[(i, b)] = bearing(co[-2], co[-1])
        toward[(i, a)] = bearing(co[1], co[0])
    check(miss < 0.01 * len(B["cnn"]), "%d of %d Street Roles blocks missing from the held centerlines" % (miss, len(B["cnn"])))
    return n_cnn, n_xy, toward


def street_words(s):
    """A street name's words for matching: upper case, apostrophes and periods dropped, a first ST or MT and a last
    N, S, E or W spelled out, type words (STREET_SUFFIX) dropped after the first word, leading zeros off numbers
    (03RD ST, 3RD ST and 3RD are one street)."""
    t = re.sub(r"[^A-Z0-9 ]", " ", re.sub(r"['.]", "", (s or "").upper())).split()
    if not t:
        return []
    t = [STREET_ALIAS.get(t[0], t[0])] + [w for w in t[1:] if w not in STREET_SUFFIX]
    if len(t) > 1:
        t[-1] = STREET_SIDE.get(t[-1], t[-1])
    return [re.sub(r"^0+(?=\d)", "", w) for w in t]


def same_street(a, b):
    """2 when two spellings name one street word for word (MIDDLEPOINT and MIDDLE POINT RD run together the same),
    1 when one name's words are all in the other's (LOWER GREAT HWY, GREAT HWY), the words match but for initials
    (MARTIN L KING, MARTIN LUTHER KING JR DR), or one is a typo of the other (TENNEESSEE; difflib ratio 0.85 and the
    same first two letters, so never EASTWOOD for WESTWOOD, and never for a numbered street, where 8TH and 48TH
    differ by one character), else 0."""
    ta, tb = street_words(a), street_words(b)
    if not ta or not tb:
        return 0
    ca, cb = "".join(ta), "".join(tb)
    if ca == cb:
        return 2
    if set(ta) <= set(tb) or set(tb) <= set(ta):
        return 1
    if len(ta) == len(tb) and all(x == y or (len(x) == 1 and y.startswith(x)) or (len(y) == 1 and x.startswith(y))
                                  for x, y in zip(ta, tb)):
        return 1
    if ca[:2] == cb[:2] and not ca[0].isdigit() and difflib.SequenceMatcher(None, ca, cb).ratio() >= 0.85:
        return 1
    return 0


def carriageway_twins(arms, outbound):
    """{outbound arm: the inbound arms of the same divided leg} at one corner. arms: [(key, block CNN)]. A divided
    street's two carriageways share a CNN base (the CNN less its last three digits) and differ in the next digit
    (4774101 and 4774201), as carriageway_direction() reads them; 11439102 and 11439103 are one carriageway in two
    pieces, so not twins."""
    return {k: [m for m, d in arms if m not in outbound and d[:-3] == c[:-3] and d[-3] != c[-3]
                and d[-3] in "12" and c[-3] in "12"]
            for k, c in arms if k in outbound and len(c) > 3}


def match_stops(approaches, signs, outbound=frozenset(), twins=None):
    """The approaches at one corner that face a stop sign. approaches: [(key, bearing of travel toward the corner,
    street name)]. signs: [(facing bearing, street, cross street)], street "" when the row has none. outbound: keys
    whose traffic only leaves the corner. Each sign stops arms of one street, from the first of these that has any:
    1. arms of its street (same_street(), word-for-word matches first) bringing traffic in, within FACING_TOL of its
       facing; once every sign has had that step, such arms within OWN_TOL that no sign stops yet (a SoMa alley a
       little off the N, S, E or W facing, where the arm a perpendicular facing reaches is already taken);
    2. where the arm of its street within FACING_TOL is a divided street's outbound carriageway, the inbound one of
       that leg (twins, carriageway_twins()): the two pinch together at a corner, so the inbound one can reach it well
       off the sign's facing; with no twin, the outbound arm;
    3. arms of its cross street within FACING_TOL, inbound first, when its street has an arm here and not every one
       arrives opposite the facing (more than 180 - FACING_TOL off: the sign's own approach is off the network,
       HAMPSHIRE facing SB where Hampshire only arrives northbound). Some rows name the pole's street;
    4. the nearest arm of its street within NAMED_TOL, inbound first.
    A sign with no street takes the nearest arm within FACING_TOL. Then the signs left over or doubled up:
    - a sign left over takes the one inbound arm within FACING_TOL that no sign stops and that isn't on its cross
      street, if its street or cross street meets the corner (a street renamed across it). If instead it faces a
      cross-street arm another sign took only by OWN_TOL, that other sign stops its own twin too (Clipper at Diamond
      Heights, where the centerline calls Clipper's last block Diamond Heights);
    - a sign whose arms other signs stop as well takes its own street's nearest unstopped inbound arm (named word for
      word) within NAMED_TOL where that street is divided here, else, where the corner's signs face all four ways,
      its cross street's one unstopped inbound arm within FACING_TOL.
    More than one arm only where one street meets the corner in two blocks from the same side (a split or divided
    leg). Returns (set of keys, number of signs that stopped nothing)."""
    def off(brg, f):
        d = abs(brg - f) % 360
        return min(d, 360 - d)

    def inbound_first(keys):
        keys = sorted(keys)
        inb = [k for k in keys if k not in outbound]
        return inb or keys

    def on(name, f, tol, inbound=False):
        """Keys of the arms of street `name` within tol of facing f, best name match only; arms bringing traffic in
        only, with inbound."""
        score = [(same_street(name, nm), k) for k, b, nm in approaches
                 if off(b, f) <= tol and not (inbound and k in outbound)]
        best = max((sc for sc, _ in score), default=0)
        return [k for sc, k in score if best and sc == best]

    def nearest(name, f, tol):
        """The nearest arm of street `name` within tol of facing f, inbound before outbound."""
        wide = sorted((k in outbound, off(b, f), k) for k, b, nm in approaches
                      if off(b, f) <= tol and same_street(name, nm))
        return [wide[0][2]] if wide else []

    twins = twins or {}
    stopped, rest, left, placed = set(), [], [], []
    for f, street, cross in signs:   # first every sign whose own street brings traffic in within FACING_TOL
        pick = on(street, f, FACING_TOL, inbound=True) if street else []
        if pick:
            stopped.update(pick)
            placed.append(((f, street, cross), pick))
        else:
            rest.append((f, street, cross))
    for f, street, cross in rest:
        if not street:
            near = sorted((off(b, f), k) for k, b, _ in approaches if off(b, f) <= FACING_TOL)
            pick = [near[0][1]] if near else []
        else:
            own = [off(b, f) for k, b, nm in approaches if same_street(street, nm)]
            cross_ok = cross and own and not all(d > 180 - FACING_TOL for d in own)
            pick = ([k for k in on(street, f, OWN_TOL, inbound=True) if k not in stopped]
                    or sorted({m for k in on(street, f, FACING_TOL) for m in twins.get(k, ())})
                    or on(street, f, FACING_TOL) or (cross_ok and inbound_first(on(cross, f, FACING_TOL)))
                    or nearest(street, f, NAMED_TOL))
        if pick:
            stopped.update(pick)
            placed.append(((f, street, cross), pick))
        else:
            left.append((f, street, cross))
    unmatched = 0
    for f, street, cross in left:
        here = any(same_street(street, nm) or (cross and same_street(cross, nm)) for _, _, nm in approaches)
        free = [k for k, b, nm in approaches if off(b, f) <= FACING_TOL and k not in stopped and k not in outbound
                and not (cross and same_street(cross, nm))]
        if street and here and len(free) == 1:
            stopped.add(free[0])
            continue
        unmatched += 1
        here = set(on(cross, f, FACING_TOL, inbound=True)) & stopped if cross else set()
        for (f2, street2, _), pick in placed:
            if here & set(pick) and street2 and not on(street2, f2, FACING_TOL, inbound=True):
                stopped.update(m for k in on(street2, f2, FACING_TOL) for m in twins.get(k, ()))
    claims = collections.Counter(k for _, pick in placed for k in pick)
    all_ways = len({f for f, _, _ in signs}) == 4
    for (f, street, cross), pick in placed:
        if not street or not all(claims[k] > 1 for k in pick):
            continue
        divided = any(twins.get(k) for k, _, nm in approaches if same_street(street, nm) == 2)
        own = sorted((off(b, f), k) for k, b, nm in approaches
                     if divided and k not in stopped and k not in outbound and off(b, f) <= NAMED_TOL
                     and same_street(street, nm) == 2)
        free = [k for k, b, nm in approaches if all_ways and k not in stopped and k not in outbound
                and off(b, f) <= FACING_TOL and cross and same_street(cross, nm)]
        new = [own[0][1]] if own else free if len(free) == 1 else []
        if new:
            stopped.update(new)
            for k in pick:
                claims[k] -= 1
    return stopped, unmatched


def signal_corners(rows, n_cnn, n_xy, built=(), n_names=None):
    """Sorted network corners with a signal, from ybh5-27n2 rows ({"cnn", "type", "street1", "street2", "shape"}):
    each counted row (a SIGNAL_TYPES type, or a cnn in `built` typed PENDING or FUTURE SIGNAL) goes to the nearest
    corner within SIGNAL_SNAP_FT of its point, and to its cnn's corner as well when that is within SIGNAL_SNAP_FT
    too, or within SIGNAL_KEEP_FT and on one of the row's streets (n_names: {corner: street names meeting it});
    else (no point, no corner that near, or a MIDBLOCK row) to the corner its cnn names. Returns (corners,
    {"by_point", "by_cnn", "midblock", "unplaced"} row counts)."""
    built = set(built)
    n_names = n_names or {}
    k = math.cos(math.radians(37.76))
    ft = lambda lo, la: (lo * 364000.0 * k, la * 364000.0)  # noqa: E731
    cell = SIGNAL_SNAP_FT
    grid = collections.defaultdict(list)
    for n, (lo, la) in n_xy.items():
        x, y = ft(lo, la)
        grid[(int(x // cell), int(y // cell))].append((x, y, n))
    node_of = {v: k_ for k_, v in n_cnn.items()}
    out, tally = set(), collections.Counter()
    for r in rows:
        t = r.get("type") or ""
        c = cnn(r.get("cnn"))
        if not (t in SIGNAL_TYPES or (c in built and ("PENDING SIGNAL" in t or "FUTURE SIGNAL" in t))):
            continue
        co = ((r.get("shape") or {}).get("coordinates") or [])
        best = None
        names = {street_key(r.get("street1")), street_key(r.get("street2"))} - {""}
        mid = any("MIDBLOCK" in s for s in names)
        if len(co) == 2 and not mid:
            x, y = ft(float(co[0]), float(co[1]))
            gx, gy = int(x // cell), int(y // cell)
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for nx, ny, n in grid.get((gx + dx, gy + dy), ()):
                        d = math.hypot(nx - x, ny - y)
                        if d <= SIGNAL_SNAP_FT and (best is None or (d, n) < best):
                            best = (d, n)
        if best is not None:
            out.add(best[1])
            own = node_of.get(c)
            if own is not None and own in n_xy and own != best[1]:
                d = math.hypot(*(a - b for a, b in zip(ft(*n_xy[own]), (x, y))))
                if d <= SIGNAL_SNAP_FT or (d <= SIGNAL_KEEP_FT and on_street(names, n_names.get(own, ()))):
                    out.add(own)
            tally["by_point"] += 1
        elif c in node_of:
            out.add(node_of[c])
            tally["midblock" if mid else "by_cnn"] += 1
        else:
            tally["unplaced"] += 1
    return sorted(out), dict(sorted(tally.items()))


def confirmed_corners(n_cnn, n_names):
    """(sorted network corners confirmed-signals.json lists, the "sources" note). Stops when a row's node isn't a
    network corner or one of its streets doesn't meet it, so a mistyped cnn can't put a signal at the wrong corner."""
    rows = json.load(open(CONFIRMED, encoding="utf-8"))["rows"]
    node_of = {v: k for k, v in n_cnn.items()}
    for r in rows:
        n = node_of.get(r["cnn"])
        check(n is not None and set(r["streets"]) <= n_names[n],
              "confirmed-signals.json: %s is not the corner of %s" % (r["cnn"], " and ".join(r["streets"])))
    return sorted({node_of[r["cnn"]] for r in rows}), "%d corners with a signal a city page says is on " \
        "(confirmed-signals.json)" % len(rows)


def corner_streets(B):
    """{network corner: the street names meeting it}."""
    out = collections.defaultdict(set)
    for i, nm in enumerate(B["name"]):
        out[B["a"][i]].add(nm)
        out[B["b"][i]].add(nm)
    return out


def on_street(names, corner_names):
    """True when one of a ybh5-27n2 row's street names (often without its suffix: "DOLORES") is a street at the
    corner ("DOLORES ST")."""
    cs = {street_key(c) for c in corner_names}
    return any(c == n or c.startswith(n + " ") for n in names for c in cs)


def street_key(s):
    """A street name as both ybh5-27n2 and the centerlines can print it: upper case, a numbered street's leading
    zeros dropped ("03RD ST" and "3RD ST")."""
    s = (s or "").strip().upper()
    return s.lstrip("0") if s[:1] == "0" else s


def control(B, n_cnn, n_xy, toward, outbound):
    sig_src = sfdata.fetch("ybh5-27n2", select="cnn,type,street1,street2,shape", floor=1400)
    built = {r["cnn"] for r in json.load(open(OSM_BUILT, encoding="utf-8"))["rows"]}
    n_names = corner_streets(B)
    signal, sig_tally = signal_corners(sig_src.rows, n_cnn, n_xy, built, n_names)
    confirmed, confirmed_src = confirmed_corners(n_cnn, n_names)
    signal = sorted(set(signal) | set(confirmed))
    stops = sfdata.fetch("4542-gpa3", select="cnn,street,x_street,st_facing,status", floor=10000)
    signs = collections.defaultdict(list)   # corner CNN -> [(facing bearing, street, cross street)], one per sign
    for r in stops.rows:
        if r.get("status") == "L":
            continue
        f = (r.get("st_facing") or "").strip().upper()
        if cnn(r.get("cnn")) and f in FACING_DEG:
            signs[cnn(r.get("cnn"))].append((FACING_DEG[f], (r.get("street") or "").strip(),
                                             (r.get("x_street") or "").strip()))
    node_of = {v: k for k, v in n_cnn.items()}
    on_net = sum(1 for c in signs if c in node_of)
    check(on_net >= 0.9 * len(signs), "only %d of %d stop sign corners are network corners" % (on_net, len(signs)))
    # a MIDBLOCK row goes by its cnn on purpose, so the share is over the rows at a corner
    check(sig_tally.get("by_point", 0) >= 0.95 * (sum(sig_tally.values()) - sig_tally.get("midblock", 0)),
          "only %s of the signal rows placed by their point" % sig_tally)
    at = collections.defaultdict(list)   # node -> [(block, bearing toward it, street name)]
    for (i, n), brg in sorted(toward.items()):
        at[n].append((i, brg, B["name"][i]))
    stopped = []   # [block, node] pairs whose arriving traffic faces a stop sign
    n_signs = n_unmatched = 0
    for c in sorted(signs):
        n = node_of.get(c)
        if n is None:
            continue
        out = {i for i, _, _ in at[n] if (i, n) in outbound}
        got, miss = match_stops(at[n], sorted(signs[c]), out, carriageway_twins([(i, B["cnn"][i]) for i, _, _ in at[n]], out))
        n_signs += len(signs[c])
        n_unmatched += miss
        stopped.extend([i, n] for i in sorted(got))
    stopped.sort()
    check(n_unmatched <= 0.03 * n_signs, "%d of %d stop signs on network corners match no approach" % (n_unmatched, n_signs))
    return signal, stopped, {"signals": "DataSF ybh5-27n2, read %s; rows placed %s; PENDING or FUTURE SIGNAL rows OSM "
                                        "shows built: %d (osm-built-signals.json)" % (sig_src.fetched_on, sig_tally, len(built)),
                             "signals_confirmed": confirmed_src,
                             "stops": "DataSF 4542-gpa3, read %s" % stops.fetched_on,
                             "stop_corners": len(signs), "stop_corners_on_network": on_net,
                             "stop_signs_on_network": n_signs, "stop_signs_unmatched": n_unmatched}


def speeds(B, place, hump_year):
    """{cnn: [v85, mean, year, rows, "count"]} from SFMTA's corridor counts, and the (year, month) range of the rows used."""
    if not HCT.COUNTS.exists():   # a fixed file, read once per machine, as hin-cut-through.py does
        HCT.COUNTS.parent.mkdir(parents=True, exist_ok=True)
        HCT.COUNTS.write_bytes(HCT.read_url(HCT.COUNTS_URL, timeout=300))
    rows = list(csv.DictReader(open(HCT.COUNTS, encoding="latin-1")))
    check(len(rows) >= 8000, "corridor count file has >= 8,000 rows")
    years, _ = HCT.count_years(rows)
    name = {c: HCT.base(n) for c, n in zip(B["cnn"], B["name"])}
    slow = CP._slow_installed()
    by = collections.defaultdict(lambda: collections.defaultdict(list))
    placed = collections.Counter()
    for k, r in enumerate(rows):
        v85, vm = HCT.num(r["85_PERC_SPEED"]), HCT.num(r["AVERAGE_SPEED"])
        if not v85 or not vm or k not in years:
            continue
        street = HCT.base(r["PRIMARY_STREET"])
        c = str(int(float(r["CNN"]))) if r["CNN"].strip() else None
        if c and name.get(c) == street:
            cs = [c]
            placed["by CNN"] += 1
        else:   # no CNN, or one on another street: place by street and cross streets, as hin-cut-through.py does
            key = (street, frozenset((HCT.base(r["CROSS_STREET_1"]), HCT.base(r["CROSS_ST_2"]))))
            cs = sorted(x for x in place.get(key, ()) if name.get(x) == street)
            placed["by cross streets" if cs else "unplaced"] += 1
        y, m = years[k][0], years[k][1]
        for c in cs:
            if c in slow and y <= slow[c]:
                continue
            if c in hump_year and (hump_year[c] is None or y <= hump_year[c]):
                continue   # a count from before the block's humps, or its install year, isn't today's speed
            by[c][y].append((v85, vm, (y, m)))
    out = {}
    used = []
    pandemic = 0
    for c, ys in by.items():
        ok = [y for y in ys if not all(COVID[0] <= x[2] <= COVID[1] for x in ys[y])]
        y = max(ok) if ok else max(ys)
        pandemic += not ok
        rs = [x for x in ys[y] if not (COVID[0] <= x[2] <= COVID[1])] or ys[y]
        used += [x[2] for x in rs]
        out[c] = [round(sum(x[0] for x in rs) / len(rs), 1), round(sum(x[1] for x in rs) / len(rs), 1), y, len(rs), "count"]
    check(len(out) >= 900, "only %d blocks with a measured speed" % len(out))
    placed["blocks with only pandemic counts"] = pandemic
    return out, (min(used), max(used)), dict(placed)


def slow_speeds(B, place):
    """{cnn: [v85, median, 2023, 0, "slow"]} for Implemented Slow Street blocks, from SFMTA's 2023 Slow Streets
    evaluation as data/slow-streets/evaluations.csv holds it. The report gives medians, and for 16 streets the 25th
    and 75th percentiles (Table 8), not the 85th. A street's 85th is taken as the larger of two normal-curve readings,
    from the median and 75th (75th + (75th - median) x (1.036 - 0.674) / 0.674) and from the median and spread
    (median + 1.036 x (75th - 25th) / 1.349) [inference -- mine]. A block with its own count site median takes that
    median plus its street's 85th-to-median gap; other blocks of the street take the street's 85th. A street with no
    Table 8 row takes its 2023 corridor median plus the largest gap among the 16, the conservative reading."""
    rows = list(csv.DictReader(open(SLOW_EVAL, encoding="utf-8")))
    gap, v85 = {}, {}
    for r in rows:
        if r["scope"] == "corridor" and r["period"] == "2023" and r["speed_p75_mph"]:
            m, p25, p75 = float(r["speed_mph"]), float(r["speed_p25_mph"]), float(r["speed_p75_mph"])
            e = max(p75 + (p75 - m) * (1.036 - 0.674) / 0.674, m + 1.036 * (p75 - p25) / 1.349)
            v85[HCT.base(r["hkz3_street"])] = (round(e, 1), m)
            gap[HCT.base(r["hkz3_street"])] = e - m
    check(len(v85) >= 16, "Table 8 gives %d streets' quartiles, fewer than 16" % len(v85))
    big = max(gap.values())
    for r in rows:
        st = HCT.base(r["hkz3_street"])
        if r["scope"] == "corridor" and r["period"] == "2023" and r["speed_metric"] == "typical median" and st not in v85:
            m = float(r["speed_mph"])
            v85[st] = (round(m + big, 1), m)
            gap[st] = big
    seg = {}
    for r in rows:
        if r["scope"] == "segment" and r["period"] == "2023" and r["speed_mph"]:
            st = HCT.base(r["hkz3_street"])
            m = float(r["speed_mph"])
            for c in place.get((st, frozenset((HCT.base(r["segment_from"]), HCT.base(r["segment_to"])))), ()):
                seg[c] = (round(m + gap.get(st, big), 1), m)
    slow = CP._slow_installed()
    out = {}
    for c, n in zip(B["cnn"], B["name"]):
        st = HCT.base(n)
        if c in slow and (c in seg or st in v85):
            e, m = seg.get(c) or v85[st]
            out[c] = [e, m, 2023, 0, "slow"]
    check(len(out) >= 100, "only %d Slow Street blocks take an evaluation speed" % len(out))
    return out, sum(1 for c in out if c in seg)


def humped():
    """{cnn: the year its first Complete speed hump, cushion, table or bump went in (None: undated)} from SFMTA's
    traffic calming layer (abhw-ffzx, the street lane's held copy)."""
    h = street_sources.held("traffic_calming")
    out = {}
    for r in h.rows:
        c = cnn(r.get("cnn"))
        if not c or r.get("current_status") != "Complete" or \
                not any(w in (r.get("tc_measure") or "") for w in ("Hump", "Cushion", "Table", "Bump")):
            continue
        y = str(r.get("install_datetime") or "")[:4]
        y = int(y) if y.isdigit() else None
        out[c] = y if c not in out else (None if out[c] is None or y is None else min(out[c], y))
    return out, "DataSF abhw-ffzx, read %s" % h.read_on


def route(B, keep, origins, lo, hi):
    """Trips along each block and through each turn, for pairs whose route on the kept blocks is lo to hi feet.
    origins: {node: {dest node: trips}}."""
    adj = collections.defaultdict(list)
    for i in range(len(B["cnn"])):
        if keep[i]:
            a, b, f = B["a"][i], B["b"][i], max(1, B["ft"][i])
            adj[a].append((b, f, i))
            adj[b].append((a, f, i))
    use = [0.0] * len(B["cnn"])
    turns = collections.Counter()
    mass = 0.0
    unreached = 0.0
    for o in sorted(origins):
        dist, via, order = {}, {}, []
        h = [(0, o, -1)]
        while h:
            d, u, e = heapq.heappop(h)
            if u in dist:
                continue
            dist[u], via[u] = d, e
            order.append(u)
            for v, f, i in adj[u]:
                if v not in dist:
                    heapq.heappush(h, (d + f, v, i))
        load = collections.defaultdict(float)
        for t, n in origins[o].items():
            if t in dist and lo <= dist[t] <= hi:
                load[t] += n
                mass += n * dist[t]
            elif t not in dist:
                unreached += n
        for u in reversed(order):
            i = via[u]
            if load[u] and i >= 0:
                use[i] += load[u]
                p = B["a"][i] if B["b"][i] == u else B["b"][i]
                j = via[p]
                if j >= 0:
                    turns[(j, p, i)] += load[u]   # arrives at p on j, leaves on i
                load[p] += load[u]
    on = sum(u * max(1, f) for u, f in zip(use, B["ft"]))
    check(abs(on - mass) <= 1e-6 * max(1, mass), "route mass %.0f against block use %.0f" % (mass, on))
    return use, turns, unreached


PAIR_FT = 300      # a carriageway's partner runs within this many feet of it (Alemany's run up to 295 ft apart)
PAIR_SHARE = 0.75  # of the carriageway's length with a one-way partner beside it
PAIR_AGREE = 0.8   # of those points that must agree on the direction (the ends, where a partner bends away, disagree)


def carriageway_direction(b, cl):
    """F or T for a divided street's carriageway (a CNN ending 2xx) that 3psu-pn9h leaves two-way, or None: the
    opposite of the one-way carriageway beside it, the street's other CNNs with the same base (the CNN less its last
    three digits) that 3psu-pn9h marks F or T. Each point every 10 ft along the block takes the travel direction of the
    nearest partner piece within PAIR_FT; the block gets the opposite direction when at least PAIR_SHARE of its points
    have a partner and PAIR_AGREE of those agree. A partner that is two-way leaves the block two-way (a court's loop, Pioche St).
    The A8 routing trace (2026-12-05) found Alemany Blvd ridden against traffic this way."""
    if b["cnn"][-3:-2] != "2" or b["oneway"] != "B":
        return None
    parts = [q for k, q in cl.items() if k[:-3] == b["cnn"][:-3] and k != b["cnn"] and q["oneway"] in ("F", "T")]
    if not parts:
        return None
    segs = []   # (ax, ay, bx, by, travel dx, dy) of every partner piece
    for q in parts:
        sgn = 1 if q["oneway"] == "F" else -1
        for (ax, ay), (bx, by) in zip(q["P"], q["P"][1:]):
            segs.append((ax, ay, bx, by, sgn * (bx - ax), sgn * (by - ay)))
    votes, n = [], 0
    for (ax, ay), (bx, by) in zip(b["P"], b["P"][1:]):
        steps = max(1, int(math.hypot(bx - ax, by - ay) // 10))
        for k in range(steps):
            t = (k + 0.5) / steps
            x, y = ax + t * (bx - ax), ay + t * (by - ay)
            n += 1
            best = None
            for sx, sy, ex, ey, dx, dy in segs:
                l2 = (ex - sx) ** 2 + (ey - sy) ** 2
                u = 0.0 if l2 == 0 else max(0.0, min(1.0, ((x - sx) * (ex - sx) + (y - sy) * (ey - sy)) / l2))
                d = math.hypot(x - sx - u * (ex - sx), y - sy - u * (ey - sy))
                if best is None or d < best[0]:
                    best = (d, dx, dy)
            if best[0] <= PAIR_FT:
                votes.append("F" if (bx - ax) * best[1] + (by - ay) * best[2] < 0 else "T")
    if n and len(votes) >= PAIR_SHARE * n:
        top = collections.Counter(votes).most_common(1)[0]
        if top[1] >= PAIR_AGREE * len(votes):
            return top[0]
    return None


def one_way(B, n_cnn, cl):
    """[block, node] pairs where traffic on a one-way block only leaves the corner, so no car arrives there to stop
    (3psu-pn9h oneway: F runs from the from-node to the to-node, T the other way). A divided street's carriageway that
    3psu-pn9h leaves two-way beside a one-way partner takes the partner's opposite (carriageway_direction())."""
    node_of = {v: k for k, v in n_cnn.items()}
    out = []
    for i, c in enumerate(B["cnn"]):
        b = cl.get(c)
        if not b or len(b["nodes"]) != 2:
            continue
        ow = b["oneway"] if b["oneway"] in ("F", "T") else carriageway_direction(b, cl)
        if ow is None:
            continue
        leave = b["nodes"][0] if ow == "F" else b["nodes"][1]
        if node_of.get(leave) in (B["a"][i], B["b"][i]):
            out.append([i, node_of[leave]])
    return out


def commute_turns(S, walk_only):
    """Each mode's commute turns, on the routes and trip ends street-roles.py's trip_use() takes."""
    B, SRM = S["blocks"], HCT_SR
    C = json.load(open(COMMUTES, encoding="utf-8"))
    out_modes = {}
    for mode, keep, lo, hi in (("bike", [not x for x in walk_only], SRM.TRIP_MIN_FT, SRM.TRIP_MAX_FT),
                               ("walk", [True] * len(B["cnn"]), 0, SRM.WALK_MAX_FT)):
        od, _ = SRM.trip_corners(SRM.block_adjacency(S, lambda i: keep[i]), C, lo, hi)
        use, turns, _ = route(B, keep, od, 0, math.inf)
        want = C["use"][mode]
        bad = sum(1 for a_, b_ in zip(use, want) if abs(a_ - b_) > 1e-6)
        check(bad == 0, "%d blocks' %s use differs from commutes.json's" % (bad, mode))
        kept = {k: n for k, n in turns.items() if n >= TURN_MIN}
        dropped = sum(n for k, n in turns.items() if n < TURN_MIN)
        check(dropped <= 0.001 * sum(turns.values()), "turns under %.2f trips carry over 0.1%% of %s turn trips" % (TURN_MIN, mode))
        out_modes[mode] = {"turns": [[j, p, i, round(n, 1)] for (j, p, i), n in sorted(kept.items())],
                           "turn_trips_dropped": round(dropped, 1)}
        print("%s: %d turns, %.1f turn trips under %.2f dropped" % (mode, len(kept), dropped, TURN_MIN), file=sys.stderr)
    return out_modes


def turns_only():
    """The commute turns alone, into the held calm-inputs.json, with no fetch: after street-roles.py route."""
    S = json.load(open(STREETS, encoding="utf-8"))
    out = json.load(open(OUT, encoding="utf-8"))
    out["modes"] = commute_turns(S, [S["roles"][r] == "walk" for r in S["blocks"]["role"]])
    write_text(OUT, json.dumps(out, separators=(",", ":"), sort_keys=True) + "\n")


def signals_only():
    """confirmed-signals.json's corners alone, added to the held calm-inputs.json, with no fetch. It only adds: a row
    taken out of the list goes at the next full run."""
    B = json.load(open(STREETS, encoding="utf-8"))["blocks"]
    out = json.load(open(OUT, encoding="utf-8"))
    nodes, note = confirmed_corners(network(B)[0], corner_streets(B))
    out["signal_nodes"] = sorted(set(out["signal_nodes"]) | set(nodes))
    out["sources"]["signals_confirmed"] = note
    write_text(OUT, json.dumps(out, separators=(",", ":"), sort_keys=True) + "\n")


def main():
    S = json.load(open(STREETS, encoding="utf-8"))
    B = S["blocks"]
    walk_only = [S["roles"][r] == "walk" for r in B["role"]]
    n_cnn, n_xy, toward = network(B)
    cl, _, cl_tag = HCT.read_blocks()
    outbound = one_way(B, n_cnn, cl)
    signal, stopped, ctl_src = control(B, n_cnn, n_xy, toward, {tuple(x) for x in outbound})
    place = HCT.place_index(cl)
    bumps, bumps_src = humped()
    sp, span, placed = speeds(B, place, bumps)
    slow, slow_seg = slow_speeds(B, place)
    n_count = len(sp)
    for c, v in slow.items():
        sp.setdefault(c, v)   # a count from after the street opened wins over the evaluation
    out_modes = commute_turns(S, walk_only)
    st = os.stat(HCT.COUNTS)
    out = {
        "about": __doc__.split("\n")[0],
        "sources": {"trips": "site/data/street-roles/commutes.json (LODES 8 2023)",
                    "speeds": "SFMTA Corridor Counts CSV, https://www.sfmta.com/media/40635, counts %d-%02d to %d-%02d"
                              % (span[0] + span[1]),
                    "speeds_file": {"bytes": st.st_size, "sha256": hashlib.sha256(HCT.COUNTS.read_bytes()).hexdigest()},
                    "speeds_placed": placed, "speed_blocks_counted": n_count,
                    "slow_speeds": "SFMTA 2023 Slow Streets evaluation (data/slow-streets/evaluations.csv): %d blocks, "
                                   "%d from their own count site" % (len(slow), slow_seg),
                    "centerlines": cl_tag, "humps": bumps_src, **ctl_src},
        "signal_nodes": signal,
        "stopped_approaches": stopped,
        "outbound_only": outbound,
        "humped": sorted(bumps),
        "speed": {c: sp[c] for c in sorted(sp)},
        "speed_fields": ["v85 mph", "mean mph (median for slow)", "year", "rows", "count or slow"],
        "speed_span": [list(span[0]), list(span[1])],
        "modes": out_modes,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    write_text(OUT, json.dumps(out, separators=(",", ":"), sort_keys=True) + "\n")
    print("wrote %s: %d signal corners, %d stopped approaches, %d one-way leaving ends, %d blocks with a count speed "
          "(placed %s), %d Slow Street blocks from the evaluation, %d humped blocks" % (
              OUT.relative_to(ROOT), len(signal), len(stopped), len(outbound), n_count, placed,
              sum(1 for v in sp.values() if v[4] == "slow"), len(bumps)), file=sys.stderr)


if __name__ == "__main__":
    turns_only() if "--turns" in sys.argv[1:] else signals_only() if "--signals" in sys.argv[1:] else main()
