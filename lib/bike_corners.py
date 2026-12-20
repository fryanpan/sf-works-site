"""How comfortable a corner is to ride through: two published measures, kept apart. A trial layer for the Comfort Map and
corridor maps only. Nothing that counts trips may read it (tools/travel/tests/test_bike_corners_kept_out.py).
Standard library only.

1. LEVEL, 1 to 4: who a crossing suits, where riders cross a street whose traffic doesn't stop and there's no signal.
   Peter Furth's Crossing Level of Traffic Stress (2026), Exhibit 2,
   https://peterfurth.sites.northeastern.edu/crossing-level-of-traffic-stress-criteria/ [primary, read 2026-12-20], and
   the draft paper it comes from, section 4.2 and Figure 2. Its inputs are the crossed street's lanes, its two-way
   vehicles a day, its 85th percentile speed, and any crossing island. NO_ISLAND and ISLAND are his table.
   Unit: one crossing of one leg. A corner shows its hardest crossing, as the walking grades do.
   Edges: Exhibit 2 prints a volume at each step without saying which side it falls on. Exhibit 3 writes "≤ 8,000" for
   the calmer side, so a volume exactly on a step takes the calmer level here.
   Priority: "priority approaches (where the cross street has to stop or yield) have no crossing stress (xLTS = 1)".
   All-way stops: he doesn't name them. Read literally that sentence would make every one level 1, since the cross
   street has to stop, but there the rider has to stop too and isn't on a priority approach. So they aren't scored.
   Islands: "A crossing island cannot increase xLTS", so a crossing with one takes the lower of the two columns. An
   island whose depth nobody has recorded takes the column for under 6 feet, the smaller credit.
   Paths: his Exhibit 3 covers a path crossing a street with one lane each way. Without a flashing beacon it gives
   level 1 up to 8,000 a day, which Exhibit 2 already gives to 9,000, so Exhibit 2 serves both. With one it gives
   level 1 at any volume up to 38 mph (trail_level()). An island helps a path's crossing as it does any other.
   Traffic nobody counted: each estimate has a range (daily_range()), and a crossing whose range crosses a step shows
   the levels at both ends, "Level 1 to 2", never the middle one alone.
   Ramps: freeway ramps have their own table, which needs each ramp's shape. We don't have that, so they aren't scored.

2. SHARE, a percent of people: signals with a design people rated on video. Portland State University,
   Contextual Guidance at Intersections for Protected Bicycle Lanes (NITC-RR-987), Table 5-3,
   https://nacto.org/wp-content/uploads/Part-IV-Section-3-Citation-1-3_-Contextual-Guidance-at-Intersections.pdf
   [primary, read 2026-12-20]: the share of ratings "very or somewhat comfortable", from 277 people who weren't a
   representative sample. "No interaction" clips could show a turning car up ahead; in "interaction" clips the rider and
   a turning car had to deal with each other. SURVEY has both.
   It covers signals, with a one-way protected bike lane and cars turning right: it "did not [include] left-turning
   traffic, pedestrians, or two-way configurations" (8.1). survey_fit() holds a design to that.
   A bike signal's 67% is for a bike light with its own green. The city's list doesn't say which have one, so those
   corners show as unknown.
   A protected corner isn't a protected intersection: the list records an island at one corner of the crossing, which
   shields one direction of travel, and nothing about the set-back crossing the filmed design had. So it takes no share.
   The protected intersection people rated is one site, 300 South and 200 West in Salt Lake City: curbs and planters, a
   corner island, and the bike lane bent away from traffic (Figure 3-2, Table 3-1). So "protected" needs a record that
   ours is built with curbs, and Valencia's isn't: SFMTA's are "paint, safe-hit posts, and black and yellow speed bumps"
   (CITE_VALENCIA, page 13) [primary, read 2026-12-20].
   A row on the city's list older than the newest change to the bike lane there describes a design that may be gone, so
   it takes no share (survey_fit()'s "stale").

The two never mix: a level is never turned into a percent, and no average is taken across them.
"""
import bisect

CITE_LEVEL = "https://peterfurth.sites.northeastern.edu/crossing-level-of-traffic-stress-criteria/"
CITE_SHARE = ("https://nacto.org/wp-content/uploads/Part-IV-Section-3-Citation-1-3_-Contextual-Guidance-at-"
              "Intersections.pdf")
CITE_POINTS = "https://data.sfgov.org/d/k6qg-djmi"
CITE_VALENCIA = "https://www.sfmta.com/media/41107/download"

LEVELS = {1: "Children", 2: "Most adults", 3: "Confident riders", 4: "Only the most assertive"}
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

# Table 5-3, percent "very or somewhat comfortable": without and with a turning car to deal with
SURVEY = {
    "protected": {"label": "Protected intersection", "alone": 72, "turning": 63},
    "mixing": {"label": "Mixing zone", "alone": 37, "turning": 37},
}
BIKE_SIGNAL_SHARE = 67   # Table 5-3, "Total" only: bikes and turning cars go at different times, so there's one figure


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


def survey_fit(signal, one_way_lane, right_turn, stale=False, curbs=True):
    """None where Table 5-3's ratings cover an approach, else the code of the first reason they don't. stale: the bike
    lane changed after the city listed the design. curbs: for a protected intersection, True where it's on record as
    built with curbs, False as paint and posts, None where nothing says."""
    if stale:
        return "stale"
    if curbs is not True:
        return "posts" if curbs is False else "build"
    if not signal:
        return "no_signal"
    if not one_way_lane:
        return "no_lane"
    if not right_turn:
        return "no_right_turn"
    return None


def corner_result(crossings, control, designs=(), pending=False, stops_incomplete=False):
    """One corner's result. crossings: [{"level": 1 to 4 or None, ...}], one per street crossed. control: "signal",
    "all_way", "side_stop" or "uncontrolled". designs: [{"kind": "protected", "mixing", "bike_signal" or "corner",
    "why": None or survey_fit()'s code}]. pending: the city's list has a signal planned here.
    stops_incomplete: every street has a stop sign on the city's list, but not on every approach (stops_incomplete()).
    Returns {"kind": "level", "level": n}, {"kind": "share", "design", "alone", "turning"} or {"kind": "none", "why"}."""
    if control == "signal":
        rated = sorted((d["kind"] for d in designs if d["kind"] in SURVEY and d["why"] is None),
                       key=lambda k: (SURVEY[k]["turning"], k))
        if rated:   # two rated designs: the less comfortable one, as a corner shows its hardest crossing
            s = SURVEY[rated[0]]
            return {"kind": "share", "design": rated[0], "alone": s["alone"], "turning": s["turning"]}
        kinds = {d["kind"] for d in designs}
        if "bike_signal" in kinds:
            return {"kind": "none", "why": "bike_signal"}
        for code in ("stale", "posts", "build"):
            if any(d["why"] == code for d in designs):
                return {"kind": "none", "why": code}
        for kind, why in (("corner", "part"), ("protected", "misfit"), ("mixing", "misfit")):
            if kind in kinds:
                return {"kind": "none", "why": why}
        return {"kind": "none", "why": "signal"}
    if pending:
        return {"kind": "none", "why": "pending"}
    if control == "all_way":
        return {"kind": "none", "why": "all_way"}
    if stops_incomplete:
        return {"kind": "none", "why": "stop_missing"}
    lv = [c["level"] for c in crossings if c.get("level")]
    if any(c.get("why") == "ramp" for c in crossings):
        return {"kind": "none", "why": "ramp"}
    if not lv:
        return {"kind": "none", "why": "no_crossing"}
    return {"kind": "level", "level": max(lv)}


def stops_incomplete(streets):
    """streets: [(approaches with a stop sign on the city's list, approaches cars arrive on)], one per street. True
    where two or more streets meet, every one has a stop sign on the list and at least one approach has none: most
    likely an all-way stop with a sign missing from the list, and who goes first can't be read from it."""
    s = [x for x in streets if x[1]]
    return len(s) > 1 and all(a > 0 for a, _n in s) and any(a < n for a, n in s)


WHY = {
    "stale": "The city's list predates the latest rebuild here, so we don't know if this design is still there.",
    "posts": "Its protected corners are paint and plastic posts. The survey rated one built with curbs.",
    "build": "The survey rated a protected intersection built with curbs. We don't know how this one is built.",
    "stop_missing": "Every street here has a stop sign on the city's list, but one approach has none. One may be missing, so we can't say who goes first.",
    "signal": "It has a signal. Scoring one needs counts of turning cars, which we don't have yet.",
    "bike_signal": "It has a bike signal, but the city's list doesn't say whether bikes get their own green.",
    "part": "Only some of its corners are protected. The survey rated a fully protected intersection.",
    "misfit": "The survey only covers one-way protected bike lanes where cars turn right.",
    "all_way": "Everyone stops here. The method doesn't cover all-way stops.",
    "pending": "The city's 2024 list had a signal planned here, so we don't know what's there today.",
    "ramp": "It crosses a freeway ramp, which needs a separate rule.",
    "no_crossing": "We have no street here that a bike would have to cross.",
}
