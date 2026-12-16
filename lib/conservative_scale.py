"""Scale a model's estimates down so they are conservative: at each estimate level, at least 3 in 4 held-out counts
are at or above the scaled figure.

Bryan, 2026-12-06, on the side-street traffic map's modelled blocks: "I want our modeled streets to be conservative,
so can you scale them down enough so that they are conservative." The rule agreed with him: at each traffic level,
3 in 4 counted blocks carry at least as much traffic as the scaled estimate says.

Method. Out-of-fold predictions on counted blocks (block-volume-model.py's leave-one-neighborhood-out test) are cut
into BINS equal-count bins by the raw estimate. In each bin the factor is the ratio count / estimate that at most
SHARE of the bin's blocks fall below (an order statistic, so ties count as not over). Between bin medians the log
factor is linear in the log estimate, flat past the end bins. A backward pass then lowers any knot whose scaled
figure would sit above the next knot's, so a higher raw estimate never maps to a lower scaled one; lowering only
makes the figures more conservative. Last, if interpolation leaves any bin with more than SHARE of its blocks
over-estimated, the whole curve is lowered in 1% steps until none does.

Second step, EXTRA. Bryan, 2026-12-06, after the curve still put 48% of the quietest counted blocks (under 1,000 a
day) below their figure: "Cut another quarter". Every figure the curve gives is multiplied by EXTRA, so the figure
shown is EXTRA times the curve's (shown()). The curve itself is fitted without it. Bryan, 2026-12-16, moved the cut
from 0.75 to 0.65 on the 1,255-block model, so about 27% (27.2%) of the quietest counted blocks read below their
figure.

Pure Python, no numpy, so the site's CI can run its test (tools/street-safety/tests/test_conservative_scale.py).
"""
import math

SHARE = 0.25   # at most this share of held-out counts below the scaled figure, at each level
BINS = 5       # about 215 residential blocks a bin on 1,076 counted blocks
EXTRA = 0.65   # a further flat cut on every figure after the curve (Bryan, 2026-12-06: "Cut another quarter"; 0.65 on 2026-12-16)


def _bins(pairs, bins):
    """pairs (estimate, count) sorted by estimate, cut into `bins` equal-count groups."""
    s = sorted(pairs)
    n = len(s)
    return [s[k * n // bins:(k + 1) * n // bins] for k in range(bins)]


def _low_ratio(group, share):
    """The ratio count / estimate with at most `share` of the group strictly below it."""
    r = sorted(c / e for e, c in group)
    return r[int(math.floor(share * len(r)))]


def factor(curve, est):
    """The scale factor for a raw estimate, from the curve's knots [[estimate, factor], ...]."""
    if est <= curve[0][0]:
        return curve[0][1]
    if est >= curve[-1][0]:
        return curve[-1][1]
    for (e0, f0), (e1, f1) in zip(curve, curve[1:]):
        if e0 <= est <= e1:
            t = (math.log(est) - math.log(e0)) / (math.log(e1) - math.log(e0))
            return math.exp(math.log(f0) + t * (math.log(f1) - math.log(f0)))
    raise ValueError(est)


def scaled(curve, est):
    """The curve's figure for a raw estimate, before EXTRA."""
    return est * factor(curve, est)


def shown(curve, est):
    """The figure the map shows for a raw estimate: the curve's figure times EXTRA."""
    return EXTRA * scaled(curve, est)


def over_share(curve, pairs):
    """Share of (estimate, count) pairs whose scaled estimate is above the count."""
    return sum(scaled(curve, e) > c for e, c in pairs) / len(pairs)


def fit(pairs, share=SHARE, bins=BINS):
    """The knots [[estimate, factor], ...] for (estimate, count) pairs, estimates and counts > 0."""
    pairs = [(float(e), float(c)) for e, c in pairs if e > 0 and c > 0]
    groups = _bins(pairs, bins)
    knots = []
    for g in groups:
        mid = sorted(e for e, _ in g)[len(g) // 2]
        knots.append([mid, _low_ratio(g, share)])
    # Monotone: walk back from the top, lowering a knot's factor when its scaled figure is above the next knot's.
    for k in range(len(knots) - 2, -1, -1):
        cap = knots[k + 1][0] * knots[k + 1][1]
        if knots[k][0] * knots[k][1] > cap:
            knots[k][1] = cap / knots[k][0]
    # Every bin at or under `share`: lower the whole curve until it is.
    m = 1.0
    while any(over_share([[e, f * m] for e, f in knots], g) > share for g in groups):
        m -= 0.01
    return [[round(e, 1), round(f * m, 4)] for e, f in knots]


def is_monotone(curve, lo=10.0, hi=50000.0, steps=400):
    """True when the scaled figure never falls as the raw estimate rises, on a log grid from lo to hi."""
    prev = -1.0
    for k in range(steps + 1):
        e = lo * (hi / lo) ** (k / steps)
        s = scaled(curve, e)
        if s < prev - 1e-9:
            return False
        prev = s
    return True
