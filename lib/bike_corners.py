"""Who a corner suits when someone bikes across it: Peter Furth's crossing levels, in three classes. A trial layer for the
Comfort Map and corridor maps only. Nothing that counts trips may read it (tools/travel/tests/test_bike_corners_kept_out.py).
Standard library only.

The method is Furth's Crossing Level of Traffic Stress (2026), levels 1 to 4,
https://peterfurth.sites.northeastern.edu/crossing-level-of-traffic-stress-criteria/ [primary, read 2026-12-20 and
2026-12-23], and the draft paper it comes from. CLASS folds the levels into what the map draws: "fine" (1 and 2, his
"children and all riders" and "most adults"), "confident" (3) and "assertive" (4).

No signal, and the cross street's traffic doesn't stop (Exhibit 2): the crossed street's lanes, its two-way vehicles a day,
its 85th percentile speed and any crossing island. NO_ISLAND and ISLAND are his table. Unit: one crossing of one leg. A
corner shows its hardest crossing.
  Edges: Exhibit 2 prints a volume at each step without saying which side it falls on. Exhibit 3 writes "≤ 8,000" for
  the calmer side, so a volume exactly on a step takes the calmer level here.
  Priority: "priority approaches (where the cross street has to stop or yield) have no crossing stress (xLTS = 1)".
  Islands: "A crossing island cannot increase xLTS", so a crossing with one takes the lower of the two columns. An
  island whose depth nobody has recorded takes the column for under 6 feet, the smaller credit.
  Paths: his Exhibit 3 covers a path crossing a street with one lane each way. Without a flashing beacon it gives
  level 1 up to 8,000 a day, which Exhibit 2 already gives to 9,000, so Exhibit 2 serves both. With one it gives
  level 1 at any volume up to 38 mph (trail_level()). An island helps a path's crossing as it does any other.
  Traffic nobody counted: the class comes from the estimate itself. Each estimate also has a range (daily_range()), and
  the corner's details say so where the range reaches another class.

Signals (Exhibit 1): "By default, xLTS = 1 for all signalized crossings unless a trigger applies". Long crossings, many
turning cars, right turns over 15 mph and waiting partway raise one to 2. Only right turns over 22 mph (35 km/h) raise one
to 3, and nothing raises one to 4. We hold no right turn speeds, so every signal is "fine" and its details state the
assumption. That holds for a planned signal too (the city's May 2024 list), whose details say it was only planned then.

All-way stops: Furth doesn't name them. We treat them as fine, whatever the lanes, as PeopleForBikes' Bicycle Network
Analysis does: it rates a crossing low stress at a signal or an all-way stop before it looks at lanes (CITE_BNA)
[primary, read 2026-12-23]. Oregon DOT's manual ranks the two together, above a two-way stop (APM v2, 14.3.2) [primary,
read 2026-12-23]. No method we found scores an all-way stop by its lanes.

Not rated, a grey dot: freeway ramps, which have a table of their own that needs each ramp's shape; corners where the city's
stop sign list looks incomplete (stops_incomplete()); and corners with nothing to cross where that list has a sign on a
street our one-way data says only leads away, since a hard crossing may be hidden there.
Nothing to cross, a hollow ring: streets meet, and none of them is one a bike has to cross, mostly where a one-way street
only leads away. No mark: a street that meets only stairs or a path, changes its name or ends.
"""
import bisect

CITE_LEVEL = "https://peterfurth.sites.northeastern.edu/crossing-level-of-traffic-stress-criteria/"
CITE_BNA = ("https://github.com/PeopleForBikes/brokenspoke-analyzer/blob/main/packages/lib/src/bna/lib/scripts/sql/"
            "stress/stress_tertiary_ints.sql")
CITE_POINTS = "https://data.sfgov.org/d/k6qg-djmi"

CLASS = {1: "fine", 2: "fine", 3: "confident", 4: "assertive"}
RANK = ("fine", "confident", "assertive")   # easiest first
FAST_MPH = 38        # Exhibit 2 splits at 38 mph, 85th percentile
DEEP_FT = 6          # an island deep enough to wait on
FEW_LANES = 3        # 1 to 3 lanes, against 4 or more

# Exhibit 2: the vehicles a day above which a crossing leaves level 1, 2 and 3. None: never reaches the next level.
# A column whose lowest level is 2 starts at -1, so any volume is past level 1.
NO_ISLAND = {
    # (over 38 mph, 4 or more lanes)
    (False, False): (9000, 17000, None),
    (False, True): (6000, 12000, 19000),
    (True, False): (6000, 12000, 18000),
    (True, True): (-1, 10000, 14000),
}
ISLAND = {
    # (over 38 mph, at least 6 ft deep)
    (False, True): (12000, 24000, None),
    (False, False): (6000, 24000, None),
    (True, True): (8000, 17000, None),
    (True, False): (-1, 17000, None),
}
TRAIL_MPH = 38       # Exhibit 3: a beacon gives level 1 up to this speed


def _level(steps, adt):
    return 1 + bisect.bisect_left([s for s in steps if s is not None], adt)


def crossing_level(lanes, adt, mph, island=None):
    """Exhibit 2's level for crossing a street of `lanes` through lanes with `adt` vehicles a day both ways and an 85th
    percentile speed of `mph`. island: None for none, its depth in feet, or "unknown" where its depth isn't recorded."""
    if not lanes or lanes < 1 or adt is None or adt < 0 or mph is None:
        raise ValueError("lanes, vehicles a day and speed are all needed")
    fast = mph > FAST_MPH
    plain = _level(NO_ISLAND[(fast, lanes > FEW_LANES)], adt)
    if island is None:
        return plain
    deep = island != "unknown" and island >= DEEP_FT
    return min(plain, _level(ISLAND[(fast, deep)], adt))


def trail_level(lanes, adt, mph, beacon=False, island=None):
    """A path with no street beside it crossing a street: Exhibit 3 where its beacon row applies, else Exhibit 2."""
    if beacon and lanes <= 2 and mph <= TRAIL_MPH:
        return 1
    return crossing_level(lanes, adt, mph, island)


def daily_range(adt, kind, main, err, low=None, high=None):
    """(low, high) vehicles a day for a figure nobody counted, or None where no range is published for its kind.
    kind "model" (SF-CHAMP scaled to counts): the middle half of the counted blocks' misses, from
    out/hin-cut-through/summary.json. err["main"] is the typical factor the figure is off by on main streets, either
    way; err["res"] is the estimate over the count at its quartiles on residential streets.
    Any other kind: the range its own method published (low, high), widened to hold the figure."""
    if kind == "model":
        lo, hi = (adt / err["main"], adt * err["main"]) if main else (adt / err["res"][1], adt / err["res"][0])
    elif low is not None and high is not None:
        lo, hi = low, high
    else:
        return None
    return min(lo, adt), max(hi, adt)


def corner_result(crossings, control, pending=False, stops_missing=False, ramp=False, disagree=False, meet=True):
    """(result, basis) for one corner. crossings: [{"level": 1 to 4 or None, ...}], one per street crossed. control:
    "signal", "all_way", "side_stop" or "uncontrolled". pending: the city's list has a signal planned here.
    stops_missing: stops_incomplete(). The last three count only where there's no crossing. ramp: a freeway ramp joins
    here. disagree: the stop sign and one-way lists disagree here. meet: streets_meet(). result: a class in RANK, "none"
    (not rated), "empty" (nothing to cross) or "off" (not a corner, so no mark). basis: the BASIS code that says why. A signal and an all-way stop are rated even where our streets show no crossing, since a
    rider stops there whatever they cross."""
    if control == "signal":
        return "fine", "signal"
    if control == "all_way":
        return "fine", "all_way"
    if not crossings:
        if ramp:
            return "none", "ramp"
        if disagree:
            return "none", "lists_disagree"
        return ("empty", "no_crossing") if meet else ("off", "no_corner")
    if pending:
        return "fine", "pending"
    if stops_missing:
        return "none", "stop_missing"
    if any(c.get("why") == "ramp" for c in crossings):
        return "none", "ramp"
    return CLASS[max(c["level"] for c in crossings)], "crossing"


def stops_incomplete(streets):
    """streets: [(approaches with a stop sign on the city's list, approaches cars arrive on)], one per street. True
    where two or more streets meet, every one has a stop sign on the list and at least one approach has none: most
    likely an all-way stop with a sign missing from the list, and who goes first can't be read from it."""
    s = [x for x in streets if x[1]]
    return len(s) > 1 and all(a > 0 for a, _n in s) and any(a < n for a, n in s)


def streets_meet(legs):
    """legs: the street name of each block at a corner, stairs and paths left out. True where at least two streets meet;
    two blocks alone are one street that changes its name."""
    return len(legs) > 2 and len(set(legs)) > 1


BASIS = ("signal", "all_way", "pending", "crossing", "stop_missing", "lists_disagree", "ramp", "no_crossing", "no_corner")
