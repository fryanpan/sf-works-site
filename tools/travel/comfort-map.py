#!/usr/bin/env python3
"""A citywide map of walking and biking comfort: every block coloured by its biking share comfortable or its walking grade (A to F), every corner by its walking grade, context layers (injuries, High Injury Network, peak traffic, speed, bike facilities, signals) and a click panel with every input and its source, plus Mapillary imagery. Writes scratch/embeds/comfort-map/ for review, or with --site the draft page's files in site/data/comfort-map/.

    SF_WORKS_SCRATCH=<path to sf-works>/scratch \
      ~/.venvs/sf-works-geo/bin/python tools/travel/comfort-map.py            # data files + index.html
    ... comfort-map.py --check                                                # the checks on the files on disk
    ... comfort-map.py --site                                                 # the same, to site/data/comfort-map/

--site writes the data files and page.html (the template, unfilled) to site/data/comfort-map/, which
site/src/pages/transportation-comfort-map.mjs publishes at /transportation/comfort-map as a draft. Its meta.json leaves
out this docstring and the branch name, keeping only the commit; carry_photos() reads the photos the last site build
wrote there, so a run without a Mapillary token keeps them.

Bryan, 2026-12-08: "Do what we were doing yesterday, but don't bother using a block model": walking comfort is shown
at corners only, as a letter grade from A (calmest) to F, each crossing on its own model's grade (lib/walk_comfort.py,
EACH MODEL'S OWN GRADE), never as a percent; biking keeps its share comfortable on blocks,
and corners have no biking score.
This map is the only reader of lib/walk_comfort.py: the Convenience map counts walks by time and corners by their
waits.

Every input is another step's output; this step fetches nothing. It reads lib/comfort.py the way
tools/travel/residents-travel.py does, so when a branch changes the score (a signal model, a routing fix, new walking
inputs), rerunning this script redraws the map from the new code with no change here:

  blocks    comfort.load(): bike_parts(i) per block of Street Roles' streets.json, each direction part's share by
            comfort.direction_share(), held to comfort.CAR_FREE_BIKE_SHARE (81%). Biking is drawn per direction where
            the block's directions take different types (a lane one way only): the bikeway data gives row miles per
            direction of travel but not which side, so the panel says "one direction" and "the other". Blocks have no
            walking grade (Bryan, 2026-12-08: "Don't need blocks. Just corners is fine").
  corners   walking only: walk_comfort.corner_grades(), the worst crossing a walk is charged at the corner going the
            easier way round, each street crossed graded by WalkCorners.crossing() on the HCM 2010 pedestrian score
            at every control (Bryan, 2026-12-09: "We want values comparable across control types"): the walk signal's
            wait and the seniors' points at a signal, no wait across a street whose cars face a stop sign (all-way or
            the stopped approach of a two-way stop), and elsewhere, a flashing beacon included, the HCM's wait for a
            gap with drivers yielding at US field studies' rates (Bryan, 2026-12-09: "Study rates are fine"; 45% at a
            plain marked crosswalk, 55% continental on a street of 30 mph or less, 80% at a rapid flashing beacon,
            10% unmarked, and our assumed 25% with no record; lib/signal_comfort.py docstring, 8), where
            the crossing takes the worse of its score's grade and the wait's own HCM grade). Signals are calm-inputs.json signal_nodes plus lib/signal_sets.py's comfort set:
            every corner of a signal complex, pedestrian hybrid beacons and other agencies' signals; beacons are its
            active flashing beacons (comfort_controls()).
            The panel lists every street crossed from every arriving street with its grade and inputs, and says
            whether walks are charged that crossing. A corner with no grade carries a reason code
            (walk_comfort.walk_why()), shown as one line in its panel; meta.json counts them, on arterials too.
  context   injuries: site/data/street-safety/map.json people (severe and fatal 2022 to 2024, and every death it draws
            from 2025 on, with points) and data/extract/street-safety/light-injuries.json (every other injured person),
            DataSF nwes-mmgh and the dau3-4s8f fatality log, from FROM_DATE to the newest report, the Street Safety
            map's own reads (merge_injuries()). HIN: data/extract/access/hin-2024.json.
            Peak traffic and speed: the figures the score itself used (ComfortNetwork.mot(), speed_kmh()). Bike
            facilities and Slow Streets: site/data/bike-history/components.json, as comfort.py reads it. Signals:
            the walking grades' signal set above (DataSF ybh5-27n2). Bike Comfort Index:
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

Checks (a failure exits 1 and leaves the old files): every corner has a walking grade 0 (A) to 5 (F) or none, in
every period, no block has a walking score and no corner a biking score (walk_grade_checks()); every ridden block's direction
fractions sum to 1; the bike share is in 0..1 and no biking share, in any period, is above
comfort.CAR_FREE_BIKE_SHARE; at least 1,000 corners graded for walking; the injury count
within 2% of the sources' own totals for the same dates; HIN lines non-empty. Idempotent: no run date is written,
floats are rounded and keys sorted.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
from lib import walk_comfort as WC  # noqa: E402  (the walking grades: this map is its only reader)
from lib import signal_sets as SIGSETS  # noqa: E402
import argparse
import datetime as dt
import collections
import glob
import json
import math
import os
import re
import subprocess

ROOT = pathlib.Path(paths.ROOT)
SCR = pathlib.Path(os.environ.get("SF_WORKS_SCRATCH") or ROOT / "scratch")
OUT = SCR / "embeds" / "comfort-map"
SITE_OUT = ROOT / "site" / "data" / "comfort-map"   # --site: the draft page's files
SITE = False
TEMPLATE = pathlib.Path(__file__).with_name("comfort-map.html")
STREETS = ROOT / "site/data/street-roles/streets.json"
TRAFFIC = ROOT / "data/extract/residential-traffic/blocks.json"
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
    # A build that wrote no photos for a kind leaves nothing to carry, and the next tokenless build then wrote every
    # corner an empty list: acafb0cb dropped the corner layer, and d8cd6a23 brought the corners back on the VM, which
    # has no token, with no images (7,581 corners, every panel "No image within 250 ft"). So a kind with no photos in
    # the tiles on disk is carried from the newest committed build whose tiles hold them; still nothing is fetched.
    for kind, got in (("b", mly_b), ("c", mly_c)):
        if not any(got.values()):
            got.update(committed_photos(kind))
    if not mly_b and not mly_c:
        return None
    print("mapillary: no token; photos carried over from the last build (%d blocks, %d corners, none fetched)"
          % (sum(1 for v in mly_b.values() if v), sum(1 for v in mly_c.values() if v)), file=sys.stderr)
    return mly_b, mly_c


def committed_photos(kind, depth=40):
    """{key: images} for one kind ("b" blocks, "c" corners) from the newest of the last `depth` commits of OUT's tiles
    whose tiles carry any, read with git show; {} outside a git checkout or when none does."""
    import subprocess
    tiles = OUT / "tiles"
    try:
        rel = tiles.resolve().relative_to(ROOT.resolve()).as_posix()
        revs = subprocess.run(["git", "log", "--format=%H", "-%d" % depth, "--", rel], cwd=ROOT, capture_output=True,
                              text=True, check=True).stdout.split()
    except (ValueError, OSError, subprocess.CalledProcessError):
        return {}
    for rev in revs:
        names = subprocess.run(["git", "ls-tree", "--name-only", rev, rel + "/"], cwd=ROOT, capture_output=True, text=True).stdout.split()
        got = {}
        for name in names:
            if not name.endswith(".json"):
                continue
            blob = subprocess.run(["git", "show", "%s:%s" % (rev, name)], cwd=ROOT, capture_output=True, text=True)
            if blob.returncode:
                continue
            for k, v in json.loads(blob.stdout).get(kind, {}).items():
                if v.get("m"):
                    got[int(k)] = v["m"]
        if got:
            print("mapillary: %s photos carried from commit %s (%d)" % ("corner" if kind == "c" else "block", rev[:8], len(got)),
                  file=sys.stderr)
            return got
    return {}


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
    figure's count or model link, a corrected lane count's OpenStreetMap way), which the string table would only carry
    once."""
    return [[sid(lab), val, KINDS.index(kind), src if src.startswith(OWN_SRC) else sid(src)] for lab, val, kind, src in rows]


OWN_SRC = ("Traffic layer", "OpenStreetMap way")


WHY = ["stop", "no_traffic", "all_way", "signal_paths", "go_round", "paths"]
WHY_TEXT = {
    "stop": "No grade: a stop sign faces the street crossed",
    "no_traffic": "No grade: no street with traffic is crossed here",
    "all_way": "No grade: an all-way stop with no traffic figure to grade",
    "signal_paths": "No grade: only stairways or paths are crossed at this signal",
    "go_round": "No grade: a walker can always go round the corner the other way, across streets with no grade",
    "paths": "No grade: only stairways or paths meet here",
}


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


def period_scores(comfort, net, legs_at, bear, corner_nodes):
    """One time of day's figures: each block's biking share per direction part, traffic and speed, and each corner's
    walking grade (0 for A to 5 for F), by the rules build() uses for the default view."""
    bike, vph, mph = [], [], []
    for i in range(len(net.B["cnn"])):
        if net.score(i, "bike") is not None and not net.walk_role[i]:
            bike.append([pct(comfort.direction_share(t, u, us, net.level, net.shifts)) for _, t, u, us in net.bike_parts(i)])
        else:
            bike.append(None)
        vph.append(None if net.walk_role[i] else round(net.mot(i)))
        mph.append(None if net.walk_role[i] else round(net.speed_kmh(i) / comfort.KMH_PER_MPH, 1))
    cg = WC.corner_grades(net.B, net, legs_at, bear)
    return {"bike": bike, "vph": vph, "mph": mph, "cw": [cg.get(p) for p in corner_nodes]}


def citywide(B, ps):
    """Biking: the length-weighted mean share comfortable over the ridden blocks, each direction part by its fraction,
    and the share of those miles at 75% or more. Walking: the count of corners at each grade, A to F."""
    tot = good = s = 0.0
    for i, ft in enumerate(B["ft"]):
        parts = [(fr / 100.0, sh) for fr, sh in zip(ps["bike_frac"][i], ps["bike"][i])] if ps["bike"][i] else []
        for w, sh in parts:
            tot += ft * w
            s += ft * w * sh / 1000.0
            good += ft * w * (sh >= 750)
    cw = [g for g in ps["cw"] if g is not None]
    return {"bike": {"mean": round(s / tot, 3), "miles_75": round(good / tot, 3)},
            "walk": {"corners_by_grade": [sum(1 for g in cw if g == k) for k in range(len(WC.GRADES))]}}


def build(use_mapillary=True, factors_only=False):
    sys.path.insert(0, str(ROOT / "lib"))
    import comfort
    import traffic_periods as TP
    RT = paths.load("residents-travel.py")
    HC = paths.load("hin-cut-through.py")
    S = read(STREETS)
    B = S["blocks"]
    nb = len(B["cnn"])
    # walking crossings and grades, for this map only, on its own signals and beacons (lib/signal_sets.py), set before
    # attach() so the added signals take their own 65+ shares
    net_raw = comfort.load()
    sig_rows = SIGSETS.read_rows()
    sig_added, beacon_nodes = SIGSETS.comfort_controls(net_raw.B, net_raw.node_pts, net_raw.signal, sig_rows)
    net_raw.signal |= sig_added
    net_raw.beacon = beacon_nodes
    net_raw.rrfb = SIGSETS.comfort_rrfb(net_raw.B, net_raw.node_pts, beacon_nodes, sig_rows)
    cnet0 = WC.WalkCorners.attach(net_raw)
    cnet0.lanes_at = WC.load_lanes(cnet0.B)   # the lanes at each crosswalk; walking grades only
    cnet0.no_crosswalk = WC.load_no_crosswalk(cnet0.B)   # stop signs with no marked crosswalk, read from photos
    if cnet0.B["cnn"] != B["cnn"]:
        sys.exit("lib/comfort.py's blocks differ from streets.json")
    runs = decode_lines(S["lines"])
    # Time of day (lib/traffic_periods.py): every figure below is for the default period; the others are scored after
    # the blocks and corners, from the same today's network with that period's volume and speed factors.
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
    inputs = read(INPUTS)
    speed_rows = inputs["speed"]
    bci_doc = read(BCI)
    bci_rec = {int(float(r["cnn"])): r for r in bci_doc["records"] if r.get("bci") is not None}

    # ---- blocks ----
    bike, vph, mph, sm, fac, slow, mid, bci = [], [], [], [], [], [], [], []
    details = {}
    for i in range(nb):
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
        details[i] = block_rows(i, cnet, comfort, layer_row, speed_rows,
                                None if cnet.walk_role[i] else
                                (dflt["label"], tp["f"][TP.DEFAULT][i],
                                 tp["g"][TP.DEFAULT][i]) + tod_shape(tp, i, B))
        r = bci_rec.get(int(float(B["cnn"][i])))
        bci.append(None if r is None else r["bci"])
        if r is not None:
            details[i]["i"]["bci"] = [r["bci"], r.get("bci_ft"), r.get("bci_tf"), r.get("lts_ft"), r.get("lts_tf")]

    # ---- corners: walking only (bike corners have no score: Bryan, 2026-12-08) ----
    at = collections.defaultdict(list)
    for i in range(nb):
        at[B["a"][i]].append(i)
        at[B["b"][i]].append(i)
    # A corner's grade is the worst crossing a walk is charged there, the easier way round (WC.corner_grades(), on the
    # sided walking graph's legs and bearings).
    legs_at, bear = RT.corner_legs(S), RT.leg_bearings(S)
    walk_legs = {}
    corner_grade = WC.corner_grades(B, cnet, legs_at, bear, walk_legs)

    def corner_rows(p, wl):
        """Corner p's panel rows, one per (arriving street, street crossed): {key: {"from",
        "across", "walk": the crossing with the worst grade over that street's arriving blocks, "trip", ...}}."""
        rows = []
        for j in at[p]:
            groups = collections.defaultdict(list)
            for k in at[p]:
                if k != j and B["name"][k] != B["name"][j]:
                    groups[B["name"][k]].append(k)
            for gname, g in sorted(groups.items()):
                row = {"from": B["name"][j], "across": gname, "walk": cnet.crossing(j, p, tuple(g))}
                lanes, v, vsrc = graded_volume(row["walk"]) or cnet.crossed_volume(tuple(g))
                tl = [wl.get(p, {}).get(k) for k in at[p] if B["name"][k] == gname]
                tl = [x for x in tl if x]
                charged = [x[0] for x in tl if x[2]]
                row["trip"] = [2, max(charged)] if charged else ([1, max(x[0] for x in tl if x[0] is not None)]
                                                                 if any(x[0] is not None for x in tl) else [0, None])
                row.update(lanes=lanes, vph=None if v is None else round(v), limit=max(B["mph"][k] for k in g),
                           nocount=int(vsrc not in ("figure", None)))
                rows.append(row)
        merged = {}
        for r in rows:
            key = (r["from"], r["across"])
            o = merged.get(key)
            if o is None:
                merged[key] = r
                continue
            a, b = o["walk"].get("grade"), r["walk"].get("grade")
            if b is not None and (a is None or b > a):
                o["walk"] = r["walk"]
        return merged

    corners = []   # [node, walking grade or None, state, why, arterial]
    corner_details = {}
    for p in sorted(at):
        names = {B["name"][k] for k in at[p] if B["name"][k]}
        if len(names) < 2:
            continue
        merged = corner_rows(p, walk_legs)
        rows = [merged[k] for k in sorted(merged)]
        signal = p in cnet.signal
        ctl = {r["walk"].get("control") for r in rows}
        rows = [[sid(r["from"]), sid(r["across"]), r["lanes"], r["vph"], r["limit"], crossing_cell(r["walk"]),
                 r["trip"][0], r["trip"][1], r["nocount"]] for r in rows]
        state = "signal" if signal else ("stop" if ctl == {"stop"} else "open")
        why = -1 if corner_grade.get(p) is not None else WHY.index(WC.walk_why(walk_legs.get(p, {}), state))
        art = int(any(cnet.arterial(k) for k in at[p]))
        corners.append([p, corner_grade.get(p), ["open", "signal", "stop"].index(state), why, art])
        corner_details[p] = rows

    # ---- every other time of day: the same scoring on that period's network ----
    corner_nodes = [c[0] for c in corners]
    periods = {}
    for p in tp["periods"]:
        net = cnet if p["id"] == TP.DEFAULT else cnet0.with_changes(factor=tp["f"][p["id"]], speed_factor=tp["g"][p["id"]], tod=True)
        periods[p["id"]] = period_scores(comfort, net, legs_at, bear, corner_nodes)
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
    corner_details = {p: {"r": rows, "m": mly_c.get(p, []) if have else None} for p, rows in corner_details.items()}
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
        "lines": encode(runs, TOL), "names": names, "nm": [name_ix[n] for n in B["name"]], "bike": bike,
        "vph": vph, "mph": mph, "sm": sm, "fac": fac, "slow": slow, "types": [TYPE_LABEL[t] for t in TYPES], "bci": bci,
        "tiles": tile_keys, "bt": [tile_keys.index(t) for t in block_tile],
    }
    corners_out = {
        "pts": enc_points([nodes[c[0]] for c in corners]), "node": [c[0] for c in corners],
        "walk": [c[1] for c in corners], "state": [c[2] for c in corners],
        "states": ["open", "signal", "stop"], "ct": [tile_keys.index(t) for t in corner_tile],
        "why": [c[3] for c in corners], "whys": [WHY_TEXT[w] for w in WHY],
    }
    context = {
        "hin": encode(hin_runs, TOL), "signals": enc_points([nodes[p] for p in signals]),
        "injuries": inj,
    }
    meta = {
        "about": __doc__.split("\n")[0],
        # each model's label, score cutoffs for A to E and which way is calmer (walk_comfort.py MODELS), so the panel
        # bands a crossing's score on its own model's scale
        "walk_grades": {"grades": WC.GRADES, "gloss": WC.GRADE_GLOSS, "models": WC.MODELS,
                        # drivers' yield rates at a crossing with no signal or stop sign (lib/signal_comfort.py, 8):
                        # US field studies' rates, not SF counts, and no_record our own assumption
                        "yield": {"marked": WC.SIGNAL.YIELD_MARKED, "continental": WC.SIGNAL.YIELD_CONTINENTAL,
                                  "unmarked": WC.SIGNAL.YIELD_UNMARKED, "no_record": WC.SIGNAL.YIELD_NO_RECORD, "rrfb": WC.SIGNAL.YIELD_RRFB,
                                  "continental_max_mph": WC.SIGNAL.CONTINENTAL_MAX_MPH}},
        "commit": commit(),
        "data_read": read(ROOT / "site/data/street-roles/calm.json")["data_read"],
        "traffic_k": lay["k"], "occupancy": cnet.occupancy,
        "speed_ratio": {k: round(v, 3) for k, v in cnet.speed_ratio.items()},
        "emc_share": comfort.EMC_SHARE,
        "unscored": {"estimated_volume": "A crossed street with no traffic figure takes its street class's median "
                                         "peak volume per lane times its lanes (walk_comfort.py crossed_volume()); "
                                         "its panel marks the volume as estimated"}, "hin": hin["meta"]["source"], "hin_read": hin["fetched_on"],
        "bci_read": bci_doc["fetched_on"],
        "counts": {"blocks": nb, "ridden": sum(1 for b in bike if b), "corners": len(corners),
                   "corners_walk_scored": sum(1 for c in corners if c[1] is not None),
                   "corners_walk_by_grade": {g: sum(1 for c in corners if c[1] == k) for k, g in enumerate(WC.GRADES)},
                   "why_walk": {w: sum(1 for c in corners if c[3] == k) for k, w in enumerate(WHY)},
                   "why_walk_arterial": {w: sum(1 for c in corners if c[3] == k and c[4]) for k, w in enumerate(WHY)},
                   "corners_arterial": sum(1 for c in corners if c[4]),
                   "crossing_rows_estimated_volume": sum(1 for rs in corner_details.values() for r in rs["r"] if r[8]),
                   "corners_arterial_walk_scored": sum(1 for c in corners if c[4] and c[1] is not None),
                   "blocks_bci": sum(1 for x in bci if x is not None),
                   "crossing_lanes_counted": len(cnet.lanes_at), "signals": len(signals), "signals_added": len(sig_added), "beacons": len(beacon_nodes), "hin_lines": len(hin_runs), "injuries": inj["count"],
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
    meta["data_updated"] = data_updated(meta, tel_end, read(LIGHT))
    return {"blocks": blocks, "corners": corners_out, "context": context, "meta": meta, "tiles": dict(tiles),
            "strings": {"s": STR, "kinds": KINDS}, "periods": periods,
            "_tod": {"tp": tp, "vph0": [None if cnet0.walk_role[i] else cnet0.mot(i) for i in range(nb)]}}


def graded_volume(c):
    """(lanes, two-way vehicles an hour, "figure" or "class") of the read that set a graded crossing's grade (its
    signal_comfort.score() figures), so the panel row shows the traffic the grade used; None for an ungraded one."""
    if c is None or c.get("grade") is None:
        return None
    sig = c if c.get("control") == "signal" else c.get("signal")
    if not sig or sig.get("vph") is None:
        return None
    return sig["lanes"], sig["vph"], "class" if sig.get("vol_src") == "class" else "figure"


# The code the scores come from: commit() names the newest commit that changed one of these.
SCORE_CODE = ("lib/comfort.py", "lib/calm.py", "lib/walk_comfort.py", "lib/signal_comfort.py", "lib/corner_waits.py",
              "tools/travel/residents-travel.py", "tools/street-roles/uneven-lanes.json", "tools/street-roles/one-lane-blocks.json",
              "data/extract/crossing-lanes/crossing-lanes.json", "data/field-checks/crosswalk-photos.json")


def data_updated(meta, tel_end, light):
    """The page's "Data updated" date: the newest day one of the map's sources was read, of the Street Roles calm
    figures (meta data_read), the Telraam counts' last day, the High Injury Network and Bike Comfort Index reads, and
    the DataSF injury queries behind the injury layer (light-injuries.json "queried" dates). The daily refresh rebuilds
    the map when any of them moves, so the date moves with it, and pipeline/refresh-freshness.py checks it."""
    dates = [meta.get("data_read"), tel_end, meta.get("hin_read"), meta.get("bci_read")]
    dates += re.findall(r"queried (\d{4}-\d{2}-\d{2})", " ".join(str(v) for v in (light.get("sources") or {}).values()))
    return max(str(d)[:10] for d in dates if d)


def commit():
    """The branch and commit of lib/comfort.py the scores came from, so the page says which version it shows: the
    newest commit that changed the scoring code (SCORE_CODE), not the checkout's HEAD, so a daily rebuild on a newer
    main with the same scoring code writes the same meta.json. A build from copied code (the VM's checkout holds Git
    LFS pointers, so the changed files are copied in and checked by hash) names the commit they came from in
    COMFORT_SOURCE_COMMIT ("<branch> <short sha>"), which is stamped as it is."""
    if os.environ.get("COMFORT_SOURCE_COMMIT"):
        return os.environ["COMFORT_SOURCE_COMMIT"]

    def git(*a):
        return subprocess.run(["git", "-C", str(ROOT)] + list(a), capture_output=True, text=True).stdout.strip()
    dirty = git("status", "--porcelain", "--", *SCORE_CODE)
    sha = git("log", "-1", "--format=%h", "--", *SCORE_CODE) or git("rev-parse", "--short", "HEAD")
    return "%s %s%s" % (git("rev-parse", "--abbrev-ref", "HEAD"), sha, " (uncommitted changes)" if dirty else "")


def per_min(vph):
    """Vehicles an hour as a count a minute, the page's unit (Bryan, 2026-12-07: "Show all traffic numbers in terms
    of cars a minute"): whole numbers, one decimal under 10."""
    m = vph / 60.0
    return ("%.1f" % m).rstrip("0").rstrip(".") if m < 10 else format(round(m), ",")


# The figures a crossing's panel row may carry beside its grade: never a share, so no percent reaches the page.
CELL_KEYS = ("corner_control", "model", "s85", "s85_src", "width_ft", "senior_cant", "walk_time_s", "walk_time_src",
             "marked", "marked_src", "yield_mark", "yield_rate", "yield_kind",
             "no_turn_on_red", "vol_src", "today_grade")


def crossing_cell(c):
    """A WalkCorners.crossing() result as [control, grade 0 (A) to 5 (F) or None, HCM gap wait s, {CELL_KEYS figures}].
    A graded crossing's figures also carry "terms" (walk_comfort.py, WHERE THE GRADE COMES FROM): {"model", "score" on
    the HCM scale, "pts" [[input, points, value]] adding to the score}."""
    if c is None:
        return None
    extra = {}
    for k in CELL_KEYS:
        v = c.get(k)
        if isinstance(v, float):
            v = round(v, 3)
        if isinstance(v, (int, float, str, bool)):
            extra[k] = v
    t = c.get("terms")
    if t and c.get("grade") is not None:
        extra["terms"] = {k: (round(v, 3) if k == "score" else
                              [[n, round(x, 3), val] for n, x, val in v] if k == "pts" else v) for k, v in t.items()}
    return [sid(c["control"]), c.get("grade"), c.get("hcm_wait_s"), extra or 0]


def lane_source(comfort, *cnns):
    """Where the panel's drive lane count comes from: OpenStreetMap on a block comfort.load_lanes()
    corrects (tools/street-roles/uneven-lanes.json and one-lane-blocks.json), else the centerlines' count."""
    rows = [r for r in (comfort.uneven_lanes().get(c) or comfort.one_lane_blocks().get(c) for c in cnns) if r]
    if not rows:
        return "DataSF 3psu-pn9h street centerlines (Street Roles streets.json)"
    r = rows[0]
    return "OpenStreetMap way %d; %s" % (r["osm_way"], r.get("why") or
                                         "SFMTA's lane layer agrees on %d in the busier direction" % r["lanes_op"])


def block_rows(i, cnet, comfort, layer_row, speed_rows, tod=None):
    """The panel's rows for block i: {"i": {...}, "s": [[label, value, kind, source]] (traffic, speed, lanes), "b":
    [...] (the biking inputs) or None.
    kind is "measured" (a count, survey or city inventory), "modelled" (inferred from other data) or "default"
    (Jensen's base condition or a citywide figure, the same on every block like it). tod: (period label, volume factor,
    speed factor, shape value, shape source) when cnet is a time of day's network (lib/traffic_periods.py)."""
    B = cnet.B
    cnn = B["cnn"][i]
    info = {"cnn": cnn, "cls": CLS_LABEL.get(B["cls"][i], str(B["cls"][i])), "ft": B["ft"][i],
            "posted": B["mph"][i], "lanes": B["lanes"][i], "one_way": cnet.one_way(i)}
    if cnet.walk_role[i]:
        info["path"] = True
        return {"i": info, "s": [], "b": None}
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
        # The layer's own word for a count walked along the street is "carried"; the panel says it plainly (Bryan,
        # 2026-12-09: "make the sources make sense in plain English. 'Carried' makes no sense").
        if src.startswith("carried from the count on ") and src.endswith(", less every car the homes between could park"):
            src = "estimated from the count on %s, further along the same street, less cars parked by homes in between" % (
                src[len("carried from the count on "):-len(", less every car the homes between could park")])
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
                       % ("Slow Street" if sl else "posted", lim, cnet.speed_ratio[kind], "residential" if kind == "res" else "main-street")
                       + ("" if sl or cnn not in comfort.speed_gaps() else ". The limit is from %s" % comfort.speed_gaps()[cnn][1])])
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
        # walking's corner grade falls with each lane crossed; four or more raises biking in a bikeway, and does nothing
        # for riders sharing a lane (lib/comfort.py bike_segment_utility())
        wide = "" if lanes < 4 else ": more to cross on foot" + (
            ", but cars pass farther from the bikeway" if any(f for _w, f in cnet.facilities(i)) else "")
        shared.append(["Drive lanes", "%d%s%s" % (lanes, " (both carriageways)" if pair is not None else "", wide),
                       "measured", lane_source(comfort, cnn, B["cnn"][pair] if pair is not None else None)])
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
    return {"i": info, "s": compact(shared), "b": None if bike is None else compact(bike)}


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


def photo_checks(d):
    """With photos on (counts.mapillary_points_with_image not None), most corners and most blocks carry at least one
    image within MLY_FAR_FT; a build that wrote every corner an empty list fails here."""
    c = d["meta"].get("counts", {})
    if c.get("mapillary_points_with_image") is None:
        return []
    tiles = d.get("tiles") or {f.stem: read(f) for f in sorted((OUT / "tiles").glob("*.json"))}
    bad = []
    for kind, what in (("c", "corners"), ("b", "blocks")):
        vals = [v.get("m") for t in tiles.values() for v in t.get(kind, {}).values()]
        n = sum(1 for m in vals if m)
        if vals and n < 0.5 * len(vals):
            bad.append("only %d of %d %s have a Mapillary image within %d ft" % (n, len(vals), what, MLY_FAR_FT))
    return bad


def checks(d):
    bad = []
    b = d["blocks"]
    bad += photo_checks(d)
    bad += walk_grade_checks(d)
    for parts in b["bike"]:
        if parts:
            if abs(sum(p[0] for p in parts) - 100) > 1:
                bad.append("bike direction fractions %s don't sum to 100" % parts)
                break
            if any(p[2] is None or not 0 <= p[2] <= 1000 for p in parts):
                bad.append("bike share out of range %s" % parts)
                break
    for pid, ps in d.get("periods", {}).items():
        if any((x is None) != (y is None) or (x and len(x) != len(y)) for x, y in zip(ps["bike"], b["bike"])):
            bad.append("period %s: biking parts differ from the default's" % pid)
        if any(v is not None and not 0 <= v <= 1000 for x in ps["bike"] if x for v in x):
            bad.append("period %s: a bike share out of range" % pid)
    top = round(BIKE_CAP * 1000)   # comfort.CAR_FREE_BIKE_SHARE, x10 as the files hold it
    over = [v for parts in b["bike"] if parts for _f, _t, v in parts if v is not None and v > top]
    for ps in d.get("periods", {}).values():
        over += [v for x in ps["bike"] if x for v in x if v is not None and v > top]
    if over:
        bad.append("%d biking shares above the car-free street's %d (max %d)" % (len(over), top, max(over)))
    am = d.get("periods", {}).get(d["meta"].get("period_default"))
    if am is not None and (am["cw"] != d["corners"]["walk"] or [[q[2] for q in x] if x else None for x in b["bike"]] != am["bike"]):
        bad.append("the default period's own file differs from blocks.json and corners.json")
    c = d["meta"]["counts"]
    if c["corners_walk_scored"] < 1000:
        bad.append("only %d corners scored for walking" % c["corners_walk_scored"])
    if c["hin_lines"] < 100:
        bad.append("only %d HIN lines" % c["hin_lines"])
    return bad + injury_checks(d)


def walk_grade_checks(d):
    """Walking is a corner grade, 0 (A) to 5 (F) or None, never a share (Bryan, 2026-12-08: "Not as a comfort %",
    then "Don't need blocks. Just corners is fine"), in every period; no walking score on a block and no biking score
    on a corner."""
    bad = []
    n = len(WC.GRADES)
    ok = lambda v, none=False: (v is None and none) or (isinstance(v, int) and not isinstance(v, bool) and 0 <= v < n)   # noqa: E731
    if "walk" in d["blocks"]:
        bad.append("walking scores on blocks: walking is graded at corners only")
    if not all(ok(w, True) for w in d["corners"]["walk"]):
        bad.append("a corner walking grade outside 0..%d" % (n - 1))
    if "walk_r" in d["corners"] or any("cwr" in ps for ps in d.get("periods", {}).values()):
        bad.append("a second set of walking grades: each crossing has one grade, its own model's (Bryan, 2026-12-09)")
    if "bike" in d["corners"]:
        bad.append("biking scores on corners")
    for pid, ps in d.get("periods", {}).items():
        if "walk" in ps:
            bad.append("period %s: walking scores on blocks" % pid)
        if len(ps["cw"]) != len(d["corners"]["walk"]) or not all(ok(w, True) for w in ps["cw"]) or "cb" in ps:
            bad.append("period %s: corner walking grades wrong, or biking corner scores" % pid)
    return bad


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
    injury_layer = subprocess.run(   # the standard injury layer, site/src/map-layers/injuries.js
        ["node", "--input-type=module", "-e",
         "const m = await import(%s); process.stdout.write(m.INJURY_LAYER_JS);" % json.dumps(str(ROOT / "site/src/map-layers/index.mjs"))],
        check=True, capture_output=True, text=True).stdout
    area_filter = subprocess.run(   # the area search's matcher, with everyday neighborhood names, site/src/area-select.mjs
        ["node", "--input-type=module", "-e",
         "const m = await import(%s); process.stdout.write('<script>' + m.AREA_FILTER_JS + '</script>');" % json.dumps(str(ROOT / "site/src/area-select.mjs"))],
        check=True, capture_output=True, text=True).stdout
    html = TEMPLATE.read_text().replace("__MAP_HEAD__", map_head).replace("__AREA_FILTER__", area_filter).replace("__INJURY_LAYER__", injury_layer).replace("__SEQ_KEY__", seq_key).replace("__ROOT_TOKENS__", layout_css)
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
    a = ap.parse_args()
    if a.factors:
        return build(factors_only=True)
    global OUT, SITE
    if a.site:
        OUT, SITE = SITE_OUT, True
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
