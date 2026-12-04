"""The area-based High Injury Network: for one Supervisor district, the smallest contiguous set of grid squares that
holds at least a share (70%) of the district's people killed or severely injured. Standard library only.

tools/street-safety/hin-areas.py reads the police reports and writes the map's file; lib/tests/test_hin_areas.py
checks the search on made-up districts and on that file.

THE GRID. Squares CELL_FT on a side (660 ft, an eighth of a mile, about two city blocks), laid from a fixed corner
(LON0, LAT0) on an equirectangular projection at LAT_REF, so a square's index never depends on the data and the same
square keeps the same index from one run to the next. A square counts for a district only for the part of it that is
both inside the district's outline and on land (district_cells), so a square cut by the shoreline or a district line
adds only its land in the district to the area. Where one outline crosses a square the part is clipped exactly
(clip_area); where the shoreline and a district line both cross it, it is measured on a 20 ft lattice.

THE SEARCH (smallest_area). Finding the smallest connected set of squares that reaches a total is NP-hard, so this is
a greedy search with a clean-up pass, run from several starting squares, keeping the smallest result:
  1. Start from one of the SEEDS densest squares.
  2. Grow: look outward from the area through squares not yet in it, up to MAX_HOPS squares away, and add the path
     (the squares on the shortest way out to a square with people in it) that adds the most people per square foot,
     ties to the path that adds more people, then the lower square index. Repeat until the area holds the target.
  3. Prune: drop any square whose people the area can spare and whose removal leaves the area in one piece, fewest
     people first, until none can go.
  4. A second way in (_connect): take the densest squares, or separately the fullest, until they hold the target,
     join them with the least land that links them, and prune as in 3.
  5. Keep the smallest area over every start; ties to the one holding more people, then the first start.
  6. Improve it (_improve): add one neighbouring square, prune, keep the result if it covers less land; repeat until
     no single addition helps. Still not a proven minimum: a reader should take each area as a close fit.
"Contiguous" is four-way: two squares touch when they share a side, never only a corner.
"""

import collections
import math

CELL_FT = 660.0
LON0, LAT0 = -122.53, 37.69          # the grid's south-west corner, west and south of every SF point
LAT_REF = 37.76
FT_PER_DEG_LAT = 6371008.8 * math.pi / 180 / 0.3048
FT_PER_DEG_LON = FT_PER_DEG_LAT * math.cos(math.radians(LAT_REF))
SHARE = 0.70
SEEDS = 400     # every square with people in it, in practice
MAX_HOPS = 8


def to_ft(lon, lat):
    return ((lon - LON0) * FT_PER_DEG_LON, (lat - LAT0) * FT_PER_DEG_LAT)


def to_lonlat(x, y):
    return (LON0 + x / FT_PER_DEG_LON, LAT0 + y / FT_PER_DEG_LAT)


def cell_of(x, y):
    return (int(math.floor(x / CELL_FT)), int(math.floor(y / CELL_FT)))


def ring_area(ring):
    """Signed shoelace area of a ring of (x, y); counter-clockwise is positive. The ring need not repeat its start."""
    a = 0.0
    n = len(ring)
    for k in range(n):
        x0, y0 = ring[k]
        x1, y1 = ring[(k + 1) % n]
        a += x0 * y1 - x1 * y0
    return a / 2


def _clip(ring, inside, cross):
    out = []
    n = len(ring)
    for k in range(n):
        p, q = ring[k - 1], ring[k]
        pin, qin = inside(p), inside(q)
        if qin:
            if not pin:
                out.append(cross(p, q))
            out.append(q)
        elif pin:
            out.append(cross(p, q))
    return out


def clip_to_box(ring, x0, y0, x1, y1):
    """Sutherland-Hodgman clip of any ring (concave too) to an axis-aligned box. The result may carry zero-width
    slivers along the box edge where a concave ring leaves and comes back, which add no area, so ring_area of the
    result is the exact area of ring and box in common."""
    def cx(xv):
        return lambda p, q: (xv, p[1] + (q[1] - p[1]) * (xv - p[0]) / (q[0] - p[0]))

    def cy(yv):
        return lambda p, q: (p[0] + (q[0] - p[0]) * (yv - p[1]) / (q[1] - p[1]), yv)

    r = ring
    for inside, cross in ((lambda p: p[0] >= x0, cx(x0)), (lambda p: p[0] <= x1, cx(x1)),
                          (lambda p: p[1] >= y0, cy(y0)), (lambda p: p[1] <= y1, cy(y1))):
        if not r:
            return []
        r = _clip(r, inside, cross)
    return r


def polygon_rings_ft(coords):
    """A GeoJSON MultiPolygon's coordinates as [[outer, hole, ...], ...] rings of (x, y) feet, closing point dropped."""
    out = []
    for poly in coords:
        rings = []
        for ring in poly:
            pts = [to_ft(p[0], p[1]) for p in ring]
            if len(pts) > 1 and pts[0] == pts[-1]:
                pts.pop()
            rings.append(pts)
        out.append(rings)
    return out


def clip_area(polys, box):
    """Area (sq ft) of a polygon set (polygon_rings_ft) inside box (x0, y0, x1, y1). Holes subtract."""
    total = 0.0
    for rings in polys:
        for k, ring in enumerate(rings):
            a = abs(ring_area(clip_to_box(ring, *box)))
            total += a if k == 0 else -a
    return max(total, 0.0)


class Shape:
    """A polygon set (polygon_rings_ft) with its edges filed by grid square, for two questions: which squares an
    edge passes through, and whether a point is inside (even-odd over every ring, so holes count)."""

    BAND = 100.0     # feet of latitude per band of edges for the point test

    def __init__(self, polys):
        self.polys = polys
        self.by_cell = set()
        self.bands = collections.defaultdict(list)
        xs, ys = [], []
        for rings in polys:
            for ring in rings:
                for k in range(len(ring)):
                    a, b = ring[k - 1], ring[k]
                    xs.append(b[0])
                    ys.append(b[1])
                    (i0, j0), (i1, j1) = cell_of(min(a[0], b[0]), min(a[1], b[1])), cell_of(max(a[0], b[0]), max(a[1], b[1]))
                    for i in range(i0, i1 + 1):
                        for j in range(j0, j1 + 1):
                            self.by_cell.add((i, j))
                    for t in range(int(math.floor(min(a[1], b[1]) / self.BAND)), int(math.floor(max(a[1], b[1]) / self.BAND)) + 1):
                        self.bands[t].append((a, b))
        self.box = (min(xs), min(ys), max(xs), max(ys))

    def contains(self, x, y):
        hit = False
        for a, b in self.bands.get(int(math.floor(y / self.BAND)), ()):
            if (a[1] > y) != (b[1] > y) and x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]:
                hit = not hit
        return hit


SAMPLES = 33     # per side, for a square both outlines cross: 20 ft apart


def district_cells(polys, land=None):
    """{(i, j): sq ft of the district inside the square} for every square the district reaches, on land when `land`
    (a polygon set) is given. A square one outline crosses and the other doesn't is clipped exactly (clip_area); a
    square both cross, where the shoreline meets a district line, is measured on a SAMPLES by SAMPLES lattice."""
    D = Shape(polys)
    L = Shape(land) if land else None
    (i0, j0), (i1, j1) = cell_of(D.box[0], D.box[1]), cell_of(D.box[2], D.box[3])
    full = CELL_FT * CELL_FT
    out = {}
    for i in range(i0, i1 + 1):
        for j in range(j0, j1 + 1):
            box = (i * CELL_FT, j * CELL_FT, (i + 1) * CELL_FT, (j + 1) * CELL_FT)
            cx, cy = (i + 0.5) * CELL_FT, (j + 0.5) * CELL_FT
            d_cross = (i, j) in D.by_cell
            l_cross = L is not None and (i, j) in L.by_cell
            if not d_cross and not D.contains(cx, cy):
                continue
            if L is not None and not l_cross and not L.contains(cx, cy):
                continue
            if d_cross and l_cross:
                step = CELL_FT / SAMPLES
                hits = sum(1 for a in range(SAMPLES) for b in range(SAMPLES)
                           if D.contains(box[0] + (a + 0.5) * step, box[1] + (b + 0.5) * step)
                           and L.contains(box[0] + (a + 0.5) * step, box[1] + (b + 0.5) * step))
                a_in = full * hits / (SAMPLES * SAMPLES)
            elif d_cross:
                a_in = clip_area(polys, box)
            elif l_cross:
                a_in = clip_area(land, box)
            else:
                a_in = full
            if a_in > 1.0:      # a square foot or more: a square an outline only grazes is not the district's
                out[(i, j)] = a_in
    return out


def land_cells(land):
    """{(i, j): sq ft of land in the square} for every square the land reaches: what a square costs, whichever
    districts share it, since the map draws whole squares."""
    L = Shape(land)
    (i0, j0), (i1, j1) = cell_of(L.box[0], L.box[1]), cell_of(L.box[2], L.box[3])
    boxes = []
    for rings in land:
        bx = [p[0] for p in rings[0]]
        by = [p[1] for p in rings[0]]
        boxes.append((min(bx), min(by), max(bx), max(by)))
    out = {}
    for i in range(i0, i1 + 1):
        for j in range(j0, j1 + 1):
            box = (i * CELL_FT, j * CELL_FT, (i + 1) * CELL_FT, (j + 1) * CELL_FT)
            if (i, j) in L.by_cell:
                near = [rings for rings, b in zip(land, boxes) if b[0] < box[2] and b[2] > box[0] and b[1] < box[3] and b[3] > box[1]]
                a = clip_area(near, box)
            else:
                a = CELL_FT * CELL_FT if L.contains((i + 0.5) * CELL_FT, (j + 0.5) * CELL_FT) else 0.0
            if a > 1.0:
                out[(i, j)] = a
    return out


def neighbours(c):
    i, j = c
    return ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1))


def connected(cells):
    """True when the squares form one four-way connected piece (an empty set counts as connected)."""
    cells = set(cells)
    if not cells:
        return True
    start = min(cells)
    seen, todo = {start}, [start]
    while todo:
        c = todo.pop()
        for n in neighbours(c):
            if n in cells and n not in seen:
                seen.add(n)
                todo.append(n)
    return len(seen) == len(cells)


def _grow(seed, count, area, target):
    region = {seed}
    have = count.get(seed, 0)
    while have < target:
        # Breadth-first out of the region through squares outside it; parents in a fixed order, so the path to each
        # square is the same every run.
        parent = {}
        frontier = sorted({n for c in region for n in neighbours(c) if n in area and n not in region})
        for n in frontier:
            parent[n] = None
        best, layer, hops = None, frontier, 1
        while layer and hops <= MAX_HOPS:
            for c in layer:
                if count.get(c, 0) <= 0:
                    continue
                path, p = [], c
                while p is not None:
                    path.append(p)
                    p = parent[p]
                gain = sum(count.get(q, 0) for q in path)
                cost = sum(area[q] for q in path)
                key = (gain / cost, gain, tuple(-x for x in c))
                if best is None or key > best[0]:
                    best = (key, path)
            nxt = []
            for c in layer:
                for n in neighbours(c):
                    if n in area and n not in region and n not in parent:
                        parent[n] = c
                        nxt.append(n)
            layer, hops = sorted(nxt), hops + 1
        if best is None:
            return None      # nobody left within reach: the target can't be met from this seed
        for q in best[1]:
            region.add(q)
        have = sum(count.get(q, 0) for q in region)
    return region


def _prune(region, count, area, target):
    region = set(region)
    changed = True
    while changed:
        changed = False
        have = sum(count.get(q, 0) for q in region)
        for c in sorted(region, key=lambda q: (count.get(q, 0), -area[q], q)):
            if have - count.get(c, 0) < target or len(region) == 1:
                continue
            rest = region - {c}
            if connected(rest):
                region = rest
                have -= count.get(c, 0)
                changed = True
    return region


def _connect(picked, area):
    """Join a set of squares into one piece: from the first, repeatedly add the cheapest path (in square feet, through
    any of the district's squares) to the nearest square of the set not yet joined. A shortest-path tree, so the
    joins are near the least land that links them. None when some square can't be reached."""
    import heapq
    picked = list(picked)
    region = {picked[0]}
    left = set(picked[1:]) - region
    while left:
        dist, prev, heap = {}, {}, []
        for c in sorted(region):
            dist[c] = 0.0
            heap.append((0.0, c))
        heapq.heapify(heap)
        hit = None
        while heap:
            d, c = heapq.heappop(heap)
            if d > dist.get(c, math.inf):
                continue
            if c in left:
                hit = c
                break
            for n in neighbours(c):
                if n in area:
                    nd = d + (0.0 if n in region else area[n])
                    if nd < dist.get(n, math.inf) - 1e-9:
                        dist[n], prev[n] = nd, c
                        heapq.heappush(heap, (nd, n))
        if hit is None:
            return None
        c = hit
        while c not in region:
            region.add(c)
            c = prev[c]
        left -= region
    return region


def _improve(region, count, area, target):
    """Add one neighbouring square, prune, and keep the result when it covers less land; repeat until no single
    addition helps. Pruning only removes squares, so this is what lets the search trade squares for better ones."""
    cost = lambda r: sum(area[q] for q in r)
    best = cost(region)
    while True:
        for c in sorted({n for q in region for n in neighbours(q) if n in area and n not in region}):
            r2 = _prune(region | {c}, count, area, target)
            c2 = cost(r2)
            if c2 < best - 1e-6:
                region, best = r2, c2
                break
        else:
            return region


def smallest_area(count, area, share=SHARE, seeds=SEEDS):
    """The search above. count: {square: people}, area: {square: sq ft in the district}; every square with people
    must be in `area`. Returns (squares, people in them, target)."""
    total = sum(count.values())
    target = math.ceil(share * total - 1e-9)
    if total == 0:
        return set(), 0, 0
    starts = sorted((c for c in count if count[c] > 0), key=lambda c: (-count[c] / area[c], -count[c], c))[:seeds]
    best = None
    for s in starts:
        r = _grow(s, count, area, target)
        if r is None:
            continue
        r = _prune(r, count, area, target)
        key = (sum(area[q] for q in r), -sum(count.get(q, 0) for q in r), (0,) + s)
        if best is None or key < best[0]:
            best = (key, r)
    # The second way in: take the densest squares, or the fullest, until they hold the target, join them, prune.
    for k, order in enumerate((lambda c: (-count[c] / area[c], -count[c], c), lambda c: (-count[c], area[c], c))):
        picked, have = [], 0
        for c in sorted((c for c in count if count[c] > 0), key=order):
            if have >= target:
                break
            picked.append(c)
            have += count[c]
        r = _connect(picked, area)
        if r is None:
            continue
        r = _prune(r, count, area, target)
        key = (sum(area[q] for q in r), -sum(count.get(q, 0) for q in r), (1, k))
        if best is None or key < best[0]:
            best = (key, r)
    if best is None:
        raise ValueError("no connected area reaches %d of %d people" % (target, total))
    r = _improve(best[1], count, area, target)
    return r, sum(count.get(q, 0) for q in r), target


def edges(cells):
    """The outline of a set of squares as unit segments [((i, j), (i, j)), ...] in grid corners: every square side
    that no other square in the set shares. Sorted."""
    cells = set(cells)
    out = []
    for (i, j) in cells:
        if (i, j - 1) not in cells:
            out.append(((i, j), (i + 1, j)))
        if (i + 1, j) not in cells:
            out.append(((i + 1, j), (i + 1, j + 1)))
        if (i, j + 1) not in cells:
            out.append(((i, j + 1), (i + 1, j + 1)))
        if (i - 1, j) not in cells:
            out.append(((i, j), (i, j + 1)))
    return sorted(out)
