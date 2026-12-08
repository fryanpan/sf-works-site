"""The one wait rule for walking and biking through a corner: the seconds a walker or rider waits at a signal, or at a stop sign whose cross street is busy, and nothing anywhere else.

Bryan, 2026-12-08 (sf-works docs/decisions/street-safety.md, "Drop intersection comfort scores; intersections add wait
time only"): "The only thing we can use from intersections is to simulate accurately how long people biking and
walking wait at each intersection that has a signal, or a stop sign where there's enough traffic." A corner sets no
comfort share; it only adds time. tools/travel/convenience-map.py's crossing_delays() reads this module for both of its
graphs (walk and bike), so the two layers share the rule.

SIGNAL  Walkers go on the parallel green, as riders do. The wait is the HCM uniform delay at low volume for a
  random arrival, d = (C - g)^2 / (2 C), with C the cycle and g the green the walker or rider moves on (Highway
  Capacity Manual 6th ed., eq. 19-20 at X near 0, and its pedestrian delay, eq. 19-71 [model knowledge — verify]).
  C and g come from Bryan's six timed crossings at three signals (data/field-checks/signal-timings-2026-12-08.json,
  calibrate()): at each signal, the two crossings' observed walker intervals are the two streets' parallel greens,
  the cycle is their sum, and the street with the longer interval is taken as the corner's busier street (MAIN_SHARE)
  [inference — mine: the file names no volumes]. C is the mean over the three signals, MAIN_SHARE the mean share of
  the longer interval. The cycle leaves out yellow and all-red, so it is a little short and the waits err low, which
  errs toward access (the 2026-12-08 rule). A walker's interval includes any head start the signal gives
  (leading pedestrian interval); a rider moves on the vehicle green, which is the walker's interval less that head
  start. The file notes one head start, about 1 s, at Broderick & McAllister; with no citywide list of which signals
  lead, the head start enters as the field mean per crossing (HEAD_START_S) [assumption — ours].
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
STOP_S = 5.0
STOP_MIN_VPH = 300.0


def calibrate(path=FIELD):
    """(cycle_s, main share of the walker's interval, mean head start per crossing in s) from the field timings: the
    crossings paired by signal (the same two streets), each signal's cycle the sum of its two walker intervals."""
    with open(path, encoding="utf-8") as f:
        rows = json.load(f)["crossings"]
    by = {}
    for r in rows:
        by.setdefault(frozenset((r["street_crossed"], r["at"])), []).append(r)
    cycles, shares = [], []
    for key in sorted(by, key=sorted):
        pair = by[key]
        if len(pair) != 2:
            raise ValueError("signal %s has %d timed crossings, not 2" % (sorted(key), len(pair)))
        a, b = sorted(float(r["observed_s"]) for r in pair)
        cycles.append(a + b)
        shares.append(b / (a + b))
    leads = [lead_s(r.get("notes")) for r in rows]
    return (round(sum(cycles) / len(cycles), 2), round(sum(shares) / len(shares), 4),
            round(sum(leads) / len(leads), 3))


def lead_s(note):
    """Seconds of head start a field note gives ("walkers lead by about 1 s"), else 0."""
    import re
    m = re.search(r"lead by about (\d+(?:\.\d+)?) s", note or "")
    return float(m.group(1)) if m else 0.0


CYCLE_S, MAIN_SHARE, HEAD_START_S = calibrate()


def green_s(mode, along_main):
    """Seconds of green a walker or rider moving along the corner's busier street (along_main) or the other one has."""
    g = CYCLE_S * (MAIN_SHARE if along_main else 1.0 - MAIN_SHARE)
    return g if mode == "walk" else g - HEAD_START_S


def signal_wait_s(mode, along_main):
    """Mean seconds waited at a signal: (C - g)^2 / (2 C)."""
    return (CYCLE_S - green_s(mode, along_main)) ** 2 / (2.0 * CYCLE_S)


def stop_wait_s(cross_vph):
    """Seconds waited at a stop sign whose cross street carries cross_vph vehicles an hour."""
    return STOP_S if cross_vph is not None and cross_vph >= STOP_MIN_VPH else 0.0


def wait_s(mode, control, along_main=False, cross_vph=0.0):
    """The wait at one corner: control "signal", "stop" or anything else (none)."""
    if control == "signal":
        return signal_wait_s(mode, along_main)
    if control == "stop":
        return stop_wait_s(cross_vph)
    return 0.0


def params():
    """The rule as the routing steps record it."""
    return {"cycle_s": CYCLE_S, "main_share": MAIN_SHARE, "head_start_s": HEAD_START_S, "stop_s": STOP_S,
            "stop_min_vph": STOP_MIN_VPH, "source": "data/field-checks/signal-timings-2026-12-08.json",
            "waits_s": {m: [round(signal_wait_s(m, True), 2), round(signal_wait_s(m, False), 2)]
                        for m in ("walk", "bike")}}
