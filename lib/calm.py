"""The calm street test, shared by the crash fix explorer (analysis/crash-profiles/outcomes.py) and, next, the Street
Roles Map. Standard library only.

Bryan's rulings (docs/decisions/street-safety.md in sf-works): a street is calm only with under 100 cars at the
peak hour, both directions together (2026-11-28), at an 85th percentile speed of 20 mph or less (2026-11-29), and
calm routes count every walking and biking trip, not only commutes (2026-11-29).

    import calm
    net = calm.CalmNetwork(blocks, bike_stress, walk_stress, walk_role, (bike_over, walk_over), separated, inputs,
                           calm.crossing_volumes(blocks, traffic_tests, layer))
    net.share("walk", inputs["modes"]["walk"]["use"])          # today's calm share of walking trip-feet
    net.weights("bike", st={"cut": {i: 5.3}})                     # per-block calm weight after a speed cut
    net.hits("walk", net.turns("walk"), {"signal": {node}})       # trips meeting a stressful crossing, per block

A block's weight is 0 unless its stress is LOW or less after the volume line (a block crash-profiles.py's
calm_cut() holds reads CUT_STRESS); then it's 1 for stairways and paths and, for bikes, a separated bikeway;
otherwise the probability its 85th percentile speed is CALM_MPH or less: 1 or 0 where SFMTA counted it, else the
share of counted blocks of its kind (residential or main, posted 25 or less or over, one lane a direction or more;
SPEED_MIN counted blocks a kind, else the next coarser kind). A trip's feet on a block count less the trips that meet
a stressful crossing at its far end (hits()): going straight through a corner with no signal and no stop sign facing
every approach of the crossed street, where HCM's gap wait is over CROSS_DELAY seconds, or, with no volume, the
crossed street is stress 3 or more. outcomes.py's docstring gives the sources for each number here.
"""
import bisect
import collections
import math

CALM_PEAK = 100   # crash-profiles.py's CALM_PEAK
LOW = 2
CALM_MPH = 20
SPEED_MIN = 30
CUT_STRESS = 3   # a block the calm cutoff holds out of stress 1 and 2 reads 3, the lowest stress that isn't calm
CROSS_DELAY = 10.0   # seconds: HCM pedestrian delay level B's upper bound (NCHRP 562, Table 8)
WALK_FPS, WALK_TS = 3.5, 3.0
BIKE_FPS, BIKE_START, BIKE_MARGIN = 14.7, 6.0, 3.0
LANE_FT, PARK_FT = 11, 16


def low_share(B, use, calm_w, hit=None):
    """Share of trip-feet in use that is calm: block i counts ft x (use - hit) x calm_w[i]."""
    tot = low = 0.0
    for i, u in enumerate(use):
        if u:
            f = u * B["ft"][i]
            tot += f
            w = calm_w[i]
            if w:
                low += (u - (hit[i] if hit else 0.0)) * B["ft"][i] * w
    return low / tot


def hcm_delay(v_hr, tc):
    """HCM mean pedestrian delay (s) for an uncontrolled crossing, v two-way vehicles an hour."""
    v = v_hr / 3600.0
    if v <= 0:
        return 0.0
    x = v * tc
    return (math.exp(x) - x - 1) / v


class CalmNetwork:
    """The calm test on a street network: block weights, crossings and a fix state's changes."""

    def __init__(self, blocks, bike_stress, walk_stress, walk_role, over, separated, inputs, cross_volumes, low=LOW):
        """blocks: the Street Roles blocks columns (cnn, name, cls, mph, dir, lanes, a, b, ft). bike_stress and
        walk_stress: each block's 1 to 4 rating before the volume line (None: not ridden). walk_role: stairways and
        paths. over: ({cnn: peak load} for bikes, the same for walking), the blocks the volume line holds (a load of
        1 or more; crash-profiles.py's calm_cut()). separated: CNNs with a Class I or IV bikeway today. inputs:
        calm-inputs.json. cross_volumes: crossing_volumes()'s {block index: two-way peak vehicles an hour}."""
        B = self.B = blocks
        self.n = n = len(B["cnn"])
        self.low = low
        self.walk_role = list(walk_role)
        self.bk_raw = [None if self.walk_role[i] else bike_stress[i] for i in range(n)]
        self.wk_raw = list(walk_stress)
        bike_over, walk_over = over
        self.peak_b = [bike_over.get(B["cnn"][i]) for i in range(n)]
        self.peak_w = [walk_over.get(B["cnn"][i]) for i in range(n)]
        cap = lambda v, pk: v if v is None or pk is None else max(v, CUT_STRESS)  # noqa: E731
        self.bk = [cap(self.bk_raw[i], self.peak_b[i]) for i in range(n)]
        self.wk = [cap(self.wk_raw[i], self.peak_w[i]) for i in range(n)]
        self.sep = [B["cnn"][i] in separated for i in range(n)]
        sp = inputs["speed"]
        self.v85 = [sp[c][0] if c in sp else None for c in B["cnn"]]
        self.vm = [sp[c][1] if c in sp else None for c in B["cnn"]]
        self.kind, self.dist = self._speed_kinds()
        self.at = collections.defaultdict(list)
        for i in range(n):
            self.at[B["a"][i]].append(i)
            self.at[B["b"][i]].append(i)
        self.signal = set(inputs["signal_nodes"])
        self.stopped = {(i, p) for i, p in inputs["stopped_approaches"]}
        self.cross_v = cross_volumes
        self.inputs = inputs

    def v95(self):
        """Each measured block's 95th percentile, from its mean and 85th on a normal curve [inference -- mine]."""
        return [None if self.v85[i] is None else round(self.vm[i] + (self.v85[i] - self.vm[i]) * 1.645 / 1.036, 1)
                for i in range(self.n)]

    def share(self, mode, use, hits=True, speed=True, v=None):
        """Today's calm share for one mode and a per-block trip weighting (all trips: inputs["modes"][mode]["use"])."""
        dist = None
        kind = self.kind
        if v is not None:
            self.kind, dist = self._speed_kinds(v)
        w = self.weights(mode, speed=speed, v=v, dist=dist)
        self.kind = kind
        return low_share(self.B, use, w, self.hits(mode, self.turns(mode), {}) if hits else None)

    # ---- speed ----
    def _kind_keys(self, i):
        B = self.B
        res = "res" if B["cls"][i] == 5 else "main"
        lim = "le25" if B["mph"][i] <= 25 else "gt25"
        lanes = "multi" if B["dir"][i] >= 2 else "single"
        return [(res, lim, lanes), (res, lim), (res,)]

    def _speed_kinds(self, field=None):
        vals = collections.defaultdict(list)
        v = field or self.v85
        for i in range(self.n):
            if v[i] is not None:
                for k in self._kind_keys(i):
                    vals[k].append(v[i])
        dist = {k: sorted(x) for k, x in vals.items()}
        kind = []
        for i in range(self.n):
            ks = [k for k in self._kind_keys(i) if len(dist.get(k, ())) >= SPEED_MIN]
            kind.append(ks[0] if ks else None)
        return kind, dist

    def speed_ok(self, i, cut=0.0, rel=0.0, v=None, dist=None):
        """Probability block i's 85th percentile is at or under CALM_MPH after a cut of `cut` mph and `rel` share."""
        v = v or self.v85
        dist = dist or self.dist
        lim = (CALM_MPH + cut) / (1 - rel) if rel else CALM_MPH + cut
        if v[i] is not None:
            return 1.0 if v[i] <= lim + 1e-9 else 0.0
        k = self.kind[i]
        if k is None:
            return 0.0
        d = dist[k]
        return bisect.bisect_right(d, lim + 1e-9) / len(d)

    # ---- crossings ----
    def turns(self, mode):
        """[(approach block, corner, [crossed street groups], trips)] for straight-through turns."""
        B = self.B
        out = []
        for j, p, i, t in self.inputs["modes"][mode]["turns"]:
            if B["name"][j] != B["name"][i] or not B["name"][j]:
                continue
            groups = collections.defaultdict(list)
            for k in self.at[p]:
                if k not in (i, j) and B["name"][k] != B["name"][j]:
                    groups[B["name"][k]].append(k)
            if groups:
                out.append((j, p, [tuple(g) for _, g in sorted(groups.items())], t))
        return out

    def cross_stress(self, mode, j, p, g, st):
        """Share of trips crossing street group g at corner p, arriving on block j, that meet a stressful crossing,
        in fix state st."""
        if p in self.signal or p in st.get("signal", ()):
            return 0.0
        if mode == "walk" and p in st.get("walk_signal", ()):
            return 0.0
        if p in st.get("allway", ()):
            return 0.0
        if all((k, p) in self.stopped for k in g):
            return 0.0
        vols = [self.cross_v[k] for k in g if k in self.cross_v]
        B = self.B
        lanes = max(B["lanes"][k] for k in g)
        W = LANE_FT * lanes + PARK_FT
        f = st.get("traffic", 1.0)
        if vols:
            v = max(vols) * f * st.get("block_traffic", {}).get(g[0], 1.0)
            stages = [(W / 2, v / 2)] * 2 if p in st.get("refuge", ()) else [(W, v)]
            d = 0.0
            for L, vv in stages:
                if mode == "walk":
                    tc = L / WALK_FPS + WALK_TS
                else:
                    rolling = (j, p) not in self.stopped or st.get("bike_yield")
                    tc = L / BIKE_FPS + (BIKE_MARGIN if rolling else BIKE_START)
                d += hcm_delay(vv, tc)
            bad = d > CROSS_DELAY
        else:
            raw = self.bk_raw if mode == "bike" else self.wk_raw
            bad = max((raw[k] or 1) for k in g) >= 3
        if not bad:
            return 0.0
        if mode == "walk" and p in st.get("rrfb", ()):
            return 1.0 - st["rrfb_yield"]
        return 1.0

    def hits(self, mode, turns, st):
        hit = [0.0] * self.n
        for j, p, groups, t in turns:
            ok = 1.0
            for g in groups:
                ok *= 1.0 - self.cross_stress(mode, j, p, g, st)
            if ok < 1.0:
                hit[j] += t * (1.0 - ok)
        return hit

    # ---- calm weights ----
    def weights(self, mode, b2=None, w2=None, st=None, speed=True, v=None, dist=None):
        st = st or {}
        stress = (b2 or self.bk) if mode == "bike" else (w2 or self.wk)
        out = []
        cut, rel = st.get("cut", {}), st.get("rel", {})
        seps = st.get("separates", ())
        for i in range(self.n):
            s = stress[i]
            if s is None or s > self.low:
                out.append(0.0)
                continue
            if self.walk_role[i] or not speed or (mode == "bike" and (self.sep[i] or i in seps)):
                out.append(1.0)
                continue
            out.append(self.speed_ok(i, cut.get(i, 0.0), rel.get(i, 0.0), v, dist))
        return out


def crossing_volumes(blocks, traffic_tests, layer):
    """{block index: two-way peak vehicles an hour} for the crossing test: a measured peak (traffic_tests():
    {cnn: (load, "peak" or "day")}), else layer's figure ({cnn: peak vehicles an hour}), else absent."""
    out = {}
    for i, c in enumerate(blocks["cnn"]):
        t = traffic_tests.get(c)
        if t is not None and t[1] == "peak":
            out[i] = t[0] * CALM_PEAK
        elif c in layer:
            out[i] = layer[c]
    return out
