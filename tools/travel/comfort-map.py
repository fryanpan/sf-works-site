#!/usr/bin/env python3
"""A citywide map of the walking and biking comfort scores: every block coloured by its share comfortable, every corner by its crossing score, context layers (injuries, High Injury Network, peak traffic, speed, bike facilities, signals) and a click panel with every input and its source, plus Mapillary imagery. Writes scratch/embeds/comfort-map/ for review, or with --site the draft page's files in site/data/comfort-map/.

    SF_WORKS_SCRATCH=<path to sf-works>/scratch \
      ~/.venvs/sf-works-geo/bin/python tools/travel/comfort-map.py            # data files + index.html
    ... comfort-map.py --check                                                # the checks on the files on disk
    ... comfort-map.py --site                                                 # the same, to site/data/comfort-map/

--site writes the data files and page.html (the template, unfilled) to site/data/comfort-map/, which
site/src/pages/transportation-comfort-map.mjs publishes at /transportation/comfort-map as a draft. Its meta.json leaves
out this docstring and the branch name, keeping only the commit; carry_photos() reads the photos the last site build
wrote there, so a run without a Mapillary token keeps them.

Every input is another step's output; this step fetches nothing. It reads lib/comfort.py the way
tools/travel/residents-travel.py does, so when a branch changes the score (a signal model, a routing fix, new walking
inputs), rerunning this script redraws the map from the new code with no change here:

  blocks    comfort.load(): ComfortNetwork.score(i, "walk") and bike_parts(i) per block of Street Roles' streets.json.
            Biking is drawn per direction where the block's directions take different types (a lane one way only):
            the bikeway data gives row miles per direction of travel but not which side, so the panel says "one
            direction" and "the other".
  corners   biking: residents-travel.py crossing_shares(), the share the trip layer charges for each through move (by angle,
            not street name) through a corner, and left_turns(), its share for each left (lib/bike_turns.py: FHWA's Bike ISI left-turn
            model turned into a share, or two crossings on a separated lane), moves classed by turn_moves() (SFCTA
            BikeRouter's angle rule), legal moves only (no riding a one-way against traffic); a corner's dot is the
            lowest of those (a trip is scored by its worst crossing).
            The map draws the corner's moves, each approach on its own leg (straight on the centreline up to the corner,
            a left on the right-hand lane bending once at its edge), coloured by those shares, the lowest bold; right turns and U-turns, which the trip layer charges
            nothing, aren't drawn. The panel names the move that sets the score and folds the rest, each with its
            inputs. meta.json "left_turns" holds the
            share's spread and its check against ODOT's Exhibit 14-10 left-turn table. The panel lists
            ComfortNetwork.crossing() for every street crossed from every arriving street, with any extra figures the
            model returns. Walking follows the trip layer's sided walking graph instead (corner_costs(): every move between two
            sides of the corner, the easier way round, by its worst leg), so a walking dot is the lowest share over
            the moves it charges and each panel row says whether trips charge that crossing. A corner with no share
            carries a reason code (walk_why() from corner_costs()'s detail; corner_why() mirroring crossing_shares()
            for biking), shown as one line in its panel; meta.json counts them, on arterials too.
  context   injuries: site/data/street-safety/map.json people (severe and fatal 2022 to 2024, and every death it draws
            from 2025 on, with points) and data/extract/street-safety/light-injuries.json (every other injured person),
            DataSF nwes-mmgh and the dau3-4s8f fatality log, from FROM_DATE to the newest report, the Street Safety
            map's own reads (merge_injuries()). HIN: data/extract/access/hin-2024.json.
            Peak traffic and speed: the figures the score itself used (ComfortNetwork.mot(), speed_kmh()). Bike
            facilities and Slow Streets: site/data/bike-history/components.json, as comfort.py reads it. Signals:
            calm-inputs.json signal_nodes (DataSF ybh5-27n2), the set comfort.py treats as signals. Bike Comfort Index:
            data/extract/sfmta-bci/scores.json (SFMTA's 2023 draft BCI), each block's combined score and its two
            directions, the read the Street Safety map uses.
  time of day  lib/traffic_periods.py: seven periods (weekday AM peak, midday, PM peak, evening, night; weekend daytime and
            night), each a factor on every block's peak-hour volume and speed from SF-CHAMP's weekday period shares and the
            Telraam counters' hourly shape (its docstring has the rules). Every figure in blocks.json, corners.json and the
            panel tiles is for the default period (TP.DEFAULT, weekday AM peak); periods/<id>.json holds each period's
            block and corner scores, traffic and speed, which the page fetches when its period control changes. The
            block panel's "Time of day" row names the shape's source (a counter, an SF-CHAMP link or the class median).
  districts site/data/supervisor-districts.json (pipeline/sources/supervisor-districts.py: DataSF cqbw-m5m3, the
            2022 redistricting, already simplified to about 30 ft), copied to districts.json with only the district
            number and its rings, for the page's district focus.

Mapillary: the Graph API answers browsers only from Mapillary's own domains for the client token on hand (mapillary_tools'
token, from ~/.config/mapillary/configs/MLY_<id>_<secret>, or MAPILLARY_TOKEN), so the page can't ask it. Instead this
step reads Mapillary's public coverage tiles (mly1_public, zoom 14, the layer scripts/mapillary-coverage.py in sf-works
reads; CORS-free server side) and keeps, for each corner and for points every MLY_STEP_FT along each block, up to three
images within MLY_NEAR_FT, newest first and one per sequence, else the nearest within MLY_FAR_FT. The page shows the
first in Mapillary's own embed viewer (mapillary.com/embed) and the others as buttons. The token is used here only, is
never printed and is written nowhere; the tiles are cached in scratch/runs/mapillary-coverage/tiles for MLY_MAX_AGE_D
days. With no token, the photos the last build wrote are carried over unchanged (carry_photos()) and nothing is
fetched. --no-mapillary skips it, and the page then links to Mapillary's viewer at the spot.

Checks (a failure exits 1 and leaves the old files): every block has a walking share in 0..1; every ridden block's
direction fractions sum to 1; the bike share is in 0..1 and no biking share, block or corner, in any period, is above
comfort.CAR_FREE_BIKE_SHARE; at least 1,000 corners scored for walking; the injury count
within 2% of the sources' own totals for the same dates; HIN lines non-empty. Idempotent: no run date is written,
floats are rounded and keys sorted.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import datetime as dt
import collections
import glob
import json
import math
import os
import subprocess

ROOT = pathlib.Path(paths.ROOT)
SCR = pathlib.Path(os.environ.get("SF_WORKS_SCRATCH") or ROOT / "scratch")
OUT = SCR / "embeds" / "comfort-map"
SITE_OUT = ROOT / "site" / "data" / "comfort-map"   # --site: the draft page's files
SITE = False
TEMPLATE = pathlib.Path(__file__).with_name("comfort-map.html")
STREETS = ROOT / "site/data/street-roles/streets.json"
TRAFFIC = ROOT / "data/extract/residential-traffic/blocks.json"
WALK = ROOT / "data/extract/walk-inputs/blocks.json"
INPUTS = ROOT / "data/extract/calm-inputs/calm-inputs.json"
SAFETY = ROOT / "site/data/street-safety/map.json"
LIGHT = ROOT / "data/extract/street-safety/light-injuries.json"
HIN = ROOT / "data/extract/access/hin-2024.json"
DISTRICTS = ROOT / "site/data/supervisor-districts.json"   # DataSF cqbw-m5m3, the 2022 Supervisor District lines
TELRAAM = ROOT / "data/extract/telraam/segments.json"   # tools/street-safety/telraam-sf.py; its hourly reports are cached in scratch/runs/telraam
BCI = ROOT / "data/extract/sfmta-bci/scores.json"   # SFMTA and Toole Design's 2023 draft Bike Comfort Index, as the Street Safety map reads it
FROM_DATE = "2021-01-01"   # the Street Safety map's default range, 2021 to the newest report
TOL = 2                    # line simplification, in 1e-5 degree steps (about 2 m)
TILE = 0.01                # detail tiles, degrees on a side
TYPES = ["flex", "rigid", "paint", "paint_busy", "slow", "shared"]
TYPE_LABEL = {"flex": "Separated lane (flex posts)", "rigid": "Path or hard barrier", "paint": "Painted lane",
              "paint_busy": "Painted lane on an arterial", "slow": "Slow Street, no lane", "shared": "No lane, sharing with cars"}
FAC_LABEL = {"rigid": "Class I path", "flex": "Class IV separated lane", "lane": "Class II painted lane", None: "no lane"}
BIKE_CAP = 0.81   # lib/comfort.py CAR_FREE_BIKE_SHARE, the ceiling on every biking share; tests check the two agree
CLS_LABEL = {0: "other", 1: "freeway", 2: "major arterial", 3: "arterial", 4: "collector", 5: "residential", 6: "freeway ramp"}


def read(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def decode_lines(L):
    out, k, cx, cy = [], 0, 0, 0
    d = L["d"]
    for n in L["n"]:
        run = []
        for _ in range(n):
            cx += d[k]; cy += d[k + 1]; k += 2
            run.append((cx, cy))
        out.append(run)
    return out


def simplify(run, tol):
    if len(run) < 3:
        return run
    keep = [False] * len(run)
    keep[0] = keep[-1] = True
    stack = [(0, len(run) - 1)]
    while stack:
        i, j = stack.pop()
        (ax, ay), (bx, by) = run[i], run[j]
        L = math.hypot(bx - ax, by - ay)
        far, at = -1, -1
        for m in range(i + 1, j):
            px, py = run[m]
            off = abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / L if L else math.hypot(px - ax, py - ay)
            if off > far:
                far, at = off, m
        if far > tol:
            keep[at] = True
            stack += [(i, at), (at, j)]
    return [p for p, k in zip(run, keep) if k]


def encode(runs, tol=0):
    """sfMap's encodeRuns on integer 1e-5 runs: {n, d}, each point the offset from the one before."""
    n, d, cx, cy = [], [], 0, 0
    for run in runs:
        kept = simplify(run, tol)
        n.append(len(kept))
        for x, y in kept:
            d += [x - cx, y - cy]
            cx, cy = x, y
    return {"n": n, "d": d}


def enc_points(pts):
    d, cx, cy = [], 0, 0
    for x, y in pts:
        x, y = round(x * 1e5), round(y * 1e5)
        d += [x - cx, y - cy]
        cx, cy = x, y
    return d


MLY_Z, MLY_STEP_FT, MLY_NEAR_FT, MLY_FAR_FT, MLY_MAX_AGE_D = 14, 250, 100, 250, 7
MLY_CORNER_MIN_FT = 15  # a flat photo nearer the corner than this stands in the intersection and shows past it
MLY_CORNER_DEG = 45     # a corner photo faces the corner when the camera-to-corner bearing is this close to its heading
MLY_BLOCK_DEG = 30      # a block photo faces along the street when its heading is this close to the street, either way
MLY_BLOCK_PERP_FT = 40  # a block photo is taken on the block: this near its line ...
MLY_BLOCK_END_FT = 30   # ... and this far from either end (less on a short block)
FT_LAT = 364000.0
FT_LON = FT_LAT * math.cos(math.radians(37.76))


def mly_tile(x, y, tok):
    import time
    import urllib.request
    d = SCR / "runs" / "mapillary-coverage" / "tiles"
    d.mkdir(parents=True, exist_ok=True)
    p = d / ("%d_%d_%d.mvt" % (MLY_Z, x, y))
    if not p.exists() or time.time() - p.stat().st_mtime > MLY_MAX_AGE_D * 86400:
        url = "https://tiles.mapillary.com/maps/vtp/mly1_public/2/%d/%d/%d?access_token=%s" % (MLY_Z, x, y, tok)
        try:
            with urllib.request.urlopen(url, timeout=180) as r:
                data = r.read()
            tmp = p.with_suffix(".part")
            tmp.write_bytes(data)
            os.replace(tmp, p)
        except OSError as e:
            if not p.exists():
                raise SystemExit("mapillary tile %d/%d/%d: %s" % (MLY_Z, x, y, type(e).__name__))
            print("mapillary tile %d/%d not re-read; kept the cached copy" % (x, y), file=sys.stderr)
    return p


def angdiff(a, b):
    return abs((a - b + 180.0) % 360.0 - 180.0)


def mapillary_near(targets, meta):
    """For each (lon, lat) target, up to three images [[id, captured day "YYYY-MM-DD", is_pano 0/1, feet, lon 1e-5,
    lat 1e-5, heading degrees], ...], the ones that show the target first. meta per target: ("c",) for a corner, or
    ("b", street bearing, feet along the block, block length) for a point on a block. A corner photo faces the corner
    when the bearing from camera to corner is within MLY_CORNER_DEG of its heading; a block photo is one taken on the
    block (within MLY_BLOCK_PERP_FT of its line, MLY_BLOCK_END_FT from the ends) heading within MLY_BLOCK_DEG of the
    street either way. A 360 image faces every way; a flat one nearer a corner than MLY_CORNER_MIN_FT does not count. Facing photos within MLY_NEAR_FT come first, newest first, then the
    rest by distance, one per sequence; with none near, the nearest within MLY_FAR_FT. Headings are the tiles'
    compass_angle; corner picks then take Mapillary's computed_compass_angle (mly_computed_angles())."""
    tok = mapillary_token()
    if not tok:   # before the imports, so a machine without the Mapillary packages carries the last photos
        return None
    import datetime
    import mapbox_vector_tile
    import numpy as np
    from scipy.spatial import cKDTree
    T = np.array([(lo * FT_LON, la * FT_LAT) for lo, la in targets])
    tt = cKDTree(T)
    n = 2 ** MLY_Z

    def tile_of(lon, lat):
        return (int((lon + 180) / 360 * n),
                int((1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n))

    def judge(h, dft, cx, cy, heading, pano):
        """(eligible, facing) of a photo at camera feet (cx, cy) for target h."""
        m = meta[h]
        dx, dy = T[h][0] - cx, T[h][1] - cy
        if m[0] == "c":
            to = math.degrees(math.atan2(dx, dy)) % 360
            return True, bool(pano) or (dft >= MLY_CORNER_MIN_FT and angdiff(to, heading) <= MLY_CORNER_DEG)
        _, th, along, L = m
        ux, uy = math.sin(math.radians(th)), math.cos(math.radians(th))
        a = along + (-dx * ux - dy * uy)          # the camera's feet along the block
        perp = abs(-dx * uy + dy * ux)
        end = min(MLY_BLOCK_END_FT, L / 4.0)
        on = perp <= MLY_BLOCK_PERP_FT and end <= a <= L - end
        return on, on and (bool(pano) or min(angdiff(heading, th), angdiff(heading, th + 180)) <= MLY_BLOCK_DEG)

    lons, lats = [t[0] for t in targets], [t[1] for t in targets]
    x0, y1 = tile_of(min(lons) - 0.002, min(lats) - 0.002)
    x1, y0 = tile_of(max(lons) + 0.002, max(lats) + 0.002)
    cand = collections.defaultdict(list)   # target: [(rank, feet, -ms, id, pano, sequence, lon, lat, heading, ms)]

    def order(v):   # facing and near: newest capture day first, then nearest (so a sequence offers its nearest frame); the rest: nearest first
        return (v[0], -(v[9] // 86400000) if v[0] == 0 else v[1], v[1], v[3])
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            t = mapbox_vector_tile.decode(mly_tile(x, y, tok).read_bytes()).get("image")
            if not t:
                continue
            ext = t.get("extent", 4096)
            F = t["features"]
            px = np.array([f["geometry"]["coordinates"][0] for f in F], dtype=float)
            py = np.array([f["geometry"]["coordinates"][1] for f in F], dtype=float)
            lon = (x + px / ext) / n * 360 - 180
            lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (y + 1 - py / ext) / n))))
            P = np.column_stack([lon * FT_LON, lat * FT_LAT])
            hits = tt.query_ball_point(P, MLY_FAR_FT)
            for k, hs in enumerate(hits):
                if not hs:
                    continue
                pr = F[k]["properties"]
                heading = float(pr.get("compass_angle") or 0.0)
                pano = 1 if pr.get("is_pano") else 0
                ms = pr.get("captured_at", 0)
                for h in hs:
                    dft = float(np.hypot(*(P[k] - T[h])))
                    ok, facing = judge(h, dft, P[k][0], P[k][1], heading, pano)
                    near = dft <= MLY_NEAR_FT and ok
                    # rank 0: facing and near; 1: near, not facing; 2: anything else within MLY_FAR_FT
                    rank = 0 if near and facing else 1 if near else 2
                    cand[h].append((rank, dft, -ms, str(pr["id"]), pano, pr.get("sequence_id"),
                                    float(lon[k]), float(lat[k]), heading, ms))
            del t, F, P
            for h, c in cand.items():   # keep each target's list short
                if len(c) > 12:
                    c.sort(key=order)
                    kept, seqs = [], set()
                    for v in c:
                        if v[5] not in seqs:
                            seqs.add(v[5])
                            kept.append(v)
                        if len(kept) == 6:
                            break
                    cand[h] = kept
    out = []
    for h in range(len(targets)):
        c = sorted(cand.get(h, []), key=order)
        if c and c[0][0] == 2:
            c = c[:1]                   # nothing near: the nearest within MLY_FAR_FT
        else:
            c = [v for v in c if v[0] < 2]
        pick, seqs = [], set()
        for v in c:
            if v[5] in seqs:
                continue
            seqs.add(v[5])
            day = datetime.datetime.fromtimestamp(v[9] / 1000, datetime.timezone.utc).strftime("%Y-%m-%d")
            pick.append([v[3], day, v[4], round(v[1]), round(v[6] * 1e5), round(v[7] * 1e5), round(v[8]), int(v[0] == 0)])
            if len(pick) == 3:
                break
        out.append(pick)
    return out


ANGLES = None   # the cache file, set in mly_computed_angles()


def mly_computed_angles(ids):
    """{image id: computed_compass_angle} from Mapillary's Graph API, 50 ids a request, cached in
    scratch/runs/mapillary-coverage/angles.json. The token goes in the Authorization header and is never printed."""
    import urllib.request
    import urllib.parse
    path = SCR / "runs" / "mapillary-coverage" / "angles.json"
    have = read(path) if path.exists() else {}
    want = sorted(set(ids) - set(have))
    tok = mapillary_token()
    for k in range(0, len(want), 50):
        url = "https://graph.mapillary.com/images?" + urllib.parse.urlencode(
            {"image_ids": ",".join(want[k:k + 50]), "fields": "id,computed_compass_angle,compass_angle"})
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"Authorization": "OAuth " + tok}), timeout=120) as r:
                for d in json.loads(r.read()).get("data", []):
                    a = d.get("computed_compass_angle")
                    have[str(d["id"])] = round(float(a if a is not None else d.get("compass_angle") or 0.0), 1)
        except OSError as e:
            print("mapillary angles batch %d not read (%s); using compass_angle" % (k // 50, type(e).__name__), file=sys.stderr)
            break
        if k % 2000 == 0 and k:
            path.write_text(json.dumps(have, sort_keys=True))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(have, sort_keys=True))
    return have


def samples_along(run, step_ft):
    """([(lon, lat, street bearing degrees from north, feet along)] every step_ft along a block, at least its
    midpoint; block length in feet). run is integer 1e-5 degrees."""
    pts = [(x / 1e5, y / 1e5) for x, y in run]
    seg = [math.hypot((b[0] - a[0]) * FT_LON, (b[1] - a[1]) * FT_LAT) for a, b in zip(pts, pts[1:])]
    total = sum(seg)
    if total <= 0 or len(pts) < 2:
        return [(pts[0][0], pts[0][1], 0.0, 0.0)], 0.0
    k = max(1, int(round(total / step_ft)))
    want = [total * (j + 0.5) / k for j in range(k)]
    out, acc, si = [], 0.0, 0
    for w in want:
        while si < len(seg) - 1 and acc + seg[si] < w:
            acc += seg[si]
            si += 1
        f = (w - acc) / seg[si] if seg[si] else 0
        a, b = pts[si], pts[si + 1]
        th = math.degrees(math.atan2((b[0] - a[0]) * FT_LON, (b[1] - a[1]) * FT_LAT)) % 360
        out.append((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, th, w))
    return out, total


def carry_photos():
    """With no Mapillary token, the photos the last build wrote ({block index: [[lon 1e-5, lat 1e-5, images], ...]},
    {corner node: images}, read from OUT's tiles), so a rebuild without the token keeps them rather than dropping
    them: a failed re-read keeps the last good copy. Nothing is fetched. Block indexes and corner nodes are Street
    Roles' streets.json's, which a score change leaves alone. None when there is no earlier build."""
    files = sorted((OUT / "tiles").glob("*.json"))
    if not files:
        return None
    mly_b, mly_c = {}, {}
    for f in files:
        t = read(f)
        for k, v in t.get("b", {}).items():
            if v.get("m") is not None:
                mly_b[int(k)] = v["m"]
        for k, v in t.get("c", {}).items():
            if v.get("m") is not None:
                mly_c[int(k)] = v["m"]
    if not mly_b and not mly_c:
        return None
    print("mapillary: no token; photos carried over from the last build (%d blocks, %d corners, none fetched)"
          % (len(mly_b), len(mly_c)), file=sys.stderr)
    return mly_b, mly_c


def mapillary_token():
    t = os.environ.get("MAPILLARY_TOKEN")
    if t:
        return t.strip()
    for p in sorted(glob.glob(os.path.expanduser("~/.config/mapillary/configs/MLY_*"))):
        parts = os.path.basename(p).split("_")
        if len(parts) == 3:
            return "|".join(parts)
    return None


def pct(x):
    return None if x is None else round(x * 1000)


STR, _SID = [], {}
KINDS = ["measured", "modelled", "default"]


def sid(s):
    """Index of s in the shared string table (strings.json), so a label or source repeated on every block travels once."""
    if s not in _SID:
        _SID[s] = len(STR)
        STR.append(s)
    return _SID[s]


def compact(rows):
    """Rows as [label id, value, kind id, source id], or the source text itself where it is the block's own (a traffic
    figure's count or model link), which the string table would only carry once."""
    return [[sid(lab), val, KINDS.index(kind), src if src.startswith(OWN_SRC) else sid(src)] for lab, val, kind, src in rows]


OWN_SRC = "Traffic layer"


WHY = ["no_through", "stop", "no_traffic", "all_way", "signal_paths", "signal_bike", "go_round", "paths"]
WHY_TEXT = {
    "no_through": "No score: no street continues straight across this corner, so no walk goes straight through it",
    "stop": "Stop sign facing the street crossed: not scored, counted as comfortable",
    "no_traffic": "No score: no street with traffic is crossed here",
    "all_way": "All-way stop: not scored, counted as comfortable",
    "signal_paths": "No score: only stairways or paths are crossed at this signal",
    "signal_bike": "No score: biking through a signal isn't modelled yet",
    "go_round": "No score: a walker can always go round the corner the other way, across streets with no score",
    "paths": "No score: only stairways or paths meet here",
}


def walk_why(legs, state):
    """Why residents-travel.py corner_costs() charges no walking move at a corner, from its detail {leg: (share,
    control, charged)}: a leg with a share that never sets a move's cost can always be walked round ("go_round");
    otherwise every leg has no share, for crossing()'s reason (a stop on every approach, no traffic figure, a signal
    where only paths are crossed) or because only paths meet."""
    if any(v[0] is not None for v in legs.values()):
        return "go_round"
    ctl = {v[1] for v in legs.values()}
    if "stop" in ctl and state == "stop":
        return "all_way"
    for c, w in (("signal", "signal_paths"), ("none", "no_traffic"), ("stop", "stop")):
        if c in ctl:
            return w
    return "paths"


def corner_why(B, cnet, here, p, mode, state, RT, turns):
    """Why residents-travel.py crossing_shares() sets no share at corner p, as a WHY code. It mirrors that function:
    a through move (turn_moves() "T", by angle) is charged the lowest share over the streets it crosses
    (through_crossed()), and comfort.py crossing() returns no share for a signal where only stairways or paths are
    crossed, for a street every one of whose approaches here faces a stop sign or leaves the corner ("stop"), and
    where only paths are crossed ("none"). With no through move there is nothing to charge."""
    seen = set()
    for j in here:
        for i in here:
            if i == j or turns.get((j, p, i)) != "T":
                continue
            for g in RT.through_crossed(B, cnet, here, j, i):
                c = cnet.crossing(mode, j, p, g)
                if c["control"] == "signal":
                    seen.add("signal_paths")
                elif c["control"] == "stop":
                    seen.add("all_way" if state == "stop" else "stop")
                else:
                    seen.add("no_traffic")
    if not seen:
        return "no_through"
    for w in ("signal_bike", "signal_paths", "all_way", "no_traffic", "stop"):
        if w in seen:
            return w


def tod_shape(tp, i, B):
    """(value, source) for block i's time-of-day shape, for its panel."""
    k, src = tp["shaped_by"][i], tp["src"][i]
    if src == 3:
        c = tp["counters"][k]
        if c["i"] == i:
            return "this block's own Telraam counter %s" % c["id"], TOD_SRC["own"]
        return "Telraam counter %s on %s" % (c["id"], title_case(c["street"])), TOD_SRC["telraam"]
    if src == 1:
        return "SF-CHAMP link %s" % tp["champ"][i][2], TOD_SRC["champ"]
    return "SF-CHAMP median for its street class", TOD_SRC["class"]


TOD_SRC = {
    "own": "The block's own Telraam counter: its Tuesday to Thursday and weekend days with all 24 hours counted (lib/traffic_periods.py)",
    "telraam": "Blocks with an SFMTA count take the hourly shape of the nearest Telraam counter on a street of the same class "
               "within 1.5 miles whose day is within 2 times the block's (lib/traffic_periods.py)",
    "champ": "Weekday: SF-CHAMP's period shares on this street's link (api.sfcta.org hwynet_weekday, an undated run of mid-2019 "
             "or earlier). Weekend: the Telraam counters' weekend pattern for its street class (lib/traffic_periods.py)",
    "class": "Not on SF-CHAMP's network. Weekday: the median SF-CHAMP period shares over blocks of its street class. Weekend: "
             "the Telraam counters' weekend pattern for its street class (lib/traffic_periods.py)",
}


def title_case(s):
    return " ".join(w[:1] + w[1:].lower() if not w[:1].isdigit() else w.lstrip("0").lower() for w in (s or "").split())


_TURN_IX = {}


def _turn_index(turns, lefts):
    """{"T": {(arriving block, corner): [blocks left straight through]}, "L": {(arriving block, corner): [(block turned
    onto, left share)]}}, built once per turns and lefts."""
    key = (id(turns), id(lefts))
    if key not in _TURN_IX:
        _TURN_IX.clear()
        T = collections.defaultdict(list)
        for (a, q, k), t in (turns or {}).items():
            if t == "T":
                T[(a, q)].append(k)
        L = collections.defaultdict(list)
        for (a, q, k), x in (lefts or {}).items():
            if x.get("share") is not None:
                L[(a, q)].append((k, x["share"]))
        _TURN_IX[key] = {"T": dict(T), "L": dict(L), "ref": (turns, lefts)}
    return _TURN_IX[key]


def bike_crossing_min(B, net, legs, p, ridden_ix, turns=None, lefts=None, moves=None, blk=None):
    """The biking score of corner p, from the direction a rider comes (Bryan, 2026-12-06: "the score should be based
    on coming from a particular direction. So use the left turn rating if you can't go straight through"). Each ridden
    block arriving (legs: the blocks at p) takes the lowest share of riding straight across a street there, as the
    corner panel's rows give it; an arrival with no straight-through move (turn_moves() lists no "T" from it, as on
    the stem of a T) takes the lowest share of its left turns (left_turns()) instead. A crossing where the street
    crossed stops scores comfort.CAR_FREE_BIKE_SHARE (81%), the ceiling on every biking share: about 20% of people
    won't bike at all, so no crossing beats a car-free street (Bryan, 2026-12-06).

    A move is never scored above the blocks it rides, arriving and leaving (bike_block_share()): a stop sign on the
    street crossed takes away the crossing, not the traffic on the street ridden. Riding along Mission Street past a
    stop-controlled alley had scored 81% beside Mission's own 25% (Bryan, 2026-12-07: "Why are so many intersections
    81% comfortable biking when they're on streets with cars?"). So only a corner where car-free streets meet reaches
    81%. The trip layer charges a crossing of a stopped street nothing, which comes to the same, since a trip's score is
    its lowest element and it rides those blocks.

    Nor does the corner score above any ridden block at it (Bryan, 2026-12-07: "is there still a bug at a few places? I see
    81% still at Howard and Washburn"): an arrival whose only move is uncharged, as a right turn out of an alley onto
    Howard's protected lane, put no move in the minimum, and the corner read Howard's 81% beside Washburn's 41%.

    The corner is the lowest over its moves and its ridden blocks; None where no move is scored. moves, when given, is filled with each scored
    move's share, {(arriving block, leaving block): share}; blk caches block shares between calls on one network."""
    if str(ROOT / "lib") not in sys.path:
        sys.path.insert(0, str(ROOT / "lib"))
    import comfort
    ix = _turn_index(turns, lefts)
    blk = {} if blk is None else blk

    def ride(i):
        if i not in ridden_ix or net.walk_role[i]:
            return None
        if i not in blk:
            blk[i] = net.bike_block_share(i)
        return blk[i]
    best, low = None, None
    for j in legs:
        if j not in ridden_ix or net.walk_role[j]:
            continue
        sj = ride(j)
        if sj is not None:
            low = sj if low is None else min(low, sj)
        outs = None if turns is None else ix["T"].get((j, p))
        vals = []   # [(leaving block or None, share)]
        if turns is None or outs:
            cross = []
            groups = collections.defaultdict(list)
            for k in legs:
                if k != j and B["name"][k] != B["name"][j]:
                    groups[B["name"][k]].append(k)
            for g in groups.values():
                x = net.crossing("bike", j, p, tuple(g)) or {}
                sh = x.get("share")
                if sh is None and x.get("control") == "stop":
                    sh = comfort.CAR_FREE_BIKE_SHARE
                if sh is not None:
                    cross.append(sh)
            if cross:
                vals = [(i, min(cross)) for i in (outs or [None])]
        else:
            vals = ix["L"].get((j, p), [])
        for i, sh in vals:
            for s_ in (sj, None if i is None else ride(i)):
                if s_ is not None:
                    sh = min(sh, s_)
            if moves is not None and i is not None:
                moves[(j, i)] = sh
            best = sh if best is None else min(best, sh)
    if best is not None and low is not None:
        best = min(best, low)
    return best


def period_scores(S, RT, comfort, net, turns, ridden_ix, corner_nodes):
    """One time of day's figures: block walking share, biking share per direction part, traffic, speed, and each corner's
    lowest walking and biking share, by the rules build() uses for the default view."""
    nb = len(net.B["cnn"])
    walk, bike, vph, mph = [], [], [], []
    for i in range(nb):
        walk.append(pct(net.score(i, "walk")))
        if net.score(i, "bike") is not None and not net.walk_role[i]:
            bike.append([pct(comfort.direction_share(t, u, us, net.level, net.shifts)) for _, t, u, us in net.bike_parts(i)])
        else:
            bike.append(None)
        vph.append(None if net.walk_role[i] else round(net.mot(i)))
        mph.append(None if net.walk_role[i] else round(net.speed_kmh(i) / comfort.KMH_PER_MPH, 1))
    cw, cb = {}, {}
    _, cost_at = RT.corner_costs(S, net, "walk", {})
    for p, costs in cost_at.items():
        if costs:
            cw[p] = min(costs.values())
    at = collections.defaultdict(list)
    for k in range(nb):
        at[net.B["a"][k]].append(k)
        at[net.B["b"][k]].append(k)
    lefts = {key: x for key, x in RT.left_turns(S, net, turns).items() if key[0] in ridden_ix and key[2] in ridden_ix}
    blk = {}
    for p in corner_nodes:
        v = bike_crossing_min(net.B, net, at[p], p, ridden_ix, turns, lefts, blk=blk)
        if v is not None:
            cb[p] = v
    return {"walk": walk, "bike": bike, "vph": vph, "mph": mph,
            "cw": [pct(cw.get(p)) for p in corner_nodes], "cb": [pct(cb.get(p)) for p in corner_nodes]}


def citywide(B, ps):
    """Length-weighted mean share comfortable over the blocks (walking: every block; biking: ridden blocks, each direction
    part by its fraction), and the share of those miles at 75% or more."""
    out = {}
    for m in ("walk", "bike"):
        tot = good = s = 0.0
        for i, ft in enumerate(B["ft"]):
            if m == "walk":
                parts = [(1.0, ps["walk"][i])] if ps["walk"][i] is not None else []
            else:
                parts = [(fr / 100.0, sh) for fr, sh in zip(ps["bike_frac"][i], ps["bike"][i])] if ps["bike"][i] else []
            for w, sh in parts:
                tot += ft * w
                s += ft * w * sh / 1000.0
                good += ft * w * (sh >= 750)
        out[m] = {"mean": round(s / tot, 3), "miles_75": round(good / tot, 3)}
    return out


def build(use_mapillary=True, factors_only=False):
    sys.path.insert(0, str(ROOT / "lib"))
    import comfort
    import traffic_periods as TP
    RT = paths.load("residents-travel.py")
    HC = paths.load("hin-cut-through.py")
    S = read(STREETS)
    B = S["blocks"]
    nb = len(B["cnn"])
    cnet0 = comfort.load()
    if cnet0.B["cnn"] != B["cnn"]:
        sys.exit("lib/comfort.py's blocks differ from streets.json")
    runs = decode_lines(S["lines"])
    # Time of day (lib/traffic_periods.py): every figure below is for the default period; the others are scored after
    # the corners, from the same today's network with that period's volume and speed factors.
    tp = TP.build(B, runs, cnet0, read(TRAFFIC), read(TELRAAM)["segments"], str(SCR / "runs" / "telraam" / "reports"),
                  str(SCR / "runs" / "traffic-periods"), str(SCR / "runs" / "hin-cut-through" / "hwy_base2020.json"), HC.base)
    per = {p["id"]: p for p in tp["periods"]}
    dflt = per[TP.DEFAULT]
    cnet = cnet0.with_changes(factor=tp["f"][TP.DEFAULT], speed_factor=tp["g"][TP.DEFAULT], tod=True)
    # every period's factors, for the trip tools to score on this network (comfort.load(period=...)): the default's in
    # comfort.PERIOD_FACTORS, each other in comfort.period_factors_path(id) (the convenience map's --period)
    from lib.stable import write_json
    os.makedirs(os.path.dirname(comfort.PERIOD_FACTORS), exist_ok=True)
    for pid in sorted(tp["f"]):
        write_json(comfort.period_factors_path(pid), {
            "about": "Per-block traffic (f) and speed (g) factors for one time of day, from tools/travel/comfort-map.py "
                     "(lib/traffic_periods.py); comfort.load(period=) applies them.", "period": pid, "cnn": B["cnn"],
            "f": [float(x) for x in tp["f"][pid]], "g": [float(x) for x in tp["g"][pid]]}, separators=(",", ":"))
    if factors_only:
        return None
    nodes = RT.node_xy(S)
    lay = read(TRAFFIC)
    layer_row = {r["cnn"]: r for r in lay["blocks"]}
    walk_read = read(WALK)["read"]
    inputs = read(INPUTS)
    speed_rows = inputs["speed"]
    bci_doc = read(BCI)
    bci_rec = {int(float(r["cnn"])): r for r in bci_doc["records"] if r.get("bci") is not None}

    # ---- blocks ----
    walk, bike, vph, mph, sm, fac, slow, mid, bci = [], [], [], [], [], [], [], [], []
    details = {}
    for i in range(nb):
        w = cnet.score(i, "walk")
        walk.append(pct(w))
        ridden = cnet.score(i, "bike") is not None and not cnet.walk_role[i]
        parts = []
        if ridden:
            for frac, t, u, us in cnet.bike_parts(i):
                parts.append([round(frac * 100), TYPES.index(t), pct(comfort.direction_share(t, u, us, cnet.level, cnet.shifts))])
        bike.append(parts or None)
        vph.append(None if cnet.walk_role[i] else round(cnet.mot(i)))
        mph.append(None if cnet.walk_role[i] else round(cnet.speed_kmh(i) / comfort.KMH_PER_MPH, 1))
        sm.append(1 if cnet.mean_mph[i] is not None else 0)
        codes, s_mi, span = cnet._pooled(i)
        best = None
        for want, keys in (("rigid", ("1",)), ("flex", ("4",)), ("lane", ("2b", "2c")), ("route", ("3b", "3c"))):
            if sum(codes.get(k, 0) for k in keys) > 0:
                best = want
                break
        fac.append(["rigid", "flex", "lane", "route"].index(best) if best else -1)
        slow.append(1 if (not cnet.walk_role[i] and cnet.slow(i)) else 0)
        r = runs[i]
        mid.append(r[len(r) // 2])
        details[i] = block_rows(i, cnet, comfort, layer_row, speed_rows, walk_read, codes, s_mi, span,
                                None if cnet.walk_role[i] else
                                (dflt["label"], tp["f"][TP.DEFAULT][i],
                                 tp["g"][TP.DEFAULT][i]) + tod_shape(tp, i, B))
        r = bci_rec.get(int(float(B["cnn"][i])))
        bci.append(None if r is None else r["bci"])
        if r is not None:
            details[i]["i"]["bci"] = [r["bci"], r.get("bci_ft"), r.get("bci_tf"), r.get("lts_ft"), r.get("lts_tf")]

    # ---- corners ----
    at = collections.defaultdict(list)
    for i in range(nb):
        at[B["a"][i]].append(i)
        at[B["b"][i]].append(i)
    # Walking: the moves the trip layer's sided walking graph charges (corner_costs()); biking: riding straight across
    # each street there (bike_crossing_min()). A corner's dot is the lowest share.
    corner_min = {"walk": {}, "bike": {}}
    walk_legs = {}
    _, cost_at = RT.corner_costs(S, cnet, "walk", walk_legs)
    for p, costs in cost_at.items():
        if costs:
            corner_min["walk"][p] = min(costs.values())
    # Legal riding moves only (residents-travel.py turn_moves(): no riding a one-way against traffic unless the
    # bikeway data shows a lane both ways), between ridden blocks, as the bike graph rides them.
    turns = RT.turn_moves(S, cnet)
    ridden_ix = {i for i in range(nb) if cnet.score(i, "bike") is not None and B["a"][i] != B["b"][i]}
    # Lefts: the share the trip layer charges them (residents-travel.py left_turns(), lib/bike_turns.py). An arrival
    # with no straight-through move is scored on its lefts (bike_crossing_min()); meta.json checks them against ODOT.
    lefts = {key: x for key, x in RT.left_turns(S, cnet, turns).items() if key[0] in ridden_ix and key[2] in ridden_ix}
    blk0, corner_moves = {}, {}
    for p in at:
        corner_moves[p] = {}
        v = bike_crossing_min(B, cnet, at[p], p, ridden_ix, turns, lefts, moves=corner_moves[p], blk=blk0)
        if v is not None:
            corner_min["bike"][p] = v
    ix_t = _turn_index(turns, lefts)["T"]

    def street_cap(j, p):
        """The lowest biking share over block j and the blocks it rides straight on to at p (bike_crossing_min())."""
        if j not in ridden_ix or cnet.walk_role[j]:
            return None
        v = [blk0.get(j, cnet.bike_block_share(j))]
        v += [cnet.bike_block_share(i) for i in ix_t.get((j, p), []) if i in ridden_ix and not cnet.walk_role[i]]
        return min(v)
    moves_at, left_rows = {}, {}
    corners = []   # [node, walk per mille or None, bike per mille or None, state]
    corner_details = {}
    parts_cache = {}
    for p in sorted(at):
        names = {B["name"][k] for k in at[p] if B["name"][k]}
        if len(names) < 2:
            continue
        rows = []
        for j in at[p]:
            groups = collections.defaultdict(list)
            for k in at[p]:
                if k != j and B["name"][k] != B["name"][j]:
                    groups[B["name"][k]].append(k)
            for gname, g in sorted(groups.items()):
                row = {"from": B["name"][j], "across": gname}
                for m in ("walk", "bike"):
                    if m == "bike" and cnet.walk_role[j]:
                        continue
                    row[m] = cnet.crossing(m, j, p, tuple(g))
                if row.get("bike") is not None:
                    # as the corner scores it: a stopped street crossed at the car-free 81%, and never above the
                    # street ridden (street_share where that holds it down)
                    x = dict(row["bike"])
                    if x.get("share") is None and x.get("control") == "stop":
                        x["share"] = comfort.CAR_FREE_BIKE_SHARE
                    cap = street_cap(j, p)
                    if x.get("share") is not None and cap is not None and cap < x["share"]:
                        x["share"], x["street_share"] = cap, cap
                    row["bike"] = x
                # each crossing's factor breakdown, where its share is the street's own score (a biking share held to
                # the street ridden, street_share, is that street's, not the crossing's)
                for m in ("walk", "bike"):
                    c = row.get(m)
                    if c is not None and c.get("share") is not None and "street_share" not in c:
                        pts = row_points(cnet, m, p, g, parts_cache)
                        if pts:
                            row[m] = dict(c, _pts=pts)
                lanes, v, vsrc = cnet.crossed_volume(tuple(g))
                lim = max(B["mph"][k] for k in g)
                tl = [walk_legs.get(p, {}).get(k) for k in at[p] if B["name"][k] == gname]
                tl = [x for x in tl if x]
                charged = [x[0] for x in tl if x[2]]
                row["trip"] = [2, min(charged)] if charged else ([1, min(x[0] for x in tl if x[0] is not None)]
                                                                 if any(x[0] is not None for x in tl) else [0, None])
                row.update(lanes=lanes, vph=None if v is None else round(v), limit=lim,
                           nocount=int(vsrc not in ("figure", None)),
                           straight=any(turns.get((j, p, i)) == "T" and i not in g for i in at[p]))
                rows.append(row)
        # one row per (arriving street, street crossed): the lowest share over that street's arriving blocks
        merged = {}
        for r in rows:
            key = (r["from"], r["across"])
            o = merged.get(key)
            if o is None:
                merged[key] = r
                continue
            for m in ("walk", "bike"):
                a, b = (o.get(m) or {}).get("share"), (r.get(m) or {}).get("share")
                if b is not None and (a is None or b < a):
                    o[m] = r[m]
            o["straight"] = o["straight"] or r["straight"]
        rows = [merged[k] for k in sorted(merged)]
        signal = p in cnet.signal
        ctl = {(r.get("walk") or {}).get("control") for r in rows}
        rows = [[sid(r["from"]), sid(r["across"]), r["lanes"], r["vph"], r["limit"], int(r["straight"]),
                 crossing_cell(r.get("walk")), crossing_cell(r.get("bike")), r["trip"][0], pct(r["trip"][1]), r["nocount"]] for r in rows]
        state = "signal" if signal else ("stop" if ctl == {"stop"} else "open")
        why = [-1 if corner_min["walk"].get(p) is not None else WHY.index(walk_why(walk_legs.get(p, {}), state)),
               -1 if corner_min["bike"].get(p) is not None else WHY.index(corner_why(B, cnet, at[p], p, "bike", state, RT, turns))]
        art = int(any(cnet.arterial(k) for k in at[p]))
        corners.append([p, pct(corner_min["walk"].get(p)), pct(corner_min["bike"].get(p)), ["open", "signal", "stop"].index(state), why[0], why[1], art])
        corner_details[p] = rows
        moves_at[p] = bike_moves_at(B, at[p], p, turns, corner_moves[p], ridden_ix)
        left_rows[p] = left_rows_at(B, at[p], p, lefts)

    # ---- every other time of day: the same scoring on that period's network ----
    corner_nodes = [c[0] for c in corners]
    periods = {}
    for p in tp["periods"]:
        net = cnet if p["id"] == TP.DEFAULT else cnet0.with_changes(factor=tp["f"][p["id"]], speed_factor=tp["g"][p["id"]], tod=True)
        periods[p["id"]] = period_scores(S, RT, comfort, net, turns, ridden_ix, corner_nodes)
        print("  scored %s" % p["id"], file=sys.stderr)
    frac = [[q[0] for q in b] if b else None for b in bike]
    city = {pid: citywide(B, dict(ps, bike_frac=frac)) for pid, ps in periods.items()}

    # ---- Mapillary images near each corner and along each block ----
    targets, owner, tmeta = [], [], []
    for i in range(nb):
        smp, L = samples_along(runs[i], MLY_STEP_FT)
        for lo, la, th, along in smp:
            targets.append((lo, la))
            owner.append(("b", i))
            tmeta.append(("b", th, along, L))
    for c in corners:
        targets.append(tuple(nodes[c[0]]))
        owner.append(("c", c[0]))
        tmeta.append(("c",))
    near = mapillary_near(targets, tmeta) if use_mapillary else None
    carried = carry_photos() if use_mapillary and near is None else None
    if near is not None:
        # corners: re-judge the picks on Mapillary's computed heading, facing ones first
        cids = [im[0] for (kind, _), ims in zip(owner, near) if kind == "c" for im in ims]
        ang = mly_computed_angles(cids)
        for h, ((kind, _), ims) in enumerate(zip(owner, near)):
            if kind != "c" or not ims:
                continue
            T0 = (targets[h][0] * FT_LON, targets[h][1] * FT_LAT)
            for im in ims:
                im[6] = round(ang.get(im[0], im[6]))
                dx, dy = T0[0] - im[4] / 1e5 * FT_LON, T0[1] - im[5] / 1e5 * FT_LAT
                to = math.degrees(math.atan2(dx, dy)) % 360
                im[7] = int(im[3] <= MLY_NEAR_FT and (bool(im[2]) or (im[3] >= MLY_CORNER_MIN_FT and angdiff(to, im[6]) <= MLY_CORNER_DEG)))
            ims.sort(key=lambda im: (-im[7], -int(im[1].replace("-", "")) if im[7] else 0, im[3], im[0]))   # facing: newest first
    mly_b, mly_c = collections.defaultdict(list), {}
    if near is not None:
        for (kind, key), pt, im in zip(owner, targets, near):
            if kind == "b":
                mly_b[key].append([round(pt[0] * 1e5), round(pt[1] * 1e5), im])
            else:
                mly_c[key] = im
    elif carried is not None:
        mly_b, mly_c = carried
    have = near is not None or carried is not None
    for i in range(nb):
        details[i]["m"] = mly_b.get(i) if have else None
    corner_details = {p: {"r": rows, "m": mly_c.get(p, []) if have else None, "mv": moves_at[p],
                          "lt": left_rows[p]} for p, rows in corner_details.items()}
    block_keys = {key for kind, key in owner if kind == "b"}

    # ---- tiles of details, by block midpoint and corner point ----
    tiles = collections.defaultdict(lambda: {"b": {}, "c": {}})

    def tile_of(lon, lat):
        return "%d_%d" % (math.floor(lon / TILE), math.floor(lat / TILE))
    block_tile, corner_tile = [], []
    for i, (x, y) in enumerate(mid):
        t = tile_of(x / 1e5, y / 1e5)
        tiles[t]["b"][str(i)] = details[i]
        block_tile.append(t)
    for c in corners:
        lon, lat = nodes[c[0]]
        t = tile_of(lon, lat)
        tiles[t]["c"][str(c[0])] = corner_details[c[0]]
        corner_tile.append(t)
    tile_keys = sorted(tiles)
    names = sorted(set(B["name"]))
    name_ix = {n: k for k, n in enumerate(names)}

    # ---- context ----
    inj = injuries()
    hin = read(HIN)
    hin_runs = [[(round(x * 1e5), round(y * 1e5)) for x, y in r["pts"]] for r in hin["records"] if len(r["pts"]) > 1]
    signals = sorted(p for p in cnet.signal if 0 <= p < len(nodes) and nodes[p] is not None)

    blocks = {
        "lines": encode(runs, TOL), "names": names, "nm": [name_ix[n] for n in B["name"]], "walk": walk, "bike": bike,
        "vph": vph, "mph": mph, "sm": sm, "fac": fac, "slow": slow, "types": [TYPE_LABEL[t] for t in TYPES], "bci": bci,
        "tiles": tile_keys, "bt": [tile_keys.index(t) for t in block_tile],
    }
    corners_out = {
        "pts": enc_points([nodes[c[0]] for c in corners]), "node": [c[0] for c in corners],
        "walk": [c[1] for c in corners], "bike": [c[2] for c in corners], "state": [c[3] for c in corners],
        "states": ["open", "signal", "stop"], "ct": [tile_keys.index(t) for t in corner_tile],
        "why": [c[4] for c in corners], "whyb": [c[5] for c in corners], "whys": [WHY_TEXT[w] for w in WHY],
    }
    context = {
        "hin": encode(hin_runs, TOL), "signals": enc_points([nodes[p] for p in signals]),
        "injuries": inj,
    }
    meta = {
        "about": __doc__.split("\n")[0],
        "left_turns": left_summary(lefts),
        "commit": commit(),
        "data_read": read(ROOT / "site/data/street-roles/calm.json")["data_read"],
        "walk_inputs_read": walk_read, "traffic_k": lay["k"], "occupancy": cnet.occupancy,
        "speed_ratio": {k: round(v, 3) for k, v in cnet.speed_ratio.items()},
        "emc_share": comfort.EMC_SHARE,
        "unscored": {"all_way": WHY_TEXT["all_way"], "stop": WHY_TEXT["stop"],
                     "estimated_volume": "A crossed street with no traffic figure takes its street class's median "
                                         "peak volume per lane times its lanes (comfort.py crossed_volume()); its "
                                         "panel marks the volume as estimated"}, "hin": hin["meta"]["source"], "hin_read": hin["fetched_on"],
        "bci_read": bci_doc["fetched_on"],
        "counts": {"blocks": nb, "ridden": sum(1 for b in bike if b), "corners": len(corners),
                   "corners_walk_scored": sum(1 for c in corners if c[1] is not None),
                   "corners_bike_scored": sum(1 for c in corners if c[2] is not None),
                   "why_walk": {w: sum(1 for c in corners if c[4] == k) for k, w in enumerate(WHY)},
                   "why_walk_arterial": {w: sum(1 for c in corners if c[4] == k and c[6]) for k, w in enumerate(WHY)},
                   "corners_arterial": sum(1 for c in corners if c[6]),
                   "crossing_rows_estimated_volume": sum(1 for rs in corner_details.values() for r in rs["r"] if r[10]),
                   "corners_arterial_walk_scored": sum(1 for c in corners if c[6] and c[1] is not None),
                   "blocks_bci": sum(1 for x in bci if x is not None),
                   "signals": len(signals), "hin_lines": len(hin_runs), "injuries": inj["count"],
                   "mapillary_points": len(targets),
                   "mapillary_points_with_image": None if not have else
                   sum(1 for i in block_keys for _, _, x in mly_b.get(i, []) if x) + sum(1 for c in corners if mly_c.get(c[0])),
                   "corners_no_facing_photo": None if not have else
                   sum(1 for c in corners if not any(im[7] for im in mly_c.get(c[0], []))),
                   "blocks_no_facing_photo": None if not have else
                   sum(1 for i in block_keys if not any(im[7] for _, _, x in mly_b.get(i, []) for im in x))},
    }
    used = [c for c in tp["counters"] if c["use"]]
    tel_end = tp["telraam_last"]   # the newest day of counts the shapes use; SF-CHAMP is a fixed 2019-or-earlier run
    meta["periods"] = [{"id": p["id"], "label": p["label"], "hours": p["hours"]} for p in tp["periods"]]
    meta["period_default"] = TP.DEFAULT
    meta["tod"] = {
        "telraam_last": tel_end, "champ_scale": tp["champ_scale"], "coverage": tp["coverage"], "groups": tp["groups"],
        "counters_used": [{k: c.get(k) for k in ("id", "street", "group", "daily", "n_wk", "n_we", "flag", "cnn")} for c in used],
        "counters_not_used": [{"id": c["id"], "why": c["why"]} for c in tp["counters"] if not c["use"]],
        "citywide": city, "shaped_blocks": collections.Counter(tp["counters"][k]["id"] for k in tp["shaped_by"] if k >= 0),
    }
    meta["data_updated"] = max(meta["data_read"], tel_end)
    return {"blocks": blocks, "corners": corners_out, "context": context, "meta": meta, "tiles": dict(tiles),
            "strings": {"s": STR, "kinds": KINDS}, "periods": periods,
            "_tod": {"tp": tp, "vph0": [None if cnet0.walk_role[i] else cnet0.mot(i) for i in range(nb)]}}


def bike_moves_at(B, here, p, turns, scored, ridden_ix):
    """Every legal riding move through corner p as [arriving block, leaving block, kind 0 through / 1 left / 2 right /
    3 U-turn, share per mille]: kinds from residents-travel.py turn_moves() (SFCTA BikeRouter's angle rule), which
    lists no move riding a one-way against traffic. The share is the move's in the corner's score (bike_crossing_min():
    a through move's crossing, or a left from an arrival with no through move, never above the blocks it rides), so
    the corner is the lowest of them; -1 a through move or left the score doesn't count; -2 a right turn or a U-turn,
    which the trip layer charges nothing at the corner."""
    legs = [k for k in here if k in ridden_ix]
    out = []
    for j in legs:
        for i in legs:
            t = turns.get((j, p, i))
            if i == j or t is None:
                continue
            if t in ("L", "T"):
                s = scored.get((j, i))
                out.append([j, i, 1 if t == "L" else 0, -1 if s is None else pct(s)])
            elif t == "U":
                out.append([j, i, 3, -2])
            else:
                out.append([j, i, 2, -2])
    return out


HOW = ["traffic", "two_stage", "mixed"]


def left_rows_at(B, here, p, lefts):
    """The corner panel's left-turn rows, one per (street from, street onto), the lowest share over their blocks:
    [from name, onto name, share per mille, how (HOW index), Bike ISI or None, {inputs}]. The inputs are
    lib/bike_turns.py left_turn()'s, plus each stage's control and share on a two-stage left."""
    best = {}
    for j in here:
        for k in here:
            x = lefts.get((j, p, k))
            if x is None:
                continue
            key = (B["name"][j], B["name"][k])
            if key not in best or x["share"] < best[key]["share"]:
                best[key] = x
    rows = []
    for (a, b), x in sorted(best.items()):
        inp = {"adt_k": round(x["main_adt_k"], 1), "bl": round(x["bl"], 2), "signal": x["signal"], "hispd": x["hispd"],
               "ltcross": x["ltcross"], "parking": x["parking"], "parking_src": x["parking_src"], "mph": x["mph"],
               "odot": x["odot"]}
        if "stages" in x:
            inp["stages"] = [[c["control"], pct(c["share"])] for c in x["stages"]]
        if "onto" in x:
            inp["onto"] = [x["onto"]["control"], pct(x["onto"]["share"])]
        rows.append([sid(a), sid(b), pct(x["share"]), HOW.index(x["how"]), None if x["isi"] is None else round(x["isi"], 2), inp])
    return rows


def left_summary(lefts):
    """{"count", "how": {how: count}, "share": [10th, 25th, 50th, 75th, 90th percentile], "odot": {BLTS: [count,
    median share, 25th, 75th]} over the lefts made from the traffic lane, "spearman"}: the check against ODOT Exhibit
    14-10 Bryan's ruling asks for."""
    sh = sorted(x["share"] for x in lefts.values())
    q = lambda v, f: round(v[min(len(v) - 1, int(f * len(v)))], 3) if v else None   # noqa: E731
    by = collections.defaultdict(list)
    tr = [x for x in lefts.values() if x["how"] == "traffic"]
    for x in tr:
        by[x["odot"]].append(x["share"])
    # Spearman's rank correlation between ODOT's level and the share (ties at their mean rank), standard library only
    def ranks(v):
        order = sorted(range(len(v)), key=lambda i: v[i])
        r = [0.0] * len(v)
        i = 0
        while i < len(order):
            j = i
            while j + 1 < len(order) and v[order[j + 1]] == v[order[i]]:
                j += 1
            for t in range(i, j + 1):
                r[order[t]] = (i + j) / 2.0
            i = j + 1
        return r
    rho = None
    if len(tr) > 2:
        a, b = ranks([x["odot"] for x in tr]), ranks([x["share"] for x in tr])
        ma, mb = sum(a) / len(a), sum(b) / len(b)
        cov = sum((x - ma) * (y - mb) for x, y in zip(a, b))
        rho = round(cov / math.sqrt(sum((x - ma) ** 2 for x in a) * sum((y - mb) ** 2 for y in b)), 3)
    return {"count": len(sh), "how": dict(sorted(collections.Counter(x["how"] for x in lefts.values()).items())),
            "share": [q(sh, f) for f in (0.1, 0.25, 0.5, 0.75, 0.9)],
            "odot": {str(k): [len(v), q(sorted(v), 0.5), q(sorted(v), 0.25), q(sorted(v), 0.75)] for k, v in sorted(by.items())},
            "spearman": rho}


def commit():
    """The branch and commit of lib/comfort.py the scores came from, so the page says which version it shows."""
    def git(*a):
        return subprocess.run(["git", "-C", str(ROOT)] + list(a), capture_output=True, text=True).stdout.strip()
    dirty = git("status", "--porcelain", "--", "lib/comfort.py", "lib/calm.py", "tools/travel/residents-travel.py")
    return "%s %s%s" % (git("rev-parse", "--abbrev-ref", "HEAD"), git("rev-parse", "--short", "HEAD"), " (uncommitted changes)" if dirty else "")


def per_min(vph):
    """Vehicles an hour as a count a minute, the page's unit (Bryan, 2026-12-07: "Show all traffic numbers in terms
    of cars a minute"): whole numbers, one decimal under 10."""
    m = vph / 60.0
    return ("%.1f" % m).rstrip("0").rstrip(".") if m < 10 else format(round(m), ",")


def row_points(cnet, mode, p, g, cache):
    """lib/comfort_parts.py points() for the street crossed by group g at corner p, the street whose score the row's
    share is (the lowest of g's streets, as ComfortNetwork._min_streets() takes it), or None. cache: {(mode, p, key)}."""
    import comfort_parts as CP
    best = None
    for key in sorted({cnet._street_key(k) for k in g if not cnet.walk_role[k]}):
        v = cnet.street_score(mode, p, key)
        if v is not None and (best is None or v < best[0]):
            best = (v, key)
    if best is None:
        return None
    ck = (mode, p, best[1])
    if ck not in cache:
        pp = CP.parts(cnet, mode, p, best[1])
        cache[ck] = CP.points(pp) if pp else None
    return cache[ck]


def add_parts():
    """--parts: add each crossing's factor breakdown (row_points()) to the corner tiles already written, on the
    default period's network (the factors comfort.PERIOD_FACTORS holds, as build() wrote them), with no full build."""
    sys.path.insert(0, str(ROOT / "lib"))
    import comfort
    from lib.stable import write_json
    cnet0 = comfort.load()
    f = read(pathlib.Path(comfort.PERIOD_FACTORS))
    if f["cnn"] != cnet0.B["cnn"]:
        sys.exit("comfort.PERIOD_FACTORS is for other blocks than lib/comfort.py's")
    cnet = cnet0.with_changes(factor=f["f"], speed_factor=f["g"], tod=True)
    B, strs = cnet.B, read(OUT / "strings.json")["s"]
    cache, n = {}, 0
    for path in sorted((OUT / "tiles").glob("*.json")):
        t = read(path)
        for node, cd in t.get("c", {}).items():
            p = int(node)
            for r in cd["r"]:
                g = [k for k in cnet.at[p] if B["name"][k] == strs[r[1]]]
                for ix, m in ((6, "walk"), (7, "bike")):
                    x = r[ix]
                    if not x or x[1] is None or not g or (x[3] and "street_share" in x[3]):
                        continue
                    pts = row_points(cnet, m, p, g, cache)
                    del x[4:]
                    if pts:
                        x.append(pts)
                        n += 1
        write_json(str(path), t, separators=(",", ":"), sort_keys=True)
    print("added %d crossing breakdowns to %s" % (n, OUT / "tiles"), file=sys.stderr)


def crossing_cell(c):
    """A crossing() result as [control, share per mille, HCM wait s, {any other figure the model returns}], then its
    factor breakdown (row_points(): [best case %, [[factor, points lost], ...]]) when it has one."""
    if c is None:
        return None
    extra = {}
    for k, v in sorted(c.items()):
        if k in ("control", "share", "hcm_wait_s", "calm"):
            continue
        if isinstance(v, float):
            v = round(v, 3)
        if isinstance(v, (int, float, str, bool)) or v is None:
            extra[k] = v
    out = [sid(c["control"]), pct(c.get("share")), c.get("hcm_wait_s"), extra or 0]
    return out + [c["_pts"]] if c.get("_pts") else out


def block_rows(i, cnet, comfort, layer_row, speed_rows, walk_read, codes, s_mi, span, tod=None):
    """The panel's rows for block i: {"walk": [[label, value, kind, source]], "bike": [...] or None, "info": {...}}.
    kind is "measured" (a count, survey or city inventory), "modelled" (estimated from other data) or "default"
    (Jensen's base condition or a citywide figure, the same on every block like it). tod: (period label, volume factor,
    speed factor, shape value, shape source) when cnet is a time of day's network (lib/traffic_periods.py)."""
    B = cnet.B
    cnn = B["cnn"][i]
    info = {"cnn": cnn, "cls": CLS_LABEL.get(B["cls"][i], str(B["cls"][i])), "ft": B["ft"][i],
            "posted": B["mph"][i], "lanes": B["lanes"][i], "one_way": cnet.one_way(i)}
    if cnet.walk_role[i]:
        info["path"] = True
        return {"i": info, "s": [], "w": compact([["Stairway or path", "no cars, no curb", "default",
                                                   "Jensen's base condition with no traffic (comfort.py: stairways and paths keep DEFAULTS)"]]),
                "b": None}
    shared = []
    # traffic
    v = cnet.mot(i)
    tlab = "Peak-hour traffic" if tod is None else "Traffic, " + tod[0]
    r = layer_row.get(cnn)
    if i in cnet.car_free:   # tools/street-roles/car-free.json: closed to private cars
        vv, vsrc = cnet.car_free[i]
        scaled = "" if round(v) == round(vv) else \
            " (its %s at the peak hour, times this time of day's traffic factor)" % format(round(vv), ",")
        shared.append([tlab, "%s cars a minute, both directions" % per_min(v),
                       "default" if vv == 0 else "modelled", "tools/street-roles/car-free.json: " + vsrc + scaled])
    elif i in cnet.vol and r is not None:
        kind = {"measured": "measured", "modelled": "modelled", "estimated": "modelled"}.get(r.get("kind"), "modelled")
        src = r.get("src") or r.get("kind") or ""
        val = "%s cars a minute, both directions" % per_min(v)
        if r.get("peak") is None and r.get("daily"):
            src += "; %s a day x K %s" % (format(r["daily"], ","), read_k())
        shared.append([tlab, val, kind, "Traffic layer (tools/street-safety/hin-cut-through.py): " + src])
    else:
        shared.append([tlab, "%s cars a minute, both directions" % per_min(v), "default",
                       "No traffic count (street-class median)"])   # an open gap: Bryan, 2026-11-30, "Leave them uncounted"
    # speed
    m = cnet.mean_mph[i]
    spd = cnet.speed_kmh(i) / comfort.KMH_PER_MPH
    path = cnet.car_free_path(i)   # closed to every vehicle: scored as a path (lib/comfort.py, CAR-FREE PATHS)
    if path:
        shared.append(["Average speed", "no cars (read as %.1f mph)" % spd, "default",
                       "No cars drive it: every car-free block is read at a %d mph residential street's speed, %d x %.2f, "
                       "whatever limit or count it had when cars drove it" % (comfort.CAR_FREE_MPH, comfort.CAR_FREE_MPH,
                                                                              cnet.speed_ratio["res"])])
    elif m is not None:
        row = speed_rows.get(cnn) or []
        yr = row[2] if len(row) > 2 else ""
        shared.append(["Average speed", "%.1f mph" % spd, "measured",
                       "SFMTA Corridor Counts mean speed, counted %s (85th percentile %s mph)" % (yr, row[0] if row else "?")])
    else:
        sl = cnet.slow(i)
        lim = min(B["mph"][i], comfort.SLOW_MPH) if sl else B["mph"][i]
        kind = comfort.road_kind(B, i)
        shared.append(["Average speed", "%.1f mph" % spd, "modelled",
                       "No count here: the %s limit, %d mph, x %.2f, the median measured-to-posted ratio on counted %s blocks"
                       % ("Slow Street" if sl else "posted", lim, cnet.speed_ratio[kind], "residential" if kind == "res" else "main-street")])
    if tod is not None:
        shared.append(["Time of day", "%.2f x the peak hour%s; %s" % (tod[1], "" if abs(tod[2] - 1) < 0.005 else
                       ", speed x %.2f" % tod[2], tod[3]), "modelled", tod[4]])
    lanes = cnet.road_lanes(i)
    pair = cnet.pairs.get(i)
    if path:
        shared.append(["Drive lanes", "none open to cars", "measured",
                       "tools/street-roles/car-free.json; the centerlines (DataSF 3psu-pn9h) still record %d"
                       % (B["lanes"][i] + (B["lanes"][pair] if pair is not None else 0))])
    else:
        shared.append(["Drive lanes", "%d%s%s" % (lanes, " (both carriageways)" if pair is not None else "",
                                                  ": four or more counts against" if lanes >= 4 else ""),
                       "measured", "DataSF 3psu-pn9h street centerlines (Street Roles streets.json)"])
    # walking
    walk = []
    inp = cnet.ped_inputs(i)
    facs = cnet.facilities(i)
    for w, f in facs:
        if f:
            one = len(facs) > 1 and abs(w - 0.5) < 1e-6
            walk.append(["Bike facility beside the sidewalk" + (", one direction" if one else ""), "%s: adds %.0f ft of buffer"
                         % (FAC_LABEL[f] + ("" if one or w > 0.99 else " on %d%% of directions" % round(w * 100)),
                            (cnet.d["track_m"] if f in ("rigid", "flex") else cnet.d["bike_lane_m"]) / comfort.M_PER_FT),
                         "measured", "SFMTA bikeway network (site/data/bike-history/components.json); width is Jensen's default"])
    if "sidewalk_m" in inp:
        ft = inp["sidewalk_m"] / comfort.M_PER_FT
        if inp.get("sidewalk_from") == "data":
            rec = (cnet.walk_data or {}).get(B["cnn"][i]) or {}
            raw = rec.get("sw_ft")
            held = abs(raw - ft) > 0.5 if raw else False
            walk.append(["Sidewalk width", "%.0f ft%s" % (raw or ft, " (model holds it at %.0f ft)" % ft if held else ""),
                         "measured", "DataSF 4g86-grxu sidewalk widths (AECOM 2014), read %s" % walk_read.get("4g86-grxu", "")])
        else:
            walk.append(["Sidewalk width", "%.0f ft" % ft, "default",
                         "No width recorded: the median measured width on %s blocks" % CLS_LABEL.get(B["cls"][i], "its class")])
    else:
        walk.append(["Sidewalk width", "%.0f ft" % (cnet.d["sidewalk_m"] / comfort.M_PER_FT), "default", "Jensen's base, 1.8 m (6 ft)"])
    if "park" in inp:
        rec = (cnet.walk_data or {}).get(B["cnn"][i]) or {}
        walk.append(["Parked cars", "%.1f per 330 ft of road" % inp["park"], "measured",
                     "DataSF 9ivs-nf5y parking census (SFMTA 2008-2014): %s curb spaces x %.2f occupancy (SFMTA's 2016 RPP "
                     "evaluation)" % (rec.get("spaces"), cnet.occupancy)])
        walk.append(["Parking lane as buffer", "yes, 7 ft" if inp.get("park_lane_m") else "no", "modelled",
                     "Jensen's rule: a 2 m (7 ft) parking lane at 3 or more cars per 100 m (330 ft) of curb"])
    else:
        walk.append(["Parked cars", "none counted", "default", "No parking census row: Jensen's base, no parked cars"])
    if inp.get("median"):
        walk.append(["Median", "yes (%s)" % ("divided street" if pair is not None else "median trees"), "measured",
                     "Traffic layer's divided_with, or Street Tree Inventory median trees (DataSF tkzw-k3nq)"])
    else:
        walk.append(["Median", "none", "measured", "No divided carriageway or median trees recorded"])
    rec = (cnet.walk_data or {}).get(B["cnn"][i]) or {}
    walk.append(["Street trees", "%s trees on %d ft: %s" % (rec.get("trees", 0), B["ft"][i],
                                                          "one or more per 165 ft" if inp.get("tree") else "under one per 165 ft"),
                 "measured", "DataSF tkzw-k3nq Street Tree Inventory, read %s" % walk_read.get("tkzw-k3nq", "")])
    walk.append(["Pedestrian and bike volumes, land use", "none, residential", "default",
                 "Not in SF's data: Jensen's base condition on every block"])
    # biking
    bike = None
    if cnet.score(i, "bike") is not None:
        bike = []
        parts = cnet.bike_parts(i)
        multi = len(parts) > 1
        for k, (w, t, u, us) in enumerate(parts):
            s = comfort.direction_share(t, u, us, cnet.level, cnet.shifts)
            lab = ("One direction" if k == 0 else "The other direction") if multi and abs(w - 0.5) < 1e-6 else (
                "%d%% of directions" % round(w * 100) if multi else "Both directions")
            bike.append([lab, "%s: %d%% comfortable (SF survey level for this kind %d%%)"
                         % (TYPE_LABEL[t], round(s * 100), round(comfort.EMC_SHARE[t] * 100)), "measured",
                         "Facility from SFMTA's bikeway network; the kind's level from SFMTA's 2023 EMC survey, "
                         + ("the Mekuria, Furth and Nixon mixed-traffic stress table ranks streets with no bike facility within the kind"
                          if t == "shared" and cnet.simple else "Jensen's model ranks blocks within the kind")])
        if cnet.slow(i):
            bike.append(["Slow Street", "yes", "measured", "Slow Street designation (components.json)"])
        bike.append(["Arterial", "yes (class %d)" % B["cls"][i] if cnet.arterial(i) else "no", "measured",
                     "Centerline class 2 or 3 makes a painted lane read as 'on a busy street'"])
        bike.append(["Parked cars, pedestrians, bus stops, land use", "Jensen's base condition", "default",
                     "Not per block for biking: each kind's SF level absorbs their average"])
    return {"i": info, "s": compact(shared), "w": compact(walk), "b": None if bike is None else compact(bike)}


_K = None


def read_k():
    global _K
    if _K is None:
        _K = read(TRAFFIC)["k"]
    return _K


NEWS_LOG_FT = 800   # tools/street-safety/hin-people-map.py's rule for a news death the fatality log now holds


def news_twin(p, people):
    """True for a news-only death (an article, no fatality-log id) that a fatality-log death of the same road user lies
    within a day and NEWS_LOG_FT of: the same death, which a map.json built before hin-people-map.py's news_in_log()
    draws twice."""
    import datetime as dt
    if p.get("lid") or not p.get("nu") or not p.get("k"):
        return False
    d0 = dt.date.fromisoformat(p["d"])
    ft = lambda a, b: math.hypot((a[0] - b[0]) * 288000.0, (a[1] - b[1]) * 364000.0)   # noqa: E731  (feet per degree at 37.76 N)
    return any(q.get("lid") and q.get("k") and q.get("u") == p.get("u") and abs((dt.date.fromisoformat(q["d"]) - d0).days) <= 1
               and ft(q["c"], p["c"]) <= NEWS_LOG_FT for q in people)


def merge_injuries(L, M, from_date):
    """The injured people from from_date, one dict each: lon, lat, lv (0 killed / 1 severe / 2 other visible /
    3 complaint of pain), u (the road user's label), d (date), at (1 at an intersection), hr (the crash's hour, 0 to 23,
    -1 unknown) and dw (its date's weekday, 0 Monday to 6 Sunday), sorted, and the counts
    checks() compares. scripts/comfort-map-story-figures.py in sf-works reads the same rows through this function.

    L is light-injuries.json (every police-reported person, with no 2022 to 2024 severe or fatal rows); M is the Street
    Safety map's map.json. Every person the map draws with a card point comes from M: the severe and fatal of 2022 to
    2024, and from 2025 on every death it draws, which includes the Vision Zero fatality log's deaths the police rows
    lack or code as a severe injury, and news-reported deaths the log doesn't hold yet (news_twin()). A light row that is one of those
    people leaves: the row with the person's case number at level 0 (the same road user first), or, for a death the
    police coded as severe, the level 1 row of the same case and road user. Without this the comfort map drew
    those deaths as severe injuries, or not at all, while the Street Safety map drew them as deaths."""
    F = L["fields"]
    ix = {k: F.index(k) for k in ("lon", "lat", "date", "hour", "level", "user", "case", "at_intersection")}
    hour = lambda h: h if isinstance(h, int) and 0 <= h <= 23 else -1   # noqa: E731
    dow = lambda d: dt.date.fromisoformat(d[:10]).weekday()   # noqa: E731
    users = L["users"]
    carded = [p for p in M["people"] if p.get("c") and p.get("d", "") >= from_date]
    carded = [p for p in carded if not news_twin(p, carded)]
    light = [p for p in L["people"] if p[ix["date"]] >= from_date]
    by_case = collections.defaultdict(list)
    for k, p in enumerate(light):
        by_case[p[ix["case"]]].append(k)
    lu = lambda p: users[p[ix["user"]]] if isinstance(p[ix["user"]], int) else p[ix["user"]]   # noqa: E731
    gone, at_of = set(), {}
    for p in carded:
        if p["d"] < "2025" or not p.get("cs"):
            continue   # 2022-2024: the light rows leave these people out already
        rows = [k for k in by_case.get(p["cs"], []) if k not in gone]
        pick = min((k for k in rows if light[k][ix["level"]] == 0), key=lambda k: lu(light[k]) != p.get("u"), default=None)
        if pick is None:
            pick = next((k for k in rows if light[k][ix["level"]] == 1 and lu(light[k]) == p.get("u")), None)
        if pick is not None:
            gone.add(pick)
            at_of[id(p)] = light[pick][ix["at_intersection"]]   # a log death has no place type (at -1): the police row's
    rows, no_xy = [], collections.Counter()
    for k, p in enumerate(light):
        if k in gone:
            continue
        if p[ix["lon"]] is None:
            no_xy[lu(p)] += 1
            continue
        rows.append(dict(lon=p[ix["lon"]], lat=p[ix["lat"]], lv=int(p[ix["level"]]), u=lu(p), d=p[ix["date"]],
                         at=1 if p[ix["at_intersection"]] == 1 else 0, hr=hour(p[ix["hour"]]), dw=dow(p[ix["date"]])))
    for p in carded:
        at = p.get("at") if p.get("at") in (0, 1) else at_of.get(id(p))
        rows.append(dict(lon=p["c"][0], lat=p["c"][1], lv=0 if p.get("k") else 1, u=p.get("u"), d=p["d"], at=1 if at == 1 else 0,
                         hr=hour(p.get("h")), dw=dow(p["d"])))
    rows.sort(key=lambda r: (r["lon"], r["lat"], r["lv"], r["u"] or "", r["d"], r["at"], r["hr"]))
    return rows, {"unplaced_light": sum(no_xy.values()), "carded": len(carded), "light_replaced": len(gone), "no_xy": dict(no_xy)}


def injuries():
    """People injured from FROM_DATE: [lon, lat, level 0 killed / 1 severe / 2 other visible / 3 complaint of pain,
    road user 0 walking / 1 biking / 2 other, hour 0 to 23 or -1, weekday 0 Monday to 6 Sunday], the Street Safety
    map's carded people and light-injuries.json's rest (merge_injuries()). The hour and weekday let the page show the
    injuries of the time of day picked (Bryan, 2026-12-06: "Injuries should respond to time of day too")."""
    L = read(LIGHT)
    user = lambda u: 0 if u == "Walking" else 1 if u == "Biking" else 2   # noqa: E731
    merged, n = merge_injuries(L, read(SAFETY), FROM_DATE)
    rows = sorted((r["lon"], r["lat"], r["lv"], user(r["u"]), r["hr"], r["dw"]) for r in merged)
    lv = collections.Counter(r[2] for r in rows)
    return dict({k: n[k] for k in ("unplaced_light", "carded", "light_replaced")}, pts=enc_points([(r[0], r[1]) for r in rows]), level=[r[2] for r in rows], user=[r[3] for r in rows],
                hr=[r[4] for r in rows], dw=[r[5] for r in rows],
                to=L["newest_row"], count=len(rows), by_level=[lv[k] for k in range(4)],
                source="DataSF nwes-mmgh and dau3-4s8f, via the Street Safety map's reads " + L["sources"]["nwes-mmgh"],
                **{"from": FROM_DATE})


def checks(d):
    bad = []
    b = d["blocks"]
    if any(w is None or not 0 <= w <= 1000 for w in b["walk"]):
        bad.append("a block without a walking share in 0..1")
    for parts in b["bike"]:
        if parts:
            if abs(sum(p[0] for p in parts) - 100) > 1:
                bad.append("bike direction fractions %s don't sum to 100" % parts)
                break
            if any(p[2] is None or not 0 <= p[2] <= 1000 for p in parts):
                bad.append("bike share out of range %s" % parts)
                break
    for pid, ps in d.get("periods", {}).items():
        if len(ps["walk"]) != len(b["walk"]) or any(w is None or not 0 <= w <= 1000 for w in ps["walk"]):
            bad.append("period %s: a block without a walking share in 0..1" % pid)
        if any((x is None) != (y is None) or (x and len(x) != len(y)) for x, y in zip(ps["bike"], b["bike"])):
            bad.append("period %s: biking parts differ from the default's" % pid)
        if any(v is not None and not 0 <= v <= 1000 for x in ps["bike"] if x for v in x):
            bad.append("period %s: a bike share out of range" % pid)
    top = round(BIKE_CAP * 1000)   # comfort.CAR_FREE_BIKE_SHARE, x10 as the files hold it
    over = [v for parts in b["bike"] if parts for _f, _t, v in parts if v is not None and v > top]
    over += [v for v in d["corners"]["bike"] if v is not None and v > top]
    for ps in d.get("periods", {}).values():
        over += [v for x in ps["bike"] if x for v in x if v is not None and v > top]
        over += [v for v in ps["cb"] if v is not None and v > top]
    if over:
        bad.append("%d biking shares above the car-free street's %d (max %d)" % (len(over), top, max(over)))
    am = d.get("periods", {}).get(d["meta"].get("period_default"))
    if am is not None and (am["walk"] != b["walk"] or am["cw"] != d["corners"]["walk"] or am["cb"] != d["corners"]["bike"]
                           or [[q[2] for q in x] if x else None for x in b["bike"]] != am["bike"]):
        bad.append("the default period's own file differs from blocks.json and corners.json")
    c = d["meta"]["counts"]
    if c["corners_walk_scored"] < 1000:
        bad.append("only %d corners scored for walking" % c["corners_walk_scored"])
    if c["hin_lines"] < 100:
        bad.append("only %d HIN lines" % c["hin_lines"])
    return bad + injury_checks(d)


def injury_checks(d):
    """The injuries against their sources' count, and every point with an hour (0 to 23, or -1) and a weekday."""
    bad = []
    inj = d["context"]["injuries"]
    n = inj["count"]
    if len(inj.get("hr", [])) != n or len(inj.get("dw", [])) != n:
        bad.append("injuries: %d points but %d hours and %d weekdays" % (n, len(inj.get("hr", [])), len(inj.get("dw", []))))
    elif any(not -1 <= h <= 23 for h in inj["hr"]) or any(not 0 <= w <= 6 for w in inj["dw"]):
        bad.append("injuries: an hour outside -1..23 or a weekday outside 0..6")
    elif sum(h >= 0 for h in inj["hr"]) < 0.99 * n:
        bad.append("injuries: under 99%% with an hour (%d of %d)" % (sum(h >= 0 for h in inj["hr"]), n))
    L = read(LIGHT)
    want = sum(v for k, v in L["by_level_year"].items() if k.split("/")[1] >= FROM_DATE[:4]) - inj["unplaced_light"]
    # the carded people (the 2022-2024 severe and fatal, absent from by_level_year, and the deaths from 2025 on) come
    # from the Street Safety map, in place of the light rows that are the same people
    want += inj["carded"] - inj["light_replaced"]
    if abs(inj["count"] - want) > 0.02 * want:
        bad.append("injuries %d vs the sources' %d" % (inj["count"], want))
    return bad


def write(d):
    from lib.stable import write_json
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "tiles").mkdir(exist_ok=True)
    for name in ("blocks", "corners", "context", "meta", "strings"):
        v = d[name]
        if SITE and name == "meta":   # the public copy: no docstring, no branch name, just the commit
            v = {k: x for k, x in v.items() if k != "about"}
            v["commit"] = v["commit"].split(" ", 1)[-1]
        write_json(str(OUT / (name + ".json")), v, separators=(",", ":"), sort_keys=True)
    keep = set()
    for t, v in d["tiles"].items():
        write_json(str(OUT / "tiles" / (t + ".json")), v, separators=(",", ":"), sort_keys=True)
        keep.add(t + ".json")
    for f in (OUT / "tiles").glob("*.json"):
        if f.name not in keep:
            f.unlink()
    # one small file per time of day, fetched when the page's period control changes
    (OUT / "periods").mkdir(exist_ok=True)
    for pid, ps in d.get("periods", {}).items():
        write_json(str(OUT / "periods" / (pid + ".json")), ps, separators=(",", ":"), sort_keys=True)
    write_districts()
    write_html()


def districts():
    """The 11 Supervisor Districts for the page's focus control: [number, multipolygon rings], from the site's simplified copy."""
    S = read(DISTRICTS)
    ds = sorted(([int(x["district"]), x["coords"]] for x in S["districts"]), key=lambda r: r[0])
    if [r[0] for r in ds] != list(range(1, 12)):
        raise SystemExit("CHECK FAILED: supervisor districts are not 1 to 11: %s" % [r[0] for r in ds])
    # SF's 41 Analysis Neighborhoods, as the Street Safety map's area filter draws them (its map.json hoods), so the
    # focus control offers neighborhoods too (Bryan, 2026-12-06: "Make this also allow for neighborhood selection")
    hs = sorted(([h["name"], h["geom"]["coordinates"]] for h in read(SAFETY)["hoods"]), key=lambda r: r[0])
    if len(hs) != 41:
        raise SystemExit("CHECK FAILED: %d analysis neighborhoods, not 41" % len(hs))
    return {"d": ds, "h": hs, "source": S["source"], "dataset": S["dataset"], "read": S["read"],
            "h_source": "SF Analysis Neighborhoods, via the Street Safety map's site/data/street-safety/map.json"}


def write_districts():
    from lib.stable import write_json
    OUT.mkdir(parents=True, exist_ok=True)
    write_json(str(OUT / "districts.json"), districts(), separators=(",", ":"), sort_keys=True)


def write_html():
    if SITE:   # the site's page module fills the map head and the colour tokens at build time
        (OUT / "page.html").write_text(TEMPLATE.read_text())
        return
    map_head = subprocess.run(
        ["node", "--input-type=module", "-e",
         "const m = await import(%s); process.stdout.write(m.MAP_HEAD);" % json.dumps(str(ROOT / "site/src/maplibre.mjs"))],
        check=True, capture_output=True, text=True, env={k: v for k, v in os.environ.items() if k != "GOOGLE_MAPS_KEY"}).stdout
    layout_css = subprocess.run(
        ["node", "--input-type=module", "-e",
         "import fs from 'node:fs'; const s = fs.readFileSync(%s, 'utf8'); const m = s.match(/:root\\s*\\{[^}]*\\}/); process.stdout.write(m ? m[0] : '');"
         % json.dumps(str(ROOT / "site/src/layout.mjs"))], check=True, capture_output=True, text=True).stdout
    seq_key = subprocess.run(   # the sequential key with its slider (the comfort scale), site/src/seq-key.mjs
        ["node", "--input-type=module", "-e",
         "const m = await import(%s); process.stdout.write(m.SEQ_KEY_HEAD);" % json.dumps(str(ROOT / "site/src/seq-key.mjs"))],
        check=True, capture_output=True, text=True).stdout
    html = TEMPLATE.read_text().replace("__MAP_HEAD__", map_head).replace("__SEQ_KEY__", seq_key).replace("__ROOT_TOKENS__", layout_css)
    (OUT / "index.html").write_text(html)


def load_written():
    d = {k: read(OUT / (k + ".json")) for k in ("blocks", "corners", "context", "meta")}
    d["periods"] = {f.stem: read(f) for f in sorted((OUT / "periods").glob("*.json"))}
    return d


def write_injuries():
    """context.json with its injuries rebuilt (injuries()) and every other key kept, after the injury checks pass."""
    from lib.stable import write_json
    ctx = read(OUT / "context.json")
    ctx["injuries"] = injuries()
    d = {"context": ctx}
    bad = injury_checks(d)
    for b in bad:
        print("CHECK FAILED:", b, file=sys.stderr)
    if bad:
        sys.exit(1)
    write_json(str(OUT / "context.json"), ctx, separators=(",", ":"), sort_keys=True)
    print("wrote %s: %d injuries" % (OUT / "context.json", ctx["injuries"]["count"]), file=sys.stderr)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--no-mapillary", action="store_true", help="skip the Mapillary coverage tiles")
    ap.add_argument("--html", action="store_true", help="rewrite index.html from the template, and districts.json, only")
    ap.add_argument("--site", action="store_true", help="write to site/data/comfort-map/ for the draft page")
    ap.add_argument("--injuries", action="store_true",
                    help="rewrite the injuries in context.json only, from their sources, leaving every other output as it is")
    ap.add_argument("--factors", action="store_true",
                    help="write every period's traffic and speed factors (data/extract/traffic-periods/) only")
    ap.add_argument("--parts", action="store_true",
                    help="add each crossing's factor breakdown to the corner tiles already written, only")
    a = ap.parse_args()
    if a.factors:
        return build(factors_only=True)
    global OUT, SITE
    if a.site:
        OUT, SITE = SITE_OUT, True
    if a.parts:
        return add_parts()
    if a.html:
        write_districts()
        return write_html()
    if a.injuries:
        return write_injuries()
    d = load_written() if a.check else build(not a.no_mapillary)
    bad = checks(d)
    for b in bad:
        print("CHECK FAILED:", b, file=sys.stderr)
    if bad:
        sys.exit(1)
    if not a.check:
        write(d)
        sizes = {f.name: f.stat().st_size // 1024 for f in OUT.glob("*.json")}
        print("wrote %s: %s KB, %d tiles; %s" % (OUT, sizes, len(d["tiles"]), json.dumps(d["meta"]["counts"])), file=sys.stderr)


if __name__ == "__main__":
    main()
