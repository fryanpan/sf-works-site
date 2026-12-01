"""The calm street test, shared by the crash fix explorer (analysis/crash-profiles/outcomes.py) and the Street Roles
Map (tools/street-roles/street-roles.py calm, which runs crossing_table() so its page can recount crossings in the
browser). Standard library only.

Bryan's rulings (docs/decisions/street-safety.md in sf-works): a street is calm only with under 100 cars at the
peak hour, both directions together (2026-11-28), and, for biking only, at an 85th percentile speed of 20 mph or less
(2026-11-29: "Biking only", answering whether the 20 mph test applies to walking). SPEED_MODES holds the modes the
speed test applies to; weights(mode, speed=True) runs it for walking too, the sensitivity outcomes.py reports.
A physically separated bikeway is calm for biking whatever the traffic and speed beside it, and its corners still
face the crossing test (Bryan by voice, 2026-11-29: "Separated bike lanes if they're high quality are fine regardless
of traffic beside. The issue is at intersections if there's a lot of traffic so the intersections might still be not
calm.", then "Lanes with paint don't count. Flex posts do count."). separated_calm() says which bikeways count.

    import calm
    net = calm.CalmNetwork(blocks, bike_stress, walk_stress, walk_role, (bike_over, walk_over), separated, inputs,
                           calm.crossing_volumes(blocks, traffic_tests, layer))
    net.share("walk", use)                                       # today's calm share of walking trip-feet, use per block
    net.weights("bike", st={"cut": {i: 5.3}})                     # per-block calm weight after a speed cut
    net.hits("walk", net.turns("walk"), {"signal": {node}})       # trips meeting a stressful crossing, per block
    net.use_strata("len")                                         # the other pool for unmeasured blocks' speed

inputs is calm-inputs.json (analysis/crash-profiles/calm-inputs.py). A block's weight is 0 unless its stress is LOW
or less after the volume line (a block crash-profiles.py's calm_cut() holds reads CUT_STRESS); then it's 1 for
stairways and paths, and for walking (not in SPEED_MODES); otherwise, for biking, the probability its 85th percentile
speed is CALM_MPH or less. For biking, a separated bikeway that counts (sep_calm) weighs 1, and the caller leaves its
blocks out of the volume line; any other block is held to both tests. The probability is 1 or 0 where the speed was counted or read off the Slow
Streets evaluation, else the share at or under CALM_MPH in the block's pool. A pool holds counted blocks only (not
evaluation readings) that pass the volume line, of the same kind (residential with humps, residential without, or
main; posted 25 or less or over; one lane a direction or more), the same length band (LEN_BANDS) and the same volume
band (VOL_BANDS, from crossing_volumes(): a count, else the traffic layer's model or estimate, which is what nearly
every side street has). The volume band is the headline on purpose: quieter, shorter counted blocks run slower, and
a pool without it gives the high end of the range. A pool needs SPEED_MIN blocks, else the volume band, the length
band and the kind's detail drop out in turn; then the kind's busy pool (counted blocks at CALM_PEAK or more), the
fallback for main streets; then, for a humped block, the pools without humps.
A trip's feet on a block count less the trips that meet a stressful crossing at its far end (hits()): going straight
through a corner where the walker or rider has to find a gap in traffic that doesn't stop (no signal, and not every
approach bringing traffic in faces a stop sign) and HCM's mean wait for a gap is over CROSS_DELAY seconds, or, with
no volume, the crossed street is stress 3 or more. outcomes.py's docstring gives the sources for each number here.
"""
import bisect
import collections
import math

CALM_PEAK = 100   # crash-profiles.py's CALM_PEAK
LOW = 2
CALM_MPH = 20
SPEED_MODES = ("bike",)   # Bryan, 2026-11-29: the 20 mph test applies to biking only
SPEED_MIN = 30
CUT_STRESS = 3   # a block the calm cutoff holds out of stress 1 and 2 reads 3, the lowest stress that isn't calm
CROSS_DELAY = 10.0   # seconds: HCM pedestrian delay level B's upper bound (NCHRP 562, Table 8)
WALK_FPS, WALK_TS = 3.5, 3.0
BIKE_FPS, BIKE_START, BIKE_MARGIN = 14.7, 6.0, 3.0
LANE_FT, PARK_FT = 11, 16
LEN_BANDS = (250, 600)   # feet: the pools' block length bands
VOL_BANDS = (50,)        # peak vehicles an hour under CALM_PEAK: the pools' volume bands
BUSY = "vph>=%d" % CALM_PEAK
# SFMTA bikeway network BARRIER words for a Class IV lane's separation. HARD_BARRIER is curb or concrete separation
# (concrete, concrete islands, curbs, K-rail, planters, a sidewalk-level lane, a boarding island) or parking
# protection; POST_BARRIER is flex posts ("SAFE-HIT POSTS", spelled several ways in the data). Rubber speed bumps, a
# bike share station or a blank BARRIER alone count as neither. Paint is Class II, never in this test.
HARD_BARRIER = ("CONCRETE", "CURB", "K-RAIL", "PLANTER", "SIDEWALK LEVEL", "PARKING", "TRANSIT BOARDING ISLAND")
POST_BARRIER = ("SAFE-HIT", "SAFE HIT", "SAFE_HIT")


def separated_calm(records, posts=True):
    """(CNNs whose separated bikeway counts as calm, every CNN with a Class I or IV row) from SFMTA bikeway network
    rows (the fields of DataSF ygmz-vaxd: CNN, FACILITY_T, BARRIER, RAISED). A row counts when it is a Class I
    off-street path, whatever its BARRIER, or a Class IV lane whose RAISED is YES (a raised lane is curb separated) or
    whose BARRIER names a HARD_BARRIER word, or with posts (Bryan's rule, the default) a POST_BARRIER word; posts=False
    is the sensitivity with only curb, concrete, parking or off-street separation. A block counts only when every
    Class I or IV row on it counts."""
    words = HARD_BARRIER + (POST_BARRIER if posts else ())
    rows = collections.defaultdict(list)
    for r in records:
        fac = (r.get("FACILITY_T") or "").strip().upper()
        if fac not in ("CLASS I", "CLASS IV") or r.get("CNN") is None:
            continue
        bar = (r.get("BARRIER") or "").upper()
        ok = fac == "CLASS I" or (r.get("RAISED") or "").strip().upper() == "YES" or any(w in bar for w in words)
        rows[str(r["CNN"]).split(".")[0]].append(ok)
    return {c for c, v in rows.items() if all(v)}, set(rows)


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

    def __init__(self, blocks, bike_stress, walk_stress, walk_role, over, separated, inputs, cross_volumes, low=LOW,
                 sep_calm=(), pairs=None):
        """blocks: the Street Roles blocks columns (cnn, name, cls, mph, dir, lanes, a, b, ft). bike_stress and
        walk_stress: each block's 1 to 4 rating before the volume line (None: not ridden). walk_role: stairways and
        paths. over: ({cnn: peak load} for bikes, the same for walking), the blocks the volume line holds (a load of
        1 or more; crash-profiles.py's calm_cut()). separated: CNNs with a Class I or IV bikeway today. inputs:
        calm-inputs.json. cross_volumes: crossing_volumes()'s {block index: two-way peak vehicles an hour}.
        sep_calm: CNNs of separated bikeways that count (separated_calm()), calm for bikes whatever the traffic and
        speed (pass over without their blocks too, for volume). pairs: {block index: other carriageway} on divided
        streets (divided_pairs()), so a crossing counts a pair's volume once."""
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
        self.sep_ok = [B["cnn"][i] in sep_calm for i in range(n)]
        sp = inputs["speed"]
        self.v85 = [sp[c][0] if c in sp else None for c in B["cnn"]]
        self.vm = [sp[c][1] if c in sp else None for c in B["cnn"]]
        self.vsrc = [sp[c][4] if c in sp else None for c in B["cnn"]]
        self.cross_v = cross_volumes
        self.pairs = pairs or {}
        bumps = set(inputs.get("humped", ()))
        self.humped = [B["cnn"][i] in bumps for i in range(n)]
        self.strata, self.hump_pool = "len_vol", True
        self.kind, self.dist = self._speed_kinds()
        self.at = collections.defaultdict(list)
        for i in range(n):
            self.at[B["a"][i]].append(i)
            self.at[B["b"][i]].append(i)
        self.signal = set(inputs["signal_nodes"])
        self.stopped = {(i, p) for i, p in inputs["stopped_approaches"]}
        self.outbound = {(i, p) for i, p in inputs.get("outbound_only", ())}
        self.inputs = inputs

    def v95(self):
        """Each measured block's 95th percentile, from its mean and 85th on a normal curve [inference -- mine]."""
        return [None if self.v85[i] is None else round(self.vm[i] + (self.v85[i] - self.vm[i]) * 1.645 / 1.036, 1)
                for i in range(self.n)]

    def share(self, mode, use, hits=True, speed=None, v=None):
        """Today's calm share for one mode and a per-block trip weighting (all trips: inputs["modes"][mode]["use"])."""
        dist = None
        kind = self.kind
        if v is not None:
            self.kind, dist = self._speed_kinds(v)
        w = self.weights(mode, speed=speed, v=v, dist=dist)
        self.kind = kind
        return low_share(self.B, use, w, self.hits(mode, self.turns(mode), {}) if hits else None)

    # ---- speed ----
    def _kind_keys(self, i, hump_pool=None):
        B = self.B
        res = "res" if B["cls"][i] == 5 else "main"
        if res == "res" and self.humped[i] and (self.hump_pool if hump_pool is None else hump_pool):
            res = "res-humped"
        lim = "le25" if B["mph"][i] <= 25 else "gt25"
        lanes = "multi" if B["dir"][i] >= 2 else "single"
        return [(res, lim, lanes), (res, lim), (res,)]

    def _length_band(self, i):
        f = self.B["ft"][i]
        return "ft<%d" % LEN_BANDS[0] if f < LEN_BANDS[0] else "ft<%d" % LEN_BANDS[1] if f < LEN_BANDS[1] else \
            "ft>=%d" % LEN_BANDS[1]

    def _volume_band(self, i):
        """The block's peak hour volume band from crossing_volumes(): a count where there is one, else the traffic
        layer's model or estimate."""
        v = self.cross_v.get(i)
        if v is None:
            return None
        return "vph<%d" % VOL_BANDS[0] if v < VOL_BANDS[0] else "vph%d-%d" % (VOL_BANDS[0], CALM_PEAK) if v < CALM_PEAK \
            else BUSY

    def _strata(self, i, strata, hump_pool=None):
        """Pool keys for block i, finest first: kind with length and volume band, kind with length band, for each
        coarser kind; then the kinds alone; then the kinds' busy pools (counted blocks at CALM_PEAK or more), the
        fallback for main streets, few of which pass the volume line; a humped block last falls back to the plain
        residential pools. strata "len_vol" bands by volume (the headline), "len" doesn't."""
        ln = self._length_band(i)
        vb = self._volume_band(i) if strata == "len_vol" else None
        kk = self._kind_keys(i, hump_pool)
        out = []
        for k in kk:
            if vb:
                out.append(k + (ln, vb))
            out.append(k + (ln,))
        out += kk + [k + (BUSY,) for k in kk]
        if kk[-1] == ("res-humped",):
            out += self._strata(i, strata, False)
        return out

    def _speed_kinds(self, field=None, strata=None):
        """(each block's pool key or None, {pool key: sorted 85th percentiles}). Pools hold counted blocks only, not
        Slow Street blocks read off the evaluation. A counted block joins the pools with no volume band only when it
        passes the volume line (not held by calm_cut(), and under CALM_PEAK where crossing_volumes() has a figure);
        a volume band, and the busy pool, take the counted blocks in that band."""
        strata = strata or self.strata
        vals = collections.defaultdict(list)
        v = field or self.v85
        for i in range(self.n):
            if v[i] is None or self.vsrc[i] != "count":
                continue
            vb = self._volume_band(i)
            passes = self.peak_b[i] is None and self.peak_w[i] is None and vb != BUSY
            for k in self._kind_keys(i, True):
                if vb == BUSY:
                    vals[k + (BUSY,)].append(v[i])
                ln = k + (self._length_band(i),)
                if vb:
                    vals[ln + (vb,)].append(v[i])
                if passes:
                    vals[ln].append(v[i])
                    vals[k].append(v[i])
        dist = {k: sorted(x) for k, x in vals.items()}
        kind = []
        for i in range(self.n):
            ks = [k for k in self._strata(i, strata) if len(dist.get(k, ())) >= SPEED_MIN]
            kind.append(ks[0] if ks else None)
        return kind, dist

    def use_strata(self, strata, hump_pool=True):
        """Switch the pools unmeasured blocks draw on: strata "len_vol" (the default) or "len"; hump_pool False puts
        humped blocks in the plain residential pools."""
        self.strata, self.hump_pool = strata, hump_pool
        self.kind, self.dist = self._speed_kinds()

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
        if all((k, p) in self.stopped or (k, p) in self.outbound for k in g):
            return 0.0   # every approach that brings traffic into the corner faces a stop sign
        B = self.B
        f = st.get("traffic", 1.0)
        bt = st.get("block_traffic", {})
        lanes, v = arm_lanes_volume(B, g, self.pairs, {k: self.cross_v[k] * bt.get(k, 1.0) for k in g
                                                       if k in self.cross_v})
        W = LANE_FT * lanes + PARK_FT
        if v is not None:
            v = v * f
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

    def _one_way(self, k):
        return (k, self.B["a"][k]) in self.outbound or (k, self.B["b"][k]) in self.outbound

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
    def weights(self, mode, b2=None, w2=None, st=None, speed=None, v=None, dist=None):
        """Per-block calm weight. speed None runs the speed test for the modes in SPEED_MODES only; True or False
        forces it on or off."""
        if speed is None:
            speed = mode in SPEED_MODES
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
            if self.walk_role[i] or not speed or (mode == "bike" and (self.sep_ok[i] or i in seps)):
                out.append(1.0)
                continue
            out.append(self.speed_ok(i, cut.get(i, 0.0), rel.get(i, 0.0), v, dist))
        return out


def volume_limit(tc, delay=CROSS_DELAY):
    """The two-way vehicles an hour at which hcm_delay(v, tc) reaches delay: a crossing is stressful above it. The
    delay rises with v, so a bisection finds it."""
    lo, hi = 0.0, 1.0
    while hcm_delay(hi, tc) <= delay:
        hi *= 2
    for _ in range(100):
        mid = (lo + hi) / 2
        if hcm_delay(mid, tc) > delay:
            hi = mid
        else:
            lo = mid
    return hi


def crossing_table(C, mode, turns):
    """The straight-through crossings in turns whose stress can change with each crossed block's traffic factor, in a
    form a page can run: [[approach block, trips, [[limit, [blocks], [one-way blocks]], ...]], ...]. A group is
    stressful when its volume (arm_lanes_volume(): the largest block's, each times its factor, since a divided pair
    holds its two-way total on each carriageway) is over limit. The one-way list stays for the page's format and is
    now always empty; limit -1 marks a group stressful whatever the traffic (no volume
    figure, and stress 3 or more). Corners with a signal or a stop sign on every approach, and groups calm with no
    volume figure, are left out, as cross_stress() scores them 0. Valid for a fix state that changes only
    block_traffic (hits_from_table() checks it against hits())."""
    B = C.B
    out = []
    for j, p, groups, t in turns:
        if p in C.signal:
            continue
        rows = []
        for g in groups:
            if all((k, p) in C.stopped or (k, p) in C.outbound for k in g):
                continue
            vt, vo = [k for k in g if k in C.cross_v], []
            if not vt:
                raw = C.bk_raw if mode == "bike" else C.wk_raw
                if max((raw[k] or 1) for k in g) >= 3:
                    rows.append([-1, [], []])
                continue
            lanes, _ = arm_lanes_volume(B, g, C.pairs, {})
            W = LANE_FT * lanes + PARK_FT
            if mode == "walk":
                tc = W / WALK_FPS + WALK_TS
            else:
                tc = W / BIKE_FPS + (BIKE_MARGIN if (j, p) not in C.stopped else BIKE_START)
            rows.append([volume_limit(tc), vt, vo])
        if rows:
            out.append([j, t, rows])
    return out


def hits_from_table(table, cross_v, factor, n):
    """hits() from a crossing_table(), with factor[k] the traffic factor on block k: trips meeting a stressful
    crossing, per approach block."""
    hit = [0.0] * n
    for j, t, rows in table:
        ok = 1.0
        for lim, vt, vo in rows:
            if lim < 0:
                ok = 0.0
                continue
            vols = [cross_v[k] * factor[k] for k in vt]
            ov = [cross_v[k] * factor[k] for k in vo]
            vols += [sum(ov) / 2.0] if len(ov) > 1 else ov
            if max(vols) > lim:
                ok = 0.0
        if ok < 1.0:
            hit[j] += t
    return hit


def street_arms(g, pairs):
    """A crossed street group g (block indexes at one corner) as arms: a divided street's two carriageways are one
    arm, every other block an arm of its own. Two blocks pair when either is the other's pairs entry, since a
    carriageway split into more blocks than its partner leaves the map one-sided (divided_pairs() keeps the last)."""
    arms, done = [], set()
    for k in sorted(g):
        if k in done:
            continue
        q = next((q for q in sorted(g) if q != k and q not in done and (pairs.get(k) == q or pairs.get(q) == k)), None)
        arm = [k] + ([q] if q is not None else [])
        done.update(arm)
        arms.append(arm)
    return arms


def arm_vehicles(arm, pairs, vol):
    """Two-way vehicles an hour crossing one arm, or None. The traffic layer gives each carriageway of a divided pair
    the pair's two-way total, so a pair's volume counts once (the larger of its two figures), and a carriageway met
    without its partner carries one direction of it, half."""
    v = [vol[k] for k in arm if k in vol]
    if not v:
        return None
    return max(v) / 2.0 if len(arm) == 1 and arm[0] in pairs else max(v)


def arm_lanes_volume(B, g, pairs, vol):
    """(lanes, two-way vehicles an hour or None) of a crossed street group at a corner: lanes added within a divided
    pair and the widest arm taken, volume per arm_vehicles() and the busiest arm taken. vol: {block: vehicles}."""
    lanes, vols = [], []
    for arm in street_arms(g, pairs):
        lanes.append(sum(B["lanes"][k] for k in arm))
        v = arm_vehicles(arm, pairs, vol)
        if v is not None:
            vols.append(v)
    return max(lanes), (max(vols) if vols else None)


def divided_pairs(blocks, traffic_rows):
    """{block index: other carriageway's index} from the traffic layer's divided_with."""
    ix = {c: i for i, c in enumerate(blocks["cnn"])}
    out = {}
    for r in traffic_rows:
        i, j = ix.get(r["cnn"]), ix.get(r.get("divided_with"))
        if i is not None and j is not None and i != j:
            out[i], out[j] = j, i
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
