"""Riding speed on a hill: how the convenience map's bike times and routes count slope, up and down.

Bryan, 2026-12-06, on the convenience map: "Bike routes should consider slope both up and down and that should change
speed".

THE CURVE. Parkin and Rotheram (2010), "Design speeds and acceleration characteristics of bicycle traffic for use in
planning, design and appraisal", Transport Policy 17(5), 335-341 (doi.org/10.1016/j.tranpol.2010.03.001), fit speed
to gradient on GPS traces of everyday riders in Leeds: speed falls by UP_KMH_PER_PCT for each 1% of climb and rises by
DOWN_KMH_PER_PCT for each 1% of descent, so a descent gives back less than a climb takes. The two coefficients are as
other studies quote the paper [secondary — verify]; the paper's abstract (ideas.repec.org/a/eee/trapol/v17y2010i5p335-341.html,
read 2026-12-06) says a descent moves speed less than a climb does, and gives 22 km/h on the flat and 25 km/h on a 3%
descent (85th percentile). We apply the two slopes to the map's own
flat speed (the caller's ride_mph, Bryan's 10 mph), in km/h, not as a share of Leeds' faster flat speed.

THE LIMITS [inference — mine]. The fit is a straight line, and SF has streets far steeper than Leeds. Uphill the
line reaches walking pace at about 8%; past that a rider gets off and pushes, so the speed never drops below a walk
up the same grade (Tobler's hiking function, scaled to the map's walking pace). Downhill the gain stops at
DOWN_CAP_PCT: past it riders brake, and the Leeds traces cover few such streets.

THE PROFILE. tools/travel/bike-grades.py samples the USGS 3DEP 1 m bare-earth DEM along each Street Roles block from
its a end to its b end (data/street-grades/block-profiles.json). A block is timed piece by piece, each piece about
PIECE_FT long, so a block that climbs and then drops is timed both ways. Grades over GRADE_CAP_PCT are clipped: on
bridges and in tunnels the bare-earth DEM gives the ground under or over the deck, not the deck.

Used by tools/travel/convenience-map.py (hill_factors(), applied to the bike network's edge costs, which then read as
flat-equivalent feet: feet x flat speed / speed on each piece).
"""
import json
import math
import os

UP_KMH_PER_PCT = 1.44      # Parkin and Rotheram (2010), speed lost per 1% of climb [secondary — verify]
DOWN_KMH_PER_PCT = 0.86    # the same, speed gained per 1% of descent [secondary — verify]
DOWN_CAP_PCT = 8.0         # no more gain past this descent [inference — mine]
GRADE_CAP_PCT = 35.0       # SF's steepest street blocks run about 31-37%; steeper readings are bridge or tunnel artefacts
PIECE_FT = 100.0           # each block is timed in pieces of about this length (the DEM is smooth at that scale)
KMH_PER_MPH = 1.609344
SOURCE = ("Parkin and Rotheram (2010), Transport Policy 17(5): -1.44 km/h per 1% uphill, +0.86 km/h per 1% downhill; "
          "USGS 3DEP 1 m lidar DEM")


def tobler_ratio(grade_pct):
    """Tobler's hiking function at this grade over its flat speed: how much a walk slows on the slope."""
    s = grade_pct / 100.0
    return math.exp(-3.5 * abs(s + 0.05)) / math.exp(-3.5 * 0.05)


def speed_mph(grade_pct, flat_mph, walk_mph):
    """Riding speed (mph) on a signed grade in percent (positive uphill), from the flat speed flat_mph; never under
    walking the bike up the same grade (walk_mph on the flat, slowed by Tobler's function)."""
    g = max(-GRADE_CAP_PCT, min(GRADE_CAP_PCT, grade_pct))
    if g >= 0:
        v = flat_mph - UP_KMH_PER_PCT * g / KMH_PER_MPH
        return max(v, walk_mph * tobler_ratio(g))
    return flat_mph + DOWN_KMH_PER_PCT * min(-g, DOWN_CAP_PCT) / KMH_PER_MPH


def time_factor(elev_m, length_ft, flat_mph, walk_mph):
    """A block's riding time over its time on the flat, riding from the first sample of elev_m (metres, evenly spaced
    along the block) to the last. Reverse elev_m for the other direction. 1.0 with fewer than two samples."""
    if not elev_m or len(elev_m) < 2 or length_ft <= 0:
        return 1.0
    n = max(1, int(round(length_ft / PIECE_FT)))
    m = len(elev_m) - 1
    t = 0.0
    for k in range(n):
        # the elevation at each piece's ends, read off the samples by linear interpolation
        za = _at(elev_m, m * k / n)
        zb = _at(elev_m, m * (k + 1) / n)
        piece_ft = length_ft / n
        g = (zb - za) * 3.28084 / piece_ft * 100.0
        t += piece_ft / speed_mph(g, flat_mph, walk_mph)
    return t / (length_ft / flat_mph)


def _at(z, x):
    i = min(int(math.floor(x)), len(z) - 2)
    f = x - i
    return z[i] * (1 - f) + z[i + 1] * f


def load_profiles(root):
    """{cnn: [elevation in metres, ...]} from data/street-grades/block-profiles.json, a end to b end."""
    with open(os.path.join(root, "data", "street-grades", "block-profiles.json"), encoding="utf-8") as f:
        d = json.load(f)
    step = d["unit_m"]
    out = {}
    for c, v in d["blocks"].items():
        z, acc = [], 0
        for k, dz in enumerate(v):
            acc = dz if k == 0 else acc + dz
            z.append(acc * step)
        out[c] = z
    return out


def block_factors(B, profiles, flat_mph, walk_mph):
    """[(a to b factor, b to a factor)] per Street Roles block (B: streets.json blocks), 1.0 both ways where the
    block has no profile."""
    out = []
    for i, c in enumerate(B["cnn"]):
        z = profiles.get(str(c))
        if z is None:
            out.append((1.0, 1.0))
            continue
        ft = max(1, B["ft"][i])
        out.append((time_factor(z, ft, flat_mph, walk_mph), time_factor(z[::-1], ft, flat_mph, walk_mph)))
    return out
