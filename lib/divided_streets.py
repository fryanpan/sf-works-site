"""Which blocks are one side of a divided street, so a street's miles count once.

The centerlines draw a divided street as two lines, one a side. halves() marks each block that is one of the
two. tools/street-roles/street-roles.py keeps the result in streets.json as "half", and a reader that wants street
miles counts those blocks at half their length.

The line helpers are in feet on a flat projection, close enough over a city: ft(), lines(), mid(), seg_dist().
"""
import collections
import math

# A block runs beside another when it is within NEAR_FT and TURN of its direction, tested at SAMPLES points along it.
NEAR_FT, TURN, SAMPLES = 200, math.radians(30), 21
FX, FY = 364567.2 * math.cos(math.radians(37.76)), 364567.2


def ft(p):
    return (p[0] + 122.44) * FX, (p[1] - 37.76) * FY


def seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    n = dx * dx + dy * dy
    t = 0 if not n else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n))
    return math.dist(p, (a[0] + t * dx, a[1] + t * dy))


def mid(line):
    half = sum(map(math.dist, line, line[1:])) / 2
    for a, b in zip(line, line[1:]):
        d = math.dist(a, b)
        if d >= half and d:
            return a[0] + (b[0] - a[0]) * half / d, a[1] + (b[1] - a[1]) * half / d
        half -= d
    return line[-1]


def lines(streets):
    """Each block's line in feet, from streets.json's offsets."""
    out, k, x, y = [], 0, 0, 0
    d = streets["lines"]["d"]
    for n in streets["lines"]["n"]:
        run = []
        for _ in range(n):
            x, y, k = x + d[k], y + d[k + 1], k + 2
            run.append(ft((x / 1e5, y / 1e5)))
        out.append(run)
    return out


def samples(line, n=SAMPLES):
    """n points spaced evenly along the line, each with the line's direction there."""
    d = [math.dist(a, b) for a, b in zip(line, line[1:])]
    out, k, gone = [], 0, 0
    for j in range(n):
        at = sum(d) * (j + 0.5) / n
        while k < len(d) - 1 and gone + d[k] < at:
            gone, k = gone + d[k], k + 1
        t, (a, b) = (at - gone) / d[k] if d[k] else 0, line[k:k + 2]
        out.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), math.atan2(b[1] - a[1], b[0] - a[0])))
    return out


def beside(p, a, b):
    """The segment runs alongside p's block there: within NEAR_FT, not past the segment's end, and near its direction."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    n = dx * dx + dy * dy
    turn = abs((math.atan2(dy, dx) - p[2] + math.pi / 2) % math.pi - math.pi / 2)
    return bool(n) and 0 <= ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n <= 1 and turn < TURN and seg_dist(p[:2], a, b) < NEAR_FT


def other_sides(cnn):
    """The CNNs a block's other side can have: the City numbers a divided block's two sides 6436101 and 6436201."""
    side = {"1": "2", "2": "1"}.get(cnn[-3])
    return [cnn[:-3] + side + "%02d" % k for k in range(1, 10)] if side else []


def halves(streets):
    """A string of one digit a block, 1 where the block is one side of a divided street: its other side is there by
    number, or another block of its own street runs beside at least half of it. The Lower Great Highway (the collector
    and residential blocks) counts apart from the Great Highway it runs beside."""
    B, runs = streets["blocks"], lines(streets)
    name = ["LOWER GREAT HWY" if n == "GREAT HWY" and c >= 4 else n for n, c in zip(B["name"], B["cls"])]
    by = collections.defaultdict(list)
    for i, n in enumerate(name):
        if B["why"][i] != "walk":
            by[n].append(i)
    out = [0] * len(name)
    for ids in by.values():
        cnns = {B["cnn"][i] for i in ids}
        for i in ids:
            segs = [s for j in ids if j != i for s in zip(runs[j], runs[j][1:])]
            out[i] = int(not cnns.isdisjoint(other_sides(B["cnn"][i]))
                         or 2 * sum(any(beside(p, a, b) for a, b in segs) for p in samples(runs[i])) >= SAMPLES)
    return "".join(map(str, out))
