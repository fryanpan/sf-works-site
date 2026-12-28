#!/usr/bin/env python3
"""Who has crowded commutes: for each Analysis Neighborhood, supervisor district and census tract, the people who rely on transit for their commute and the share of them whose rush-hour commute has a leg at standing room or fuller, AM and PM peak. Writes site/data/muni-crowded-commutes.json, which the Muni dashboard's "Who has crowded commutes" map and the Muni planner's crowded-commute figure read.

    python3 tools/muni/crowded-commutes.py --legs <convenience map build>/muni-legs.json --routes <same>/routes.json \
        --high-schools <same>/high-schools.json
    python3 tools/muni/crowded-commutes.py --check     # the checks on the file on disk
    python3 tools/muni/crowded-commutes.py --update    # the daily refresh's step, after muni-peak

--update rebuilds the crowding from the day's muni-peak.json over the kept routing, so this file's readings cover the
same weekdays as the crowding map's. The routing is the three files above in CC_LEGS (or ~/.local/share/sf-works/
crowded-commutes, on the refresh VM only); it changes only when somebody copies a newer convenience map build there.
Where they are missing it says so and keeps the last files, and pipeline/refresh-freshness.py alerts once those are
old. It reads muni-peak.json first either way, so the orchestrator runs it again whenever that moves, and a day without
the routing doesn't leave it skipped for good.

Light; runs on the Mac. The two inputs are the convenience map build's (tools/travel/convenience-map.py, on a VM, not
tracked): routes.json for every LODES 2023 SF-to-SF commute pair between block groups (home, work, commuters), and
muni-legs.json for the routed itinerary of each pair where transit can compete with the car (R5, departing 8:00 to 8:59 AM
on a weekday, each leg [mode, GTFS route, coordinates, boarding clock, minutes, wait]).

ONE ROUTING BUILD  Bryan, 2026-12-14: "we should be using a common routing model for all routing-based reports so that
  they're all up to date." So --legs is the muni-legs.json of the convenience map build the site ships (convenience-map.py
  --muni-legs, the "legs" step of tools/travel/convenience-map-rerun.py; out/convenience-map/muni-legs.json on the VM
  that ran it), never a separate run. The file records that build as routing (routing_build(): departure, Muni GTFS
  hash and fetch date, OSM extract, rail feeds, the Adjuster key, the pairs routed, and an id hashing them), and the
  flows and schools files carry its id. A build or --check fails when the id is not the one in the convenience map's
  page data (site/data/convenience-map/data.json params.muni_waits.adjust.legs), so a rebuilt convenience map fails
  this file's check and site/tests/muni-crowded-routing-build-test.mjs until this file is rebuilt on its legs.
BART AND CALTRAIN  That build routes on Muni's timetables plus BART's and Caltrain's (--rail both), so a commute whose
  fastest trip is BART rides BART here, and only its Muni legs (a feeder bus to the station) reach a Muni line. A BART
  or Caltrain leg is named "BART" or "Caltrain" in every file (line_name()), counts in ride minutes and in rail (no
  readings), never in bus minutes, crowding or a Muni line's riders, and is not a boarding on the wait map. The wait
  measures are Muni's boardings only (muni()), since the excess wait table has no BART or Caltrain line and imputing
  a Muni line's average to a timetabled train would be wrong; and they are averaged over the riders whose trip boards
  Muni (muni, smuni: their share), so a BART-only rider is out of the wait average rather than in it at zero. Crowded
  and bus minutes stay per rider, BART minutes counting as none, since BART sends no readings.

WHO RELIES ON TRANSIT  A home tract's commuters (its block groups' LODES SF-to-SF pairs, the planner's own count, so the
  planner's people reproduce) times the tract's share of workers who get to work by public transit (ACS 2020-24
  B08301_010 over _001, site/data/neighborhood-travel.json mode_transit). [inference — mine] A tract's share stands for
  each of its SF-to-SF commutes.
EACH COMMUTE'S LEGS  The convenience map's routed itinerary (the morning trip, home to work). The evening trip is the
  same lines ridden the other way: [inference — mine] a rider takes the morning's lines home; the convenience map has
  no work-to-home itinerary, since its PM period routes home to work at 5 PM.
CROWDING ON A LEG  The Muni dashboard's "Crowded routes during rush hours" map's data, site/data/muni-peak.json: per
  line, direction and stop-to-stop stretch, the share of 511 occupancy reads at standing room only or fuller in
  SFMTA's AM (6 to 9) and PM (4 to 7) weekday peaks. A bus leg rides the stretches of its line whose middle lies within
  MATCH_FT of the leg's path and which point the way the leg runs (the opposite way in the evening; REVERSE_FT when
  the way home runs on another street of a one-way pair). The leg's chance of standing room or fuller is its most
  crowded stretch's share. A Muni Metro leg (J, K, L, M, N, T; METRO) is matched the same way on its line's
  stretches: each train sends one reading, which stands for the whole train. The F and the cable cars have no working
  counter and BART and Caltrain aren't in Muni's feed, so their legs have no figure, and a bus line with no stretch in
  the file (the 35, 36, 37, 52, 66, 67 and the expresses, too few reads) has none.
A COMMUTE IS CROWDED  with chance 1 - product(1 - leg chance) over its legs with a figure, independent legs
  [inference — mine]. A tract's crowded share is that chance averaged over its routed commutes with a Muni ride,
  weighted by commuters; a tract with none takes its neighborhood's. An area's crowded count is its tracts' transit
  commuters times their shares, summed.
AREAS  A block group's neighborhood and district are the planner's (out/muni-area-scenarios/inputs.json,
  area-scenario-prep.py: the area holding most of its 2020 residents). A bubble sits at its neighborhood's residents'
  centre (2020 blocks' Muni origin points, weighted by residents).

SCHOOL TRIPS AT THE BELL  The same map's "School bell" views (bell_am, bell_pm) count SFUSD high schoolers' trips to
  school instead of commutes. Who: each SF zip's 9-12 students at each SFUSD high school (high-schools.json, the
  convenience map build's, from SFUSD's Public Data Dashboard 2025-26; zips under five students at a school are
  suppressed there), spread over the zip's blocks by their residents aged 15 to 17 (Census 2020 DHC P12,
  data/extract/census-dhc/p12-blocks.json) [inference — mine]. Their legs: muni-legs.json's "high" itineraries, the
  block's fastest Muni trip to that school leaving 8:00 to 8:59 AM, routed only where Muni is within twice the drive
  (the build's cut). Only students with such a routed trip that rides Muni are counted (`students`); the others walk,
  are driven or have no Muni trip worth taking, and are left out [inference — mine]. Crowding on a leg: the
  crowding map's stretch shares in SFUSD's school bell windows on school days (muni-peak.json columns 10 and 11;
  school_bells.py has the windows), morning on the way there and afternoon on the way back, the same matching and the
  same 1 - product rule as a commute. The readings count everyone on board, so nothing here says the riders on a
  crowded bus are students.

MINUTES A DAY (min, smin)  Per rider, the morning trip and the same legs home: crowded bus minutes, bus minutes,
  excess wait minutes and transit ride minutes. A bus leg's minutes are split over the stretches it matched by their
  length, each piece times that stretch's share at standing room or fuller in the period (a matched stretch with no
  share, and every F, cable car, BART and Caltrain minute, counts as uncrowded, since they send no readings; "bus"
  minutes take in Muni Metro's, which the readings cover). Each boarding's
  excess wait is its line's in the boarding hour (data/muni-ewt/summary/heat_line_hour.csv, the Muni dashboard's TfL
  excess wait by line and hour over the last 12 months, weekdays), an hour either side when that hour has none, none
  for the lines muni-peak.json names untracked; the morning boards at its own clock, the ride home at
  COMMUTE_BACK_HOUR (SCHOOL_BACK_HOUR for school trips). ecover and secover: the share of boardings with a figure.
  Average wait: each of those boardings' scheduled wait (the same table's swt, TfL's SWT, sum(h^2) / (2 sum(h)) over
  the hour's timetabled headways, from the same cells as the excess wait; but 2 minutes on a line-hour that runs less
  often than every 12 minutes, where riders time their trip to the bus, lib/timed_wait.py) plus its excess wait, which is the actual
  wait AWT (TCRP and TfL: AWT = SWT + EWT), taken per boarding over the boardings with a figure and times all of a
  rider's boardings, so one with no figure counts at the average, not as zero; min and smin carry the scheduled wait,
  the average wait and the excess wait so scaled after the four.
  Averaged per tract over its routed commutes as the shares are, then times its riders.
WHO IS ROUTED (routed, srouted)  The convenience map routes a commute only where transit takes under WORK_CUT times the
  drive (SCHOOL_CUT for a high school trip); in the build of 2026-12-09 that leaves about 31% of transit riders with no
  routed trip of their own, and they take their tract's routed average. The flows file's n counts routed riders only,
  so a line's riders there are a share of n, not of the area's riders. routed is the share of an area's riders with
  one, srouted the share of its placed high schoolers; the page greys an area under ROUTED_FLOOR on every measure.
TRIP WINDOWS  A commute is scored on the readings of the window its routed trip rides in, as a school trip is at the
  bell: the way there on the morning bell window (7:55 to 9:30 AM, school days; the routed departures leave 8:00 to
  8:59), the way home on SFMTA's PM peak (4 to 7 PM, holding the 5 PM ride home). am_trip is that morning's crowded
  count and share and min uses those windows; am and pm stay SFMTA's peaks, which the dashboard's map reads.
COVER (cover, scover)  The share of an area's AM ride minutes, every mode, on a bus or Muni Metro stretch with a crowding figure, so
  an area that mostly rides the F, cable cars or BART (no readings) has a low cover and the page greys it on the
  crowding measures; rail and srail are the share on rail with no readings (Muni Metro has readings, so it isn't in
  them). The excess wait measure is greyed on ecover instead.
PER DISTRICT  dest: its riders' work neighborhoods (every LODES pair times its home tract's transit share, so they
  sum to its riders; each neighborhood carries its own dest the same way, and so does each FOCUS_TRACTS tract, the
  tracts a story step names); lines: the KEY_LINES lines carrying most of its routed commutes' morning ride minutes, each
  with its share.

RIDERS' FLOWS  site/data/muni-rider-flows.json, the Who Rides Crowded Buses map's click and the Muni dashboard's small
  multiples (src/muni-riders.mjs): per neighborhood and district, commutes and school trips, the riders with a routed
  Muni trip on board each stretch of the way there (flows()). A bus leg's stretches are those leg_match() matches, in
  the order the leg rides them, each with its crowding in the morning trip window; a leg with none (the
  F, cable cars, the thin bus lines) is cut into pieces of its own path between boarding and alighting points, with
  no crowding. Only routed riders draw ([inference — mine] the rest ride like their tract's routed riders, but not
  necessarily on the same lines), so routed and srouted say what share each area's flow leaves out. lines: each
  area's lines by riders. br: branch labels, only where one stream of riders arriving together splits: riders
  arriving at a point the same way and going on in ways that part by over BRANCH_DEG, or the top lines on a street
  where two of them stop running side by side (partings()). Each labelled way prints its riders and its share of the
  riders taking the stream's labelled ways, so a point's shares sum to 100. muni-peak.json repeats a few stretches
  under two "toward" names (stretch_twins()); the flow reads each once.

BOTH COMMUTES (min, w: each district's commute flow; Bryan, 2026-12-10, on the white paper's transit story: "Update the
  story and data to refer only to Commutes and for both morning and evening")  min, beside f, is each stretch's
  average over the commuters on board it: the minutes each of them spends at standing room on that line, the way to
  work and the way home averaged (minutes()' rule, leg by leg: the leg's minutes times its crowded fraction, the
  morning window out and the PM peak home); null on a stretch with no readings. w is where they get on, morning
  and evening: a morning leg boards at its line's stop nearest the leg's start, running its way; the ride home at the
  stop nearest the leg's end, running back (BOARD_FT, REVERSE_FT). Each boarding takes that stop's average wait in its
  own peak, muni-peak.json's (6 to 9 AM or 4 to 7 PM, timetabled plus excess, its newest month), and one with no
  figure has none. Boardings within STOP_FT of a busier stop join it, and a spot's wait is its boardings' average.

Checks (a failure exits 1 and writes nothing): the neighborhoods' and districts' commuters equal the planner's people
(site/data/muni-area-planner/budget.json) within ROUND; districts' and neighborhoods' riders each sum to the city's;
shares in 0..1; each area's routed share in 0..1 and the city's at least ROUTED_FLOOR; each area's cover no more than
its non-rail share; at least MIN_COVER of AM bus ride minutes matched to a stretch with a figure; crowded minutes within bus minutes within
ride minutes, excess wait 0 to MAX_EWT_DAY a day, average wait equal to scheduled plus excess and within MAX_WAIT_DAY,
the city's average wait within CITY_WAIT, ecover in 0..1 and citywide at least MIN_COVER; each district's
destinations summing to its riders and its key lines' shares to at most 1; the flows file covering every area with
riders, its stretch indexes real, no stretch carrying more than the area's routed riders, routed riders within the
area's riders, branch labels in range with each point's summing to 100, no stretch repeated. Idempotent: no run
date, rounded, keys sorted.
"""
import argparse
import collections
import csv
import hashlib
import json
import math
import os
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from lib import timed_wait  # noqa: E402  (the scheduled wait's timed-arrival rule, shared with the convenience map)

SITE = ROOT / "site" / "data"
OUT = SITE / "muni-crowded-commutes.json"
PEAK = SITE / "muni-peak.json"
NT = SITE / "neighborhood-travel.json"
COMMUTES = SITE / "street-roles" / "commutes.json"
BUDGET = SITE / "muni-area-planner" / "budget.json"
INPUTS = ROOT / "out" / "muni-area-scenarios" / "inputs.json"
ROUTING = ("muni-legs.json", "routes.json", "high-schools.json")   # what --update reads, in routing_dir()
MATCH_FT = 130
REVERSE_FT = 800
MIN_COVER = 0.6
MAX_EWT_DAY = 30                         # excess wait minutes a day per rider past this is a broken join
MAX_WAIT_DAY = 90                        # and average wait (scheduled plus excess) past this
CITY_WAIT = (5, 40)                      # the city's commute average wait a day must fall in this range
ROUND = 2
FT_LAT = 364000.0                         # feet per degree of latitude
FT_LON = FT_LAT * math.cos(math.radians(37.76))
PEAKS = {"am": 8, "pm": 9}                # muni-peak.json stretch row columns: AM and PM crowded share
BELLS = {"bell_am": 10, "bell_pm": 11}    # and SFUSD's school bell windows, morning and afternoon
# A commute's own trip, scored like for like with its routed departure (8:00 to 8:59 AM) as a school trip is with the
# bell: the way there on the morning bell window's readings (7:55 to 9:30 AM, the window those departures ride in;
# school days, so both groups' mornings read the same buses), the way home on the PM peak's (4 to 7 PM, holding the
# 5 PM ride home). The "am" and "pm" fields stay SFMTA's peaks for the dashboard map and the planner.
TRIP = {"am_trip": 10, "pm": 9}
COLS = {**PEAKS, **BELLS, **TRIP}
BACK = {"pm", "bell_pm"}                  # the ride home: the morning's path ridden the other way
RAIL = {"TRAM", "SUBWAY", "RAIL", "CABLE_CAR", "FUNICULAR"}   # R5 rail modes
# Muni Metro sends occupancy readings (one per train, research/notes/muni-reliability-2026-11/2026-12-09-metro-occupancy-readings.md
# in the sf-works repo); the F, the cable cars (no working counter) and BART and Caltrain (not in Muni's feed) send none
METRO = {"J", "K", "L", "M", "N", "T", "KT"}


def counted(mode, route):
    """A leg the occupancy readings cover: a bus, or a Muni Metro train."""
    return mode == "BUS" or (mode in ("TRAM", "SUBWAY") and route in METRO)


def unread(mode, route):
    """A rail leg with no occupancy readings: the F, a cable car, BART or Caltrain."""
    return mode in RAIL and not counted(mode, route)


# BART's and Caltrain's legs: the convenience map routes on their timetables beside Muni's (convenience-map.py --rail,
# route ids prefixed BART: and CT:, tools/travel/rail-gtfs.py). A leg on them is that operator's, whatever its line or
# direction, so every file names it "BART" or "Caltrain", never a Muni line, and it waits by its own timetable, not Muni's.
REGIONAL = (("BART:", "BART"), ("CT:", "Caltrain"))
REGIONAL_LINES = {nm for _, nm in REGIONAL}


def line_name(route):
    """A leg's line as the files name it: a Muni GTFS route as it is, BART's and Caltrain's as the operator."""
    for pre, nm in REGIONAL:
        if route.startswith(pre):
            return nm
    return route


def rides_of(it):
    """An itinerary's rides, the legs that aren't walks, each [mode, line_name(route), coordinates, clock, minutes, ...]."""
    if not it:
        return []
    return [[lg[0], line_name(lg[1])] + list(lg[2:]) for lg in it["legs"] if lg[0] != "WALK" and lg[1]]


def muni(route):
    """A ride on Muni, whose waits the excess wait table measures; BART and Caltrain are not."""
    return route not in REGIONAL_LINES
# Who gets a routed trip: the convenience map routes a commute only where Muni takes under COMPETITIVE times the drive
# and a high school trip under ALT_CUT (tools/travel/convenience-map.py); everyone else takes their tract's average
WORK_CUT = 1.5
SCHOOL_CUT = 2.0
# An area whose riders (or students) are under this share routed has its figure from too few of its own trips: the page
# greys it on every measure (src/muni-crowded-commutes.mjs ROUTED_FLOOR, the same number)
ROUTED_FLOOR = 0.3
# Each district key line's share of readings at standing room or fuller in its busier direction, weekday hours 8 and 9
# (the whole hours nearest the 7:55 to 9:30 window), among directions with at least BUSIER_READS readings
OCC_FILE = ROOT / "data" / "muni-ewt" / "optimizer" / "crowding_levels_hour.csv"
BUSIER_HOURS = (8, 9)
BUSIER_READS = 60
CROWDED_LEVELS = ("standing_room", "crushed", "full", "not_accepting")
P12 = ROOT / "data" / "extract" / "census-dhc" / "p12-blocks.json"
EWT_FILE = ROOT / "data" / "muni-ewt" / "summary" / "heat_line_hour.csv"
COMMUTE_BACK_HOUR = 17                    # the ride home boards at 5 PM, the convenience map's PM period
SCHOOL_BACK_HOUR = 16                     # the ride home from school boards in the afternoon bell window (3:35 to 4:45)
KEY_LINES = 8                             # each district's lines by its transit commuters' morning ride minutes
# The convenience map's shipped page data: its params.muni_waits.adjust.legs names the --muni-legs build its Muni,
# BART and Caltrain trips were routed in. Bryan, 2026-12-14: "we should be using a common routing model for all
# routing-based reports so that they're all up to date." This file must be built from that same build (routing_check()).
CONVENIENCE = SITE / "convenience-map" / "data.json"
# Census tracts: Bryan, 2026-12-14: "do all equity analyses by the smallest geographic area reasonable and compare
# across this unit. And also valid to compare against a citywide baseline. Please update the main muni dashboard to use
# census tract for the commute analyses". A tract's figures are its own routed commutes' (a tract with none takes its
# neighborhood's, as everywhere here); the page shows "too few riders" under TRACT_FLOOR routed riders
# (src/muni-crowded-commutes.mjs TRACT_FLOOR, the same number) and under TRACT_FLOOR commuters on the access measure.
TRACT_FLOOR = 30
# Muni and walking against driving (access): Bryan, 2026-12-14: "a by census tract analysis of whether Muni plus walking
# are competitive with driving, small multiples style? Hide all traces of biking on that map." Each home block group's
# commuters (SF residents working anywhere in the Bay Area) and the share of them with a competitive Muni-or-walking trip to work, from the convenience map's own
# page data (the same routing build, routing_check()): its subsets.work, per mille, the mode set Muni + walk (bits 1 and
# 4, index 4), each commute counted on the map's smooth curve, half at 1.5x the drive (docs/decisions/site.md,
# 2026-12-13). Bike is in neither the share nor the count.
ACCESS_MASK = 1 | 4


def read(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def access_by_bg(path=CONVENIENCE):
    """{home block group: [commuters, commuters with a competitive Muni-or-walking trip]} from the convenience map's page
    data: each block group once (its blocks repeat its work row), its commuters (SF residents working anywhere in the Bay Area; the first block's work row, as the map's recount() takes) times its
    Muni + walk share (subsets.work[ACCESS_MASK - 1], per mille). Empty when the file is missing."""
    if not pathlib.Path(path).exists():
        return {}
    D = read(path)
    kw = [k[0] for k in D["kinds"]].index("work")
    best = len(D["modes"])
    sub = D["subsets"]["work"]
    out = {}
    for i, g in enumerate(D["geoid"]):
        x, bg = D["rows"][i][kw], g[:12]
        if not x or bg in out:
            continue
        n = x[best + 1] or 0
        s = sub[i][ACCESS_MASK - 1] / 1000.0 if sub[i] else 0.0
        out[bg] = [n, n * s]
    return out


def routing_build(lp, gtfs_fetched=None):
    """The routing build a muni-legs.json's params lp name: its departure, Muni GTFS, OSM extract, rail feeds, the
    Adjuster its trips were picked by and the pairs it routed, and id, a hash of all of those and of the files R5 read
    (inputs_read, lib/r5_inputs.py: two builds under one label can have read different files; strings only, so
    site/tests/muni-crowded-routing-build-test.mjs computes the same one)."""
    rail = lp.get("rail") or {}
    feeds = {n: {"sha256": f.get("sha256"), "fetched": f.get("fetched")} for n, f in sorted((rail.get("feeds") or {}).items())}
    adj = (lp.get("muni_adjust") or {}).get("key") or ""
    keys = sorted(lp.get("keys") or [])
    parts = [lp.get("departure") or "", lp.get("gtfs_sha256") or "", lp.get("osm_timestamp") or "", adj,
             rail.get("set") or "muni"] + ["%s=%s" % (n, f["sha256"]) for n, f in feeds.items()] + \
        ["read %s=%s" % x for x in sorted((lp.get("inputs_read") or {}).items())] + keys
    return {"id": hashlib.sha256("\n".join(parts).encode()).hexdigest()[:16], "departure": lp.get("departure"),
            "gtfs_sha256": lp.get("gtfs_sha256"), "gtfs_fetched": gtfs_fetched, "osm_timestamp": lp.get("osm_timestamp"),
            "rail": rail.get("set") or "muni", "rail_feeds": feeds, "muni_adjust": adj[:16], "pairs": len(keys)}


def current_routing(path=CONVENIENCE):
    """The routing build the convenience map ships (its page data's legs params), or None when the file has none."""
    if not pathlib.Path(path).exists():
        return None
    p = read(path).get("params", {})
    lp = ((p.get("muni_waits") or {}).get("adjust") or {}).get("legs")
    return routing_build(lp, (p.get("transit") or {}).get("gtfs_fetched")) if lp else None


def routing_check(built, path=CONVENIENCE):
    """[problems] when a file's routing build (built: routing_build()'s dict, or None) is not the one the convenience
    map ships: every routing-based report reads one routing build."""
    cur = current_routing(path)
    if cur is None:
        return ["the convenience map's page data (%s) names no routing build" % pathlib.Path(path).name]
    if not built:
        return ["built from an unnamed routing build; the convenience map ships %s (%s, rail %s)" % (cur["id"], cur["departure"], cur["rail"])]
    if built.get("id") != cur["id"]:
        diff = [k for k in ("departure", "gtfs_sha256", "osm_timestamp", "rail", "rail_feeds", "muni_adjust", "pairs") if built.get(k) != cur.get(k)]
        return ["built from routing build %s, the convenience map ships %s (they differ in %s)" % (built.get("id"), cur["id"], ", ".join(diff) or "the pairs routed")]
    return []


def xy(lon, lat):
    return lon * FT_LON, lat * FT_LAT


def decode(f):
    out, x, y = [], 0, 0
    for i in range(0, len(f), 2):
        x += f[i]
        y += f[i + 1]
        out.append((x / 1e5, y / 1e5))
    return out


def stretches():
    """{route: [(mid x, y, unit dx, dy, {period: share or None}, length in feet)]} from muni-peak.json."""
    D = read(PEAK)
    out = collections.defaultdict(list)
    for si, r in enumerate(D["seg"]):
        co = [xy(*p) for p in decode(r[5])]
        if len(co) < 2:
            continue
        L = [math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(co, co[1:])]
        tot = sum(L)
        if tot <= 0:
            continue
        half, acc, mid = tot / 2, 0.0, co[0]
        for (a, b), l in zip(zip(co, co[1:]), L):
            if acc + l >= half and l > 0:
                t = (half - acc) / l
                mid = (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))
                break
            acc += l
        dx, dy = co[-1][0] - co[0][0], co[-1][1] - co[0][1]
        n = math.hypot(dx, dy) or 1.0
        out[D["lines"][r[0]].split(" ")[0]].append((mid[0], mid[1], dx / n, dy / n,
                                                    {p: (r[c] if c < len(r) else None) for p, c in COLS.items()}, tot, si))
    return out, D


def near(pt, path):
    """(feet from pt to the polyline path, unit direction of the nearest piece)."""
    best, bd = None, (0.0, 0.0)
    for a, b in zip(path, path[1:]):
        vx, vy = b[0] - a[0], b[1] - a[1]
        L2 = vx * vx + vy * vy
        t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((pt[0] - a[0]) * vx + (pt[1] - a[1]) * vy) / L2))
        d = math.hypot(pt[0] - a[0] - t * vx, pt[1] - a[1] - t * vy)
        if best is None or d < best:
            n = math.sqrt(L2) or 1.0
            best, bd = d, (vx / n, vy / n)
    return best, bd


def leg_match(S, route, coords, peak, back):
    """(the leg's chance of standing room or fuller in the peak, its most crowded stretch's share, or None with no
    figure; the crowded fraction of its minutes). back: the evening ride, the morning's path ridden the other way.
    The crowded fraction splits the leg's minutes over the stretches it matched by their length, each piece times its
    stretch's share; a matched stretch with no share counts as uncrowded."""
    path = [xy(coords[i], coords[i + 1]) for i in range(0, len(coords) - 1, 2)]
    if len(path) < 2 or route not in S:
        return None, 0.0
    for limit in ((MATCH_FT, REVERSE_FT) if back else (MATCH_FT,)):
        hits = []
        for s in S[route]:
            d, (ux, uy) = near((s[0], s[1]), path)
            if d > limit:
                continue
            dot = ux * s[2] + uy * s[3]
            if (dot < -0.5) if back else (dot > 0.5):
                hits.append((s[4][peak], s[5]))
        if hits:
            vals = [v for v, _ in hits if v is not None]
            tot = sum(ln for _, ln in hits) or 1.0
            return (max(vals) if vals else None), sum(v * ln for v, ln in hits if v is not None) / tot
    return None, 0.0


def leg_share(S, route, coords, peak, back):
    """The leg's chance of standing room or fuller in the peak (its most crowded stretch's share), or None."""
    return leg_match(S, route, coords, peak, back)[0]


def ewt_table():
    """{(GTFS route, hour): (excess wait, scheduled wait) in minutes}, weekdays over the last 12 months
    (heat_line_hour.csv, the Muni dashboard's TfL excess wait by line and hour), less the lines muni-peak.json names as
    untracked. The scheduled wait is lib/timed_wait.py's: on a line-hour that runs less often than every 12 minutes,
    2 minutes (Bryan, 2026-12-14: "Okay, switch to timed arrival please for buses that are less frequent than 12
    minutes"), else the SWT the excess wait is measured against, from the same cells: sum(h^2) / (2 sum(h)) over the
    timetabled headways (ewt_month.py hswt). The excess wait is the cell's as measured either way."""
    skip = set(read(PEAK)["ewt"].get("untracked", []))
    T = timed_wait.line_hour_table(EWT_FILE)
    out = {}
    with open(EWT_FILE, encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["per"] == "last12" and r["ewt"] not in ("", None) and r["route"] not in skip:
                k = (r["route"], int(r["hr"]))
                swt, timed = T.get(k, (float(r["swt"]), False))
                out[k] = (float(r["ewt"]), timed_wait.scheduled_wait(swt, timed))
    return out


def ewt_at(E, route, hr):
    """A boarding's (excess wait, scheduled wait): its line's in the boarding hour, else an hour either side
    (muni-actual-waits.py NEAREST_HOURS), both from the same hour, else None."""
    for dh in (0, 1, -1):
        v = E.get((route, hr + dh))
        if v is not None:
            return v
    return None


def ewt_months():
    """The excess wait table's last 12 months, "YYYY-MM..YYYY-MM" (periods.txt beside it)."""
    for ln in (EWT_FILE.parent / "periods.txt").read_text(encoding="utf-8").split("\n"):
        if ln.startswith("last12 "):
            return ln.split(" ", 1)[1].strip()
    return None


def hour(clock, default):
    return int(clock[:2]) if clock else default


# Minutes a rider spends, AM plus PM: [crowded bus minutes, bus minutes, excess wait minutes, transit ride minutes,
# boardings, boardings with an excess wait figure, scheduled wait minutes on those same boardings, 1 when the trip
# boards Muni at all (so the waits are averaged over the riders who wait for Muni, not over BART-only riders)]
NM = 8


def minutes(rides, mlm, E, peaks, back_hour):
    """One trip's NM minutes over its rides, out (the morning legs, boarding at their own clock) and back (the same
    legs reversed, boarding at back_hour). peaks: the (out, back) crowding columns."""
    m = [0.0] * NM
    m[7] = 1.0 if any(muni(lg[1]) for lg in rides) else 0.0
    for p in peaks:
        for lg in rides:
            mode, route, coords, mins = lg[0], lg[1], lg[2], lg[4]
            m[3] += mins
            if not muni(route):   # BART and Caltrain wait by their timetables: no Muni wait, measured or imputed
                continue
            m[4] += 1
            e = ewt_at(E, route, back_hour if p in BACK else hour(lg[3], 8))
            if e is not None:
                m[2] += e[0]
                m[5] += 1
                m[6] += e[1]
            if counted(mode, route):
                m[1] += mins
                m[0] += mins * mlm(route, coords, p)[1]
    return m


def school(S, L, HS, bg_area, mlm, E):
    """Per neighborhood and district, and the city: [students with a routed Muni trip to school, and per bell window
    the expected number of them whose trip rides a bus or Metro train at standing room or fuller, AM ride minutes (every mode), those
    on a bus stretch with a figure, students placed (routed or not), AM rail and cable car minutes, then the NM
    minutes], plus coverage counts."""
    kids = {r["geoid"]: r["a15_17"] for r in read(P12)["records"]}
    zw = collections.Counter()
    for g, z in zip(HS["geoid"], HS["block_zip"]):
        if z:
            zw[z] += kids.get(g, 0)
    W = 7 + NM
    acc = {"hood": collections.defaultdict(lambda: [0.0] * W), "district": collections.defaultdict(lambda: [0.0] * W),
           "school": collections.defaultdict(lambda: [0.0] * W), "city": [0.0] * W}
    cov = collections.Counter()
    for b, (g, z) in enumerate(zip(HS["geoid"], HS["block_zip"])):
        if not z or not zw[z]:
            continue
        for j, n in HS["zips"].get(z, []):
            w = n * kids.get(g, 0) / zw[z]
            if not w:
                continue
            cov["placed"] += w
            it = L["high"].get("%d|%d" % (b, j))
            rides = rides_of(it)
            row = [0.0] * W
            row[5] = w
            if rides:
                row[0] = w
                for k, p in ((1, "bell_am"), (2, "bell_pm")):
                    q = 1.0
                    for lg in rides:
                        sh = mlm(lg[1], lg[2], p)[0] if counted(lg[0], lg[1]) else None
                        if sh is not None:
                            q *= 1.0 - sh
                        if p == "bell_am":
                            row[3] += w * lg[4]
                            row[4] += w * lg[4] * (sh is not None)
                            row[6] += w * lg[4] * unread(lg[0], lg[1])
                    row[k] = w * (1.0 - q)
                for k, v in enumerate(minutes(rides, mlm, E, BELLS, SCHOOL_BACK_HOUR)):
                    row[7 + k] = w * v
            h, d = bg_area.get(g[:12], ("?", None))
            for x in (acc["hood"][h], acc["district"][d], acc["school"][j], acc["city"]):
                for k in range(W):
                    x[k] += row[k]
    return acc, cov


# The census tracts a story step focuses on ("tract": GEOID in a crowding map state), which alone of the tracts carry
# dest here and a flow in FLOWS (areas.tract), since every tract's would add some 300 KB a file. Bryan, 2026-12-15:
# Bayview tract 234, an MTC Equity Priority Community, is Part 1.4's example for both average wait and crowding.
FOCUS_TRACTS = ("06075023400",)


def work_dests(R, C, transit, bg_area):
    """{"district": {id: Counter}, "hood": {name: Counter}}: each home area's transit riders by work neighborhood, every
    LODES pair (routed or not) times its home tract's ACS transit share, so an area's destinations sum to its riders.
    Reads only routes.json's pairs, commutes.json and the areas, no itineraries, so --dests can rewrite it alone."""
    out = {lv: collections.defaultdict(collections.Counter) for lv in ("district", "hood", "tract")}
    for o, w, n in R["work"]["pairs"]:
        g = C["bg"][o]
        hh, hd = bg_area.get(g, ("?", None))
        rn = n * (transit.get(g[:11]) or 0.0)
        wh = bg_area.get(C["bg"][w], ("?", None))[0]
        out["district"][hd][wh] += rn
        out["hood"][hh][wh] += rn
        if g[:11] in FOCUS_TRACTS:
            out["tract"][g[:11]][wh] += rn
    return out


def dest_list(c):
    """A Counter of work neighborhoods as dest: [[name, riders]], biggest first, none rounding to 0."""
    return sorted(([h, round(v)] for h, v in c.items() if round(v) > 0), key=lambda x: (-x[1], x[0]))


def build(legs_path, routes_path, hs_path=None):
    S, P = stretches()
    E = ewt_table()
    NTD, C, R, L = read(NT), read(COMMUTES), read(routes_path), read(legs_path)
    hood_of = {g: NTD["hoods"][h] for g, h in zip(NTD["geoid"], NTD["hood"])}
    transit = dict(zip(NTD["geoid"], NTD["metrics"]["mode_transit"]))
    # each block group's neighborhood and district, the planner's (area-scenario-prep.py: the area holding most of its
    # 2020 residents), and each neighborhood's residents' centre for its bubble
    bg_area = {r[0]: (r[3], r[4]) for r in read(INPUTS)["bg"]}
    cen = collections.defaultdict(lambda: [0.0, 0.0, 0.0])
    for r in read(INPUTS)["blocks"]:
        if r[1]:
            c = cen[r[3]]
            lon = sum(q[0] for q in r[2]) / len(r[2])
            lat = sum(q[1] for q in r[2]) / len(r[2])
            c[0] += r[1] * lon
            c[1] += r[1] * lat
            c[2] += r[1]
    # commuters per home block group (the planner's people), and each routed commute's crowded chance per peak
    bg_n = collections.Counter()
    bg_routed = collections.Counter()   # riders (commuters times the tract's transit share) with a routed Muni trip
    tract_w = collections.Counter()
    # AM ride minutes of every mode, those on a bus stretch with a figure in the trip's morning window, and those on rail
    tract_ride, tract_fig, tract_rail = collections.Counter(), collections.Counter(), collections.Counter()
    QP = sorted(set(PEAKS) | set(TRIP))
    tract_c = {p: collections.Counter() for p in QP}
    tract_m = collections.defaultdict(lambda: [0.0] * NM)
    # per home district, its transit riders' work neighborhoods and the lines its routed commutes ride (AM minutes)
    dest = work_dests(R, C, transit, bg_area)
    lines = collections.defaultdict(collections.Counter)
    cov = collections.Counter()
    memo = {}

    def mlm(route, coords, p):
        k = (route, tuple(coords), p)
        if k not in memo:
            memo[k] = leg_match(S, route, coords, p, p in BACK)
        return memo[k]

    for i, (o, w, n) in enumerate(R["work"]["pairs"]):
        g = C["bg"][o]
        bg_n[g] += n
        hd = bg_area.get(g, ("?", None))[1]
        rn = n * (transit.get(g[:11]) or 0.0)
        if C["home"][o] == C["work"][w]:   # same corner: counted, as the planner counts them, but no ride
            continue
        it = L["work"].get(str(i))
        if it is None:
            continue
        rides = rides_of(it)
        if not rides:
            continue
        bg_routed[g] += rn
        t = g[:11]
        tract_w[t] += n
        for lg in rides:
            lines[hd][lg[1]] += rn * lg[4]
        for k, v in enumerate(minutes(rides, mlm, E, TRIP, COMMUTE_BACK_HOUR)):
            tract_m[t][k] += n * v
        for p in QP:
            q = 1.0
            for lg in rides:
                mode, route, coords, mins = lg[0], lg[1], lg[2], lg[4]
                if p == "am":
                    cov["ride_min_" + ("METRO" if mode != "BUS" and counted(mode, route) else mode)] += n * mins
                s = mlm(route, coords, p)[0] if counted(mode, route) else None
                if s is not None:
                    q *= 1.0 - s
                    cov["%s_bus_min_figure" % p] += n * mins
                elif counted(mode, route):
                    cov["%s_bus_min_none" % p] += n * mins
                if p == "am_trip":
                    tract_ride[t] += n * mins
                    tract_fig[t] += n * mins * (s is not None)
                    tract_rail[t] += n * mins * unread(mode, route)
            tract_c[p][t] += n * (1.0 - q)
    # tract shares; a tract with no routed commute takes its neighborhood's
    hood_w, hood_c = collections.Counter(), {p: collections.Counter() for p in QP}
    hood_m = collections.defaultdict(lambda: [0.0] * NM)
    for t, wv in tract_w.items():
        h = hood_of.get(t)
        hood_w[h] += wv
        for p in QP:
            hood_c[p][h] += tract_c[p][t]
        for k in range(NM):
            hood_m[h][k] += tract_m[t][k]

    def share(t, p):
        if tract_w[t]:
            return tract_c[p][t] / tract_w[t]
        h = hood_of.get(t)
        return hood_c[p][h] / hood_w[h] if hood_w[h] else 0.0

    def per(t):
        """A tract's NM minutes per routed commute; a tract with none takes its neighborhood's."""
        if tract_w[t]:
            return [v / tract_w[t] for v in tract_m[t]]
        h = hood_of.get(t)
        return [v / hood_w[h] for v in hood_m[h]] if hood_w[h] else [0.0] * NM

    def cover(t):
        """The share of a tract's AM ride minutes, every mode, on a bus or Muni Metro stretch with a crowding figure."""
        return tract_fig[t] / tract_ride[t] if tract_ride[t] else 0.0

    def rail(t):
        return tract_rail[t] / tract_ride[t] if tract_ride[t] else 0.0

    # [commuters, riders, am, pm, am_trip, riders x cover, riders x rail, routed riders] + NM
    W = 8 + NM
    acc = {"hood": collections.defaultdict(lambda: [0.0] * W),
           "district": collections.defaultdict(lambda: [0.0] * W), "tract": collections.defaultdict(lambda: [0.0] * W),
           "city": [0.0] * W}
    for g, n in bg_n.items():
        t = g[:11]
        ts = transit.get(t)
        riders = n * (ts or 0.0)
        row = ([n, riders, riders * share(t, "am"), riders * share(t, "pm"), riders * share(t, "am_trip"),
                riders * cover(t), riders * rail(t), bg_routed[g]] + [riders * v for v in per(t)])
        h, d = bg_area.get(g, ("?", None))
        if d is None:
            cov["bg_no_area"] += n
        for k in range(W):
            acc["hood"][h][k] += row[k]
            acc["district"][d][k] += row[k]
            acc["tract"][t][k] += row[k]
            acc["city"][k] += row[k]
    # Muni and walking against driving, per area: [commuters, those with a competitive trip] (access_by_bg())
    AB = access_by_bg()
    aacc = {"hood": collections.defaultdict(lambda: [0.0, 0.0]), "district": collections.defaultdict(lambda: [0.0, 0.0]),
            "tract": collections.defaultdict(lambda: [0.0, 0.0]), "city": [0.0, 0.0]}
    for g, (n, y) in AB.items():
        h, d = bg_area.get(g, ("?", None))
        for x in (aacc["hood"][h], aacc["district"][d], aacc["tract"][g[:11]], aacc["city"]):
            x[0] += n
            x[1] += y
    acc_rec = lambda a: {"access": [round(a[1]), round(a[0])]} if AB else {}

    HS = read(hs_path) if hs_path else None
    sacc, scov = school(S, L, HS, bg_area, mlm, E) if HS else (None, collections.Counter())

    def mins(m, who):
        """[crowded bus minutes, bus minutes, excess wait minutes, transit ride minutes, scheduled wait minutes, average
        wait minutes, excess wait minutes scaled] a day per person, and the share of their boardings with an excess
        wait figure. Average wait is scheduled plus excess, each boarding's actual wait (TfL's AWT): taken per boarding
        over the boardings that carry a figure, times all their boardings, so a boarding with no figure (cable cars,
        a peak-only express at the hour home) counts at the average rather than as no wait at all. The scheduled
        wait and the scaled excess are the two parts of it; the unscaled excess (third) stays as it was printed."""
        if not who:
            return None, None
        # the waits are per rider who boards Muni (m[7]): a trip all on BART or Caltrain waits by their timetables,
        # which the excess wait table doesn't hold, so it is out of the wait average rather than in it at zero
        mw = m[7] or 0.0
        f = m[4] / m[5] / mw if m[5] and mw else 0.0
        sw, ex = round(m[6] * f, 1), round(m[2] * f, 1)
        return ([round(m[k] / (mw if k == 2 else who), 1) if (mw or k != 2) else 0.0 for k in range(4)]
                + [sw, round((m[2] + m[6]) * f, 1), ex], (round(m[5] / m[4], 2) if m[4] else None))

    def rec(a, sa=None):
        o = {"commuters": round(a[0]), "riders": round(a[1])}
        for k, p in ((2, "am"), (3, "pm"), (4, "am_trip")):
            o[p] = [round(a[k]), round(a[k] / a[1], 3) if a[1] else None]
        o["cover"] = round(a[5] / a[1], 2) if a[1] else None
        o["rail"] = round(a[6] / a[1], 2) if a[1] else None
        o["routed"] = round(a[7] / a[1], 3) if a[1] else None
        o["min"], o["ecover"] = mins(a[8:], a[1])
        o["muni"] = round(a[8 + 7] / a[1], 3) if a[1] else None   # the share of riders whose trip boards Muni
        if sa is not None:   # SFUSD high schoolers' trips to school, at the bell
            o["students"] = round(sa[0])
            for k, p in ((1, "bell_am"), (2, "bell_pm")):
                o[p] = [round(sa[k]), round(sa[k] / sa[0], 3) if sa[0] else None]
            o["scover"] = round(sa[4] / sa[3], 2) if sa[3] else None
            o["srail"] = round(sa[6] / sa[3], 2) if sa[3] else None
            o["srouted"] = round(sa[0] / sa[5], 3) if sa[5] else None
            o["smin"], o["secover"] = mins(sa[7:], sa[0])
            o["smuni"] = round(sa[7 + 7] / sa[0], 3) if sa[0] else None
        return o

    def srec(sa):
        """The school-trip fields of rec() alone, for a school's students (where they ride to, not from)."""
        o = {"students": round(sa[0])}
        for k, p in ((1, "bell_am"), (2, "bell_pm")):
            o[p] = [round(sa[k]), round(sa[k] / sa[0], 3) if sa[0] else None]
        o["scover"] = round(sa[4] / sa[3], 2) if sa[3] else None
        o["srail"] = round(sa[6] / sa[3], 2) if sa[3] else None
        o["srouted"] = round(sa[0] / sa[5], 3) if sa[5] else None
        o["smin"], o["secover"] = mins(sa[7:], sa[0])
        o["smuni"] = round(sa[7 + 7] / sa[0], 3) if sa[0] else None
        return o

    def srec(sa):
        """The school-trip fields of rec() alone, for a school's students (where they ride to, not from)."""
        o = {"students": round(sa[0])}
        for k, p in ((1, "bell_am"), (2, "bell_pm")):
            o[p] = [round(sa[k]), round(sa[k] / sa[0], 3) if sa[0] else None]
        o["scover"] = round(sa[4] / sa[3], 2) if sa[3] else None
        o["srail"] = round(sa[6] / sa[3], 2) if sa[3] else None
        o["srouted"] = round(sa[0] / sa[5], 3) if sa[5] else None
        o["smin"], o["secover"] = mins(sa[7:], sa[0])
        return o

    sget = (lambda lv, k: sacc[lv].get(k, [0.0] * (7 + NM))) if sacc else (lambda lv, k: None)
    hoods = []
    for h in sorted(set(acc["hood"]) | (set(sacc["hood"]) if sacc else set())):
        c = cen[h]
        hoods.append(dict(rec(acc["hood"][h], sget("hood", h)), **acc_rec(aacc["hood"][h]), dest=dest_list(dest["hood"][h]), name=h, at=[round(c[0] / c[2], 5), round(c[1] / c[2], 5)] if c[2] else None))

    def drec(d):
        o = dict(rec(acc["district"][d], sget("district", d)), **acc_rec(aacc["district"][d]), id=str(d))
        o["dest"] = dest_list(dest["district"][d])
        tot = sum(lines[d].values())
        o["lines"] = [[r, round(v / tot, 3)] for r, v in sorted(lines[d].items(), key=lambda x: (-x[1], x[0]))[:KEY_LINES]] if tot else []
        return o

    districts = [drec(d) for d in sorted((x for x in acc["district"] if x is not None), key=int)]
    # every tract in the neighborhood file, so one with no commuters still draws (as "too few riders"); rn: its routed
    # riders, the count the page's TRACT_FLOOR reads
    tracts = []
    for t in sorted(set(NTD["geoid"]) | set(acc["tract"])):
        a = acc["tract"].get(t, [0.0] * W)
        tracts.append(dict(rec(a), **acc_rec(aacc["tract"].get(t, [0.0, 0.0])), id=t, hood=hood_of.get(t), rn=round(a[7]),
                           **({"dest": dest_list(dest["tract"][t])} if t in FOCUS_TRACTS else {})))
    bus_am = cov["am_bus_min_figure"] + cov["am_bus_min_none"]
    rides = sum(v for k, v in cov.items() if k.startswith("ride_min_"))
    rail_min = sum(v for k, v in cov.items() if k.startswith("ride_min_") and k[9:] in RAIL)
    return {
        "about": "Per Analysis Neighborhood, supervisor district and census tract (tracts: id, the 2020 GEOID; hood, its "
                 "neighborhood; rn, its routed riders; no school fields): SF-to-SF commuters (LODES 2023, the Muni planner's "
                 "people), riders (those commuters times their home tract's ACS transit commute share), and per peak "
                 "[riders whose commute has a leg at standing room or fuller, their share of riders]: am and pm on "
                 "SFMTA's peaks, am_trip on the morning window the routed 8 AM departure rides in (windows); routed: "
                 "the share of riders with a routed transit trip (the rest take their tract's average); cover: the share "
                 "of their AM ride minutes, every mode, on a bus or Muni Metro stretch with a crowding figure; rail: the "
                 "share on rail with no readings (the F, cable cars, BART, Caltrain); muni: the share whose trip boards Muni; "
                 "min: per rider a day, there and back (the three waits per rider who boards Muni), "
                 "[crowded bus and Metro minutes, bus and Metro minutes, excess "
                 "wait minutes, transit ride minutes, scheduled wait minutes, average wait minutes (scheduled plus "
                 "excess, over the boardings with a figure, times all boardings), excess wait so scaled] on the trip "
                 "windows; ecover: the share of their boardings with "
                 "an excess wait figure; per district and neighborhood, dest: its riders' work neighborhoods [name, riders]; per district, lines: "
                 "the lines its commutes ride [GTFS route, share of morning ride minutes]; busier: each key line's "
                 "share of readings at standing room or fuller in its busier direction, weekday hours 8 and 9; access: "
                 "[commuters with a competitive Muni-or-walking trip to work, commuters], the convenience map's own "
                 "Muni + walk share on its smooth curve (half at 1.5x the drive), no bike. "
                 "tools/muni/crowded-commutes.py says how.",
        "ewt": {"months": ewt_months(), "back_hour": COMMUTE_BACK_HOUR, "school_back_hour": SCHOOL_BACK_HOUR},
        "windows": {"commute": {"there": "bell_am", "back": "pm"}, "school": {"there": "bell_am", "back": "bell_pm"}},
        "cuts": {"commute": WORK_CUT, "school": SCHOOL_CUT}, "routed_floor": ROUTED_FLOOR,
        "busier": busier(sorted({r for x in districts for r, _ in x["lines"]})),
        "routing": routing_build(L["params"], (current_routing() or {}).get("gtfs_fetched")),
        "crowd": P["crowd"], "read": P["read"], "departure": L["params"]["departure"],
        "gtfs_sha256": L["params"]["gtfs_sha256"], "acs": NTD["asof"]["acs"], "lodes": C["lodes"]["file"],
        "coverage": {"bus_minutes_with_figure_am": round(cov["am_bus_min_figure"] / bus_am, 3) if bus_am else None,
                     "bus_minutes_with_figure_pm": round(cov["pm_bus_min_figure"] / bus_am, 3) if bus_am else None,
                     "rail_share_of_ride_minutes": round(rail_min / rides, 3) if rides else None},
        "city": dict(rec(acc["city"], sacc["city"] if sacc else None), **acc_rec(aacc["city"])), "hoods": hoods, "districts": districts,
        "tracts": tracts, "tract_floor": TRACT_FLOOR,
        # per SFUSD high school, its students' trips there: popped into SCHOOLS by main(), not kept in OUT
        **({"schools": [dict(srec(sacc["school"][j]), name=nm, at=[lon, lat], j=j) for j, (nm, lon, lat) in enumerate(HS["schools"])
                        if sacc["school"].get(j, [0])[0] > 0]} if sacc else {}),
        **({"school": {"bell": P["bell"], "placed": round(scov["placed"]), "source": HS["source"],
                       "about": "students: SFUSD high schoolers (by home zip, 2025-26) whose fastest transit trip to their "
                                "school (Muni, BART or Caltrain), routed where it is within twice the drive, rides at all; smuni: the share whose trip boards Muni (the waits are theirs); srouted: their share "
                                "of the area's placed high schoolers; per bell window [those whose trip rides a bus or Muni Metro "
                                "train at standing room or fuller, their share]; scover: their morning ride minutes, every "
                                "mode, on a bus or Metro stretch with a crowding figure; srail: on rail with no readings (the "
                                "F, cable cars, BART); smin and "
                                "secover: as min and ecover, at the bells."}} if sacc else {}),
    }


def busier(routes, path=OCC_FILE):
    """{route: share of weekday readings in BUSIER_HOURS at standing room or fuller, in its busier direction} for the
    routes given: per direction the share over those hours, the higher among directions with BUSIER_READS readings
    (else the direction with more readings), as the Muni dashboard's crowding-by-hour chart picks directions."""
    want = set(routes)
    agg = collections.defaultdict(lambda: [0.0, 0.0])
    with open(path, encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["line"] in want and r["day_type"] == "weekday" and int(r["hour"]) in BUSIER_HOURS:
                a = agg[(r["line"], r["direction"])]
                a[0] += sum(float(r[k]) for k in CROWDED_LEVELS)
                a[1] += float(r["reads"])
    out = {}
    for ln in sorted(want):
        dirs = [v for (l2, _), v in agg.items() if l2 == ln and v[1]]
        if not dirs:
            continue
        ok = [v for v in dirs if v[1] >= BUSIER_READS]
        pick = max(ok, key=lambda v: v[0] / v[1]) if ok else max(dirs, key=lambda v: v[1])
        out[ln] = round(pick[0] / pick[1], 3)
    return out


# ---- Riders' flows along the lines (the hover panel's top lines and the click's flow map) ---------------------------

FLOWS = SITE / "muni-rider-flows.json"
FLOW_WINDOW = "am_trip"                   # the way there's readings, 7:55 to 9:30 AM school days (muni-peak col 10)
FLOW_LINES = 8                            # each area's lines by riders, for the panel and the map's labels


def encode(pts):
    """Points [(lon, lat)] as muni-peak.json's stretch geometry: integer 1e-5 degrees, the first absolute, then deltas."""
    out, px, py = [], 0, 0
    for lon, lat in pts:
        x, y = int(round(lon * 1e5)), int(round(lat * 1e5))
        out += [x - px, y - py]
        px, py = x, y
    return out


def leg_hits(S, route, coords):
    """The muni-peak.json stretch rows a morning bus leg rides: those of its line whose middle lies within MATCH_FT of
    its path and which point the way it runs (leg_match's rule), as row indices."""
    path = [xy(coords[i], coords[i + 1]) for i in range(0, len(coords) - 1, 2)]
    if len(path) < 2 or route not in S:
        return []
    out = []
    for s in S[route]:
        d, (ux, uy) = near((s[0], s[1]), path)
        if d <= MATCH_FT and ux * s[2] + uy * s[3] > 0.5 and len(s) > 6:
            out.append(s[6])
    return out


def stretch_twins(seg):
    """{muni-peak.json stretch row: the row the flow reads it as}. The file repeats a few stretches (the 15's Hunters
    Point loop, one each on the 28 and the 43): the same line and geometry under two "toward" names, ridden by both
    directions' buses. The flow keeps the first of them, so the stretch draws once, with the higher of their shares, as
    leg_match() takes a leg's most crowded stretch."""
    first = {}
    return {si: first.setdefault((r[0], tuple(r[5])), si) for si, r in enumerate(seg)}


WAITS = {"am": 12, "pm": 13}              # muni-peak.json stretch row columns: each peak's average wait
BOARD_FT = 500                            # a morning boarding is at its line's stop within this of the leg's start
STOP_FT = 400                             # boardings this close together are one spot on the wait map
LEAD_FT = 1500                            # a leg's heading is its first this many feet's


def board_stops(P):
    """{route: [(x, y, unit dx, dy, lon, lat, stop name, {"am": wait, "pm": wait})]}, one for each muni-peak.json stretch, at the
    stop it leaves."""
    out = collections.defaultdict(list)
    for r in P["seg"]:
        co = decode(r[5])
        (x0, y0), (x1, y1) = xy(*co[0]), xy(*co[-1])
        n = math.hypot(x1 - x0, y1 - y0) or 1.0
        out[P["lines"][r[0]].split(" ")[0]].append((x0, y0, (x1 - x0) / n, (y1 - y0) / n, co[0][0], co[0][1], P["names"][r[2]],
                                                    {p: (r[c] if c < len(r) else None) for p, c in WAITS.items()}))
    return out


def board_at(B, route, coords, period):
    """Where a leg's rider gets on in the peak, the morning at its start and the evening at its end (the same leg ridden
    back): (lon, lat, stop name or None, average wait or None), the line's nearest stop running the rider's way."""
    pts = [(coords[i], coords[i + 1]) for i in range(0, len(coords) - 1, 2)]
    if period == "pm":
        pts = pts[::-1]
    (x, y), (hx, hy) = xy(*pts[0]), xy(*(along(pts, LEAD_FT) if len(pts) > 1 else pts[0]))
    best = None
    for s in B.get(route, []):
        d = math.hypot(s[0] - x, s[1] - y)
        if d <= (REVERSE_FT if period == "pm" else BOARD_FT) and (hx - x) * s[2] + (hy - y) * s[3] > 0 and (best is None or d < best[0]):
            best = (d, s)
    return (pts[0][0], pts[0][1], None, None) if best is None else best[1][4:7] + (best[1][7][period],)


def wait_spots(boards):
    """An area's boardings {(lon, lat, stop name, wait, "am" or "pm"): riders} as spots, biggest first: [lon, lat, stop name,
    boardings a day, their average wait or null, the morning's boardings, the evening's], those under 1 left out."""
    by = collections.defaultdict(float)
    for (lon, lat, nm, _, _), v in boards.items():
        by[(lon, lat, nm)] += v
    spots, at = [], {}
    for k in sorted(by, key=lambda k: (-by[k], k[0], k[1], k[2] or "")):
        x, y = xy(k[0], k[1])
        near_ = [s for s in spots if math.hypot(s["x"] - x, s["y"] - y) <= STOP_FT]
        if near_:
            at[k] = min(near_, key=lambda s: math.hypot(s["x"] - x, s["y"] - y))
        else:
            at[k] = {"x": x, "y": y, "lon": k[0], "lat": k[1], "name": k[2], "am": 0.0, "pm": 0.0, "w": 0.0, "n": 0.0}
            spots.append(at[k])
    for (lon, lat, nm, wt, p), v in sorted(boards.items(), key=lambda x: (x[0][0], x[0][1], x[0][2] or "", x[0][3] or 0, x[0][4])):
        s = at[(lon, lat, nm)]
        s[p] += v
        s["name"] = s["name"] or nm
        if wt is not None:
            s["w"] += wt * v
            s["n"] += v
    rows = [[round(s["lon"], 5), round(s["lat"], 5), s["name"], round(s["am"] + s["pm"]), round(s["w"] / s["n"], 1) if s["n"] else None,
             round(s["am"]), round(s["pm"])] for s in spots]
    return sorted((r for r in rows if r[3] >= 1), key=lambda r: (-r[3], r[0], r[1]))


def flows(legs_path, routes_path, hs_path=None, by_school=False, tracts=()):
    """Per neighborhood and district, for commutes and (with hs_path) school trips: the riders with a routed transit trip
    (n; nm, those whose trip boards Muni), how many of them are on board each stretch of the way there (f: [stretch, riders]) and the lines they ride
    most (lines: [GTFS route, riders riding it]). A stretch is a muni-peak.json stop-to-stop bus stretch, carrying its
    share of readings at standing room or fuller in the morning trip window (the crowding map's), or, for a leg with no
    such stretch (the F, cable cars, BART, and the bus lines with too few readings), a piece of the leg's own
    path between two boarding or alighting points, with no crowding figure. Riders as the main file counts them: a
    commute weighs its commuters times the home tract's ACS transit share, a student their zip's share of the school's
    9-12 students. Only routed trips draw; the main file's routed and srouted say what share that leaves out. With tracts
    (GEOIDs), their commutes too, as areas.tract: a tract's riders are among its neighborhood's, so the stretch table
    is the same with or without them."""
    S, P = stretches()
    NTD, C, R, L = read(NT), read(COMMUTES), read(routes_path), read(legs_path)
    transit = dict(zip(NTD["geoid"], NTD["metrics"]["mode_transit"]))
    bg_area = {r[0]: (r[3], r[4]) for r in read(INPUTS)["bg"]}
    memo = {}

    twin = stretch_twins(P["seg"])
    twins = collections.defaultdict(list)
    for i, t in twin.items():
        twins[t].append(i)

    def hits(route, coords):
        k = (route, tuple(coords))
        if k not in memo:
            memo[k] = list(dict.fromkeys(twin[i] for i in leg_hits(S, route, coords)))
        return memo[k]

    trips = []   # (group, block group, weight, rides)
    for i, (o, w, n) in enumerate(R["work"]["pairs"]):
        g = C["bg"][o]
        if C["home"][o] == C["work"][w]:
            continue
        it = L["work"].get(str(i))
        rides = rides_of(it)
        rn = n * (transit.get(g[:11]) or 0.0)
        if rides and rn > 0:
            trips.append(("commute", g, rn, rides, None))
    if hs_path:
        HS = read(hs_path)
        kids = {r["geoid"]: r["a15_17"] for r in read(P12)["records"]}
        zw = collections.Counter()
        for g, z in zip(HS["geoid"], HS["block_zip"]):
            if z:
                zw[z] += kids.get(g, 0)
        for b, (g, z) in enumerate(zip(HS["geoid"], HS["block_zip"])):
            if not z or not zw[z]:
                continue
            for j, n in HS["zips"].get(z, []):
                w = n * kids.get(g, 0) / zw[z]
                it = L["high"].get("%d|%d" % (b, j)) if w else None
                rides = rides_of(it)
                if rides:
                    trips.append(("school", g[:12], w, rides, j))
    # a leg with no bus stretch is cut at every point where some such leg of its line boards or alights
    stops = collections.defaultdict(set)
    for _, _, _, rides, _ in trips:
        for lg in rides:
            if not (counted(lg[0], lg[1]) and hits(lg[1], lg[2])):
                c = lg[2]
                stops[lg[1]].update({(c[0], c[1]), (c[-2], c[-1])})

    def pieces(route, c):
        pts = [(c[k], c[k + 1]) for k in range(0, len(c) - 1, 2)]
        out, cur = [], [pts[0]]
        for q in pts[1:]:
            cur.append(q)
            if q in stops[route] and len(cur) > 1:
                out.append(tuple(cur))
                cur = [q]
        if len(cur) > 1:
            out.append(tuple(cur))
        return out

    def order(route, coords, idx):
        """Bus stretch rows idx in the order the leg rides them: by where each one's middle falls along the leg's path."""
        path = [xy(coords[i], coords[i + 1]) for i in range(0, len(coords) - 1, 2)]
        mids = {s[6]: (s[0], s[1]) for s in S[route] if len(s) > 6}

        def pos(i):
            pt, best, at, run = mids[i], None, 0.0, 0.0
            for a, b in zip(path, path[1:]):
                vx, vy = b[0] - a[0], b[1] - a[1]
                L = math.hypot(vx, vy)
                t = 0.0 if L == 0 else max(0.0, min(1.0, ((pt[0] - a[0]) * vx + (pt[1] - a[1]) * vy) / (L * L)))
                d = math.hypot(pt[0] - a[0] - t * vx, pt[1] - a[1] - t * vy)
                if best is None or d < best:
                    best, at = d, run + t * L
                run += L
            return at
        return sorted(idx, key=lambda i: (pos(i), i))

    acc = collections.defaultdict(collections.Counter)   # (level, area, group) -> {stretch key: riders}
    trans = collections.defaultdict(collections.Counter)  # (level, area, group) -> {(stretch, next stretch): riders}
    lines = collections.defaultdict(collections.Counter)
    who = collections.Counter()
    who_m = collections.Counter()   # of them, the riders whose trip boards Muni (the rest ride only BART or Caltrain)
    B = board_stops(P)
    stand = collections.defaultdict(collections.Counter)  # (level, area) -> {stretch key: riders x standing-room minutes each way}
    boards = collections.defaultdict(collections.Counter)  # (level, area) -> {(lon, lat, stop, wait, peak): riders}
    mm = {}

    def standing(route, coords, mins):
        """A commuter's standing-room minutes on a leg, the way to work and the way home averaged."""
        k = (route, tuple(coords))
        if k not in mm:
            mm[k] = sum(leg_match(S, route, coords, p, p in BACK)[1] for p in TRIP) / len(TRIP)
        return mins * mm[k]

    for grp, g, wt, rides, sj in trips:
        if by_school and sj is None:
            continue
        h, d = bg_area.get(g, ("?", None))
        seq, rl, onb = [], set(), {}
        for lg in rides:
            rl.add(lg[1])
            hs_ = hits(lg[1], lg[2]) if counted(lg[0], lg[1]) else []
            ks = [("b", x) for x in order(lg[1], lg[2], hs_)] if hs_ else [("p", lg[1], pc) for pc in pieces(lg[1], lg[2])]
            seq += [k for k in ks if not seq or seq[-1] != k]
            if hs_ and grp == "commute":
                for k in ks:
                    onb.setdefault(k, standing(lg[1], lg[2], lg[4]))
        keys = set(seq)
        steps = set(zip(seq, seq[1:]))
        lvs = (("school", str(sj)),) if by_school else (("hood", h), ("district", None if d is None else str(d)))
        if grp == "commute" and g[:11] in tracts:
            lvs += (("tract", g[:11]),)
        for lv, a in lvs:
            if a is None:
                continue
            who[(lv, a, grp)] += wt
            if any(muni(lg[1]) for lg in rides):
                who_m[(lv, a, grp)] += wt
            for k in keys:
                acc[(lv, a, grp)][k] += wt
            for st_ in steps:
                trans[(lv, a, grp)][st_] += wt
            for r in rl:
                lines[(lv, a, grp)][r] += wt
            if grp == "commute" and lv == "district":
                for k, v in onb.items():
                    stand[(lv, a)][k] += wt * v
                for lg in rides:
                    if not muni(lg[1]):   # BART and Caltrain boardings aren't Muni stops and have no Muni wait
                        continue
                    for p in WAITS:
                        boards[(lv, a)][board_at(B, lg[1], lg[2], p) + (p,)] += wt
    # the stretch table: bus stretches in muni-peak.json's order, then the pieces by line and path; only those drawn
    used = set()
    for c in acc.values():
        used.update(k for k, v in c.items() if round(v) >= 1)
    names = [ln.split(" ")[0] for ln in P["lines"]]
    keyed = sorted(used, key=lambda k: (0, k[1], "", ()) if k[0] == "b" else (1, 0, k[1], k[2]))
    routes = sorted({names[P["seg"][k[1]][0]] if k[0] == "b" else k[1] for k in keyed})
    ri = {r: x for x, r in enumerate(routes)}
    col = COLS[FLOW_WINDOW]
    st, at = [], {}
    for k in keyed:
        at[k] = len(st)
        if k[0] == "b":
            r = P["seg"][k[1]]
            vs = [P["seg"][i][col] for i in twins[k[1]] if col < len(P["seg"][i]) and P["seg"][i][col] is not None]
            v = max(vs) if vs else None
            st.append([ri[names[r[0]]], r[5], None if v is None else round(v, 3)])
        else:
            st.append([ri[k[1]], encode(k[2]), None])
    geom = lambda k: decode(P["seg"][k[1]][5]) if k[0] == "b" else list(k[2])
    areas = {"school": {}} if by_school else {"hood": {}, "district": {}, **({"tract": {}} if tracts else {})}
    for (lv, a, grp), c in sorted(acc.items(), key=lambda x: (x[0][0], x[0][1], x[0][2])):
        f = sorted(([at[k], round(v)] for k, v in c.items() if round(v) >= 1), key=lambda x: x[0])
        top = sorted(lines[(lv, a, grp)].items(), key=lambda x: (-x[1], x[0]))[:FLOW_LINES]
        n = round(who[(lv, a, grp)])
        tr = sorted(((geom(k1), geom(k2), v) for (k1, k2), v in trans[(lv, a, grp)].items()), key=lambda x: (x[0], x[1]))
        # and where two of the top lines stop running side by side (the 49 leaving the 14R's Mission Street)
        by_line = collections.defaultdict(list)
        for k, v in c.items():
            if round(v) >= 1:
                by_line[names[P["seg"][k[1]][0]] if k[0] == "b" else k[1]].append((geom(k), v))
        side = [(ln, sorted(by_line[ln])) for ln, _ in top[:PART_LINES] if ln in by_line]
        br = branches([tr], n, partings(side, max(BRANCH_MIN, BRANCH_SHARE * n)))
        o = areas[lv].setdefault(a, {})[grp] = {"n": n, "nm": round(who_m[(lv, a, grp)]), "f": f,
                                                "lines": [[r, round(v)] for r, v in top], "br": br}
        if grp == "commute" and lv == "district":
            back = {at[k]: k for k in c if k in at}
            o["min"] = [round(stand[(lv, a)][back[i]] / c[back[i]], 1) if back[i] in stand[(lv, a)] else None for i, _ in f]
            o["w"] = wait_spots(boards[(lv, a)])
    return {
        "about": "Per neighborhood (hood) and supervisor district (and tract, the FOCUS_TRACTS a story names, commutes only), for commutes and SFUSD high schoolers' school trips: n, "
                 "the riders with a routed transit trip (Muni, BART or Caltrain); nm, those of them whose trip boards Muni; f, how many of them are on board each stretch of the way there "
                 "[index into st, riders]; lines, the lines they ride most [GTFS route, riders riding it]; br, a label for "
                 "each way out of each branch point, where one stream of riders arriving together splits [lon, lat, "
                 "riders, percent of the riders taking that stream's labelled ways, branch point number]; a point's "
                 "percents sum to 100, and a way under the floor has no label and is out of the base; and for "
                 "a district's commutes, both ways: min, beside f, each stretch's commuters' average minutes at standing room on that "
                 "line each way (morning and evening averaged); w, where they get on, morning and evening [lon, lat, stop, "
                 "boardings a day, their average wait in minutes, morning boardings, evening boardings]. st: "
                 "[index into lines, geometry (1e-5 degrees, first point absolute then deltas), share of readings at "
                 "standing room or fuller 7:55 to 9:30 AM on school days, or null where the line sends none]. "
                 "tools/muni/crowded-commutes.py says how.",
        "window": FLOW_WINDOW, "lines": routes, "st": st, "areas": areas, "routing": routing_build(L["params"])["id"],
        "crowd": P["crowd"], "gtfs_sha256": L["params"]["gtfs_sha256"],
    }


# A branch: a point where one stream of riders arriving together splits between ways that part by more than BRANCH_DEG,
# two or more of them each carrying at least BRANCH_MIN riders and BRANCH_SHARE of the area's routed riders. Each way's
# label prints its riders and its percent of the riders taking the labelled ways out of that stream, so a branch
# point's labels sum to 100; a way under the floor gets no label and is out of the percent's base. Two streams that only
# cross (one arriving east and going on east, the other arriving north and going on north) are no branch. At most
# BRANCH_MAX branch points an area, the biggest second way first, none within BRANCH_GAP_FT of a bigger one.
NODE_FT = 400                             # stretch ends within this, arriving the same way, are one stream's point
BRANCH_DEG = 25
BRANCH_MIN = 30
BRANCH_SHARE = 0.03
BRANCH_MAX = 6
BRANCH_GAP_FT = 1500
BRANCH_AT_FT = 1200                       # each way's label sits this far along its biggest stretch (or at its middle)


def along(pts, ft):
    """The point ft feet along a [(lon, lat)] path, or its middle when it is shorter than twice that."""
    P2 = [xy(*q) for q in pts]
    L = [math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(P2, P2[1:])]
    goal = min(ft, sum(L) / 2)
    acc = 0.0
    for (a, b), l, (qa, qb) in zip(zip(P2, P2[1:]), L, zip(pts, pts[1:])):
        if acc + l >= goal and l > 0:
            t = (goal - acc) / l
            return (qa[0] + t * (qb[0] - qa[0]), qa[1] + t * (qb[1] - qa[1]))
        acc += l
    return pts[-1]


def bearing(a, b):
    """Degrees from (lon, lat) a to b, in feet."""
    (x0, y0), (x1, y1) = xy(*a), xy(*b)
    return math.degrees(math.atan2(y1 - y0, x1 - x0))


def same_way(d1, d2):
    return abs((d1 - d2 + 180) % 360 - 180) < BRANCH_DEG


def split_labels(ways, floor):
    """One stream's labels: ways [(riders, (lon, lat) label point)]. Those carrying at least floor, when two or more do,
    each [lon, lat, riders, percent of the labelled ways' riders], the percents rounded to sum to exactly 100 (largest
    remainder); else []."""
    big = sorted((w for w in ways if w[0] >= floor), key=lambda w: (-w[0], w[1]))
    if len(big) < 2:
        return []
    tot = sum(w[0] for w in big)
    raw = [100 * w[0] / tot for w in big]
    pct = [int(r) for r in raw]
    for k in sorted(range(len(big)), key=lambda k: (-(raw[k] - pct[k]), k))[:100 - sum(pct)]:
        pct[k] += 1
    return [[round(w[1][0], 5), round(w[1][1], 5), round(w[0]), p] for w, p in zip(big, pct)]


PART_LINES = 6                            # the top lines checked pairwise for where they part
PART_FT = 150                             # two lines run side by side where one passes within this of the other, same way
PART_STEP = 100                           # each line sampled this often
PART_AFTER = 6                            # samples apart (600 ft) before a parting counts, and where its labels go


def sample(pts):
    """A path [(lon, lat)] every PART_STEP feet: [(x, y, unit dx, dy, lon, lat)]."""
    out = []
    for qa, qb in zip(pts, pts[1:]):
        a, b = xy(*qa), xy(*qb)
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        if L == 0:
            continue
        ux, uy = (b[0] - a[0]) / L, (b[1] - a[1]) / L
        for i in range(max(1, int(L // PART_STEP))):
            t = i * PART_STEP / L
            out.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), ux, uy, qa[0] + t * (qb[0] - qa[0]), qa[1] + t * (qb[1] - qa[1])))
    return out


def partings(side, floor):
    """Where two of the top lines stop running side by side: side [(route, [(path, riders)])], biggest first. The
    stream is every top line running with them just before the parting, each on the stretch it rides there; it splits
    into those going on with one line and those going on with the other (a line going neither way is out of both).
    Returns [(smaller way's riders, point, labels)], labels split_labels()'s, PART_AFTER samples past the parting on
    each line."""
    grids = {}
    for ln, segs in side:
        g = collections.defaultdict(list)
        for si, (pts, v) in enumerate(segs):
            for p_ in sample(pts):
                g[(int(p_[0] // PART_FT), int(p_[1] // PART_FT))].append((p_, si))
        grids[ln] = g

    def close(p_, ln):
        """The (distance, sample, stretch index) of line ln within PART_FT of p_, running the same way, or None."""
        cx, cy = int(p_[0] // PART_FT), int(p_[1] // PART_FT)
        best = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for q, si in grids[ln][(cx + dx, cy + dy)]:
                    d = math.hypot(q[0] - p_[0], q[1] - p_[1])
                    if d <= PART_FT and q[2] * p_[2] + q[3] * p_[3] > 0.7 and (best is None or d < best[0]):
                        best = (d, q, si)
        return best
    found = []
    for A, segsA in side:
        for B, segsB in side:
            if A == B:
                continue
            for pts, v in segsA:
                if v < floor:
                    continue
                S2 = sample(pts)
                near_ = [close(p_, B) for p_ in S2]
                for i in range(len(S2) - PART_AFTER):
                    if near_[i] and not any(near_[i + 1:i + 1 + PART_AFTER]):
                        _, q, si = near_[i]
                        if segsB[si][1] < floor:
                            continue
                        # B's label PART_AFTER samples on along its own stretch from where A left it
                        SB = sample(segsB[si][0])
                        j = min(range(len(SB)), key=lambda k: math.hypot(SB[k][0] - q[0], SB[k][1] - q[1]))
                        pb = SB[min(len(SB) - 1, j + PART_AFTER)]
                        pa = S2[i + PART_AFTER]
                        # the stream: each top line on the street at the parting, by the way it goes on
                        wa = wb = 0.0
                        for C, segsC in side:
                            at = close(S2[i], C)
                            if at is None:
                                continue
                            vc = segsC[at[2]][1]
                            if close(pa, C):
                                wa += vc
                            elif close(pb, C):
                                wb += vc
                        labels = split_labels([(wa, (pa[4], pa[5])), (wb, (pb[4], pb[5]))], floor)
                        if labels:
                            found.append((min(wa, wb), (S2[i][0], S2[i][1]), labels))
                        break
    return found


def branches(sets, n, extra=()):
    """Branch labels for one area's flow. sets: lists of steps [(path, next path, riders)], the riders who ride a
    stretch and then the next one; n the area's routed riders; extra, partings()'s. A branch point is where the stretch
    ends of one stream (within NODE_FT of each other, arriving the same way within BRANCH_DEG, the bearing of each
    stretch's last BRANCH_AT_FT) meet and its riders go on in ways that part by more than BRANCH_DEG (the bearing of
    the next stretch's first BRANCH_AT_FT), two or more ways each carrying at least BRANCH_MIN riders and BRANCH_SHARE
    of n. Returns [[lon, lat, riders, percent, point]] for each labelled way, its label BRANCH_AT_FT along its biggest
    next stretch, the percent of the riders taking the stream's labelled ways (so a point's percents sum to 100), point
    numbering the branch points; sorted."""
    floor = max(BRANCH_MIN, BRANCH_SHARE * n)
    found = list(extra)
    for steps in sets:
        found += branch_points(steps, floor)
    keep = []
    for second, at, labels in sorted(found, key=lambda f: (-f[0], f[1])):
        if len(keep) >= BRANCH_MAX:
            break
        if all(math.hypot(at[0] - k[0][0], at[1] - k[0][1]) > BRANCH_GAP_FT for k in keep):
            keep.append((at, sorted(labels)))
    keep.sort(key=lambda k: k[1])
    return sorted(lab + [p] for p, (_, labels) in enumerate(keep) for lab in labels)


def branch_points(steps, floor):
    """[(second way's riders, point, labels)] for each branch point in one list of steps (branches())."""
    nodes, grid, by = [], collections.defaultdict(list), collections.defaultdict(list)
    for pts, nxt, v in steps:
        x, y = xy(*pts[-1])
        deg = bearing(along(list(pts)[::-1], BRANCH_AT_FT), pts[-1])
        cx, cy = int(x // NODE_FT), int(y // NODE_FT)
        hit = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for j in grid[(cx + dx, cy + dy)]:
                    if math.hypot(nodes[j][0] - x, nodes[j][1] - y) <= NODE_FT and same_way(nodes[j][2], deg):
                        hit = j if hit is None else min(hit, j)
        if hit is None:
            hit = len(nodes)
            nodes.append((x, y, deg))
            grid[(cx, cy)].append(hit)
        by[hit].append((nxt, v))
    found = []
    for j, outs in by.items():
        nexts = collections.Counter()
        for nxt, v in outs:
            nexts[tuple(nxt)] += v
        ways = []   # [riders, lead bearing, lead path]
        for nxt, v in sorted(nexts.items(), key=lambda o: (-o[1], o[0])):
            deg = bearing(nxt[0], along(list(nxt), BRANCH_AT_FT))
            for w in ways:
                if same_way(deg, w[1]):
                    w[0] += v
                    break
            else:
                ways.append([v, deg, list(nxt)])
        labels = split_labels([(w[0], along(w[2], BRANCH_AT_FT)) for w in ways], floor)
        if labels:
            found.append((sorted(l[2] for l in labels)[-2], nodes[j][:2], labels))
    return found


def flow_checks(F, d):
    """The flows file against the main file: every area there, each stretch index real, no stretch carrying more riders
    than the area's routed riders, each area's routed riders within its riders (or students), crowding shares in 0..1."""
    bad = []
    ns = len(F["st"])
    for x in F["st"]:
        if not 0 <= x[0] < len(F["lines"]) or len(x[1]) < 4 or (x[2] is not None and not 0 <= x[2] <= 1):
            bad.append("flows: bad stretch %s" % x[:1])
            break
    if len({(x[0], tuple(x[1])) for x in F["st"]}) < ns:
        bad.append("flows: %d stretches repeat another's line and geometry, so they draw twice" % (ns - len({(x[0], tuple(x[1])) for x in F["st"]})))
    for lv, rows, key in (("hood", d["hoods"], "name"), ("district", d["districts"], "id"),
                          ("tract", [t for t in d.get("tracts", []) if t["id"] in FOCUS_TRACTS], "id")):
        for x in rows:
            for grp, tot in (("commute", x["riders"]), ("school", x.get("students", 0))):
                if lv == "tract" and grp == "school":
                    continue
                a = F["areas"].get(lv, {}).get(str(x[key]), {}).get(grp)
                if a is None:
                    if tot >= 50 and (grp == "commute" or "school" in d):
                        bad.append("flows: %s %s has no %s flows" % (lv, x[key], grp))
                    continue
                if a["n"] > tot + 2:
                    bad.append("flows: %s %s %s routed %d over its %d" % (lv, x[key], grp, a["n"], tot))
                if any(not 0 <= i < ns for i, _ in a["f"]):
                    bad.append("flows: %s %s %s stretch index out of range" % (lv, x[key], grp))
                if a["f"] and max(v for _, v in a["f"]) > a["n"] + 1:
                    bad.append("flows: %s %s %s a stretch carries more than its riders" % (lv, x[key], grp))
                if any(not (0 < b[3] <= 100 and 0 < b[2] <= a["n"] + 1) for b in a.get("br", [])):
                    bad.append("flows: %s %s %s branch label out of range" % (lv, x[key], grp))
                if grp == "commute" and lv == "district":
                    m, w = a.get("min") or [], a.get("w") or []
                    if len(m) != len(a["f"]) or any(v is not None and not 0 <= v <= 90 for v in m):
                        bad.append("flows: %s %s standing-room minutes missing or out of range" % (lv, x[key]))
                    if any(v[4] is not None and not 0 < v[4] <= 30 for v in w) or any(abs(v[3] - v[5] - v[6]) > 1 for v in w):
                        bad.append("flows: %s %s a stop's wait or boardings out of range" % (lv, x[key]))
                    ob = [sum(v[c_] for v in w) for c_ in (5, 6)]
                    nm = a.get("nm", a["n"])   # the wait spots count Muni boardings, so the riders who board Muni
                    if nm >= 50 and (min(ob) < 0.9 * nm or abs(ob[0] - ob[1]) > len(w) + 2):
                        bad.append("flows: %s %s boardings %s a morning and evening for %d Muni riders" % (lv, x[key], ob, nm))
                pts = collections.defaultdict(list)
                for b in a.get("br", []):
                    pts[b[4] if len(b) > 4 else None].append(b[3])
                if any(k is None or len(v) < 2 or sum(v) != 100 for k, v in pts.items()):
                    bad.append("flows: %s %s %s a branch point's labels don't split one stream (%s)" % (lv, x[key], grp, dict(pts)))
                if [i for i, _ in a["f"]] != sorted({i for i, _ in a["f"]}):
                    bad.append("flows: %s %s %s stretches not unique and sorted" % (lv, x[key], grp))
    return bad


def checks(d):
    bad = []
    B = read(BUDGET)
    plan = {h["name"]: r[2] for h, r in zip(B["hoods"], B["trips"]["w"]["today"]["hood"])}
    for h in d["hoods"]:
        if abs(plan.get(h["name"], -99) - h["commuters"]) > ROUND:
            bad.append("%s: %d commuters, the planner's %s" % (h["name"], h["commuters"], plan.get(h["name"])))
    dplan = {x["id"]: r[2] for x, r in zip(B["districts"], B["trips"]["w"]["today"]["district"])}
    for x in d["districts"]:
        if abs(dplan.get(x["id"], -99) - x["commuters"]) > ROUND:
            bad.append("District %s: %d commuters, the planner's %s" % (x["id"], x["commuters"], dplan.get(x["id"])))
    for lv in ("hoods", "districts", "tracts"):
        if lv not in d:
            continue
        s = sum(x["riders"] for x in d[lv])
        if abs(s - d["city"]["riders"]) > len(d[lv]) + 1:
            bad.append("%s riders sum to %d, the city %d" % (lv, s, d["city"]["riders"]))
    if "tracts" in d:
        if len(d["tracts"]) < 240 or len({x["id"] for x in d["tracts"]}) != len(d["tracts"]):
            bad.append("%d tracts, or a tract repeated" % len(d["tracts"]))
        for x in d["tracts"]:
            if not 0 <= x["rn"] <= x["riders"] + 1:
                bad.append("tract %s: %s routed riders of %s" % (x["id"], x["rn"], x["riders"]))
            if x["riders"] and x["min"] is None:
                bad.append("tract %s has riders but no min" % x["id"])
        if sum(x["rn"] >= TRACT_FLOOR for x in d["tracts"]) < 150:
            bad.append("only %d tracts with %d routed riders" % (sum(x["rn"] >= TRACT_FLOOR for x in d["tracts"]), TRACT_FLOOR))
    for lv in ("hoods", "districts", "tracts"):
        rows = d.get(lv, []) + ([d["city"]] if lv == "hoods" else [])
        if "access" not in d["city"]:
            break
        for x in rows:
            a = x.get("access")
            if a is None or not 0 <= a[0] <= a[1] + 1:
                bad.append("%s %s access %s" % (lv, x.get("name") or x.get("id") or "city", a))
        if lv != "hoods" and abs(sum(x["access"][1] for x in d[lv]) - d["city"]["access"][1]) > len(d[lv]) + 1:
            bad.append("%s access commuters don't sum to the city's" % lv)
    for x in d["hoods"] + d["districts"] + [d["city"]]:
        for p in PEAKS:
            v = x[p][1]
            if v is not None and not 0 <= v <= 1:
                bad.append("%s %s share %s" % (x.get("name") or x.get("id") or "city", p, v))
            if x[p][0] > x["riders"] + 1:
                bad.append("%s %s: more crowded than riders" % (x.get("name") or x.get("id") or "city", p))
    if "school" in d:
        for lv in ("hoods", "districts"):
            s = sum(x["students"] for x in d[lv])
            if abs(s - d["city"]["students"]) > len(d[lv]) + 1:
                bad.append("%s students sum to %d, the city %d" % (lv, s, d["city"]["students"]))
        for x in d["hoods"] + d["districts"] + [d["city"]]:
            for p in BELLS:
                v = x[p][1]
                if v is not None and not 0 <= v <= 1:
                    bad.append("%s %s share %s" % (x.get("name") or x.get("id") or "city", p, v))
                if x[p][0] > x["students"] + 1:
                    bad.append("%s %s: more crowded than students" % (x.get("name") or x.get("id") or "city", p))
        if not 0 < d["city"]["students"] <= d["school"]["placed"] + 1:
            bad.append("%s students routed of %s placed" % (d["city"]["students"], d["school"]["placed"]))
        if (d["city"]["scover"] or 0) < MIN_COVER:
            bad.append("only %s of school trips' morning bus minutes have a bell-time crowding figure" % d["city"]["scover"])
    # crowded minutes, bus minutes and excess wait: crowded within bus within ride minutes, waits in range
    for x in d["hoods"] + d["districts"] + [d["city"]]:
        nm = x.get("name") or x.get("id") or "city"
        for k, ck in (("min", "ecover"), ("smin", "secover")):
            m = x.get(k)
            if m is None:
                if (x["riders"] if k == "min" else x.get("students", 0)) > 0:
                    bad.append("%s has riders but no %s" % (nm, k))
                continue
            if not 0 <= m[0] <= m[1] + 0.1 or not m[1] <= m[3] + 0.1:
                bad.append("%s %s: crowded %s, bus %s, ride %s minutes out of order" % (nm, k, m[0], m[1], m[3]))
            if not 0 <= m[2] <= MAX_EWT_DAY:
                bad.append("%s %s: %s excess wait minutes a day" % (nm, k, m[2]))
            # average wait = scheduled + excess (rounding allowed), never under the excess, at most MAX_WAIT_DAY
            if (len(m) < 7 or not 0 <= m[4] or abs(m[5] - m[4] - m[6]) > 0.11 or m[5] < m[6] or m[6] < m[2] - 0.1
                    or m[5] > MAX_WAIT_DAY):
                bad.append("%s %s: average wait %s, scheduled %s, excess %s minutes a day" % (nm, k, m[5:6], m[4:5], m[6:7]))
            if x[ck] is not None and not 0 <= x[ck] <= 1:
                bad.append("%s %s %s" % (nm, ck, x[ck]))
    for x in d["districts"] + d["hoods"] + [t for t in d.get("tracts", []) if t["id"] in FOCUS_TRACTS]:
        nm = ("Tract %s" % x["id"] if "hood" in x else "District %s" % x["id"]) if "id" in x else x["name"]
        if "dest" not in x:
            bad.append("%s: no destinations" % nm)
        elif abs(sum(v for _, v in x["dest"]) - x["riders"]) > len(x["dest"]) + 1:
            bad.append("%s: destinations sum to %d, its riders %d" % (nm, sum(v for _, v in x["dest"]), x["riders"]))
    for x in d["districts"]:
        if not x["lines"] or sum(v for _, v in x["lines"]) > 1.001:
            bad.append("District %s: key lines %s" % (x["id"], x["lines"]))
    # who has a routed trip, and how much of their riding has a crowding reading
    for x in d["hoods"] + d["districts"] + [d["city"]]:
        nm = x.get("name") or x.get("id") or "city"
        v = x.get("am_trip", [0, None])[1]
        if v is not None and not 0 <= v <= 1:
            bad.append("%s am_trip share %s" % (nm, v))
        for who, rk, ck, lk in (("riders", "routed", "cover", "rail"), ("students", "srouted", "scover", "srail")):
            if who == "students" and "school" not in d:
                continue
            r = x.get(rk)
            if r is None:
                if x.get(who, 0) > 0:
                    bad.append("%s has %s but no %s" % (nm, who, rk))
                continue
            if not 0 <= r <= 1:
                bad.append("%s %s %s" % (nm, rk, r))
            if x.get(ck) is not None and x.get(lk) is not None and x[ck] > 1 - x[lk] + 0.02:
                bad.append("%s: %s %s over the non-rail share %s" % (nm, ck, x[ck], round(1 - x[lk], 2)))
    for k in ("routed",) + (("srouted",) if "school" in d else ()):
        if (d["city"].get(k) or 0) < ROUTED_FLOOR:
            bad.append("only %s of the city's %s have a routed Muni trip" % (d["city"].get(k), "students" if k == "srouted" else "riders"))
    for ln, v in d.get("busier", {}).items():
        if not 0 <= v <= 1:
            bad.append("line %s busier-direction share %s" % (ln, v))
    cw = (d["city"].get("min") or [None] * 6)[5:6]
    if not cw or not CITY_WAIT[0] <= cw[0] <= CITY_WAIT[1]:
        bad.append("the city's average wait %s minutes a day, outside %s" % (cw, CITY_WAIT))
    if (d["city"]["ecover"] or 0) < MIN_COVER:
        bad.append("only %s of commute boardings have an excess wait figure" % d["city"]["ecover"])
    c = d["coverage"]["bus_minutes_with_figure_am"]
    if c is None or c < MIN_COVER:
        bad.append("only %s of AM bus ride minutes have a crowding figure" % c)
    return bad


def routing_dir():
    return pathlib.Path(os.environ.get("CC_LEGS") or "~/.local/share/sf-works/crowded-commutes").expanduser()


SCHOOLS = SITE / "muni-school-flows.json"


def schools_file(d, F):
    """SCHOOLS: per SFUSD high school (build()'s "schools", popped from d so OUT keeps its shape), its students' figures
    as a district's school fields, and its flow (flows(by_school=True)), keyed by the school's index in schools."""
    sch = d.pop("schools", [])
    fa = {}
    for i, x in enumerate(sch):
        j = str(x.pop("j"))
        if j in F["areas"]["school"]:
            fa[str(i)] = F["areas"]["school"][j]["school"]
    return {
        "about": "Per SFUSD high school, the high schoolers riding Muni to it (SFUSD Public Data Dashboard 2025-26 home "
                 "zips by school, each zip's students spread over its blocks by 2020 census 15 to 17 year olds): "
                 "schools [name, at, students, bell_am, bell_pm, srouted, smin, ...] as a district's school fields in "
                 "muni-crowded-commutes.json, and flow, keyed by the school's place in schools: its students on board "
                 "each stretch of the way there, as muni-rider-flows.json's areas. tools/muni/crowded-commutes.py says how.",
        "schools": sch,
        "flow": {"lines": F["lines"], "st": F["st"], "window": F["window"],
                 "areas": fa},
        "source": d.get("school", {}).get("source"), "read": d["read"], "gtfs_sha256": d["gtfs_sha256"],
        "routing": d["routing"]["id"],
    }


def school_checks(s):
    """Every school with students has a flow; no flow stretch carries more than its school's routed students; the
    schools' students sum to under the placed high schoolers."""
    bad = []
    for i, x in enumerate(s["schools"]):
        a = s["flow"]["areas"].get(str(i))
        if x["students"] >= 50 and not a:
            bad.append("%s has %d students and no flow" % (x["name"], x["students"]))
        if a and any(r > a["n"] + 1 for _, r in a["f"]):
            bad.append("%s flow carries more than its %d students" % (x["name"], a["n"]))
        if a and any(i_ >= len(s["flow"]["st"]) for i_, _ in a["f"]):
            bad.append("%s flow indexes no stretch" % x["name"])
    if not s["schools"]:
        bad.append("no schools")
    return bad


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--legs", help="the convenience map build's muni-legs.json")
    ap.add_argument("--routes", help="the convenience map build's routes.json")
    ap.add_argument("--high-schools", help="the convenience map build's high-schools.json (the School bell views)")
    ap.add_argument("--check", action="store_true", help="run the checks on the file on disk")
    ap.add_argument("--dests", action="store_true",
                    help="rewrite only each district's and neighborhood's dest in OUT from --routes (the LODES pairs; no "
                         "itineraries, so no routing), leaving every other field; fails if a district's dest changes, "
                         "since that means --routes isn't the build OUT was made from")
    ap.add_argument("--focus-flows", action="store_true",
                    help="add only the FOCUS_TRACTS tracts' commute flows to FLOWS (areas.tract) from --legs and --routes, "
                         "leaving the rest (with --high-schools, as the stretch table counts school trips too); fails unless the rebuilt "
                         "neighborhood and district flows and stretch table "
                         "match FLOWS, so the tract flows come from the build the file was made from")
    ap.add_argument("--update", action="store_true", help="rebuild from the kept routing, or keep the last files where there is none")
    ap.add_argument("--schools", action="store_true",
                    help="write only SCHOOLS (each high school's students' figures and flow), leaving OUT and FLOWS as they are")
    a = ap.parse_args()
    if a.update:
        read(PEAK)   # the step's input even on a day it can't build: see the docstring
        paths = [routing_dir() / f for f in ROUTING]
        missing = [str(p) for p in paths if not p.is_file()]
        if missing:
            print("crowded-commutes: no kept routing (%s), so the last files stand" % ", ".join(missing))
            return
        a.legs, a.routes, a.high_schools = paths
    if a.dests:
        if not a.routes:
            ap.error("--dests needs --routes")
        d = read(OUT)
        NTD, C, R = read(NT), read(COMMUTES), read(a.routes)
        transit = dict(zip(NTD["geoid"], NTD["metrics"]["mode_transit"]))
        dest = work_dests(R, C, transit, {r[0]: (r[3], r[4]) for r in read(INPUTS)["bg"]})
        bad = ["District %s: dest from %s differs from %s's" % (x["id"], a.routes, OUT.name)
               for x in d["districts"] if dest_list(dest["district"][x["id"]]) != x["dest"]]
        for h in d["hoods"]:
            h["dest"] = dest_list(dest["hood"][h["name"]])
        for t in d["tracts"]:
            t.pop("dest", None)
            if t["id"] in FOCUS_TRACTS:
                t["dest"] = dest_list(dest["tract"][t["id"]])
        bad += checks(d)
        if not bad:
            OUT.write_text(json.dumps(d, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8")
            print("ok")
            return
        print("CHECK FAILED: " + "; ".join(bad))
        sys.exit(1)
    if a.focus_flows:
        if not (a.legs and a.routes and a.high_schools):
            ap.error("--focus-flows needs --legs, --routes and --high-schools")
        F, d = read(FLOWS), read(OUT)
        G = flows(a.legs, a.routes, a.high_schools, tracts=FOCUS_TRACTS)
        bad = []
        if G["routing"] != F.get("routing") or G["st"] != F["st"] or G["lines"] != F["lines"]:
            bad.append("the rebuilt stretch table or routing build differs from %s's" % FLOWS.name)
        for lv in ("hood", "district"):
            if G["areas"][lv] != F["areas"][lv]:
                bad.append("the rebuilt %s flows differ from %s's" % (lv, FLOWS.name))
        F["areas"]["tract"] = G["areas"].get("tract", {})
        F["about"] = G["about"]
        bad += flow_checks(F, d)
        if not bad:
            FLOWS.write_text(json.dumps(F, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8")
            print("ok")
            return
        print("CHECK FAILED: " + "; ".join(bad[:10]))
        sys.exit(1)
    if a.schools:
        if not (a.legs and a.routes and a.high_schools):
            ap.error("--schools needs --legs, --routes and --high-schools")
        sch = schools_file(build(a.legs, a.routes, a.high_schools), flows(a.legs, a.routes, a.high_schools, by_school=True))
        bad = school_checks(sch) + routing_check(read(OUT).get("routing")) + (
            [] if sch["routing"] == (read(OUT).get("routing") or {}).get("id") else ["the schools file's routing build differs from %s's" % OUT.name])
        if not bad:
            SCHOOLS.write_text(json.dumps(sch, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8")
        else:
            print("CHECK FAILED: " + "; ".join(bad))
            sys.exit(1)
        print("ok")
        return
    if a.check:
        d = read(OUT)
        F = read(FLOWS)
        rid = (d.get("routing") or {}).get("id")
        bad = checks(d) + flow_checks(F, d) + routing_check(d.get("routing"))
        if F.get("routing") != rid:
            bad.append("%s was built from routing build %s, %s from %s" % (FLOWS.name, F.get("routing"), OUT.name, rid))
        if SCHOOLS.exists() and read(SCHOOLS).get("routing") != rid:
            bad.append("%s was built from routing build %s, %s from %s" % (SCHOOLS.name, read(SCHOOLS).get("routing"), OUT.name, rid))
    else:
        if not (a.legs and a.routes):
            ap.error("--legs and --routes, or --check")
        d = build(a.legs, a.routes, a.high_schools)
        F = flows(a.legs, a.routes, a.high_schools, tracts=FOCUS_TRACTS)
        sch = schools_file(d, flows(a.legs, a.routes, a.high_schools, by_school=True)) if a.high_schools else None
        bad = checks(d) + flow_checks(F, d) + (school_checks(sch) if sch else []) + routing_check(d["routing"])
        if not bad:
            if sch:
                SCHOOLS.write_text(json.dumps(sch, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8")
            OUT.write_text(json.dumps(d, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8")
            FLOWS.write_text(json.dumps(F, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8")
    if bad:
        print("CHECK FAILED: " + "; ".join(bad))
        sys.exit(1)
    print("ok")


if __name__ == "__main__":
    main()
