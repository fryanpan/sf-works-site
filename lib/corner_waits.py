"""The one wait rule for walking and biking through a corner: the seconds a walker or rider waits at a signal, or at a stop sign whose cross street is busy, and nothing anywhere else.

Bryan, 2026-12-08 (sf-works docs/decisions/street-safety.md, "Drop intersection comfort scores; intersections add
wait time only"): "The only thing we can use from intersections is to simulate accurately how long people biking and
walking wait at each intersection that has a signal, or a stop sign where there's enough traffic." A corner sets no
comfort share; it only adds time. tools/travel/convenience-map.py's crossing_delays() reads this module for both of its
graphs (walk and bike), so the two layers share the rule. The Comfort Map's walking grade reads the same Corners
object for each crossing's wait and feeds it to the HCM delay term at a signal, so comfort and convenience give the
same wait at the same corner (lib/tests/test_comfort_convenience_waits.py).

SIGNAL  Walkers and riders go on the parallel phase, so crossing a street means waiting for the other street's phase.
  The wait for a random arrival is d = (C - g)^2 / (2 C), with C the cycle and g the time in it one may start: for a
  rider the phase's green (the Highway Capacity Manual's uniform delay at low volume), for a walker the effective
  walk time, the WALK interval plus 4 s (the HCM's pedestrian delay with its effective walk time, Highway Capacity
  Manual 6th ed., chapter 19 [model knowledge — verify]: we couldn't open the HCM, which is sold, not published, so
  the form and the 4 s are from memory and need checking against the manual). Under SFMTA's minimum settings a walker
  may start only in the WALK interval of the crossing (walk_s() of the street crossed, 4 s on most streets); the
  rest of the phase is the countdown and then the cars' green alone (the Fable review, 2026-12-08).
  g: no public data gives each signal's timing, so every signal's minor street gets SFMTA's minimum safe crossing
  time for the major street's width, the major street the rest of the cycle, and no head start (Bryan, 2026-12-08, sf-works docs/decisions/street-safety.md, "Signal
  crossing times: SFMTA's minimum, no head start": "No, we just don't have this data. Assume SFMTA's minimal safe
  settings for crossing times (conservatively short)"). SFMTA's rule is on the slide "How Pedestrian Signals are
  Timed in San Francisco" in "Pedestrian Countdown Signals in San Francisco" (James Shahamiri, SFMTA Sustainable
  Streets, EMSC meeting 2018-06-27, https://www.sfmta.com/media/13312/download [primary — read 2026-12-08]): "WALK
  interval / 4 second minimum"; "Pedestrian clearance interval / Start of countdown to cross street green ... San
  Francisco recently adopted a slower speed of 3.0 feet per second"; "Total pedestrian crossing time / Start of WALK
  through cross street green ... San Francisco uses a walk speed of 2.5 feet per second, adopted in 2000". SFMTA's
  accessibility needs assessment (https://sfmta.com/accessibility-strategy-needs-assessment-2024/streets-capital-
  projects/12-accessible-pedestrian-signals [primary — read 2026-12-08]) says 92% of its 1,292 signals "meet the walk
  speed 3.0 standard". The shortest phase that meets all three is
      walk_s(W) = max(WALK_MIN_S, W / TOTAL_FPS - W / CLEAR_FPS),  clear_s(W) = W / CLEAR_FPS,
      crossing_s(W) = walk_s(W) + clear_s(W) = max(4 + W / 3.0, W / 2.5)
  with W the curb-to-curb width in feet of the street walked across. The slide doesn't say where the distance is
  measured from; curb to curb is the shortest reading, so the time errs short [assumption — ours].
  Phases (corner_timing()): each signal is two phases, the major street's and the minor street's. The major street is
  the wider one at the corner (ties: the higher centerline class, then the busier); every other street is minor.
    minor green  g_min = crossing_s(W_major): just long enough for walkers to cross the major street, the
                 conservatively short setting Bryan asked for.
    major green  g_maj = C - g_min - 2 x CLEARANCE_S: the rest of the cycle, after each phase's yellow and all-red.
    floor        g_maj may not drop below crossing_s(W_minor), the time to walk across the widest minor street, nor
                 below g_min, so the major street never gets the shorter green; where it would, the cycle grows to
                 g_min + max(crossing_s(W_minor), g_min) + 2 x CLEARANCE_S.
  CLEARANCE_S = 4 s a phase, a 3 s yellow plus a 1 s all-red [assumption — ours]: 3 s is the shortest yellow the
  California MUTCD allows and the one it gives a 25 mph approach (Table 4D-102 [model knowledge — verify]); Bryan
  timed a 1 s all-red at Broderick and McAllister (data/field-checks/signal-timings-2026-12-08.json).
  Walkers and riders go on the phase of the street they travel along (walkers crossing the major street on the minor
  phase, and the reverse), with no head start (HEAD_START_S = 0). A walker starts only in the WALK interval and a
  rider anywhere in the green, so a walker waits longer than a rider moving the same way. A move crossing two streets
  waits once, the longer wait.
  W: data/extract/curb-widths/curb-widths.json (tools/street-safety/curb-widths.py: DataSF h8n7-e4ns right of way
  less 4g86-grxu sidewalks, both 2014 surveys), the widest arm of each street at the corner. A divided street is a
  two-stage crossing: its widest carriageway alone, the median left out, and a carriageway no wider than its lanes x
  LANE_FT + PARK_FT, since the polygons give some carriageways part of the median [assumption — ours: the short
  side; walkers there may in fact have to cross in one go]. A block with no width on file, or one under MIN_FT_PER_LANE a lane (or under MIN_TWO_WAY_FT on
  a two-way street), takes lanes x LANE_FT + PARK_FT, lib/calm.py's figure for a street with none.
  C: the cycle from Bryan's six timed crossings at three signals (calibrate()): each signal's cycle is the sum of its
  two crossings' observed walker intervals, and C their mean, 65.7 s. Every minimum crossing time is at or below
  Bryan's six timings (lib/tests/test_corner_waits.py).
STOP    A stop sign adds STOP_S only where the cross street carries STOP_MIN_VPH vehicles an hour or more (Bryan,
  2026-12-08: "a stop sign where there's enough traffic"). The 300 an hour is our own threshold [assumption — ours]:
  it was CPBS_MINOR_VPH in the repo's old signal model, a stand-in we chose there, not a published figure. STOP_S is
  also our assumption, the 5 s the build carried for every stopped bike approach [assumption — ours]. A walker and a
  rider take the same wait.
NONE    An uncontrolled corner adds nothing.
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FIELD = os.path.join(ROOT, "data", "field-checks", "signal-timings-2026-12-08.json")
WIDTHS = os.path.join(ROOT, "data", "extract", "curb-widths", "curb-widths.json")
SFMTA_SOURCE = "https://www.sfmta.com/media/13312/download"
WALK_MIN_S = 4.0       # SFMTA: "WALK interval / 4 second minimum"
CLEAR_FPS = 3.0        # SFMTA: the pedestrian clearance (countdown) at 3.0 ft/s
TOTAL_FPS = 2.5        # SFMTA: the total crossing time, start of WALK to the cross street's green, at 2.5 ft/s
HEAD_START_S = 0.0     # Bryan, 2026-12-08: no head start, since no public data says which signals have one
CLEARANCE_S = 4.0      # a phase's yellow plus all-red, 3 s + 1 s [assumption — ours] (docstring)
LANE_FT, PARK_FT = 11.0, 16.0                  # lib/calm.py LANE_FT, PARK_FT: the width of a street with no figure
MIN_FT_PER_LANE, MIN_TWO_WAY_FT = 10.0, 20.0   # narrower is a polygon or sidewalk error
WALK_EFFECTIVE_EXTRA_S = 4.0   # the HCM's effective walk time: the WALK interval plus 4 s [model knowledge — verify]
STOP_S = 5.0
STOP_MIN_VPH = 300.0   # our threshold for "enough traffic" at a stop sign [assumption — ours], not a published figure


def calibrate(path=FIELD):
    """The cycle in s from the field timings: the crossings paired by signal (the same two streets), each signal's
    cycle the sum of its two walker intervals, the mean over the signals."""
    with open(path, encoding="utf-8") as f:
        rows = json.load(f)["crossings"]
    by = {}
    for r in rows:
        by.setdefault(frozenset((r["street_crossed"], r["at"])), []).append(r)
    cycles = []
    for key in sorted(by, key=sorted):
        pair = by[key]
        if len(pair) != 2:
            raise ValueError("signal %s has %d timed crossings, not 2" % (sorted(key), len(pair)))
        cycles.append(sum(float(r["observed_s"]) for r in pair))
    return round(sum(cycles) / len(cycles), 2)


CYCLE_S = calibrate()


def walk_s(width_ft):
    """SFMTA's minimum WALK interval for a crossing width_ft wide: 4 s, or more where the total at 2.5 ft/s needs it."""
    w = float(width_ft)
    return max(WALK_MIN_S, w / TOTAL_FPS - w / CLEAR_FPS)


def clear_s(width_ft):
    """SFMTA's minimum pedestrian clearance (the countdown) for width_ft, at 3.0 ft/s."""
    return float(width_ft) / CLEAR_FPS


def crossing_s(width_ft):
    """SFMTA's minimum total crossing time for width_ft: walk plus clearance."""
    return walk_s(width_ft) + clear_s(width_ft)


def corner_timing(major_ft, minor_ft, cycle_s=None):
    """(cycle s, major green s, minor green s, whether the cycle grew) at a signal whose major street is major_ft wide
    and widest minor street minor_ft wide (0 with none, a midblock crosswalk)."""
    c = CYCLE_S if cycle_s is None else cycle_s
    g_min = crossing_s(major_ft)
    g_maj = c - g_min - 2.0 * CLEARANCE_S
    floor = max(crossing_s(minor_ft), g_min)
    if g_maj < floor:
        return g_min + floor + 2.0 * CLEARANCE_S, floor, g_min, True
    return c, g_maj, g_min, False


def green_s(mode, along_major, major_ft, minor_ft):
    """Seconds of green a walker or rider travelling along the major street (along_major) or a minor one has: the
    phase's green, a rider's less the head start, which is 0."""
    _, g_maj, g_min, _ = corner_timing(major_ft, minor_ft)
    return (g_maj if along_major else g_min) - (HEAD_START_S if mode == "bike" else 0.0)


def start_s(mode, along_major, major_ft, minor_ft):
    """Seconds of the cycle a walker or rider may start in: a rider, the phase's green (green_s()); a walker, the
    effective walk time of the street crossed, its WALK interval plus WALK_EFFECTIVE_EXTRA_S (travelling along the
    major street crosses the minor one, and the reverse)."""
    if mode == "walk":
        return walk_s(minor_ft if along_major else major_ft) + WALK_EFFECTIVE_EXTRA_S
    return green_s(mode, along_major, major_ft, minor_ft)


def signal_wait_s(mode, along_major, major_ft, minor_ft):
    """Mean seconds waited at a signal: (C - g)^2 / (2 C), on the corner's own cycle, g from start_s()."""
    c = corner_timing(major_ft, minor_ft)[0]
    return (c - min(c, start_s(mode, along_major, major_ft, minor_ft))) ** 2 / (2.0 * c)


def stop_wait_s(cross_vph):
    """Seconds waited at a stop sign whose cross street carries cross_vph vehicles an hour."""
    return STOP_S if cross_vph is not None and cross_vph >= STOP_MIN_VPH else 0.0


def wait_s(mode, control, along_major=False, major_ft=0.0, minor_ft=0.0, cross_vph=0.0):
    """The wait at one corner: control "signal" (travelling along the major street or a minor one, the streets major_ft
    and minor_ft wide), "stop" or anything else (none)."""
    if control == "signal":
        return signal_wait_s(mode, along_major, major_ft, minor_ft)
    if control == "stop":
        return stop_wait_s(cross_vph)
    return 0.0


_widths = None


def widths():
    """{cnn: curb-to-curb feet}, read once. Fails loudly when the file is missing, since every signal would otherwise
    quietly take the lanes rule."""
    global _widths
    if _widths is None:
        with open(WIDTHS, encoding="utf-8") as f:
            _widths = json.load(f)["ft"]
    return _widths


def block_width_ft(cnn, lanes, one_way=False, ft=None, divided=False):
    """(curb-to-curb feet, "row" or "lanes") for one block: its curb-widths figure, else lanes x 11 ft + 16 ft. A
    carriageway of a divided street (divided) takes no more than lanes x 11 ft + 16 ft, since the right-of-way
    polygons give some carriageways part of the median (a one-lane carriageway of Geary Blvd files at 74 ft)."""
    w = (widths() if ft is None else ft).get(str(cnn))
    lanes = float(lanes or 0)
    by_lanes = LANE_FT * lanes + PARK_FT
    if w is not None and w >= MIN_FT_PER_LANE * lanes and (one_way or w >= MIN_TWO_WAY_FT):
        if divided and w > by_lanes:
            return by_lanes, "lanes"
        return float(w), "row"
    return by_lanes, "lanes"


def street_width_ft(legs, width_of, pairs=None):
    """The crossed street's width at a corner: legs are its blocks there, width_of(block) a block's feet. A divided
    street's two carriageways (pairs: {block: other carriageway}) are one arm crossed in two stages, so the arm is its
    widest carriageway alone, median left out (the short side, as Bryan's "conservatively short" asks); the widest
    arm."""
    pairs = pairs or {}
    legs = sorted(legs)
    done, arms = set(), []
    for k in legs:
        if k in done:
            continue
        q = next((q for q in legs if q != k and q not in done and (pairs.get(k) == q or pairs.get(q) == k)), None)
        arm = [k] + ([q] if q is not None else [])
        done.update(arm)
        arms.append(max(width_of(x) for x in arm))
    return max(arms) if arms else 0.0


class Corners:
    """The wait rule on one network's corners, the object both layers read: tools/travel/convenience-map.py's
    crossing_delays() for every walk and ride, and the Comfort Map's walking grade for each crossing it grades (its
    signal model's walker wait), so the two give the same wait at the same corner
    (lib/tests/test_comfort_convenience_waits.py).
    blocks: streets.json block columns ("a", "b", "name", "cnn", "lanes", and "cls" where there is one). signal: the
    signal corners. stopped: {(block, corner)} where the block's approach faces a stop sign. mot(block): two-way
    vehicles an hour. pairs: {block: other carriageway} on divided streets. one_way(block). ft: {cnn: feet}, the curb
    widths (default widths())."""

    def __init__(self, blocks, signal, stopped, mot, pairs=None, one_way=None, ft=None):
        self.B, self.signal, self.stopped, self.mot = blocks, signal, stopped, mot
        self.pairs = pairs or {}
        self.one_way = one_way or (lambda k: False)
        self.ft = ft
        self.at = {}
        for i in range(len(blocks["name"])):
            self.at.setdefault(blocks["a"][i], []).append(i)
            self.at.setdefault(blocks["b"][i], []).append(i)
        self._ft, self._timing = {}, {}

    def width(self, k):
        """Block k's curb-to-curb feet (block_width_ft())."""
        if k not in self._ft:
            self._ft[k] = block_width_ft(self.B["cnn"][k], self.B["lanes"][k], self.one_way(k), ft=self.ft,
                                         divided=k in self.pairs)[0]
        return self._ft[k]

    def timing(self, p):
        """(major street's name, its width, the widest minor street's width or 0) at signal p: the major street is
        the widest (ties: the higher centerline class, then the busier)."""
        if p not in self._timing:
            legs = self.at.get(p) or []
            cls = self.B.get("cls")
            names = self.B["name"]
            rank = {}
            for nm in sorted({names[k] for k in legs}):
                ks = [k for k in legs if names[k] == nm]
                rank[nm] = (street_width_ft(ks, self.width, self.pairs), -min(cls[k] for k in ks) if cls else 0,
                            max(self.mot(k) for k in ks))
            major = max(sorted(rank), key=lambda nm: rank[nm])
            self._timing[p] = (major, rank[major][0],
                               max([r[0] for nm, r in rank.items() if nm != major], default=0.0))
        return self._timing[p]

    def street_vph(self, p, keep):
        """The busiest leg at corner p among those keep(leg) picks, vehicles an hour (0 with none)."""
        return max([self.mot(k) for k in self.at.get(p) or [] if keep(k)], default=0.0)

    def control(self, p):
        """"signal", "stop" (some approach at p faces a stop sign) or "none"."""
        if p in self.signal:
            return "signal"
        if any((x, p) in self.stopped for x in self.at.get(p) or []):
            return "stop"
        return "none"

    def walk_s(self, p, names):
        """A walker's wait at corner p crossing the streets named in names: at a signal the longest of their waits
        (crossing the major street is travelling along a minor one, on its WALK interval), at a stop corner 5 s for
        each street crossed that carries STOP_MIN_VPH or more, else 0."""
        ctl = self.control(p)
        if not names or ctl == "none":
            return 0.0
        if ctl == "signal":
            major, wmaj, wmin = self.timing(p)
            return max(signal_wait_s("walk", nm != major, wmaj, wmin) for nm in names)
        return sum(stop_wait_s(self.street_vph(p, lambda x, nm=nm: self.B["name"][x] == nm)) for nm in names)

    def bike_s(self, p, i):
        """A rider's wait coming into corner p on block i: at a signal the wait for its own street's green, at a stop
        where its approach is stopped and the busiest other street carries STOP_MIN_VPH or more, else 0."""
        along = self.B["name"][i]
        if p in self.signal:
            major, wmaj, wmin = self.timing(p)
            return signal_wait_s("bike", along == major, wmaj, wmin)
        if (i, p) in self.stopped:
            return stop_wait_s(self.street_vph(p, lambda x: self.B["name"][x] != along))
        return 0.0


def params():
    """The rule as the routing steps record it."""
    return {"cycle_s": CYCLE_S, "walk_min_s": WALK_MIN_S, "clear_fps": CLEAR_FPS, "total_fps": TOTAL_FPS,
            "clearance_s": CLEARANCE_S, "phases": "minor green the minimum to cross the major street; major the rest",
            "walker_starts": "WALK interval + %g s" % WALK_EFFECTIVE_EXTRA_S,
            "head_start_s": HEAD_START_S, "stop_s": STOP_S, "stop_min_vph": STOP_MIN_VPH,
            "width_fallback_ft": [LANE_FT, PARK_FT],
            "source": {"cycle": "data/field-checks/signal-timings-2026-12-08.json", "crossing": SFMTA_SOURCE,
                       "widths": "data/extract/curb-widths/curb-widths.json"}}
