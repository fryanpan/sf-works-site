"""Which blocks are one side of a divided street, so a street's miles count once.

The centerlines draw a divided street as two lines, one a side. halves() marks each block that has a block of its own
street 10 to 200 ft beside it. tools/street-roles/street-roles.py keeps the result in streets.json as "half", and a
reader that wants street miles counts those blocks at half their length.

The line helpers are in feet on a flat projection, close enough over a city: ft(), lines(), mid(), seg_dist().
"""
import collections
import math

FX, FY = 364567.2 * math.cos(math.radians(37.76)), 364567.2


def ft(p):
    return (p[0] + 122.44) * FX, (p[1] - 37.76) * FY


def seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    n = dx * dx + dy * dy
    t = 0 if not n else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n))
    return math.dist(p, (a[0] + t * dx, a[1] + t * dy))


def beside(p, a, b):
    """p is 10 to 200 ft off the side of the segment, not past its end."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    n = dx * dx + dy * dy
    return bool(n) and 0 < ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n < 1 and 10 < seg_dist(p, a, b) < 200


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


def halves(streets):
    """A string of one digit a block, 1 where a block of its own street runs beside it. The Lower Great Highway (the
    collector) counts apart from the Great Highway it runs beside."""
    B, runs = streets["blocks"], lines(streets)
    name = ["LOWER GREAT HWY" if n == "GREAT HWY" and c == 4 else n for n, c in zip(B["name"], B["cls"])]
    by = collections.defaultdict(list)
    for i, n in enumerate(name):
        if B["why"][i] != "walk":
            by[n].append(i)
    out = [0] * len(name)
    for ids in by.values():
        for i in ids:
            p = mid(runs[i])
            out[i] = int(any(beside(p, a, b) for j in ids if j != i for a, b in zip(runs[j], runs[j][1:])))
    return "".join(map(str, out))
