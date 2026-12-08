"""The one wait rule for walking and biking through a corner: the seconds a walker or rider waits at a signal, or at a stop sign whose cross street is busy, and nothing anywhere else.

Bryan, 2026-12-08 (sf-works docs/decisions/street-safety.md, "Drop intersection comfort scores; intersections add
wait time only"): "The only thing we can use from intersections is to simulate accurately how long people biking and
walking wait at each intersection that has a signal, or a stop sign where there's enough traffic." A corner sets no
comfort share; it only adds time. tools/travel/convenience-map.py's crossing_delays() reads this module for both of its
graphs (walk and bike), so the two layers share the rule.

SIGNAL  Walkers go on the parallel green, as riders do, so crossing a street means waiting for the other street's
  green. The wait is the HCM uniform delay at low volume for a random arrival, d = (C - g)^2 / (2 C), with C the
  cycle and g the green the walker or rider moves on (Highway Capacity Manual 6th ed., eq. 19-20 at X near 0, and its
  pedestrian delay, eq. 19-71 [model knowledge — verify]).
  g: no public data gives each signal's timing, so every signal gets SFMTA's minimum safe crossing time for the width
  of the street crossed, and no head start (Bryan, 2026-12-08, sf-works docs/decisions/street-safety.md, "Signal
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
  with W the crossed street's curb-to-curb width in feet. The slide doesn't say where the distance is measured from;
  curb to curb is the shortest reading, so the time errs short [assumption — ours]. The green is that whole time,
  walk through the countdown, since the slide counts both up to the cross street's green. A rider moves on the same
  green (no head start, HEAD_START_S = 0), so a walker and a rider crossing the same street wait the same.
  W: data/extract/curb-widths/curb-widths.json (tools/street-safety/curb-widths.py: DataSF h8n7-e4ns right of way
  less 4g86-grxu sidewalks, both 2014 surveys), the widest arm of the crossed street at the corner, a divided
  street's two carriageways added. A block with no width on file, or one under MIN_FT_PER_LANE a lane (or under
  MIN_TWO_WAY_FT on a two-way street), takes lanes x LANE_FT + PARK_FT, lib/calm.py's figure for a street with none.
  C: the cycle from Bryan's six timed crossings at three signals (data/field-checks/signal-timings-2026-12-08.json,
  calibrate()): each signal's cycle is the sum of its two crossings' observed walker intervals, and C their mean. The
  minimum greens sum to less than that cycle, so the waits err long, as "conservatively short" crossing times do.
  Every minimum crossing time is at or below Bryan's six timings (lib/tests/test_corner_waits.py).
STOP    A stop sign adds STOP_S only where the cross street carries STOP_MIN_VPH vehicles an hour or more (Bryan,
  2026-12-08: "a stop sign where there's enough traffic"; 300 an hour is the minor-street figure the Contra Costa
  bicycle stress tables use, CPBS_MINOR_VPH in the old signal model). STOP_S is our assumption, the 5 s the build
  carried for every stopped bike approach [assumption — ours]. A walker and a rider take the same wait.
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
LANE_FT, PARK_FT = 11.0, 16.0                  # lib/calm.py LANE_FT, PARK_FT: the width of a street with no figure
MIN_FT_PER_LANE, MIN_TWO_WAY_FT = 10.0, 20.0   # narrower is a polygon or sidewalk error
STOP_S = 5.0
STOP_MIN_VPH = 300.0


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


def green_s(mode, crossed_ft):
    """Seconds of green a walker or rider has to cross a street crossed_ft wide: the minimum crossing time (a rider's
    less the head start, which is 0), never more than the cycle."""
    g = crossing_s(crossed_ft) - (HEAD_START_S if mode == "bike" else 0.0)
    return min(max(g, 0.0), CYCLE_S)


def signal_wait_s(mode, crossed_ft):
    """Mean seconds waited at a signal to cross a street crossed_ft wide: (C - g)^2 / (2 C)."""
    return (CYCLE_S - green_s(mode, crossed_ft)) ** 2 / (2.0 * CYCLE_S)


def stop_wait_s(cross_vph):
    """Seconds waited at a stop sign whose cross street carries cross_vph vehicles an hour."""
    return STOP_S if cross_vph is not None and cross_vph >= STOP_MIN_VPH else 0.0


def wait_s(mode, control, crossed_ft=None, cross_vph=0.0):
    """The wait at one corner: control "signal" (crossing a street crossed_ft wide), "stop" or anything else (none)."""
    if control == "signal":
        return signal_wait_s(mode, crossed_ft)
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


def block_width_ft(cnn, lanes, one_way=False, ft=None):
    """(curb-to-curb feet, "row" or "lanes") for one block: its curb-widths figure, else lanes x 11 ft + 16 ft."""
    w = (widths() if ft is None else ft).get(str(cnn))
    lanes = float(lanes or 0)
    if w is not None and w >= MIN_FT_PER_LANE * lanes and (one_way or w >= MIN_TWO_WAY_FT):
        return float(w), "row"
    return LANE_FT * lanes + PARK_FT, "lanes"


def street_width_ft(legs, width_of, pairs=None):
    """The crossed street's width at a corner: legs are its blocks there, width_of(block) a block's feet. A divided
    street's two carriageways (pairs: {block: other carriageway}) are one arm, their widths added; the widest arm."""
    pairs = pairs or {}
    legs = sorted(legs)
    done, arms = set(), []
    for k in legs:
        if k in done:
            continue
        q = next((q for q in legs if q != k and q not in done and (pairs.get(k) == q or pairs.get(q) == k)), None)
        arm = [k] + ([q] if q is not None else [])
        done.update(arm)
        arms.append(sum(width_of(x) for x in arm))
    return max(arms) if arms else 0.0


def params():
    """The rule as the routing steps record it."""
    return {"cycle_s": CYCLE_S, "walk_min_s": WALK_MIN_S, "clear_fps": CLEAR_FPS, "total_fps": TOTAL_FPS,
            "head_start_s": HEAD_START_S, "stop_s": STOP_S, "stop_min_vph": STOP_MIN_VPH,
            "width_fallback_ft": [LANE_FT, PARK_FT],
            "source": {"cycle": "data/field-checks/signal-timings-2026-12-08.json", "crossing": SFMTA_SOURCE,
                       "widths": "data/extract/curb-widths/curb-widths.json"}}
