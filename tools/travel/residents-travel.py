#!/usr/bin/env python3
"""The measures "How Residents Travel" adds to the tract data: residents with a short walk or ride to each kind of daily place and how many would be comfortable making it (the comfort score), minutes to City Hall by bike and by car per tract, violent crime reports at frequent Muni stops, and the City Survey's night safety by neighborhood with outlines, in site/data/residents-travel.json.

    ~/.venvs/sf-works-geo/bin/python tools/travel/residents-travel.py          # writes site/data/residents-travel.json
    ~/.venvs/sf-works-geo/bin/python tools/travel/residents-travel.py --check  # the checks on the file on disk

Every input is another step's output; this step fetches nothing.

COMFORT  Bryan's 2026-11-29 ruling (docs/decisions/street-safety.md in sf-works, "The calm metric is a continuous
  comfort score"): each block and crossing gets the share of people comfortable walking or biking it, from
  lib/comfort.py (Jensen's Danish models, the bike levels calibrated to SFMTA's 2023 EMC survey). Each edge of the
  turn-aware graph calm-competitive.py run builds (a vertex per block direction, stairways and paths not ridden)
  enters one block and carries its share, lowered by the crossings the move through the corner makes. Walking
  tracks which side of each block the walker is on, and a move pays every street it crosses to get from one corner
  of the intersection to another, by the easier way round (Net, corner_costs()), so a walker who reaches the far
  side of a street has crossed it whichever corner they used. Biking pays a crossing on a through move
  (crossing_shares(), the move classed by angle, not by street name) and a left-turn share on a left (turn_moves(), SFCTA BikeRouter's angle rule;
  left_turns(), lib/bike_turns.py: FHWA's Bike ISI left-turn model turned into a share [inference — mine], or two
  crossings where the approach is a separated lane, Bryan's 2026-11-30 ruling on bike left turns); right turns and
  U-turns pay nothing at the corner and there is no generic cost per turn. A one-way block is ridden only with its
  traffic, unless the bikeway data shows a lane both ways (wrong_way()); walking uses either direction. "bike_turns" in the output counts the moves of each
  kind and summarizes the left shares. Crossings are scored by comfort.py: an uncontrolled one, walking across a street at a
  signal (lib/signal_comfort.py, the HCM pedestrian score turned into a share, less older walkers who can't finish
  in time), walking across a stopped street (FHWA's Ped ISI turned into a share, our conversion), or riding straight through a signal (the HCM bicycle score, turned into a share the same way). A trip is short when it takes SHORT_MIN minutes or less:
  walking at WALK_FPM feet a minute (lib/trip_weights.py's pace, Bryan's 2026-11-28 ruling) and riding at RIDE_MPH
  (the Daily Trips map's riding speed, tools/travel/access-time.py). A resident counts for "short" when the nearest
  place of a kind is within that distance on any street. The trip's comfort is the best worst-edge share over the
  routes that are both short and within the detour cap of the shortest route (DETOUR_PCT or DETOUR_FT longer,
  whichever allows more: the calm metric proposal, research/notes/street-safety-2026-11/2026-11-29-calm-metric-
  proposal.mdx in sf-works), found by searching the graph of edges at or above each whole-point level from the top
  down. The route may end at a different place of the kind than the nearest. The figure is residents x trip comfort
  summed over the residents with a short trip. The straight-line gaps from home to its corner and from the place to
  its corner are walked or ridden too, count toward the trip's length, and carry no score. A home at the place's
  own corner uses no block, so its trip scores as the best block leaving that corner (the street it stands on).
  Residents: each populated 2020 census block (DataSF p2fw-hsrv, data/extract/census-blocks/2020.json) at its
  interior point, joined to the nearest corner of the Street Roles network. Places: the Daily Trips map's points
  (data/full-map/destinations.json), each joined to its nearest corner; a point farther than SNAP_FT from every
  corner is left out. Work: the actual commute, not the nearest job: LEHD LODES 2023 SF-to-SF commuters by home and
  work block group, each at the network corner site/data/street-roles/commutes.json gives it. commutes.json pairs
  only commuters who leave their home block group, so the measure counts those (its "commuters"), not every job.
  Traffic is the comfort map's default time of day, the weekday AM peak (TRIP_PERIOD, comfort.load(period=)), not
  the peak hour, so a trip and tools/travel/comfort-map.py read the same traffic on every block.
  Walking blocks take their own sidewalk width, curb parking, trees and median (lib/comfort.py, WALKING INPUTS PER
  BLOCK, from tools/travel/walk-inputs.py); "walk_inputs" in the output says how many blocks and street miles each
  input reached, and the rest take Jensen's base condition.
  The commute by bike is also scored at WORK_MIN minutes (15 and 30) at RIDE_MPH and at EBIKE_MPH, on the same
  bike network, comfort rule and detour cap (Bryan, 2026-11-30: "For work, let's score vs. 15 minute and 30 minute
  using bike or e-bike"), in "work_bike": each figure's short count is its own denominator. Daily places stay at
  SHORT_MIN by bike at RIDE_MPH only. verify_routes rebuilds VERIFY_N routes per figure and checks each is within the
  time and the detour cap, at the trip's level, with nothing fitting a level higher.

CITY HALL  Riding time only (the snap gaps ridden, no time to lock up). From each tract's resident-weighted centre (2020 blocks), to City Hall at the point
  out/neighborhood-travel/city-hall.json routes Muni and walking to. Bike: the shortest ride on the Street Roles
  network's rideable blocks at RIDE_MPH, every street allowed (one-ways with traffic only), hills not counted. Car: the Daily Trips map's car rule
  (tools/travel/full-map.py car_times: OpenStreetMap's drivable streets at SFCTA's 13.4 mph morning median, re-timed
  to Google's drive times, plus 3 minutes to park and walk in).

CRIME AT STOPS  The newest 12 months of SFPD incident reports for violence and weapons
  (data/extract/sfpd-person-crimes/incidents.json, tools/street-safety/sfpd-person-crimes.py: Assault, Robbery,
  Rape, Weapons Offense, Weapons Carrying Etc; supplements and "Out of SF" dropped; one per incident). SFPD places
  each report at its nearest intersection, so a report counts at a stop when it lies within STOP_FT of it, which is
  the stop's own corner. Stops: every stop on site/data/muni-map.json (the stops of Muni's frequent lines). The same
  test run on every corner of the Street Roles network gives the comparison: reports a year at a corner with a
  frequent stop against one without, each report counted once, at its nearest corner.

Checks before writing (a failure exits 1 and leaves the old file): comfortable never exceeds short, short never exceeds
the residents counted; at least 10,000 bike lefts scored, their shares inside 0 to 1; the e-bike work counts never fall below the bike's, nor 15 minutes' below 30's; residents sum to the 2020 Census total the Daily Trips map uses; commuters sum to
commutes.json's SF-to-SF total; every tract has a bike and car minute figure in range; crime counts sum to no more
than the extract's incidents. Idempotent: no run date is written and every float is rounded.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import collections
import json
import math
import os

from lib.stable import write_json  # noqa: E402

ROOT = paths.ROOT
OUT_REL = "site/data/residents-travel.json"
STREETS = "site/data/street-roles/streets.json"
COMMUTES = "site/data/street-roles/commutes.json"
DESTS = "data/full-map/destinations.json"
BLOCKS = "data/extract/census-blocks/2020.json"
DAILY = "site/data/daily-trips.json"
FULL_MAP = "out/full-map/blocks.json"
TRACTS = "site/data/neighborhood-travel.json"
CITY_HALL = "out/neighborhood-travel/city-hall.json"
CRIMES = "data/extract/sfpd-person-crimes/incidents.json"
CRIMES_META = "data/extract/sfpd-person-crimes/meta.json"
MUNI = "site/data/muni-map.json"

ISLAND = "06075017903"   # Treasure Island
NIGHT_CSV = "data/neighborhood-city-data/neighborhoods.csv"
HOODS = "data/extract/neighborhoods/analysis-neighborhoods.geojson"
NIGHT_MIN_N = 30   # neighborhood-travel.py's rule: a neighborhood with fewer answers gets no figure
SHORT_MIN = 15
# Trips are scored on the comfort map's default time of day (lib/traffic_periods.py DEFAULT, the weekday AM peak;
# tools/travel/comfort-map.py writes its factors, comfort.load(period=)), so a trip and the map read the same traffic.
TRIP_PERIOD = "am"
WALK_FPM = 270           # lib/trip_weights.py: WALK_MAX_FT = 30 * 270
RIDE_MPH = 10            # tools/travel/access-time.py's riding speed, the Daily Trips map's
RIDE_FPM = RIDE_MPH * 5280 / 60
EBIKE_MPH = 15           # Bryan, 2026-11-30: "e-bike at average of 15mph"
EBIKE_FPM = EBIKE_MPH * 5280 / 60
VERIFY_N = 300           # commute routes rebuilt and checked per figure (verify_routes)
WORK_MIN = (15, 30)      # Bryan, 2026-11-30: work "vs. 15 minute and 30 minute using bike or e-bike"
SNAP_FT = 1500   # Parkmerced's private streets aren't in the city's centerlines, so its centre is 1,087 ft from a corner
STOP_FT = 200
LEVELS = 100      # comfort is searched in whole points of share comfortable
DETOUR_PCT = 25   # the calm metric proposal's detour cap: 25% or 1,760 ft longer than the shortest route,
DETOUR_FT = 1760  # whichever allows more (Mekuria, Furth and Nixon 2012, pp. 14-15)
# The kinds of place, in the order the page lists them. "work" is the commute, the rest the nearest place.
KINDS = [("work", "Work"), ("grocery", "Grocery store"), ("library", "Library"), ("park", "Park"),
         ("commercial", "Commercial district"), ("elementary", "Elementary school"), ("high", "High school")]
LAT0 = math.radians(37.76)
FT_PER_DEG_LAT = 364000.0


def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return json.load(f)


def fxy(lon, lat):
    """Feet east and north on a flat plane, good to a fraction of a percent across the city."""
    return (lon * math.cos(LAT0) * FT_PER_DEG_LAT, lat * FT_PER_DEG_LAT)


def node_xy(S):
    """Each corner's point, from the block lines (sfMap encodeRuns, 1e-5 degrees, offsets running across runs)."""
    B, L = S["blocks"], S["lines"]
    nn = S["nodes"]
    pts = [None] * nn
    d, k, cx, cy = L["d"], 0, 0, 0
    for i, n in enumerate(L["n"]):
        run = []
        for _ in range(n):
            cx += d[k]; cy += d[k + 1]; k += 2
            run.append((cx / 1e5, cy / 1e5))
        for node, p in ((B["a"][i], run[0]), (B["b"][i], run[-1])):
            if pts[node] is None:
                pts[node] = p
    return pts


class Net:
    """The turn-aware graph of calm-competitive.py: corners 0..nn-1 are sources only, and every other vertex is a block
    walked or ridden in one direction, arriving at its far corner. Each edge enters one block and carries that block's
    comfort share, lowered by the crossings the move through the corner makes.

    Biking (sides False): vertex nn + 2i rides block i from a to b, nn + 2i + 1 from b to a, a one-way block only in
    its direction of traffic unless the bikeway data shows a contraflow or two-way facility (wrong_way()), a through move
    (by angle, turn_moves()) across a crossing comfort.py scores takes that crossing's share (crossing_shares()), and a left
    takes its left-turn share (turn_moves(), left_turns(), lib/bike_turns.py). Right turns and U-turns cost nothing at
    the corner, and no move pays a generic cost per turn.

    Walking (sides True): vertex nn + 4i + 2d + s walks block i in direction d (0 a to b, 1 b to a) on side s (0 the
    left of a to b, 1 the right), so the graph knows which corner of an intersection the walker stands on. The legs
    at a corner are sorted by bearing, and a walker on one side of a leg stands in the wedge between it and the next
    leg that way. A move from one wedge to another crosses every leg in between, going round one way or the other,
    and we charge the way whose worst crossing is the more comfortable, since people pick the easier crosswalk
    (corner_costs()). Going straight through crosses one leg, as before. Reaching the far side of 19th Ave by turning
    onto it and off again now crosses it too. A home or place at a corner can be reached on any side of it.

    Stairways and paths aren't ridden, and neither is a block comfort.py gives no bike share."""

    def __init__(self, S, cnet, mode, sides=None):
        import numpy as np
        B = S["blocks"]
        self.nn, self.nb = S["nodes"], len(B["cnn"])
        nn, nb = self.nn, self.nb
        self.sides = (mode == "walk") if sides is None else sides
        per = 4 if self.sides else 2
        self.nv = nn + per * nb
        share = [cnet.score(i, mode) for i in range(nb)]
        self.share = share
        self.on = np.array([share[i] is not None and B["a"][i] != B["b"][i] for i in range(nb)])
        if self.sides:
            self.cost_leg = {}
            self.wedge, self.cost_at = corner_costs(S, cnet, mode, legs=self.cost_leg)
        else:
            self.wrong = wrong_way(S, cnet)
            self.turns = turn_moves(S, cnet, self.wrong)
            self.cross = crossing_shares(S, cnet, mode, self.turns)
            self.left = {key: x["share"] for key, x in left_turns(S, cnet, self.turns).items()}
        # riding a one-way against traffic (wrong_way()): those block directions aren't in the bike graph
        closed = set() if self.sides else {nn + 2 * i + (0 if q == B["b"][i] else 1) for i, q in self.wrong}

        def verts(i, p):
            """[(vertex leaving corner p along block i, side)] and [(vertex arriving at p along block i, side)]."""
            d_out = 0 if B["a"][i] == p else 1
            if self.sides:
                return ([(nn + 4 * i + 2 * d_out + sd, sd) for sd in (0, 1)],
                        [(nn + 4 * i + 2 * (1 - d_out) + sd, sd) for sd in (0, 1)])
            return [(nn + 2 * i + d_out, None)], [(nn + 2 * i + 1 - d_out, None)]

        leave = collections.defaultdict(list)
        arrive_at = collections.defaultdict(list)
        for i in range(nb):
            if self.on[i]:
                for p in (B["a"][i], B["b"][i]):
                    out, inn = verts(i, p)
                    leave[p] += [(v, i, sd) for v, sd in out if v not in closed]
                    arrive_at[p] += [(v, i, sd) for v, sd in inn if v not in closed]
        src, dst, cost, comf = [], [], [], []
        for u, outs in leave.items():
            for v, i, _sd in outs:
                src.append(u); dst.append(v); cost.append(max(1, B["ft"][i])); comf.append(share[i])
        arrive = np.full(self.nv, -1, dtype=np.int64)
        for p in sorted(arrive_at):
            for v, i, sd in arrive_at[p]:
                arrive[v] = p
                for w, k, td in leave[p]:
                    if k == i:
                        continue
                    if self.sides:
                        c = self.cost_at[p].get((self.wedge[(i, p, sd)], self.wedge[(k, p, td)]), 1.0)
                    else:
                        c = min(self.cross.get((i, p, k), 1.0), self.left.get((i, p, k), 1.0))
                    src.append(v); dst.append(w); cost.append(max(1, B["ft"][k]))
                    comf.append(min(share[k], c))
        self.src, self.dst = np.array(src), np.array(dst)
        self.cost = np.array(cost, dtype=float)
        self.comf = np.array(comf, dtype=float)
        # comfort in whole points, rounded to the nearest: a route's level is its worst edge's
        self.level = np.floor(self.comf * LEVELS + 0.5).astype(int)
        self.arrive = arrive
        # Each corner's best level among the blocks leaving or reaching it: the score of a trip that uses no block, a
        # home at the place's own corner, which still walks or rides the street it stands on. Reaching counts too,
        # since biking closes a one-way's wrong direction and a corner can have no block leaving it legally.
        self.corner_level = np.full(nn, -1)
        first = self.src < nn
        np.maximum.at(self.corner_level, self.src[first], self.level[first])
        into = arrive[self.dst] >= 0
        np.maximum.at(self.corner_level, arrive[self.dst[into]], self.level[into])
        order = np.argsort(arrive, kind="stable")
        self.order = order[arrive[order] >= 0]
        self.corners, self.starts = np.unique(arrive[self.order], return_index=True)

    def block_of(self, v):
        """(block, side) of a block-direction vertex v (side None when biking)."""
        if self.sides:
            return (v - self.nn) // 4, (v - self.nn) % 2
        return (v - self.nn) // 2, None

    def move_share(self, i, p, k, sd=None, td=None):
        """The share comfortable of the move through corner p from block i (side sd) onto block k (side td), as the
        edge into k charges it on top of k's own share: 1.0 when the move pays nothing at the corner."""
        if self.sides:
            return self.cost_at[p].get((self.wedge[(i, p, sd)], self.wedge[(k, p, td)]), 1.0)
        return min(self.cross.get((i, p, k), 1.0), self.left.get((i, p, k), 1.0))

    def elements(self, seq):
        """A route as the vertices it passes (a start corner, then block directions) turned into the blocks and corner
        moves it is scored on: [("b", block), ("m", (from block, corner, onto block, from side, onto side)), ...]. Its
        score is the lowest share among them, the same as its lowest edge."""
        out = []
        for t in range(1, len(seq)):
            k, td = self.block_of(seq[t])
            if t > 1:
                i, sd = self.block_of(seq[t - 1])
                out.append(("m", (i, int(self.arrive[seq[t - 1]]), k, sd, td)))
            out.append(("b", k))
        return out

    def element_share(self, e):
        return self.share[e[1]] if e[0] == "b" else self.move_share(*e[1])

    def graph(self, level=None, reverse=False):
        """Every edge (level None), or the edges whose comfort is at least level / LEVELS. reverse: the transpose,
        so a search from the places gives each corner's distance to them in the direction of travel."""
        import numpy as np
        from scipy.sparse import csr_matrix
        m = np.ones(len(self.src), dtype=bool) if level is None else self.level >= level
        n = self.nv
        a, b = (self.dst[m], self.src[m]) if reverse else (self.src[m], self.dst[m])
        return csr_matrix((self.cost[m], (a, b)), shape=(n, n))

    def to_corners(self, D, sources=None):
        """Distances to each corner from a forward dijkstra result (rows or one row): the nearest arriving block
        direction, 0 at a source corner itself."""
        import numpy as np
        D = np.atleast_2d(D)
        out = np.full((D.shape[0], self.nn), np.inf)
        out[:, self.corners] = np.minimum.reduceat(D[:, self.order], self.starts, axis=1)
        if sources is not None:
            for r, s in enumerate(sources):
                if np.ndim(s) == 0:
                    out[r, s] = 0.0
                else:
                    out[r, list(s)] = 0.0
        return out


def through_crossed(B, cnet, here, j, i):
    """The street groups a through move from block j onto block i at a corner crosses, by the corner's legs, not by
    street name: every other leg at the corner (here) except stairways and paths, the other carriageway of j or i on
    a divided street, and legs that carry j's or i's own name (the far carriageway or a split block of the street
    ridden), grouped by street name, an unnamed leg on its own. So a through move where the street changes name
    (Cesar Chavez into Bayshore, a T where the name changes along the top) crosses the streets beside it as a
    same-name move does."""
    skip = {j, i} | {cnet.pairs[x] for x in (j, i) if x in cnet.pairs}
    own = {B["name"][j], B["name"][i]} - {"", None}
    groups = collections.defaultdict(list)
    for k in here:
        if k in skip or cnet.walk_role[k] or B["name"][k] in own:
            continue
        groups[B["name"][k] or "#%d" % k].append(k)
    return [tuple(g) for _, g in sorted(groups.items())]


def crossing_shares(S, cnet, mode, turns=None):
    """{(arriving block, corner, leaving block): share comfortable} for every through move through a corner that
    crosses a street comfort.py scores: the lowest share over the streets crossed (through_crossed()). Biking uses it
    (walking uses corner_costs()). A move is through when turn_moves() (SFCTA BikeRouter's angle rule, computed when
    not given) classes it "T", whatever the streets' names; lefts take left_turns() and rights and U-turns cross
    nothing. A stop on every approach of the street crossed, or only paths crossed, sets no share."""
    B = S["blocks"]
    turns = turn_moves(S, cnet) if turns is None else turns
    at = collections.defaultdict(list)
    for k in range(len(B["cnn"])):
        if B["a"][k] != B["b"][k]:
            at[B["a"][k]].append(k)
            at[B["b"][k]].append(k)
    out = {}
    for (j, p, i), t in sorted(turns.items()):
        if t != "T":
            continue
        sh = [cnet.crossing(mode, j, p, g)["share"] for g in through_crossed(B, cnet, at[p], j, i)]
        sh = [x for x in sh if x is not None]
        if sh:
            out[(j, p, i)] = min(sh)
    return out


LEG_FT = 40.0   # a leg's bearing is read from the corner to the first point of its line this far away


def leg_bearings(S):
    """{(block, corner): (bearing near the corner, bearing to the block's far end)} of each block leaving each of its
    corners, radians anticlockwise from east on the flat feet plane, from the block lines (sfMap encodeRuns, as
    node_xy() decodes them). A few lines are drawn b to a, so each run is turned to start at the end nearer its a
    corner's point (the median of the line ends meeting there)."""
    B, L = S["blocks"], S["lines"]
    d, k, cx, cy = L["d"], 0, 0, 0
    runs = []
    for n in L["n"]:
        run = []
        for _ in range(n):
            cx += d[k]; cy += d[k + 1]; k += 2
            run.append(fxy(cx / 1e5, cy / 1e5))
        runs.append(run)
    ends = collections.defaultdict(list)
    for i, run in enumerate(runs):
        ends[B["a"][i]].append(run[0])
        ends[B["b"][i]].append(run[-1])
    pt = {p: (sorted(x for x, _ in v)[len(v) // 2], sorted(y for _, y in v)[len(v) // 2]) for p, v in ends.items()}
    dist = lambda u, v: math.hypot(u[0] - v[0], u[1] - v[1])  # noqa: E731
    out = {}
    for i, run in enumerate(runs):
        a, b = pt[B["a"][i]], pt[B["b"][i]]
        if dist(run[0], b) + dist(run[-1], a) < dist(run[0], a) + dist(run[-1], b):
            run = run[::-1]
        for p, pts in ((B["a"][i], run), (B["b"][i], run[::-1])):
            x0, y0 = pts[0]
            far = next(((x, y) for x, y in pts[1:] if math.hypot(x - x0, y - y0) >= LEG_FT), pts[-1])
            out[(i, p)] = (math.atan2(far[1] - y0, far[0] - x0), math.atan2(pts[-1][1] - y0, pts[-1][0] - x0))
    return out


STRAIGHT_DEG = 30.0   # a leg within this of straight across from another continues it (straight_across())


def straight_across(arm, legs, bear, p):
    """The leg at corner p that continues the arm straight across the corner, its bearing within STRAIGHT_DEG of
    opposite the arm's, or None."""
    import math
    b0 = bear[(arm[0], p)][0]
    best = None
    for k in legs:
        if k in arm:
            continue
        d = abs((bear[(k, p)][0] - b0 + math.pi) % (2 * math.pi) - math.pi)   # 0 to pi
        off = math.degrees(math.pi - d)
        if off <= STRAIGHT_DEG and (best is None or off < best[0]):
            best = (off, k)
    return best[1] if best else None


TURN_MIN_RAD = math.pi / 6      # BikeRouter is_turn(): a turn is over 30 degrees ...
TURN_RATIO = 3                  # ... and over 3 times the smallest angle out of the corner
U_MIN_RAD = 5 * math.pi / 6     # turn_dir(): over 150 degrees is a U-turn


CONTRA_RATIO = 1.5   # a one-way block whose bike facility row miles reach this many times its length has a lane both ways


def wrong_way(S, cnet):
    """{(block, corner)}: riding the block into that corner is against its one-way traffic (calm-inputs.json
    outbound_only, from DataSF 3psu-pn9h oneway: (block, corner) there means cars on the block only leave the corner).
    A one-way block keeps both directions when the bikeway data (site/data/bike-history/components.json, row miles per
    direction of travel) gives its painted, separated or path facilities CONTRA_RATIO times its length or more, which
    means a facility runs both ways: a contraflow lane or a two-way track (76 blocks on 2026-11-30, Polk, Folsom and
    Battery among them) [inference — mine: the data has no direction field]. A divided street's carriageways always
    keep their direction, since the data can put both directions' miles on one of them (comfort.py, facility)."""
    B = S["blocks"]
    bikeways = getattr(cnet, "bikeways", {}) or {}
    pairs = getattr(cnet, "pairs", {}) or {}
    out = set()
    for i, p in sorted(getattr(cnet, "outbound", ()) or ()):
        if i not in pairs:
            m = (bikeways.get(B["cnn"][i]) or {}).get("m") or {}
            fac = sum(v for k, v in m.items() if k in ("1", "4", "2b", "2c"))
            mi = B["ft"][i] / 5280.0
            if mi > 0 and fac >= CONTRA_RATIO * mi:
                continue
        out.add((i, p))
    return out


def turn_moves(S, cnet, wrong=None):
    """{(arriving block, corner, leaving block): "L", "R", "U" or "T"} for every riding move through a corner, by
    SFCTA BikeRouter's angle rule (route_model/transport_network.py, is_turn() and turn_dir(),
    https://github.com/sfcta/BikeRouter [primary — read 2026-11-30]). Each block is the straight line between its
    corners, as BikeRouter's links are (leg_bearings()' bearing to the far end). The angle of a move is the angle
    between the arriving and leaving lines; a move is a turn when that angle is over 30 degrees and the smallest angle
    from the arriving line to any block leaving the corner is under a third of it, a U-turn over 150 degrees, else
    left when the cross product is positive (anticlockwise) and right when not. A move that isn't a turn is "T".
    ONE ADDITION: BikeRouter calls nothing a turn at a corner where no block leaves within 30 degrees of straight
    ahead, so both moves out of the stem of a T read as through. Here a move over 30 degrees at such a corner is a
    turn too, where the corner has a third block so the rider has a choice (the stem of a T is where a left onto a busy
    street happens with no straight option) [inference — mine]; a bend with no other block stays through.
    Only legal moves are listed: no arrival riding a one-way against traffic and no departure doing so (wrong_way(),
    computed when not given), and the smallest angle is taken over the blocks the rider may leave on, as BikeRouter's
    directed network takes its successors. A curving block is read as its chord, corner to corner, as BikeRouter's
    links are. Stairways and paths aren't ridden, so they are left out of the angles."""
    wrong = wrong_way(S, cnet) if wrong is None else wrong
    B = S["blocks"]
    bear = leg_bearings(S)
    at = collections.defaultdict(list)
    for i in range(len(B["cnn"])):
        if B["a"][i] != B["b"][i] and not cnet.walk_role[i]:
            at[B["a"][i]].append(i)
            at[B["b"][i]].append(i)
    wrap = lambda x: (x + math.pi) % (2 * math.pi) - math.pi   # noqa: E731
    out = {}
    for p in sorted(at):
        legs = at[p]
        far = lambda k: B["b"][k] if B["a"][k] == p else B["a"][k]   # noqa: E731
        outs = [k for k in legs if (k, far(k)) not in wrong]
        for j in legs:
            if (j, p) in wrong:
                continue
            e1 = bear[(j, p)][1] + math.pi            # the arriving line's direction, toward p
            ang = {k: wrap(bear[(k, p)][1] - e1) for k in outs + [j]}
            smallest = min(abs(a) for a in ang.values())
            for k in outs:
                if k == j:
                    continue
                a = abs(ang[k])
                turn = a > TURN_MIN_RAD and (smallest < a / TURN_RATIO or (smallest > TURN_MIN_RAD and len(legs) >= 3))
                out[(j, p, k)] = "T" if not turn else "U" if a > U_MIN_RAD else "L" if ang[k] > 0 else "R"
    return out


def left_turns(S, cnet, turns=None):
    """{(arriving block, corner, leaving block): ComfortNetwork.left_turn() (lib/bike_turns.py)} for every legal left a
    rider can make (turn_moves()), each with its share comfortable and every input. U-turns aren't scored: most are
    between a divided street's two carriageways, where the rider crosses the median opening and not oncoming lanes."""
    B = S["blocks"]
    turns = turns if turns is not None else turn_moves(S, cnet)
    at = collections.defaultdict(list)
    for i in range(len(B["cnn"])):
        if B["a"][i] != B["b"][i]:
            at[B["a"][i]].append(i)
            at[B["b"][i]].append(i)
    out = {}
    for (j, p, k), t in sorted(turns.items()):
        if t == "L":
            out[(j, p, k)] = cnet.left_turn(j, p, k, at[p])
    return out


def corner_costs(S, cnet, mode, detail=None, legs=None):
    """(wedge, cost_at) for the sided walking graph (Net). wedge {(block, corner, side): wedge index}: side 0 is the
    left of the block's a to b direction. cost_at {corner: {(from wedge, to wedge): share}}: the share comfortable of
    the move between two wedges, the better of the two ways round, each scored by its worst leg crossed. A leg's share
    is comfort.py's crossing of its arm (a divided street's two carriageways together) at that corner, read with the
    rest of the street's legs there when the arm alone shows no share. A street every one of whose approaches stops gets
    comfort.py's FHWA Ped ISI share. No share (an arm whose traffic only leaves the corner, read with its street and
    still unscored, or only a path crossed) counts as 1. A
    street with no traffic figure is scored on its class's volume (comfort.py crossed_volume()). detail: a dict that, if given, gets {corner: {leg: (share or None,
    control, charged)}}, charged meaning the leg sets the cost of at least one move (tools/travel/comfort-map.py
    reads it; the costs are the same either way). legs: a dict that, if given, gets {corner: {(from wedge, to wedge):
    the leg whose crossing sets the move's share}} (tools/street-roles/street-roles.py keys a move on it)."""
    import calm
    B = S["blocks"]
    bear = leg_bearings(S)
    at = collections.defaultdict(list)
    for i in range(len(B["cnn"])):
        if B["a"][i] != B["b"][i]:
            at[B["a"][i]].append(i)
            at[B["b"][i]].append(i)
    wedge, cost_at = {}, {}
    for p in sorted(at):
        # near-equal bearings (within about half a degree) are ordered by the bearing to the far end
        legs_ = sorted(at[p], key=lambda i: (round(bear[(i, p)][0], 2), bear[(i, p)][1], i))
        m = len(legs_)
        pos = {i: t for t, i in enumerate(legs_)}
        leg_share = {}
        for arm in calm.street_arms(legs_, cnet.pairs):
            name = B["name"][arm[0]]
            others = [k for k in legs_ if k not in arm and B["name"][k] != name] or [k for k in legs_ if k not in arm]
            j = max(others, key=lambda k: (cnet.mot(k), -k)) if others else arm[0]
            sh, ctl = None, "path"
            if others:
                c = cnet.crossing(mode, j, p, tuple(arm))
                sh, ctl = c["share"], c["control"]
                street = tuple(k for k in legs_ if B["name"][k] == name)
                # One leg alone can read as stopped (a one-way street's outbound leg, or one arm of a street whose
                # other arm doesn't stop) or as having no traffic figure when its street has one at this corner:
                # score it with the whole street's legs, so the easier way round can't pick a leg that only looks
                # free. A stop share on one arm is not taken as it stands either, since traffic from an unstopped
                # arm of the same street drives through that crosswalk (Fable review, 2026-12-01: Mission at Annie,
                # 7th at Berry); the street read decides.
                reread = c["control"] == "stop" or (sh is None and c["control"] == "none")
                if reread and set(street) != set(arm):
                    c = cnet.crossing(mode, j, p, street)
                    sh, ctl = c["share"], c["control"]
                    reread = c["control"] == "stop" or (sh is None and c["control"] == "none")
                # A street that changes name at the corner has no same-name leg to read with: take the leg straight
                # across from the arm instead (Fable review, 2026-11-30: Cesar Chavez, Richardson).
                if reread:
                    k2 = straight_across(arm, legs_, bear, p)
                    if k2 is not None and B["name"][k2] != name:
                        c2 = cnet.crossing(mode, j, p, tuple(arm) + (k2,))
                        if c2["share"] is not None or sh is None:
                            sh, ctl = c2["share"], c2["control"]
            for k in arm:
                leg_share[k] = 1.0 if sh is None else sh
                if detail is not None:
                    detail.setdefault(p, {})[k] = [sh, ctl, False]
        for i in legs_:
            ccw, cw = pos[i], (pos[i] - 1) % m
            left_ccw = B["a"][i] == p   # leaving along a to b, its left is the anticlockwise side
            wedge[(i, p, 0)] = ccw if left_ccw else cw
            wedge[(i, p, 1)] = cw if left_ccw else ccw
        costs = {}
        for x in range(m):
            for y in range(m):
                if x == y:
                    continue
                way_a = min([leg_share[legs_[(x + t) % m]] for t in range(1, (y - x) % m + 1)], default=1.0)
                way_b = min([leg_share[legs_[(x - t) % m]] for t in range(0, (x - y) % m)], default=1.0)
                c = max(way_a, way_b)
                if c < 1.0:
                    costs[(x, y)] = c
                    if legs is not None:
                        way = [legs_[(x + t) % m] for t in range(1, (y - x) % m + 1)] if way_a >= way_b else \
                            [legs_[(x - t) % m] for t in range(0, (x - y) % m)]
                        legs.setdefault(p, {})[(x, y)] = next(k for k in way if leg_share[k] == c)
                    if detail is not None:
                        way = [legs_[(x + t) % m] for t in range(1, (y - x) % m + 1)] if way_a >= way_b else \
                            [legs_[(x - t) % m] for t in range(0, (x - y) % m)]
                        for k in way:
                            if leg_share[k] == c:
                                detail[p][k][2] = True
        cost_at[p] = costs
    return wedge, cost_at


def detour_cap(d):
    """The longest route the comfort score may take for a trip whose shortest route is d feet: 25% longer or
    DETOUR_FT longer, whichever allows more (the calm metric proposal's cap, Mekuria, Furth and Nixon 2012)."""
    import numpy as np
    return np.maximum(d * (1 + DETOUR_PCT / 100.0), d + DETOUR_FT)


def nearest_any(G, net, sources, limit, level=None, pred=False):
    """Each corner's distance to the nearest of `sources` in the direction of travel, sources {corner: feet from the
    corner to the place}. G is a reversed graph: one search from a virtual vertex joined to every block direction
    arriving at a source corner, at that corner's snap gap, so a trip ends with the gap walked to the place. pred:
    also return each vertex's next vertex toward the place (the virtual vertex is G.shape[0]) and, per corner, whether
    its distance is its own snap gap with no block used."""
    import numpy as np
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import dijkstra
    n = G.shape[0]
    A = G.tocoo()
    gap = np.full(net.nn, np.inf)
    for c, g in sources.items():
        gap[c] = max(g, 1e-9)
    ends = np.nonzero((net.arrive >= 0) & np.isfinite(gap[np.maximum(net.arrive, 0)]))[0]
    w = gap[net.arrive[ends]]
    H = coo_matrix((np.concatenate([A.data, w]), (np.concatenate([A.row, [n] * len(ends)]), np.concatenate([A.col, ends]))),
                   shape=(n + 1, n + 1)).tocsr()
    if pred:
        d, pr = dijkstra(H, directed=True, indices=n, limit=limit, return_predecessors=True)
        d = d[:n]
    else:
        d = dijkstra(H, directed=True, indices=n, limit=limit)[:n]
    out = d[:net.nn].copy()   # in the transpose, a corner is reached from the blocks leaving it
    # a home at the place's own corner, when a block there is at the level searched
    at = gap if level is None else np.where(net.corner_level >= level, gap, np.inf)
    own = at <= out
    np.minimum(out, at, out=out)
    return (out, pr, own) if pred else out


def route_from(pr, own, c, n):
    """The route a nearest_any(pred=True) search found from corner c: ("own", c) for a trip at the place's own
    corner, else ("seq", [c, first block direction, ..., last block direction])."""
    if own[c]:
        return ("own", int(c))
    seq, x = [int(c)], int(c)
    while True:
        y = int(pr[x])
        if y == n or y < 0:
            break
        seq.append(y)
        x = y
    return ("seq", seq)


def comfort_access(S, cnet, homes, hgap, pop, dest_nodes, commute, mode, limit, net=None, sides=None, detail=None,
                   routes=None):
    """{kind: [residents with a trip of `limit` feet or less on any street, expected residents comfortable making
    it]} for one mode. A trip's comfort is the best worst-edge share over routes within both `limit` and the detour
    cap of its shortest route, found by searching the graph of edges at or above each comfort level in turn. net: a
    Net built already (sides is then unused). sides: Net's, None for the mode's default. detail: a dict that, if given, gets {kind: (short mask, comfort per trip,
    weights)} for comparing runs. routes: a dict that, if given, gets {kind: {home index: route_from()}}, each short
    trip's route at its level. commute None: no "work" figure."""
    import numpy as np
    from scipy.sparse.csgraph import dijkstra
    net = net or Net(S, cnet, mode, sides)
    levels = sorted(set(net.level.tolist()), reverse=True)
    ok_home = homes >= 0
    out = {}
    for kind, nodes in dest_nodes.items():
        dist = lambda G, lv=None: nearest_any(G, net, nodes, limit, lv)[np.where(ok_home, homes, 0)] + hgap   # noqa: E731
        D = np.where(ok_home, dist(net.graph(reverse=True)), np.inf)
        short = D <= limit
        room = np.minimum(limit, detour_cap(D))
        best = np.zeros(len(homes))
        todo = short.copy()
        if routes is not None:
            routes[kind] = {}
        for lv in levels:
            if not todo.any():
                break
            if routes is None:
                got = todo & (dist(net.graph(lv, reverse=True), lv) <= room + 1e-6)
            else:
                G = net.graph(lv, reverse=True)
                dl, pr, own = nearest_any(G, net, nodes, limit, lv, pred=True)
                got = todo & (np.where(ok_home, dl[np.where(ok_home, homes, 0)] + hgap, np.inf) <= room + 1e-6)
                for h in np.nonzero(got)[0]:
                    routes[kind][int(h)] = route_from(pr, own, homes[h], G.shape[0])
            best[got] = lv / LEVELS
            todo &= ~got
        assert not todo.any(), "%s %s: a short trip found no route at the lowest level" % (mode, kind)
        out[kind] = [float(pop[short].sum()), float((pop * best)[short].sum())]
        if detail is not None:
            detail[kind] = (short, best, pop)
    if commute is not None:
        out["work"] = commute_access(net, commute, limit, "%s work" % mode, detail)
    return out


def commute_access(net, commute, limit, what, detail=None):
    """[commuters whose actual work corner is within `limit` feet on any street, expected commuters comfortable making
    it]: each home block group's work block groups, corner to corner, scored as comfort_access scores a trip. Asserts
    every comfortable route found is within both `limit` and the detour cap of its shortest route. detail: as
    comfort_access's, under "work"."""
    import numpy as np
    from scipy.sparse.csgraph import dijkstra
    levels = sorted(set(net.level.tolist()), reverse=True)
    hn, wn, pairs = commute
    origins = sorted({hn[o] for o in range(len(hn)) if hn[o] is not None and pairs[o]})
    row = {c: r for r, c in enumerate(origins)}
    trips = [(row[hn[o]], wn[wbg], n) for o in range(len(hn)) if hn[o] is not None and hn[o] in row
             for wbg, n, _ft in pairs[o] if wn[wbg] is not None]
    tr, tw, tn = (np.array(x) for x in zip(*trips))

    home_corner = np.array(origins)[tr]

    def corner_dist(G, lv=None):
        out = np.empty(len(trips))
        for s in range(0, len(origins), 64):
            chunk = origins[s:s + 64]
            Dc = net.to_corners(dijkstra(G, directed=True, indices=chunk, limit=limit))
            m = (tr >= s) & (tr < s + 64)
            out[m] = Dc[tr[m] - s, tw[m]]
        # home and work at one corner: no block used, scored as the best block leaving it
        same = (home_corner == tw) & (lv is None or net.corner_level[home_corner] >= lv)
        out[same] = 0.0
        return out
    D = corner_dist(net.graph())
    short = D <= limit
    room = np.minimum(limit, detour_cap(D))
    best = np.zeros(len(trips))
    blev = np.full(len(trips), -1)
    todo = short.copy()
    for lv in levels:
        if not todo.any():
            break
        got = todo & (corner_dist(net.graph(lv), lv) <= room + 1e-6)
        best[got] = lv / LEVELS
        blev[got] = lv
        todo &= ~got
    assert not todo.any(), "%s: a short trip found no route at the lowest level" % what
    verify_routes(net, levels, np.array(origins), tr, tw, short, D, room, blev, what)
    if detail is not None:
        detail["work"] = (short, best, tn)
    return [float(tn[short].sum()), float((tn * best)[short].sum())]


def verify_routes(net, levels, origins, tr, tw, short, D, room, blev, what, n=VERIFY_N):
    """An independent check of the level search on n trips (a fixed spread, so the run stays idempotent): rebuild
    each trip's route at its winning level from dijkstra's predecessors, sum its blocks' feet and take its lowest edge
    level, and assert the route is within the time and the detour cap of the shortest route, its lowest edge is the
    trip's level, and no route at the next level up fits. Trips at one corner use no block and are skipped."""
    import numpy as np
    from scipy.sparse.csgraph import dijkstra
    lev_of = {(int(a), int(b)): int(lv) for a, b, lv in zip(net.src, net.dst, net.level)}
    cost_of = {(int(a), int(b)): float(c) for a, b, c in zip(net.src, net.dst, net.cost)}
    up = {lv: h for lv, h in zip(levels[1:], levels)}   # each level's next level up
    idx = [i for i in np.nonzero(short & (origins[tr] != tw))[0]]
    idx = idx[::max(1, len(idx) // n)][:n]
    ends = collections.defaultdict(list)
    for v in np.nonzero(net.arrive >= 0)[0]:
        ends[int(net.arrive[v])].append(int(v))
    for i in idx:
        o, w, lv = int(origins[tr[i]]), int(tw[i]), int(blev[i])
        dist, pred = dijkstra(net.graph(lv), directed=True, indices=o, return_predecessors=True)
        v = min(ends[w], key=lambda x: dist[x])
        ft, low, x = 0.0, 10 ** 9, v
        while x != o:
            p = int(pred[x])
            ft += cost_of[(p, x)]; low = min(low, lev_of[(p, x)]); x = p
        assert abs(ft - dist[v]) < 1e-6 and ft <= room[i] + 1e-6 and room[i] <= detour_cap(D[i]) + 1e-6, \
            "%s: trip %d route %.0f ft over its room %.0f" % (what, i, ft, room[i])
        assert low == lv, "%s: trip %d route's lowest level %d, not its %d" % (what, i, low, lv)
        if lv in up:
            d2 = dijkstra(net.graph(up[lv]), directed=True, indices=o, limit=room[i] + 1)
            assert min(d2[x] for x in ends[w]) > room[i] + 1e-6, "%s: trip %d fits a level higher" % (what, i)
    print(what, "verified %d routes: within time and detour cap, lowest edge at the trip's level" % len(idx), file=sys.stderr)


def turn_summary(net):
    """{"moves": {kind: count}, "lefts": scored lefts, "left_share": [10th, 25th, 50th, 75th, 90th
    percentile share]} over the bike Net's legal riding moves between ridden blocks (U-turns counted, not scored)."""
    on = set(int(i) for i in net.on.nonzero()[0])
    kinds = collections.Counter(t for (j, p, k), t in net.turns.items() if j in on and k in on)
    sh = sorted(v for (j, p, k), v in net.left.items() if j in on and k in on)
    q = lambda f: round(sh[min(len(sh) - 1, int(f * len(sh)))], 3) if sh else None   # noqa: E731
    return {"moves": dict(sorted(kinds.items())), "lefts": len(sh), "left_share": [q(f) for f in (0.1, 0.25, 0.5, 0.75, 0.9)]}


def tract_centres(geoids, blocks):
    acc = collections.defaultdict(lambda: [0.0, 0.0, 0.0])
    for r in blocks:
        if r["pop"]:
            a = acc[r["geoid"][:11]]
            a[0] += r["pop"]; a[1] += r["pop"] * r["lon"]; a[2] += r["pop"] * r["lat"]
    return [(acc[g][1] / acc[g][0], acc[g][2] / acc[g][0]) if acc[g][0] else None for g in geoids]


def night_areas():
    """The City Survey's own geography for feeling unsafe at night: Analysis Neighborhoods, each with its share,
    margin and answers (data/neighborhood-city-data/neighborhoods.csv, tools/travel/neighborhood-city-data.py), and
    its outline, simplified 30 ft with shared edges kept, encoded as sfMap's encodeRuns with rings per polygon."""
    import csv
    import geopandas as gpd
    import numpy as np
    import shapely
    rows = {r["neighborhood"]: r for r in csv.DictReader(open(os.path.join(ROOT, NIGHT_CSV), encoding="utf-8"))}
    g = gpd.read_file(os.path.join(ROOT, HOODS)).sort_values("nhood").reset_index(drop=True)
    geoms = gpd.GeoSeries(shapely.coverage_simplify(np.array(g.to_crs(2227).geometry.values), 30.0), crs=2227).to_crs(4326)
    n, d, shp, names, val, moe, ans = [], [], [], [], [], [], []
    cx = cy = 0
    for name, gm in zip(g.nhood, geoms):
        r = rows.get(name, {})
        num = lambda k: float(r[k]) if r.get(k) not in (None, "") else None   # noqa: E731
        ok = (num("night_n") or 0) >= NIGHT_MIN_N
        names.append(name); val.append(num("night") if ok else None); moe.append(num("night_moe") if ok else None)
        ans.append(int(num("night_n")) if num("night_n") is not None else 0)
        polys = list(gm.geoms) if gm.geom_type == "MultiPolygon" else [gm]
        shp.append([1 + len(p.interiors) for p in polys])
        for p in polys:
            for ring in [p.exterior] + list(p.interiors):
                pts = [(int(round(x * 1e5)), int(round(y * 1e5))) for x, y in ring.coords]
                n.append(len(pts))
                for x, y in pts:
                    d += [x - cx, y - cy]
                    cx, cy = x, y
    return {"name": names, "night": val, "moe": moe, "answers": ans, "min_answers": NIGHT_MIN_N,
            "city": float(rows["San Francisco"]["night"]), "outline": {"n": n, "d": d, "shape": shp}}


def muni_bands():
    """Each Daily Trips block's band for the most frequent single route at a stop within a quarter mile on foot,
    7 to 9 AM (out/full-map/blocks.json headway_min.am[0], busiest_route): 0 every 5 minutes or better, 1 every 6
    to 10, 2 every 11 to 15, 3 less often or no stop. In site/data/daily-trips.json's block order, so the page draws
    them on the outlines /daily-trips/blocks.json serves."""
    fm = read(FULL_MAP)
    hw = {r[0]: r[3]["am"][0] for r in fm["blocks"]}
    dt = read(DAILY)
    band = []
    for g in dt["geoid"]:
        h = hw.get(g)
        band.append(3 if h is None else 0 if h <= 5 else 1 if h <= 10 else 2 if h <= 15 else 3)
    counts = [0, 0, 0, 0]
    for b, p in zip(band, dt["pop"]):
        counts[b] += p
    return {"band": band, "residents": counts, "missing": sum(1 for g in dt["geoid"] if g not in hw)}


def walk_coverage(cnet):
    """{input: [blocks, street miles]} over the walked street blocks (stairways and paths left out) for each walking
    input the data gave, plus the totals, the blocks with a median or a tree, and the parking occupancy used."""
    acc = collections.defaultdict(lambda: [0, 0.0])
    for i in range(cnet.n):
        if cnet.walk_role[i]:
            continue
        mi = cnet.B["ft"][i] / 5280.0
        inp = cnet.ped_inputs(i)
        keys = ["all"] + inp.get("src", []) + [k for k in ("median", "tree") if inp.get(k)]
        keys += ["sidewalk_class_median"] if inp.get("sidewalk_from") == "class median" else []
        keys += ["parking_lane"] if inp.get("park_lane_m") else []
        keys += ["divided"] if i in cnet.pairs else []
        for k in keys:
            acc[k][0] += 1
            acc[k][1] += mi
    out = {k: [n, round(m, 1)] for k, (n, m) in sorted(acc.items())}
    W = read("data/extract/walk-inputs/blocks.json")
    return {"blocks": out, "occupancy": cnet.occupancy, "read": W["read"]}


def trip_set(S, types=None, edge=False, cnet=None):
    """The comfort score's trips (module docstring, COMFORT): {"pop": residents per populated 2020 block, "homes":
    {mode: (corner or -1, gap ft)}, "places": {kind: {mode: {corner: gap ft}}} for every kind but work, from
    destinations.json's points, or from `types` (its "types" with some kinds cut, as tools/travel/convenience-map.py
    dest_types() cuts schools to SFUSD's own, so its walk, bike and car trips go to the same places), "snap":
    snap(lonlat, mode), "esnap": esnap(lonlat, mode, leaving), "pts": node_xy(S), "usable": {mode: corners}, "recs": the
    populated blocks}. The Street Roles Map (tools/street-roles/street-roles.py comfort) scores the same trips.

    edge=True joins each home and place to the network on its nearest block rather than at its nearest corner
    (edge_snapper()): "homes" then holds two columns, (corners, gaps) each of shape (blocks, 2), one per end of the
    home's block, and "places" both ends of each place's block. cnet gives the one-way blocks a bike may not ride the
    wrong way (wrong_way()). esnap() answers per point either way: [(corner, gap ft), ...]."""
    import numpy as np
    from scipy.spatial import cKDTree
    pts = node_xy(S)
    B = S["blocks"]
    walk_role = S["roles"].index("walk")
    # The corners each mode can start from: an end of a block it may use (stairways and paths aren't ridden).
    usable = {m: sorted({B[e][i] for i in range(len(B["cnn"])) for e in ("a", "b")
                         if not (m == "bike" and B["role"][i] == walk_role)}) for m in ("walk", "bike")}
    trees = {m: (cKDTree(np.array([fxy(*pts[i]) for i in usable[m]])), np.array(usable[m])) for m in usable}

    def snap(lonlat, mode="walk"):
        tree, has = trees[mode]
        d, i = tree.query(np.array([fxy(lo, la) for lo, la in lonlat]))
        return np.where(d <= SNAP_FT, has[i], -1), d

    eds = edge_snapper(S, cnet) if edge else None

    def ends(lonlat, mode="walk", leaving=False):
        """(corners, gaps), each (points, 2): the network ends a point joins, -1 at inf where there's none."""
        if eds is not None:
            return eds(lonlat, mode, leaving)
        c, g = snap(lonlat, mode)
        return np.column_stack([c, np.full(len(c), -1)]), np.column_stack([g, np.full(len(c), np.inf)])

    def esnap(lonlat, mode="walk", leaving=False):
        c, g = ends(lonlat, mode, leaving)
        return [[(int(a), float(b)) for a, b in zip(cr, gr) if a >= 0] for cr, gr in zip(c, g)]

    # residents
    recs = [r for r in read(BLOCKS)["records"] if r["pop"]]
    pop = np.array([r["pop"] for r in recs], dtype=float)
    homes = {m: (ends([(r["lon"], r["lat"]) for r in recs], m, True) if edge else
                 snap([(r["lon"], r["lat"]) for r in recs], m)) for m in ("walk", "bike")}
    # places
    dests = read(DESTS)["types"] if types is None else types
    dest_nodes = {}
    for kind, _label in KINDS:
        if kind == "work":
            continue
        dest_nodes[kind] = {}
        for m in ("walk", "bike"):
            nodes, gaps = ends([(x, y) for x, y, _f in dests[kind]["points"]], m)
            best = {}
            for nd, g in zip(nodes.ravel().tolist(), gaps.ravel().tolist()):
                if nd >= 0 and g < best.get(nd, float("inf")):
                    best[nd] = g
            dest_nodes[kind][m] = best
    return {"pop": pop, "homes": homes, "places": dest_nodes, "snap": snap, "esnap": esnap, "pts": pts, "usable": usable,
            "recs": recs}


EDGE_K = 24   # nearest block pieces (by midpoint) edge_snapper() tries for each point


def edge_snapper(S, cnet=None):
    """f(lonlat, mode, leaving) -> (corners, gaps), each (points, 2): each point joins its nearest block the mode may use
    (any block walking; riding, no stairway or path) at the nearest point on the block's line, then goes along the block
    to either end, the gap being the straight feet to the block plus the feet along it (each block's line scaled to its
    streets.json length). That is how a routing service starts a trip on the street in front of the address: the
    nearest corner instead sent a short trip round the corner and back (the A8 routing trace in sf-works,
    research/notes/street-safety-2026-11/2026-12-05-routing-bug-trace.md). Riding, an end the bike would reach against a
    one-way block's traffic (wrong_way(), from cnet) is -1 at inf: leaving=True for a home (the ride runs from the point
    to the corner), False for a place (from the corner to the point). A point over SNAP_FT from every block joins
    nothing. A home and a place on the same block still meet at one of its ends."""
    import numpy as np
    from scipy.spatial import cKDTree
    B, L = S["blocks"], S["lines"]
    walk_role = S["roles"].index("walk")
    wrong = wrong_way(S, cnet) if cnet is not None else set()
    seg = []   # (block, x0, y0, x1, y1, feet along the line to x0, line length)
    d, k, cx, cy = L["d"], 0, 0, 0
    for i, n in enumerate(L["n"]):
        run = []
        for _ in range(n):
            cx += d[k]; cy += d[k + 1]; k += 2
            run.append(fxy(cx / 1e5, cy / 1e5))
        if B["a"][i] == B["b"][i]:
            continue
        acc, parts = 0.0, []
        for (x0, y0), (x1, y1) in zip(run, run[1:]):
            parts.append((i, x0, y0, x1, y1, acc))
            acc += math.hypot(x1 - x0, y1 - y0)
        seg += [p + (acc,) for p in parts]
    A = np.array([p[1:] for p in seg], dtype=float)
    blk = np.array([p[0] for p in seg])
    out = {}
    for m in ("walk", "bike"):
        ok = np.ones(len(seg), dtype=bool) if m == "walk" else np.array([B["role"][i] != walk_role for i in blk])
        idx = np.nonzero(ok)[0]
        out[m] = (idx, cKDTree((A[idx, 0:2] + A[idx, 2:4]) / 2))

    def f(lonlat, mode="walk", leaving=False):
        idx, tree = out[mode]
        P = np.array([fxy(lo, la) for lo, la in lonlat], dtype=float).reshape(-1, 2)
        kk = min(EDGE_K, len(idx))
        _dd, cand = tree.query(P, k=kk)
        cand = idx[np.asarray(cand).reshape(len(P), kk)]
        a, b = A[cand, 0:2], A[cand, 2:4]
        ab = b - a
        l2 = (ab ** 2).sum(axis=2)
        t = np.where(l2 > 0, ((P[:, None, :] - a) * ab).sum(axis=2) / np.where(l2 > 0, l2, 1), 0.0).clip(0, 1)
        off = np.hypot(*(P[:, None, :] - (a + t[..., None] * ab)).transpose(2, 0, 1))
        j = off.argmin(axis=1)
        r = np.arange(len(P))
        c = cand[r, j]
        i = blk[c]
        along = A[c, 4] + t[r, j] * np.sqrt(l2[r, j])
        frac = np.where(A[c, 5] > 0, along / np.where(A[c, 5] > 0, A[c, 5], 1), 0.0)
        ft = np.array([max(1, B["ft"][x]) for x in i], dtype=float)
        o = off[r, j]
        ca = np.array([B["a"][x] for x in i])
        cb = np.array([B["b"][x] for x in i])
        ga, gb = o + frac * ft, o + (1 - frac) * ft
        if mode == "bike" and wrong:
            # a home rides to corner q along block i only if riding i into q is legal; a place is reached from corner
            # q along i toward its other end, legal only if riding i into that other end is
            ra = np.array([((x, a_) if leaving else (x, b_)) in wrong for x, a_, b_ in zip(i, ca, cb)], dtype=bool)
            rb = np.array([((x, b_) if leaving else (x, a_)) in wrong for x, a_, b_ in zip(i, ca, cb)], dtype=bool)
            ga, gb = np.where(ra, np.inf, ga), np.where(rb, np.inf, gb)
        far = o > SNAP_FT
        corners = np.column_stack([np.where(far | ~np.isfinite(ga), -1, ca), np.where(far | ~np.isfinite(gb), -1, cb)])
        gaps = np.column_stack([np.where(corners[:, 0] >= 0, ga, np.inf), np.where(corners[:, 1] >= 0, gb, np.inf)])
        return corners, gaps
    return f


def build():
    import numpy as np
    from scipy.spatial import cKDTree
    from scipy.sparse.csgraph import dijkstra
    S = read(STREETS)
    sys.path.insert(0, os.path.join(ROOT, "lib"))
    import comfort
    cnet = comfort.load(period=TRIP_PERIOD)
    # comfort.py reads the same streets.json, so its block indexes are this file's
    if cnet.B["cnn"] != S["blocks"]["cnn"]:
        sys.exit("lib/comfort.py's blocks differ from %s" % STREETS)
    T = trip_set(S)
    pop, homes, dest_nodes, snap, pts, usable = T["pop"], T["homes"], T["places"], T["snap"], T["pts"], T["usable"]
    daily = read(DAILY)
    C = read(COMMUTES)
    commute = (C["home"], C["work"], C["pairs"])
    sf_jobs = C["lodes"]["sf_to_sf_jobs"]
    comf = {}
    nets = {m: Net(S, cnet, m) for m in ("walk", "bike")}
    bike_turns = turn_summary(nets["bike"])
    for mode, fpm in (("walk", WALK_FPM), ("bike", RIDE_FPM)):
        limit = SHORT_MIN * fpm
        comf[mode] = comfort_access(S, cnet, homes[mode][0], homes[mode][1], pop,
                                    {k: v[mode] for k, v in dest_nodes.items()}, commute, mode, limit, nets[mode])
        print(mode, {k: [round(x) for x in v] for k, v in comf[mode].items()}, file=sys.stderr)
    # The commute by bike and e-bike at 15 and 30 minutes: {"bike"|"ebike": {"15"|"30": [short, comfortable]}}
    bike = nets["bike"]
    work_bike = {key: {str(m): commute_access(bike, commute, m * fpm, "%s %d min work" % (key, m)) for m in WORK_MIN}
                 for key, fpm in (("bike", RIDE_FPM), ("ebike", EBIKE_FPM))}
    print("work_bike", work_bike, file=sys.stderr)

    # City Hall by bike and by car, from each tract's resident-weighted centre
    T = read(TRACTS)
    geoids = T["geoid"]
    centres = tract_centres(geoids, read(BLOCKS)["records"])
    ch = read(CITY_HALL)["parameters"]["destination"]
    G = bike.graph()
    ch_node, ch_gap = snap([ch], "bike")
    d = bike.to_corners(dijkstra(G, directed=True, indices=[int(ch_node[0])]), [int(ch_node[0])])[0]
    cn, cd = snap([c for c in centres], "bike")
    # Riding time only: the snap gaps at both ends are ridden too, with no time to lock up.
    bike_min = [round(float((d[n] + g + ch_gap[0]) / RIDE_FPM), 1) if n >= 0 and np.isfinite(d[n]) else None
                for n, g in zip(cn, cd)]
    FM = paths.load("full-map.py", "full_map")
    FM.load_models()
    DG = FM.drive_graph()
    car = FM.car_times(DG, np.array([FM.xy(*c) for c in centres]), np.array([FM.xy(*ch)]))
    car_min = [round(float(x), 1) if np.isfinite(x) else None for x in car]

    # Crime at frequent Muni stops
    meta = read(CRIMES_META)
    rows = read(CRIMES)
    cx = np.array([fxy(r[2], r[3]) for r in rows])
    ctree = cKDTree(cx)
    stops = read(MUNI)["stops"]
    sxy = np.array([fxy(s["lon"], s["lat"]) for s in stops])
    at_stop = [len(ix) for ix in ctree.query_ball_point(sxy, STOP_FT)]
    near_any = set()
    for ix in ctree.query_ball_point(sxy, STOP_FT):
        near_any.update(ix)
    # Corners with and without a frequent stop within STOP_FT, and the reports within STOP_FT of each.
    corner_xy = np.array([fxy(*pts[i]) for i in usable["walk"]])
    stree = cKDTree(sxy)
    sd, _si = stree.query(corner_xy)
    # Each report at its one nearest corner (within STOP_FT), so no report counts twice.
    ktree = cKDTree(corner_xy)
    kd, ki = ktree.query(cx)
    per_corner = np.bincount(ki[kd <= STOP_FT], minlength=len(corner_xy))
    with_stop = sd <= STOP_FT
    out = {
        "about": __doc__.split("\n")[0],
        "params": {"short_min": SHORT_MIN, "walk_fpm": WALK_FPM, "ride_mph": RIDE_MPH, "ebike_mph": EBIKE_MPH,
                   "work_min": list(WORK_MIN), "snap_ft": SNAP_FT,
                   "detour_pct": DETOUR_PCT, "detour_ft": DETOUR_FT, "stop_ft": STOP_FT},
        "kinds": KINDS,
        "residents": int(pop.sum()),
        "residents_unsnapped": {m: int(pop[homes[m][0] < 0].sum()) for m in homes},
        "census_residents": daily["residents"],
        "commuters": int(sum(n for ps in C["pairs"] for _w, n, _f in ps)),
        "sf_to_sf_jobs": sf_jobs,
        "dest_nodes": {k: {m: len(x) for m, x in v.items()} for k, v in dest_nodes.items()},
        "comfort": {m: {k: [round(x) for x in v] for k, v in comf[m].items()} for m in comf},
        "work_bike": {key: {m: [round(x) for x in v] for m, v in w.items()} for key, w in work_bike.items()},
        # comfort.py reads the Street Roles Map's inputs, so their read date is the calm test's
        "comfort_basis": {"data_read": read("site/data/street-roles/calm.json")["data_read"],
                          "emc_share": comfort.EMC_SHARE},
        "walk_inputs": walk_coverage(cnet),
        "bike_turns": bike_turns,
        "night": night_areas(),
        "muni": muni_bands(),
        "city_hall": {"geoid": geoids, "bike": bike_min, "car": car_min, "point": ch},
        "crime": {
            "from": meta["from"], "to": meta["to"], "read": meta["fetched_on"], "incidents": len(rows),
            "categories": meta["categories"],
            "stops": [[round(s["lon"], 5), round(s["lat"], 5), at_stop[i], s["name"]] for i, s in enumerate(stops)],
            "at_any_stop": len(near_any),
            "corners_with_stop": int(with_stop.sum()), "corners_without": int((~with_stop).sum()),
            "per_corner_with_stop": round(float(per_corner[with_stop].mean()), 2),
            "per_corner_without": round(float(per_corner[~with_stop].mean()), 2),
        },
    }
    return out


def checks(d):
    bad = []
    R = d["residents"]
    if abs(R - d["census_residents"]) > 0:
        bad.append("residents %d != Daily Trips' %d" % (R, d["census_residents"]))
    if not 0.95 * d["sf_to_sf_jobs"] <= d["commuters"] <= d["sf_to_sf_jobs"]:
        bad.append("placed commuters %d not within 5%% under LODES' %d" % (d["commuters"], d["sf_to_sf_jobs"]))
    for m, kinds in d["comfort"].items():
        for k, (short, comfortable) in kinds.items():
            cap = d["sf_to_sf_jobs"] if k == "work" else R
            if not (0 < comfortable <= short <= cap):
                bad.append("%s %s: not 0 < comfortable %s <= short %s <= %s" % (m, k, comfortable, short, cap))
            # the lowest edge share bounds any trip's comfort from below: walking blocks sit near 76% or more,
            # but an uncontrolled crossing can fall close to 0, so only the order is fixed
        if set(kinds) != {k for k, _ in KINDS}:
            bad.append("%s: kinds %s" % (m, sorted(kinds)))
    bt = d.get("bike_turns") or {}
    ls = bt.get("left_share") or []
    if bt.get("lefts", 0) < 10000 or len(ls) != 5 or not all(0 < x < 1 for x in ls) or ls != sorted(ls):
        bad.append("bike_turns: %s lefts scored, shares %s" % (bt.get("lefts"), ls))
    wc = d["walk_inputs"]["blocks"]
    # trees: 69% of blocks reached one per 50 m on 2026-11-30, so a tree inventory that stopped joining shows here
    for k, floor in (("sidewalk", 0.5), ("parking", 0.75), ("tree", 0.4)):
        if wc.get(k, [0])[0] < floor * wc["all"][0]:
            bad.append("walk inputs: %s on %s of %d blocks, under %d%%" % (k, wc.get(k, [0])[0], wc["all"][0], floor * 100))
    wb = d.get("work_bike", {})
    mins = [str(m) for m in d["params"].get("work_min", [])]
    if set(wb) != {"bike", "ebike"} or any(set(wb[k]) != set(mins) for k in wb) or not mins:
        bad.append("work_bike: %s" % {k: sorted(v) for k, v in wb.items()})
    else:
        for key in wb:
            for m in mins:
                short, comfortable = wb[key][m]
                if not (0 < comfortable <= short <= d["commuters"]):
                    bad.append("work_bike %s %s: not 0 < %s <= %s <= %s" % (key, m, comfortable, short, d["commuters"]))
        if str(SHORT_MIN) in wb["bike"] and wb["bike"][str(SHORT_MIN)] != d["comfort"]["bike"]["work"]:
            bad.append("work_bike bike %d %s != comfort bike work %s" % (SHORT_MIN, wb["bike"][str(SHORT_MIN)], d["comfort"]["bike"]["work"]))
        # a faster ride or a longer time reaches farther and loosens the cap, so it never counts fewer
        for m in mins:
            (bs, bc), (es, ec) = wb["bike"][m], wb["ebike"][m]
            if es < bs or ec < bc:
                bad.append("ebike %s min work %s, %s below bike's %s, %s" % (m, es, ec, bs, bc))
        for key in wb:
            for a_, b_ in zip(mins, mins[1:]):
                if wb[key][b_][0] < wb[key][a_][0] or wb[key][b_][1] < wb[key][a_][1]:
                    bad.append("%s work %s min below %s min" % (key, b_, a_))
    for mode in ("bike", "car"):
        v = d["city_hall"][mode]
        # Treasure Island has no bike or walking route to the city: the Bay Bridge has no path to SF.
        miss = [g for g, x in zip(d["city_hall"]["geoid"], v) if (x is None and not (mode == "bike" and g == ISLAND))
                or (x is not None and not 0 <= x <= 120)]
        if miss:
            bad.append("city hall %s: %d tracts missing or out of range, e.g. %s" % (mode, len(miss), miss[:3]))
    mb = d["muni"]
    if sum(mb["residents"]) != d["census_residents"] or mb["missing"]:
        bad.append("muni bands: %d residents of %d, %d blocks missing" % (sum(mb["residents"]), d["census_residents"], mb["missing"]))
    nt = d["night"]
    if len(nt["name"]) != 41 or sum(v is not None for v in nt["night"]) < 30:
        bad.append("night: %d neighborhoods, %d with a figure" % (len(nt["name"]), sum(v is not None for v in nt["night"])))
    c = d["crime"]
    if not 0 < c["at_any_stop"] <= c["incidents"]:
        bad.append("crime at stops %s of %s" % (c["at_any_stop"], c["incidents"]))
    if len(c["stops"]) < 1000:
        bad.append("only %d stops" % len(c["stops"]))
    return bad


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    path = os.path.join(ROOT, OUT_REL)
    d = read(OUT_REL) if a.check else build()
    bad = checks(d)
    for b in bad:
        print("CHECK FAILED:", b, file=sys.stderr)
    if bad:
        sys.exit(1)
    if not a.check:
        write_json(path, d, separators=(",", ":"), sort_keys=True)
        print("wrote", OUT_REL)


if __name__ == "__main__":
    main()
