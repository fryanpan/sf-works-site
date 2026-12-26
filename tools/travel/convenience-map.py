#!/usr/bin/env python3
"""A prototype map of how convenient walking, biking and Muni are against driving, for each daily trip type: per populated 2020 census block, door-to-door minutes by each mode, each mode's ratio to the car, and whether a comfortable option is competitive with driving. Writes out/convenience-map/ and scratch/embeds/convenience-map/index.html for review, and with --site the draft page's files in site/data/convenience-map/.

    # on the Mac first: the SFUSD high schools and each block's zip
    python tools/travel/convenience-map.py --high-schools
    # heavy routing, on a VM (never the Mac): Street Roles bike and walk routes, the car to work, the extra places
    # from OSM, every block to every high school and extra place, then R5 for Muni, then the routes the page draws
    python tools/travel/convenience-map.py --routes
    python tools/travel/convenience-map.py --extra-places --osm sf.osm.pbf
    python tools/travel/convenience-map.py --high
    python tools/travel/convenience-map.py --transit-only --osm sf.osm.pbf --gtfs muni.zip --workers 30
    python tools/travel/convenience-map.py --paths
    # the older and disabled view (OlderWalk), on a VM, then on the Mac its map.json and the comparison
    python tools/travel/convenience-map.py --older --routes; ... --older --high; ... --older --nth --workers 12
    ... convenience-map.py --older; ... convenience-map.py --older-compare
    # light, on the Mac: join the VM's files, write the map data, the page and its routes/ files
    SF_WORKS_SCRATCH=<path to the sf-works checkout>/scratch \
      ~/.venvs/sf-works-geo/bin/python tools/travel/convenience-map.py
    ... convenience-map.py --html     # rewrite index.html from the template only
    ... convenience-map.py --check    # the checks on out/convenience-map/map.json
    ... convenience-map.py --html --site   # the draft page's files, site/data/convenience-map/
    # Muni's measured excess wait and crowding, which every build adds (muni-adjust.json):
    python tools/travel/convenience-map.py --muni-legs --osm sf.osm.pbf --gtfs muni.zip  # VM
    ... tools/travel/muni-actual-waits.py --gtfs muni.zip            # muni-adjust.json
    ... convenience-map.py --muni-waits schedule                     # map-schedule.json only, for comparison
    # each other time of day (md, pm, ev): the same steps with --period, from --routes on, on a VM, each into
    # out/convenience-map-periods/<period>/; then the AM build's --html [--site] writes every period's page data
    python tools/travel/convenience-map.py --period pm --routes ...; ... muni-actual-waits.py --period pm ...
    # or every period's VM steps at once, Muni rerouted only where its inputs changed (a comfort change reroutes none)
    python tools/travel/convenience-map-rerun.py --osm sf.osm.pbf --gtfs muni.zip --gtfs-sha ... --gtfs-fetched ... \
        --osm-timestamp ... [--from muniwalk] [--periods pm,md,ev]
    # a street change (protected lanes, a Slow Street) on top of that run: only the walk and bike steps rerun
    python tools/travel/convenience-map-scenario.py tools/travel/scenarios/24th-st-posts.json --osm ... --gtfs ...

--site writes page.html (the template with the shared core filled in; the map head and colour tokens are left for
the site build), data.json (the page data) and markers.json to site/data/convenience-map/, which
site/src/pages/transportation-convenience-map.mjs publishes at /transportation/convenience-map as a draft. It writes no
routes: the per-block route files run to over 400 MB, more than the site repository can carry, so the draft page shows
each block's figures on a tap and draws no route. The overview embed is not written.

Bryan, 2026-12-01 (whitepaper front page): "would like to see for each trip type (trip types
we've been looking at) plus also consider nearest High School, how convenient is it to use transit, biking and walking
vs. driving? ... I would prefer to see maps", then: "think about how to get the whole idea across in one overview map
(or small multiples overview) that covers all trip types, citywide, and captures whether there's a safe enough
biking, walking or transit option that's competitive in terms of convenience with driving (and parking)".
The method and its sources: research/notes/street-safety-2026-11/2026-12-01-convenience-map-prior-work.md in sf-works.

TRIPS  residents-travel.py's: every populated 2020 census block (data/extract/census-blocks/2020.json) to the
  nearest place of each kind in data/full-map/destinations.json (grocery, elementary school, high school, library,
  park, commercial district), and work as the actual commute: LEHD LODES 2023 SF-to-SF commuters by home and work
  block group, each at the network corner site/data/street-roles/commutes.json gives it (only commuters who leave
  their home block group). A block's work figure is its home block group's, the commuter-weighted median over its
  work block groups.
  WHY BLOCK GROUPS FOR COMMUTES (the other trips start from every block): two reasons, neither recorded when this
  was built, so both are [inference — mine], written down at Bryan's ask on 2026-12-15. (1) Size: block to block
  is millions of home-work pairs, each needing its own transit route; block groups make about 154,000, a few hours
  on the VM. (2) Noise: the Census adds noise to LODES on purpose, for privacy, and it is largest for one block,
  where most pairs hold 0 to 2 commuters; summing to block groups evens it out. Routing block to block is
  possible at a much longer VM run; it is not expected to move tract figures much [inference — mine].

WALK and BIKE (--routes)  On residents-travel.py's turn-aware Street Roles graph (Net), with its snapping, its
  one-way rule for bikes and its comfort shares per block (lib/comfort.py; corners set no share, only waits):
    walk     the shortest walk at WALK_FPM (230 ft a minute, Google's walking pace, Bryan's 2026-12-05 ruling).
    walk_c   the same as walk: walks count by time only (residents-travel.py WALK_BY_TIME), so every open block
             scores 100; null where no walk exists within LIMIT_MIN.
    bike     the shortest legal ride at RIDE_MPH (10 mph) on the flat, slowed and sped by hills, any street, plus
             BIKE_START_MIN (added in the build). Walks and rides wait at signals and stop signs
             (CORNER_WAITS).
    bike_c   the fastest ride using only blocks at least COMFORT_PCT% of riders are comfortable on.
    tiers    walk and bike again at each of TIERS (10% to 90%), each its own search (tiers.json); walk_c and bike_c
             are the COMFORT_PCT tier's, and walk and bike the fastest on any street (BANDS). Each search also
             records its route's comfort level, its worst block (path_levels()). No stretch mid route is
             walked with the bike.
  The straight gaps from home and from the place to their corners are walked or ridden at the mode's speed.
CAR  The quickest drive on OpenStreetMap's drivable streets with their one-way streets kept (car_graph(), full-map.py
  drive_graph(directed=True)), each street driven at SF-CHAMP's congested speed for the period (lib/champ_speeds.py),
  timed by car_moving_min(): CAR_A_MIN plus CAR_CHAMP_B times SF-CHAMP's minutes, fit to Google's 8 AM drive times
  on general trips (QA test A8). Each end's zone TERMINAL time (MTC Travel Model One) is added for
  parking and the walks to and from the car; the flat CAR_ACCESS_MIN applies only with --flat-parking. Places are
  driven in --high and --nth, work corner to corner in --routes.
MUNI (--transit-only)  r5py (Conveyal R5) on SFMTA's GTFS and OpenStreetMap, a trip that rides Muni at least once,
  even where walking is faster (Bryan, 2026-12-02): transit_only() says how. Departures every minute of the period's hour (DEPART_HHMM,
  8:00 to 8:59 AM by default) on the feed's service date (out/full-map/muni-stops.json feed.serviceDate), walking at WALK_FPM, from each block's
  street-frontage origins (data/full-map/transit-origins.json). Up to LIMIT_MIN minutes; R5's minutes are door to
  door, so the walks to and from the stops are in them. --muni-walk scores those walks: at each tier, the extra
  minutes a walk leg takes on that tier's blocks (muni-walk.json, transit_tiers()). Muni to an assigned
  school or a job outside SF has no legs on file and isn't scored. Waits aren't scored. (--transit, the older
  Muni-or-walk matrix, is kept for transit.json, which the build still checks block order against.)
BART AND CALTRAIN (--rail, both by default)  Every R5 step routes on Muni's feed plus BART's and Caltrain's timetables
  (tools/travel/rail-gtfs.py --update keeps them in .cache/rail-gtfs/, route ids prefixed BART: and CT:), so an in-city
  trip can ride either. A rail ride waits by its timetable: the measured excess waits and crowding are Muni's only
  (muni-actual-waits.py RAIL_PREFIXES). --rail bart and --rail muni route on fewer feeds, and --rail-compare
  muni=<map.json> bart=<map.json> both=<map.json> prints what each adds and fails where a feed lowers a block's share.
MUNI'S ACTUAL WAITS AND CROWDING (--muni-waits, ewt-crowd by default)  Bryan, 2026-12-03: "let's use actual wait times
  per line from our excess wait analysis", and Bryan on 2026-12-05: "Add real
  waits and crowding based on time of day to the convenience map". Each boarding adds its line's measured excess wait
  in that hour, and each bus ride counts a crowded minute as --crowd-mult (1.4; Bryan, 2026-12-03: "And 1.4 sounds
  fine.") times over the share of the line's 511 reads crowded that hour. Each trip is the fastest total trip (Bryan,
  2026-12-08: "For transit please use the fastest total trip, including walking, using whatever mode works"): for each
  departure minute of the hour the fastest riding trip on any feed, its wait at home included, then the median over
  the minutes. Its minutes are R5's travel time matrix's where that beats R5's own walk (riding_minutes(), rides()),
  and its waits and crowding come from one itinerary search over the hour (--muni-timing matrix; lib/r5_fast.py
  fastest_trip() over the minutes that search lists), which can ride another line than the trip the matrix timed. A
  trip walking is faster for counts as a walk in every figure, which takes the best of Muni, walk and bike.
  tools/travel/muni-actual-waits.py says how the waits and crowding are added.
  TIMED ARRIVAL: where a trip's first ride is on a line-hour less frequent than every 12 minutes (Muni, by
  heat_line_hour.csv; Caltrain always, BART never), its wait at the first stop is 2 minutes and the wait at home isn't
  counted (lib/timed_wait.py; Bryan, 2026-12-14: "switch to timed arrival please for buses that are less frequent
  than 12 minutes. Please also do this for the convenience map"). muni-adjust.json carries it as each trip's fourth
  term, which muni_add() adds with the others.
  --muni-waits schedule, ewt or ewt-ukdft (MTC's crowding bands, for comparison) writes map-<setting>.json only.
TIME OF DAY (--period)  The same answer: "update convenience map to use different times of day (i.e. AM peak, PM peak,
  etc.)". The weekday AM peak (the default) writes out/convenience-map/; midday, PM peak and evening
  (lib/traffic_periods.py TRIP_HOURS) each write out/convenience-map-periods/<period>/ (period_setup()). A period
  changes Muni (R5 departs in the period's hour, with that hour's waits and crowding) and walk and bike (the comfort
  score on that period's traffic, TRIP_PERIOD) and the car (SF-CHAMP's congested speeds for the period,
  champ_speeds.MAP_PERIOD, car_graph()); only the AM peak's drive times are checked against Google (QA test A8). High
  school trips keep the AM peak's trip in every period (high_inputs()), and regional commutes and assigned schools keep
  the AM peak's Muni. The page shows the AM peak only (Bryan, 2026-12-14: "If it doesn't really make that much of a
  difference, let's just remove that option"): the other periods move every citywide share by about a point at most,
  except Golden Gate Park (up to 3 points) and evening Caltrain, which the About says (PERIOD_NOTE).
HIGH SCHOOL (--high-schools, --high)  Bryan, 2026-12-02: "high school is like work, people go all over". A block's
  trips are its 2020 ZCTA's SFUSD 9-12 students by school (high_schools()), scored as work is (spread()).
OTHER PLACES (--extra-places, --high, --nth)  EXTRA: major grocery, parks over 15 and over 50 acres, Golden Gate Park,
  pharmacy, doctor or clinic, BART and Caltrain, nearest place by each mode as for the Daily Trips map's places
  (extra_places() says where the points come from); doctor or clinic, restaurant, pizza and coffee to the third-nearest (NTH,
  nth_minutes()).
ROUTES (--paths, write_routes())  The route behind each walk and bike figure, and each nearest place's Muni itinerary,
  in scratch/embeds/convenience-map/routes/<block>.json, which the page fetches on a tap; spread trips (work, high
  school) list each destination there instead, drawn as circles.

THE MEASURE  A trip counts by the share of people free to not drive it: a smooth curve on its time ratio, the
  quickest of its walk, bike and Muni minutes over the drive with parking, half at the driving choice's centre (p_noncar(),
  MODE_CHOICE_FILE). Each route counts for the share of people comfortable on it, so a trip's expected share sums, over
  slices of people by comfort, the curve over the routes that slice is at ease on (mix_share(), best_share(); Bryan, 2026-12-04: "a route counts by its share comfortable"). The driving
  choices are OPTIONS. A trip type's headline is the sum over blocks of residents (students, commuters) x that share.

Checks (a failure exits 1 and leaves the old files): every block once, residents sum to the 2020 Census total the
Daily Trips map uses; every minute in 0..LIMIT_MIN or null; comfortable never faster than the fastest of its mode;
car minutes present for every block and daily kind. Idempotent: no run date is written, floats are rounded and keys sorted.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import collections
import math
import datetime as dt
import functools
import json
import re
import os
import subprocess
import time

ROOT = pathlib.Path(paths.ROOT)
SCR = pathlib.Path(os.environ.get("SF_WORKS_SCRATCH") or ROOT / "scratch")
EMBED = SCR / "embeds" / "convenience-map"
TEMPLATE = pathlib.Path(__file__).with_name("convenience-map.html")
CORE_JS = pathlib.Path(__file__).with_name("convenience-map-core.js")     # shared by the map and the overview embed
CORE_CSS = pathlib.Path(__file__).with_name("convenience-map-core.css")
OVERVIEW_TEMPLATE = pathlib.Path(__file__).with_name("convenience-overview.html")
OVERVIEW = SCR / "embeds" / "convenience-overview"   # the overview embed, ::scratch{block="convenience-overview"}
OUT = ROOT / "out" / "convenience-map"
AM_OUT = OUT   # the AM peak's run, whose high school trips every period keeps (high_inputs())
SITE_OUT = ROOT / "site" / "data" / "convenience-map"   # --site: the draft page's files
SITE = False
ROUTES = OUT / "routes.json"
TRANSIT = OUT / "transit.json"
MAP = OUT / "map.json"
DAILY = ROOT / "site/data/daily-trips.json"
ORIGINS = ROOT / "data/full-map/transit-origins.json"
DESTS = ROOT / "data/full-map/destinations.json"
STOPS = ROOT / "out/full-map/muni-stops.json"
COMMUTES = ROOT / "site/data/street-roles/commutes.json"

# routes.json, transit.json and out/full-map/blocks.json are by these six, in this order
PLACES = ["grocery", "elementary", "high", "library", "park", "commercial"]
# The walk and bike trips are scored on the network at the comfort map's default time of day (lib/traffic_periods.py
# DEFAULT, the weekday AM peak, 6 to 9 am; tools/travel/comfort-map.py writes its factors), the window DEPART_HHMM's
# 8:00 departure falls in, so a trip and the comfort map read the same traffic on every block (QA, 2026-12-04: on the
# peak hour an uncounted two-lane residential street read 169 vehicles an hour, on the map about 83).
from lib import traffic_periods  # noqa: E402
TRIP_PERIOD = traffic_periods.DEFAULT   # --period sets it (period_setup())
KINDS = [("grocery", "Any grocery store"), ("major", "Major grocery store"), ("elementary", "Elementary school"),
         ("middle", "Middle school"), ("high", "High school"), ("library", "Library"),
         ("park", "All parks"), ("park50", "Large parks (> 50 acres)"), ("ggp", "Golden Gate Park"),
         ("commercial", "Shops and services"), ("post", "Post office"), ("laundry", "Laundromat"),
         ("hardware", "Hardware store"), ("restaurant", "Restaurant"), ("pizza", "Pizza"), ("coffee", "Coffee shop"),
         ("pharmacy", "Pharmacy"),
         ("clinic", "Doctor or clinic"), ("bart", "BART station"), ("caltrain", "Caltrain station"), ("work", "Work")]
# Walking pace, here and in R5's walks to and from Muni: Google's own, the median of its 180 WALK answers on the A8
# trips (230 ft a minute; middle half 216 to 240), so our walks time the way Google's do (Bryan, 2026-12-05: "Let's
# match Google"). It replaces the 270 of the 2026-11-28 ruling, which lib/trip_weights.py's walking window still uses.
WALK_FPM = 230
RIDE_MPH = 10             # residents-travel.py's RIDE_MPH, the Daily Trips map's riding speed
RIDE_FPM = RIDE_MPH * 5280 / 60
COMFORT_PCT = 70          # a block or move counts as comfortable when at least 70% of people are comfortable on it (Bryan, 2026-12-03: "a bit more lenient and accepts streets with hit posts as \"separated\"")
LIMIT_MIN = 60            # longest trip timed, as the Daily Trips map's Muni matrix
OVER_LIMIT_MIN = 180      # --muni-legs: the pairs with no trip within LIMIT_MIN are routed again up to this (muni_legs())
CAR_FIXED_MIN = 3.0       # school-sim.py's CAR_FIXED_MIN inside full-map.py's car minutes, taken out here
# The car's moving minutes (Bryan, 2026-12-05: "Borrow speeds please. I don't want to necessarily be dependent on
# Google for routing yet"): each street, each way, at SF-CHAMP's congested speed for the map's period (SFCTA's model,
# after its traffic assignment; lib/champ_speeds.py joins it to OSM's drive network, one-way streets kept), the
# quickest route, then CAR_A_MIN plus CAR_CHAMP_B times SF-CHAMP's minutes. Google stays the check, not an input:
# the two numbers are fit to Google's traffic-aware 8 AM drive (Wed 9 Dec 2026) on the 120 training trips (seed 101)
# of QA test A8, least squares on the log ratio, and scored on the 90 trips of the three other samples. SF-CHAMP's
# own minutes run at a median 0.56 of Google's on these trips: its local streets move at about 17 mph, where
# Google's drives average about 10.6 [inference — mine: the model leaves out most of the stop sign and signal delay on
# local streets]. CAR_MOVE_MPH is no longer a speed of its own: the drive graph's weights are metres at
# CAR_MOVE_MPH x CAR_CHAMP_B per mile an hour of SF-CHAMP speed, so a weight of m metres is m / CAR_MOVE_MPH (in
# miles an hour) of minutes once CAR_CHAMP_B is applied, and car_term_times() turns minutes into metres the same way.
CAR_SPEEDS = "sfcta-champ"
CAR_A_MIN = 0.58
CAR_CHAMP_B = 1.49
CAR_MOVE_MPH = 11.45
# Each end of a drive joins the nearest street at its nearest point (full-map.py drive_graph(edge_snap=True)), as
# Google starts a drive on the street in front of the address, and the straight gap to the street isn't driven (the
# zone's TERMINAL time is the walk between car and door). Joining at the nearest node instead sent short drives round
# the corner and back: on the A8 retest, 9 of the 13 drives whose length was over 15% off Google's
# (sf-works research/notes/street-safety-2026-11/2026-12-05-routing-bug-trace.md).
CAR_EDGE_SNAP = True
# Getting going on a bike and off it at the far end, fit to Google's bike times the same way (QA test A8): the ride
# stays at RIDE_MPH (Bryan's 10 mph) on the flat, and every ride gets this many minutes on top. Applied when the build
# reads the routing steps' minutes (read_min()), so the routes and the routing cache stand. Refit with the hills and
# the corner waits in (tools/travel/bike-start-fit.py, the 150 A8 training trips, 2026-12-07): 0.41, from 0.78 on
# flat rides with no waits.
BIKE_START_MIN = 0.41
# No lock-up minutes on a ride (Bryan, 2026-12-08, reversing the 7 December setting: "Drop this -- it's a hidden
# thing that makes a big difference and isn't necessarily founded"). A ride's minutes are its riding time and
# BIKE_START_MIN only.
# Waiting at corners (Bryan, 2026-12-08): a corner adds wait time only, never a comfort share. lib/corner_waits.py is
# the one rule both graphs use: at a signal the HCM delay on the cycle from Bryan's six timed crossings, walkers and
# riders on the parallel green, the minor street's green SFMTA's minimum to walk across the major one and the major
# street the rest of the cycle, no head start (Bryan, 2026-12-08: "Assume SFMTA's minimal safe settings for crossing
# times"); at a stop sign STOP_S only where the cross street carries 300 vehicles an hour or
# more; nothing at an uncontrolled corner. The car's minutes are fit to Google's traffic-aware drives and take no wait
# here.
CORNER_WAITS = True
# Hills (Bryan, 2026-12-06: "Bike routes should consider slope both up and down and that should change speed"): each
# block is ridden at lib/bike_grade.py's speed for its grade, piece by piece and in its direction of travel, from
# RIDE_MPH on the flat (Parkin and Rotheram 2010's slopes, a walking floor uphill, a cap on the downhill gain), on the
# USGS 3DEP elevation along the block (data/street-grades/block-profiles.json, tools/travel/bike-grades.py). The
# straight gaps from home and to the place, and the part of the home's own block, stay at RIDE_MPH. Walking stays flat.
BIKE_HILLS = True
# The car rule each routing step records (car_rule()), checked by the build, so a file made under another rule fails,
# as does one where, in the median search, more than CAR_FALLBACK_MAX of the snap nodes had no route with the one-ways
# kept (fallback_max, the worst search, is recorded beside it).
CAR_FALLBACK_MAX = 0.05


def car_rule(D=None):
    """The car rule as the routing steps record it; with D, also how many snap nodes took the undirected drive because
    the one-ways left them no route (full-map.py to_dest_metres(), the most in any one search)."""
    r = {"a_min": CAR_A_MIN, "move_mph": CAR_MOVE_MPH, "oneway": True, "snap": "edge" if CAR_EDGE_SNAP else "node",
         "speeds": CAR_SPEEDS, "champ_b": CAR_CHAMP_B,
         # recorded with the car rule, since every routing step records and checks it: walk and bike ends too
         "walk_snap": "edge" if WALK_EDGE_SNAP else "corner",
         # and the hill rule, so a bike time routed flat fails the build that would stamp map.json with hills
         "bike_hills": bike_hills_params(), "corner_waits": corner_waits_params()}
    if D is not None:
        fb = sorted(D.get("fallback") or [0])
        r["fallback_max"], r["fallback_median"] = fb[-1], fb[len(fb) // 2]
        r["snap_nodes"] = int(len(D["keep"]))
    return r
# Parking and the walks to and from the car: MTC Travel Model One's TERMINAL time ("Average time to travel from
# automobile storage location to origin/destination", github.com/BayAreaMetro/modeling-website/wiki/TazData), each
# zone's own, at the home end (the block's zone) and the destination end (the place's zone). Read from the land-use
# file in hand, ActivitySim's MTC example (data/extract/asim/example-land-use-sf.csv, SF's 190 zones, median 3.31
# minutes). An earlier flat figure came from a 2020 TAZ1454 file whose SF median is 3.1; that file isn't in the repo,
# so the two can't be compared zone by zone. --flat-parking puts the flat figure back, for comparison.
LAND_USE = ROOT / "data/extract/asim/example-land-use-sf.csv"
TAZ_SHAPES = ROOT / "data/extract/asim/taz1454-sf.json"   # MTC's TAZ1454 polygons, the zones LAND_USE is keyed by
CAR_ACCESS_MIN = 6.2      # the flat figure, both ends (--flat-parking only)
PARKING = "zone"          # "zone": each end's TERMINAL; "flat": CAR_ACCESS_MIN
# School trips are a drop-off at the school's zone, so they get no parking time at the school end (Bryan, 2026-12-02:
# school trips use a drop-off zone); the home end's walk to the car still counts. A major grocery trip parks like any other
# (Bryan, 2026-12-03: "you do need to park at a major grocery store and it easily takes a few minutes to walk into the
# store and back out ... So can we add back in standard parking time for grocery store").
NO_PARKING = {"elementary", "middle", "high"}

class BikeShares:
    """comfort.load()'s network for the bike graph, with each block's share from low_stress_score() (neighborways and
    car-free blocks with traffic ride as Slow Streets). Everything else is the network's. Corners set no share (Bryan,
    2026-12-08), so nothing here touches a crossing."""

    def __init__(self, cnet):
        self._cnet = cnet

    def __getattr__(self, name):
        return getattr(self._cnet, name)

    def score(self, i, mode):
        if mode != "bike":
            return self._cnet.score(i, mode)
        return low_stress_score(self._cnet, i)


# LOW-STRESS STREETS FOR BIKES. Two kinds of block the city runs as low-traffic bike streets that the bikeway rows
# alone read as shared lanes:
#   * neighborways: SFMTA's bikeway layer (data/extract/sfmta-bikeway/network.json, SYMBOLOGY "NEIGHBORWAY") marks
#     the Wiggle (Duboce Ave from Fillmore St, Steiner, Waller, Pierce, Haight and Scott St to Fell St), 20th Ave,
#     Ortega St and a few more as neighborways: traffic-calmed bike routes;
#   * car-free blocks with transit or delivery traffic (tools/street-roles/car-free.json, a non-zero vph: Market St
#     since the 2020 private-car ban).
# Each rides as a Slow Street does (lib/comfort.py's "slow" type, EMC's "a Slow Street", 55% on average, its speed
# read as at most SLOW_MPH as a Slow Street's is), on its own traffic, and never scores lower than it did. Walking is
# unchanged. The comfort map still scores these blocks as shared lanes.
LOW_STRESS_TYPE = "slow"
# Bryan's call on Slow Streets (pending): None keeps lib/comfort.py's Slow Street score; a share such as 0.70 makes
# every Slow Street direction (and so every neighborway and car-free block above) at least that comfortable by bike.
SLOW_STREET_BIKE_FLOOR = None
NEIGHBORWAYS = ROOT / "data/extract/sfmta-bikeway/network.json"
_LOW = {}


def low_stress_blocks(cnet):
    """{block index: why} for the blocks LOW_STRESS_TYPE applies to (neighborways and car-free blocks with traffic)."""
    key = id(cnet)
    if key not in _LOW:
        rows = read(NEIGHBORWAYS)["records"]
        nw = {str(int(r["CNN"])) for r in rows if r.get("SYMBOLOGY") == "NEIGHBORWAY" and r.get("CNN")}
        out = {cnet.ix[c]: "neighborway" for c in nw if c in cnet.ix}
        out.update({i: "car-free" for i, (v, _s) in cnet.car_free.items() if v > 0})
        _LOW[key] = out
    return _LOW[key]


def low_stress_score(cnet, i):
    """Block i's bike share: lib/comfort.py's, but a low_stress_blocks() block's shared directions ride as
    LOW_STRESS_TYPE on Jensen's utility for riding in traffic there, and SLOW_STREET_BIKE_FLOOR lifts every Slow
    Street direction."""
    from lib import comfort
    low = i in low_stress_blocks(cnet)
    if not low and SLOW_STREET_BIKE_FLOOR is None:
        return cnet.score(i, "bike")
    if cnet.walk_role[i]:
        return None

    def f():
        # read as a Slow Street is: its speed at most SLOW_MPH (lib/comfort.py speed_kmh()), and never lower than
        # the block's own score
        mot = cnet.mot(i)
        spd = min(cnet.speed_kmh(i), comfort.SLOW_MPH * comfort.KMH_PER_MPH)
        lane = 1 if cnet.road_lanes(i) >= 4 else 0
        tot = 0.0
        for w, t, u, us in cnet.bike_parts(i):
            s = comfort.direction_share(t, u, us, cnet.level, cnet.shifts)
            if low and t == "shared":
                t = LOW_STRESS_TYPE
                s = max(s, comfort.direction_share(t, comfort.bike_segment_utility(mot, spd, None, lane, cnet.d),
                                                   None, cnet.level, cnet.shifts))
            if SLOW_STREET_BIKE_FLOOR is not None and (t == "slow" or us is not None):
                s = max(s, SLOW_STREET_BIKE_FLOOR)
            tot += w * s
        return tot
    return cnet.expected_share(f, (i,))


# Signals at a complex intersection: the other corners of a signalized junction read as signalized too
# (lib/signal_sets.py, SIGNAL COMPLEXES; the Comfort Map reads the same rule).
def complex_signal_nodes(S, have):
    """The corners lib/signal_sets.py's complex rule signalizes that aren't in have (calm-inputs.json's
    signal_nodes)."""
    from lib import signal_sets
    RT = paths.load("residents-travel.py", "residents_travel")
    return signal_sets.complex_signal_nodes(S["blocks"], RT.node_xy(S), have)


# Each home and place joins the walk and bike network on its nearest block, at the nearest point on it, and goes along
# that block to either end (residents-travel.py edge_snapper()); the nearest corner instead sent short trips round the
# corner and back (the A8 routing trace, sf-works research/notes/street-safety-2026-11/2026-12-05-routing-bug-trace.md:
# 10 of the 30 walks and rides more than 15% off Google's length). The car does the same (CAR_EDGE_SNAP).
WALK_EDGE_SNAP = True


class TodaysContraflow:
    """A network (comfort.load()'s or BikeShares) whose bikeways, which residents-travel.py wrong_way() alone reads
    through this object, are today's; every score is still the wrapped network's (--scenario, comfort_nets())."""

    def __init__(self, cnet, bikeways):
        self._cnet, self.bikeways = cnet, bikeways

    def __getattr__(self, name):
        return getattr(self._cnet, name)


def trip_set(RT, S, cnet):
    """residents-travel.py's trips to this map's places (dest_types()), each end on its nearest block (WALK_EDGE_SNAP):
    "homes" carry two (corner, gap) columns, and "esnap" gives each place point its ends."""
    ts = RT.trip_set(S, dest_types(), edge=WALK_EDGE_SNAP, cnet=cnet)
    reconnect_homes(RT, S, cnet, ts)
    ts["station_ends"] = station_ends(RT, S, cnet, ts)
    return ts


def reconnect_homes(RT, S, cnet, T):
    """A home whose nearest block is cut off from the rest of the mode's network (an unnamed path piece no block
    joins: the audit's block 060750301022008, whose walk reached nothing) joins at the nearest corner of the city's
    main network instead, the straight gap walked or ridden. In place on T["homes"]."""
    import numpy as np
    from scipy.spatial import cKDTree
    B = S["blocks"]
    nn = S["nodes"]
    pts = T["pts"]
    for mode in ("walk", "bike"):
        par = list(range(nn))

        def find(x):
            while par[x] != x:
                par[x] = par[par[x]]
                x = par[x]
            return x
        for i in range(len(B["cnn"])):
            if B["a"][i] != B["b"][i] and cnet.score(i, mode) is not None:
                par[find(B["a"][i])] = find(B["b"][i])
        roots = [find(x) for x in range(nn)]
        big = collections.Counter(roots).most_common(1)[0][0]
        main = np.array([x for x in range(nn) if roots[x] == big and pts[x]])
        tree = cKDTree(np.array([RT.fxy(*pts[x]) for x in main]))
        h, hg = T["homes"][mode]
        moved = 0
        for j in range(len(T["recs"])):
            if any(c >= 0 and roots[c] == big for c in np.atleast_1d(h[j])):
                continue
            d, k = tree.query(RT.fxy(T["recs"][j]["lon"], T["recs"][j]["lat"]))
            if h.ndim == 2:
                h[j, :], hg[j, :] = -1, np.inf
                h[j, 0], hg[j, 0] = int(main[k]), float(d)
            else:
                h[j], hg[j] = int(main[k]), float(d)
            moved += 1
        print("  %s: %d homes rejoined the main network" % (mode, moved), file=sys.stderr, flush=True)


# A station fills a block or more, and riders and walkers reach it from whichever side is easiest: 4th and King's
# point sits on King St, a 15%-comfortable arterial by bike, though its Townsend St and 4th St sides are calmer. So a
# BART or Caltrain point also joins every corner within STATION_FRONTAGE_FT of it, the straight gap walked or ridden
# (the corpus audit, 2026-12-06: "make destinations reachable from their most comfortable frontage").
STATION_KINDS = ("bart", "caltrain")
STATION_FRONTAGE_FT = 350


def station_ends(RT, S, cnet, T):
    """{(lon, lat) of a station point: {mode: {corner: gap ft}}} for the STATION_KINDS points: the corners within
    STATION_FRONTAGE_FT a mode can start from (T["usable"])."""
    import numpy as np
    from scipy.spatial import cKDTree
    xp = read(EXTRA_PLACES) if EXTRA_PLACES.exists() else {}
    out = {}
    for mode in ("walk", "bike"):
        us = np.array(T["usable"][mode])
        tree = cKDTree(np.array([RT.fxy(*T["pts"][x]) for x in us]))
        for k in STATION_KINDS:
            for x, y, _n in xp.get(k, []):
                q = RT.fxy(x, y)
                ends = out.setdefault((round(x, 5), round(y, 5)), {}).setdefault(mode, {})
                for j in tree.query_ball_point(q, STATION_FRONTAGE_FT):
                    px = RT.fxy(*T["pts"][us[j]])
                    ends[int(us[j])] = float(math.hypot(px[0] - q[0], px[1] - q[1]))
    return out


def point_srcs(T, pts, mode):
    """[{corner: gap ft}] per point: the network ends each place point joins (T["esnap"]), and for a station every
    corner on its frontage (station_ends())."""
    out = [dict(e) for e in T["esnap"](pts, mode)]
    se = T.get("station_ends") or {}
    for e, (x, y) in zip(out, pts):
        for c, g in se.get((round(x, 5), round(y, 5)), {}).get(mode, {}).items():
            if g < e.get(c, float("inf")):
                e[c] = g
    return out


def hill_factors(S):
    """Per block-direction vertex of the bike Net (nn + 2i a to b, nn + 2i + 1 b to a), its riding time over its time
    on the flat (lib/bike_grade.py on data/street-grades/block-profiles.json); 1.0 at a corner vertex."""
    import numpy as np
    from lib import bike_grade
    B = S["blocks"]
    f = bike_grade.block_factors(B, bike_grade.load_profiles(ROOT), RIDE_MPH, WALK_FPM * 60 / 5280)
    out = np.ones(S["nodes"] + 2 * len(B["cnn"]))
    out[S["nodes"]:] = np.array(f, dtype=float).reshape(-1)
    return out


def bike_hills_params():
    """The hill rule as map.json records it (None with BIKE_HILLS off)."""
    from lib import bike_grade as bg
    return None if not BIKE_HILLS else {"source": bg.SOURCE, "up_kmh_per_pct": bg.UP_KMH_PER_PCT,
                                        "down_kmh_per_pct": bg.DOWN_KMH_PER_PCT, "down_cap_pct": bg.DOWN_CAP_PCT,
                                        "grade_cap_pct": bg.GRADE_CAP_PCT, "piece_ft": bg.PIECE_FT}


def with_hills(bike, S):
    """The bike Net with each edge's feet scaled by the riding time of the block it enters, in its direction
    (BIKE_HILLS): edge costs then read as flat-equivalent feet, so minutes stay cost / RIDE_FPM everywhere and the
    fastest route at every tier prefers the flatter streets where they are quicker."""
    if BIKE_HILLS:
        bike.cost = bike.cost * hill_factors(S)[bike.dst]
    return bike


def crossing_delays(net, S, cnet, mode):
    """Per edge of net, the seconds waited at the corner it passes (lib/corner_waits.py): 0 on an edge leaving a start
    corner and at an uncontrolled corner. cnet carries signal (corner set), stopped ({(block, corner)}: the block's
    approach to the corner faces a stop sign), mot(block) (vehicles an hour, which says whether a stop's cross street
    is busy), and, where it has them, pairs (divided carriageways) and one_way(block), for the crossed street's width.
    At a signal the corner's major street is its widest (corner_waits.street_width_ft(): the widest arm of a street at
    the corner, a divided street's widest carriageway alone, each block's curb-to-curb feet from
    corner_waits.block_width_ft()); the minor streets' green is SFMTA's
    minimum for walking across it and the major street's the rest of the cycle (corner_waits.corner_timing()). A
    move crossing two streets waits once, the longer of the two waits.
    Biking: at a signal the rider waits for the green of the street ridden in on, so a rider and a walker going
    straight through the same corner wait the same; a signal with no other street (a midblock crosswalk, or a corner
    where the name runs on) is all major street, its minor phase the walkers crossing it. At a stop, only where the rider's own approach is stopped and the busiest other street at the corner carries
    corner_waits.STOP_MIN_VPH or more.
    Walking (net.sides): the streets a move crosses are the legs between the wedge it arrives in and the wedge it
    leaves from, the shorter way round (residents-travel.py crossed_legs()); a walk round its own corner crosses
    nothing. At a signal the walker crosses a street on the other street's green. At a corner with a stop sign the
    walker waits for each street crossed that carries corner_waits.STOP_MIN_VPH or more, as a rider does for the busy
    street it must get across. Without sides (a test graph) the crossed street is guessed from the names: straight on
    crosses the side street, a turn crosses its own street."""
    import numpy as np
    B = S["blocks"]
    cw = corner_waits_on(S, cnet)
    at = cw.at
    RT = paths.load("residents-travel.py", "residents_travel") if net.sides else None
    out = np.zeros(len(net.src))
    for e in np.nonzero(net.src >= net.nn)[0].tolist():
        v, w = int(net.src[e]), int(net.dst[e])
        p = int(net.arrive[v])
        i, sd = net.block_of(v)
        k, td = net.block_of(w)
        if mode == "bike":
            out[e] = cw.bike_s(p, i)
            continue
        if net.sides:
            legs = RT.crossed_legs(net.corner_legs[p], net.wedge[(i, p, sd)], net.wedge[(k, p, td)])
            names = sorted({B["name"][x] for x in legs})
        else:
            straight = B["name"][k] == B["name"][i]
            names = sorted({B["name"][x] for x in at.get(p) or [] if B["name"][x] != B["name"][i]}) if straight \
                else [B["name"][i]]
        out[e] = cw.walk_s(p, names)   # a walk round its own corner crosses nothing: no names, no wait
    return out


def corner_waits_on(S, cnet):
    """lib/corner_waits.py's Corners on cnet's blocks (S's, with the lanes the comfort scores read:
    lib/comfort.py load_uneven_lanes()), controls, traffic, divided pairs and one-way blocks: the corner rule crossing_delays() reads, and the one the Comfort Map's walking grade reads for the same corner
    (lib/tests/test_comfort_convenience_waits.py)."""
    from lib import corner_waits as CW
    if S["blocks"]["cnn"] != cnet.B["cnn"]:
        raise ValueError("the comfort network's blocks aren't streets.json's")
    return CW.Corners(cnet.B, cnet.signal, cnet.stopped, cnet.mot, getattr(cnet, "pairs", None) or {},
                      getattr(cnet, "one_way", None))


def with_waits(net, S, cnet, mode):
    """net with each edge's cost raised by the corner wait crossing_delays() gives, as the feet the mode covers in that
    time (RIDE_FPM or WALK_FPM a minute), so minutes stay cost / speed everywhere and the fastest route avoids waits
    where it can."""
    if CORNER_WAITS:   # SPEED, the pace minutes are read at (cost / SPEED[mode]), so a wait is its own seconds
        net.cost = net.cost + crossing_delays(net, S, cnet, mode) / 60.0 * SPEED["bike" if mode == "bike" else "walk"]
    return net


def walk_rule():
    """How walks were scored and timed, recorded in muni-walk.json and paths.json and checked by the build, so a file
    made before walks counted by time only, or under another wait rule, fails it."""
    RT = paths.load("residents-travel.py", "residents_travel")
    return {"walk_by_time": RT.WALK_BY_TIME, "corner_waits": corner_waits_params()}


def corner_waits_params():
    """The corner-wait rule as the routing steps record it (None with CORNER_WAITS off)."""
    from lib import corner_waits as CW
    return CW.params() if CORNER_WAITS else None


def comfort_nets(RT, S, cnet):
    """{"walk": Net, "bike": Net} on residents-travel.py's graph, the bike one scored by BikeShares and timed
    on the hills (with_hills()), and with --older the walk one with OlderWalk's steep rule; both wait at each corner
    by its control (with_waits())."""
    if AA:   # --profile all-ages (lib/all_ages.py)
        from lib import all_ages
        n = all_ages.nets(RT, S, cnet, AA, ROOT, BikeShares)
        return dict(n, walk=with_waits(n["walk"], S, cnet, "walk"),
                    bike=with_waits(with_hills(n["bike"], S), S, cnet, "bike"))
    bike = BikeShares(cnet)
    if SCENARIO is not None and getattr(cnet, "base", None) is not None:
        # which way a one-way block may be ridden (residents-travel.py wrong_way()) stays today's: with_changes()
        # rewrites a separated block's facility miles, which would add or drop contraflow riding the scenario never
        # asked for; the comfort shares still read the changed miles (BikeShares passes scoring to cnet)
        bike = TodaysContraflow(bike, cnet.base.bikeways)
    walk = OlderWalk(cnet) if OLDER else cnet
    return {"walk": with_waits(RT.Net(S, walk, "walk"), S, cnet, "walk"),
            "bike": with_waits(with_hills(RT.Net(S, bike, "bike"), S), S, cnet, "bike")}


# -- the older and disabled view (--older) -------------------------------------------------
# Bryan, 2026-12-03, on the reader review that found the 70% bar leaves older and disabled residents out: "let's
# figure out how to address this better". --older reruns every walk_c search with two more rules and writes to
# OLDER_OUT; nothing in out/convenience-map/ changes. Sources and results: research/notes/convenience-map-2026-12/
# 2026-12-03-older-disabled-view.mdx in sf-works.
#   STEEP   a block whose steepest 100 ft (data/street-grades/grades.json, USGS 3DEP 1 m lidar) is over
#           OLDER_GRADE_MAX_PCT is not comfortable to walk. 8.33% is 1:12, the steepest running slope the 2010 ADA
#           Standards allow on any accessible route (405.2, ramps, with a landing every 30 in of rise, 405.6); a walking
#           surface that isn't a ramp is held to 1:20 (403.3). PROWAG (2023) R302.4.1's exception lets a sidewalk
#           follow a steeper street, so the street's grade is the sidewalk's. Stairways (Street Roles' walk role) fall
#           under the same test; nearly all are far over it.
#   (The SIGNAL rule, a signalized crossing an older walker can't finish in time, went with the corner comfort
#   models on 2026-12-08; a corner adds only its wait.)
# Left out, for want of a published number: a stricter comfort bar and a shorter longest walk. Walking time stays at
# WALK_FPM, so the view times a slow walker's trip as a typical walker's.
OLDER = False
AA = None   # --profile all-ages: the group's settings (lib/all_ages.py setup())
OLDER_OUT = ROOT / "out" / "convenience-map-older"
GRADES = ROOT / "data/street-grades/grades.json"
OLDER_GRADE_MAX_PCT = 8.33     # ADA 2010 405.2, 1:12
# the files --older reads from the main run unchanged (no walk_c in them, or none the comparison reads: assigned.json
# times the assigned elementary and middle school, a side figure older_compare() leaves out, and its rerun needs r5py)
OLDER_SHARED = ["transit.json", "transit-only.json", "regional-work.json", "high-schools.json", "assigned-schools.json",
                "extra-places.json", "paths.json", "work-outside.json", "assigned.json", "muni-adjust.json"]


class OlderWalk:
    """comfort.load()'s network for the walk graph under --older: a block steeper than OLDER_GRADE_MAX_PCT scores 0,
    so walk_c can't use it. Walking time is unchanged, and so is the walk (any street) figure, which reads no share."""

    def __init__(self, cnet):
        self._cnet = cnet
        g = read(GRADES)["blocks"]
        cnn = cnet.B["cnn"]
        miss = [c for c in cnn if str(c) not in g]
        if miss:
            sys.exit("CHECK FAILED: %d blocks have no grade in %s (%s ...)" % (len(miss), GRADES, miss[:3]))
        self.steep = [g[str(c)][1] > OLDER_GRADE_MAX_PCT for c in cnn]

    def __getattr__(self, name):
        return getattr(self._cnet, name)

    def score(self, i, mode):
        s = self._cnet.score(i, mode)
        return 0.0 if mode == "walk" and s is not None and self.steep[i] else s


def older_setup():
    """--older: every output path under OUT moves to OLDER_OUT, and OLDER_SHARED are linked from the main run."""
    global OUT, OLDER
    OLDER = True
    old = OUT
    for k, v in list(globals().items()):
        if isinstance(v, pathlib.Path) and v.parent == old:
            globals()[k] = OLDER_OUT / v.name
    OUT = OLDER_OUT
    OUT.mkdir(parents=True, exist_ok=True)
    for f in OLDER_SHARED:
        if (old / f).exists() and not (OUT / f).exists():
            os.symlink(os.path.relpath(old / f, OUT), OUT / f)


# -- time of day (--period) ---------------------------------------------------------------------------------
# The page's periods, in its picker's order, with the picker's words (lib/traffic_periods.py TRIP_HOURS gives each
# one's departure hour). PERIODS_OUT holds every period but the AM peak, the default, which stays in OUT.
PERIODS = list(traffic_periods.TRIP_HOURS)
PERIOD_LABEL = {q: traffic_periods.trip_label(q) for q in PERIODS}   # "Weekday AM peak (8 to 9 am)"
PERIODS_OUT = ROOT / "out" / "convenience-map-periods"
# The About's line on the period the page shows (2026-12-14: the four periods' citywide shares
# side by side, every trip type but Golden Gate Park within a point of the AM peak; Golden Gate Park 60 to 63%,
# evening Caltrain District 1 +6)
PERIOD_NOTE = "<p>%s</p>" % 'The map uses the weekday morning peak (8 to 9 am). We also ran midday, the PM peak and the evening: they change the citywide shares by about a point at most, except Golden Gate Park (up to 3 points) and Caltrain in the evening.'
# the files a period reads from the AM peak's run unchanged: places, schools, the older Muni-or-walk matrix (block
# order only), regional commutes (other operators, not rerouted) and the assigned schools (a side figure)
PERIOD_SHARED = ["transit.json", "regional-work.json", "high-schools.json", "assigned-schools.json",
                 "extra-places.json", "work-outside.json", "assigned.json"]


def period_setup(p):
    """--period p: Muni departs in p's hour, walk and bike read p's traffic, and (but for the AM peak) every output
    path under OUT moves to PERIODS_OUT/p, with PERIOD_SHARED linked from the AM peak's run."""
    global OUT, TRIP_PERIOD, DEPART_HHMM
    TRIP_PERIOD, DEPART_HHMM = p, (traffic_periods.TRIP_HOURS[p], 0)
    if p == traffic_periods.DEFAULT:
        return
    old, new = OUT, PERIODS_OUT / p
    for k, v in list(globals().items()):
        if isinstance(v, pathlib.Path) and v.parent == old:
            globals()[k] = new / v.name
    OUT = new
    OUT.mkdir(parents=True, exist_ok=True)
    for f in PERIOD_SHARED:
        if (old / f).exists() and not (OUT / f).exists():
            os.symlink(os.path.relpath(old / f, OUT), OUT / f)


# -- street scenarios (--scenario) --------------------------------------------------------------------------
# Bryan, 2026-12-06: "Keep exact routes. Any other ways to make this faster? ... so that we can run future scenarios
# with street changes and get an answer back quickly". A scenario is a JSON file naming blocks (streets.json cnn) to
# change, in lib/comfort.py ComfortNetwork.with_changes()' own terms, applied on top of the period's traffic:
#     {"name": "valencia-posts", "separated": ["<cnn>", ...], "slow_on": [...], "slow_off": [...], "slow_cut_mph": 0}
# Every walk and bike search then runs on the changed network, and every output goes to
# SCENARIOS_OUT/<name>/<period>/. A scenario changes walk and bike comfort only. The car, R5's Muni minutes and legs
# and the waits read no comfort share, and the fastest walk on any street keeps its blocks and lengths, so
# SCENARIO_SHARED and the car's minutes are the period's own run's (scenario_base()); tools/travel/
# convenience-map-scenario.py runs only the steps that read comfort, and --full runs every step instead, to prove the
# two give the same files.
SCENARIO = None
SCENARIO_FULL = False   # --scenario-full: every step routes its own car (the full rerun the fast path is checked against)
SCENARIOS_OUT = ROOT / "out" / "convenience-map-scenarios"
SCENARIO_KEYS = {"name", "separated", "slow_on", "slow_off", "slow_cut_mph", "note"}
BASE_OUT = None   # the period's own run, which a scenario changes
# the files a scenario reads from its period's run unchanged (none reads a walk or bike comfort share; the fastest walk
# on any street, which transit-only.json reads, is checked unchanged by scenario_check_walk())
SCENARIO_SHARED = sorted(set(PERIOD_SHARED) - {"assigned.json"} | {
    "transit-only.json", "muni-legs.json", "muni-adjust.json"})


def scenario_setup(path):
    """--scenario path: read the scenario, move every output path under OUT to SCENARIOS_OUT/<name>/<period>, and link
    SCENARIO_SHARED from the period's own run (BASE_OUT). The AM peak's scenario recomputes assigned.json; another
    period links it from its own run, which is the AM peak's without the change (a side figure the map doesn't draw).
    Links go into an empty folder: convenience-map-scenario.py clears it first, and a direct call keeps what is there."""
    global OUT, SCENARIO, BASE_OUT
    sc = read(path)
    bad = set(sc) - SCENARIO_KEYS
    if bad or not re.fullmatch(r"[a-z0-9][a-z0-9-]*", str(sc.get("name", ""))):
        sys.exit("--scenario: a name of lowercase letters, digits and dashes, and only the keys %s (got %s)"
                 % (sorted(SCENARIO_KEYS), sorted(bad) or sc.get("name")))
    SCENARIO = sc
    BASE_OUT = old = OUT
    new = SCENARIOS_OUT / sc["name"] / TRIP_PERIOD
    for k, v in list(globals().items()):
        if isinstance(v, pathlib.Path) and v.parent == old:
            globals()[k] = new / v.name
    OUT = new
    OUT.mkdir(parents=True, exist_ok=True)
    if SCENARIO_FULL:   # every step runs: only the inputs no step of the chain writes are linked
        shared = [f for f in PERIOD_SHARED if f != "assigned.json"]
    else:   # with the R5 matrix --assigned reads back (it reads no comfort)
        shared = SCENARIO_SHARED + (["assigned-matrix.pkl"] if TRIP_PERIOD == traffic_periods.DEFAULT else [])
    if TRIP_PERIOD != traffic_periods.DEFAULT:
        shared = shared + ["assigned.json"]
    missing = [f for f in shared if not (old / f).exists() and f not in ("work-outside.json", "transit.json")]
    if missing and not SCENARIO_FULL:
        sys.exit("--scenario: the period's own run (%s) has no %s; run it first" % (old, ", ".join(missing)))
    for f in shared:   # the steps of a scenario run start side by side, so another may have linked it first
        if (old / f).exists() and not os.path.lexists(OUT / f):
            try:
                os.symlink(os.path.relpath(old / f, OUT), OUT / f)
            except FileExistsError:
                pass


def load_cnet(comfort):
    """lib/comfort.py's network at the period's traffic (comfort.load(period=...)), with the scenario's blocks changed
    in the same with_changes() call when there is one, so an empty scenario is today's network exactly."""
    net = comfort.load(period=TRIP_PERIOD if SCENARIO is None else None)
    RT = paths.load("residents-travel.py", "residents_travel")
    net.signal |= complex_signal_nodes(RT.read(RT.STREETS), net.signal)
    if SCENARIO is None:
        return net
    f, g = comfort.period_factors(net.B, TRIP_PERIOD)

    def ix(key):
        cnns = [str(c) for c in SCENARIO.get(key, [])]
        miss = [c for c in cnns if c not in net.ix]
        if miss:
            sys.exit("--scenario: %s lists blocks streets.json doesn't have: %s" % (key, ", ".join(miss[:5])))
        return [net.ix[c] for c in cnns]
    out = net.with_changes(factor=f, speed_factor=g, tod=True, separated=ix("separated"), slow_on=ix("slow_on"),
                           slow_off=ix("slow_off"), slow_cut_mph=float(SCENARIO.get("slow_cut_mph", 0.0)))
    out.signal |= net.signal
    return out


def scenario_base(name):
    """The period's own run's copy of output file name (BASE_OUT), for the car's minutes a scenario doesn't move; None
    outside a fast scenario run."""
    if SCENARIO is None or SCENARIO_FULL:
        return None
    p = BASE_OUT / name
    if not p.exists():
        sys.exit("--scenario: no %s in the period's own run (%s); run it first" % (name, BASE_OUT))
    return read(p)


def scenario_check_walk(R, HM):
    """A fast scenario run reads transit-only.json and the Muni legs from the period's own run, whose pairs were picked
    against the fastest walk on any street (transit_only()); exit unless the scenario's
    routes.json and high.json have that walk exactly as the period's run has it."""
    if SCENARIO is None or SCENARIO_FULL:
        return
    BR, BH = scenario_base("routes.json"), scenario_base("high.json")
    if R["minutes"]["walk"] != BR["minutes"]["walk"] or R["work"]["walk"] != BR["work"]["walk"] \
            or HM["minutes"]["walk"] != BH["minutes"]["walk"]:
        sys.exit("CHECK FAILED: the scenario moves the fastest walk on any street, which Muni's pairs were picked "
                 "against; run it with --full (convenience-map-scenario.py)")


def older_compare():
    """out/convenience-map-older/compare.json: per trip type, residents (work: SF commuters; high school: SFUSD
    students) with a comfortable option competitive with the car under the main view and under --older, and the
    residents who have one only under the main view."""
    main_d, old_d = read(ROOT / "out/convenience-map/map.json"), read(OLDER_OUT / "map.json")
    if main_d["geoid"] != old_d["geoid"]:
        sys.exit("CHECK FAILED: the two map.json files list different blocks")
    b = len(main_d["modes"])
    pop = main_d["pop"]
    out = {"params": {"grade_max_pct": OLDER_GRADE_MAX_PCT,
                      "competitive": COMPETITIVE, "comfort_pct": COMFORT_PCT}, "kinds": {}}
    for ki, (k, label) in enumerate(KINDS):
        if k in SPREAD:
            continue
        ok = lambda r: r[ki] is not None and r[ki][b] is not None and r[ki][b] <= COMPETITIVE  # noqa: E731
        out["kinds"][k] = {"label": label, "of": sum(p for p, r in zip(pop, main_d["rows"]) if r[ki]),
                           "main": sum(p for p, r in zip(pop, main_d["rows"]) if ok(r)),
                           "older": sum(p for p, r in zip(pop, old_d["rows"]) if ok(r)),
                           "only_main": sum(p for p, r, s in zip(pop, main_d["rows"], old_d["rows"]) if ok(r) and not ok(s)),
                           "only_older": sum(p for p, r, s in zip(pop, main_d["rows"], old_d["rows"]) if ok(s) and not ok(r))}
    c = main_d["commuters_sf"]
    out["kinds"]["work"] = {"label": "Work", "unit": "SF commuters", "of": c,
                            "main": round(main_d["work_commuter_share"] * c), "older": round(old_d["work_commuter_share"] * c)}
    hs = []
    for d in (main_d, old_d):
        h = d["school"]["high"]
        hs.append(sum(s * n for s, n in zip(h["share"]["best"], h["students"]) if s is not None and n))
    out["kinds"]["high"] = {"label": "High school", "unit": "SFUSD students",
                            "of": round(sum(n or 0 for n in main_d["school"]["high"]["students"])),
                            "main": round(hs[0]), "older": round(hs[1])}
    return out



SPREAD = {"work", "high"}   # trip types scored over the places people actually go, not the nearest (spread())


def car_access(kind):
    return 0.0 if kind in NO_PARKING else CAR_ACCESS_MIN


_TERM = {}


def terminal():
    """{taz: TERMINAL minutes} for SF's 190 zones from LAND_USE, capped at the 99th percentile (nearest rank, the
    second-highest zone's 9.97, zone 53 at Golden Gate Park's west end), and the file's median and cap. The cap is for
    zone 115 (the zone a point at Zuckerberg SF General falls in [hospital location: model knowledge — verify]), which reads 25.5
    minutes, 2.6 times the next zone and 7.7 times the median, while the five zones touching it read 3.0 to 4.5. The
    file gives no derivation; zone 115 has the most jobs per acre of any zone outside MTC's regional core (23,904 on 74 acres), and
    a formula driven by that would explain it [inference]. We read it as an outlier, not a measured search."""
    if _TERM:
        return _TERM
    import csv
    import statistics
    rows = list(csv.DictReader(open(LAND_USE)))
    if len(rows) != 190:
        sys.exit("CHECK FAILED: expected SF's 190 zones in %s, got %d" % (LAND_USE, len(rows)))
    raw = {int(x["TAZ"]): float(x["TERMINAL"]) for x in rows}
    v = sorted(raw.values())
    cap = v[math.ceil(0.99 * len(v)) - 1]
    if not (raw[115] > cap and all(0.5 < t <= cap for z, t in raw.items() if z != 115)):
        sys.exit("CHECK FAILED: TERMINAL's outliers aren't the zones the cap was written for")
    # the zones with priced parking (PRKCST > 0), the like-for-like comparison for SFpark's metered districts
    pr = sorted(min(float(x["TERMINAL"]), cap) for x in rows if float(x["PRKCST"]) > 0)
    if not 40 <= len(pr) <= 80:
        sys.exit("CHECK FAILED: %d zones with priced parking in %s, expected about 59" % (len(pr), LAND_USE))
    _TERM.update({"t": {z: min(t, cap) for z, t in raw.items()}, "median": round(statistics.median(v), 2),
                  "cap": round(cap, 2), "raw_max": round(v[-1], 2), "capped": sorted(z for z, t in raw.items() if t > cap),
                  "priced": {"zones": len(pr), "median": round(statistics.median(pr), 2), "lo": round(pr[0], 2),
                             "hi": round(pr[-1], 2)}})
    return _TERM


def taz_of(lonlats):
    """MTC zone of each (lon, lat): the TAZ1454 polygon holding it, else the nearest one (points just offshore)."""
    import numpy as np
    import shapely
    from shapely.geometry import Polygon
    recs = read(TAZ_SHAPES)["records"]
    polys = [shapely.unary_union([Polygon(r) for r in x["rings"]]) for x in recs]
    tree = shapely.STRtree(polys)
    pts = shapely.points(np.asarray(lonlats, dtype=float)) if len(lonlats) else []
    out = []
    for pt in pts:
        hit = [i for i in tree.query(pt, predicate="within")]
        out.append(recs[hit[0] if hit else int(tree.nearest(pt))]["taz"])
    return out


LIBRARY_PARKING = ROOT / "data/convenience-map/library-parking.csv"


def library_lot_offsets(names, offs):
    """A library with its own confirmed lot (library-parking.csv, lot "confirmed") parks in SF's lowest zone TERMINAL
    rather than its zone's: Eureka Valley's lot of about 10 spaces (Bryan, 2026-12-02) takes 0.97 min, not 4.32."""
    import csv
    if not LIBRARY_PARKING.exists():
        return offs
    own = {r["branch"] for r in csv.DictReader(open(LIBRARY_PARKING)) if r["lot"] == "confirmed"}
    low = min(terminal()["t"].values())
    return [low if n in own else o for n, o in zip(names, offs)]


def terminal_at(lonlats):
    T = terminal()["t"]
    return [T[z] for z in taz_of(lonlats)]


def car_moving_min(metres):
    """The car's moving minutes for a drive of car_graph() metres (CAR_A_MIN, then the metres at CAR_MOVE_MPH, which
    is CAR_CHAMP_B times SF-CHAMP's own minutes); parking is added by the caller."""
    return CAR_A_MIN + metres / 1609.344 / CAR_MOVE_MPH * 60.0


def car_graph(FM, edge_snap=CAR_EDGE_SNAP, period=None):
    """The drive network the car is routed on: full-map.py drive_graph(directed=True), each street piece weighted by
    SF-CHAMP's congested speed in the map's period (lib/champ_speeds.py), so the routes are the quickest; the weights
    are metres at CAR_MOVE_MPH x CAR_CHAMP_B per mile an hour of that speed (car_moving_min())."""
    from lib import champ_speeds
    tp = champ_speeds.MAP_PERIOD[period or TRIP_PERIOD]
    M = champ_speeds.Matcher(champ_speeds.load(str(ROOT)), tp, FM.xy)
    D = FM.drive_graph(directed=True, edge_snap=edge_snap, speeds=M, ref_mph=CAR_MOVE_MPH * CAR_CHAMP_B)
    print("  car speeds: SF-CHAMP %s, %s of the drive network's length matched (same way %s, opposite %s)" % (
        tp, "%.0f%%" % (100 * (1 - D["speeds"]["matched"].get("none", 0))), D["speeds"]["matched"].get("same"),
        D["speeds"]["matched"].get("opposite")), flush=True)
    return D


def car_term_times(FM, D, bxy, dxy, offs):
    """full-map.py's car_times with a per-place start: each place starts at its connector plus its zone's TERMINAL
    minutes (offs) turned into the distance that adds those minutes, so each block's car goes to the place with the
    least moving + parking time. Returns moving minutes plus that place's terminal (CAR_FIXED_MIN taken out)."""
    import numpy as np
    per_min = CAR_MOVE_MPH * 1609.344 / 60.0   # metres that add one car minute
    dist = FM.to_dest_metres(D, FM.dest_starts(D, dxy, np.asarray(offs, dtype=float) * per_min))
    m = FM.block_metres(D, dist, bxy)
    return np.array([car_moving_min(x) if np.isfinite(x) else np.inf for x in m])
PARK_SOURCE = ("MTC Travel Model One TERMINAL time of the home zone and the destination zone (TAZ1454), from "
               "ActivitySim's MTC example land-use file (data/extract/asim/example-land-use-sf.csv), zone 115 capped")
# Competitive: Gartsman et al. 2020 (Transportation Research D 87, citing TCQSM) say transit "can take up to 1.5x to 2x
# as long as driving and still be sufficiently competitive"; van Exel and Rietveld 2010 find drivers who regularly use
# transit perceive it at 1.6x car time. We take the strict end of that band.
COMPETITIVE = 1.5
# High school trips count at ALT_CUT and every other trip, elementary and middle school included, at COMPETITIVE (Bryan,
# 2026-12-04: "Sounds good, let's keep it at 1.5x for elementary and 2x for high school", answering a proposal of 1.5x for
# elementary and middle school; the 2026-12-03 ruling had put every school trip at 2x). The driving selector puts the
# 1.5x trips at 1.1x or 2.4x (Bryan, 2026-12-03: "add a slider that says whether family already owns a car? If so, make all of
# the places that have a 1.5x multiplier 1.1x"; 2026-12-10: "add a 2.2x threshold on the other side", moved to 2.4x the same day), so each cut-dependent figure is also written at every cut in
# ALT_CUTS, under map.json's alt_key(cut): "cut2", "cut1.1" and "cut2.4".
ALT_CUT = 2.0
ALT_CUT_KINDS = {"high"}   # the trip types counted at ALT_CUT by default
ALT_CUTS = (ALT_CUT, 1.1, 2.4)


def alt_key(c):
    """map.json's key for the figures at cut c: "cut2", "cut1.1", "cut2.4"."""
    return "cut%g" % c


# Each trip counts by a smooth curve on its time ratio to driving, not a cutoff and not a fitted travel model (Bryan,
# 2026-12-13, answering "Convenience map: measure who has an option, or how people will travel?": "Smooth 1.5x curve";
# and, by voice: "we want a model that responds to changes in the street. And not just builds in assumptions about what
# can't be changed"; sf-works repo docs/decisions/site.md). The map measures who has a competitive option, not how people
# travel today, so no mode's constant enters: MTC's fitted bike constant carries how few people bike now and, times the
# route's comfort share, counted bike comfort twice. A trip's share of people free to not drive is
#     p(r) = 1 / (1 + (r / centre) ^ SLOPE),   r = the quickest walk, bike or Muni minutes on offer / the drive's minutes
# (the drive with parking and walking at both ends; a school drop-off parks at neither end, NO_PARKING). p is 0.5 at the
# centre and falls smoothly either side: a logistic curve in log r. SLOPE, 1.735 per log ratio, is the one the
# "centred curves" test used (sf-works repo scratch/runs/qa-curves/curve_3.py, the board doc "Replacing the 1.5x Cutoff
# With a Curve"): the logistic fitted to our ActivitySim run of MTC Travel Model One (output-8), the share of all 998,106
# SF tours not made by car against min(walk, transit) minutes over car minutes, bike not in the ratio
# (scratch/runs/cutoff-ratio/ratio_curve.json segments.all.wt_fit, slope_per_log_ratio -1.735, half at 1.45x). The map
# applies that slope to a ratio that includes the bike. Only the slope is taken from that run; the centres are Bryan's.
# Scored on 238 tracts against ACS 2020-24 B08301, the built map misses each tract's share of commuters not driving by
# 15.0 points and reads 6.1 high; every tract at the citywide average misses by 18.1 (MODE_CHOICE_FILE "check"), a
# sanity check, not a target (same ruling).
# The driving choices are three centres of the one curve (OPTIONS, keyed by the cut each replaced, so a link's car= and
# map.json's "cut1.1" / "cut2.4" blocks keep their meaning):
#   Typical (1.5)                  half at 1.5x the drive
#   Easy Car Access (1.1)          half at 1.1x
#   Expensive Paid Parking (2.4)   half at 2.4x; paid parking enters only as this centre, no cost term
# The picker names the three choices plainly, with no multiplier (Bryan, 2026-12-13, "Plain + 1-hr parking").
# High school is centred at 2.0 (ALT_CUT; Bryan, 2026-12-04, above) under every driving choice, in place of its cutoff.
# A ride counts by its route's comfort share once, in mix_share(), and the curve itself carries no comfort.
STEP_KINDS = ALT_CUT_KINDS
MODE_CHOICE_FILE = pathlib.Path(__file__).with_name("convenience-mode-choice.json")
OPTIONS = {1.5: "typical", 2.0: "typical", 1.1: "easy", 2.4: "paid"}
MODE_CAT = {"walk": "walk", "walk_c": "walk", "bike": "bike", "bike_c": "bike", "transit": "transit", "bt_c": "transit",
            "btb_c": "transit"}   # the curve's three alternatives: a ride to Muni is a Muni trip
MODE_CHOICE_SOURCE = ("A smooth curve on the time ratio to driving (the quickest walk, bike or Muni time over the "
                      "drive's), half at the driving choice's centre (Typical 1.5x, Easy Car Access 1.1x, Expensive "
                      "Paid Parking 2.4x; high school 2x), slope 1.735 per log ratio: fitted in our ActivitySim run of "
                      "MTC Travel Model One to all 998,106 SF tours on min(walk, transit) over car, bike not in that "
                      "ratio; the built map misses ACS 2020-24 commutes by tract by 15.0 points, against 18.1 for the "
                      "citywide average")

COMPETITIVE_SOURCE = ("Gartsman et al. 2020, TR-D 87 (pmc.ncbi.nlm.nih.gov/articles/PMC7430282): 1.5x to 2x car "
                      "time still competitive; the strict end")
DEPART_HHMM = (traffic_periods.TRIP_HOURS[TRIP_PERIOD], 0)   # --period sets it
WINDOW_MIN = 60
R5_WALK_KMH = WALK_FPM * 60 / 3280.84


def read(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def r1(x):
    import math
    return None if x is None or not math.isfinite(x) or x > LIMIT_MIN else round(float(x), 1)


# -- walk, bike and car routes (VM) -------------------------------------------------

# A ROUTE'S COMFORT. Bryan, 2026-12-04: "a route counts by its share comfortable (the share at its worst point)". Each
# search below also returns, per corner, the comfort level of the route it found: the lowest level (Net.level, whole
# points of share comfortable) among the blocks on it. The straight gaps from home and to the place
# aren't scored, so they never set it; a trip at the place's own corner takes the corner's level (Net.corner_level).
# A trip then counts by its route's level, not by the top of the 10-point band the level falls in (tier_share()).
NO_LIMIT_LEVEL = 100   # a route, or a piece of one, that nothing scores: no one is left out by it


def edge_index(rows, cols, lev, N):
    """(sorted keys, their levels) for path_levels(): each edge (from, to) keyed from x N + to."""
    import numpy as np
    key = np.asarray(rows, dtype=np.int64) * N + np.asarray(cols, dtype=np.int64)
    o = np.argsort(key, kind="stable")
    return key[o], np.asarray(lev)[o]


def path_levels(pred, rows=None, cols=None, lev=None, index=None, free=None):
    """Per vertex of a search's predecessor tree (scipy's pred, a negative entry at a root or a vertex not reached),
    the lowest level among the edges from its root to it; NO_LIMIT_LEVEL at a root and where nothing was reached.
    rows, cols, lev: the searched graph's edges (from, to) and their levels, or index, edge_index() of a graph holding
    them. free: a vertex whose edges out are unscored (the virtual source of nearest_min()). Pointer jumping: each pass
    doubles the length of path each vertex has folded in, so a tree of depth D takes about log2(D) passes."""
    import numpy as np
    N = len(pred)
    key, lv = index if index is not None else edge_index(rows, cols, lev, N)
    idx = np.arange(N)
    has = pred >= 0
    if free is not None:
        has &= pred != free
    P = np.where(has, pred, idx).astype(np.int64)
    Bv = np.full(N, NO_LIMIT_LEVEL, dtype=np.int64)
    if has.any():
        q = P[has] * N + idx[has]
        j = np.searchsorted(key, q)
        if (j >= len(key)).any() or (key[np.minimum(j, len(key) - 1)] != q).any():
            raise ValueError("path_levels(): a predecessor edge isn't in the graph")
        Bv[has] = np.minimum(lv[j], NO_LIMIT_LEVEL)
    while True:
        Bv = np.minimum(Bv, Bv[P])
        PP = P[P]
        if np.array_equal(PP, P):
            return Bv
        P = PP


def nearest_min(net, w, mask, sources_min, limit, corner_ok, levels=False):
    """Minutes from every corner to the nearest source corner in the direction of travel, edges weighted w (minutes)
    and kept where mask: residents-travel.nearest_any with the weights its own. sources_min {corner: minutes from the
    corner to the place}; corner_ok: corners where a trip needing no block counts (a home at the place's corner).
    levels: also each corner's route's comfort level (path_levels(); the module comment above)."""
    import numpy as np
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import dijkstra
    n = net.nv
    gap = np.full(net.nn, np.inf)
    for c, g in sources_min.items():
        gap[c] = max(g, 1e-9)
    ends = np.nonzero((net.arrive >= 0) & np.isfinite(gap[np.maximum(net.arrive, 0)]))[0]
    rows = np.concatenate([net.dst[mask], [n] * len(ends)])
    cols = np.concatenate([net.src[mask], ends])
    H = coo_matrix((np.concatenate([w[mask], gap[net.arrive[ends]]]), (rows, cols)), shape=(n + 1, n + 1)).tocsr()
    at = np.where(corner_ok, gap, np.inf)
    if not levels:
        d = dijkstra(H, directed=True, indices=n, limit=limit)[:net.nn]
        return np.minimum(d, at)
    d, pr = dijkstra(H, directed=True, indices=n, limit=limit, return_predecessors=True)
    if getattr(net, "_rev_index", None) is None:   # every edge of the reversed graph, once per net
        net._rev_index = edge_index(net.dst, net.src, net.level, n + 1)
    lv = path_levels(pr, index=net._rev_index, free=n)[:net.nn]
    d = d[:net.nn]
    own = at <= d
    return np.minimum(d, at), np.where(own, np.maximum(net.corner_level, 0), lv)


BIKE_C_RULE = "tiers"   # recorded in routes.json, high.json, nth.json and assigned.json: bike_c is the 70% tier's ride


# The comfort tiers (Bryan, 2026-12-04, on counting routes by share: "for bikers that are in the top 20% most
# comfortable, would be fine going on routes that only 20% of people feel safe on. And so on."). For each tier r the
# search keeps only the blocks and corner moves at least r% of people are comfortable on (the network's whole-point
# levels, residents-travel.py Net.level) and finds the fastest route on them, walking or riding the whole way; the
# straight gaps from home and to the place are walked or ridden at the mode's speed. A tier's route is its own, so a
# confident rider's is faster. Steps of 10 points, 10% to 90%: nine searches per mode. The 70% tier is the "comfortable route" the page draws and
# times (walk_c, bike_c: COMFORT_PCT).
TIERS = list(range(10, 100, 10))
SPEED = {"walk": WALK_FPM, "bike": RIDE_FPM}


def variant_names():
    """[(name, mode, tier or None)]: the fastest walk and ride on any street, then each mode at each of TIERS."""
    return [("walk", "walk", None), ("bike", "bike", None)] + \
        [("%s_t%d" % (m, r), m, r) for m in ("walk", "bike") for r in TIERS]


def tier_masks(net, r):
    """(edge mask, corner_ok) for tier r: the edges at level r or above, and the corners where a trip that uses no
    block counts (a home at the place's own corner, scored as the best block there). None: every edge and corner."""
    import numpy as np
    if r is None:
        return np.ones(len(net.cost), dtype=bool), np.ones(net.nn, dtype=bool)
    return net.level >= r, net.corner_level >= r


def tier_home_minutes(net, mode, r, src_ft, h, hg, levels=False):
    """Minutes from each home (corner h, gap hg feet; or with WALK_EDGE_SNAP two columns of each, the two ends of the
    home's block, the shorter taken) to the nearest source corner (src_ft {corner: gap feet}) on tier r's edges, inf
    where there's no route within 2 x LIMIT_MIN. levels: (minutes, each route's comfort level)."""
    import numpy as np
    fast = SPEED[mode]
    mask, corner_ok = tier_masks(net, r)
    got = nearest_min(net, net.cost / fast, mask, {c: g / fast for c, g in src_ft.items()}, 2 * LIMIT_MIN, corner_ok,
                      levels=levels)
    d, lv = got if levels else (got, None)
    m = np.where(h >= 0, d[np.maximum(h, 0)] + hg / fast, np.inf)
    if not levels:
        return m.min(axis=1) if m.ndim == 2 else m
    L = lv[np.maximum(h, 0)]
    if m.ndim == 2:
        j = np.argmin(m, axis=1)
        r_ = np.arange(len(m))
        return m[r_, j], L[r_, j]
    return m, L


_VJ = {}


def _variant_job(job):
    """A worker (forked, reading _VJ): one variant's minutes from every home to each source set in _VJ["srcs"]."""
    import numpy as np
    name, mode, r = job
    net = _VJ["nets"][mode]
    h, hg = _VJ["homes"][mode]
    got = [tier_home_minutes(net, mode, r, src, h, hg, levels=True) for src in _VJ["srcs"][mode]]
    return name, [m.astype(np.float32) for m, _l in got], [lv.astype(np.int16) for _m, lv in got]


def run_variants(nets, homes, srcs, workers):
    """{variant name: [minutes per home, per source set]} over variant_names(), the variants spread over workers
    forked processes, and under LEVEL_KEY % name each route's comfort level, the same shape. srcs {mode: [src_ft, ...]}."""
    import concurrent.futures
    import multiprocessing
    _VJ.update(nets=nets, homes=homes, srcs=srcs)
    out = {}
    with concurrent.futures.ProcessPoolExecutor(workers, mp_context=multiprocessing.get_context("fork")) as pool:
        for name, cols, lvs in pool.map(_variant_job, variant_names()):
            out[name] = cols
            out[LEVEL_KEY % name] = lvs
    return out


LEVEL_KEY = "%s@level"   # run_variants()' key for a variant's route levels


CF = "%s_cf"   # beside a mode's tier minutes in the routing files: its routes' comfort levels, one per band (BANDS)


def band_levels(cols, m, j, i):
    """Home i's route levels for mode m to source set j, one per band (any street, then each of TIERS), None where the
    band has no route (run_variants() output)."""
    out = []
    for v in [m] + ["%s_t%d" % (m, r) for r in TIERS]:
        t = cols[v][j][i]
        out.append(int(cols[LEVEL_KEY % v][j][i]) if r1(float(t)) is not None else None)
    return out


def tier_rows(cols, n, k):
    """{mode: [[minutes at each of TIERS] per home, per source set]} from run_variants()' output for k source sets,
    and {CF % mode: [[route level per band] ...]} beside each."""
    out = {m: [[[r1(float(cols["%s_t%d" % (m, r)][j][i])) for r in TIERS] for j in range(k)] for i in range(n)]
           for m in ("walk", "bike")}
    for m in ("walk", "bike"):
        out[CF % m] = [[band_levels(cols, m, j, i) for j in range(k)] for i in range(n)]
    return out


def _work_job(job):
    """A worker (forked, reading _VJ): one variant's minutes for every commute pair, corner to corner, forward."""
    import numpy as np
    from scipy.sparse import csr_matrix
    from scipy.sparse.csgraph import dijkstra
    name, mode, r = job
    net = _VJ["nets"][mode]
    origins, tr, tw = _VJ["work"]
    mask, corner_ok = tier_masks(net, r)
    w = net.cost / SPEED[mode]
    G = csr_matrix((w[mask], (net.src[mask], net.dst[mask])), shape=(net.nv, net.nv))
    index = edge_index(net.src, net.dst, net.level, net.nv)
    wm = np.empty(len(tr))
    wl = np.empty(len(tr), dtype=np.int16)
    for s in range(0, len(origins), 64):
        chunk = origins[s:s + 64]
        D, pr = dijkstra(G, directed=True, indices=chunk, limit=2 * LIMIT_MIN, return_predecessors=True)
        L = np.array([path_levels(pr[q], index=index) for q in range(len(chunk))])
        Dc, Lc = to_corners_levels(net, D, L)
        sel = (tr >= s) & (tr < s + 64)
        wm[sel] = Dc[tr[sel] - s, tw[sel]]
        wl[sel] = Lc[tr[sel] - s, tw[sel]]
    same = (np.array(origins)[tr] == tw) & corner_ok[tw]
    wm[same] = 0.0   # a commute to one's own corner uses no block
    wl[same] = np.maximum(net.corner_level[tw[same]], 0)
    return name, wm.astype(np.float32), wl


def to_corners_levels(net, D, L):
    """Net.to_corners() of a forward search's rows D, and beside it the level (L, per vertex, path_levels()) of the
    route behind each corner's distance: its nearest arriving block direction's."""
    import numpy as np
    D, L = np.atleast_2d(D), np.atleast_2d(L)
    Dv, Lv = D[:, net.order], L[:, net.order]
    mins = np.minimum.reduceat(Dv, net.starts, axis=1)
    lens = np.diff(np.append(net.starts, len(net.order)))
    eq = Dv == np.repeat(mins, lens, axis=1)
    pos = np.where(eq, np.arange(len(net.order))[None, :], len(net.order))
    first = np.minimum.reduceat(pos, net.starts, axis=1)
    rows = np.arange(len(D))[:, None]
    Dc = np.full((len(D), net.nn), np.inf)
    Lc = np.full((len(D), net.nn), NO_LIMIT_LEVEL, dtype=np.int64)
    Dc[:, net.corners] = mins
    Lc[:, net.corners] = Lv[rows, np.minimum(first, len(net.order) - 1)]
    return Dc, Lc


TIERS_FILE = OUT / "tiers.json"   # routes()' per-tier minutes, written beside routes.json (VM, not tracked)


def routes(workers=8):
    """out/convenience-map/routes.json: walk, walk_c, bike, bike_c minutes per block and place kind, and per commute
    pair, plus car minutes per commute pair (moving time only: each end's zone TERMINAL time is added at build, or
    the flat CAR_ACCESS_MIN with --flat-parking); walk_c and bike_c are the COMFORT_PCT tier's. And TIERS_FILE: the
    walk and bike minutes at each of TIERS, per block and place kind and per commute pair."""
    import concurrent.futures
    import multiprocessing
    import numpy as np
    from scipy.sparse.csgraph import dijkstra
    sys.path.insert(0, str(ROOT / "lib"))
    import comfort
    RT = paths.load("residents-travel.py", "residents_travel")
    S = RT.read(RT.STREETS)
    cnet = load_cnet(comfort)
    if cnet.B["cnn"] != S["blocks"]["cnn"]:
        sys.exit("lib/comfort.py's blocks differ from %s" % RT.STREETS)
    T = trip_set(RT, S, cnet)
    pop, homes, places, pts = T["pop"], T["homes"], T["places"], T["pts"]
    geoids = [r["geoid"] for r in T["recs"]]
    C = read(COMMUTES)
    hn, wn, pairs = C["home"], C["work"], C["pairs"]
    out = {"geoid": geoids, "pop": [int(x) for x in pop], "kinds": PLACES, "modes": ["walk", "walk_c", "bike", "bike_c"],
           "minutes": {}, "work": {}}
    t0 = time.time()
    nets = comfort_nets(RT, S, cnet)
    # commute pairs, as residents-travel.commute_access lists them
    origins = sorted({hn[o] for o in range(len(hn)) if hn[o] is not None and pairs[o]})
    row = {c: r for r, c in enumerate(origins)}
    trips = [(o, wbg, n) for o in range(len(hn)) if hn[o] is not None and hn[o] in row
             for wbg, n, _ft in pairs[o] if wn[wbg] is not None]
    tr = np.array([row[hn[o]] for o, _w, _n in trips])
    tw = np.array([wn[w] for _o, w, _n in trips])
    out["work"]["pairs"] = [[o, w, n] for o, w, n in trips]
    cols = run_variants(nets, homes, {m: [dict(places[k][m]) for k in PLACES] for m in ("walk", "bike")}, workers)
    print("  places done (%.0fs)" % (time.time() - t0), flush=True)
    _VJ["work"] = (origins, tr, tw)
    wcols, wlev = {}, {}
    with concurrent.futures.ProcessPoolExecutor(workers, mp_context=multiprocessing.get_context("fork")) as pool:
        for name, wm, wl in pool.map(_work_job, variant_names()):
            wcols[name], wlev[name] = wm, wl
    print("  work done (%.0fs)" % (time.time() - t0), flush=True)
    alias = {"walk": "walk", "walk_c": "walk_t%d" % COMFORT_PCT, "bike": "bike", "bike_c": "bike_t%d" % COMFORT_PCT}
    for name, v in alias.items():
        out["minutes"][name] = [[r1(float(cols[v][k][i])) for k in range(len(PLACES))] for i in range(len(geoids))]
        out["work"][name] = [r1(float(x)) for x in wcols[v]]
    tiers = {"geoid": geoids, "kinds": PLACES, "tiers": TIERS, "minutes": tier_rows(cols, len(geoids), len(PLACES)),
             "work": {m: [[r1(float(wcols["%s_t%d" % (m, r)][t])) for r in TIERS] for t in range(len(trips))]
                      for m in ("walk", "bike")}}
    for m in ("walk", "bike"):   # each commute's route level per band, any street first (CF)
        vs = [m] + ["%s_t%d" % (m, r) for r in TIERS]
        tiers["work"][CF % m] = [[int(wlev[v][t]) if r1(float(wcols[v][t])) is not None else None for v in vs]
                                 for t in range(len(trips))]
    from lib.stable import write_json
    write_json(str(TIERS_FILE), tiers, separators=(",", ":"), sort_keys=True)
    # car to work: corner to corner on the drive network with its one-ways, moving minutes (car_moving_min()); a
    # corner the one-ways can't reach takes the undirected drive, as full-map.py to_dest_metres() does
    BR = scenario_base("routes.json")   # a fast scenario run: the car is the period's own run's (SCENARIO)
    if BR is not None:
        if BR["work"]["pairs"] != out["work"]["pairs"]:
            sys.exit("CHECK FAILED: the period's routes.json lists other commute pairs")
        for k in ("car_moving", "t_dest", "origin_corner"):
            out["work"][k] = BR["work"][k]
        rule = BR["params"]["car_rule"]
    else:
        FM = paths.load("full-map.py", "full_map")
        FM.SIM = paths.load("school-sim.py", "school_sim")
        DG = car_graph(FM, edge_snap=False)
        xy = lambda c: FM.xy(*pts[c])  # noqa: E731
        od, oi = DG["tree"].query(np.array([xy(c) for c in origins]))
        tset = sorted(set(tw.tolist()))
        tpos = {c: i for i, c in enumerate(tset)}
        dd, di = DG["tree"].query(np.array([xy(c) for c in tset]))
        onodes, dnodes = DG["keep"][oi], DG["keep"][di]
        car = np.empty(len(trips))
        for s in range(0, len(origins), 64):
            D = dijkstra(DG["AD"], directed=True, indices=onodes[s:s + 64])
            DG.setdefault("fallback", []).append(int((~np.isfinite(D[:, DG["keep"]])).sum(axis=1).max()))
            D = np.where(np.isfinite(D), D, dijkstra(DG["A"], directed=False, indices=onodes[s:s + 64]))
            sel = (tr >= s) & (tr < s + 64)
            metres = D[tr[sel] - s, dnodes[[tpos[c] for c in tw[sel]]]] + od[tr[sel]] + dd[[tpos[c] for c in tw[sel]]]
            car[sel] = [car_moving_min(m) for m in metres]
        car[np.array(origins)[tr] == tw] = 0.0
        out["work"]["car_moving"] = [r1(x) for x in car]
        tz = dict(zip(tset, terminal_at([pts[c] for c in tset])))
        out["work"]["t_dest"] = [r1(tz[c]) for c in tw.tolist()]   # the work end's zone TERMINAL (terminal())
        out["work"]["origin_corner"] = origins
        rule = car_rule(DG)
    out["params"] = {"walk_fpm": WALK_FPM, "ride_mph": RIDE_MPH, "comfort_pct": COMFORT_PCT, "limit_min": LIMIT_MIN,
                     "bike_c_rule": BIKE_C_RULE, "tiers": TIERS, "car_rule": rule}
    print("  car done (%.0fs)" % (time.time() - t0), flush=True)
    return out


# -- the routes behind the minutes, for the page's tap (VM) --------------------------------

PATHS = OUT / "paths.json"

# The ride a tap draws (paths.json's bike_m): the most comfortable ride at most MOST_CAP times the length of the
# shortest ride, the shortest of those that tie (Bryan, 2026-12-06: "show the most comfortable route that's available
# from that source location that still no more than 25% longer than the direct route"). "Most comfortable" is the
# comfort-tier rule's: a route is as comfortable as its least comfortable block or corner move, in whole points
# (residents-travel.py Net.level). Length is the bike graph's cost, feet ridden scaled by each block's hill factor
# (hill_factors()), so 25% longer is 25% more riding time on a flat-speed scale; the home and place gaps included. Only the line drawn
# changes: every figure on the map is still the comfort-tier rule against the car.
# A ride longer than that can count, though (Bryan, 2026-12-10, dropping the 25% limit on what counts: "It seems like the
# 1.5x already covers it"); then the ride drawn is the counted one (counted_tiers(), drawn_level()), so the line and the
# figure agree.
MOST_CAP = 1.25


def best_levels(tot_at, levels, base, cap=MOST_CAP):
    """Per home, the highest of levels (ascending) whose shortest route, tot_at(level) (an array over the homes, inf
    where there is none), is at most cap x base (each home's shortest route on any street), else None. A level's
    route only ever lengthens as the level rises (its edges are a subset of the level below's), so the search stops at
    the first level no home can take."""
    import math
    base = [float(b) for b in base]
    best = [None] * len(base)
    for lv in levels:
        took = False
        for i, (t, b) in enumerate(zip(tot_at(lv), base)):
            if math.isfinite(t) and math.isfinite(b) and t <= cap * b + 1e-9:
                best[i], took = lv, True
        if not took:
            break
    return best


def counted_tiers(tot_at, car, kind):
    """Per home, the tier of TIERS whose ride the map counts (comfort_band()), None for the fastest on any street.
    tot_at(tier or None): each home's shortest ride on that tier's streets, in minutes before BIKE_START_MIN (inf where
    there is none); car: each home's drive, in minutes, None where there is none."""
    bands = [bike_start({"bike": [r1(float(t)) for t in tot_at(r)]})["bike"] for r in [None] + TIERS]
    out = []
    for i, c in enumerate(car):
        q = comfort_band([b[i] for b in bands], c, kind, "bike_c")
        out.append(BANDS[q] if q else None)
    return out


def drawn_level(best, tier, tier_min, base, cap=MOST_CAP):
    """The level of the ride drawn for one home: best (best_levels()), unless the counted ride (its tier and minutes,
    counted_tiers()) is more than cap x base, the shortest; then the counted tier."""
    return tier if tier is not None and tier_min > cap * base + 1e-9 else best


def block_runs(S):
    """Each block's line as [(lon, lat), ...] from corner a to corner b (node_xy's decoding)."""
    L = S["lines"]
    d, k, cx, cy, out = L["d"], 0, 0, 0, []
    for n in L["n"]:
        run = []
        for _ in range(n):
            cx += d[k]; cy += d[k + 1]; k += 2
            run.append((cx / 1e5, cy / 1e5))
        out.append(run)
    return out


def walkbike_paths():
    """The route each walk, walk_c, bike and bike_c figure was timed on, and bike_m, the ride a tap draws
    (drawn_level()): per mode, kind and block, the place it goes
    to (an index into destinations.json's points for the kind), the line as runs [flag, lon, lat, lon, lat, ...]
    (flag 1 a block walked or ridden, 2 the straight gap from home or to the place),
    and the least comfortable block or corner move on the walked or ridden part with its share. The same search as
    routes() with predecessors kept, and each route's minutes checked against routes.json's. High school, a spread
    trip, gets one route per block and school (high.json's minutes): "high" is, per block, {school index: route}."""
    import numpy as np
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import dijkstra
    sys.path.insert(0, str(ROOT / "lib"))
    import comfort
    RT = paths.load("residents-travel.py", "residents_travel")
    S = RT.read(RT.STREETS)
    cnet = load_cnet(comfort)
    T = trip_set(RT, S, cnet)
    homes, places, pts, recs = T["homes"], T["places"], T["pts"], T["recs"]
    R = read(ROUTES)
    HM = read(HIGH)
    NT = read(NTH_FILE) if NTH_FILE.exists() else {"kinds": {}}
    runs = block_runs(S)
    B = S["blocks"]
    dests = dest_types()
    # the point behind each place corner: the nearest of the kind's points snapped to it, as trip_set keeps the gap
    point_at = {}
    for kind in PLACES:
        for m in ("walk", "bike"):
            best = {}
            for j, e in enumerate(point_srcs(T, [(x, y) for x, y, _f in dests[kind]["points"]], m)):
                for nd, g in e.items():
                    if g < best.get(nd, (float("inf"), -1))[0]:
                        best[nd] = (g, j)
            point_at[(kind, m)] = {nd: j for nd, (g, j) in best.items()}
    variants = {"walk": ("walk", None), "walk_c": ("walk", COMFORT_PCT), "bike": ("bike", None), "bike_c": ("bike", COMFORT_PCT),
                "bike_m": ("bike", "drawn")}
    # each block's drive, which says which ride is counted: map.json's, and each high school's in spread.json
    M, SPH = read(MAP), read(OUT / "spread.json")["high"]
    if M["geoid"] != R["geoid"] or len(SPH) != len(R["geoid"]):
        sys.exit("CHECK FAILED: map.json or spread.json lists other blocks (rerun the build before --paths)")
    ci = M["modes"].index("car")
    CAR = {k: [None if r[ki] is None else r[ki][ci] for r in M["rows"]] for ki, (k, _l) in enumerate(M["kinds"])}
    CAR["high"] = [{t[0]: t[2] for t in x or []} for x in SPH]
    nets = comfort_nets(RT, S, cnet)
    out = {"kinds": PLACES, "geoid": R["geoid"], "walk_rule": walk_rule()}
    rnd = lambda x: round(x, 5)  # noqa: E731
    bad = [0]

    def trace(net, h, hg, fast, tier, sub, col, blist, d, pr, at, eid, wantf, placef):
        """Each home in blist's route on the search (d, pr, at) as runs, its place and its least comfortable spot, into
        col; a route's minutes checked against routes.json's (bad), but for bike_m's, which routes.json doesn't time."""
        n = net.nv
        for i in blist:
            if h.ndim == 2:   # WALK_EDGE_SNAP: the end of the home's block that gives the shorter trip
                q = min(range(h.shape[1]), key=lambda q: np.inf if h[i, q] < 0 else
                        min(at[h[i, q]], d[h[i, q]]) + hg[i, q] / fast)
                c, hgi = int(h[i, q]), float(hg[i, q])
            else:
                c, hgi = int(h[i]), float(hg[i])
            want = wantf(i)
            if c < 0 or want is None:
                continue
            home = (rnd(recs[i]["lon"]), rnd(recs[i]["lat"]))
            if at[c] <= d[c]:
                seq, dc, got = [c], c, at[c]
            else:
                seq, x = [c], c
                while True:
                    y = int(pr[x])
                    if y == n or y < 0:
                        break
                    seq.append(y)
                    x = y
                dc, got = (int(net.arrive[seq[-1]]) if len(seq) > 1 else c), d[c]
            if tier != "drawn" and (r1(got + hgi / fast) is None or abs(r1(got + hgi / fast) - want) > 0.11):
                bad[0] += 1
            pl = placef(dc)
            lines = [[2, home[0], home[1], rnd(pts[c][0]), rnd(pts[c][1])]]
            worst = None
            for t in range(1, len(seq)):
                u, v = seq[t - 1], seq[t]
                e = eid[(u, v)]
                i_blk, _sd = net.block_of(v)
                run = runs[i_blk]
                leaves_a = net.arrive[v] == B["b"][i_blk]
                run = run if leaves_a else run[::-1]
                flag = 1
                seg = [flag]
                for lo, la in run:
                    seg += [rnd(lo), rnd(la)]
                if lines[-1][0] == flag and len(lines) > 1:
                    lines[-1] += seg[3:]
                else:
                    lines.append(seg)
                if flag == 1 and (worst is None or net.comf[e] < worst[0]):
                    if t > 1 and net.comf[e] < net.share[i_blk] - 1e-9:
                        q = int(net.arrive[u])
                        worst = (float(net.comf[e]), "corner", [rnd(pts[q][0]), rnd(pts[q][1])])
                    else:
                        worst = (float(net.comf[e]), "block", [rnd(c) for xy in run for c in xy])
            if pl is not None:
                lines.append([2, rnd(pts[dc][0]), rnd(pts[dc][1]), rnd(pl[1]), rnd(pl[2])])
            x = {"d": None if pl is None else pl[0], "l": lines, "w": None if worst is None else
                 {"s": round(worst[0], 2), "t": worst[1], "g": worst[2]}}
            if sub is None:
                col[i] = x
            else:
                if col[i] is None:
                    col[i] = {}
                col[i][str(sub)] = x
    t0 = time.time()
    for name, (mode, tier) in variants.items():
        net = nets[mode]
        n = net.nv
        fast = SPEED[mode]
        mask, corner_ok = tier_masks(net, None if tier == "drawn" else tier)
        nm = "bike" if tier == "drawn" else name   # bike_m's places and the homes it draws are the shortest ride's
        w = net.cost / fast
        eid = {}
        for e in np.nonzero(mask)[0].tolist():
            eid[(int(net.src[e]), int(net.dst[e]))] = e
        h, hg = homes[mode]
        out[name] = {k: [None] * len(recs) for k in PLACES + [k for k, _l in EXTRA]}
        jobs = []   # (kind, sources {corner: minutes}, blocks, wanted minutes for block i, place at corner -> (index, lon, lat))
        for ki, kind in enumerate(PLACES):
            if kind == "high":   # a spread trip: the page shows its schools as circles, not one route
                continue
            pa = point_at[(kind, mode)]
            jobs.append((kind, {c: g / fast for c, g in places[kind][mode].items()}, range(len(recs)),
                         (lambda i, ki=ki: R["minutes"][nm][i][ki]),
                         (lambda dc, pa=pa, kind=kind: None if pa.get(dc) is None else
                          (pa[dc], dests[kind]["points"][pa[dc]][0], dests[kind]["points"][pa[dc]][1]))))
        for kind, _l in EXTRA:
            xp = extra_pts(kind)
            xsrc = point_srcs(T, [(x, y) for x, y, _n in xp], mode)
            if kind in NTH:   # one search per place that is some block's NTH-nearest by this mode
                rec = NT["kinds"][kind]
                byj = {}
                for i, j in enumerate(rec["d"][nm]):
                    if j is not None:
                        byj.setdefault(j, []).append(i)
                for j, bl in sorted(byj.items()):
                    if not xsrc[j]:
                        continue
                    jobs.append((kind, {c: g / fast for c, g in xsrc[j].items()}, bl, (lambda i, rec=rec: rec[nm][i]),
                                 (lambda dc, j=j, xp=xp: (j, xp[j][0], xp[j][1]))))
                continue
            bestc = {}
            for j, e in enumerate(xsrc):
                for nd, g in e.items():
                    if g < bestc.get(nd, (float("inf"), -1))[0]:
                        bestc[nd] = (g, j)
            jobs.append((kind, {c: g / fast for c, (g, _j) in bestc.items()}, range(len(recs)),
                         (lambda i, kind=kind: HM["extra"][kind][nm][i]),
                         (lambda dc, bestc=bestc, xp=xp: None if dc not in bestc else
                          (bestc[dc][1], xp[bestc[dc][1]][0], xp[bestc[dc][1]][1]))))
        # high school: one search per school, every block's route to it (write_routes keeps the schools each block's
        # students attend)
        hs = read(HIGH_SCHOOLS)["schools"]
        hsrc = point_srcs(T, [(x, y) for _n, x, y in hs], mode)
        for j in range(len(hs)):
            if hsrc[j]:
                jobs.append((("high", j), {c: g / fast for c, g in hsrc[j].items()}, range(len(recs)),
                             (lambda i, j=j: HM["minutes"][nm][i][j]), (lambda dc, j=j: (j, hs[j][1], hs[j][2]))))
        def search(gap, mk, cok, pred):
            """The search from the job's places on the edges mk, (d, pr or None, at): at the places' corners where a
            trip that uses no block counts (cok)."""
            ends = np.nonzero((net.arrive >= 0) & np.isfinite(gap[np.maximum(net.arrive, 0)]))[0]
            rows = np.concatenate([net.dst[mk], [n] * len(ends)])
            cols = np.concatenate([net.src[mk], ends])
            H = coo_matrix((np.concatenate([w[mk], gap[net.arrive[ends]]]), (rows, cols)), shape=(n + 1, n + 1)).tocsr()
            r = dijkstra(H, directed=True, indices=n, limit=(MOST_CAP if tier == "drawn" else 1) * 2 * LIMIT_MIN, return_predecessors=pred)
            d, pr = r if pred else (r, None)
            return d, pr, np.where(cok, gap, np.inf)

        def home_tot(d, at, blist):
            """Each home's minutes in blist's order, the nearer end of its block where it has two."""
            hh, gg = h[list(blist)], hg[list(blist)]
            m = np.where(hh >= 0, np.minimum(at[np.maximum(hh, 0)], d[np.maximum(hh, 0)]) + gg / fast, np.inf)
            return m.min(axis=1) if m.ndim == 2 else m

        levels = sorted(set(net.level[mask].tolist())) if tier == "drawn" else None
        for kind, src, blist, wantf, placef in jobs:
            kind, sub = kind if isinstance(kind, tuple) else (kind, None)
            gap = np.full(net.nn, np.inf)
            for c, g in src.items():
                gap[c] = max(g, 1e-9)
            col = out[name][kind]
            if tier == "drawn":
                # each home's level (drawn_level()), and each level a home took is searched again with its predecessors
                # to draw it
                blist = list(blist)

                def tot_at(r):
                    mk, cok = tier_masks(net, r)
                    d1, _p1, at1 = search(gap, mk, cok, False)
                    return home_tot(d1, at1, blist)
                car = [None if kind not in CAR else CAR[kind][i] if sub is None else CAR[kind][i].get(sub) for i in blist]
                tots = {r: tot_at(r) for r in [None] + TIERS}
                pick = [drawn_level(lv, r, float(tots[r][q]), float(tots[None][q])) for q, (lv, r) in enumerate(zip(
                    best_levels(tot_at, levels, tots[None]), counted_tiers(tots.get, car, kind)))]
                runs_by = {}
                for i, lv in zip(blist, pick):
                    runs_by.setdefault(lv, []).append(i)
                passes = [(lv, bl) for lv, bl in sorted(runs_by.items(), key=lambda x: -1 if x[0] is None else x[0])]
            else:
                passes = [(tier, blist)]
            for lv, bl in passes:
                mk, cok = tier_masks(net, lv)
                d, pr, at = search(gap, mk, cok, True)
                trace(net, h, hg, fast, tier, sub, col, bl, d, pr, at, eid, wantf, placef)
        print("  %s paths done (%.0fs)" % (name, time.time() - t0), flush=True)
    out["mismatch"] = bad[0]
    print("  minutes differing from routes.json by more than 0.1: %d" % bad[0], flush=True)
    return out


# -- high school: the schools students actually attend --------------------------------------

HIGH = OUT / "high.json"
HIGH_SCHOOLS = OUT / "high-schools.json"
SFUSD_ZIP = ROOT / "data/sfusd-residence/zip-by-school-2025-26.csv"
SFUSD_SCHOOLS = ROOT / "data/sfusd-residence/schools-2025-26.csv"
CDE = ROOT / "data/extract/schools/cde-sf.json"
ZCTA = ROOT / "data/extract/census-zcta/sf-2020.json"
# The SFUSD dashboard's 9-12 school names and the CDE school directory's names for the same site.
HIGH_CDE = {
    "Asawa (Ruth) SOTA HS": "Asawa (Ruth) SF Sch of the Arts, A Public School",
    "Balboa HS": "Balboa High",
    "Burton (Phillip and Sala) HS": "Burton (Phillip and Sala) Academic High",
    "Downtown HS": "Downtown High",
    "Galileo HS": "Galileo High",
    "Hilltop CAO": "S.F. County Opportunity (Hilltop)",
    "Independence HS": "Independence High",
    "Jordan (June) HS": "Jordan (June) School for Equity",
    "Lincoln (Abraham) HS": "Lincoln (Abraham) High",
    "Lowell HS": "Lowell High",
    "Marshall (Thurgood) HS": "Marshall (Thurgood) High",
    "Mission HS": "Mission High",
    "O'Connell (John) HS": "O'Connell (John) High",
    "SF Civic Center Secondary HS": "S.F. County Civic Center Secondary",
    "SF International HS": "S.F. International High",
    "The Academy - SF @ McAteer HS": "Academy (The)- SF @McAteer",
    "Wallenberg (Raoul) HS": "Wallenberg (Raoul) Traditional High",
    "Washington (George) HS": "Washington (George) High",
    "Wells (Ida B) HS": "Wells (Ida B.) High",
}


def high_schools():
    """out/convenience-map/high-schools.json: SFUSD's 9-12 schools with a location (HIGH_CDE, the CDE directory's
    point), each SF zip's students at each (the dashboard's counts; zips under five students at a school are
    suppressed there), the dashboard schools with students but no single site, and each block's 2020 ZCTA."""
    import csv
    import shapely
    from shapely.geometry import shape
    from shapely.prepared import prep
    cde = {r["school"]: r for r in read(CDE)["records"] if r["status"] == "Active" and r["lon"]}
    rows = [r for r in csv.DictReader(open(SFUSD_ZIP)) if r["grade_span"] == "9-12"]
    totals = {r["school"]: r for r in csv.DictReader(open(SFUSD_SCHOOLS)) if r["grade_span"] == "9-12"}
    names = sorted({r["school"] for r in rows if r["school"] in HIGH_CDE})
    schools = [[n, round(cde[HIGH_CDE[n]]["lon"], 5), round(cde[HIGH_CDE[n]]["lat"], 5)] for n in names]
    si = {n: i for i, n in enumerate(names)}
    by_zip, unplaced = {}, {}
    for r in rows:
        if r["school"] in si:
            by_zip.setdefault(r["zip"], []).append([si[r["school"]], int(r["students"])])
        else:
            unplaced[r["school"]] = unplaced.get(r["school"], 0) + int(r["students"])
    zs = [(z, prep(shape(g))) for z, g in sorted(read(ZCTA)["zctas"].items())]
    RT = paths.load("residents-travel.py", "residents_travel")
    recs = [r for r in RT.read(RT.BLOCKS)["records"] if r["pop"]]
    zips = [next((z for z, g in zs if g.covers(shapely.Point(r["lon"], r["lat"]))), None) for r in recs]
    return {"schools": schools, "zips": {z: sorted(v) for z, v in sorted(by_zip.items())}, "block_zip": zips,
            "geoid": [r["geoid"] for r in recs], "no_site": unplaced,
            "students": sum(n for v in by_zip.values() for _s, n in v),
            "enrolled": sum(int(t["enrolled"]) for t in totals.values()),
            "source": "SFUSD Public Data Dashboard 2025-26 (scripts/sfusd-residence-zip.py in sf-works); CDE school "
                      "directory 2025-10-05 for the sites"}


def high_minutes(a):
    """out/convenience-map/high.json: minutes from every block to every SFUSD high school in high-schools.json, and to
    the nearest major grocery (MAJOR_GROCERY), by walk, walk_c, bike, bike_c (routes()' searches, one per school, one
    for all the major groceries) and car moving minutes (full-map.py's car rule less its fixed part, block point to
    place point). Muni is transit_only()'s."""
    import numpy as np
    sys.path.insert(0, str(ROOT / "lib"))
    import comfort
    RT = paths.load("residents-travel.py", "residents_travel")
    S = RT.read(RT.STREETS)
    cnet = load_cnet(comfort)
    T = trip_set(RT, S, cnet)
    H = read(HIGH_SCHOOLS)
    sch = H["schools"]
    homes, recs = T["homes"], T["recs"]
    if [r["geoid"] for r in recs] != H["geoid"]:
        sys.exit("CHECK FAILED: high-schools.json lists other blocks")
    out = {"schools": sch, "geoid": H["geoid"], "minutes": {}, "bike_c_rule": BIKE_C_RULE, "tiers": TIERS}
    t0 = time.time()
    nets = comfort_nets(RT, S, cnet)
    XP = {k: extra_pts(k) for k, _l in EXTRA}
    out["extra"] = {k: {} for k in XP}
    # one source set per school, then one per extra kind (all its points)
    srcs = {}
    for m in ("walk", "bike"):
        srcs[m] = point_srcs(T, [(x, y) for _n, x, y in sch], m)
        for k in XP:
            msrc = {}
            for e in point_srcs(T, [(x, y) for x, y, _n in XP[k]], m):
                for c, g in e.items():
                    msrc[c] = min(msrc.get(c, np.inf), g)
            srcs[m].append(msrc)
    cols = run_variants(nets, homes, srcs, a.workers)
    print("  walk and bike done (%.0fs)" % (time.time() - t0), flush=True)
    ns, n = len(sch), len(recs)
    alias = {"walk": "walk", "walk_c": "walk_t%d" % COMFORT_PCT, "bike": "bike", "bike_c": "bike_t%d" % COMFORT_PCT}
    for name, v in alias.items():
        out["minutes"][name] = [[r1(float(cols[v][j][i])) for j in range(ns)] for i in range(n)]
        for q, k in enumerate(XP):
            out["extra"][k][name] = [r1(float(x)) for x in cols[v][ns + q]]
    out["minutes_t"] = {m: [[[r1(float(cols["%s_t%d" % (m, r)][j][i])) for r in TIERS] for j in range(ns)]
                            for i in range(n)] for m in ("walk", "bike")}
    for m in ("walk", "bike"):
        out["minutes_t"][CF % m] = [[band_levels(cols, m, j, i) for j in range(ns)] for i in range(n)]
    for q, k in enumerate(XP):
        out["extra"][k]["tiers"] = {m: [[r1(float(cols["%s_t%d" % (m, r)][ns + q][i])) for r in TIERS] for i in range(n)]
                                    for m in ("walk", "bike")}
        for m in ("walk", "bike"):
            out["extra"][k]["tiers"][CF % m] = [band_levels(cols, m, ns + q, i) for i in range(n)]
    BH = scenario_base("high.json")   # a fast scenario run: the car is the period's own run's (SCENARIO)
    if BH is not None:
        if BH["geoid"] != out["geoid"] or BH["schools"] != sch or set(BH["extra"]) != set(XP):
            sys.exit("CHECK FAILED: the period's high.json lists other blocks, schools or places")
        out["minutes"]["car_moving"] = BH["minutes"]["car_moving"]
        for k in XP:
            for f in ("car_moving", "car_term"):
                out["extra"][k][f] = BH["extra"][k][f]
        for f in ("t_orig", "daily", "terminal", "car_rule"):
            out[f] = BH[f]
    else:
        FM = paths.load("full-map.py", "full_map")
        FM.SIM = paths.load("school-sim.py", "school_sim")
        D = car_graph(FM)
        bxy = np.array([FM.xy(r["lon"], r["lat"]) for r in recs])
        car = [FM.car_times(D, bxy, np.array([FM.xy(x, y)]), car_moving_min) for _n, x, y in sch]
        out["minutes"]["car_moving"] = [[r1(car[j][i]) for j in range(len(sch))] for i in range(len(recs))]
        for k in XP:
            mc = FM.car_times(D, bxy, np.array([FM.xy(x, y) for x, y, _n in XP[k]]), car_moving_min)
            out["extra"][k]["car_moving"] = [r1(x) for x in mc]
        # each zone's own parking and walk time (terminal()): the block's at home, and per place at the far end, where the
        # car goes to the place with the least moving + terminal ("car_term"); none at a school drop-off
        out["t_orig"] = [r1(x) for x in terminal_at([(r["lon"], r["lat"]) for r in recs])]
        dests = dest_types()
        out["daily"] = {}
        for k in [k for k in PLACES if k not in SPREAD]:
            pp = [(x, y) for x, y, _f in dests[k]["points"]]
            offs = [0.0] * len(pp) if k in NO_PARKING else terminal_at(pp)
            if k == "library":
                offs = library_lot_offsets([dests[k]["features"][f]["name"] for _x, _y, f in dests[k]["points"]], offs)
            dxy = np.array([FM.xy(x, y) for x, y in pp])
            out["daily"][k] = {"car_moving": [r1(x) for x in FM.car_times(D, bxy, dxy, car_moving_min)],
                               "car_term": [r1(x) for x in car_term_times(FM, D, bxy, dxy, offs)]}
        for k in XP:
            pp = [(x, y) for x, y, _n in XP[k]]
            offs = [0.0] * len(pp) if k in NO_PARKING else terminal_at(pp)
            out["extra"][k]["car_term"] = [r1(x) for x in car_term_times(FM, D, bxy, np.array([FM.xy(x, y) for x, y in pp]), offs)]
        out["terminal"] = {x: terminal()[x] for x in ("median", "cap", "raw_max", "capped")}
        out["car_rule"] = car_rule(D)
    print("  car done (%.0fs)" % (time.time() - t0), flush=True)
    return out


# Assigned schools (coordinator, 2026-12-02, after the nearest-school map ran ~20 points over the Safe Routes tally):
# each block timed to the school SFUSD's own rules point it to, beside the nearest-school runs the map keeps as its
# default. Elementary: the attendance-area school (DataSF e6tr-sxwg, "SFUSD School Attendance Areas (2024-2025)", 58
# areas, each with its school number and Synergy name). Middle: that school's middle school feeder (SFUSD Enrollment
# Center's lookup, enrollinschool.org/msf, read 2026-12-02, 78 rows; five schools feed two middle schools, taken half
# and half). Both are SFUSD's guaranteed or tiebreaker routes, not where every child goes: in 2026's main round 71% of
# 6th-grade applicants listed their feeder (research/notes/school-trips-2026-10/2026-10-08-where-students-attend.md).
# Sources and their published totals: research/sources/sfusd-assignment.md.
AA_ID = "e6tr-sxwg"
FEEDERS = ROOT / "data/convenience-map/sfusd-middle-feeders.csv"
ASSIGNED_SCHOOLS = OUT / "assigned-schools.json"
ASSIGNED = OUT / "assigned.json"
# names that differ between the two SFUSD lists, or that the token match below can't place in destinations.json
AA_TO_FEEDER = {"Malcolm X Adademy ES": "Malcolm X Academy ES", "Wo (Yick) ES": "Yick Wo ES",
                "King (Thomas Starr) ES": "Starr King (Thomas) ES"}
SCHOOL_ALIAS = {"Spring Valley Science ES": "Spring Valley Elementary"}
_SDROP = {"es", "ms", "k", "8", "elementary", "middle", "academic", "alternative", "school", "dr", "jr", "the", "fec",
          "l", "w", "r", "j", "a", "p", "of", "at"}


def _school_tokens(n):
    s = n.lower().replace("san francisco", "sf").replace("adademy", "academy").replace("rights", "right")
    return frozenset(t for t in re.findall(r"[a-z0-9]+", s) if t not in _SDROP)


def school_point(name, feats, points):
    """An SFUSD list's school name to its point among destinations.json's schools of one level: the one whose name's
    words hold all of this name's (less level words and initials), an exact word match preferred; exits on none or
    several."""
    if name in SCHOOL_ALIAS:
        name = SCHOOL_ALIAS[name]
    a = _school_tokens(name)
    c = [f for f in range(len(feats)) if a <= _school_tokens(feats[f]["name"])]
    if len(c) > 1:
        c = [f for f in c if _school_tokens(feats[f]["name"]) == a] or c
    if len(c) != 1:
        sys.exit("CHECK FAILED: %s matches %d schools in destinations.json" % (name, len(c)))
    x, y, _f = next(p for p in points if p[2] == c[0])
    return [feats[c[0]]["name"], round(x, 5), round(y, 5)]


SFUSD_PUBLIC = {"elementary": "TK-5", "middle": "6-8"}   # the SFUSD dashboard's grade spans (SFUSD_SCHOOLS)
_DT = {}


def dest_types():
    """destinations.json's types, with elementary and middle cut to SFUSD's own schools (coordinator, 2026-12-02: the
    Safe Routes tallies count SFUSD students, and the page says "the nearest public middle school"): a point is kept
    when its school is in the SFUSD dashboard's TK-5 (elementary) or 6-8 (middle) list, matched as school_point()
    matches names. Private schools and charters drop out. The dashboard's early-education sites (EES), County
    Satellite Schools and Civic Center Secondary have no point and are left out. Every reader takes its points from
    here, so a point index means the same place in every output."""
    if _DT:
        return _DT["t"]
    import csv
    t = read(DESTS)["types"]
    rows = list(csv.DictReader(open(SFUSD_SCHOOLS)))
    alias = dict(SCHOOL_ALIAS, **{"Wo (Yick) ES": "Yick Wo"})
    for lvl, span in SFUSD_PUBLIC.items():
        feats, keep = t[lvl]["features"], set()
        for r in rows:
            if r["grade_span"] != span:
                continue
            a = _school_tokens(alias.get(r["school"], r["school"]))
            c = [f for f in range(len(feats)) if a <= _school_tokens(feats[f]["name"])]
            if len(c) > 1:
                c = [f for f in c if _school_tokens(feats[f]["name"]) == a] or c
            if len(c) == 1:
                keep.add(c[0])
        want = {"elementary": 72, "middle": 21}[lvl]   # SFUSD's K-5s with a site; its 13 middle schools and 8 K-8s
        if len(keep) != want:
            sys.exit("CHECK FAILED: %d SFUSD %s schools matched in destinations.json, expected %d" % (len(keep), lvl, want))
        t[lvl] = dict(t[lvl], points=[p for p in t[lvl]["points"] if p[2] in keep])
    _DT["t"] = t
    return t


def assigned_schools():
    """out/convenience-map/assigned-schools.json: each populated block's attendance-area elementary school (the area
    its point falls in) and that school's feeder middle school(s), as indexes into one school list with points."""
    import csv
    import shapely
    from shapely.geometry import shape
    from shapely.prepared import prep
    sys.path.insert(0, str(ROOT / "lib"))
    import sfdata
    aa = sfdata.fetch(AA_ID, floor=50).rows
    if len(aa) != 58:   # SFUSD's count of attendance areas (research/sources/sfusd-assignment.md)
        sys.exit("CHECK FAILED: %s has %d attendance areas, SFUSD publishes 58" % (AA_ID, len(aa)))
    feed = list(csv.DictReader(line for line in open(FEEDERS) if not line.startswith("#")))
    msf = {}
    for r in feed:
        msf.setdefault(r["es_name"], []).append(r["msf_name"])
    if len(feed) != 78 or len({r["msf_name"] for r in feed if r["msf_name"].endswith(" MS")}) != 13:
        sys.exit("CHECK FAILED: the feeder table should hold 78 rows and SFUSD's 13 middle schools")
    D = dest_types()
    sch, idx = [], {}

    def add(name, lvl):
        k = (lvl, name)
        if k not in idx:
            idx[k] = len(sch)
            sch.append(school_point(name, D[lvl]["features"], D[lvl]["points"]) + [lvl])
        return idx[k]
    areas = []
    for r in sorted(aa, key=lambda r: r["synergy_na"]):
        es = r["synergy_na"]
        fn = AA_TO_FEEDER.get(es, es)
        if fn not in msf:
            sys.exit("CHECK FAILED: attendance-area school %s has no middle school feeder" % es)
        g = r["the_geom"]
        areas.append((prep(shape(g if isinstance(g, dict) else json.loads(g))), add(es, "elementary"),
                      [add(m, "middle") for m in msf[fn]], es))
    RT = paths.load("residents-travel.py", "residents_travel")
    recs = [r for r in RT.read(RT.BLOCKS)["records"] if r["pop"]]
    es_of, ms_of, miss = [], [], 0
    for r in recs:
        pt = shapely.Point(r["lon"], r["lat"])
        hit = next((a for a in areas if a[0].covers(pt)), None)
        if hit is None:
            miss += 1
            es_of.append(None)
            ms_of.append([])
            continue
        es_of.append(hit[1])
        ms_of.append([[m, round(1.0 / len(hit[2]), 3)] for m in hit[2]])
    pop_miss = sum(r["pop"] for r, e in zip(recs, es_of) if e is None)
    return {"schools": sch, "geoid": [r["geoid"] for r in recs], "es": es_of, "ms": ms_of,
            "blocks_outside": miss, "pop_outside": pop_miss,
            "source": "DataSF %s (SFUSD School Attendance Areas 2024-2025); SFUSD Enrollment Center middle school "
                      "feeders, enrollinschool.org/msf, read 2026-12-02" % AA_ID}


def assigned_minutes(a):
    """out/convenience-map/assigned.json: minutes from every block to its assigned schools (assigned-schools.json) by
    walk, walk_c, bike, bike_c and each of TIERS (one search per school, as high_minutes()), car moving minutes,
    and Muni: R5's Muni-or-walk matrix from the block's frontage points (transit()'s), kept where it beats R5's own
    walk from any of them (rides()), else none (the trip is a walk, which walk_c already times; transit_only()'s riding itinerary
    isn't fetched for these, so a Muni-only figure here can read low where walking ties it)."""
    import concurrent.futures
    import multiprocessing
    import numpy as np
    sys.path.insert(0, str(ROOT / "lib"))
    import comfort
    RT = paths.load("residents-travel.py", "residents_travel")
    S = RT.read(RT.STREETS)
    cnet = load_cnet(comfort)
    T = trip_set(RT, S, cnet)
    A = read(ASSIGNED_SCHOOLS)
    sch = A["schools"]
    homes, recs = T["homes"], T["recs"]
    if [r["geoid"] for r in recs] != A["geoid"]:
        sys.exit("CHECK FAILED: assigned-schools.json lists other blocks")
    t0 = time.time()
    nets = comfort_nets(RT, S, cnet)
    srcs = {m: point_srcs(T, [(x, y) for _n, x, y, _l in sch], m) for m in ("walk", "bike")}
    vc = run_variants(nets, homes, srcs, a.workers)
    alias = {"walk": "walk", "walk_c": "walk_t%d" % COMFORT_PCT, "bike": "bike", "bike_c": "bike_t%d" % COMFORT_PCT}
    cols = {name: vc[v] for name, v in alias.items()}
    print("  walk and bike done (%.0fs)" % (time.time() - t0), flush=True)
    BA = scenario_base("assigned.json")   # a fast scenario run: the car is the period's own run's (SCENARIO)
    if BA is not None:
        if BA["geoid"] != A["geoid"] or BA["schools"] != sch:
            sys.exit("CHECK FAILED: the period's assigned.json lists other blocks or schools")
    else:
        FM = paths.load("full-map.py", "full_map")
        FM.SIM = paths.load("school-sim.py", "school_sim")
        D = car_graph(FM)
        bxy = np.array([FM.xy(r["lon"], r["lat"]) for r in recs])
        cols["car_moving"] = [FM.car_times(D, bxy, np.array([FM.xy(x, y)]), car_moving_min) for _n, x, y, _l in sch]
    print("  car done (%.0fs)" % (time.time() - t0), flush=True)
    # Muni or walk, R5's matrix from every block's frontage points to every assigned school
    org = read(ORIGINS)
    if [g for g, _ps in org["blocks"]] != A["geoid"]:
        sys.exit("CHECK FAILED: transit-origins.json lists other blocks")
    coords, ob = [], []
    for bi, (_g, ps) in enumerate(org["blocks"]):
        for lon, lat in ps:
            coords.append((lon, lat))
            ob.append(bi)
    day = dt.date.fromisoformat(read(STOPS)["feed"]["serviceDate"])
    depart = dt.datetime.combine(day, dt.time(*DEPART_HHMM))
    dcoords = [(x, y) for _n, x, y, _l in sch]
    tm = np.full((len(recs), len(sch)), np.inf)
    tasks = matrix_tasks(coords, a.chunk)
    # the matrix doesn't depend on comfort, so a comfort rerun reads it back while its inputs are the same
    cache, mkey = OUT / "assigned-matrix.pkl", matrix_key(a, depart, coords, dcoords)
    c = load_pickle(cache)
    if isinstance(c, dict) and c.get("key") == mkey:
        tm, tasks = c["tm"], []
        print("  matrix from %s" % cache.name, flush=True)
    # R5's own walk, the fastest from any of the block's frontage points, so a matrix minute counts as Muni only where
    # it beats every walk (rides())
    wcache = OUT / "assigned-walk.pkl"
    wm = np.full((len(recs), len(sch)), np.inf)
    c = load_pickle(wcache) if wcache.exists() else None
    wtasks = matrix_tasks(coords, a.chunk)
    if isinstance(c, dict) and c.get("key") == mkey:
        wm, wtasks = c["wm"], []
    with concurrent.futures.ProcessPoolExecutor(a.workers, mp_context=multiprocessing.get_context("spawn"),
                                                initializer=_init, initargs=(a.osm, feeds(a), dcoords, depart, coords)) as pool:
        inputs = router_inputs(pool, a)
        futs = {pool.submit(_chunk, t): tm for t in tasks}
        futs.update({pool.submit(_chunk, t, True): wm for t in wtasks})
        for done, f in enumerate(concurrent.futures.as_completed(futs), 1):
            _ids, res = f.result()
            M = futs[f]
            for fr, to, tt in res:
                b = ob[int(fr)]
                M[b, int(to)] = min(M[b, int(to)], tt)
            if done % 50 == 0:
                print("  matrix chunk %d of %d (%.0fs)" % (done, len(futs), time.time() - t0), flush=True)
    if tasks:
        dump_pickle(cache, {"key": mkey, "tm": tm})
    if wtasks:
        dump_pickle(wcache, {"key": mkey, "wm": wm})
    def trip(i, j, base=None):   # base: the period's own run's trip, for its car (a fast scenario run)
        wk = cols["walk"][j][i]
        t = tm[i, j]
        mu = t if rides(float(t), float(wm[i, j])) else np.inf
        return {"transit": r1(mu), "walk": r1(wk), "walk_c": r1(cols["walk_c"][j][i]), "bike": r1(cols["bike"][j][i]),
                "bike_c": r1(cols["bike_c"][j][i]),
                "car_moving": base["car_moving"] if BA is not None else r1(cols["car_moving"][j][i]),
                "tiers": dict({m: [r1(float(vc["%s_t%d" % (m, r)][j][i])) for r in TIERS] for m in ("walk", "bike")},
                              **{CF % m: band_levels(vc, m, j, i) for m in ("walk", "bike")})}
    out = {"schools": sch, "geoid": A["geoid"], "bike_c_rule": BIKE_C_RULE,
           "es": [None if e is None else trip(i, e, BA and BA["es"][i]) for i, e in enumerate(A["es"])],
           "ms": [[[w, trip(i, m, BA and BA["ms"][i][q][1])] for q, (m, w) in enumerate(ms)] for i, ms in enumerate(A["ms"])]}
    out["car_rule"] = BA["car_rule"] if BA is not None else car_rule(D)
    out["params"] = inputs
    print("  done (%.0fs)" % (time.time() - t0), flush=True)
    return out


def assigned_params():
    return (read(ASSIGNED).get("params") or {}) if ASSIGNED.exists() else {}


def assigned_shares(geoids, pop, blocks, home_end):
    """Residents' expected share (tier_share(), the ratio curve) at cuts COMPETITIVE and 2 with their best comfortable option, to
    the assigned school (assigned.json) and to the nearest (the map's elementary and middle), per level; None when
    assigned.json is absent. The car is the drop-off: its moving minutes plus the home end, as the nearest-school
    kinds (NO_PARKING). Muni to an assigned school has no legs on file, so its walks aren't scored. Both cuts name
    Typical (OPTIONS), so under the curve the "2" block repeats "1.5"; the key is kept for readers of older files."""
    if not ASSIGNED.exists():
        return None
    A = bike_start(read(ASSIGNED))
    if A["geoid"] != geoids:
        sys.exit("CHECK FAILED: assigned.json lists other blocks")
    MS = ("best", "transit", "walk_c", "bike_c")

    def shares(tl, car, lvl, c):
        out = {m: tier_share(m, tl[m], car, lvl, c) for m in MS if m != "best"}
        out["best"] = best_share({m: tl[m] for m in MS if m != "best"}, car, lvl, c)
        return out
    out = {}
    for lvl, key in (("elementary", "es"), ("middle", "ms")):
        cuts = {run: {c: {m: 0.0 for m in MS} for c in (COMPETITIVE, 2.0)} for run in ("assigned", "nearest")}
        na = nn = 0.0
        for bi, p in enumerate(pop):
            trips = ([[1.0, A["es"][bi]]] if A["es"][bi] else []) if key == "es" else A["ms"][bi]
            if trips:
                na += p
                for w, x in trips:
                    car = None if x["car_moving"] is None else x["car_moving"] + home_end(bi, lvl)
                    tl = {"transit": transit_tiers(x["transit"], None),
                          "walk_c": with_any(x["walk"], x["tiers"]["walk"], x["tiers"][CF % "walk"]),
                          "bike_c": with_any(x["bike"], x["tiers"]["bike"], x["tiers"][CF % "bike"])}
                    for c in cuts["assigned"]:
                        for m, v in shares(tl, car, lvl, c).items():
                            cuts["assigned"][c][m] += p * w * v
            y = blocks[bi][lvl]
            if y is not None and y["car"]:
                nn += p
                for c in cuts["nearest"]:
                    for m, v in shares(y["_t"], y["car"], lvl, c).items():
                        cuts["nearest"][c][m] += p * v
        out[lvl] = {run: {str(c): {m: round(v / (na if run == "assigned" else nn), 3) for m, v in d.items()}
                          for c, d in cuts[run].items()} for run in cuts}
        out[lvl]["residents"] = {"assigned": int(na), "nearest": int(nn)}
    return out


_NW = {}


def _nth_job(job):
    """One place point's minutes from every block by one walk or bike variant (a worker of nth_minutes)."""
    import numpy as np
    name, src = job
    W = _NW
    mode, r = W["variants"][name]
    h, hg = W["homes"][mode]
    m, lv = tier_home_minutes(W["nets"][mode], mode, r, src, h, hg, levels=True)
    return m.astype(np.float32), lv.astype(np.int16)


def _nth_car_job(xy):
    """One place point's car moving minutes from every block (a worker of nth_minutes, forked after the drive graph is
    built), with the undirected-fallback count its search appended to D["fallback"], so the parent can keep the same
    list in the same order a serial run makes (car_rule())."""
    import numpy as np
    W = _NW
    D = W["D"]
    n0 = len(D.get("fallback", []))
    m = W["FM"].car_times(D, W["bxy"], np.array([xy]), car_moving_min).astype(np.float32)
    fb = D.get("fallback", [])[n0:]
    del D.get("fallback", [])[n0:]
    return m, fb


def nth_minutes(a):
    """out/convenience-map/nth.json: for each NTH kind, every block's minutes to its NTH[k]-th nearest place by walk,
    walk_c, bike, bike_c (one search per place point, as high_minutes() does per school; bike_c by bike_c_search()) and
    car moving minutes, each mode ranking the places by its own minutes; places at one spot (place_groups) count once.
    "d" gives, per mode and block, the place's index in extra-places.json's list for the kind. Muni is
    transit_only()'s."""
    import concurrent.futures
    import multiprocessing
    import numpy as np
    sys.path.insert(0, str(ROOT / "lib"))
    import comfort
    RT = paths.load("residents-travel.py", "residents_travel")
    S = RT.read(RT.STREETS)
    cnet = load_cnet(comfort)
    T = trip_set(RT, S, cnet)
    recs = T["recs"]
    nets = comfort_nets(RT, S, cnet)
    variants = {n: (m, r) for n, m, r in variant_names()}
    _NW.update({"nets": nets, "variants": variants, "homes": T["homes"]})
    BN = scenario_base("nth.json")   # a fast scenario run: the car is the period's own run's (SCENARIO)
    if BN is not None:
        if BN["geoid"] != [r["geoid"] for r in recs] or BN["n"] != NTH:
            sys.exit("CHECK FAILED: the period's nth.json lists other blocks or another NTH")
    else:
        FM = paths.load("full-map.py", "full_map")
        FM.SIM = paths.load("school-sim.py", "school_sim")
        D = car_graph(FM)
        bxy = np.array([FM.xy(r["lon"], r["lat"]) for r in recs])
        _NW.update({"D": D, "FM": FM, "bxy": bxy})   # before the pool forks: _nth_car_job reads them
    out = {"geoid": [r["geoid"] for r in recs], "n": NTH, "kinds": {}, "bike_c_rule": BIKE_C_RULE, "tiers": TIERS}
    t0 = time.time()
    pool = concurrent.futures.ProcessPoolExecutor(a.workers, mp_context=multiprocessing.get_context("fork"))
    for k in NTH:
        xp = extra_pts(k)
        grp = place_groups([(x, y) for x, y, _n in xp])
        reps = sorted({g: j for j, g in reversed(list(enumerate(grp)))}.items())   # each spot's first point
        rj = [j for _g, j in reps]
        n = NTH[k]
        rec = {"spots": len(rj), "d": {}}

        lev = {}   # each walk and bike variant's route level at the place it ranks NTH-th

        def rank(m, A, LV=None):   # each mode ranks the places by its own minutes; a variant's matrix is dropped once ranked
            order = np.argsort(A, axis=0)
            pick = order[n - 1] if len(rj) >= n else np.zeros(len(recs), dtype=int)
            val = A[pick, np.arange(len(recs))]
            ok = np.isfinite(val) & (len(rj) >= n)
            rec[m] = [r1(float(v)) if o else None for v, o in zip(val, ok)]
            rec["d"][m] = [int(rj[p]) if o else None for p, o in zip(pick, ok)]
            if LV is not None:
                lv = LV[pick, np.arange(len(recs))]
                lev[m] = [int(x) if v is not None else None for x, v in zip(lv, rec[m])]
        for name, (mode, _r) in variants.items():
            jobs = [(name, src) for src in point_srcs(T, [(xp[j][0], xp[j][1]) for j in rj], mode)]
            futs = [pool.submit(_nth_job, jb) if jb[1] else None for jb in jobs]
            got = [f.result() if f is not None else (np.full(len(recs), np.inf, dtype=np.float32),
                                                     np.full(len(recs), NO_LIMIT_LEVEL, dtype=np.int16)) for f in futs]
            A = np.array([g[0] for g in got])
            rank(name, A, np.array([g[1] for g in got]))
        print("  %s walk and bike done (%.0fs)" % (k, time.time() - t0), flush=True)
        if BN is not None:
            for m in ("car_moving", "car_term"):
                rec[m], rec["d"][m] = BN["kinds"][k][m], BN["kinds"][k]["d"][m]
        else:
            # one search per place point, spread over the pool (each worker forked with D, FM and bxy in _NW); the
            # fallback counts come back in the place order a serial loop appends them in
            car = []
            for m, fb in pool.map(_nth_car_job, [FM.xy(xp[j][0], xp[j][1]) for j in rj], chunksize=4):
                car.append(m)
                D.setdefault("fallback", []).extend(fb)
            car = np.array(car, dtype=np.float32)
            rank("car_moving", car)
            # moving + the place's zone TERMINAL, ranked on that sum (none for a NO_PARKING kind)
            tj = [0.0] * len(rj) if k in NO_PARKING else terminal_at([(xp[j][0], xp[j][1]) for j in rj])
            rank("car_term", car + np.array(tj, dtype=np.float32)[:, None])
        # the comfortable route is the COMFORT_PCT tier's; every tier's minutes are kept for the share (build())
        for m in ("walk", "bike"):
            rec[m + "_c"], rec["d"][m + "_c"] = rec["%s_t%d" % (m, COMFORT_PCT)], rec["d"]["%s_t%d" % (m, COMFORT_PCT)]
        rec["tiers"] = {m: [[rec["%s_t%d" % (m, r)][i] for r in TIERS] for i in range(len(recs))] for m in ("walk", "bike")}
        for m in ("walk", "bike"):   # each band's route level, any street first (CF)
            vs = [m] + ["%s_t%d" % (m, r) for r in TIERS]
            rec["tiers"][CF % m] = [[lev[v][i] for v in vs] for i in range(len(recs))]
        for m in ("walk", "bike"):
            for r in TIERS:
                del rec["%s_t%d" % (m, r)], rec["d"]["%s_t%d" % (m, r)]
        out["kinds"][k] = rec
        print("  %s done (%.0fs)" % (k, time.time() - t0), flush=True)
    pool.shutdown()
    out["car_rule"] = BN["car_rule"] if BN is not None else car_rule(D)
    return out


# Major grocery stores: the big-name supermarkets among destinations.json's grocery features, by name (Bryan,
# 2026-12-02: "separate access to a major grocery store (no parking time) vs any grocery store").
# Its parking time was put back on 2026-12-03 (NO_PARKING). Full-line supermarkets only: Bi-Rite and Nijiya, small
# specialty markets, came off on 2026-12-07 (Bryan: "How does Bi-Rite count as a Major grocery store?").
MAJOR_GROCERY = {"Safeway", "Trader Joe's", "Whole Foods Market", "Grocery Outlet", "Gus's Community Market",
                 "Gus's Market", "Mollie Stone's", "Foods Co", "Lucky", "Rainbow Grocery Coop",
                 "Smart & Final", "Andronico's", "Andronico's Community Market", "H Mart",
                 "T&T Supermarket"}


EXTRA = [("major", "Major grocery store"), ("park15", "Parks over 15 acres"), ("park50", "Parks over 50 acres"),
         ("ggp", "Golden Gate Park"), ("pharmacy", "Pharmacy"), ("clinic", "Doctor or clinic"),
         ("bart", "BART station"), ("caltrain", "Caltrain station"), ("post", "Post office"),
         ("laundry", "Laundromat"), ("hardware", "Hardware store"), ("restaurant", "Restaurant"), ("pizza", "Pizza"),
         ("coffee", "Coffee shop"), ("middle", "Middle school")]
# Trip types timed to the third-nearest place, not the nearest (Bryan, 2026-12-02, on doctors and big supermarkets:
# people don't always go to the closest one). The dual measure of Conveyal and the TransitCenter Equity Dashboard:
# research/notes/convenience-map-2026-12/2026-12-02-destination-choice-prior-work.md.
# Food too (Bryan, 2026-12-02, approving the third-nearest rule for Restaurant, Pizza and Coffee shop): people choose
# among them by taste and price.
NTH = {"clinic": 3, "restaurant": 3, "pizza": 3, "coffee": 3}   # supermarkets by the nearest store (Bryan, 2026-12-07)
NTH_FILE = OUT / "nth.json"
PARK_ACRES = {"park15": 15, "park50": 50}   # more than this many acres, by Rec and Park's own figure
# A clinic tag that marks a specialist: healthcare:speciality values other than these are left out.
PRIMARY_CARE = {"general", "family", "family_medicine", "general_practice", "general_practitioner", "primary_care",
                "primary", "internal", "internal_medicine", "community", "paediatrics", "pediatrics"}
EXTRA_PLACES = OUT / "extra-places.json"
PARK_KINDS = {"major_park", "park15", "park50", "ggp"}
GGP_EDGE_M = 25   # a Golden Gate Park point counts as an edge point within this many metres of the park's outer boundary   # sampled along park edges: many points per park
OUTSIDE_SF = {"Daly City"}   # BART's Daly City station is over the county line


def extra_places(osm):
    """out/convenience-map/extra-places.json: the points of the trip types the Daily Trips map lacks, each
    [lon, lat, name]. Major grocery: MAJOR_GROCERY among destinations.json's grocery points. The rest from the same
    OpenStreetMap extract R5 uses (osmium tags-filter, a way or area at its centroid): pharmacy, amenity=pharmacy or
    healthcare=pharmacy; doctor or clinic, amenity=doctors|clinic or healthcare=doctor|clinic (hospitals, and clinics
    tagged dialysis, counselling or alternative, left out); BART and Caltrain, railway=station run by BART or by the
    Peninsula Corridor Joint Powers Board, SF's stations (Bayshore, at the county line, kept: it is SF's southern
    Caltrain stop)."""
    import shapely
    from shapely.geometry import shape
    tmp = OUT / "poi.osm.pbf"
    seq = OUT / "poi.geojsonseq"
    subprocess.run(["osmium", "tags-filter", "-O", osm, "nwr/amenity=pharmacy,doctors,clinic,post_office,cafe,restaurant,fast_food",
                    "nwr/healthcare=pharmacy,doctor,clinic", "nwr/railway=station", "nwr/shop=laundry,hardware,doityourself,coffee",
                    "-o", str(tmp)], check=True)
    subprocess.run(["osmium", "export", "-O", str(tmp), "-f", "geojsonseq", "-o", str(seq)], check=True)
    out = {k: [] for k, _l in EXTRA}
    out["major"] = [[round(x, 5), round(y, 5), n] for _j, x, y, n in major_points(names=True)]
    # middle school: destinations.json's middle schools, the same SFUSD list (lib/school-travel-time.py load_schools,
    # private schools left out) the Daily Trips map's elementary and high schools come from, nearest one
    mid = dest_types()["middle"]
    out["middle"] = [[round(x, 5), round(y, 5), mid["features"][f]["name"]] for x, y, f in mid["points"]]
    out.update(park_places())
    seen = set()
    for line in open(seq, encoding="utf-8"):
        f = json.loads(line.strip().lstrip("\x1e"))
        pr = f["properties"]
        c = shape(f["geometry"]).centroid if f["geometry"]["type"] != "Point" else shapely.Point(f["geometry"]["coordinates"])
        if not (-122.53 <= c.x <= -122.34 and 37.69 <= c.y <= 37.84):
            continue
        name = pr.get("name") or ""
        am, hc, op = pr.get("amenity"), pr.get("healthcare"), (pr.get("operator") or "") + " " + (pr.get("network") or "")
        pt = [round(c.x, 5), round(c.y, 5), name]
        if pr.get("railway") == "station":
            k = "bart" if "Bay Area Rapid Transit" in op or "BART" in op else "caltrain" if ("Peninsula Corridor" in op or "Caltrain" in op) else None
            if k is None or any(o in name for o in OUTSIDE_SF) or (k, name) in seen:
                continue
            seen.add((k, name))
            out[k].append(pt)
        elif am == "pharmacy" or hc == "pharmacy":
            out["pharmacy"].append(pt)
        elif am == "post_office" or pr.get("shop") in ("laundry", "hardware", "doityourself", "coffee") or am in ("cafe", "restaurant", "fast_food"):
            for k in errand_kinds(pr):   # a pizza restaurant is both a restaurant and a pizza place
                out[k].append(pt)
        elif (am in ("doctors", "clinic") or hc in ("doctor", "clinic")) and hc not in ("dialysis", "counselling", "alternative"):
            out.setdefault("_clinic_all", []).append(pt)
            spec = {v.strip() for v in (pr.get("healthcare:speciality") or "").split(";") if v.strip()}
            if hc == "dentist" or am == "dentist" or (spec and not spec <= PRIMARY_CARE):
                continue   # primary care only: no dentists, no specialists
            out["clinic"].append(pt)
    out["post"] = dedupe_named(out["post"])   # two points for one counter (Visitacion, Gateway at Embarcadero Center)
    return {k: sorted(v) for k, v in out.items()}


GENERIC = {"post", "office", "station", "united", "states", "us", "usps", "san", "francisco", "-"}


def dedupe_named(pts, feet=1200):
    """One point per counter: OSM maps some twice, as a node and a building, under two names that share a place word
    ("Visitacion Station" and "Visitacion Post Office", 270 ft apart; the two Gateway Station points at Embarcadero
    Center, 1,077 ft). Two points within FEET with one name, or names sharing a word other than GENERIC, count once."""
    words = lambda n: {w for w in n.lower().split() if w not in GENERIC}  # noqa: E731
    keep = []
    for p in sorted(pts):
        if not any((q[2] == p[2] or words(q[2]) & words(p[2])) and math.hypot((q[0] - p[0]) * 288200, (q[1] - p[1]) * 364000) < feet for q in keep):
            keep.append(p)
    return keep


# Errand filters (research/notes/convenience-map-2026-12/2026-12-02-errand-types.md and, against Google Maps,
# 2026-12-02-osm-completeness.md): USPS counters only, self-service laundries less dry cleaners, hardware stores less
# trade and specialist shops, restaurants with fast food, coffee less bubble tea and dessert cafes.
USPS = re.compile(r"post office|\bstation\b|usps", re.I)
# carrier annexes, contract units and general delivery sell nothing at a counter; the rest are private mail and copy
# shops OSM tags post_office (the audit's list)
NOT_COUNTER = re.compile(r"carrier|general delivery|annex|contract|fedex|ups store|\bups\b|postal chase|po plus|postal depot|"
                         r"mail access|mailbox|meest|union post|post & parcel|guatemalteca|pharmacy|walgreens|cvs", re.I)
NOT_COFFEE = re.compile(r"boba|tea\b|teahouse|dessert", re.I)   # bubble tea and dessert counters tagged cafe ("Coffee & Tea" kept)
CLEANER = re.compile(r"clean|tailor|dry", re.I)
LAUNDRY = re.compile(r"laund|wash|coin|suds|bubble", re.I)
TRADE = re.compile(r"plumbing|electric|glass|rental|supply|supplies|building|door|window|security|spy|plastic|floor|"
                   r"fasten|white cap|lumber|shopping center|mi7|gilman|murphy|win long$|tap plastics|tool|steam|wholesale|"
                   r"kitchen|bath|fabricat|equipment|key|great wall", re.I)   # Great Wall Hardware has closed
HW_BRANDS = ("Ace Hardware", "True Value", "Home Hardware", "Lowe's")


def errand_kinds(pr):
    """The errand kinds an OSM feature's tags put it in (post, laundry, hardware, restaurant, pizza, coffee). Post office: amenity=post_office run by USPS
    or named as a USPS post office or station (contract stations included), no carrier annex or general delivery, so
    The UPS Store, FedEx Office and private mailbox shops drop out. Laundromat: shop=laundry not tagged
    self_service=no, and a name that reads as a dry cleaner ("Cleaners", "Tailoring") only when it also reads as a
    laundromat or is tagged self-service. Hardware: shop=hardware or doityourself, a chain hardware brand kept, a trade
    or specialist shop (plumbing, electrical, glass, plastics, tool rental, building or door supply) dropped by name.
    Restaurant: amenity=restaurant or fast_food (the restaurant tag alone held 63% of Google's places, either 91%).
    Pizza: a restaurant or fast_food whose cuisine lists pizza or whose name says pizza. Coffee shop: amenity=cafe or
    shop=coffee, less bubble tea and dessert cafes (cuisine bubble_tea, or the name)."""
    name, am, shop = pr.get("name") or "", pr.get("amenity"), pr.get("shop")
    op = " ".join(pr.get(t) or "" for t in ("operator", "brand"))
    if am == "post_office":
        usps = "United States Postal Service" in op or "USPS" in op or USPS.search(name)
        return ["post"] if usps and not NOT_COUNTER.search(name + " " + op) else []
    if shop == "laundry":
        ss = pr.get("self_service")
        if ss == "no" or (CLEANER.search(name) and not (ss == "yes" or LAUNDRY.search(name))):
            return []
        return ["laundry"]
    if shop in ("hardware", "doityourself"):
        if any(b in op or b in name for b in HW_BRANDS):
            return ["hardware"]
        return [] if (TRADE.search(name) or not name) else ["hardware"]
    cu = [c.strip().lower() for c in (pr.get("cuisine") or "").split(";")]
    pizza = "pizza" in cu or "pizza" in name.lower()
    coffee = (am == "cafe" or shop == "coffee") and "bubble_tea" not in cu and "dessert" not in cu \
        and not (NOT_COFFEE.search(name) and "coffee" not in name.lower())
    return ((["restaurant"] if am in ("restaurant", "fast_food") else []) + (["pizza"] if pizza and am in ("restaurant", "fast_food") else [])
            + (["coffee"] if coffee else []))


def park_places():
    """The park trip types' points, from destinations.json's parks (Rec and Park properties and open CPAD units,
    sampled along their edges): park15 and park50, every park of more than PARK_ACRES acres by its holder's figure,
    less Park Presidio Blvd (property 101, a road median), as the Daily Trips map's major parks leave it out; ggp, Golden Gate Park's points within GGP_EDGE_M of the outer boundary of its seven
    sections merged (DataSF gtr9-ntp6's polygons), so it is timed to its nearest edge, not to inner section lines."""
    import shapely
    from shapely.geometry import shape
    sys.path.insert(0, str(ROOT / "lib"))
    import sfdata
    pk = dest_types()["park"]
    feats = pk["features"]
    out = {}
    for k, ac in PARK_ACRES.items():
        out[k] = [[round(x, 5), round(y, 5), feats[f]["name"]] for x, y, f in pk["points"]
                  if feats[f]["acres"] > ac and feats[f].get("id") != "101"]
    rows = [x for x in sfdata.fetch("gtr9-ntp6", floor=200).rows if (x.get("property_name") or "").startswith("Golden Gate Park - Section")]
    if len(rows) != 7:
        sys.exit("CHECK FAILED: expected Golden Gate Park's 7 sections in gtr9-ntp6, got %d" % len(rows))
    park = shapely.unary_union([shape(x["shape"]).buffer(0.00002) for x in rows]).buffer(-0.00002)
    # Bryan, 2026-12-06: "Panhandle is not Golden Gate Park." Section 1 runs east past Stanyan St into the Panhandle, so
    # the park is cut at Stanyan's centerline and only what lies west of it is Golden Gate Park here; the Panhandle stays
    # in the park and large park kinds above.
    ring = park.intersection(west_of_stanyan()).boundary
    kx = math.cos(math.radians(37.77))
    near = lambda x, y: ring.distance(shapely.Point(x, y)) * 111320 * kx <= GGP_EDGE_M  # noqa: E731
    out["ggp"] = [[round(x, 5), round(y, 5), "Golden Gate Park"] for x, y, f in pk["points"]
                  if feats[f]["name"].startswith("Golden Gate Park - Section") and near(x, y)
                  and not east_of_stanyan(x, y)]   # a point within GGP_EDGE_M of the cut but on the Panhandle side
    return out


STANYAN_LAT = (37.760, 37.780)   # Stanyan St where it bounds the park, Frederick St to Fulton St and a margin


@functools.lru_cache(maxsize=None)
def stanyan_line():
    """[(lon, lat)] along Stanyan St's centerline (streets.json) within STANYAN_LAT, south to north."""
    RT = paths.load("residents-travel.py", "residents_travel")
    S = RT.read(RT.STREETS)
    B, L = S["blocks"], S["lines"]
    d, k, cx, cy, pts = L["d"], 0, 0, 0, []
    for i, n in enumerate(L["n"]):
        run = []
        for _ in range(n):
            cx += d[k]; cy += d[k + 1]; k += 2
            run.append((cx / 1e5, cy / 1e5))
        if B["name"][i] == "STANYAN ST":
            pts += [p for p in run if STANYAN_LAT[0] <= p[1] <= STANYAN_LAT[1]]
    if len(pts) < 4:
        sys.exit("CHECK FAILED: Stanyan St not found in streets.json")
    return sorted(set(pts), key=lambda p: p[1])


def west_of_stanyan():
    """The half of the city west of Stanyan St, as a polygon: Stanyan's centerline, closed far to the west."""
    from shapely.geometry import Polygon
    s = stanyan_line()
    return Polygon(s + [(-122.6, s[-1][1]), (-122.6, s[0][1])])


def east_of_stanyan(lon, lat):
    """True for a point east of Stanyan St's centerline within STANYAN_LAT (the Panhandle's side)."""
    s = stanyan_line()
    if not STANYAN_LAT[0] <= lat <= STANYAN_LAT[1]:
        return False
    for (x0, y0), (x1, y1) in zip(s, s[1:]):
        if y0 <= lat <= y1:
            x = x0 if y1 == y0 else x0 + (x1 - x0) * (lat - y0) / (y1 - y0)
            return lon > x
    return lon > s[0][0]


def context_parks():
    """[[lon, lat, name]] for the few park names kept on the basemap while a route is drawn: each park of more than
    50 acres, at the mean of its edge points, Golden Gate Park's sections as one, less the GGNRA (its units are spread
    over the city and the Presidio, Crissy Field and Fort Mason already name them) and Park Presidio Blvd."""
    pk = dest_types()["park"]
    feats, g = pk["features"], {}
    for x, y, f in pk["points"]:
        ft = feats[f]
        if ft["acres"] <= PARK_ACRES["park50"] or ft.get("id") == "101" or ft["name"].startswith("Golden Gate National"):
            continue
        n = "Golden Gate Park" if ft["name"].startswith("Golden Gate Park") else ft["name"]
        g.setdefault(n, []).append((x, y))
    return [[round(sum(p[0] for p in v) / len(v), 5), round(sum(p[1] for p in v) / len(v), 5), n] for n, v in sorted(g.items())]


def extra_pts(kind):
    return read(EXTRA_PLACES)[kind]


def major_points(names=False):
    """[(grocery point index, lon, lat)] for the MAJOR_GROCERY stores."""
    g = dest_types()["grocery"]
    return [(j, x, y) + ((g["features"][f]["name"],) if names else ()) for j, (x, y, f) in enumerate(g["points"])
            if g["features"][f]["name"] in MAJOR_GROCERY]


def _itins(job):
    """r5py detailed itineraries for [(key, origin lon, lat, dest lon, lat)] over the hour's departures: per key the
    fastest riding trip by door-to-door minutes, timed from each departure minute and taken at the median minute
    (lib/r5_fast.py fastest_trip()), with its legs
    [[mode, route, [lon, lat, ...]], ...]; None where no option rides or a pair's end is off the street network. Any
    other error fails the whole chunk, so route_itins() logs none of it: an empty answer in the log is read back as
    "no trip" by every later run."""
    import geopandas
    import r5py
    import shapely
    from lib import r5_fast
    keys = [j[0] for j in job]
    o = geopandas.GeoDataFrame({"id": keys}, geometry=[shapely.Point(j[1], j[2]) for j in job], crs="EPSG:4326")
    dd = geopandas.GeoDataFrame({"id": keys}, geometry=[shapely.Point(j[3], j[4]) for j in job], crs="EPSG:4326")
    res = {k: None for k in keys}
    # lib/r5_fast.py: the same option, built without the legs of every other one (R5_ORIG=1 for r5py's own, which has
    # no measured waits); with W["adjust"], the option by measured waits and crowding (muni-actual-waits.py)
    planner = r5py.DetailedItineraries if W.get("r5_orig") else r5_fast.median_riding_itineraries
    adj = {} if W.get("r5_orig") or not W.get("adjust") else {"adjust": W["adjust"]}
    walk_max = W.get("legs_walk_max") or W.get("walk_cap")
    if W.get("walk_cap") and not W.get("r5_orig"):
        adj["walk_cap"] = W["walk_cap"]
    r5_fast.META.clear()
    try:
        it = planner(
            W["net"], origins=o, destinations=dd, departure=W["depart"],
            departure_time_window=dt.timedelta(minutes=W.get("legs_window", WINDOW_MIN)),
            transport_modes=[r5py.TransportMode.TRANSIT, r5py.TransportMode.WALK], speed_walking=R5_WALK_KMH,
            max_time=dt.timedelta(minutes=W.get("limit") or LIMIT_MIN), snap_to_network=True, force_all_to_all=False,
            **({"max_time_walking": dt.timedelta(minutes=walk_max)} if walk_max else {}), **adj)
    except r5_fast.Unpaired:   # some pairs have an end off the street network: each alone, so the others are routed
        if len(job) == 1:
            return res
        return {k: v for j in job for k, v in _itins([j]).items()}
    except Exception as e:  # noqa: BLE001  (re-raised; a Java error can't be pickled back to the parent)
        if isinstance(e, ValueError) and "After snapping, no valid" in str(e):   # no origin, or no destination, is routable
            return res
        raise RuntimeError("%s: %s" % (type(e).__name__, str(e)[:300])) from None
    if not len(it):
        return res
    mins = lambda x: 0.0 if x is None or x != x else (x.total_seconds() / 60.0 if hasattr(x, "total_seconds") else float(x))  # noqa: E731
    for (fr, to), g in it.groupby(["from_id", "to_id"]):
        if fr != to:
            continue
        opts = []
        for opt, h in g.groupby("option"):
            modes = [str(m).split(".")[-1] for m in h["transport_mode"]]
            if all(m == "WALK" for m in modes):
                continue
            opts.append((sum(mins(x) for x in h["travel_time"]) + sum(mins(x) for x in h["wait_time"]), opt))
        if not opts:
            continue
        opts.sort()
        tot, pick = opts[len(opts) // 2]
        legs = []
        for _, r in g[g["option"] == pick].sort_values("segment").iterrows():
            geom = r["geometry"]
            if geom is None or geom.is_empty:
                continue
            geom = geom.simplify(0.00004)
            parts = list(geom.geoms) if hasattr(geom, "geoms") else [geom]   # a leg can come back multi-part
            route = r.get("route_id")
            legs.append([str(r["transport_mode"]).split(".")[-1], "" if route is None or route != route else str(route),
                         [round(c, 5) for part in parts for xy in part.coords for c in xy[:2]]])
            if W.get("leg_times"):   # --muni-legs: R5's own clock time, ride and wait per leg, as a check on the GTFS read
                dep = r.get("departure_time")
                legs[-1] += [None if dep is None or dep != dep else dep.strftime("%H:%M"),
                             round(mins(r["travel_time"]), 1), round(mins(r["wait_time"]), 1)]
        res[fr] = dict({"min": round(tot, 1), "legs": legs}, **itin_meta(r5_fast.META.get((fr, to)), adj))
    return res


def itin_meta(m, adj):
    """What an itinerary's record takes from r5_fast.META: fastest_trip()'s minutes ("min", the wait at home in them),
    with --muni-waits what measured waits and crowding add ("cov", "adj"), and "listed", [count, first, last] of the
    departure minutes R5's search listed (the 2026-12-09 Fable review: a single search lists a median 12 of the hour's
    60 minutes, so a trip's minutes come from those)."""
    out = {}
    if m is None:
        return out
    if m.get("sched") is not None:
        out["min"] = round(m["sched"], 1)
    if adj and m.get("cov") is not None:
        # [excess wait, crowding at the multiplier, crowding on MTC's bands, timed arrival] (muni-actual-waits.py):
        # the excess wait over the timed trip, and the timing over the schedule
        tm = m.get("timed", m["sched"])
        out.update(cov=m["cov"], adj=[round(m["ewt"] - tm, 2), round(m["crowd"] - m["ewt"], 2),
                                      round(m["ukdft"] - m["ewt"], 2), round(tm - m["sched"], 2)])
    if m.get("listed"):
        out["listed"] = m["listed"]
    return out


def place_groups(pts):
    """A group number per place point, one per spot (points within about 10 m, rounded to 4 decimals)."""
    g, out = {}, []
    for x, y in pts:
        out.append(g.setdefault((round(x, 4), round(y, 4)), len(g)))
    return out


def transit_only(a):
    """out/convenience-map/transit-only.json: Muni trip minutes that always ride, even where walking is faster (Bryan,
    2026-12-02: "for muni show me the trip time including walking even if walking is better"). R5 can't drop the
    walk-only trip from a travel time matrix (its direct mode must equal its access mode), so: (1) transit()'s
    Muni-or-walk matrix from every block's frontage points to every place point, high school and work corner, keeping
    the fastest frontage point and place; (2) for each block and nearest-place kind, R5's detailed itineraries for
    that pair, the fastest riding trip per departure minute at the median minute ("near": minutes and legs, also the route the page draws);
    (3) for a high school or commute pair, the matrix minutes where they beat R5's own walk for the pair (rides(), a
    Muni trip), else (2)'s itinerary for the pair ("high", "work"). Under --muni-timing matrix, a nearest place's
    minutes are the matrix's by the same rule (riding_minutes())."""
    import concurrent.futures
    import multiprocessing
    import numpy as np
    RT = paths.load("residents-travel.py", "residents_travel")
    S = RT.read(RT.STREETS)
    pts = RT.node_xy(S)
    day = dt.date.fromisoformat(read(STOPS)["feed"]["serviceDate"])
    depart = dt.datetime.combine(day, dt.time(*DEPART_HHMM))
    dests = dest_types()
    org = read(ORIGINS)
    HS, HM, R = read(HIGH_SCHOOLS), read(HIGH), read(ROUTES)
    sch = HS["schools"]
    near = [k for k in PLACES if k != "high"] + [k for k, _l in EXTRA]
    only = [k for k in (a.kinds or "").split(",") if k]
    if only:   # just these nearest-place kinds, merged into the transit-only.json already there; no schools, no work
        near = [k for k in near if k in only]
        sch = []
    kpts = {k: [(x, y) for x, y, _f in dests[k]["points"]] if k in PLACES else [(x, y) for x, y, _n in extra_pts(k)] for k in near}
    nblocks = len(org["blocks"])
    coords, ob = [], []
    for bi, (_g, ps) in enumerate(org["blocks"]):
        for lon, lat in ps:
            coords.append((lon, lat))
            ob.append(bi)
    nbp = len(coords)
    C = read(COMMUTES)
    hn, wn, pairs = C["home"], C["work"], C["pairs"]
    if only:
        pairs = [[] for _ in pairs]
    origins = sorted({hn[o] for o in range(len(hn)) if hn[o] is not None and pairs[o]})
    for c in origins:
        coords.append(pts[c])
    NK = len(near) + len(sch)    # owners: each nearest-place kind, then each school
    dcoords, owner, dj = [], [], []
    for ki, k in enumerate(near):
        for j, xy in enumerate(kpts[k]):
            dcoords.append(xy); owner.append(ki); dj.append(j)
    for j, (_n, x, y) in enumerate(sch):
        dcoords.append((x, y)); owner.append(len(near) + j); dj.append(j)
    wset = sorted({wn[w] for o in range(len(hn)) if hn[o] is not None for w, _n, _f in pairs[o] if wn[w] is not None})
    wpos = {c: len(dcoords) + i for i, c in enumerate(wset)}
    for c in wset:
        dcoords.append(pts[c]); owner.append(-1); dj.append(-1)
    owner, dj = np.array(owner), np.array(dj)
    best = np.full((nbp, NK), np.inf)
    arg = np.full((nbp, NK), -1, dtype=np.int64)
    pair_min = {}
    # a third-nearest kind (NTH) keeps every place point's minutes from every frontage point, to rank them
    nthk = {ki: k for ki, k in enumerate(near) if k in NTH}
    nthm = {k: np.full((nbp, len(kpts[k])), np.inf, dtype=np.float32) for k in nthk.values()}
    t0 = time.time()
    tasks = matrix_tasks(coords, a.chunk)
    pool = concurrent.futures.ProcessPoolExecutor(a.workers, mp_context=multiprocessing.get_context("spawn"),
                                                  initializer=_init, initargs=(a.osm, feeds(a), dcoords, depart, coords, a.crowd_mult, a.walk_cap))
    inputs = router_inputs(pool, a)
    tag = ("-" + "-".join(near)) if only else ""
    cache = OUT / ("transit-only-matrix%s.pkl" % tag)   # the matrix, so a failed itinerary step can rerun without it
    extra = [near, len(sch), NTH, [int(x) for x in owner], [int(x) for x in dj]] + ([{"walk_cap": a.walk_cap}] if a.walk_cap else [])
    mkey = matrix_key(a, depart, coords, dcoords, extra)
    if cache.exists():
        c = load_pickle(cache)
        if isinstance(c, dict) and c.get("key") == mkey:
            best, arg, pair_min, nthm = c["matrix"]
            tasks = []
        else:
            print("  %s is for other inputs; routing the matrix again" % cache.name, flush=True)
    for done, f in enumerate(concurrent.futures.as_completed([pool.submit(_chunk, t) for t in tasks]), 1):
        _ids, res = f.result()
        if len(res):
            fr, to, tt = res[:, 0].astype(int), res[:, 1].astype(int), res[:, 2]
            blk = (fr < nbp) & (owner[to] >= 0)
            fb, kb, tb, db = fr[blk], owner[to[blk]], tt[blk], to[blk]
            key = fb * NK + kb
            order = np.lexsort((tb, key))
            ks = key[order]
            first = order[np.r_[True, ks[1:] != ks[:-1]]] if len(ks) else order
            best[fb[first], kb[first]] = tb[first]
            arg[fb[first], kb[first]] = dj[db[first]]
            for ki, k in nthk.items():
                sel = blk & (owner[to] == ki)
                np.minimum.at(nthm[k], (fr[sel], dj[to[sel]]), tt[sel].astype(np.float32))
            wk = (fr >= nbp) & (owner[to] < 0)
            for o, d, m in zip(fr[wk], to[wk], tt[wk]):
                pair_min[(int(o), int(d))] = float(m)
        if done % 25 == 0:
            print("  matrix chunk %d of %d (%.0fs)" % (done, len(tasks), time.time() - t0), flush=True)
    if tasks:
        dump_pickle(cache, {"key": mkey, "near": near, "schools": [(x, y) for _n, x, y in sch], "coords": coords,
                            "dcoords": dcoords, "extra": extra, "matrix": (best, arg, pair_min, nthm)})
    bmin = np.full((nblocks, NK), np.inf)
    bpt = np.full((nblocks, NK), -1, dtype=np.int64)
    for p in range(nbp):
        b = ob[p]
        better = best[p] < bmin[b]
        bmin[b, better] = best[p, better]
        bpt[b, better] = p
    jobs = []
    # a third-nearest kind: per block, the frontage point and place of its NTH[k]-th nearest place by the matrix,
    # counting places at one spot (several doctors in a building) once
    nth_pick = {}
    for k in nthk.values():
        grp = place_groups(kpts[k])
        G = max(grp) + 1
        bm = np.full((nblocks, G), np.inf, dtype=np.float32)
        bo = np.full((nblocks, G), -1, dtype=np.int64)
        bj = np.full((nblocks, G), -1, dtype=np.int64)
        M = nthm[k]
        for p in range(nbp):
            b = ob[p]
            for j in np.nonzero(np.isfinite(M[p]))[0]:
                g = grp[j]
                if M[p, j] < bm[b, g]:
                    bm[b, g], bo[b, g], bj[b, g] = M[p, j], p, j
        n = NTH[k]
        for b in range(nblocks):
            order = np.argsort(bm[b])
            if len(order) >= n and np.isfinite(bm[b, order[n - 1]]):
                g = order[n - 1]
                nth_pick[(b, k)] = (int(bo[b, g]), int(bj[b, g]))
    # R5's own walk for each pair the matrix timed, so a matrix minute counts as Muni only where it beats it (rides())
    didx = {(int(o), int(j)): i for i, (o, j) in enumerate(zip(owner, dj)) if o >= 0}
    hz = {} if only else HS["zips"]
    orow = {c: nbp + i for i, c in enumerate(origins)}
    trips = [(o, w) for o in range(len(hn)) if hn[o] is not None and hn[o] in orow
             for w, _n, _f in pairs[o] if wn[w] is not None]
    want = {}   # (origin index, destination index) -> what it times: ("n", b, k), ("h", b, j) or ("w", trip)
    for b in range(nblocks):
        for ki, k in enumerate(near):
            if k in NTH:
                if (b, k) in nth_pick:
                    p, j = nth_pick[(b, k)]
                    want.setdefault((p, didx[(ki, j)]), []).append(("n", b, k))
            elif bpt[b, ki] >= 0:
                want.setdefault((int(bpt[b, ki]), didx[(ki, int(arg[bpt[b, ki], ki]))]), []).append(("n", b, k))
        for j, _n in hz.get(HS["block_zip"][b] or "", []):
            if bpt[b, len(near) + j] >= 0:
                want.setdefault((int(bpt[b, len(near) + j]), didx[(len(near) + j, j)]), []).append(("h", b, j))
    for t_i, (o, w) in enumerate(trips):
        if hn[o] != wn[w]:
            want.setdefault((orow[hn[o]], wpos[wn[w]]), []).append(("w", t_i))
    r5w = {}   # what -> R5's walk minutes (absent: no walk within LIMIT_MIN)
    wcache = OUT / ("transit-only-walk%s.pkl" % tag)
    wkey = [mkey, sorted(want)]
    c = load_pickle(wcache) if wcache.exists() else None
    if isinstance(c, dict) and c.get("key") == wkey:
        r5w = c["walk"]
    else:
        ND = len(dcoords)
        need = np.array(sorted(o * ND + d for o, d in want), dtype=np.int64)
        for done, f in enumerate(concurrent.futures.as_completed(
                [pool.submit(_chunk, t, True) for t in matrix_tasks(coords, a.chunk)]), 1):
            _ids, res = f.result()
            if len(res):
                fr, to, tt = res[:, 0].astype(np.int64), res[:, 1].astype(np.int64), res[:, 2]
                sel = np.isin(fr * ND + to, need)
                for o, d, m in zip(fr[sel], to[sel], tt[sel]):
                    for what in want[(int(o), int(d))]:
                        r5w[what] = float(m)
            if done % 100 == 0:
                print("  walk chunk %d (%.0fs)" % (done, time.time() - t0), flush=True)
        dump_pickle(wcache, {"key": wkey, "walk": r5w})
    print("  R5 walks for %d of %d pairs (%.0fs)" % (len(r5w), sum(len(v) for v in want.values()), time.time() - t0), flush=True)
    for b in range(nblocks):
        for ki, k in enumerate(near):
            if k in NTH:
                if (b, k) in nth_pick:
                    p, j = nth_pick[(b, k)]
                    o, d = coords[p], kpts[k][j]
                    jobs.append(("n|%d|%s|%d" % (b, k, j), o[0], o[1], d[0], d[1]))
                continue
            if bpt[b, ki] >= 0:
                o, d = coords[bpt[b, ki]], kpts[k][arg[bpt[b, ki], ki]]
                jobs.append(("n|%d|%s|%d" % (b, k, arg[bpt[b, ki], ki]), o[0], o[1], d[0], d[1]))
    high = [[None] * len(sch) for _ in range(nblocks)]
    for b in range(nblocks):
        for j, _n in hz.get(HS["block_zip"][b] or "", []):
            t = bmin[b, len(near) + j]
            if not np.isfinite(t):
                continue
            if rides(float(t), r5w.get(("h", b, j))):
                high[b][j] = round(float(t), 1)
            else:
                o = coords[bpt[b, len(near) + j]]
                jobs.append(("h|%d|%d" % (b, j), o[0], o[1], sch[j][1], sch[j][2]))
    work = [None] * len(trips)
    for t_i, (o, w) in enumerate(trips):
        if hn[o] == wn[w]:
            continue
        t = pair_min.get((orow[hn[o]], wpos[wn[w]]))
        if t is None:
            continue
        if rides(t, r5w.get(("w", t_i))):
            work[t_i] = round(t, 1)
        else:
            jobs.append(("w|%d" % t_i, pts[hn[o]][0], pts[hn[o]][1], pts[wn[w]][0], pts[wn[w]][1]))
    print("  %d itineraries to find (%.0fs)" % (len(jobs), time.time() - t0), flush=True)
    if getattr(a, "jobs_out", None):   # the pairs, for tools/travel/r5-fast-check.py; no itinerary is routed
        pool.shutdown()
        json.dump({"depart": depart.isoformat(), "jobs": jobs}, open(a.jobs_out, "w"))
        sys.exit("wrote %d pairs to %s" % (len(jobs), a.jobs_out))
    nearo = {k: [None] * nblocks for k in near}

    def matrix_near(b, k, itin_min):
        """--muni-timing matrix: R5's per-minute median from the Muni-or-walk matrix for block b's trip to kind k (the
        third-nearest place's own minutes for an NTH kind) where it rides (riding_minutes()), else the itinerary's."""
        ki = near.index(k)
        if k in NTH:
            p_j = nth_pick.get((b, k))
            m = nthm[k][p_j] if p_j is not None else np.inf
        else:
            m = bmin[b, ki]
        return riding_minutes(float(m), r5w.get(("n", b, k)), itin_min)
    # itineraries found so far, one JSON line per chunk, so a rerun picks up where a failed one stopped
    log = OUT / ("transit-only-itins%s.jsonl" % tag)
    akey = muni_adjust_key(a)
    got = route_itins(pool, jobs, log, itin_key(a, depart, walk_max=a.walk_cap, adjust_key=akey), t0)
    results = [got]
    for r_ in results:
        for key, v in r_.items():
            parts = key.split("|")
            if parts[0] == "n":
                nearo[parts[2]][int(parts[1])] = None if v is None else dict(
                    {"min": v["min"] if a.muni_timing == "itinerary" else matrix_near(int(parts[1]), parts[2], v["min"]),
                     "d": int(parts[3]), "legs": v["legs"]},
                    **{k: v[k] for k in ("adj", "cov") if k in v})
            elif parts[0] == "h":
                high[int(parts[1])][int(parts[2])] = None if v is None else v["min"]
            else:
                work[int(parts[1])] = None if v is None else v["min"]
    pool.shutdown()
    import r5py
    print("  done (%.0fs)" % (time.time() - t0), flush=True)
    if only:   # merge these kinds into the full file
        full = read(OUT / "transit-only.json")
        if full["geoid"] != [g for g, _p in org["blocks"]]:
            sys.exit("CHECK FAILED: transit-only.json lists other blocks")
        if full["params"].get("muni_adjust", {}).get("key") != akey:
            sys.exit("CHECK FAILED: transit-only.json was routed with other waits or crowding; rerun it whole")
        full["near"].update(nearo)
        full.setdefault("params", {})["nth"] = NTH
        return full
    return {"geoid": [g for g, _p in org["blocks"]], "near": nearo, "high": high, "work": work,
            "params": {"engine": "r5py %s (Conveyal R5)" % r5py.__version__, "departure": depart.isoformat(),
                       "window_minutes": WINDOW_MIN, "walk_fpm": WALK_FPM, "max_minutes": LIMIT_MIN,
                       "gtfs_sha256": a.gtfs_sha, **gtfs_read_on(a), "osm_timestamp": a.osm_timestamp,
                       "muni_adjust": muni_adjust_params(a), "muni_timing": a.muni_timing, **rail_params(a), **inputs,
                       **({"walk_cap": a.walk_cap} if a.walk_cap else {})}}


def route_itins(pool, jobs, log, key, t0, step=25):
    """{job key: _itins() result} for jobs [(key, origin lon, lat, destination lon, lat)]: the ones in the log (itin_log(),
    the same inputs) read back, each other distinct pair routed once (same_pairs()) and logged a chunk at a time. The
    log names each job by its key and its two points, so a job whose key now means other points (a commute list or a
    place list that changed) is routed again. A chunk whose worker died fails the step after the others are logged,
    so a rerun routes only what's missing."""
    import concurrent.futures

    def lk(j):
        return "%s@%.7f,%.7f,%.7f,%.7f" % tuple(j)
    got = itin_log(log, key)
    todo = [j for j in jobs if lk(j) not in got]
    print("  %d already found, %d to go" % (len(jobs) - len(todo), len(todo)), flush=True)
    todo, alias = same_pairs([(lk(j),) + tuple(j[1:]) for j in todo])
    print("  %d distinct pairs to route" % len(todo), flush=True)
    futs = [pool.submit(_itins, todo[s:s + step]) for s in range(0, len(todo), step)]
    failed = 0
    with open(log, "a") as logf:
        for done, f in enumerate(concurrent.futures.as_completed(futs), 1):
            try:
                r_ = f.result()
            except Exception as e:  # noqa: BLE001  (a dead worker: its pairs stay out of the log for a rerun)
                print("  itinerary chunk failed: %s" % str(e)[:200], flush=True)
                failed += 1
                continue
            r_ = {k2: v for k, v in r_.items() for k2 in alias[k]}
            logf.write(json.dumps(r_) + "\n")
            logf.flush()
            got.update(r_)
            if done % 100 == 0:
                print("  itineraries chunk %d of %d (%.0fs)" % (done, len(futs), time.time() - t0), flush=True)
    if failed:
        sys.exit("CHECK FAILED: %d itinerary chunks failed (logged the rest in %s; rerun to route them)" % (failed, log.name))
    return {j[0]: got[lk(j)] for j in jobs}


def shard_jobs(jobs, spec):
    """The jobs [(key, origin lon, lat, destination lon, lat)] in shards I of N, spec "I/N" or "I,J,.../N": a job's
    shard is its two points' CRC32 mod N, so every key sharing a pair (same_pairs()) lands in one shard, and N machines
    each routing their own shards cover every job once. Their itinerary logs share itin_key(), so their lines append to
    one period's log and a run without --shard finds every pair already routed."""
    import zlib
    want, n = spec.split("/")
    n, want = int(n), {int(x) for x in want.split(",")}
    if not want or min(want) < 0 or max(want) >= n:
        sys.exit("--shard %s: each shard must be 0 to %d" % (spec, n - 1))
    return [j for j in jobs if zlib.crc32(("%.7f,%.7f,%.7f,%.7f" % tuple(j[1:])).encode()) % n in want]


def same_pairs(jobs):
    """Jobs [(key, origin lon, lat, destination lon, lat)] with each origin-destination pair once, and per kept key the
    keys that share its pair (two place kinds at one spot, two commuters between the same corners): an itinerary
    depends only on its two points, so each pair is routed once and its answer copied to every key."""
    first, alias = {}, {}
    for j in jobs:
        k0 = first.setdefault(tuple(j[1:]), j[0])
        alias.setdefault(k0, []).append(j[0])
    return [(k0,) + od for od, k0 in first.items()], alias


def itin_key(a, depart, window=None, walk_max=None, adjust_key=None, limit=None):
    """What an itinerary depends on besides its two points: the OSM and GTFS files' bytes, the departure, the window
    and the walk limits, the measured waits and crowding it was picked by (muni_adjust_key()), and how R5's options are
    built (lib/r5_fast.py PICK_VERSION, when the fast path routes them)."""
    import hashlib
    from lib import r5_inputs
    h = hashlib.sha256(r5_inputs.VERSION)   # a cache routed on unchecked files is routed again
    for f in (a.osm, *feeds(a)):
        h.update(pathlib.Path(f).read_bytes())
    h.update(json.dumps([depart.isoformat(), window or WINDOW_MIN, walk_max, limit or LIMIT_MIN, R5_WALK_KMH, adjust_key]).encode())
    from lib import r5_fast
    if r5_fast.STAY_ON and not os.environ.get("R5_ORIG"):
        h.update(r5_fast.pick_version().encode())
    return h.hexdigest()


def muni_adjust_key(a):
    """muni-actual-waits.py's Adjuster.key() at --crowd-mult: the excess wait and crowding files and the arithmetic."""
    return paths.load("muni-actual-waits.py").Adjuster(a.crowd_mult).key()


def muni_adjust_params(a):
    """What transit-only.json and muni-legs.json record of the Adjuster their trips were picked by."""
    A = paths.load("muni-actual-waits.py").Adjuster(a.crowd_mult)
    return {"key": A.key(), "params": A.params()}


def itin_log(log, key):
    """The itineraries found so far ({key: result}), so a rerun routes only pairs it hasn't: the log's first line
    names the inputs it was routed on, and a log from other inputs (a new GTFS, another hour) or without that line is
    set aside as <log>.old and the routing starts over."""
    got = {}
    if log.exists():
        lines = open(log).read().splitlines()
        try:
            head = json.loads(lines[0]) if lines else {}
        except ValueError:
            head = {}
        if head.get("_inputs") != key:
            print("  %s was routed on other inputs; starting over" % log.name, flush=True)
            log.rename(log.with_name(log.name + ".old"))
            lines = []
        for line in lines:
            try:
                got.update(json.loads(line))
            except ValueError:   # a line cut short (a full disk, a killed run): its pairs are routed again
                pass
    got.pop("_inputs", None)
    if not log.exists():
        log.write_text(json.dumps({"_inputs": key}) + "\n")
    return got


def load_pickle(path):
    """A cache's contents, or None when it's missing or unreadable (cut short by a full disk or a killed run)."""
    import pickle
    try:
        with open(path, "rb") as f:
            return pickle.load(f)
    except (OSError, EOFError, pickle.UnpicklingError, ValueError):
        return None


def dump_pickle(path, obj):
    """Write a cache whole or not at all (a temporary file, then a rename)."""
    import pickle
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "wb") as f:
        pickle.dump(obj, f)
    os.replace(tmp, path)


def matrix_key(a, depart, coords, dcoords, extra=None):
    """What the R5 matrix depends on: the OSM and GTFS files' bytes, the departure, the window, the walk speed and
    limit, and the origin and destination points, plus extra (what a cache's sums of it depend on, such as which
    places are which kind). A cached matrix is used only when this matches."""
    import hashlib
    from lib import r5_inputs
    h = hashlib.sha256(r5_inputs.VERSION)   # a cache routed on unchecked files is routed again
    for f in (a.osm, *feeds(a)):
        h.update(pathlib.Path(f).read_bytes())
    h.update(json.dumps([depart.isoformat(), WINDOW_MIN, LIMIT_MIN, R5_WALK_KMH, coords, dcoords, extra]).encode())
    return h.hexdigest()


# -- BART and Caltrain (--rail) -----------------------------------------------------------------------------
# Bryan's do-next list, 2026-12-08: "Agents to add BART/Caltrain schedules to simulation". In-city transit trips route
# on Muni's feed plus BART's and Caltrain's (tools/travel/rail-gtfs.py: the published timetables, cleaned for R5, every
# route id prefixed BART: or CT: so none reads as a Muni line). A rail ride's wait is its timetable's: R5 times it from
# the schedule, and muni-actual-waits.py's Adjuster adds no measured excess wait or crowding to it (RAIL_PREFIXES
# there). --rail picks the feeds, so a run with each shows what BART and then Caltrain add (rail_compare()).
RAIL_SETS = {"muni": [], "bart": ["bart"], "both": ["bart", "caltrain"]}
RAIL_DEFAULT = "both"   # the published map
RAIL_DIR = ROOT / ".cache" / "rail-gtfs"   # rail-gtfs.py's held copies


def rail_feeds(a):
    """[(name, cleaned zip)] for --rail's set, each checked to run trips on the map's service date (out/full-map/
    muni-stops.json feed.serviceDate, the date R5 routes every feed on); exits when one is missing or doesn't."""
    names = RAIL_SETS[getattr(a, "rail", "muni") or "muni"]
    if not names:
        return []
    RG = paths.load("rail-gtfs.py")
    d = pathlib.Path(getattr(a, "rail_dir", None) or RAIL_DIR)
    day = dt.date.fromisoformat(read(STOPS)["feed"]["serviceDate"])
    out = []
    for n in names:
        z = d / ("%s.zip" % n)
        if not z.exists():
            sys.exit("CHECK FAILED: no %s timetable at %s (run tools/travel/rail-gtfs.py --update)" % (n, z))
        if not RG.trips_on(z, day):
            sys.exit("CHECK FAILED: %s's timetable runs no trips on the service date %s (rail-gtfs.py --carry-forward "
                     "carries its last week there)" % (n, day))
        out.append((n, str(z)))
    return out


def feeds(a):
    """Every GTFS zip R5 routes on: Muni's (--gtfs), then --rail's."""
    return [a.gtfs] + [z for _n, z in rail_feeds(a)]


def gtfs_read_on(a):
    """{"gtfs_fetched": the day Muni's timetable was downloaded, which the page prints as "Data updated"}, and
    "gtfs_first_fetched" when that download was the same file as one on an earlier day. From the record muni-gtfs.py
    keeps beside the zip (meta.json, of the same bytes). A date typed as --gtfs-fetched is used only where there is no
    record, and one that differs from the record stops the step: the 2026-12-20 build was labelled 20 December on a
    file downloaded on the 17th."""
    from lib import r5_inputs
    mp = pathlib.Path(a.gtfs).with_name("meta.json")
    m = read(mp) if mp.exists() else {}
    if (m.get("sha256") or "")[:16] != r5_inputs.sha(a.gtfs) or not m.get("fetched_on"):
        if not a.gtfs_fetched:
            sys.exit("no record beside %s of the day it was read: give --gtfs-fetched" % a.gtfs)
        return {"gtfs_fetched": a.gtfs_fetched}
    if a.gtfs_fetched and a.gtfs_fetched != m["fetched_on"]:
        sys.exit("CHECK FAILED: --gtfs-fetched says %s, and %s was downloaded %s" % (a.gtfs_fetched, a.gtfs, m["fetched_on"]))
    first = m.get("first_fetched_on")
    return {"gtfs_fetched": m["fetched_on"], **({"gtfs_first_fetched": first} if first and first != m["fetched_on"] else {})}


def source_dates(tp):
    """The page's own date for each file its trips were routed on, from the transit step's params."""
    say = lambda iso: "{d:%B} {d.day}, {d.year}".format(d=dt.date.fromisoformat(iso[:10]))
    muni = "SFMTA's timetable, read " + say(tp["gtfs_fetched"]) if tp.get("gtfs_fetched") else "SFMTA's timetable"
    if tp.get("gtfs_first_fetched"):
        muni += " and unchanged since we first read it on " + say(tp["gtfs_first_fetched"])
    out = [muni]
    for n, name in (("bart", "BART's timetable"), ("caltrain", "Caltrain's timetable")):
        d = (((tp.get("rail") or {}).get("feeds") or {}).get(n) or {}).get("fetched")
        if d:
            out.append("%s, read %s" % (name, say(d)))
    if tp.get("osm_timestamp"):
        out.append("OpenStreetMap's streets, paths and places, as they stood on " + say(tp["osm_timestamp"]))
    return "; ".join(out)


def rail_params(a):
    """What the R5 outputs record of the rail feeds they were routed on: {} for Muni only, so its files are unchanged."""
    fs = rail_feeds(a)
    if not fs:
        return {}
    import hashlib
    meta = {}
    mp = pathlib.Path(fs[0][1]).with_name("meta.json")
    if mp.exists():
        meta = read(mp)
    out = {}
    for n, z in fs:
        m = meta.get(n, {})
        out[n] = {"sha256": hashlib.sha256(pathlib.Path(z).read_bytes()).hexdigest()[:16],
                  "source": m.get("final_url"), "fetched": m.get("fetched_on"), "calendar_end": m.get("calendar_end"),
                  "carried": m.get("carried")}
    return {"rail": {"set": a.rail, "feeds": out}}


def rail_series(m):
    """{name: per-block shares} a rail run is compared on, from a map.json: each nearest-place kind's best share and
    transit share at each cut (tshare), and the high school and commute shares at each alternative cut."""
    out = {}
    for c, by in m["tshare"].items():
        for k, col in by.items():
            # every mode: mask 7 of a curve build's subsets, the largest of [Muni, walk, bike] before it
            out["%s@%s best" % (k, c)] = [None if v is None else (v[6] if len(v) == 7 else max(v)) for v in col]
            out["%s@%s transit" % (k, c)] = [None if v is None else v[0] for v in col]   # Muni alone (mask 1)
    for key in sorted(x for x in m if x.startswith("cut")):
        if "work_share" in m[key]:   # none at high school's 2x cut (build())
            out["work@%s" % key[3:]] = m[key]["work_share"]
        out["high@%s best" % key[3:]] = m[key]["high_share"]["best"]
        out["high@%s transit" % key[3:]] = m[key]["high_share"]["transit"]
    return out


def rail_compare(maps):
    """--rail-compare: maps [(label, map.json dict)] from fewest feeds to most (muni, bart, both). Returns {"runs",
    "headline": {kind: {label: residents}}, "drops": [[label, geoid, series, before, after]]}, a drop being a block
    whose share a run with more feeds lowers, or a headline it lowers. Adding a feed adds ways to ride, so a drop means
    the trip picked got slower, which fastest_trip() rules out, so a drop is a bug to find before publishing."""
    base = maps[0][1]
    for lab, m in maps[1:]:
        if m["geoid"] != base["geoid"]:
            sys.exit("CHECK FAILED: %s lists other blocks" % lab)
    out = {"runs": [lab for lab, _m in maps], "drops": [],
           "headline": {k: {lab: m["headline"].get(k) for lab, m in maps} for k in sorted(base["headline"])}}
    for (_la, a_), (lb, b_) in zip(maps, maps[1:]):
        sa, sb = rail_series(a_), rail_series(b_)
        for name in sorted(sa):
            for g, x, y in zip(a_["geoid"], sa[name], sb.get(name, [None] * len(sa[name]))):
                if x is not None and (y is None or y < x - 1e-9):
                    out["drops"].append([lb, g, name, x, y])
        for k in sorted(a_["headline"]):
            x, y = a_["headline"][k], b_["headline"].get(k)
            if x is not None and (y is None or y < x):
                out["drops"].append([lb, "headline", k, x, y])
    return out


def _files_read():
    from lib import r5_inputs
    return r5_inputs.READ


def router_inputs(pool, a):
    """{"inputs": the files this step was given, "inputs_read": the files a worker's R5 opened}, by name and hash
    (lib/r5_inputs.py). Asked before any routing, so one worker builds the network and the rest load it."""
    from lib import r5_inputs
    return {"inputs": r5_inputs.labels(a.osm, feeds(a)), "inputs_read": pool.submit(_files_read).result()}


def rides(matrix_min, r5_walk_min):
    """Whether an R5 Muni-or-walk matrix minute is a riding trip's: it beats R5's own walk for the same two points (both
    whole minutes rounded down, so a tie is the walk). R5's walk has no corner waits or Street Roles penalties, so on
    30 sampled pairs of 2026-12-08 it ran up to 11 minutes under the Street Roles walk, and a matrix minute of 1 or
    9 with a 12- or 13-minute Street Roles walk was R5's walk, not a ride, which a 4-minute margin under the Street
    Roles walk (the rule before) counted as Muni."""
    if matrix_min is None or not math.isfinite(matrix_min):
        return False
    return r5_walk_min is None or not math.isfinite(r5_walk_min) or matrix_min < r5_walk_min


def high_inputs(period, own, geoid, am_out=None):
    """(high.json, transit-only.json, muni-adjust.json, muni-walk.json) the high school trips are scored from: the
    period's own in the AM peak, else the AM peak's run's, since students travel at the 8 AM bell whatever period the
    map shows (the 2026-12-09 review: a noon or 8 pm school trip times a trip nobody takes). The AM files must list the
    same blocks."""
    if period == traffic_periods.DEFAULT:
        return own
    d = am_out or AM_OUT
    hm, to = read_min(d / "high.json"), read(d / "transit-only.json")
    if hm["geoid"] != geoid or to["geoid"] != geoid:
        sys.exit("CHECK FAILED: the AM peak's high.json or transit-only.json lists other blocks (rerun the AM peak)")
    madj = read(d / "muni-adjust.json") if own[2] is not None else None
    return hm, to, madj, read(d / "muni-walk.json")


def riding_minutes(matrix_min, walk_min, itin_min):
    """A Muni trip's minutes under --muni-timing matrix (option C, 2026-12-08): R5's Muni-or-walk travel time matrix,
    the fastest trip per departure minute at the median minute, where it rides (rides(), walk_min being R5's own walk
    for the pair); else the riding itinerary's minutes (lib/r5_fast.py median_trip()), since the matrix then times the
    walk, which the walk mode already counts. A transit minute is always a riding trip's, as the windowed itinerary's
    is. The measured waits and crowding are added from the itinerary in both cases (tnear(), muni_add()). The matrix
    reports whole minutes rounded down, so its minute gets the minute's midpoint, as rmin() gives a high school or
    commute minute."""
    if rides(matrix_min, walk_min):
        return round(matrix_min + (0.5 if float(matrix_min).is_integer() else 0.0), 1)
    return itin_min


MUNI_LEGS = OUT / "muni-legs.json"


def _init_legs(osm, gtfs, dcoords, depart, coords, window, walk_max, crowd_mult=None, walk_cap=None, limit=None):
    _init(osm, gtfs, dcoords, depart, coords, crowd_mult, walk_cap)
    W.update(legs_window=window, leg_times=True, legs_walk_max=walk_max, limit=limit or LIMIT_MIN)


def school_matrix(a, depart, coords, sch):
    """Every frontage point's Muni-or-walk minutes to each high school, from transit_only()'s cached matrix when it
    was routed from the same files and departure with these origins and schools (it routes every school as one of its
    places with the same R5 request, and R5's time to one destination doesn't depend on the others); else None."""
    cache = OUT / "transit-only-matrix.pkl"
    if not cache.exists():
        return None
    c = load_pickle(cache)
    if not isinstance(c, dict) or "schools" not in c:
        return None
    n = len(c["near"])   # the matrix's owners: each near kind, then each school (one point each)
    if [tuple(x) for x in c["coords"][:len(coords)]] != [tuple(x) for x in coords] \
            or [tuple(x) for x in c["schools"]] != [(x, y) for _n, x, y in sch]:
        return None
    if c["key"] != matrix_key(a, depart, c["coords"], c["dcoords"], c["extra"]):
        return None
    print("  school matrix from %s" % cache.name, flush=True)
    return c["matrix"][0][:, n:n + len(sch)][:len(coords)].copy()


def muni_legs(a):
    """out/convenience-map/muni-legs.json (VM): the Muni legs behind transit-only.json's high school and commute
    minutes, which that file keeps as minutes only, for tools/travel/muni-actual-waits.py. transit-only.json's
    nearest-place trips already carry their legs. Per (block, school) pair, the block's fastest frontage point by R5's
    Muni-or-walk matrix to that school, as transit_only() picks it; per commute pair, home corner to work corner. Then
    _itins() over --legs-window minutes of departures from DEPART_HHMM (default WINDOW_MIN, transit_only()'s own), each leg
    with R5's clock time, ride and wait minutes. Every pair is routed (about 154,000); a pair with no
    transit-only.json minute (no ride within LIMIT_MIN, or the walk faster) is routed for a ride up to OVER_LIMIT_MIN
    into high_over and work_over, which only crowded-commutes.py reads. --legs-keys routes only the pairs a file lists
    (muni-area-dashboard.py --plan). The school matrix comes from transit_only()'s cache when its inputs match
    (school_matrix())."""
    import concurrent.futures
    import multiprocessing
    import numpy as np
    RT = paths.load("residents-travel.py", "residents_travel")
    S = RT.read(RT.STREETS)
    pts = RT.node_xy(S)
    day = dt.date.fromisoformat(read(STOPS)["feed"]["serviceDate"])
    depart = dt.datetime.combine(day, dt.time(*DEPART_HHMM))
    TO, HS = read(OUT / "transit-only.json"), read(HIGH_SCHOOLS)
    if TO["params"].get("departure") != depart.isoformat():
        sys.exit("CHECK FAILED: transit-only.json departs %s, this run %s" % (TO["params"].get("departure"), depart))
    org = read(ORIGINS)
    sch = HS["schools"]
    coords, ob = [], []
    for bi, (_g, ps) in enumerate(org["blocks"]):
        for lon, lat in ps:
            coords.append((lon, lat))
            ob.append(bi)
    nblocks = len(org["blocks"])
    dcoords = [(x, y) for _n, x, y in sch]
    window = a.legs_window or WINDOW_MIN
    t0 = time.time()
    pool = concurrent.futures.ProcessPoolExecutor(a.workers, mp_context=multiprocessing.get_context("spawn"),
                                                  initializer=_init_legs,
                                                  initargs=(a.osm, feeds(a), dcoords, depart, coords, window, a.legs_walk_max,
                                                            a.crowd_mult, a.walk_cap))
    inputs = router_inputs(pool, a)
    jobs, over = [], []   # over: the pairs with no transit-only.json minute (no ride within LIMIT_MIN, or the walk faster)
    first_pt = {}
    for p, b in enumerate(ob):
        first_pt.setdefault(b, p)
    if not a.legs_only or "high" in a.legs_only:
        best = school_matrix(a, depart, coords, sch)
        if best is None:
            best = np.full((len(coords), len(sch)), np.inf)
            tasks = matrix_tasks(coords, a.chunk)
            for f in concurrent.futures.as_completed([pool.submit(_chunk, t) for t in tasks]):
                _ids, res = f.result()
                if len(res):
                    best[res[:, 0].astype(int), res[:, 1].astype(int)] = res[:, 2]
        print("  school matrix done (%.0fs)" % (time.time() - t0), flush=True)
        bmin = np.full((nblocks, len(sch)), np.inf)
        bpt = np.full((nblocks, len(sch)), -1, dtype=np.int64)
        for p in range(len(coords)):
            b = ob[p]
            better = best[p] < bmin[b]
            bmin[b, better] = best[p, better]
            bpt[b, better] = p
        for b in range(nblocks):
            for j, _n in HS["zips"].get(HS["block_zip"][b] or "", []):
                if TO["high"][b][j] is not None and bpt[b, j] >= 0:
                    o = coords[bpt[b, j]]
                    jobs.append(("h|%d|%d" % (b, j), o[0], o[1], sch[j][1], sch[j][2]))
                elif TO["high"][b][j] is None and b in first_pt:   # the matrix's fastest point, else the block's first
                    o = coords[bpt[b, j] if bpt[b, j] >= 0 else first_pt[b]]
                    over.append(("h|%d|%d" % (b, j), o[0], o[1], sch[j][1], sch[j][2]))
    if not a.legs_only or "work" in a.legs_only:
        C = read(COMMUTES)
        hn, wn, pairs = C["home"], C["work"], C["pairs"]
        trips = [(o, w) for o in range(len(hn)) if hn[o] is not None and pairs[o]
                 for w, _n, _f in pairs[o] if wn[w] is not None]
        if len(trips) != len(TO["work"]):
            sys.exit("CHECK FAILED: %d commute pairs against transit-only.json's %d" % (len(trips), len(TO["work"])))
        for t_i, (o, w) in enumerate(trips):
            if hn[o] != wn[w]:
                (jobs if TO["work"][t_i] is not None else over).append(
                    ("w|%d" % t_i, pts[hn[o]][0], pts[hn[o]][1], pts[wn[w]][0], pts[wn[w]][1]))
    if a.legs_keys:   # only these pairs (muni-area-dashboard.py --plan: its sample of pairs not yet routed)
        want = set(read(a.legs_keys)["keys"])
        jobs, over = [j for j in jobs if j[0] in want], [j for j in over if j[0] in want]
    if a.shard:   # only this machine's share of the pairs (shard_jobs()); their logs merge into one period's log
        jobs, over = shard_jobs(jobs, a.shard), shard_jobs(over, a.shard)
    if a.sample:
        jobs = jobs[::max(1, len(jobs) // a.sample)][:a.sample]
        over = over[::max(1, len(over) // a.sample)][:a.sample]
    print("  %d itineraries, %d-minute window (%.0fs)" % (len(jobs), window, time.time() - t0), flush=True)
    # found so far, so a rerun picks up where a failed one stopped
    got = route_itins(pool, jobs, OUT / "muni-legs-itins.jsonl",
                      itin_key(a, depart, window, a.walk_cap or a.legs_walk_max, adjust_key=muni_adjust_key(a)), t0)
    pool.shutdown()
    # Bryan, 2026-12-14, on the crowded-commutes figures: "Don't use a cutoff like that -- instead just consider
    # distribution of people going by transit, and route all of them on transit without cutoff". So every pair is
    # routed. Those with no transit-only.json minute (no ride within LIMIT_MIN, or the walk faster, so the matrix keeps
    # no ride) are routed for a ride up to OVER_LIMIT_MIN, kept apart in high_over and work_over: the map's own minutes
    # stay as they are, and only crowded-commutes.py reads them.
    got_over = {}
    if over:
        print("  %d pairs with no ride in the matrix, routed up to %d minutes" % (len(over), OVER_LIMIT_MIN), flush=True)
        pool = concurrent.futures.ProcessPoolExecutor(a.workers, mp_context=multiprocessing.get_context("spawn"),
                                                      initializer=_init_legs,
                                                      initargs=(a.osm, feeds(a), dcoords, depart, coords, window,
                                                                a.legs_walk_max, a.crowd_mult, a.walk_cap, OVER_LIMIT_MIN))
        got_over = route_itins(pool, over, OUT / "muni-legs-over-itins.jsonl",
                               itin_key(a, depart, window, a.walk_cap or a.legs_walk_max, adjust_key=muni_adjust_key(a),
                                        limit=OVER_LIMIT_MIN), t0)
        pool.shutdown()
    import r5py
    keys = {j[0] for j in jobs}
    out = {"high": {}, "work": {}}
    for k, v in got.items():
        if k in keys and v is not None:
            parts = k.split("|")
            out["high" if parts[0] == "h" else "work"]["|".join(parts[1:])] = v
    print("  %d of %d itineraries found (%.0fs)" % (sum(len(x) for x in out.values()), len(jobs), time.time() - t0),
          flush=True)
    out["high_over"], out["work_over"] = {}, {}
    for k, v in got_over.items():
        if v is not None:
            parts = k.split("|")
            out["high_over" if parts[0] == "h" else "work_over"]["|".join(parts[1:])] = v
    if over:
        print("  %d of %d over the hour found" % (len(out["high_over"]) + len(out["work_over"]), len(over)), flush=True)
    out["params"] = {"engine": "r5py %s (Conveyal R5)" % r5py.__version__, "departure": depart.isoformat(),
                     "window_minutes": window, "walk_fpm": WALK_FPM, "max_minutes": LIMIT_MIN,
                     "gtfs_sha256": a.gtfs_sha, "osm_timestamp": a.osm_timestamp, "sample": a.sample or None,
                     "walk_max_minutes": a.legs_walk_max, "keys": sorted(keys),
                     "over_max_minutes": OVER_LIMIT_MIN, "over_keys": sorted(j[0] for j in over),
                     "jobs": len(jobs), "muni_adjust": muni_adjust_params(a), **rail_params(a), **inputs,
                     **({"walk_cap": a.walk_cap} if a.walk_cap else {})}
    return out


# -- Muni's walk legs, scored like any walk (VM) ----------------------------------------
# Bryan, 2026-12-04: "Muni trips should include walk time and walk comfort". R5's minutes are door to door, so the walk
# to the first stop, between stops and from the last stop are already in them (at WALK_FPM). Their comfort was not:
# a Muni trip counted as comfortable wherever it ran. muni_walk() scores each walk leg as walk_c is scored: at each of
# TIERS, the fastest walk on the street network between the leg's two ends using only blocks at least
# that share of people are comfortable on. The leg's extra minutes at a tier are that walk less the fastest walk on any
# street, both on our network, so R5's own minutes stay the base. A Muni trip at a tier is its R5 minutes plus its legs'
# extra minutes (none where a leg has no route at that tier), and enters the share like walk_c and bike_c at the same
# tier (build()). The legs are R5's itinerary: transit-only.json's for the nearest places, muni-legs.json's for high
# schools and commutes, which routes every pair. Not scored: assigned schools and commutes outside SF (no legs on file).
MUNI_WALK = OUT / "muni-walk.json"
LEG_LIMIT_MIN = 45   # longest walk leg searched; R5's legs run well under it


def walk_legs(legs):
    """[(start lon, lat), (end lon, lat), the stop end: "end" for the walk to the first stop, else "start"] for each walk
    leg of an R5 itinerary ([[mode, route, [lon, lat, ...]], ...])."""
    out = []
    for li, lg in enumerate(legs):
        if lg[0] != "WALK" or len(lg[2]) < 4:
            continue
        c = lg[2]
        out.append(((c[0], c[1]), (c[-2], c[-1]), "end" if li == 0 else "start"))
    return out


_MW = {}


def _muni_walk_job(job):
    """A worker (forked, reading _MW): for one variant, {(from corner, to corner): minutes} over every leg, searched
    from each stop corner: backwards to the leg starts that end at it, forwards to the leg ends that start at it."""
    import numpy as np
    from scipy.sparse import csr_matrix
    from scipy.sparse.csgraph import dijkstra
    r = job
    net = _MW["net"]
    mask, corner_ok = tier_masks(net, r)
    w = net.cost / WALK_FPM
    G = csr_matrix((w[mask], (net.src[mask], net.dst[mask])), shape=(net.nv, net.nv))
    GT = G.T.tocsr()
    arriving = _MW["arriving"]
    rindex = edge_index(net.dst, net.src, net.level, net.nv)
    findex = edge_index(net.src, net.dst, net.level, net.nv)
    own = lambda c: int(max(net.corner_level[c], 0))  # noqa: E731
    out, lev = {}, {}
    for stop, starts in _MW["rev"].items():
        idx = arriving.get(stop, [])
        if idx:
            D, pr, _s = dijkstra(GT, directed=True, indices=idx, limit=LEG_LIMIT_MIN, min_only=True,
                                 return_predecessors=True)
            L = path_levels(pr, index=rindex)
        else:
            D, L = np.full(net.nv, np.inf), np.full(net.nv, NO_LIMIT_LEVEL)
        for a in starts:
            out[(a, stop)] = 0.0 if a == stop and corner_ok[a] else float(D[a])
            lev[(a, stop)] = own(a) if a == stop and corner_ok[a] else int(L[a])
    for stop, ends in _MW["fwd"].items():
        D, pr = dijkstra(G, directed=True, indices=[stop], limit=LEG_LIMIT_MIN, return_predecessors=True)
        Dc, Lc = to_corners_levels(net, D, path_levels(np.atleast_2d(pr)[0], index=findex))
        Dc, Lc = Dc[0], Lc[0]
        for b in ends:
            out[(stop, b)] = 0.0 if b == stop and corner_ok[b] else float(Dc[b])
            lev[(stop, b)] = own(b) if b == stop and corner_ok[b] else int(Lc[b])
    return r, (out, lev)


def muni_walk(a):
    """out/convenience-map/muni-walk.json (VM): each Muni trip's walk legs' extra minutes at each of TIERS (module
    comment above): "near" {kind: [per block, or None]}, "high" {"block|school": ...}, "work" {"pair": ...}, each a list
    per tier of minutes, None where a leg has no walk at that tier; and "walk_min", our fastest walk over its legs."""
    import concurrent.futures
    import multiprocessing
    import numpy as np
    sys.path.insert(0, str(ROOT / "lib"))
    import comfort
    RT = paths.load("residents-travel.py", "residents_travel")
    S = RT.read(RT.STREETS)
    cnet = load_cnet(comfort)
    T = trip_set(RT, S, cnet)
    net = comfort_nets(RT, S, cnet)["walk"]
    TO, ML = read(OUT / "transit-only.json"), read(MUNI_LEGS)
    trips = {}
    for k, col in TO["near"].items():
        for b, x in enumerate(col):
            if x is not None:
                trips[("near", k, b)] = walk_legs(x["legs"])
    for grp in ("high", "work"):
        for key, x in ML[grp].items():
            trips[(grp, key)] = walk_legs(x["legs"])
    pts = sorted({p for legs in trips.values() for s, e, _st in legs for p in (s, e)})
    nodes, _gaps = T["snap"](pts, "walk")
    node = {p: int(n) for p, n in zip(pts, nodes.tolist())}
    rev, fwd = collections.defaultdict(set), collections.defaultdict(set)
    pairs = {}
    for key, legs in trips.items():
        lp = []
        for s, e, st in legs:
            u, v = node[s], node[e]
            if u < 0 or v < 0:
                continue
            (rev[v].add(u) if st == "end" else fwd[u].add(v))
            lp.append((u, v))
        pairs[key] = lp
    arriving = collections.defaultdict(list)
    for v in np.nonzero(net.arrive >= 0)[0].tolist():
        arriving[int(net.arrive[v])].append(v)
    _MW.update(net=net, rev={k: sorted(v) for k, v in rev.items()}, fwd={k: sorted(v) for k, v in fwd.items()},
               arriving=dict(arriving))
    t0 = time.time()
    print("  %d trips, %d legs, %d stops (%.0fs)" % (len(trips), sum(len(v) for v in pairs.values()),
                                                       len(set(rev) | set(fwd)), time.time() - t0), flush=True)
    with concurrent.futures.ProcessPoolExecutor(a.workers, mp_context=multiprocessing.get_context("fork")) as pool:
        both = dict(pool.map(_muni_walk_job, [None] + TIERS))
    got = {r: x[0] for r, x in both.items()}
    glev = {r: x[1] for r, x in both.items()}
    print("  searches done (%.0fs)" % (time.time() - t0), flush=True)
    out = {"tiers": TIERS, "near": {k: [None] * len(col) for k, col in TO["near"].items()}, "high": {}, "work": {},
           "walk_min": {"near": {k: [None] * len(col) for k, col in TO["near"].items()}, "high": {}, "work": {}},
           "params": {"gtfs_sha256": TO["params"]["gtfs_sha256"], "legs_keys": len(ML["params"]["keys"]),
                      "leg_limit_min": LEG_LIMIT_MIN, "walk_rule": walk_rule(),
                      **{k: ML["params"][k] for k in ("inputs", "inputs_read") if k in ML["params"]}}}
    # "levels", beside "near", "high" and "work": each trip's walk legs' comfort level per band (any street, then each
    # of TIERS), the lowest over its legs (NO_LIMIT_LEVEL with no leg scored), None where a band has no walk
    out["levels"] = {"near": {k: [None] * len(col) for k, col in TO["near"].items()}, "high": {}, "work": {}}
    unrouted = 0
    for key, lp in pairs.items():
        base = 0.0
        extra = [0.0] * len(TIERS)
        lvl = [NO_LIMIT_LEVEL] * len(BANDS)
        for u, v in lp:
            t0_ = got[None].get((u, v), np.inf)
            if not np.isfinite(t0_):
                unrouted += 1   # no walk on our network between the leg's ends: left unscored
                continue
            base += t0_
            lvl[0] = min(lvl[0], glev[None][(u, v)])
            for q, r in enumerate(TIERS):
                tr_ = got[r].get((u, v), np.inf)
                extra[q] = None if extra[q] is None or not np.isfinite(tr_) else extra[q] + max(0.0, tr_ - t0_)
                if np.isfinite(tr_):
                    lvl[q + 1] = min(lvl[q + 1], glev[r][(u, v)])
        ex = [None if x is None else round(x, 1) for x in extra]
        lv = [lvl[0]] + [None if e is None else x for e, x in zip(ex, lvl[1:])]
        if key[0] == "near":
            out["near"][key[1]][key[2]] = ex
            out["levels"]["near"][key[1]][key[2]] = lv
            out["walk_min"]["near"][key[1]][key[2]] = round(base, 1)
        else:
            out[key[0]][key[1]] = ex
            out["levels"][key[0]][key[1]] = lv
            out["walk_min"][key[0]][key[1]] = round(base, 1)
    out["unrouted_legs"] = unrouted
    print("  done, %d legs with no walk on the network (%.0fs)" % (unrouted, time.time() - t0), flush=True)
    return out


# -- Muni (VM) ------------------------------------------------------------------------

W = {}


def _init(osm, gtfs, dcoords, depart, coords, crowd_mult=None, walk_cap=None):
    """A worker's R5 network and request; with crowd_mult, _itins() picks each trip by measured waits and crowding
    (muni-actual-waits.py's Adjuster at that multiplier); with walk_cap, every walk in the matrix and the itineraries
    (the trip's own walk, and to, from and between stops) stops at that many minutes (--walk-cap, a test only)."""
    import geopandas
    from lib import r5_fast, r5_inputs
    if not os.environ.get("R5_ORIG"):
        r5_fast.no_jni_check()   # before r5py starts its JVM
    net = r5_inputs.network(osm, gtfs)
    import shapely
    if not os.environ.get("R5_ORIG"):
        r5_fast.patch()
        r5_fast.fast_router()   # here, not at the first pair: a worker without its router must not start
    W["r5_orig"] = bool(os.environ.get("R5_ORIG"))
    if crowd_mult is not None:
        W["adjust"] = paths.load("muni-actual-waits.py").Adjuster(crowd_mult)
    W["walk_cap"] = walk_cap
    ud, W["dmem"] = same_points(dcoords)
    W["omem"] = same_points(coords)[1]
    W.update(net=net, depart=depart, coords=coords,
             destinations=geopandas.GeoDataFrame({"id": ["d%d" % j for j in ud]},
                                                 geometry=[shapely.Point(*dcoords[j]) for j in ud], crs="EPSG:4326"))


def same_points(pts):
    """(the first index of each distinct point, in order; (flat, offset, count) arrays listing, per index, every index at
    its point, empty for an index that isn't first). R5's minutes between two points don't depend on what else is
    routed, so _chunk() routes each distinct point once and copies its rows: 30% of the transit-only matrix's origins
    (frontage points two blocks share) and 15% of its destinations (places at one spot) repeat a point."""
    import numpy as np
    first, members = {}, {}
    for i, p in enumerate(pts):
        f = first.setdefault(tuple(p), i)
        members.setdefault(f, []).append(i)
    cnt = np.array([len(members.get(i, ())) for i in range(len(pts))], dtype=np.int64)
    off = np.concatenate([[0], np.cumsum(cnt)[:-1]]).astype(np.int64) if len(pts) else cnt
    flat = np.array([m for i in range(len(pts)) for m in members.get(i, ())], dtype=np.int64)
    return sorted(first.values()), (flat, off, cnt)


def matrix_tasks(coords, chunk):
    """_chunk() tasks over the first index of each distinct origin point, chunk at a time (_chunk() returns the rows
    of every origin at that point)."""
    reps = same_points(coords)[0]
    return [reps[s:s + chunk] for s in range(0, len(reps), chunk)]


def _expand(idx, mem):
    """For row values idx (first indices), every index at the same point: (positions into idx, the indices)."""
    import numpy as np
    flat, off, cnt = mem
    c = cnt[idx]
    pos = np.repeat(np.arange(len(idx)), c)
    return pos, flat[np.repeat(off[idx] - np.cumsum(c) + c, c) + np.arange(int(c.sum()))]


def _chunk(ids, walk=False):
    """[(origin index, destination index, minutes)] by transit and walking (walk: by walking only, R5's own walk the
    Muni-or-walk minutes are compared with, rides()), sorted, for the origins in ids, each the first index of its point
    (matrix_tasks()), with a row for every origin and destination at each routed point."""
    import geopandas
    import numpy
    import r5py
    import shapely
    origins = geopandas.GeoDataFrame({"id": ["o%d" % k for k in ids]},
                                     geometry=[shapely.Point(*W["coords"][k]) for k in ids], crs="EPSG:4326")
    try:
        ttm = r5py.TravelTimeMatrix(
            W["net"], origins=origins, destinations=W["destinations"], departure=W["depart"],
            departure_time_window=dt.timedelta(minutes=WINDOW_MIN),
            transport_modes=([r5py.TransportMode.WALK] if walk else [r5py.TransportMode.TRANSIT] if W.get("transit_only") else
                             [r5py.TransportMode.TRANSIT, r5py.TransportMode.WALK]),
            speed_walking=R5_WALK_KMH, max_time=dt.timedelta(minutes=LIMIT_MIN),
            max_time_walking=dt.timedelta(minutes=W.get("walk_cap") or LIMIT_MIN), percentiles=[50], snap_to_network=True)
    except ValueError as e:
        if "no valid origin points remain" not in str(e):
            raise
        return ids, numpy.zeros((0, 3))
    tt = ttm["travel_time"].to_numpy(dtype=float, na_value=numpy.nan)
    fr = numpy.array([int(x[1:]) for x in ttm["from_id"]], dtype=numpy.int64)
    to = numpy.array([int(x[1:]) for x in ttm["to_id"]], dtype=numpy.int64)
    ok = numpy.isfinite(tt)
    fr, to, tt = fr[ok], to[ok], tt[ok]
    # every destination, then every origin, at a routed point (same_points()), in R5's order: origin, then destination
    pos, to = _expand(to, W["dmem"])
    fr, tt = fr[pos], tt[pos]
    pos, fr = _expand(fr, W["omem"])
    to, tt = to[pos], tt[pos]
    order = numpy.lexsort((to, fr))
    return ids, numpy.column_stack([fr[order], to[order], tt[order]])


def transit(a):
    """out/convenience-map/transit.json: Muni-or-walk minutes per block and place kind, and per commute pair."""
    import concurrent.futures
    import multiprocessing
    import numpy as np
    RT = paths.load("residents-travel.py", "residents_travel")
    S = RT.read(RT.STREETS)
    pts = RT.node_xy(S)
    day = dt.date.fromisoformat(read(STOPS)["feed"]["serviceDate"])
    depart = dt.datetime.combine(day, dt.time(*DEPART_HHMM))
    dests = dest_types()
    org = read(ORIGINS)
    blocks = [g for g, _p in org["blocks"]]
    coords, ob = [], []
    for bi, (_g, ps) in enumerate(org["blocks"]):
        for lon, lat in ps:
            coords.append((lon, lat))
            ob.append(bi)
    nblock_pts = len(coords)
    C = read(COMMUTES)
    hn, wn, pairs = C["home"], C["work"], C["pairs"]
    origins = sorted({hn[o] for o in range(len(hn)) if hn[o] is not None and pairs[o]})
    for c in origins:
        coords.append(pts[c])
    dcoords, owner = [], []
    for ki, k in enumerate(PLACES):
        for lon, lat, _f in dests[k]["points"]:
            dcoords.append((lon, lat))
            owner.append(ki)
    wset = sorted({wn[w] for o in range(len(hn)) if hn[o] is not None for w, _n, _f in pairs[o] if wn[w] is not None})
    wpos = {c: len(dcoords) + i for i, c in enumerate(wset)}
    for c in wset:
        dcoords.append(pts[c])
    owner = np.array(owner + [-1] * len(wset))
    t0 = time.time()
    tasks = matrix_tasks(coords, a.chunk)
    pool = concurrent.futures.ProcessPoolExecutor(a.workers, mp_context=multiprocessing.get_context("spawn"),
                                                  initializer=_init, initargs=(a.osm, feeds(a), dcoords, depart, coords))
    inputs = router_inputs(pool, a)
    best_pt = np.full((nblock_pts, len(PLACES)), np.inf)
    pair_min = {}
    for done, f in enumerate(concurrent.futures.as_completed([pool.submit(_chunk, t) for t in tasks]), 1):
        ids, res = f.result()
        if len(res):
            fr, to, tt = res[:, 0].astype(int), res[:, 1].astype(int), res[:, 2]
            blk = (fr < nblock_pts) & (owner[to] >= 0)
            np.minimum.at(best_pt, (fr[blk], owner[to[blk]]), tt[blk])
            wk = (fr >= nblock_pts) & (owner[to] < 0)
            for o, d, m in zip(fr[wk], to[wk], tt[wk]):
                pair_min[(int(o), int(d))] = float(m)
        print("  chunk %d of %d (%.0fs)" % (done, len(tasks), time.time() - t0), flush=True)
    pool.shutdown()
    best = np.full((len(blocks), len(PLACES)), np.inf)
    np.minimum.at(best, np.array(ob), best_pt)
    orow = {c: nblock_pts + i for i, c in enumerate(origins)}
    trips = [(o, w) for o in range(len(hn)) if hn[o] is not None and hn[o] in orow
             for w, _n, _f in pairs[o] if wn[w] is not None]
    work = [0.0 if hn[o] == wn[w] else pair_min.get((orow[hn[o]], wpos[wn[w]])) for o, w in trips]
    import r5py
    return {"geoid": blocks, "kinds": PLACES,
            "minutes": [[r1(x) for x in best[i]] for i in range(len(blocks))],
            "work": [r1(x) for x in work],
            "params": {"engine": "r5py %s (Conveyal R5)" % r5py.__version__, "departure": depart.isoformat(),
                       "window_minutes": WINDOW_MIN, "percentile": 50, "walk_fpm": WALK_FPM,
                       "max_minutes": LIMIT_MIN, "modes": ["TRANSIT", "WALK"], "gtfs_sha256": a.gtfs_sha, **gtfs_read_on(a),
                       "osm_timestamp": a.osm_timestamp, **rail_params(a), **inputs}}


# -- build (Mac) -------------------------------------------------------------------------

def wmedian(vals, wts):
    """Weighted median; None counts as slower than every number (no trip within the limit)."""
    import math
    rows = sorted(((math.inf if v is None else v), w) for v, w in zip(vals, wts))
    tot = sum(w for _v, w in rows)
    if not tot:
        return None
    acc = 0.0
    for v, w in rows:
        acc += w
        if acc >= tot / 2:
            return None if math.isinf(v) else v
    return None


def ratio(m, car):
    return None if m is None or not car else round(m / car, 2)


# The comfortable options a verdict picks from; the bike-and-transit pair exist only for commutes outside SF.
COMFORT_MODES = ("transit", "walk_c", "bike_c", "bt_c", "btb_c")
WORK_EXTRA = ["bt_c", "btb_c"]   # appended to the work cell after its share
REGIONAL = OUT / "regional-work.json"
REGIONAL_LIMIT_MIN = 180   # that step's limit: commutes across the bay run past an hour   # tools/travel/convenience-map-regional.py: commutes to the other eight counties


def rmin(t):
    """A transit-only.json Muni minute: R5's matrix reports whole minutes rounded down, so a whole number gets the
    minute's midpoint; an itinerary's minutes carry tenths already [assumption: an itinerary landing on a whole minute
    is rare, and costs half a minute when it does]."""
    if t is None:
        return None
    t = t + 0.5 if float(t).is_integer() else t
    return t if t <= LIMIT_MIN else None   # an itinerary's median can run past the matrix's limit


def tnear(TO, k, bi):
    x = TO["near"][k][bi]
    if x is None:
        return None
    t = round(x["min"] + muni_add(MADJ["near"][k][bi]), 1) if MADJ else x["min"]
    return None if t > LIMIT_MIN else t


# Muni with each line's measured excess wait and crowding penalty (the published map), or with excess wait only, or on
# the schedule (--muni-waits; tools/travel/muni-actual-waits.py writes muni-adjust.json). Bryan,
# 2026-12-05: "Add real waits and crowding based on time of day to the convenience map."
MUNI_WAITS = "ewt-crowd"
MADJ = None
MUNI_ADJUST = OUT / "muni-adjust.json"


def muni_add(adj):
    """The minutes muni-adjust.json adds to one Muni trip: timed arrival where its first line runs less often than every
    12 minutes (lib/timed_wait.py; Bryan, 2026-12-14: "switch to timed arrival please for buses that are less frequent
    than 12 minutes. Please also do this for the convenience map"), its excess wait, and with crowding its crowding
    penalty minutes, at the multiplier (ewt-crowd, the published map) or on MTC's bands (ewt-ukdft, for comparison). A
    trip with no entry (no itinerary found) stays on the schedule, random arrival included."""
    if adj is None:
        return 0.0
    return adj[0] + {"ewt-crowd": adj[1], "ewt-ukdft": adj[2]}.get(MUNI_WAITS, 0.0) + (adj[3] if len(adj) > 3 else 0.0)


def tpair(t, adj):
    """rmin() for a high school or commute minute, with muni_add() when --muni-waits is set."""
    t = rmin(t)
    if t is None or not MADJ:
        return t
    t = round(t + muni_add(adj), 1)
    return t if t <= LIMIT_MIN else None


# The overview's mode checkboxes, as bits: Muni 1, Bike 2, Walk 4 (Bryan, 2026-12-02). Bike +
# Muni counts only with both checked.
SUBSET_MODES = {1: ["transit"], 2: ["bike_c"], 4: ["walk_c"]}


def subset_modes(mask):
    ms = [m for b, mm in SUBSET_MODES.items() if mask & b for m in mm]
    return ms + (["bt_c", "btb_c"] if mask & 1 and mask & 2 else [])


# Counting by share (Bryan, 2026-12-04: "for bikers that are in the top 20% most comfortable, would be fine going on
# routes that only 20% of people feel safe on. And so on", and "a route counts by its share comfortable (the share at
# its worst point)"). Tier r's route (TIERS) is the fastest open to the people at ease on every block
# that r% of people are comfortable on. Each search also records its route's own level, the share comfortable at its
# worst block (path_levels()), which is r or more. A trip's share is the highest level among its routes
# that are competitive with the drive: a route at 42% counts for 42% of residents, where counting it by the top of its
# 10-point band said 50% (Bryan, 2026-12-07, asking why the Bike box moved every figure 20 to 30 points). So BANDS is
# ANY (the fastest route on any street: walk, bike, and Muni with its walks unscored) then each of TIERS, and every
# per-band list the share reads carries one entry per band (any street first, with_any()) and, as Bands.cf, each
# band's route level. A list with no levels counts each band at its floor (ANY at 0, tier r at r): all we know is
# that its route clears r. A share is then exact for the routes searched; the best route between two tiers can be a
# little more comfortable than either tier's, so a share can read up to a band low, never high.
TIER_W = 0.10
ANY = 0   # the band whose route is the fastest on any street
BANDS = [ANY] + TIERS
I70 = BANDS.index(COMFORT_PCT)   # the 70% tier: the route the page draws and times
SHARE_RULE = "route_level"   # recorded in map.json: a trip counts by its competitive route's level, not its band


class Bands(list):
    """A mode's minutes per band (BANDS), with .cf, each band's route level in whole points (None where no route)."""

    def __init__(self, mins, cf=None):
        super().__init__(mins)
        self.cf = None if cf is None else list(cf)


def with_any(any_min, tiers, cf=None):
    """A mode's minutes per band: its fastest route on any street (any_min), then each of TIERS' (tiers); cf, each
    band's route level (Bands)."""
    return Bands([any_min] + list(tiers), cf)


def everyone(tl):
    """tl's minutes with every band's route counted at 100%: a figure with no comfort to score (the fastest walk and
    ride on any street, which count everyone or no one)."""
    return Bands(tl, [NO_LIMIT_LEVEL] * len(tl))


_MC = {}


def mode_choice():
    """MODE_CHOICE_FILE read once: the curve's slope and each driving choice's centre, with high school's."""
    if _MC:
        return _MC
    M = read(MODE_CHOICE_FILE)
    _MC.update(slope=float(M["slope"]), centres={k: float(v) for k, v in M["centres"].items()})
    if set(_MC["centres"]) != {"typical", "easy", "paid", "high"} or not _MC["slope"] > 0:
        sys.exit("CHECK FAILED: %s needs a positive slope and centres for typical, easy, paid and high" % MODE_CHOICE_FILE)
    return _MC


def mode_choice_notes():
    """MODE_CHOICE_FILE's figures for the About text: the fit ("fit"), the ACS tract check ("check") and what a hard 1.5x
    cutoff gives ("cutoff_1_5")."""
    M = read(MODE_CHOICE_FILE)
    return {k: M[k] for k in ("fit", "check", "cutoff_1_5", "slope_rerun")}


def mode_choice_params():
    """mode_choice() for the page (convenience-map-core.js C.pTrip()): the slope, each driving choice's centre, and the
    trip types centred at high school's centre whatever the choice (STEP_KINDS)."""
    M = mode_choice()
    return {"slope": M["slope"], "centres": dict(sorted(M["centres"].items())), "high_kinds": sorted(STEP_KINDS)}


def option_of(cut):
    """The driving choice a cut names (OPTIONS); None is Typical."""
    return "typical" if cut is None else OPTIONS[cut]


def p_curve(r, centre):
    """The ratio curve: the share of people free to not drive a trip whose best non-car time is r times the drive's,
    1 / (1 + (r / centre) ^ slope), 0.5 at the centre (MODE_CHOICE_FILE)."""
    if r <= 0:
        return 1.0
    return 1.0 / (1.0 + (r / centre) ** mode_choice()["slope"])


def p_noncar(trip_type, t, car, option="typical"):
    """The share of people free to make a trip without the car, 0 to 1: p_curve() at the ratio of the quickest
    alternative on offer (t: {"walk", "bike", "transit"} minutes, None or absent where there's none) to car, the drive
    with parking, centred at the driving choice's centre (option: "typical", "easy", "paid"), or at high school's
    under every choice. 0 with no alternative or no drive."""
    if not car:
        return 0.0
    ts = [v for v in (t.get("walk"), t.get("bike"), t.get("transit")) if v is not None]
    if not ts:
        return 0.0
    C = mode_choice()["centres"]
    return p_curve(max(min(ts), 0.0) / car, C["high"] if trip_type in STEP_KINDS else C[option])


def comfort_pick(tl, car, trip_type, mode):
    """The comfortable bike or Muni figure a cell shows, from its minutes per band (BANDS: any street, then each of
    TIERS): the ride of the band that earns the trip its share (comfort_band()), else the fastest on any street.
    Bryan, 2026-12-04: "a route counts by its share comfortable (the share at its worst point), not pass or fail at
    70%", and "don't have a 70% cutoff for comfort"; the 70% tier's ride alone left the figure blank wherever no route
    clears 70% (most of the city, with quiet streets at 42% by bike)."""
    return tl[comfort_band(tl, car, trip_type, mode)]


def comfort_band(tl, car, trip_type, mode):
    """The index into BANDS of the route comfort_pick() shows: the band whose level times p_noncar() with that route
    alone on offer is largest (the more comfortable band on a tie), else ANY (0) where no band scores."""
    cf = getattr(tl, "cf", None) or BANDS
    cat = MODE_CAT[mode]
    best, top = 0, 0.0
    for q, t in enumerate(tl):   # any street first, then the tiers from the least to the most comfortable
        if t is None:
            continue
        v = min(cf[q] if cf[q] is not None else BANDS[q], NO_LIMIT_LEVEL) * p_noncar(trip_type, {cat: t}, car)
        if v > 0 and v >= top - 1e-12:
            best, top = q, max(v, top)
    return best


def tier_best(lists):
    """Per band, the fastest of several modes' per-band minutes (None where no mode has a route)."""
    return [min([t[q] for t in lists if t[q] is not None], default=None) for q in range(len(BANDS))]


def _routes(mode, tmins):
    """[(level, alternative, minutes)] for each band of a mode's tmins with a route: its level (tmins.cf's, else the
    band's floor, capped at NO_LIMIT_LEVEL) and the model's alternative it is (MODE_CAT)."""
    cf = getattr(tmins, "cf", None) or BANDS
    cat = MODE_CAT[mode]
    return [(min(cf[q] if cf[q] is not None else BANDS[q], NO_LIMIT_LEVEL), cat, t)
            for q, t in enumerate(tmins) if t is not None]


def mix_share(routes, trip_type, car, option="typical"):
    """The expected share of people a trip counts for, over routes [(level, alternative, minutes)]: a route of level L
    suits the L% of people least bothered by traffic (the levels nest, so whoever a route suits also finds every route
    of a higher level comfortable), and each person's chance of not driving is p_noncar() over the quickest walk,
    bike and Muni among the routes they're comfortable on. Integrated over people from the most to the least
    tolerant: sum over the distinct levels, high to low, of the slice of people between that level and the next one
    down times p_noncar() with the routes at that level or higher on offer."""
    if not routes or not car:
        return 0.0
    rs = sorted(routes, key=lambda x: -x[0])
    tot, best, p, k = 0.0, {}, 0.0, 0
    while k < len(rs):
        lv = rs[k][0]
        moved = False
        while k < len(rs) and rs[k][0] == lv:
            _l, a, t = rs[k]
            if a not in best or t < best[a]:
                best[a] = t
                moved = True
            k += 1
        if moved:
            p = p_noncar(trip_type, best, car, option)
        nxt = rs[k][0] if k < len(rs) else 0.0
        tot += (lv - max(nxt, 0.0)) * p
    return tot / 100.0


def tier_share(mode, tmins, car, trip_type, cut=None):
    """The expected share of people the trip counts for by one mode (tmins, one minute per band, any street first):
    best_share() with that mode alone on offer; 0 with no route."""
    if len(tmins) != len(BANDS):
        raise ValueError("tier_share() takes one minute per band (BANDS), got %d" % len(tmins))
    return best_share({mode: tmins}, car, trip_type, cut)


def best_share(lists, car, trip_type, cut=None):
    """The expected share of people with a trip that goes without the car, by any of several modes (lists: {mode:
    per-band minutes}, modes as MODE_CAT): mix_share() over every mode's routes together, so a ride adds the people
    comfortable on it to Muni's. cut names the driving choice (OPTIONS; None is Typical)."""
    if not car:
        return 0.0
    return mix_share([r for m, t in lists.items() for r in _routes(m, t)], trip_type, car, option_of(cut))


def hist_bin(lists, car, trip_type, cut=None):
    """tier_hist's bin for a trip: 0 where it counts for under half a percent (no route, or one far slower than the
    drive), else 1 plus the share's tens digit, capped at 10 (so 1 is under 10%, 10 is 90% or more)."""
    s = best_share(lists, car, trip_type, cut)
    if s < 0.005:
        return 0
    return 1 + min(9, int(s * 10 + 1e-9))


def transit_tiers(base, extra, levels=None):
    """A Muni trip's minutes per band (BANDS): on any street, R5's door-to-door minutes (base, its walks at our walking
    speed on any street already in them); at each tier, base plus the extra minutes its walk legs take on that tier's
    blocks (muni-walk.json, one per tier; walks count by time, so these are 0), None at a tier with no such walk. levels: each band's walk
    legs' level (muni-walk.json "levels"), else each band at its floor. extra None: no legs on file for the trip, so
    its walks aren't scored, every band keeps base and counts everyone."""
    if base is None:
        return Bands([None] * len(BANDS))
    if extra is None:
        return everyone([base] * len(BANDS))
    return with_any(base, [None if e is None or base + e > LIMIT_MIN else round(base + e, 1) for e in extra], levels)


def r5_tiers(m, any_min):
    """A commute outside SF timed by R5 (regional-work.json), per band: on any street R5's ride with no stress limit
    (any_min); its comfortable bike legs are by R5's own stress rule, which we read as the 70% tier's, so the trip
    counts at that tier and the ones below it [assumption]."""
    return with_any(any_min, [m if r <= COMFORT_PCT else None for r in TIERS])


def subset_shares(x, cut=COMPETITIVE):
    """A spread trip's expected share of its weighted trips with a competitive comfortable option among each subset of
    modes 1..7 (SUBSET_MODES bits), in thousandths: per trip, best_share() over the subset's modes."""
    pt, wt, car, kind = x["_pt"], x["_wt"], x["_per"]["car"], x["_kind"]
    out = []
    for mask in range(1, 8):
        ms = [m for m in subset_modes(mask) if m in pt]
        yes = sum(wt[j] * best_share({m: pt[m][j] for m in ms}, car[j], kind, cut) for j in range(len(wt)))
        out.append(round(1000 * yes / sum(wt)))
    return out


def subset_ratios(x):
    """A spread trip's middle ratio (spread()'s best_ratio: the trip at half the weight, ranked by its best comfortable
    option over the car) among each subset of modes 1..7, rounded to 2 places; None where the middle trip has none."""
    import math
    per, wt = x["_per"], x["_wt"]
    out = []
    for mask in range(1, 8):
        ms = [m for m in subset_modes(mask) if m in per]
        best = []
        for j in range(len(wt)):
            c = per["car"][j]
            v = min([per[m][j] for m in ms if per[m][j] is not None], default=None)
            best.append(v / c if v is not None and c else None)
        order = sorted(range(len(wt)), key=lambda j: math.inf if best[j] is None else best[j])
        acc, half, jm = 0, sum(wt) / 2.0, order[-1]
        for j in order:
            acc += wt[j]
            if acc >= half:
                jm = j
                break
        out.append(None if best[jm] is None else round(best[jm], 2))
    return out


def spread(per, wt, pt, kind):
    """A block's figures over many trips (work's commutes, high school's schools), each weighted. per: {mode: [minutes
    per trip]} at the 70% tier, "car" the car's full time; pt: {mode: [[minutes per tier] per trip]} for the comfortable
    modes. share: the weighted expected share with a competitive comfortable option (tier_share()); the minutes are the
    middle trip's by the 70% tier's best ratio."""
    import math
    carp = per["car"]
    best, bmin, bt = [], [], []
    for j in range(len(wt)):
        c = carp[j]
        opts = [per[m][j] for m in COMFORT_MODES if m in per and per[m][j] is not None]
        best.append(min(opts) / c if opts and c else None)
        bmin.append(min(opts) if opts else None)
        bt.append({m: pt[m][j] for m in COMFORT_MODES if m in pt})
    order = sorted(range(len(wt)), key=lambda j: math.inf if best[j] is None else best[j])
    acc, half, jm = 0, sum(wt) / 2.0, order[-1]
    for j in order:
        acc += wt[j]
        if acc >= half:
            jm = j
            break
    w = {m: per[m][jm] for m in per}
    w["n"] = sum(wt)
    w["best_ratio"] = best[jm]
    w["share"] = sum(n * best_share(b, c, kind, COMPETITIVE) for b, c, n in zip(bt, carp, wt)) / float(sum(wt))
    w["share_alt"] = {a: sum(n * best_share(b, c, kind, a) for b, c, n in zip(bt, carp, wt)) / float(sum(wt)) for a in ALT_CUTS}
    w["_pairs"] = [(c, b, n) for c, b, n in zip(carp, bt, wt)]
    w["_mid"] = jm
    w["_per"], w["_wt"], w["_best"], w["_pt"], w["_kind"] = per, wt, best, pt, kind
    return w


def bike_rule(bike, transit):
    """Bike + transit counts only when it beats transit without the bike (else None)."""
    if bike is None or transit is None:
        return bike
    return None if bike >= transit else bike


BIKE_KEY = re.compile(r"^bike(_c|_t\d+)?$")


def bike_start(d):
    """d (routes.json, tiers.json, high.json, nth.json or assigned.json) with BIKE_START_MIN added to
    every ride's minutes, in place: the lists and numbers under a key named bike, bike_c or bike_t<tier>, anywhere in d. nth.json's
    "d" (place indexes) and "params" are left alone; a 0 (a trip to one's own corner) and a null stay as they are, and a
    ride pushed past LIMIT_MIN becomes null, as one the search didn't list."""
    def add(x):
        if isinstance(x, list):
            return [add(v) for v in x]
        if isinstance(x, (int, float)) and not isinstance(x, bool) and x > 0:
            v = round(x + BIKE_START_MIN, 1)
            return v if v <= LIMIT_MIN else None
        return x

    def visit(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if k in ("d", "params"):
                    continue
                if BIKE_KEY.match(k) and not isinstance(v, dict):
                    o[k] = add(v)
                else:
                    visit(v)
        elif isinstance(o, list):
            for v in o:
                visit(v)
    visit(d)
    return d


REGIONAL_BIKE = ("bike", "bike_c", "bike_transit", "bike_transit_c", "bike_transit_bike", "bike_transit_bike_c")


def read_min(p):
    """read(), with BIKE_START_MIN on every ride (bike_start()) and --profile all-ages' farthest walk and ride applied
    to the minutes (lib/all_ages.py cap_minutes())."""
    d = bike_start(read(p))
    if not AA:
        return d
    from lib import all_ages
    return all_ages.cap_minutes(d, AA["caps"])


def build():
    import math
    R, Tr = read_min(ROUTES), read(TRANSIT)
    HM, HS = read_min(HIGH), read(HIGH_SCHOOLS)
    scenario_check_walk(R, HM)
    if HM["geoid"] != R["geoid"] or HS["geoid"] != R["geoid"] or HM["schools"] != HS["schools"]:
        sys.exit("CHECK FAILED: high.json or high-schools.json lists other blocks or schools")
    zone = PARKING == "zone"
    if zone and not ("t_orig" in HM and "t_dest" in R["work"]):
        sys.exit("CHECK FAILED: high.json or routes.json has no zone terminal times (rerun --high and --routes)")
    TOR = HM["t_orig"] if zone else None

    def home_end(bi, k=None):
        """Minutes added at the home end: the block's zone TERMINAL, or half the flat figure (none for a flat drop-off)."""
        if zone:
            return TOR[bi]
        return car_access(k) / 2.0 if k is not None else CAR_ACCESS_MIN / 2.0
    TO = read(OUT / "transit-only.json")
    if TO["geoid"] != R["geoid"] or len(TO["work"]) != len(R["work"]["pairs"]):
        sys.exit("CHECK FAILED: transit-only.json lists other blocks or commute pairs")
    global MADJ
    MADJ = None
    if MUNI_WAITS != "schedule":
        MADJ = read(MUNI_ADJUST)
        if MADJ["params"]["gtfs_sha256"] != TO["params"]["gtfs_sha256"] or set(MADJ["near"]) != set(TO["near"]):
            sys.exit("CHECK FAILED: muni-adjust.json was made from another transit-only.json (rerun muni-actual-waits.py)")
        if MADJ["high"] is None or MADJ["work"] is None:
            sys.exit("CHECK FAILED: muni-adjust.json has no high school or commute legs (run --muni-legs, then muni-actual-waits.py)")
    if R["geoid"] != Tr["geoid"]:
        sys.exit("routes.json and transit.json list different blocks")
    geoids, pop = R["geoid"], R["pop"]
    C = read(COMMUTES)
    bg_ids = C["bg"]
    # commute pairs grouped by home block group
    pairs = R["work"]["pairs"]
    by_home = {}
    for i, (o, _w, n) in enumerate(pairs):
        by_home.setdefault(bg_ids[o], []).append((i, n))
    modes = ["car", "transit", "walk", "walk_c", "bike", "bike_c"]
    RW = read(REGIONAL) if REGIONAL.exists() else None
    rby_home = {}
    if RW is not None:
        for r, (o, _w, n) in enumerate(RW["pairs"]):
            rby_home.setdefault(bg_ids[o], []).append(r)
    # every tier's minutes (routes(), high_minutes(), nth_minutes()) and each Muni trip's walk legs (muni_walk())
    # every routing step's car on this file's car rule, and few snap nodes left to the undirected fallback
    for name, rule in (("routes.json", R["params"].get("car_rule")), ("high.json", HM.get("car_rule")),
                       ("nth.json", read(NTH_FILE).get("car_rule") if NTH_FILE.exists() else car_rule()),
                       ("assigned.json", read(ASSIGNED).get("car_rule") if ASSIGNED.exists() else car_rule())):
        if rule is None or {k: rule.get(k) for k in car_rule()} != car_rule():
            sys.exit("CHECK FAILED: %s was driven under another car rule (rerun --routes, --high, --nth, --assigned)" % name)
        if rule.get("fallback_median", 0) > CAR_FALLBACK_MAX * rule.get("snap_nodes", 1):
            sys.exit("CHECK FAILED: %s: in the median search %d snap nodes took the undirected drive, over %d%%" % (
                name, rule["fallback_median"], 100 * CAR_FALLBACK_MAX))
    if R["params"].get("tiers") != TIERS or HM.get("tiers") != TIERS or HM.get("bike_c_rule") != BIKE_C_RULE:
        sys.exit("CHECK FAILED: routes.json or high.json has no tiers (rerun --routes and --high)")
    TI = read_min(TIERS_FILE)   # the all-ages caps apply to every tier's minutes too
    if TI["geoid"] != R["geoid"] or TI["tiers"] != TIERS or TI["kinds"] != PLACES:
        sys.exit("CHECK FAILED: tiers.json lists other blocks, tiers or kinds (rerun --routes)")
    MW = read(MUNI_WALK)
    if MW["tiers"] != TIERS or MW["params"]["gtfs_sha256"] != TO["params"]["gtfs_sha256"]:
        sys.exit("CHECK FAILED: muni-walk.json was made from other tiers or another transit-only.json (rerun --muni-walk)")
    if MW["params"].get("walk_rule") != walk_rule():
        sys.exit("CHECK FAILED: muni-walk.json scored walks under another walk rule (rerun --muni-walk)")
    unscored = {"high": 0, "work": 0}   # Muni trips with no legs on file: their walks aren't scored
    HHM, HTO, HMADJ, HMW = high_inputs(TRIP_PERIOD, (HM, TO, MADJ, MW), R["geoid"])
    if any(k in NTH for k, _l in EXTRA):
        if not NTH_FILE.exists():
            sys.exit("CHECK FAILED: no %s for the third-nearest kinds (run --nth)" % NTH_FILE)
        NT = read_min(NTH_FILE)
        if NT["geoid"] != R["geoid"] or NT["n"] != NTH or NT.get("tiers") != TIERS:
            sys.exit("CHECK FAILED: nth.json lists other blocks, another NTH or no tiers (rerun --nth)")

    def near(k, bi, x, wt_tiers, bt_tiers, wt_cf, bt_cf):
        """A nearest-place cell's per-band minutes ("_t", any street first, with each band's route level) and its 70%
        tier's transit."""
        on = x["transit"] is not None
        tt = transit_tiers(x["transit"], MW["near"][k][bi] if on else None, MW["levels"]["near"][k][bi] if on else None)
        x["_t"] = {"transit": tt, "walk_c": with_any(x["walk"], wt_tiers, wt_cf),
                   "bike_c": with_any(x["bike"], bt_tiers, bt_cf)}
        for m in ("walk_c", "bike_c"):   # the any-street route is never slower than the 10% tier's (same search run)
            a0, t10 = x["_t"][m][0], x["_t"][m][1]
            if t10 is not None and (a0 is None or a0 > t10 + 0.15):
                slow_any.append("%s %s %s: any street %s, 10%% tier %s" % (geoids[bi], k, m, a0, t10))
        # Muni shows the trip of its most comfortable competitive band, as the bike does (comfort_pick()), else R5's
        # trip on any street: the 70% tier's alone left Muni blank wherever a walk leg had no 70% path (the corpus
        # audit, 2026-12-06: 120 Hancock St to the 22nd St Caltrain station)
        x["transit"] = comfort_pick(tt, x["car"], k, "transit")
        x["_wq"] = x["bike_c"] is not None and x["walk_c"] is not None and x["bike_c"] >= x["walk_c"]
    blocks, slow_any = [], []
    for bi, g in enumerate(geoids):
        mins = {}
        for ki, k in enumerate(PLACES):
            if k == "high":
                # the schools this block's zip sends SFUSD 9-12 students to, weighted by those students
                dist = HS["zips"].get(HS["block_zip"][bi] or "", [])
                if not dist:
                    mins[k] = None
                    continue
                js, wt = [j for j, _n in dist], [n for _j, n in dist]
                hh = HHM["minutes"]   # the 8 AM bell's trips in every period (high_inputs())
                hc = [hh["car_moving"][bi][j] for j in js]
                per = {"car": [None if c is None else round(c + (home_end(bi) if zone else 0.0), 1) for c in hc],
                       "transit": [tpair(HTO["high"][bi][j], HMADJ and HMADJ["high"][bi][j]) for j in js],
                       **{m: [hh[m][bi][j] for j in js] for m in ("walk", "walk_c", "bike", "bike_c")}}
                HT = HHM["minutes_t"]
                pt = {"walk_c": [with_any(w, HT["walk"][bi][j], HT[CF % "walk"][bi][j]) for w, j in zip(per["walk"], js)],
                      "bike_c": [with_any(b, HT["bike"][bi][j], HT[CF % "bike"][bi][j]) for b, j in zip(per["bike"], js)],
                      "transit": []}
                for t, j in zip(per["transit"], js):
                    ex = HMW["high"].get("%d|%d" % (bi, j)) if t is not None else None
                    unscored["high"] += t is not None and "%d|%d" % (bi, j) not in HMW["high"]
                    pt["transit"].append(transit_tiers(t, ex, HMW["levels"]["high"].get("%d|%d" % (bi, j))))
                per["transit"] = [comfort_pick(tl, c, "high", "transit") for tl, c in zip(pt["transit"], per["car"])]
                x = spread(per, wt, pt, "high")
                x["school"] = js[x["_mid"]]
                hm = hc[x["_mid"]]   # the middle school's drive, for the sensitivity rows
                x["_c0"], x["_c1"] = hm, None if hm is None else hm + (home_end(bi) if zone else 0.0)
                x["_js"] = js
                # Bryan, 2026-12-02: count students, not blocks: per mode, the share of the block's students whose
                # trip counts on the ratio curve against the drop-off drive ("best", the best comfortable option)
                x["_msh"], x["_msh_alt"] = {}, {a: {} for a in ALT_CUTS}
                for m in ("best", "transit", "walk", "walk_c", "bike", "bike_c"):
                    yes, yes_alt = 0.0, {a: 0.0 for a in ALT_CUTS}
                    for j in range(len(js)):
                        c = per["car"][j]
                        # the fastest walk and ride on any street have no tiers: everyone or no one
                        tls = ({q: pt[q][j] for q in pt} if m == "best" else {m: pt[m][j]} if m in pt
                               else {m: everyone([per[m][j]] * len(BANDS))})
                        yes += wt[j] * best_share(tls, c, "high", COMPETITIVE)
                        for a in ALT_CUTS:
                            yes_alt[a] += wt[j] * best_share(tls, c, "high", a)
                    x["_msh"][m] = yes / sum(wt)
                    for a in ALT_CUTS:
                        x["_msh_alt"][a][m] = yes_alt[a] / sum(wt)
                # the parking rows (sens below) on the headline's own basis: every school the zip sends students to,
                # at ALT_CUT. A drop-off parks at no school, so "dest" is "0.0" and "home" is the headline's drive
                x["_sens"] = {}
                for acc in ("0.0", "home", "dest"):
                    yes = 0.0
                    for j in range(len(js)):
                        c = hc[j]
                        if c is not None and acc == "home":
                            c = round(c + (home_end(bi) if zone else 0.0), 1)
                        yes += wt[j] * best_share({q: pt[q][j] for q in pt}, c, "high", ALT_CUT)
                    x["_sens"][acc] = yes / sum(wt)
                mins[k] = x
                continue
            # the drive to the nearest place on the map's own car rule (high.json, car_moving_min()); for a school,
            # SFUSD's own (dest_types())
            mv = HM["daily"][k]["car_moving"][bi]
            if zone:
                ct = HM["daily"][k]["car_term"][bi]
                car = None if mv is None or ct is None else round(ct + home_end(bi), 1)
            else:
                car = None if mv is None else round(mv + car_access(k), 1)
            mins[k] = {"car": car, "transit": tnear(TO, k, bi), "_c0": mv, "_c1": None if mv is None else mv + home_end(bi, k),
                       **{m: R["minutes"][m][bi][ki] for m in ("walk", "walk_c", "bike", "bike_c")}}
            near(k, bi, mins[k], TI["minutes"]["walk"][bi][ki], TI["minutes"]["bike"][bi][ki],
                 TI["minutes"][CF % "walk"][bi][ki], TI["minutes"][CF % "bike"][bi][ki])
        for k, _l in EXTRA:
            X = NT["kinds"][k] if k in NTH else HM["extra"][k]   # a third-nearest kind: each mode to its own NTH-nearest
            mv = X["car_moving"][bi]
            if zone:
                car = None if X["car_term"][bi] is None else round(X["car_term"][bi] + home_end(bi), 1)
            else:
                car = None if mv is None else round(mv + car_access(k), 1)
            mins[k] = {"car": car, "transit": tnear(TO, k, bi), "_c0": mv, "_c1": None if mv is None else mv + home_end(bi, k),
                       **{m: X[m][bi] for m in ("walk", "walk_c", "bike", "bike_c")}}
            XT = X["tiers"]
            near(k, bi, mins[k], XT["walk"][bi], XT["bike"][bi], XT[CF % "walk"][bi], XT[CF % "bike"][bi])
        home = by_home.get(g[:12], [])
        rhome = rby_home.get(g[:12], [])
        if home or rhome:
            ix, wt = [i for i, _n in home], [n for _i, n in home]
            wmv = [R["work"]["car_moving"][i] for i in ix]
            carp = [None if c is None else c + (home_end(bi) + R["work"]["t_dest"][i] if zone else CAR_ACCESS_MIN) for c, i in zip(wmv, ix)]
            per = {"car": carp, "transit": [0.0 if R["work"]["car_moving"][i] == 0 else tpair(TO["work"][i], MADJ and MADJ["work"][i]) for i in ix],
                   **{m: [R["work"][m][i] for i in ix] for m in ("walk", "walk_c", "bike", "bike_c")},
                   "bt_c": [None] * len(ix), "btb_c": [None] * len(ix)}
            TW = TI["work"]
            pt = {"walk_c": [with_any(w, TW["walk"][i], TW[CF % "walk"][i]) for w, i in zip(per["walk"], ix)],
                  "bike_c": [with_any(b, TW["bike"][i], TW[CF % "bike"][i]) for b, i in zip(per["bike"], ix)],
                  "transit": [], "bt_c": [[None] * len(BANDS) for _i in ix], "btb_c": [[None] * len(BANDS) for _i in ix]}
            for t, i in zip(per["transit"], ix):
                ex = MW["work"].get(str(i)) if t else None
                unscored["work"] += bool(t) and str(i) not in MW["work"]
                pt["transit"].append(transit_tiers(t, ex, MW["levels"]["work"].get(str(i))))
            per["transit"] = [comfort_pick(tl, c, "work", "transit") for tl, c in zip(pt["transit"], per["car"])]
            # commutes to the other eight counties: R5's times there (no walk-only trip, bike comfort by R5's stress)
            for r in rhome:
                # outside SF there's no zone TERMINAL in LAND_USE, so the far end takes SF's median [assumption]
                per["car"].append(None if RW["car_moving"][r] is None else round(RW["car_moving"][r] + (home_end(bi) + terminal()["median"] if zone else CAR_ACCESS_MIN), 1))
                wmv.append(RW["car_moving"][r])
                per["transit"].append(RW["transit"][r])
                per["walk"].append(None); per["walk_c"].append(None)
                per["bike"].append(RW["bike"][r]); per["bike_c"].append(RW["bike_c"][r])
                per["bt_c"].append(bike_rule(RW["bike_transit_c"][r], RW["transit"][r]))
                per["btb_c"].append(bike_rule(RW["bike_transit_bike_c"][r], RW["transit"][r]))
                wt.append(RW["pairs"][r][2])
                # R5's Muni and regional transit legs come with no walk legs on file: every tier keeps its minutes
                pt["transit"].append(transit_tiers(RW["transit"][r], None))
                pt["walk_c"].append([None] * len(BANDS))
                # any street: R5's ride with no stress limit, and bike + transit with it under the same bike_rule()
                pt["bike_c"].append(r5_tiers(per["bike_c"][-1], per["bike"][-1]))
                pt["bt_c"].append(r5_tiers(per["bt_c"][-1], bike_rule(RW["bike_transit"][r], RW["transit"][r])))
                pt["btb_c"].append(r5_tiers(per["btb_c"][-1], bike_rule(RW["bike_transit_bike"][r], RW["transit"][r])))
            mins["work"] = spread(per, wt, pt, "work")
            mins["work"]["_c01"] = [(None, None) if c is None else (c, c + home_end(bi)) for c in wmv]
            mins["work"]["_ix"] = ix
            mins["work"]["_rix"] = rhome
        else:
            mins["work"] = None
        blocks.append(mins)
    if slow_any:
        sys.exit("CHECK FAILED: %d nearest-place trips' any-street route is slower than the 10%% tier's, e.g. %s"
                 % (len(slow_any), slow_any[0]))
    # each spread trip's destinations, for the page's tap (write_routes)
    rnd2 = lambda b: None if b is None else round(b, 2)  # noqa: E731
    sp = {"high": [], "work": {}}
    tm = ["car", "transit", "walk", "walk_c", "bike", "bike_c"]

    def sp_per(x):   # a spread's minutes with each trip's comfortable bike figure as the cells' (comfort_pick());
        per = dict(x["_per"])   # a copy, so subset_ratios() keeps reading the 70% tier
        pt = x["_pt"].get("bike_c")
        if pt is not None:
            per["bike_c"] = [comfort_pick(pt[t], per["car"][t], x["_kind"], "bike_c") for t in range(len(pt))]
        return per
    for g, mins in zip(geoids, blocks):
        x = mins["high"]
        xp = None if x is None else sp_per(x)
        sp["high"].append(None if x is None else [[j, n] + [xp[m][t] for m in tm] + [rnd2(x["_best"][t])]
                                                  for t, (j, n) in enumerate(zip(x["_js"], x["_wt"]))])
        x = mins["work"]
        if x is not None and g[:12] not in sp["work"]:
            ns = len(x["_ix"])
            xp = sp_per(x)
            sp["work"][g[:12]] = [[pairs[i][1], n] + [xp[m][t] for m in tm] + [rnd2(x["_best"][t])]
                                  + [x["_per"][m][t] for m in WORK_EXTRA]
                                  for t, (i, n) in enumerate(zip(x["_ix"], x["_wt"][:ns]))]
            # outside SF: [lon, lat, commuters, label, minutes by mode..., best, bt_c, btb_c], drawn where they are
            sp.setdefault("work_out", {})[g[:12]] = [
                RW["work_pt"][RW["pairs"][r][1]] + [x["_wt"][ns + q], RW["work_county"][RW["pairs"][r][1]] + " County"]
                + [xp[m][ns + q] for m in tm] + [rnd2(x["_best"][ns + q])] + [x["_per"][m][ns + q] for m in WORK_EXTRA]
                for q, r in enumerate(x["_rix"])]
    from lib.stable import write_json
    write_json(str(OUT / "spread.json"), sp, separators=(",", ":"), sort_keys=True)
    # the per-block arrays the page draws
    out_rows = []
    wq = []   # per block, a bit per trip type (KINDS order) whose comfortable walk is as quick as its comfortable ride
    # tshare[cut][kind]: per block, the expected share in percent with each subset of modes 1..7 checked (SUBSET_MODES
    # bits: 1 Muni, 2 bike, 4 walk; best_share() over the subset), None for no cell. Shares don't combine by taking
    # the largest, since a ride adds the people comfortable on it to Muni's, so the page reads its subset's own
    CUTS = (COMPETITIVE,) + ALT_CUTS
    tshare = {"%g" % c: {k: [] for k, _l in KINDS if k not in SPREAD} for c in CUTS}
    tiers_hist = {m: [0] * (len(BANDS) + 1) for m in ("best", "transit", "walk_c", "bike_c")}   # residents x kind, by competitive bands
    for bi, mins in enumerate(blocks):
        row = []
        for k, _label in KINDS:
            if k not in SPREAD:
                x = mins[k]
                for c in CUTS:
                    tshare["%g" % c][k].append(None if x is None else
                                               [round(100 * best_share({m: x["_t"][m] for m in subset_modes(mask) if m in x["_t"]}, x["car"], k, c))
                                                for mask in range(1, 8)])
                if x is not None:
                    for m in tiers_hist:
                        tls = x["_t"] if m == "best" else {m: x["_t"][m]}
                        tiers_hist[m][hist_bin(tls, x["car"], k, None)] += pop[bi]
            x = mins[k]
            if x is None:
                row.append(None)
                continue
            vals = [x[m] for m in modes]
            # bike_c shows the ride of its most comfortable competitive band (comfort_pick()), not the 70% tier's
            tl = x["_t"]["bike_c"] if "_t" in x else (x["_pt"]["bike_c"][x["_mid"]] if "_pt" in x and "_mid" in x else None)
            if tl is not None:
                vals[modes.index("bike_c")] = comfort_pick(tl, x["car"], k, "bike_c")
            # the ratio the block's table prints beside "Best option": the quickest option the cell shows (the bike as
            # picked above; for work, bike to Muni too) over the drive, so it is that option's own. Display only: the
            # shading and every share read tshare. It once took the 70% tier's quickest, so a ride under 70% named
            # as the best option sat beside Muni's ratio (Bryan, 2026-12-14).
            shown = [vals[modes.index(m)] for m in ("transit", "walk_c", "bike_c")] + ([x.get(m) for m in WORK_EXTRA] if k == "work" else [])
            shown = [v for v in shown if v is not None]
            car = vals[modes.index("car")]
            br = round(min(shown) / car, 2) if shown and car else None
            row.append(vals + [br] + ([x["n"], round(x["share"], 3)] if k in SPREAD else [])
                       + ([x.get(m) for m in WORK_EXTRA] if k == "work" else []))
        out_rows.append(row)
        wq.append(sum(1 << j for j, (k, _l) in enumerate(KINDS) if mins[k] is not None and mins[k].get("_wq")))
    # How much the parking minutes decide it: each trip type's share with none added to the car ("0.0"), with the
    # home end's only ("home") and with the far end's only ("dest", the full drive less the home end). High school is
    # scored per student over every school, as its headline is (x["_sens"], filled in below once students are known)
    sens = {}
    for acc in ("0.0", "home", "dest"):
        row = {}
        for k in [k for k, _l in KINDS if k not in ("work", "high")]:
            y = n = 0
            for p, mins, g in zip(pop, blocks, geoids):
                x = mins[k]
                if x is None:
                    continue
                n += p
                if x["car"] is None:
                    continue
                c = (x["_c0"] if acc == "0.0" else x["_c1"] if acc == "home"
                     else None if x["_c0"] is None else x["car"] - (x["_c1"] - x["_c0"]))
                y += p * best_share(x["_t"], c, k, COMPETITIVE)
            row[k] = round(100.0 * y / n)
        y = n = 0
        seen = set()
        for g, mins in zip(geoids, blocks):
            if g[:12] in seen or mins["work"] is None:
                continue
            seen.add(g[:12])
            for (c, b, w), (c0, c1) in zip(mins["work"]["_pairs"], mins["work"]["_c01"]):
                n += w
                cc = (c0 if acc == "0.0" else c1 if acc == "home"
                      else None if c is None or c0 is None else c - (c1 - c0))
                y += w * best_share(b, cc, "work", COMPETITIVE)
        row["work"] = round(100.0 * y / n)
        sens[acc] = row
    # Work by commuter, each home block group once
    seen, wy, wy_alt, wn = set(), 0.0, {a: 0.0 for a in ALT_CUTS}, 0
    for g, mins in zip(geoids, blocks):
        if mins["work"] is not None and g[:12] not in seen:
            seen.add(g[:12])
            wy += mins["work"]["share"] * mins["work"]["n"]
            for a in ALT_CUTS:
                wy_alt[a] += mins["work"]["share_alt"][a] * mins["work"]["n"]
            wn += mins["work"]["n"]
    rtot = 0 if RW is None else sum(n for _o, _w, n in RW["pairs"])
    if wn != sum(n for _o, _w, n in pairs) + rtot:
        sys.exit("CHECK FAILED: work commuters %d vs the pairs' %d" % (wn, sum(n for _o, _w, n in pairs) + rtot))
    if len(Tr["work"]) != len(pairs):
        sys.exit("CHECK FAILED: transit.json has %d work pairs, routes.json %d" % (len(Tr["work"]), len(pairs)))
    daily = read(DAILY)
    # high school students per block: its zip's SFUSD 9-12 students shared out by residents
    zpop = {}
    for bi, g in enumerate(geoids):
        zpop[HS["block_zip"][bi]] = zpop.get(HS["block_zip"][bi], 0) + pop[bi]
    stud, msh = [], {m: [] for m in ("best", "transit", "walk", "walk_c", "bike", "bike_c")}
    msh_alt = {a: {m: [] for m in msh} for a in ALT_CUTS}
    hsens = {acc: [0.0, 0.0] for acc in sens}
    for bi, mins in enumerate(blocks):
        x = mins["high"]
        if x is None:
            stud.append(None)
            for m in msh:
                msh[m].append(None)
                for a in ALT_CUTS:
                    msh_alt[a][m].append(None)
            continue
        stud.append(round(x["n"] * pop[bi] / zpop[HS["block_zip"][bi]], 2) if zpop[HS["block_zip"][bi]] else 0)
        for acc in sens:
            hsens[acc][0] += stud[-1] * x["_sens"][acc]
            hsens[acc][1] += stud[-1]
        for m in msh:
            msh[m].append(round(x["_msh"][m], 3))
            for a in ALT_CUTS:
                msh_alt[a][m].append(round(x["_msh_alt"][a][m], 3))
    for acc in sens:
        sens[acc]["high"] = round(100.0 * hsens[acc][0] / hsens[acc][1])
        sens[acc] = {k: sens[acc][k] for k, _l in KINDS}
    # every cut-dependent figure again at each of ALT_CUTS, for the driving choices' centres, under alt_key(cut): the
    # count of trip types, high school's per-mode student shares, work's per-block share and citywide share, the
    # mode-subset shares
    # the headline figures at the default cuts (high school ALT_CUT, others COMPETITIVE), every mode checked: expected
    # residents (students for high school, commuters for work), each block's people times its share
    headline = {}
    for k, _l in KINDS:
        if k == "work":
            headline[k] = round(wy)
        elif k == "high":
            headline[k] = round(sum((st or 0) * (sh or 0) for st, sh in zip(stud, msh_alt[ALT_CUT]["best"])))
        else:
            c = "%g" % (ALT_CUT if k in ALT_CUT_KINDS else COMPETITIVE)
            headline[k] = round(sum(p * v[6] / 100.0 for p, v in zip(pop, tshare[c][k]) if v is not None))   # every mode
    # work is never counted at ALT_CUT (2x is high school's cut only), so that block carries no work share: a 2x work
    # figure overstates how many commuters have a competitive trip (the 2026-12-09 review)
    alt = {alt_key(a): dict({"cut": a, "high_share": msh_alt[a],
                             "subsets": {k: [None if b[k] is None else subset_shares(b[k], a) for b in blocks] for k in ("work", "high")}},
                            **({} if a == ALT_CUT else {
                                "work_share": [None if b["work"] is None else round(b["work"]["share_alt"][a], 3) for b in blocks],
                                "work_commuter_share": round(wy_alt[a] / wn, 6)}))
           for a in ALT_CUTS}
    return dict(alt, **{
        "school": {"high": {"students": stud, "share": msh}},
        # the overview's mode checkboxes (Muni, Bike, Walk): for each spread trip, each block's share of its trips with
        # a competitive option among the checked modes, per subset (subset_shares()), in thousandths; subset_ratio, its middle trip's ratio (subset_ratios())
        "subsets": {k: [None if b[k] is None else subset_shares(b[k]) for b in blocks] for k in ("work", "high")},
        "subset_ratio": {"work": [None if b["work"] is None else subset_ratios(b["work"]) for b in blocks]},   # high is coloured by its shares
        # elementary and middle timed to the assigned school beside the nearest (assigned_shares()), not drawn
        "assigned": assigned_shares(geoids, pop, blocks, home_end),
        "work_commuter_share": round(wy / wn, 6),
        "sf_to_sf_jobs": C["lodes"]["sf_to_sf_jobs"],
        "sensitivity": sens,
        "kinds": KINDS, "modes": modes, "geoid": geoids, "pop": pop, "rows": out_rows, "walk_quicker": wq,
        # Golden Gate Park's entry points (park_places()), so a test can check none is in the Panhandle
        "ggp_entries": [[x, y] for x, y, _n in extra_pts("ggp")],
        "tshare": tshare, "tiers": TIERS, "bands": BANDS, "headline": headline,
        # residents x nearest-place kinds by their share at 1.5x (high school 2x), per mode (hist_bin()): index 0 is
        # no competitive route, 1 a route under 10% comfortable, 10 one at 90% or more
        "tier_hist": tiers_hist, "muni_walk_unscored": unscored, "muni_walk_unrouted_legs": MW["unrouted_legs"],
        "high_mid": [None if b["high"] is None else b["high"]["school"] for b in blocks],
        "high_schools": HS["schools"], "high_no_site": HS["no_site"], "high_students": HS["students"],
        "high_enrolled": HS["enrolled"],
        "extra_counts": dict({k: len(extra_pts(k)) for k, _l in EXTRA},
                             **{k + "_parks": len({n for _x, _y, n in extra_pts(k)}) for k in PARK_ACRES},
                             clinic_all=len(read(EXTRA_PLACES).get("_clinic_all", [])),
                             **{k + "_spots": NT["kinds"][k]["spots"] for k in NTH}),
        "nth": NTH,
        "params": {"walk_fpm": WALK_FPM, "ride_mph": RIDE_MPH, "comfort_pct": COMFORT_PCT, "limit_min": LIMIT_MIN,
                   "bike_hills": bike_hills_params(),
                   "tier_w": TIER_W, "p_competitive": "ratio_curve", "mode_choice": mode_choice_params(), "mode_choice_source": MODE_CHOICE_SOURCE, "bike_start_min": BIKE_START_MIN,
                   "corner_waits": corner_waits_params(), "share_rule": SHARE_RULE,
                   "car_a_min": CAR_A_MIN, "car_move_mph": CAR_MOVE_MPH, "car_oneway": True,
                   "car_speeds": CAR_SPEEDS, "car_champ_b": CAR_CHAMP_B,
                   "car_access_min": CAR_ACCESS_MIN, "parking": PARKING, "terminal": HM.get("terminal"),
                   "no_parking": sorted(NO_PARKING), "park_source": PARK_SOURCE, "competitive": COMPETITIVE,
                   "competitive_source": COMPETITIVE_SOURCE, "transit": TO["params"], "routes": R["params"],
                   "router_inputs": {n: {k: v[k] for k in ("inputs", "inputs_read") if k in v}
                                     for n, v in (("legs", MW["params"]), ("assigned", assigned_params()))},
                   "period": {"id": TRIP_PERIOD, "label": PERIOD_LABEL[TRIP_PERIOD], "depart": "%02d:%02d" % DEPART_HHMM},
                   **({} if MUNI_WAITS == "schedule" else {"muni_waits": {"setting": MUNI_WAITS, "adjust": MADJ["params"]}})},
        "t_orig": TOR,   # each block's home-end parking and walk minutes (zone TERMINAL), for the panel note
        "residents": sum(pop), "census_residents": daily["residents"],
        "commuters": sum(n for _o, _w, n in pairs) + rtot, "commuters_sf": sum(n for _o, _w, n in pairs),
        "commuters_regional": rtot,
    })


def input_checks(p):
    """What's wrong with the files R5 read for a map.json, from its params: each routing step's own record against the
    files it's labelled with (lib/r5_inputs.py problems()), and every step on the same files."""
    from lib import r5_inputs
    steps = {**{"legs": {}, "assigned": {}}, **(p.get("router_inputs") or {}), "transit": p.get("transit") or {}}
    bad = [b for n in sorted(steps) for b in r5_inputs.problems(steps[n], n)]
    if len({json.dumps(s.get("inputs_read"), sort_keys=True) for s in steps.values()}) > 1:
        bad.append("the routing steps read different files: %s" % json.dumps(
            {n: s.get("inputs_read") for n, s in steps.items()}, sort_keys=True))
    return bad


def checks(d):
    bad = input_checks(d["params"])
    if d["residents"] != d["census_residents"]:
        bad.append("residents %d vs the Census total %d" % (d["residents"], d["census_residents"]))
    if len(set(d["geoid"])) != len(d["geoid"]):
        bad.append("a block listed twice")
    modes = d["modes"]
    ci = {m: modes.index(m) for m in modes}
    for g, row in zip(d["geoid"], d["rows"]):
        for (k, _l), x in zip(d["kinds"], row):
            if x is None:
                continue
            if k not in SPREAD and x[ci["car"]] is None:
                bad.append("%s %s: no car minutes" % (g, k))
            for v in x[:len(modes)]:
                if v is not None and not 0 <= v <= (REGIONAL_LIMIT_MIN if k == "work" else LIMIT_MIN) + max(CAR_ACCESS_MIN, 2 * 10.0):   # two capped TERMINAL ends at most
                    bad.append("%s %s: minutes %s out of range" % (g, k, v))
            for m in ("walk", "bike"):
                f, c = x[ci[m]], x[ci[m + "_c"]]
                if k not in SPREAD and f is not None and c is not None and c < f - 0.15:
                    bad.append("%s %s: comfortable %s %s faster than fastest %s" % (g, k, m, c, f))
        if len(bad) > 20:
            break
    return bad


def write_html(d):
    map_head = subprocess.run(
        ["node", "--input-type=module", "-e",
         "const m = await import(%s); process.stdout.write(m.MAP_HEAD);" % json.dumps(str(ROOT / "site/src/maplibre.mjs"))],
        check=True, capture_output=True, text=True, env={k: v for k, v in os.environ.items() if k != "GOOGLE_MAPS_KEY"}).stdout
    layout_css = subprocess.run(
        ["node", "--input-type=module", "-e",
         "import fs from 'node:fs'; const s = fs.readFileSync(%s, 'utf8'); const m = s.match(/:root\\s*\\{[^}]*\\}/); process.stdout.write(m ? m[0] : '');"
         % json.dumps(str(ROOT / "site/src/layout.mjs"))], check=True, capture_output=True, text=True).stdout
    seq_key = subprocess.run(   # the site's sequential key (site/src/seq-key.mjs), which the core's binned keys draw
        ["node", "--input-type=module", "-e",
         "const m = await import(%s); process.stdout.write(m.SEQ_KEY_HEAD);" % json.dumps(str(ROOT / "site/src/seq-key.mjs"))],
        check=True, capture_output=True, text=True).stdout
    daily = read(DAILY)
    sd = read(ROOT / "site/data/supervisor-districts.json")

    def page_of(dd):
        """A build's page data: map.json less its private keys, with its data date and About."""
        pg = {k: v for k, v in dd.items() if not k.startswith("_")}
        # the curve's description is this code's, not the build's copy of it: an --html run over an older map.json
        # still names the method as it now reads
        pg["params"] = dict(dd["params"], mode_choice_source=MODE_CHOICE_SOURCE)
        tp = dd["params"]["transit"]
        pg["updated"] = {"transit_read": tp.get("gtfs_fetched") or "unknown", "service": tp["departure"][:10]}
        pg["lede"], pg["lede_figures"] = lede(dd)
        pg["about"] = about(dd) + (
            '<p>Where: a district view counts the residents of the blocks whose centre falls in that supervisor '
            'district (<a href="%s">%s</a>, rows updated %s, read %s). Work counts commuters by their home block '
            'group.</p>' % (sd["dataset"], sd["source"], sd["rowsUpdatedAt"], sd["read"])) + PERIOD_NOTE
        if SITE:   # no routes on the site (the docstring says why)
            drawn = pg["about"].index("The map draws the route")
            pg["about"] = (pg["about"][:drawn] + "This draft doesn't draw the route, or the circle for each work or high "
                           "school destination: those files are too large for the site for now. "
                           + pg["about"][pg["about"].index("The share line counts"):])
            pg["about"] += ("<p><b>Updates.</b> This draft is a snapshot, and its sources have their own dates: %s. The date at the "
                            "top of the page is the day we last read SFMTA's timetable. We rebuild the map by hand; it "
                            "isn't on a regular refresh yet.</p>" % source_dates(tp))
        return pg
    page = page_of(d)
    page["outlines"] = outlines(d["geoid"], daily)
    # supervisor districts for the Where picker: each block goes to the district holding its outline's centre (page side)
    page["districts"] = [{"d": x["district"], "c": x["coords"]} for x in sorted(sd["districts"], key=lambda x: x["district"])]
    # the page shows the AM peak only (the docstring's TIME OF DAY): no other period's data goes beside it
    where = SITE_OUT if SITE else EMBED
    where.mkdir(parents=True, exist_ok=True)
    for f in where.glob("data-*.js"):
        f.unlink()
    EMBED.mkdir(parents=True, exist_ok=True)
    if SITE:   # markers beside the page
        page["routes"] = False
        page["markers"] = write_markers(d, SITE_OUT)
    elif {k for k, _l in KINDS} <= {x[0] for x in d["kinds"]}:
        page["routes"] = write_routes(d)
        page["markers"] = write_markers(d)
    else:   # an --html preview over an older build: keep the served routes and markers as they are
        page["routes"] = read(EMBED / "routes/version.json")["v"] if (EMBED / "routes/version.json").exists() else True
        page["markers"] = {k: len(v) > MARKER_DENSE for k, v in read(EMBED / "markers.json").items()}
    page["ctx_parks"] = context_parks()
    blob = json.dumps(page, separators=(",", ":"), sort_keys=True).replace("<", "\\u003c")
    # the shared core (CORE_JS, CORE_CSS) and the page data go inline into both pages: behind the board's sign-in a
    # scratch embed's frame loads no other files, so a separate core.js or data.json never arrives
    step = re.search(r"^const STEP = ([0-9e.]+);", (ROOT / "site/src/maplibre.mjs").read_text(), re.M).group(1)
    core_js, core_css = CORE_JS.read_text().replace("__STEP__", step), CORE_CSS.read_text()
    if "</script" in core_js or "</style" in core_css:
        sys.exit("CHECK FAILED: the core can't be inlined (it holds a closing tag)")

    def fill(t):
        return (t.replace("__MAP_HEAD__", map_head).replace("__ROOT_TOKENS__", layout_css).replace("__CORE_CSS__", core_css)
                .replace("__SEQ_KEY__", seq_key).replace("__CORE_JS__", core_js).replace("__DATA__", blob))
    if SITE:   # the site build fills __MAP_HEAD__, __ROOT_TOKENS__, __SEQ_KEY__ and __DATA__ (site/src/pages/transportation-convenience-map.mjs)
        from lib.stable import write_json
        SITE_OUT.mkdir(parents=True, exist_ok=True)
        (SITE_OUT / "page.html").write_text(TEMPLATE.read_text().replace("__CORE_CSS__", core_css).replace("__CORE_JS__", core_js))
        write_json(str(SITE_OUT / "data.json"), page, separators=(",", ":"), sort_keys=True)
        return
    EMBED.mkdir(parents=True, exist_ok=True)
    (EMBED / "index.html").write_text(fill(TEMPLATE.read_text()))
    OVERVIEW.mkdir(parents=True, exist_ok=True)
    (OVERVIEW / "index.html").write_text(fill(OVERVIEW_TEMPLATE.read_text()))


GROCERIES = ROOT / "data/extract/access/groceries.json"   # the OSM stores behind destinations.json's grocery points
_SHOP = {}


def grocery_label(x, y, name):
    """A store's name with its OSM shop kind, "Safeway (supermarket)", from the store record at that point (within
    about 30 m); an unnamed store (its name the kind itself) reads "Unnamed greengrocer"."""
    if not _SHOP:
        for rec in read(GROCERIES)["records"]:
            _SHOP[(round(rec["lon"], 3), round(rec["lat"], 3))] = _SHOP.get((round(rec["lon"], 3), round(rec["lat"], 3)), []) + [rec]
    best, bd = None, 0.0003 ** 2
    for dx in (-0.001, 0, 0.001):
        for dy in (-0.001, 0, 0.001):
            for rec in _SHOP.get((round(x + dx, 3), round(y + dy, 3)), []):
                dd = ((rec["lon"] - x) * 0.79) ** 2 + (rec["lat"] - y) ** 2
                if dd < bd:
                    best, bd = rec, dd
    kind = best["shop"] if best else None
    if name in ("grocery", "greengrocer", "supermarket"):
        return "Unnamed " + name
    return "%s (%s)" % (name, kind) if kind else name


MARKER_DENSE = 60   # a trip type with more places than this shows its markers only zoomed in


def write_markers(d, where=None):
    """markers.json beside index.html: every place of each single-destination trip type, one marker each
    [lon, lat, name], for the page's place layer. Point types as listed (same name at the same spot once); park types
    one marker per park, at the mean of its edge points (Golden Gate Park's sections as one park); high school the
    located SFUSD schools. Shops and services are zoning districts, not places, so they get none. Returns
    {kind: dense} (dense: more than MARKER_DENSE places)."""
    import re
    dests = dest_types()
    out = {}

    def by_name(pts):   # [(lon, lat, name)] -> one marker per name, at the mean of its points
        g = {}
        for x, y, n in pts:
            g.setdefault(re.sub(r" - Section \d+$", "", n), []).append((x, y))
        return [[round(sum(p[0] for p in v) / len(v), 5), round(sum(p[1] for p in v) / len(v), 5), n] for n, v in sorted(g.items())]

    def uniq(pts):
        return sorted({(round(x, 5), round(y, 5), n) for x, y, n in pts})

    for k in ("grocery", "elementary", "library"):
        out[k] = [list(t) for t in uniq((x, y, dests[k]["features"][f]["name"]) for x, y, f in dests[k]["points"])]
    out["grocery"] = [[x, y, grocery_label(x, y, n)] for x, y, n in out["grocery"]]
    out["park"] = by_name((x, y, dests["park"]["features"][f]["name"]) for x, y, f in dests["park"]["points"])
    for k, _l in EXTRA:
        pts = extra_pts(k)
        out[k] = by_name(pts) if k in PARK_KINDS else [list(t) for t in uniq(pts)]
    out["major"] = [[x, y, grocery_label(x, y, n)] for x, y, n in out["major"]]
    out["high"] = [[x, y, n] for n, x, y in d["high_schools"]]
    (where or EMBED).mkdir(parents=True, exist_ok=True)
    ((where or EMBED) / "markers.json").write_text(json.dumps(out, separators=(",", ":"), sort_keys=True))
    return {k: len(v) > MARKER_DENSE for k, v in out.items()}


_STOPS = {}


def stop_names(leg):
    """A Muni leg [mode, route, coords] with the GTFS names of the stops it boards and leaves at appended: the nearest
    stop serving that route to the leg's first and last point (muni-stops.json). A walk leg is returned as it is."""
    if leg[0] == "WALK":
        return leg
    if not _STOPS:
        for sid, name, lon, lat, routes, *_r in read(STOPS)["stops"]:
            _STOPS.setdefault((round(lon, 2), round(lat, 2)), []).append((lon, lat, name, set(routes)))

    def near(x, y):
        best, bd = None, 1e9
        for dx in (-0.01, 0, 0.01):
            for dy in (-0.01, 0, 0.01):
                for lon, lat, name, routes in _STOPS.get((round(x + dx, 2), round(y + dy, 2)), []):
                    dd = ((lon - x) * 0.79) ** 2 + (lat - y) ** 2 + (0 if leg[1] in routes else 1e-6)
                    if dd < bd:
                        best, bd = name, dd
        return best
    c = leg[2]
    return leg[:3] + [near(c[0], c[1]), near(c[-2], c[-1])]


def street_ends(S):
    """For snap_ends(): each corner's point (rounded as the routes round it) to its index, the blocks meeting at each
    corner, and each block's line."""
    RT = paths.load("residents-travel.py", "residents_travel")
    B, runs = S["blocks"], block_runs(S)
    cp = RT.node_xy(S)
    at = {(round(p[0], 5), round(p[1], 5)): c for c, p in enumerate(cp) if p is not None}
    inc = collections.defaultdict(list)
    for i, (a, b) in enumerate(zip(B["a"], B["b"])):
        inc[a].append((i, False)); inc[b].append((i, True))
    return at, inc, runs


SNAP_STATS = {"n": 0, "over_1min": 0, "max_ft": 0.0}
# The most the street way of an end gap may differ from its timed gap before snap_ends() keeps the straight line: a
# minute's walk, or no limit when each end is timed along its block already (WALK_EDGE_SNAP), since then the street
# way is the timed way.
SNAP_DRAW_FT = float("inf") if WALK_EDGE_SNAP else WALK_FPM


def snap_ends(lines, SE, walk_fpm):
    """The route's straight gaps from home and to the place (flag 2) redrawn along a street: the end point's nearest
    point on a block meeting the gap's corner, and the block's line from the corner to it, so no line cuts through a
    block (Bryan, 2026-12-02: "Directions should respect streets"). The marker then sits on that street point. Minutes
    are unchanged, so a gap whose street way (along the block, then straight off it) differs from the timed straight
    gap by over a minute's walk keeps its straight line; SNAP_STATS counts those."""
    at, inc, runs = SE
    kx = math.cos(math.radians(37.76))
    ft = lambda p, q: math.hypot((p[0] - q[0]) * kx, p[1] - q[1]) * 365223  # noqa: E731

    def along(corner, end):   # (feet off the street, line from the corner to the street point)
        best = None
        for i, rev in inc.get(corner, []):
            run = runs[i][::-1] if rev else runs[i]   # from the corner outward
            acc = [run[0]]
            for a, b in zip(run, run[1:]):
                ax, ay, bx, by = a[0] * kx, a[1], b[0] * kx, b[1]
                ex, ey = end[0] * kx, end[1]
                L2 = (bx - ax) ** 2 + (by - ay) ** 2
                t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((ex - ax) * (bx - ax) + (ey - ay) * (by - ay)) / L2))
                q = (a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]))
                off = ft(q, end)
                if best is None or off < best[0]:
                    best = (off, acc + [q])
                acc = acc + [b]
        return best
    out = [list(sg) for sg in lines]
    net = [sg for sg in out if sg[0] != 2]
    if not net:
        return out
    for gi in (0, len(out) - 1):
        sg = out[gi]
        if sg[0] != 2 or len(sg) != 5:
            continue
        first = gi == 0
        end, cor = ((sg[1], sg[2]), (sg[3], sg[4])) if first else ((sg[3], sg[4]), (sg[1], sg[2]))
        c = at.get((round(cor[0], 5), round(cor[1], 5)))
        if c is None:
            continue
        b = along(c, end)
        if b is None:
            continue
        line = b[1][::-1] if first else b[1]   # home: street point to corner; place: corner to street point
        drawn = sum(ft(p, q) for p, q in zip(line, line[1:]))
        SNAP_STATS["n"] += 1
        dd = abs(drawn + b[0] - ft(end, cor))
        SNAP_STATS["max_ft"] = max(SNAP_STATS["max_ft"], dd)
        if dd > walk_fpm:   # the street way is over a minute off the timed gap (a point deep in a park): keep the gap
            SNAP_STATS["over_1min"] += 1
            continue
        flag = (net[0] if first else net[-1])[0]
        out[gi] = [flag] + [round(z, 5) for p in line for z in p] if len(line) > 1 else None
    out = [sg for sg in out if sg is not None]
    merged = []   # neighbouring runs of one flag join, as trace_path joins them
    for sg in out:
        if merged and merged[-1][0] == sg[0] and sg[0] != 2:
            merged[-1] += sg[3:] if merged[-1][-2:] == sg[1:3] else sg[1:]
        else:
            merged.append(sg)
    return merged


def car_routes(blocks, near):
    """{kind: [per block {"d": place point index, "l": [[1, lon, lat, ...]]} or None]}: the drive each car figure is
    timed on (Bryan, 2026-12-05, on the Car row: "Why can't I see the car route"). A nearest-place kind runs the
    build's car_term_times() search: every place starts at its connector plus its zone's parking minutes (none at a
    school drop-off), and each block follows the one-way streets to the place with the least moving + parking time.
    A third-nearest kind (NTH) drives to the place nth.json's "car_term" picked for the block, one search per place.
    Where the one-ways leave a block no way there, the undirected streets are used, as to_dest_metres() falls back."""
    import numpy as np
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import dijkstra
    FM = paths.load("full-map.py", "full_map")
    FM.SIM = paths.load("school-sim.py", "school_sim")
    D = car_graph(FM, edge_snap=False)   # the timed drive's own speeds, so the drawn route is the timed one
    n, LL = D["A"].shape[0], D["lonlat"]
    _bd, bi = D["tree"].query(np.array([FM.xy(x, y) for x, y in blocks]))
    bnode = D["keep"][bi]
    per_min = CAR_MOVE_MPH * 1609.344 / 60.0
    dests, XP = dest_types(), {k: extra_pts(k) for k, _l in EXTRA}
    NT = read(NTH_FILE)["kinds"] if NTH_FILE.exists() else {}

    def drive(pp, starts, which):
        """Each block in which, routed to the nearest of starts ({point index j: metres already driven at its
        connector}) over pp's points: {block: {"d": j, "l": ...}} or None where nothing is reachable."""
        dd, di = D["tree"].query(np.array([FM.xy(*pp[j]) for j in starts]))
        best = {}   # node: (metres, point index)
        for j, nd, c in zip(starts, D["keep"][di].tolist(), dd.tolist()):
            if c + starts[j] < best.get(nd, (np.inf,))[0]:
                best[nd] = (c + starts[j], j)
        src = sorted(best)
        S = coo_matrix(([max(best[x][0], 1e-9) for x in src], ([n] * len(src), src)), shape=(n + 1, n + 1)).tocsr()

        def run(M):
            M = M.tocoo()
            G = coo_matrix((M.data, (M.row, M.col)), shape=(n + 1, n + 1)).tocsr() + S
            return dijkstra(G, directed=True, indices=n, return_predecessors=True)
        one, p1 = run(D["AD"].T)   # reversed one-ways: each node's predecessor is its next node toward a place
        _u, p0 = run(D["A"])
        out = {}
        for b in which:
            v = int(bnode[b])
            pred = p1 if np.isfinite(one[v]) else p0
            seq = [v]
            while pred[seq[-1]] not in (n, -9999) and len(seq) < 20000:
                seq.append(int(pred[seq[-1]]))
            if pred[seq[-1]] != n:
                out[b] = None
                continue
            j = best[seq[-1]][1]
            c = [blocks[b]] + [LL[x] for x in seq] + [pp[j]]
            out[b] = {"d": j, "l": [[1] + [round(z, 5) for q in c for z in q]]}
        return out
    out = {}
    for k in near:
        if k in XP:
            pp = [(x, y) for x, y, _n in XP[k]]
            offs = [0.0] * len(pp) if k in NO_PARKING else terminal_at(pp)
        else:
            pp = [(x, y) for x, y, _f in dests[k]["points"]]
            offs = [0.0] * len(pp) if k in NO_PARKING else terminal_at(pp)
            if k == "library":
                offs = library_lot_offsets([dests[k]["features"][f]["name"] for _x, _y, f in dests[k]["points"]], offs)
        if k in NTH:
            if k not in NT:
                sys.exit("CHECK FAILED: no %s in %s for the third-nearest car routes" % (k, NTH_FILE))
            pick = NT[k]["d"]["car_term"]
            by = {}
            for b, j in enumerate(pick):
                if j is not None:
                    by.setdefault(j, []).append(b)
            got = {}
            for j in sorted(by):
                got.update(drive(pp, {j: 0.0}, by[j]))
            out[k] = [got.get(b) for b in range(len(blocks))]
        else:
            got = drive(pp, {j: o * per_min for j, o in enumerate(offs)}, range(len(blocks)))
            out[k] = [got[b] for b in range(len(blocks))]
    return out


def write_routes(d):
    """The routes the page draws on a tap, beside index.html so the page stays light: routes/<block index>.json per
    block (walk, walk_c, bike, bike_c, car (car_routes()) and Muni routes per place kind, and work's most common tract), places.json (every
    place a route ends at, per kind: [point index, lon, lat, name]) and version.json (the build stamp, returned for
    the page). Written only when out/convenience-map/paths.json
    and transit-paths.json exist (the VM's --paths and --transit-paths)."""
    if not PATHS.exists() or not (OUT / "transit-only.json").exists():
        print("no %s or transit-only.json: the page draws no routes" % PATHS, file=sys.stderr)
        return False
    import shutil
    P, TO, SP = read(PATHS), read(OUT / "transit-only.json"), read(OUT / "spread.json")
    RT = paths.load("residents-travel.py", "residents_travel")
    S = RT.read(RT.STREETS)
    cpts = RT.node_xy(S)
    SE = street_ends(S)
    C = read(COMMUTES)
    NT = read(ROOT / "site/data/neighborhood-travel.json")
    hood = {gg: NT["hoods"][h] for gg, h in zip(NT["geoid"], NT["hood"]) if h is not None}
    # Hook: commutes to places outside SF (another step's file, same shape as a work trip below, keyed by home block
    # group): out/convenience-map/work-outside.json {"bg": {home bg: [[lon, lat, commuters, label, car, transit,
    # walk, walk_c, bike, bike_c, best ratio], ...]}}. Its circles draw wherever their points are, in SF or not.
    outside = read(OUT / "work-outside.json")["bg"] if (OUT / "work-outside.json").exists() else {}
    if P["geoid"] != d["geoid"]:
        sys.exit("CHECK FAILED: paths.json lists other blocks")
    if P.get("walk_rule") != walk_rule():
        sys.exit("CHECK FAILED: paths.json was routed under another walk rule (rerun --paths)")
    dests = dest_types()
    near = [k for k in PLACES if k != "high"] + [k for k, _l in EXTRA]
    used = {k: set() for k in near}
    xp = {k: extra_pts(k) for k, _l in EXTRA}
    sch = d["high_schools"]
    # each block's zip code, the unit SFUSD counts high schoolers by, so the panel names whose count a school's is
    HSZ = read(HIGH_SCHOOLS)
    if HSZ["geoid"] != list(d["geoid"]):
        sys.exit("CHECK FAILED: high-schools.json's blocks aren't the page's")
    rdir = EMBED / "routes"
    tmp = EMBED / "routes.tmp"
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    ki_work = [k for k, _ in KINDS].index("work")
    import hashlib
    stamp = hashlib.sha256()   # the build stamp: a hash of every file written, so an unchanged build keeps its stamp
    bpt = {r["geoid"]: (r["lon"], r["lat"]) for r in RT.read(RT.BLOCKS)["records"]}
    CR = car_routes([bpt[g] for g in d["geoid"]], near)
    for i, g in enumerate(d["geoid"]):
        rec = {}
        for kind in near:
            r = {}
            for m in ("walk", "walk_c", "bike", "bike_c", "bike_m"):
                x = P[m][kind][i] if m in P else None
                if x is not None:
                    # bike_m most often is the shortest or the 70% ride: then it names that one, so the file stays small
                    same = [k for k in ("bike", "bike_c") if m == "bike_m" and P[k][kind][i] == x]
                    if same:
                        r[m] = same[0]
                        continue
                    x = dict(x, l=snap_ends(x["l"], SE, SNAP_DRAW_FT))
                    r[m] = x
                    if x["d"] is not None:
                        used[kind].add(x["d"])
            if CR[kind][i] is not None:
                r["car"] = CR[kind][i]
                used[kind].add(r["car"]["d"])
            t = TO["near"][kind][i]
            if t is not None:
                r["transit"] = {"d": t["d"], "legs": [stop_names(g) for g in t["legs"]]}
                used[kind].add(t["d"])
            rec[kind] = r
        # spread trips: one circle per destination, [lon, lat, trips, label, car, transit, walk, walk_c, bike, bike_c, best]
        h = SP["high"][i]
        if h is not None:
            # unit: what a trip's count counts, the zip's SFUSD 9-12 students at that school (zip), not the block's
            rec["high"] = {"unit": "students", "zip": HSZ["block_zip"][i],
                           "trips": [[sch[t[0]][1], sch[t[0]][2], t[1], sch[t[0]][0]] + t[2:] for t in h]}
            # each trip's walk and bike routes, in the trips' order (null where the mode has none), when paths.json has them
            hp = {m: (P[m].get("high") or [None] * len(d["geoid"]))[i] or {} for m in ("walk", "walk_c", "bike", "bike_c", "bike_m") if m in P}
            if any(hp.values()):
                rec["high"]["paths"] = {m: [None if hp[m].get(str(t[0])) is None else
                                            dict(hp[m][str(t[0])], l=snap_ends(hp[m][str(t[0])]["l"], SE, SNAP_DRAW_FT))
                                            for t in h] for m in hp}
        wk = SP["work"].get(g[:12], [])
        if d["rows"][i][ki_work] is not None:
            trips = []
            for t in wk:
                wbg = C["bg"][t[0]]
                lon, lat = cpts[C["work"][t[0]]]
                tr = wbg[:11]
                lab = "Tract " + str(int(tr[5:9])) + ("." + tr[9:] if tr[9:] != "00" else "") + (", " + hood[tr] if tr in hood else "")
                trips.append([round(lon, 5), round(lat, 5), t[1], lab] + t[2:])
            rec["work"] = {"unit": "commuters", "trips": trips + SP.get("work_out", {}).get(g[:12], []) + outside.get(g[:12], [])}
        txt = json.dumps(rec, separators=(",", ":"), sort_keys=True)
        stamp.update(txt.encode())
        (tmp / ("%d.json" % i)).write_text(txt)
    places = {k: [[j, round(dests[k]["points"][j][0], 5), round(dests[k]["points"][j][1], 5),
                   dests[k]["features"][dests[k]["points"][j][2]]["name"]] for j in sorted(used[k])]
              for k in near if k in PLACES}
    for k in xp:
        places[k] = [[j, xp[k][j][0], xp[k][j][1], xp[k][j][2]] for j in sorted(used[k])]
    for k in ("grocery", "major"):
        places[k] = [[j, x, y, grocery_label(x, y, n)] for j, x, y, n in places[k]]
    txt = json.dumps(places, separators=(",", ":"), sort_keys=True)
    stamp.update(txt.encode())
    (tmp / "places.json").write_text(txt)
    # the page carries the same stamp (page["routes"]) and puts it on every data URL; a page whose stamp differs from
    # version.json's was opened before this build and says so rather than drawing nothing
    v = stamp.hexdigest()[:12]
    from lib.convenience_run import run_stamp
    (tmp / "version.json").write_text(json.dumps({"v": v, "run": run_stamp(d)}))   # run: the build these routes are of
    shutil.rmtree(rdir, ignore_errors=True)
    tmp.rename(rdir)
    print("route ends on streets: %d gaps redrawn, %d change the drawn walk by over a minute (largest %.0f ft)" % (
        SNAP_STATS["n"], SNAP_STATS["over_1min"], SNAP_STATS["max_ft"]))
    return v


def hm12(hhmm):
    """"08:00" as "8:00 AM"."""
    h, m = (int(x) for x in hhmm.split(":"))
    return "%d:%02d %s" % ((h - 1) % 12 + 1, m, "AM" if h < 12 else "PM")


def ewt_months(adj):
    """muni-adjust.json's excess-wait window, "December 2025 to November 2026", from its params' "YYYY-MM..YYYY-MM"."""
    m = re.search(r"(\d{4})-(\d{2})\.\.(\d{4})-(\d{2})", adj["ewt"])
    if not m:
        return "the latest twelve months"
    nm = lambda y, mo: dt.date(int(y), int(mo), 1).strftime("%B %Y")   # noqa: E731
    return "%s to %s" % (nm(m.group(1), m.group(2)), nm(m.group(3), m.group(4)))


def crowd_days(adj):
    """The weekdays of 511 occupancy reads behind muni-adjust.json's crowding."""
    m = re.search(r"(\d+) complete days", adj["crowding"])
    return int(m.group(1)) if m else 0


def rail_words(rail):
    """The About sentence's words for the rail feeds a run routed on: (heading, "it" or "them", "its" or "their",
    plural s, "it" or "them")."""
    names = {"bart": "BART", "caltrain": "Caltrain"}
    ns = [names[n] for n in RAIL_SETS[rail["set"]]]
    many = len(ns) > 1
    return (" and ".join(ns), "them" if many else "it", "their" if many else "its", "s" if many else "",
            "them" if many else "it")


def rail_carried(rail, departure):
    """The About sentence for a rail feed whose calendar ends before the day we route on and was carried forward
    (rail-gtfs.py clean(): its last week's services run on to that day), or ""."""
    names = {"bart": "BART", "caltrain": "Caltrain"}
    out = []
    for n, f in sorted((rail.get("feeds") or {}).items()):
        c = f.get("carried")
        if c:
            d0, d1 = (dt.datetime.strptime(x, "%Y%m%d").date() for x in c)
            out.append(" %s's published calendar ends on %s, before the day we route on, %s, so its last week's "
                       "weekday service is carried to that day." % (
                           names.get(n, n), "%s %d, %d" % (d0.strftime("%B"), d0.day, d0.year),
                           "%s, %s %d, %d" % (d1.strftime("%A"), d1.strftime("%B"), d1.day, d1.year)))
    return "".join(out)


def about(d):
    """The page's About this data, from the parameters the build used."""
    p = d["params"]
    tp = p["transit"]
    return "".join([
        "<p>A prototype. For every populated 2020 census block, we time a trip to the nearest grocery, elementary "
        "school, library, park and commercial district (the Daily Trips map's places), park over 15 acres, park over "
        "50 acres, Golden Gate Park, pharmacy, BART station and Caltrain station, to the third-nearest major grocery "
        "store and doctor or clinic, to the high schools its zip "
        "code's students actually attend, and to work using the block group's actual commutes (<a "
        "href='https://lehd.ces.census.gov/data/'>LEHD LODES 2023</a>, SF residents' jobs anywhere in the Bay Area%s; "
        "a block is shaded by the share of its block group's commuters whose own commute is competitive). Each mode's door-to-door time is divided by the car's.</p>" % (
            ": %s of the %s commuters the map covers work outside SF" % ("{:,}".format(d["commuters_regional"]), "{:,}".format(d["commuters"]))
            if d.get("commuters_regional") else ""),
        high_about(d), extra_about(d),
        # what the block panel and the map show, moved here from the page (Bryan, 2026-12-02: "Too much explanatory
        # text ... We will explain the method in 'About this Data'")
        "<p><b>Reading a block.</b> Each block is shaded by the share of its residents (students for high school, "
        "commuters for work) free to not drive, each counted by how comfortable their own route is. Tap a block for its "
        "minutes by each mode against the car; tap elsewhere or Back to clear it. The minutes and the route drawn are one "
        "example route, on streets at least 70%% of people are comfortable on. The map draws the route of the best option most people are comfortable on (or the mode picked), at the 70%% level below, and a yellow mark shows "
        "its least comfortable block with the share of people comfortable there. For work and high school "
        "a block has many destinations: one circle per work block group or school, sized by its share of the block's "
        "commuters or students and shaded by the best comfortable option against the car; tap a circle for its "
        "minutes. The share line counts each person by how comfortable their route is and by how its time compares "
        "with the drive, by the curve under Competitive below, and the minutes in the table are the middle "
        "trip's, ranked by that ratio.</p>" % (),
        competitive_about(d),
        "<p><b>Car</b>: the quickest drive on OpenStreetMap's streets, one-way streets kept, with each street at the "
        "speed SFCTA's travel model <a href='https://api.sfcta.org/api/'>SF-CHAMP</a> gives it at this time of day. "
        "The model's streets run faster than Google's drives, so a drive takes %g minutes plus %g times the model's "
        "minutes, two numbers we fitted to Google's 8 AM drive times for 120 SF trips. Then we add "
        "the time to park and walk at each end. Both ends use <a href='https://github.com/"
        "BayAreaMetro/modeling-website/wiki/TazData'>MTC Travel Model One</a>'s terminal time for their zone "
        "(&ldquo;average time to travel from automobile storage location to origin/destination&rdquo;), read from "
        "<a href='https://github.com/ActivitySim/activitysim'>ActivitySim</a>'s MTC example land-use file. It isn't a "
        "measured time: MTC estimates it from each zone's density and parking price (<a href='https://github.com/"
        "BayAreaMetro/travel-model-one/blob/master/utilities/taz-data-builder/buildTazdata.py'>buildTazdata.py</a>). "
        "SFMTA's <a href='https://www.sfmta.com/sites/default/files/"
        "reports-and-documents/2018/08/sfpark_pilot_project_evaluation.pdf'>SFpark Pilot Project Evaluation</a> "
        "(2014) has SF's nearest figures, for the search alone in metered districts on weekdays, 9am to 6pm. "
        "Drivers asked there said they looked for 11.6 minutes in the pilot areas in spring 2011, before SFpark, and "
        "5.6 to 6.6 after it; SFMTA's own timed search runs found a space within 9.2 minutes 98%% of the time before "
        "and 6.6 after. On Sundays its average search was 4 minutes in 2012 and 1.6 in 2013. Here, the %d zones "
        "with priced parking add a median of %.2f minutes (%.2f to %.2f) to park and walk at the destination. Nothing "
        "measured in SF covers the home end, where it averages %.1f minutes per resident. Every trip type adds it at both ends, except school trips: they're a "
        "drop-off, so they add none at the school, though the walk to the car at home still counts. SF's zones run "
        "from about 1 minute to %.0f (median %s a trip end). The car goes to whichever place has the least drive "
        "plus parking. One zone, around SF General, reads %s minutes, over two and a half times any other, because the "
        "formula's density term is large there (about 24,000 jobs on 43 acres with no parking price), so we cap it "
        "at the next highest, %s. BART and Caltrain trips use the station zone's time, "
        "though parking at SF's stations is scarce, so a real drive there often ends in a longer search or doesn't "
        "work at all.</p>" % (p["car_a_min"], p.get("car_champ_b"), terminal()["priced"]["zones"],
                             terminal()["priced"]["median"], terminal()["priced"]["lo"], terminal()["priced"]["hi"], home_terminal(d), p["terminal"]["cap"], p["terminal"]["median"], p["terminal"]["raw_max"],
                             p["terminal"]["cap"])
        if p.get("parking") == "zone" else
        # a build from before the zone times (an --html preview): its flat figure
        "<p><b>Car</b>: the Daily Trips map's drive times, plus %s minutes to park and walk (MTC Travel Model One's "
        "terminal time, SF's median, at each end). School trips get no parking time.</p>"
        % p["car_access_min"],
        "<p><b>Muni</b>: <a href='https://r5py.readthedocs.io/'>r5py</a> (Conveyal R5) on SFMTA's GTFS, a trip that "
        "rides at least once, with its walks to and from the stops and its waits, its wait at home included: for each "
        "minute of the hour from %s on a weekday, %s, the fastest total trip on any line, then the middle of those "
        "minutes, walking at %d feet a minute. Where walking the whole way is faster, the trip counts as a walk. To a "
        "nearest place, it's the place R5's Muni-or-walk search reaches first. The minutes are R5's travel time matrix "
        "where its trip beats R5's own walk, else R5's detailed itinerary; the measured waits and crowding, and the "
        "route drawn, come from one itinerary search over the hour. On 300 sampled trips (75 in each period, a check "
        "of December 9), these minutes ran a median of 0.6 to 0.8 minute faster than a full search of every minute, "
        "and 9 ran more than 3 minutes slower (worst 11.8). That itinerary "
        "rode other lines than the full search's fastest trip in 86 of the 160 the matrix timed, so a trip's waits "
        "and crowding can be another line's. The walks to and from the stops count by their minutes, like any walk, "
        "but R5 times them itself, with no waits at corners, unlike the page's walks, so a Muni trip's walks can run a "
        "little short."
        "</p>" % (hm12(p.get("period", {}).get("depart", "08:00")), tp["departure"][:10], p["walk_fpm"]),
        # BART and Caltrain (--rail): one sentence, as asked (scope note's step 3, 2026-12-08)
        "" if not tp.get("rail") else (
            "<p><b>%s</b>: trips can ride %s too, on %s published timetable%s, and we don't add late running or "
            "crowding to %s yet.%s</p>" % (rail_words(tp["rail"]) + (rail_carried(tp["rail"], tp["departure"]),))),
        # the measured waits and crowding added to the scheduled trip (muni-actual-waits.py)
        "" if not p.get("muni_waits") else (
            "<p><b>Muni's real waits and crowding</b>: each boarding adds that line's excess wait in that hour on "
            "weekdays, how much longer riders actually waited than the schedule says, from SFMTA's vehicle positions "
            "over %s (<a href='https://github.com/fryanpan/sf-works-site/blob/main/tools/muni/muni-ewt/ewt_aggregate.py'>"
            "TfL's method</a>)." % ewt_months(p["muni_waits"]["adjust"]) +
            " That method is built for frequent lines, so on a line with fewer than five buses an hour it "
            "assumes riders turn up at random rather than timing the bus. To a nearest place, R5's itinerary often "
            "catches a bus sooner than the line's average wait, so those trips may still run a few minutes fast." + ("" if p["muni_waits"]["setting"] != "ewt-crowd" else
            " Each bus ride also counts its crowding: a crowded minute counts %s minutes, the weight the Bay Area's "
            "regional model (<a href='https://github.com/BayAreaMetro/tm2py'>MTC's tm2py</a>) gives a ride once the "
            "seats run out, scaled by how often that line reports standing room only or fuller to 511 in that "
            "direction and hour, over %d weekdays. A line crowded on every report adds %d%% to the ride, one crowded "
            "a quarter of the time %d%%. Light rail, the F and cable cars report no passenger counts there, so their "
            "rides carry no crowding." % (
                ("%g" % p["muni_waits"]["adjust"]["crowd_mult"]), crowd_days(p["muni_waits"]["adjust"]),
                round(100 * (p["muni_waits"]["adjust"]["crowd_mult"] - 1)),
                round(25 * (p["muni_waits"]["adjust"]["crowd_mult"] - 1)))) +
            " The waits and crowding added are those of a trip a rider who knows them would take: R5's itinerary "
            "search lists the ways to make the trip over the hour, each gets its own lines' waits and crowding, and "
            "the map takes the middle one by those minutes.</p>"),
        "" if not p.get("period") else (
            "<p><b>Time of day</b>: each weekday period times Muni in one hour, with that hour's waits and crowding: "
            "AM peak 8 am, midday noon, PM peak 5 pm and evening 8 pm. Walk and bike are scored on that period's "
            "traffic, as on the comfort map. The car drives at SF-CHAMP's congested speeds for that period; only the "
            "AM peak's drive times are checked against Google. High school trips keep the 8 am bell's trip in every "
            "period, since students don't travel to school at noon or 8 pm, and jobs outside SF and assigned schools "
            "keep the AM peak's Muni.</p>"),
        "<p><b>Walk and bike</b> on the Street Roles network, walking at %d feet a minute (about 3 mph) and riding "
        "at %d mph. A walk counts by its time alone: the fastest walk on any street. Riders differ in what they'll "
        "ride on, so we count each ride by share. Our comfort score (Jensen's Danish ratings, the levels set to "
        "SFMTA's 2023 survey) gives every block the share of people comfortable riding it. For each level from 10%% "
        "to 90%%, in steps of 10, we find the fastest ride that uses only blocks at that level or higher. A ride "
        "counts by the share of people comfortable on its worst block: a ride whose least comfortable block suits "
        "42%% of people counts for 42%% of residents times the curve above for its time, so 21%% at the "
        "ratio where the curve counts half. A trip's share is the best of its routes, so a confident rider can count where a "
        "cautious one doesn't. The Bike figure is the ride that earns that share, or the fastest ride on any street "
        "where none does. The map draws that ride, or a more comfortable one about as long. Corners add time, not discomfort. "
        "Each ride in SF gets %g minutes on top for getting on and off the bike, fitted to Google's bike times under "
        "an earlier corner-wait rule; a refit under the current one gives 0.46, 3 seconds a ride, and barely changes "
        "the results. "
        "Walks and rides wait at corners: at a signal, the <a href='https://doi.org/10.17226/24798'>"
        "Highway Capacity Manual</a>'s average wait for a %.0f-second cycle, the average of three signals we timed, "
        "with walkers and riders going on the phase of the street they travel along. A rider can start anywhere in "
        "the green, a walker only in the walk signal plus the manual's 4 seconds. The narrower street gets "
        "<a href='https://www.sfmta.com/media/13312/download'>SFMTA's minimum</a> for walking across the wider one: "
        "a %g-second walk, the countdown at %g feet a second, and at least %g feet a second from the walk to the "
        "cross street's green, with no head start for walkers. The wider street gets the rest of the cycle after "
        "%g seconds of yellow and all-red per phase, and never less than its own minimum or the narrower street's "
        "green, the cycle growing where it must; at a stop sign, %g "
        "seconds where the cross street carries %d or more "
        "vehicles an hour (for a walker, each street crossed), and none where it carries fewer. That traffic "
        "threshold and the stop sign's seconds are our own assumptions, not published figures. Commutes leaving SF keep R5's own car and bike times. "
        "Hills slow a ride going up and speed it going down. We read each block's slope every 10 m from the "
        "<a href='https://www.usgs.gov/3d-elevation-program'>USGS 3DEP</a> 1 m lidar elevation model and take "
        "<a href='https://doi.org/10.1016/j.tranpol.2010.03.001'>Parkin and Rotheram 2010</a>'s speed by grade: "
        "about 0.9 mph slower for each 1%% of climb and 0.5 mph faster for each 1%% of descent, the gain stopping at an 8%% "
        "descent. On the steepest climbs a ride is never slower than walking the bike up. So routes take the flatter "
        "streets when the climb costs more time than the detour. Walking times don't count hills, and neither do "
        "commutes leaving SF.</p>" % (p["walk_fpm"], p["ride_mph"], p["bike_start_min"],
                                      p["corner_waits"]["cycle_s"], p["corner_waits"]["walk_min_s"],
                                      p["corner_waits"]["clear_fps"], p["corner_waits"]["total_fps"],
                                      p["corner_waits"]["clearance_s"], p["corner_waits"]["stop_s"],
                                      p["corner_waits"]["stop_min_vph"]),
        "<p>Walk and bike times start at the block's centre point and Muni times at its street frontage, so a short "
        "walk or ride reads a minute or two longer than Muni's would.</p>",
        "<p>Trips over %d minutes count as no trip. Inside SF, work covers %s of LODES's %s SF-to-SF commuters: those who stay "
        "in their home block group, the shortest commutes, aren't in it, nor the %s in block groups with no street "
        "to route from. A block's work figure is the share of its block "
        "group's commuters with a competitive trip they're comfortable on, and its minutes are the middle "
        "commute's. Muni times are SFMTA's schedule for Wednesday %s, the last Wednesday the current feed covers; R5's "
        "matrix rounds down to the minute, so we add half a minute to its times.</p>" % (
            p["limit_min"], "{:,}".format(d.get("commuters_sf", d["commuters"])), "{:,}".format(d["sf_to_sf_jobs"]),
            "{:,}".format(read(COMMUTES)["lodes"].get("jobs_in_unplaced_block_groups", 0)), tp["departure"][:10]),
        regional_about(d),
    ])


CURVE_TABLE = (0.5, 1.0, 1.5, 2.0, 3.0)   # the ratios the About's table of the Typical curve shows
LEDE_PLACES = (("grocery", "the nearest grocery"), ("park", "a park"), ("commercial", "shops and services"),
               ("library", "a library"))
LEDE_NAMES = {"work": "work", "high": "high school", "middle": "middle school", "elementary": "elementary school",
              "caltrain": "Caltrain", "bart": "BART", "ggp": "Golden Gate Park", "park50": "a large park"}


def kind_pct(d, kind):
    """The page's own citywide figure for a trip type under Typical with every mode (convenience-map-core.js C.pct()):
    residents for a place, commuters for work, students for high school."""
    if kind == "high":
        return round(100.0 * d["headline"]["high"] / sum(x or 0 for x in d["school"]["high"]["students"]))
    return int(pct(d, kind, None)[:-1])


def lede(d):
    """The map's summary, from the build's figures: the four everyday places, then the four trip types that fall
    furthest behind. Returns (text, {kind: percent}) so a test can check each figure against the page's core."""
    fig = {k: kind_pct(d, k) for k, _ in KINDS}
    low = sorted(fig, key=lambda k: (fig[k], k))[:4]
    who = {"work": " of commuters", "high": " of students"}
    sens = d.get("sensitivity", {})
    text = ("Counting each resident by how competitive their trip is, with typical car access, residents' trips to %s "
            "average %d%% competitive with driving and parking, by walking, biking or Muni comfortably. A trip at "
            "%g\u00d7 the drive's time counts half and a quicker one counts more. Trips to %s average %d%%, to %s %d%% "
            "and to %s %d%%. They fall furthest behind for %s." % (
                LEDE_PLACES[0][1], fig["grocery"], mode_choice()["centres"]["typical"],
                LEDE_PLACES[1][1], fig[LEDE_PLACES[1][0]], LEDE_PLACES[2][1], fig[LEDE_PLACES[2][0]],
                LEDE_PLACES[3][1], fig[LEDE_PLACES[3][0]],
                ", ".join("%s (%d%%%s)" % (LEDE_NAMES.get(k, k), fig[k], who.get(k, "")) for k in low[:-1])
                + " and %s (%d%%%s)" % (LEDE_NAMES.get(low[-1], low[-1]), fig[low[-1]], who.get(low[-1], ""))))
    if "home" in sens and "0.0" in sens:
        text += (" The minutes to park and walk at each end of the drive move these figures more than anything else: "
                 "counting the home end only, grocery is %d%% and work %d%%; the far end only, %d%% and %d%%; neither "
                 "end, %d%% and %d%%, with every trip type between %s." % (
                     sens["home"]["grocery"], sens["home"]["work"], sens["dest"]["grocery"], sens["dest"]["work"],
                     sens["0.0"]["grocery"], sens["0.0"]["work"], span_words(d)))
    return text, {k: fig[k] for k in [x for x, _ in LEDE_PLACES] + low}


def span_words(d):
    """'37% and 49% (high school highest)': the trip types' range with no parking minutes (sensitivity "0.0")."""
    z = d["sensitivity"]["0.0"]
    hi = [k for k in z if z[k] == max(z.values())]
    return "%d%% and %d%% (%s highest)" % (min(z.values()), max(z.values()),
                                           " and ".join(SPAN_NAMES.get(k, k) for k in hi))


SPAN_NAMES = {k: l.lower() for k, l in KINDS}
SPAN_NAMES.update(LEDE_NAMES)


RERUN_NAMES = {"grocery": "grocery", "park": "parks", "commercial": "shops and services", "work": "work",
               "high": "high school", "middle": "middle school", "caltrain": "Caltrain"}


def slope_words(r):
    """The About's sentence parts for the exact build reruns at other slopes (MODE_CHOICE_FILE "slope_rerun")."""
    sl = r["slopes"]; mv = {k: max(v) - min(v) for k, v in r["shares"].items()}
    big = max(mv, key=mv.get)
    return {"lo": "%g" % min(sl), "hi": "%g" % max(sl), "most": "%.1f" % mv[big],
            "list": ", ".join("%s %.1f" % (RERUN_NAMES.get(k, k), mv[k]) for k in sorted(mv, key=lambda k: -mv[k])),
            "order": r["order_note"]}


def competitive_about(d):
    """About's Competitive section: the curve, a table of what it counts, each centre's source, the slope's
    provenance, the parking minutes' weight and the ACS check (MODE_CHOICE_FILE)."""
    M, N = mode_choice(), mode_choice_notes()
    c, f, k, cut = M["centres"], N["fit"], N["check"], N["cutoff_1_5"]
    sens = d.get("sensitivity", {})
    g = pct(d, "grocery", None)
    ss = slope_words(N["slope_rerun"])
    parking = ("" if "home" not in sens else
               " Every drive adds the minutes to park and walk at both ends (Car, below), and that moves the figures "
               "more than anything else: with both ends, %s of residents count for the nearest grocery and %s of "
               "commuters for work; with the home end only, %s and %s; with the far end only, %s and %s; with none, "
               "as Access Across America counts, %s and %s, and every trip type falls between %s." % (
                   pct(d, "grocery", None), pct(d, "work", None), pct(d, "grocery", "home"), pct(d, "work", "home"),
                   pct(d, "grocery", "dest"), pct(d, "work", "dest"), pct(d, "grocery", "0.0"), pct(d, "work", "0.0"),
                   span_words(d)))
    rows = "".join("<tr><td>%g&times;</td><td class='v'>%d%%</td></tr>" % (r, round(100 * p_curve(r, c["typical"])))
                   for r in CURVE_TABLE)
    return (
        "<p><b>Competitive</b>: each trip counts by a smooth curve on r, its quickest walk, bike or Muni time over the "
        "drive's: it counts for 1 / (1 + (r / centre)<sup>%g</sup>) of people, half at the centre, more for quicker "
        "trips and fewer for slower ones, with no jump. For Typical, centred at %g&times;:</p>"
        "<table><tr><th>Time against the drive</th><th class='v'>Counts for</th></tr>%s</table>"
        "<p>So each resident counts by how competitive their best trip is: at %g&times; the drive a trip counts half, "
        "and grocery's %s means residents' grocery trips average %s competitive, not that %s of residents have one "
        "and the rest none. A hard %g&times; cutoff, which counts everyone up to the line and no one past it, gives "
        "%d%% for the nearest grocery and %d%% for work.</p>"
        "<p><b>Typical</b> stands for SF residents as a whole, households with and without a car. Its centre is the "
        "strict end of the range <a href='https://pmc.ncbi.nlm.nih.gov/articles/PMC7430282'>Gartsman et al. "
        "2020</a> give for transit that &ldquo;can take up to 1.5&times; to 2&times; as long as driving and still be "
        "sufficiently competitive&rdquo;, citing the <a href='https://doi.org/10.17226/24766'>Transit "
        "Capacity and Quality of Service Manual</a>. The manual itself (3rd edition, chapter 5, Exhibit 5-24) rates "
        "transit at 1.25 to 1.5 times the in-vehicle car time &ldquo;Tolerable for choice riders&rdquo; and over 2 "
        "&ldquo;Tedious for all riders&rdquo;. It compares riding times, leaving out the walk and first wait for transit "
        "and parking for the car; ours counts all of them, door to door. Our model run below times the drive the same "
        "way, with MTC's parking minutes at both ends (the home end only for school), and its curve crosses half at "
        "%g&times;. "
        "Drivers who regularly ride transit see it at about 1.6&times; car time (<a href='https://research.vu.nl/"
        "ws/files/2817896/perceptionsofpublictransport.pdf'>van Exel and Rietveld 2010</a>). <b>Easy Car Access</b> "
        "is centred at %g&times;: in households with a car for every driver, half of trips still go without a car at "
        "1.1&times; car time, in our run of MTC's travel model. <b>Expensive Paid Parking</b> is centred at %g&times;: "
        "in the same run, half of work trips to places with priced parking still go without driving when another way "
        "takes 2.44&times; as long. High school stays centred at %g&times; whichever is picked: a drop-off doesn't "
        "park at the school, so the price of parking doesn't reach it, and a teenager can go alone, so a slower trip "
        "doesn't cost a parent the time both ways. Younger children don't go alone, which keeps elementary and middle "
        "school at the strict end.</p>"
        "<p>The curve's steepness, %g, comes from our <a href='https://github.com/ActivitySim/activitysim/tree/main/"
        "activitysim/examples/prototype_mtc/configs'>ActivitySim run of MTC Travel Model One</a>: the share of all "
        "{tours} SF tours not made by car, against the quicker of walking and transit over the drive, which crosses "
        "half at %g&times; on the fitted curve. Bike wasn't in that ratio; the map applies the same steepness to a ratio "
        "that includes the bike. Rerun at slopes from %s to %s, the range the same run gives for households with no car, "
        "grade school and errand and leisure tours, the figures move by up to %s points (%s); %s. Nothing else from the model "
        "enters the Typical curve, so the map shows who has a competitive option rather than how "
        "people travel today. A ride also counts only for the share of people comfortable on its route.%s</p>"
        "<p>As a check against <a href='https://data.census.gov/table/ACSDT5Y2024.B08301?g=050XX00US06075$1400000'>"
        "ACS 2020-24 table B08301</a>, the share of each tract's commuters who take transit, bike or walk, of those who "
        "do one of those or drive (leaving out working from home, taxis and motorcycles), Typical misses by "
        "%.1f points on average over %d tracts and reads about %.0f points above it on the average tract (citywide, "
        "%.0f%% of commuters against %.0f%%); giving every tract the citywide average misses by %.1f. The check "
        "covers work only. In dense tracts where most "
        "commuters already go without a car, the map can read below that share: even a trip as quick as the drive "
        "counts for two thirds of people, not all, so the map measures how well the options compete with the car, "
        "not who already uses them.</p>" % (
            M["slope"], c["typical"], rows, c["typical"], g, g, g, c["typical"], cut["grocery"], cut["work"], f["half_at"], c["easy"],
            c["paid"], c["high"], M["slope"], f["half_at"], ss["lo"], ss["hi"], ss["most"], ss["list"], ss["order"],
            parking, k["mae_points"], k["tracts"], k["bias_points"], k["map_share_pct"],
            k["acs_share_pct"], k["citywide_average_mae_points"])).replace("{tours}", "{:,}".format(f["tours"]))


def regional_about(d):
    if not d.get("commuters_regional"):
        return ""
    lodes = (read(REGIONAL).get("coverage", {}) if REGIONAL.exists() else {}).get("sf_to_eight_counties")
    of = ", of LEHD LODES 2023's {:,},".format(lodes) if lodes else " (LEHD LODES 2023)"
    return ("<p><b>Work outside SF</b>: the %s SF residents the map routes to jobs in the other eight Bay Area counties"
            "%s count too, so a block's work verdict covers both. Their trips come from R5 over the Bay Area's "
            "OpenStreetMap and its operators' timetables (tools/travel/convenience-map-regional.py): transit is any "
            "operator, the car is fitted to Google's typical 8 AM drive times plus the same parking minutes, bridge "
            "tolls aren't priced, and trips run to 180 minutes. These commutes add two comfortable options with your own "
            "bike and BART, Caltrain, a ferry or a regional bus: <b>Bike + transit + walk</b> rides to the station or "
            "stop and walks from the last one, and <b>Bike + transit + bike</b> takes the bike aboard and rides at "
            "both ends, leaving out Muni Metro, streetcars, VTA light rail and cable cars, which take no bikes. The comfortable bike times outside SF use R5's own "
            "traffic stress rating (level 2 or lower on every ride leg), not our comfort score, which R5 can't read. "
            "We count those rides at the 70%% level and below, and R5's ride on any street for the most confident tenth."
            "</p>" % ("{:,}".format(d["commuters_regional"]), of))


def extra_about(d):
    n = collections.defaultdict(lambda: "…", d["extra_counts"])   # an --html preview over an older build lacks the newer counts
    return ("<p><b>Other places</b>: major grocery stores are the big-name supermarkets among the Daily Trips map's "
            "groceries (%s stores: %s). Large parks are the Daily Trips map's parks over 50 acres "
            "by Rec and Park's own acreage (%s parks; Park Presidio Blvd, a road median, left out), and Golden "
            "Gate Park is its seven sections as one park; each is reached at points along its outer edge. From the same "
            "OpenStreetMap extract R5 uses (Geofabrik, %s): pharmacies tagged amenity or healthcare = pharmacy (%s); "
            "doctors and clinics tagged amenity = doctors or clinic, or healthcare = doctor or clinic, leaving out "
            "hospitals, dentists, dialysis, counselling and alternative-medicine clinics, and any tagged with a "
            "specialty other than primary care (%s of %s); and SF's BART stations (%s) and Caltrain stations (%s, "
            "Bayshore included, at the county line), at each station's point. OpenStreetMap misses some pharmacies and "
            "clinics, so a few blocks' nearest is farther here than on the street.</p>"
            "<p><b>Third-nearest</b>: people don't always use the closest doctor, restaurant or cafe, so for doctor or "
            "clinic, restaurant, pizza and coffee shop each mode is timed to its own third-nearest place (places at one address counted once), "
            "the dual measure <a href='https://transitcenter.org/wp-content/uploads/2021/07/TransitCenterEquityDashboard"
            "TechDocumentation_062421.pdf'>TransitCenter's Equity Dashboard</a> and <a href='https://docs.conveyal.com/"
            "analysis/regional'>Conveyal</a> use for grocery and health care.</p>" % (
                n["major"], ", ".join(sorted(MAJOR_GROCERY)), n["park50_parks"],
                d["params"]["transit"].get("osm_timestamp", "")[:10], n["pharmacy"], n["clinic"], n["clinic_all"],
                n["bart"], n["caltrain"]))


def high_about(d):
    ki = [k for k, _ in KINDS].index("high")
    nod = [p for p, r in zip(d["pop"], d["rows"]) if r[ki] is None]
    ns = d["high_no_site"]
    # Where high schoolers go, in plain words (Bryan, 2026-12-07: "do a better job explaining the school assignment
    # distribution and distance distribution")
    return ("<p><b>Where high schoolers go.</b> SFUSD publishes how many 9th to 12th graders from each zip code attend "
            "each of its high schools (<a href=\"https://public.tableau.com/views/SFUSDPublicDataDashboard/SFUSDPublicDataDashboard\">SFUSD "
            "Public Data Dashboard</a>, Enrollment Overview, the 2025-26 version, read 2026-10-08; SFUSD has since "
            "republished it for 2026-27, where its schools' totals add to 14,883). It doesn't publish anything smaller than a zip code, so "
            "every block in a zip gets the same mix of schools: in 94110, 15%% of students go to Lowell, 14%% to Lincoln and "
            "14%% to Mission. The count beside each school is the whole zip's. We share a zip's students out among its blocks "
            "by how many people live in each, so most blocks have just a handful. The map counts %d SFUSD high schools; the "
            "2025-26 dashboard counted %s students in 9-12 and placed %s in an SF zip. "
            "We count students, not blocks: a block is "
            "shaded by the share of its students with a competitive trip they're comfortable on, and the citywide "
            "figure adds those students up over all students. A school's own minutes show when its circle is tapped. Elementary and middle school are the "
            "nearest school, so their counts are residents, not students. Charter and private high schools aren't in the dashboard, a zip "
            "with fewer than five students at a school is left out there, and %s students at %s, which have no "
            "single site, are left out here. %d blocks (%s residents), in zips with no SFUSD high school students "
            "counted, show in light grey as no data.</p>" % (
                len(d["high_schools"]), "{:,}".format(d["high_enrolled"]), "{:,}".format(d["high_students"] + sum(ns.values())),
                "{:,}".format(sum(ns.values())), " and ".join(sorted(ns)), len(nod), "{:,}".format(sum(nod))))


def home_terminal(d):
    """The home end's parking and walk minutes (each block's zone TERMINAL, d["t_orig"]), averaged over residents."""
    w = [(p, t) for p, t in zip(d["pop"], d["t_orig"]) if t is not None]
    return sum(p * t for p, t in w) / sum(p for p, _t in w)


def pct(d, kind, acc):
    """'NN%': the share of residents with a competitive comfortable option to `kind`, at the build's car access
    minutes (acc None) or at d["sensitivity"][acc]."""
    if acc is not None:
        return "%d%%" % d["sensitivity"][acc][kind]
    if kind == "work":
        return "%d%%" % round(100 * d["work_commuter_share"])
    ki = [k for k, _ in KINDS].index(kind)
    ts = d["tshare"]["%g" % COMPETITIVE][kind]   # every mode checked: the headline's own share (mask 7)
    y = sum(p * ts[i][6] / 100.0 for i, (p, r) in enumerate(zip(d["pop"], d["rows"])) if r[ki] and ts[i])
    return "%d%%" % round(100.0 * y / sum(p for p, r in zip(d["pop"], d["rows"]) if r[ki]))


def outlines(geoids, daily):
    """Each block's outline from site/data/daily-trips.json (encodeRuns rings, sfMap.decode reads them), in geoids' order."""
    if daily["geoid"] != geoids:
        sys.exit("CHECK FAILED: daily-trips.json lists different blocks from routes.json")
    return daily["outline"]


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--routes", action="store_true", help="walk, bike and car-to-work routing (VM)")
    ap.add_argument("--transit", action="store_true", help="the R5 Muni matrix (VM)")
    ap.add_argument("--osm")
    ap.add_argument("--gtfs")
    ap.add_argument("--gtfs-sha")
    ap.add_argument("--osm-timestamp")
    ap.add_argument("--gtfs-fetched", help="the date the GTFS zip was read from SFMTA (default: the record beside it, "
                                           "gtfs_read_on())")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--chunk", type=int, default=100)
    ap.add_argument("--max-memory", help="each JVM's heap limit, read by r5py from the command line")
    ap.add_argument("--paths", action="store_true", help="the walk and bike routes behind the minutes (VM)")
    ap.add_argument("--high", action="store_true", help="every block to every SFUSD high school (VM)")
    ap.add_argument("--high-schools", action="store_true", help="write high-schools.json (Mac)")
    ap.add_argument("--assigned-schools", action="store_true", help="write assigned-schools.json (Mac)")
    ap.add_argument("--assigned", action="store_true", help="every block to its assigned elementary and middle school (VM)")
    ap.add_argument("--transit-only", action="store_true", help="Muni trips that always ride (VM)")
    ap.add_argument("--extra-places", action="store_true", help="write extra-places.json from --osm (VM)")
    ap.add_argument("--jobs-out", help="--transit-only: write the itinerary pairs to this file and stop (for r5-fast-check.py)")
    ap.add_argument("--kinds", help="--transit-only for just these nearest-place kinds, comma-separated, merged into the file")
    ap.add_argument("--nth", action="store_true", help="walk, bike and car minutes to the NTH-nearest place (VM)")
    ap.add_argument("--muni-walk", action="store_true", help="the comfort of each Muni trip's walk legs, per tier (VM)")
    ap.add_argument("--muni-legs", action="store_true", help="the Muni legs behind the high school and commute minutes (VM)")
    ap.add_argument("--legs-window", type=int, help="--muni-legs: minutes of departures from DEPART_HHMM (default WINDOW_MIN)")
    ap.add_argument("--legs-walk-max", type=int,
                    help="--muni-legs: longest walk to, from or between stops, minutes (default R5's, up to LIMIT_MIN)")
    ap.add_argument("--legs-keys", help="--muni-legs: a JSON file whose \"keys\" list the pairs to route")
    ap.add_argument("--legs-only", help="--muni-legs: high, work or both, comma-separated (default both)")
    ap.add_argument("--shard", help="--muni-legs: route only shards I of N (\"I/N\" or \"I,J/N\", by each pair's "
                    "points), to split one period's pairs across machines; merge the itinerary logs, then run without it")
    ap.add_argument("--sample", type=int, help="--muni-legs: N evenly spaced pairs only, for a timing test")
    ap.add_argument("--muni-waits", choices=["schedule", "ewt", "ewt-crowd", "ewt-ukdft"], default="ewt-crowd",
                    help="Muni minutes plus each line's measured excess wait and crowding penalty at --crowd-mult "
                         "(muni-adjust.json, the published map), with MTC's crowding bands instead, plus excess wait only, "
                         "or on the schedule; not ewt-crowd writes map-<setting>.json only")
    ap.add_argument("--muni-timing", choices=["itinerary", "matrix"], default="matrix",
                    help="--transit-only, --muni-legs: matrix (the default, option C of 2026-12-08): a Muni trip's "
                         "minutes from R5's Muni-or-walk matrix, the fastest trip per departure minute at the median "
                         "minute, where it rides (riding_minutes()), and its waits, crowding and drawn route from one "
                         "itinerary search over the hour; itinerary: minutes too from the itinerary, searched in "
                         "10-minute windows (lib/r5_fast.py SPLIT_S), about five times the cost")
    ap.add_argument("--walk-cap", type=int,
                    help="--transit-only, --muni-legs: a test only, not the published map: every walk in R5's matrix "
                         "and itineraries (to, from and between stops, and the walk-only trip) stops at this many minutes, "
                         "against the exact search's LIMIT_MIN")
    ap.add_argument("--crowd-mult", type=float, default=1.4,
                    help="--transit-only, --muni-legs: a crowded bus minute counts this many minutes (Bryan, 2026-12-03: "
                         "\"And 1.4 sounds fine.\"), scaled by the share of 511 reads crowded; it picks each trip, so "
                         "a change reroutes")
    ap.add_argument("--period", choices=PERIODS, default=traffic_periods.DEFAULT,
                    help="the weekday time of day: departures in its hour, walk and bike on its traffic; but for am, "
                         "every file goes to out/convenience-map-periods/<period>/")
    ap.add_argument("--rail", choices=sorted(RAIL_SETS), default=RAIL_DEFAULT,
                    help="the R5 steps' transit feeds besides Muni's: both (BART and Caltrain, the published map), bart, "
                         "or muni (Muni only); each run with one shows what it adds (--rail-compare)")
    ap.add_argument("--rail-dir", help="where rail-gtfs.py keeps the cleaned BART and Caltrain zips (default %s)" % RAIL_DIR)
    ap.add_argument("--rail-compare", nargs="+", metavar="LABEL=MAP",
                    help="map.json files from runs with fewer feeds to more (muni=... bart=... both=...): each trip "
                         "type's headline per run, and exit 1 where adding a feed lowers any block's share")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--html", action="store_true")
    ap.add_argument("--site", action="store_true", help="with --html: the draft page's files, to site/data/convenience-map/")
    ap.add_argument("--flat-parking", action="store_true",
                    help="build with the flat CAR_ACCESS_MIN instead of each zone's TERMINAL, to map-flat.json only, for comparison")
    ap.add_argument("--older", action="store_true",
                    help="the older and disabled view (OlderWalk): with a routing flag or none, to out/convenience-map-older/ only")
    ap.add_argument("--older-compare", action="store_true",
                    help="out/convenience-map-older/compare.json: the main view against --older, per trip type")
    ap.add_argument("--profile", choices=["default", "all-ages"], default="default",
                    help="all-ages: the all-ages-and-abilities profile (lib/all_ages.py), with --group, to "
                         "out/convenience-map-all-ages/<group>/ only")
    ap.add_argument("--group", help="--profile all-ages: kids or seniors")
    ap.add_argument("--all-ages-compare", action="store_true",
                    help="out/convenience-map-all-ages/compare.json: the default model against each all-ages group")
    ap.add_argument("--scenario", help="a street scenario's JSON file (scenario_setup()): walk and bike on the changed "
                                       "blocks, every file to out/convenience-map-scenarios/<name>/<period>/")
    ap.add_argument("--scenario-full", action="store_true",
                    help="with --scenario: route the car in every step and link no output of the chain from the "
                         "period's own run (the full rerun a fast scenario run is checked against)")
    a = ap.parse_args()
    if a.muni_timing == "matrix":   # its itineraries give only the waits and crowding: one search over the hour each
        os.environ["R5_SINGLE"] = "1"   # (lib/r5_fast.py single_search(); spawned workers inherit it)
    global PARKING, SITE, MUNI_WAITS, SCENARIO_FULL
    if a.rail_compare:
        runs = [(x.split("=", 1)[0], read(x.split("=", 1)[1])) for x in a.rail_compare]
        r = rail_compare(runs)
        print("%-12s" % "trip type" + "".join("%12s" % lab for lab in r["runs"]))
        for k, by in r["headline"].items():
            print("%-12s" % k + "".join("%12s" % by[lab] for lab in r["runs"]))
        for d in r["drops"][:20]:
            print("DROP %s: %s %s %s -> %s" % tuple(d), file=sys.stderr)
        if r["drops"]:
            sys.exit("CHECK FAILED: adding a feed lowered %d block shares or headlines" % len(r["drops"]))
        return
    SITE = a.site
    if a.period != traffic_periods.DEFAULT:
        if a.site or a.html or a.older or a.profile != "default":
            sys.exit("--period writes map.json to out/convenience-map-periods/<period>/ only; the AM build's --html "
                     "writes every period's page data")
        period_setup(a.period)
    if a.scenario:
        if a.site or a.html or a.older or a.profile != "default":
            sys.exit("--scenario writes map.json to out/convenience-map-scenarios/<name>/<period>/ only")
        SCENARIO_FULL = a.scenario_full
        scenario_setup(a.scenario)
    if a.older_compare:
        from lib.stable import write_json
        d = older_compare()
        for k, x in d["kinds"].items():
            print("%-26s %8s  main %8d  older %8d  only main %s" % (x["label"], x["of"], x["main"], x["older"], x.get("only_main")))
        return write_json(str(OLDER_OUT / "compare.json"), d, indent=1, sort_keys=True)
    if a.all_ages_compare:
        from lib import all_ages
        from lib.stable import write_json
        d = all_ages.compare(read, ROOT, KINDS, SPREAD, COMPETITIVE, ALT_CUT, ALT_CUT_KINDS)
        for k, x in d["kinds"].items():
            print("%-26s of %8s  default %8d  default_70 %8d  kids %8d  seniors %8d  both %8d" % (
                x["label"], x["of"], x["default"], x["default_70"], x["kids"], x["seniors"], x["both"]))
        return write_json(str(ROOT / "out" / all_ages.OUT_NAME / "compare.json"), d, indent=1, sort_keys=True)
    if a.profile == "all-ages":
        if a.site or a.html or a.check or a.older:
            sys.exit("--profile all-ages writes map.json to out/convenience-map-all-ages/<group>/ only; no page, no --older")
        from lib import all_ages
        all_ages.setup(globals(), a.group)
    if a.older:
        if a.site or a.html or a.check:
            sys.exit("--older writes map.json to out/convenience-map-older/ only; no page, no --site")
        older_setup()
    if a.muni_waits != "ewt-crowd":
        MUNI_WAITS = a.muni_waits
        from lib.stable import write_json
        name = "map-%s.json" % a.muni_waits
        d = build()
        bad = checks(d)
        for b in bad:
            print("CHECK FAILED:", b, file=sys.stderr)
        if bad:
            sys.exit(1)
        return write_json(str(OUT / name), d, separators=(",", ":"), sort_keys=True)
    if a.flat_parking:
        PARKING = "flat"
        from lib.stable import write_json
        return write_json(str(OUT / "map-flat.json"), build(), separators=(",", ":"), sort_keys=True)
    from lib.stable import write_json
    OUT.mkdir(parents=True, exist_ok=True)
    if a.routes:
        return write_json(str(ROUTES), routes(a.workers), separators=(",", ":"), sort_keys=True)
    if a.transit:
        return write_json(str(TRANSIT), transit(a), separators=(",", ":"), sort_keys=True)
    if a.high_schools:
        return write_json(str(HIGH_SCHOOLS), high_schools(), separators=(",", ":"), sort_keys=True)
    if a.extra_places:
        return write_json(str(EXTRA_PLACES), extra_places(a.osm), separators=(",", ":"), sort_keys=True)
    if (a.transit_only or a.muni_legs) and not os.environ.get("R5_ORIG"):
        from lib import r5_fast
        try:
            r5_fast.check_jar()   # before hours of routing; each worker also loads it as it starts (_init())
        except RuntimeError as e:
            sys.exit("CHECK FAILED: %s" % e)
    if a.transit_only:
        return write_json(str(OUT / "transit-only.json"), transit_only(a), separators=(",", ":"), sort_keys=True)
    if a.high:
        return write_json(str(HIGH), high_minutes(a), separators=(",", ":"), sort_keys=True)
    if a.assigned_schools:
        return write_json(str(ASSIGNED_SCHOOLS), assigned_schools(), separators=(",", ":"), sort_keys=True)
    if a.assigned:
        return write_json(str(ASSIGNED), assigned_minutes(a), separators=(",", ":"), sort_keys=True)
    if a.paths:
        return write_json(str(PATHS), walkbike_paths(), separators=(",", ":"), sort_keys=True)
    if a.nth:
        return write_json(str(NTH_FILE), nth_minutes(a), separators=(",", ":"), sort_keys=True)
    if a.muni_legs:
        return write_json(str(MUNI_LEGS), muni_legs(a), separators=(",", ":"), sort_keys=True)
    if a.muni_walk:
        return write_json(str(MUNI_WALK), muni_walk(a), separators=(",", ":"), sort_keys=True)
    d = read(MAP) if (a.check or a.html) else build()
    bad = checks(d)
    for b in bad:
        print("CHECK FAILED:", b, file=sys.stderr)
    if bad:
        sys.exit(1)
    if a.check:
        return
    if not a.html:
        write_json(str(MAP), d, separators=(",", ":"), sort_keys=True)
    if OLDER or AA or SCENARIO or TRIP_PERIOD != traffic_periods.DEFAULT:
        return print("wrote %s" % MAP, file=sys.stderr)
    # the page from the file as written, so its lists compare equal to each period's map.json (a fresh build holds
    # tuples where the file holds lists)
    write_html(d if a.html else read(MAP))
    print("wrote %s and %s" % (MAP, SITE_OUT if SITE else EMBED / "index.html"), file=sys.stderr)


if __name__ == "__main__":
    main()
