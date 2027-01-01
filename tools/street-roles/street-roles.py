#!/usr/bin/env python3
"""The Street Roles Map's data: a role for every San Francisco street block (through, local, bike or walk), its bike level of traffic stress today and with the roles and the Biking and Rolling Plan network built, and how many commutes inside SF, up to a 30-minute e-bike ride, are connected at stress level 2 or better each way.

    python3 tools/street-roles/street-roles.py prepare --lodes <ca_od_main_JT00_2023.csv.gz>
    python3 tools/street-roles/street-roles.py parallel     # after an edit to thin_parallel's rule: the roles alone, from the held centerlines
    python3 tools/street-roles/street-roles.py rulings      # after an edit to rulings.json: the roles alone, no fetch
    python3 tools/street-roles/street-roles.py route        # on the VM: tools/street-roles/street-roles-vm.sh
    python3 tools/street-roles/street-roles.py slow         # on the laptop, after route and comfort: Slow Streets made through
    python3 tools/street-roles/street-roles.py calm         # on the laptop, after route: the calm shares
    python3 tools/street-roles/street-roles.py comfort      # on the VM: tools/street-roles/street-roles-vm.sh comfort
    python3 tools/street-roles/street-roles.py recount      # on the VM, after comfort: the cases that test the page's recount
    python3 tools/street-roles/street-roles.py check        # the quality checks alone

prepare writes site/data/street-roles/streets.json (blocks, roles, stress inputs, geometry) and
site/data/street-roles/commutes.json (block groups, where each meets the street network, commuters between them).
route adds each commute pair's shortest distance on every street (the yardstick for detour) to commutes.json and
writes the default figures to out/street-roles/summary.json. The page recomputes the "with the network" figure in
the browser when a reader changes a street's role, with the same rules (site/src/street-roles.mjs), and
tools/street-roles/parity.mjs checks the two agree on the default roles. calm writes site/data/street-roles/calm.json:
the share of walking and biking trip length that is calm, today and with the roles, on every trip (CALM below); the
page no longer shows it, and tools/travel/residents-travel.py reads its read date. comfort writes
site/data/street-roles/comfort.json, the figure the page shows: residents comfortable walking and biking to daily
places, today and with the roles (COMFORT below), and residents.json, from which the page counts them again after a
reader's change.

INPUTS, all held copies read by the scripts named, none refetched here except the lane layer on a cold cache:
  DataSF 3psu-pn9h   street centerlines, active rows: CNN, street name, end node CNNs, classcode, layer, line.
  DataSF 3t7b-gebn   posted speed limits by CNN. 0 is the 25 mph default, 99 a freeway (read as 45 here).
  SFMTA MTA.CTA_trafficlanes  LANES_OP by CNN, through pipeline/crash-augment/street/street_sources.py. On a
                     two-way street the count reads as one direction (street_fields.py), so a two-way block's
                     total is twice it, except on the blocks one-way-lanes.json lists (two-way in the
                     centerlines, one way with LANES_OP lanes in OpenStreetMap). A block with no count, or
                     0, takes 1 a direction.
  SFMTA Bike Comfort Index, 2023 draft  data/extract/sfmta-bci/scores.json: lts_ft and lts_tf, 1 to 4. A block's
                     stress is the higher direction's, as analysis/crash-profiles/crash-profiles.py reads it.
  Bikeways today     site/data/bike-history/components.json (the extended bikeway data: SFMTA's layer plus
                     the work only its project pages report). A block with a Class I path, a Class IV separated
                     lane or a Slow Street is stress 1 today, as School Trips counts it.
  The plan network   site/data/north-star/traced.geojson, the 2025 Biking and Rolling Plan's North Star map
                     traced onto CNNs, with the plan's facility per block.
  Muni streets       data/muni-streets/blocks.json, blocks a Muni route runs along.
  Census blocks      data/extract/census-blocks/2020.json, each 2020 block's interior point.
  LODES 8 OD 2023    lehd.ces.census.gov/data/lodes/LODES8/ca/od/ca_od_main_JT00_2023.csv.gz, all jobs (S000),
                     home and work block both in San Francisco, summed to block group pairs. Passed as --lodes.

ROLES, the default, in this order (ROLE_RULES below carries the sentence the page shows for each):
  walk     a pedestrian street (layer STREETS_PEDESTRI, as the centerlines spell it): stairways and paths. Not ridden
           in the stress network. The page draws them as local streets and offers no role change.
  through  a major, arterial or collector street in the city's classification (classcode 2, 3 or 4), unless the plan routes
           bikes on it without a separated bikeway, which makes it a bike street. "Separated" is the plan's own
           group: "Separated facilities are those that provide some kind of vertical separation between people
           biking and rolling and cars" (Biking and Rolling Plan, March 2025, printed pp. 74-75), and its
           Separated, Car-free and Shared-use Path facilities are that group. Shared, Shared L3 and Undecided
           are not.
  bike     any other block on the plan's network.
  local    every other surface street: residential streets (5).
  A block listed in car-free.json (closed to private cars, such as the Upper Great Highway since Prop K) is read as a
  residential street ("carfree"), so it is never through and never shadows a parallel street; a row marked keep_role
  (Market Street, where Muni, taxis and commercial vehicles still run) keeps its class's role.
  Road tunnels (classcode 5 rows named "... TUNL": Broadway's Robert C Levy Tunnel and the Stockton Street tunnel) are
  read as arterials, so they are through ("tunnel") unless the plan rule makes them bike streets. Then
  thin_parallel makes a through block local ("par") where a busier through street runs parallel within 700 ft,
  unless that leaves a block newly over a quarter mile from a through street or splits the through network; blocks
  meeting a freeway or ramp corner (classcode 1 or 6, or RAMP in the name) stay through. A road inside a park or the
  Presidio's grounds (park_roads()) never makes the street beside it local. streets.json "parallel"
  lists each street thinned, the feet made local and the street that shadowed it, and each street kept and why.
  Last, rulings.json sets some stretches by hand (apply_rulings()). It runs after thin_parallel, so a ruling changes the
  blocks inside its limits and no others: a street thinned beside one that a ruling makes local stays local, and
  unserved_par() names those blocks, whose reason becomes
  "par-set". streets.json "parallel" is the table after the rows, with the rules' own under by_rule (parallel_now()). A ruling never covers a bike street or a stairway; the build stops if one would.
  Nothing here models buses. A local street's filters take the same share of car traffic off a block with Muni as
  off any other, and no bus is slowed or rerouted, so a local street with a bus line needs filters buses can pass.
  Collectors are through so that through streets sit closer together: with arterials alone (classcode 2 and 3), 47% of the other
  ridden street miles (local and bike) lie more than a quarter mile along the street network from a through street;
  with collectors, 14% (summary.json local_far_arterials_only and local_far_from_through). What stays far includes
  Treasure Island, the Presidio and hilltop streets such as Twin Peaks Blvd.
Freeways (1), ramps (6) and class 0 rows (paper, private and unaccepted streets) are left out.

STRESS WITH THE NETWORK, by role (stress_with below), with Mekuria, Furth and Nixon's Table 4 for mixed traffic
(MTI Report 11-19, 2012, mixed() below) read at each block's posted speed and lanes. The table's lower value needs
fewer than 3 lanes and low traffic, and "LTS 2 can be achieved with mixed traffic only on streets with one lane per
direction" (p. 21):
  any      1 where the plan puts a separated bikeway on the block, whatever its role: the plan builds it either way.
  through  otherwise, today's stress.
  local    the table with low traffic, since we assume a local street's filters keep through drivers off it
           [inference -- mine]. A two-lane 25 mph street is 1, a 30 mph one 2, and two lanes a direction 3 or more.
  bike     Shared, off a Muni line and one lane a direction, a Slow Street with
           filters, 1 (the plan calls its Level I and II shared streets "All Ages and Abilities"). Other Shared, and
           Shared L3 ("manage motor vehicle speed not volume"), the table without the low-traffic value. Undecided as
           a local street.
  walk     not ridden.
A block is never rated worse than today, with one exception. Today's 1 on a Slow Street comes from its being one, so
where a reader makes one a through street the page rates it by the Bike Comfort Index instead (slow() writes those
ratings to slow-index.json, stress_with()'s "x" and model().edited() apply them). No default role does this, so no
published figure uses them. Its card gives SFMTA's own count from before it was a Slow Street, and the residents'
recount scales its traffic back to that count (slow_shares()). A block the Bike Comfort Index leaves unrated takes the table today, with
the low-traffic value on residential streets, as the report does in San Jose.

CONNECTED, Mekuria, Furth and Nixon's own definition (MTI Report 11-19, p. 14): a trip is connected at stress k
when a path using only blocks of stress k or less is less than 25% longer than the shortest path on every
street, or less than 1,760 ft longer. Trips counted: jobs held by SF residents in SF (LODES counts jobs, so a
person with two jobs counts twice), whose home and work block groups differ and whose shortest path on every
street is half a mile to a 30-minute e-bike ride (TRIP_MAX_FT, 6.8 miles). The report's own window is 0.5 to 6
miles ("not more than six miles ... not less than 0.5 miles", p. 3); we keep its floor and set the ceiling by time.
TRIP ENDS. The report moves each zone's trips to its Census blocks and joins a block to every corner around it: two
blocks are connected when any corner of one reaches any corner of the other. We do the same with one block standing for
each block group (trip_ends()): for homes, the block nearest all the block group's workers' homes, and for jobs, the
block nearest all its jobs (LODES blocks, least total distance). It joins every ridden corner within END_FT of its
outline, at the straight-line feet from its middle, and a trip's length runs middle to middle. commutes.json "ends"
holds those corners. The ends stage also counts every home block against every work block, the report's own way, into
"every_block", and check() stops if the two shares differ by more than END_GAP. One corner per block group, the older
rule, failed any trip whose one corner had only stressful blocks: 69,600 commutes today and 39,131 with the roles.
trip_use(), and calm-inputs.py's turns after it, send each trip through the pair of corners on its shortest route
(trip_corners()). "home" and "work" still hold the one corner, for older readers.
One block stands in fairly for the city but not for every block group: some sit 20 points or more from the count by
every block. So the figures are citywide only, and nothing here or on the page gives them by area.
LEFT OUT (summary.json left_out): commutes under half a mile, the report's own floor, since the 1,760 ft allowance
passes most of them whatever the streets (73% would connect today), and commutes inside one block group. A commute
with no street route at all (Treasure Island) counts, as not connected.
CROSSINGS, the report's Table 7 (pp. 27-28, no median refuge). At a corner with no signal (calm-inputs.json
signal_nodes) where the street with the most lanes is one street by name, the blocks of the other streets take the
stress of crossing it (crossings()): 3 or 4 where it has six lanes, or four at 35 mph, or up to three at 40. As in the
report, an all-way stop earns nothing. It counts in the connected figures only: the map and the miles rate blocks.
RANGE (summary.json range). Low: a trip can use only the corners on a calm side of its block. High: it can also go one
more block past its corners at any stress. Both rate crossings.
MARKET STREET, from Steuart to Van Ness, is graded by one setting, MARKET_GRADE. None keeps SFMTA's index grade.
summary.json market_if holds the counts at 2 and at 3 whatever the setting.
The street network is two-way for bikes, so the figures still run high there.

CALM, the share of trip length on calm streets through calm crossings, the crash fix explorer's measure
(analysis/crash-profiles/outcomes.py calm_network(), lib/calm.py), weighted by every trip SF residents make in SF's
ActivitySim run (lib/trip_weights.py: walks up to 30 minutes, rides half a mile to 8 miles). Today it is the
explorer's own figure. With the roles, each block takes its role's stress (stress_with, walk_stress), a traffic factor
on its measured peak hour and its crossing volume, and for a new Slow Street a speed cut (role_effect()), and is then
held to the same three tests: stress 1 or 2 with under 100 cars at the peak hour, for biking an 85th percentile of
20 mph or less, and no stressful crossing at its far end. The factors are outcomes.py's, each with its source there:
  local            0.68, the London LTN median inside the cells (Thomas and Aldred 2024, FILTER_TRAFFIC["ltn"]), the
                   factor the explorer's street hierarchy fix uses for side streets kept to local access.
  through          1.04, the same study's median change on boundary roads, +4% (mean +1%; data/evidence/studies.json
                   thomas-aldred-2024-ltn-traffic). It can push a counted block over the line, and makes crossing
                   a through street harder.
  bike, shared     a new Slow Street (off a Muni line, one lane a direction, posted 25 mph or less): 0.434, SF's Slow
                   Streets against background (FILTER_TRAFFIC["slow"]), and the 85th percentile 3.6 mph lower
                   (outcomes.py SLOW, mid).
  bike, undecided  as local. Other shared and Shared L3: 1.
  any role         a block where the plan puts a Separated, Car-free or Shared-use Path facility is bike stress 1 and
                   calm for biking whatever the traffic and speed beside it (flex posts or better, as
                   connected-network-plan prices it), its corners still tested.
A block that is a Slow Street today keeps its traffic and speed, unless it becomes a through street: its volume-line
count and its speed are from after it became one. Its crossing volume can be an older count or the layer's estimate,
as in the explorer's own figure. The local role takes the LTN rule's stress change too (the table's light-traffic
value), on every local block, Muni streets included, where the explorer's hierarchy fix leaves stress alone. Filters' and roles' effect on speed elsewhere isn't sized in outcomes.py, so it isn't
here. The speed pools unmeasured blocks draw on keep today's volume bands [inference -- mine].

COMFORT, the comfort score (lib/comfort.py; Bryan's ruling of 2026-11-29 that it is the main measure, and his
2026-12-01 ask that the map "use the latest from comfort map ... share some underlying components"). The trips and
the trip layer are tools/travel/residents-travel.py's, imported, not copied: every populated 2020 census block's walk
or ride of up to 15 minutes to the nearest grocery store, library, park, commercial district, elementary and high
school (trip_set()), each scored as its least comfortable block on its best route within the detour
cap (Net, comfort_access()). Work is left out: How Residents Travel scores the commute on other trips. Traffic is
read at How Residents Travel's time of day (its TRIP_PERIOD, the weekday AM peak, imported so the two can't drift), so
today's figures are How Residents Travel's, and comfort() stops on any kind that differs. With the roles, role_changes() turns each
block's role into what lib/comfort.py reads, by role_effect()'s rules (CALM above): the traffic factor (local 0.68,
through 1.04, a new Slow Street 0.434), which also scales the class median a block with no count takes; a lane with
flex posts in every direction a block carries traffic where the plan puts a separated bikeway; a new Slow Street
scored as one, its counted speeds 3.6 mph lower; and a Slow Street made a through street scored as an ordinary
street, its counted traffic divided by 0.434 and its counted speeds 3.6 mph higher before the through rise. ComfortNetwork.with_changes() applies them on today's scale (its own docstring). The page's table is the
expected residents comfortable biking, averaged over the six kinds, each weighted by its share of the trips SF residents
make to them (trip-weights.json, trip_weights()), out of every resident.
The page counts again after a reader's role changes, in the browser, with every trip free to take its new best route
(site/src/street-roles-residents.mjs): comfort_access()'s own search over residents.json (residents_file()), so it
gives this build's figures exactly today, with the default roles and with every street local or through
(tools/street-roles/parity.mjs), and recount scores 46 sets of changed streets for its test. A changed block takes its
comfort as that role; corners set no share (Bryan, 2026-12-08). comfort.json also keeps each trip's route with the
default roles, which About's share of rides comes from.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import collections
import copy
import csv
import gzip
import heapq
import itertools
import json
import math
import os

from lib import divided_streets, stable  # noqa: E402

ROOT = paths.ROOT
SITE_DATA = os.path.join(ROOT, "site", "data", "street-roles")
STREETS = os.path.join(SITE_DATA, "streets.json")
COMMUTES = os.path.join(SITE_DATA, "commutes.json")
OUT = os.path.join(ROOT, "out", "street-roles")
SUMMARY = os.path.join(OUT, "summary.json")
BCI = os.path.join(ROOT, "data", "extract", "sfmta-bci", "scores.json")
COMPONENTS = os.path.join(ROOT, "site", "data", "bike-history", "components.json")
TRACED = os.path.join(ROOT, "site", "data", "north-star", "traced.geojson")
MUNI = os.path.join(ROOT, "data", "muni-streets", "blocks.json")
OUTLINES = os.path.join(ROOT, "data", "extract", "census-blocks", "outlines-2020.json")
BLOCKS = os.path.join(ROOT, "data", "extract", "census-blocks", "2020.json")
CAR_FREE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "car-free.json")
STREET_GAPS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "street-gaps.json")
ONE_WAY_LANES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "one-way-lanes.json")
RULINGS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "rulings.json")
CALM_FILE = os.path.join(SITE_DATA, "calm.json")
COMFORT_FILE = os.path.join(SITE_DATA, "comfort.json")
CASES_FILE = os.path.join(ROOT, "tools", "street-roles", "residents-cases.json")
WEIGHTS_FILE = os.path.join(ROOT, "tools", "street-roles", "trip-weights.json")
RESIDENTS_FILE = os.path.join(SITE_DATA, "residents.json")   # what the page needs to route residents again after a change
SLOW_FILE = os.path.join(SITE_DATA, "slow-index.json")
SLOW_COUNTS = os.path.join(ROOT, "data", "slow-streets", "evaluations.csv")
CALM_INPUTS = os.path.join(ROOT, "data", "extract", "calm-inputs", "calm-inputs.json")
OUTCOMES = os.path.join(ROOT, "analysis", "crash-profiles", "outcomes.py")
# Traffic factors on a block's peak hour by role (module docstring, CALM). BOUNDARY: Thomas and Aldred 2024's median
# change on LTN boundary roads, +4%; LTN and SLOW_STREET are read from outcomes.py's FILTER_TRAFFIC in calm().
BOUNDARY = 1.04

CENTERLINE_SELECT = "cnn,streetname,f_st,t_st,f_node_cnn,t_node_cnn,classcode,layer,oneway,analysis_neighborhood,line"
SF = "06075"
FT_PER_M = 3.28084
MILE = 5280
# A commute is in reach when its shortest route takes 30 minutes or less (Bryan, 2026-11-28: "Anything within a
# 30 minute ebike ride is fine"). E-bike: 21.9 km/h, the average over route sections of e-bikes assisted to 25 km/h
# in ETH Zurich's GPS study of 17,000 rides (Maurer et al., Journal of Cycling and Micromobility Research, 2025, as
# swissinfo.ch reported it on 2025-07-25) [secondary -- verify]. Door to door every bike type was slower, and the
# report gives no grade adjustment, so this is a flat speed and the reach is the upper end. The method's half-mile
# floor stays: under it the 1,760 ft allowance makes every trip connected.
EBIKE_FT_PER_MIN = 21.9 * 1000 * FT_PER_M / 60
TRIP_MIN_FT, TRIP_MAX_FT = 0.5 * MILE, round(30 * EBIKE_FT_PER_MIN)
DETOUR_RATIO, DETOUR_FT = 1.25, 1760
MARKET_GRADE = None         # Market Street's bike stress today, Steuart to Van Ness, at worst this; None: SFMTA's index
MARKET_LIMITS = {"street": "MARKET ST", "from": "STEUART ST", "to": "VAN NESS AVE"}
END_FT = 75                 # a corner this close to a Census block's outline is on the block (centerlines run beside the outline)
END_GAP = 0.02              # how far one block per block group may sit from every block, as a share of commutes
LOW = 2                     # the stat's stress level: LTS 2, "tolerated by the mainstream adult population"
SEPARATED = ("Separated", "Car-free", "Shared-use Path")
# The plan's facility per block, as one letter the page reads.
PLAN_CODE = {"Separated": "S", "Car-free": "C", "Shared-use Path": "P", "Shared": "H", "Shared L3": "L", "Undecided": "U"}
ROLES = ("through", "local", "bike", "walk")
# Why the default rule gave a block its role, the sentence its card shows.
ROLE_RULES = {
    "art": "An arterial or major street in the city's street classification, so it carries through traffic.",
    "col": "A collector street in the city's street classification, so it carries through traffic. Collectors space "
           "through streets closer, so drivers don't cross a neighborhood on local streets.",
    "art-sep": "A main street in the city's street classification, where the Biking and Rolling Plan puts a separated "
               "bikeway. It carries through traffic, with bikes kept apart.",
    "art-brp": "A main street in the city's street classification, but the Biking and Rolling Plan routes bikes on it "
               "without a separated bikeway, so we make it a bike street.",
    "brp": "On the North Star network, the bike routes the City's Biking and Rolling Plan aims to build.",
    "loc": "A residential street in the city's street classification, so it serves local trips.",
    "walk": "A stairway or path for people on foot. It shows as a local street and isn't ridden.",
    "tunnel": "A road tunnel. There's no other way through the hill, so it carries through traffic.",
    "carfree": "Closed to private cars, so it carries no through traffic, though the city's street classification "
               "still lists it as a main street.",
    "par": "A main street in the city's street classification, but a busier parallel through street runs within a "
           "block, so this one serves local trips.",
}
# Parallel thinning (Bryan, 2026-11-28: "do we really need adjacent through streets like at Hyde and both adjacent
# streets?"; "O'Farrell doesn't need to be if Geary is a through street"; "every big street in Soma is a through
# street. That seems unnecessary."). A through block is shadowed when a through block of a busier street runs within
# PAR_NEAR_FT of its midpoint, within PAR_BEARING degrees of its direction, without sharing a corner. 700 ft covers
# a SoMa block (Mission to Howard is about 630 ft between centerlines) and Hyde to Larkin (about 480 ft).
PAR_NEAR_FT, PAR_BEARING = 700, 20
# Classcodes that carry through traffic: 2 major, 3 arterial, 4 collector.
THROUGH_CLASSES = ("2", "3", "4")
# Walking trips: commutes whose shortest route takes 30 minutes or less at 270 ft a minute, Fruin's average
# unimpeded walking speed, as NYC DCP's Pedestrian Level of Service Study, Phase I (2006), Appendix A, p. 91
# quotes it [secondary -- verify]. Bryan, 2026-11-28: "use 30 minute walk at average walking pace".
WALK_FT_PER_MIN = 270
WALK_MAX_FT = 30 * WALK_FT_PER_MIN
SURFACE = {"2", "3", "4", "5"}


def haversine_ft(a, b):
    la1, la2 = math.radians(a[1]), math.radians(b[1])
    dla, dlo = la2 - la1, math.radians(b[0] - a[0])
    h = math.sin(dla / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin(dlo / 2) ** 2
    return 2 * 6371008.8 * math.asin(math.sqrt(h)) * FT_PER_M


def mixed(mph, total, per_dir, low):
    """Mekuria, Furth and Nixon, Table 4, mixed traffic. Up to 25 mph: 2-3 lanes LTS 1 (the lower value) or 2, 4-5
    lanes 3, 6+ 4. 30 mph: 2-3 lanes 2 or 3, 4+ 4. 35+ mph: 4. The lower value only with fewer than 3 lanes and low
    traffic (the table's note), and "LTS 2 can be achieved with mixed traffic only on streets with one lane per
    direction" (p. 21), so 2 or more lanes a direction is at least 3."""
    if mph > 30 or total >= 6:
        return 4
    if total >= 4:
        return 3 if mph <= 25 else 4
    lower = low and total < 3
    v = (1 if lower else 2) if mph <= 25 else (2 if lower else 3)
    return max(v, 3) if per_dir >= 2 else v


def stress_with(role, b):
    """A block's stress with the roles and the plan network built (module docstring, STRESS WITH THE NETWORK).
    b: {"t": today's stress, "l": total lanes, "d": lanes a direction, "s": posted mph, "p": plan code or "",
    "m": 1 on a Muni line, "x": the index's rating, only on a Slow Street a reader makes through}. None: not ridden."""
    t, p = b["t"], b["p"]
    sep = p in ("S", "C", "P")
    if role == "walk":
        return None
    if sep:
        return 1
    if role == "through":
        return b.get("x") or t
    if role == "bike" and p and p != "U":
        if p == "H" and not b["m"] and b["d"] < 2:
            v = 1
        else:
            v = mixed(b["s"], b["l"], b["d"], False)
    else:
        v = mixed(b["s"], b["l"], b["d"], True)
    return min(t, v)


def walk_stress(role, b, network):
    """The traffic beside a walking route, on the same 1 to 4 scale: Table 4's mixed-traffic rating from speed and
    lanes, with no credit for a bike facility, which doesn't change the traffic beside a sidewalk. Today no street gets
    the light-traffic value. With the network a local street gets it (its filters keep through drivers off), and a
    plan Shared street off a Muni line with one lane a direction is 1, a Slow Street with filters. Undecided plan
    streets are as local streets. Stairways and paths are 1. b as for stress_with. [inference -- mine]"""
    if role == "walk":
        return 1
    base = mixed(b["s"], b["l"], b["d"], False)
    if not network:
        return base
    p = b["p"]
    if role == "local" or (role == "bike" and p in ("U", "")):
        return min(base, mixed(b["s"], b["l"], b["d"], True))
    if role == "bike" and p == "H" and not b["m"] and b["d"] < 2:
        return 1
    return base


def default_role(cls, layer, plan):
    if layer.startswith("STREETS_PEDESTRI"):
        return "walk", "walk"
    main = cls in THROUGH_CLASSES
    if plan:
        if main:
            return ("through", "art-sep") if plan in SEPARATED else ("bike", "art-brp")
        return "bike", "brp"
    if main:
        return "through", "art" if cls in ("2", "3") else "col"
    return "local", "loc"


def through_far(cols, thr, ridden):
    """The set of ridden non-through blocks whose nearer end is more than a quarter mile along ridden streets from a
    through block's corner."""
    adj = collections.defaultdict(list)
    for i in ridden:
        adj[cols["a"][i]].append((cols["b"][i], cols["ft"][i]))
        adj[cols["b"][i]].append((cols["a"][i], cols["ft"][i]))
    h = sorted({n for i in ridden if thr[i] for n in (cols["a"][i], cols["b"][i])})
    h = [(0, n) for n in h]
    dist = {}
    while h:
        d, u = heapq.heappop(h)
        if u in dist:
            continue
        dist[u] = d
        for v, w in adj[u]:
            if v not in dist:
                heapq.heappush(h, (d + w, v))
    return {i for i in ridden if not thr[i]
            and min(dist.get(cols["a"][i], 1e12), dist.get(cols["b"][i], 1e12)) > MILE / 4}


def through_parts(cols, thr, n, keep):
    """Connected pieces of the through network that hold a block of a street other than n, or a block in keep."""
    par = {}

    def find(x):
        par.setdefault(x, x)
        while par[x] != x:
            par[x] = par[par[x]]
            x = par[x]
        return x
    for i, t in enumerate(thr):
        if t:
            u, v = find(cols["a"][i]), find(cols["b"][i])
            if u != v:
                par[u] = v
    return find, {find(cols["a"][i]) for i, t in enumerate(thr) if t and (cols["name"][i] != n or i in keep)}


# The card's reason on a "par" block whose bigger parallel street rulings.json then made local (unserved_par()).
PAR_SET = ("The City calls this a main street. Our rules made it local because a bigger street runs a block away. We later "
           "made that bigger street local too, and left this one as it was.")


def park_roads(cols, layers):
    """Which through blocks are on a road inside a park or the Presidio's grounds: one whose through blocks, joined end
    to end under its name, lie mostly in the centerlines' PARKS layers. A City street with a block or two in those
    layers, as Fell and Oak have at the Panhandle's end, isn't one. layers: each block's centerline layer."""
    thr = [i for i, r in enumerate(cols["role"]) if ROLES[r] == "through"]
    top = {i: i for i in thr}

    def find(x):
        while top[x] != x:
            top[x] = top[top[x]]
            x = top[x]
        return x
    at = {}
    for i in thr:
        for end in (cols["a"][i], cols["b"][i]):
            top[find(i)] = find(at.setdefault((cols["name"][i], end), i))
    feet, park = collections.Counter(), collections.Counter()
    for i in thr:
        feet[find(i)] += cols["ft"][i]
        park[find(i)] += cols["ft"][i] if layers[i].startswith("PARKS") else 0
    return {i for i in thr if 2 * park[find(i)] > feet[find(i)]}


def ramp_corners(rows, node_ix):
    """The corners where a freeway or a ramp meets the kept blocks. Blocks there keep their through role: drivers need
    them to reach the ramp."""
    out = set()
    for r in rows:
        if (r.get("classcode") or "") in ("1", "6") or "RAMP" in (r.get("streetname") or "").upper():
            for k in ("f_node_cnn", "t_node_cnn"):
                n = str(r.get(k) or "").split(".")[0]
                if n in node_ix:
                    out.add(node_ix[n])
    return out


def thin_parallel(cols, runs, ramp_nodes, in_park):
    """Make a through block local ("par") where a busier parallel through street runs within a block of it.

    Streets are taken least busy first: lower classcode, then fewer lanes, then fewer through feet. A street's
    shadowed blocks go local only if that leaves no ridden block newly more than a quarter mile from a through
    street and doesn't split the rest of the through network into more pieces; otherwise the street keeps them.
    What is left of a demoted street touching no other through street goes too, on the same spacing test. Tunnels
    and blocks meeting a freeway or ramp corner are never demoted. The blocks in in_park (park_roads()) shadow nothing:
    a road inside a park doesn't stand in for the city street beside it. Returns {street: (feet made local, the busier
    street that shadowed it)}, and {street: reason kept} for the streets that kept their blocks."""
    n = len(cols["cnn"])
    through, walk = ROLES.index("through"), ROLES.index("walk")
    ridden = [i for i in range(n) if cols["role"][i] != walk]
    thr = [cols["role"][i] == through for i in range(n)]
    name = cols["name"]
    keep = {i for i in range(n) if thr[i] and (cols["why"][i] == "tunnel" or "RAMP" in name[i].upper()
                                               or cols["a"][i] in ramp_nodes or cols["b"][i] in ramp_nodes)}
    lat0 = 37.76
    fx, fy = 364000 * math.cos(math.radians(lat0)), 364000
    pts = [[((p[0] + 122.44) * fx, (p[1] - lat0) * fy) for p in run] for run in runs]
    mid = [((q[0][0] + q[-1][0]) / 2, (q[0][1] + q[-1][1]) / 2) for q in pts]
    bear = [math.degrees(math.atan2(q[-1][1] - q[0][1], q[-1][0] - q[0][0])) % 180 for q in pts]

    def seg_ft(p, q):
        best = 1e18
        for a, b in zip(q, q[1:]):
            vx, vy = b[0] - a[0], b[1] - a[1]
            l2 = vx * vx + vy * vy
            t = 0 if l2 == 0 else max(0, min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2))
            best = min(best, math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy))
        return best

    rank = {}
    for i in range(n):
        if thr[i]:
            c, l, f = rank.get(name[i], (-99, 0, 0))
            rank[name[i]] = (max(c, -cols["cls"][i]), max(l, cols["lanes"][i]), f + cols["ft"][i])
    cell = PAR_NEAR_FT
    grid = collections.defaultdict(list)
    for i in range(n):
        if thr[i] and i not in in_park:
            grid[(int(mid[i][0] // cell), int(mid[i][1] // cell))].append(i)
    shadow = {}
    for i in range(n):
        if not thr[i] or i in keep:
            continue
        gx, gy = int(mid[i][0] // cell), int(mid[i][1] // cell)
        best = None
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for j in grid[(gx + dx, gy + dy)]:
                    if name[j] == name[i] or rank[name[j]] <= rank[name[i]]:
                        continue
                    db = abs(bear[i] - bear[j])
                    if min(db, 180 - db) > PAR_BEARING:
                        continue
                    if {cols["a"][j], cols["b"][j]} & {cols["a"][i], cols["b"][i]}:
                        continue
                    if seg_ft(mid[i], pts[j]) <= PAR_NEAR_FT and (best is None or rank[name[j]] > rank[best]):
                        best = name[j]
        if best:
            shadow[i] = best
    by = collections.defaultdict(list)
    for i in sorted(shadow):
        by[name[i]].append(i)
    far = through_far(cols, thr, ridden)
    demoted, kept = {}, {}
    for st in sorted(by, key=lambda x: (rank[x], x)):
        blocks = by[st]
        before = len(through_parts(cols, thr, st, keep)[1])
        for i in blocks:
            thr[i] = False
        far1 = through_far(cols, thr, ridden)
        split = len(through_parts(cols, thr, st, keep)[1]) > before
        if far1 - far or split:
            for i in blocks:
                thr[i] = True
            kept[st] = "spacing" if far1 - far else "connectivity"
            continue
        far = far1
        find, other = through_parts(cols, thr, st, keep)
        stub = [i for i in range(n) if thr[i] and name[i] == st and i not in keep and find(cols["a"][i]) not in other]
        for i in stub:
            thr[i] = False
        far2 = through_far(cols, thr, ridden)
        if far2 - far:
            for i in stub:
                thr[i] = True
            stub = []
        else:
            far = far2
        by_whom = collections.Counter(shadow[i] for i in blocks).most_common()
        demoted[st] = (sum(cols["ft"][i] for i in blocks + stub), min(by_whom, key=lambda x: (-x[1], x[0]))[0])
        for i in blocks + stub:
            cols["role"][i] = ROLES.index("local")
            cols["why"][i] = "par"
    return {"demoted": {k: list(v) for k, v in sorted(demoted.items())}, "kept": dict(sorted(kept.items()))}


def decode_runs(lines):
    """encode_runs() undone: each block's line as [(lon, lat), ...]."""
    out, k, x, y = [], 0, 0, 0
    for n in lines["n"]:
        run = []
        for _ in range(n):
            x += lines["d"][k]
            y += lines["d"][k + 1]
            k += 2
            run.append((x / 1e5, y / 1e5))
        out.append(run)
    return out


def ruling_blocks(cols, runs, r):
    """Indexes of the blocks a ruling covers: the street's blocks whose midpoint lies between the corners where it meets
    its two cross streets, both sides of a divided street included. Stops when the street doesn't meet one of them."""
    at = collections.defaultdict(set)
    xy = {}
    for i, name in enumerate(cols["name"]):
        for n, p in ((cols["a"][i], runs[i][0]), (cols["b"][i], runs[i][-1])):
            at[n].add(name)
            xy[n] = p
    own = [i for i, name in enumerate(cols["name"]) if name == r["street"]]
    corners = {n for i in own for n in (cols["a"][i], cols["b"][i])}
    kx = math.cos(math.radians(37.76))
    ends = []
    for k in ("from", "to"):
        pts = [xy[n] for n in corners if r[k] in at[n]]
        if not pts:
            raise SystemExit("rulings: %s doesn't meet %s" % (r["street"], r[k]))
        ends.append((sum(p[0] for p in pts) / len(pts) * kx, sum(p[1] for p in pts) / len(pts)))
    (x0, y0), (x1, y1) = ends
    vx, vy = x1 - x0, y1 - y0
    length2 = vx * vx + vy * vy
    if not length2:
        raise SystemExit("rulings: %s from %s to %s has no length" % (r["street"], r["from"], r["to"]))

    def along(i):
        p, q = runs[i][0], runs[i][-1]
        return (((p[0] + q[0]) / 2 * kx - x0) * vx + ((p[1] + q[1]) / 2 - y0) * vy) / length2
    return [i for i in own if 0 < along(i) < 1]


def decoded_runs(streets):
    """Each block's line as (lon, lat) points, from streets.json's own encoding."""
    L, out, k, x, y = streets["lines"], [], 0, 0, 0
    for n in L["n"]:
        run = []
        for _ in range(n):
            x += L["d"][k]
            y += L["d"][k + 1]
            k += 2
            run.append((x / 1e5, y / 1e5))
        out.append(run)
    return out


def grade_market(streets, grade=MARKET_GRADE):
    """Holds Market Street's stress today to the grade at worst, or puts the index's back (None). In place."""
    today = streets["blocks"]["today"]
    for i, t in streets.pop("market", {}).get("index", ()):
        today[i] = t
    if grade is not None:
        ix = [i for i in ruling_blocks(streets["blocks"], decoded_runs(streets), MARKET_LIMITS) if today[i] > grade]
        streets["market"] = {"grade": grade, "index": [[i, today[i]] for i in ix]}
        for i in ix:
            today[i] = grade
    return streets


def load_rulings(path=None):
    with open(path or RULINGS, encoding="utf-8") as fh:
        rows = json.load(fh)["rulings"]
    if len({r["id"] for r in rows}) != len(rows):
        raise SystemExit("rulings: two rows share an id")
    for r in rows:
        if r["role"] not in ("through", "local"):
            raise SystemExit("rulings: %s has role %s; a ruling sets through or local" % (r["id"], r["role"]))
        if (r["role"] == "local") != bool(r.get("beside")):
            raise SystemExit("rulings: %s: a local stretch names the street beside it that takes its through traffic, and "
                             "a through one doesn't" % r["id"])
    return rows


def apply_rulings(streets, rows):
    """Set the roles rulings.json gives by hand, on streets (streets.json) in place. streets["rulings"] keeps each row's
    blocks with the role and reason the rules gave them, so a second call undoes the first before it applies rows: the
    result depends on the rules and the rows alone."""
    cols = streets["blocks"]
    for old in streets.get("rulings", ()):
        for i, (role, why) in zip(old["blocks"], old["was"]):
            cols["role"][i], cols["why"][i] = role, why
        streets["rules"].pop("set-" + old["id"], None)
    for i, w in enumerate(cols["why"]):
        if w == "par-set":
            cols["why"][i] = "par"
    streets["rules"].pop("par-set", None)
    streets["rulings"] = []
    by_rule = streets["parallel"].get("by_rule") or {k: dict(v) for k, v in streets["parallel"].items()}
    runs = decode_runs(streets["lines"])
    taken = {}
    for r in rows:
        ix = ruling_blocks(cols, runs, r)
        for i in ix:
            if ROLES[cols["role"][i]] not in ("through", "local"):
                raise SystemExit("rulings: %s covers block %s, a %s block" % (r["id"], cols["cnn"][i], ROLES[cols["role"][i]]))
            if i in taken:
                raise SystemExit("rulings: %s and %s both cover block %s" % (taken[i], r["id"], cols["cnn"][i]))
            taken[i] = r["id"]
        streets["rulings"].append({**{k: r[k] for k in ("id", "street", "from", "to", "role", "beside", "date") if k in r},
                                   "blocks": ix, "was": [[cols["role"][i], cols["why"][i]] for i in ix]})
        streets["rules"]["set-" + r["id"]] = r["reason"]
        for i in ix:
            cols["role"][i], cols["why"][i] = ROLES.index(r["role"]), "set-" + r["id"]
    # A "par" block whose bigger street a row made local no longer has one, so its card says so.
    for i in unserved_par(streets):
        cols["why"][i] = "par-set"
        streets["rules"]["par-set"] = PAR_SET
    streets["parallel"] = parallel_now(cols, by_rule)
    return streets


def parallel_now(cols, by_rule):
    """thin_parallel()'s table after the rows: a street leaves demoted when none of its blocks is local beside a bigger
    street any more, and leaves kept when none of its blocks is through. by_rule holds the table as the rules gave it."""
    feet, thr = collections.Counter(), set()
    for i, n in enumerate(cols["name"]):
        if cols["why"][i] == "par":
            feet[n] += cols["ft"][i]
        if ROLES[cols["role"][i]] == "through":
            thr.add(n)
    return {"demoted": {k: [feet[k], v[1]] for k, v in by_rule["demoted"].items() if feet[k]},
            "kept": {k: v for k, v in by_rule["kept"].items() if k in thr}, "by_rule": by_rule}


def unserved_par(streets):
    """Indexes of the "par" blocks that had a through street beside them (thin_parallel's distance and direction) before
    the rulings and have none after them, because a ruling made that street local. The rule itself leaves other "par"
    blocks with none, where the street that shadowed them was made local in its turn; those aren't listed here."""
    B = streets["blocks"]
    runs = decode_runs(streets["lines"])
    fx, fy = 364000 * math.cos(math.radians(37.76)), 364000
    pts = [[(p[0] * fx, p[1] * fy) for p in run] for run in runs]
    bear = [math.degrees(math.atan2(q[-1][1] - q[0][1], q[-1][0] - q[0][0])) % 180 for q in pts]
    after = {i for i, r in enumerate(B["role"]) if ROLES[r] == "through"}
    gone = [i for r in streets["rulings"] for i, w in zip(r["blocks"], r["was"])
            if ROLES[w[0]] == "through" and i not in after]

    def feet(p, q):
        best = 1e18
        for a, b in zip(q, q[1:]):
            vx, vy = b[0] - a[0], b[1] - a[1]
            l2 = vx * vx + vy * vy
            t = 0 if l2 == 0 else max(0, min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2))
            best = min(best, math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy))
        return best

    def beside(i, j):
        d = abs(bear[i] - bear[j])
        mid = ((pts[i][0][0] + pts[i][-1][0]) / 2, (pts[i][0][1] + pts[i][-1][1]) / 2)
        return (min(d, 180 - d) <= PAR_BEARING and B["name"][i] != B["name"][j]
                and not {B["a"][i], B["b"][i]} & {B["a"][j], B["b"][j]} and feet(mid, pts[j]) <= PAR_NEAR_FT)
    return [i for i, w in enumerate(B["why"]) if w == "par" and any(beside(i, j) for j in gone)
            and not any(beside(i, j) for j in after)]


def role_effect(role, b, slow_today, ltn, slow_f):
    """What a block's role does to it with the network, for the calm test: (traffic factor, bike stress, walk stress,
    separated for biking, new Slow Street). b as for stress_with; slow_today: the block is a Slow Street today; ltn and
    slow_f: the local and Slow Street traffic factors. Stress is before the volume line. None: a stairway or path."""
    if role == "walk":
        return None
    p = b["p"]
    # The plan's separated bikeway is built whatever the street's role, as outcomes.py's connected-network-plan
    # credits it, so a street made local keeps it, as in stress_with().
    sep = p in ("S", "C", "P")
    # A new Slow Street: outcomes.py's slow_new() rule (one lane a direction, posted 25 mph or less) on a shared plan
    # street off a Muni line; the explorer also asks for an LTN cell, which the roles don't use.
    slow = role == "bike" and p == "H" and not b["m"] and b["d"] < 2 and b["s"] <= 25
    if role == "through":
        f = BOUNDARY
    elif role == "local" or (role == "bike" and p in ("U", "")):
        f = ltn
    elif slow:
        f = slow_f
    else:
        f = 1.0
    if slow_today and role != "through":
        f, slow = 1.0, False
    return f, stress_with(role, b), walk_stress(role, b, True), sep, slow


def calm_state(C, effects, loads, cut_mph):
    """(bike stress, walk stress, fix state) for lib/calm.py's CalmNetwork weights() and hits(), with each block's
    role_effect() in effects (None: a stairway or path, as today). loads: {block index: measured peak load over the
    calm line} (crash-profiles.py traffic_tests()). A block is held out of stress 1 and 2 when its load times its
    factor is 1 or more; for biking, not when it is separated (today's counted bikeways or the plan's)."""
    from lib.calm import CUT_STRESS
    n = C.n
    b2, w2 = list(C.bk_raw), list(C.wk_raw)
    factor, cut, seps = [1.0] * n, {}, set()
    for i in range(n):
        e = effects[i]
        if e is None:
            b2[i], w2[i] = C.bk[i], C.wk[i]
            continue
        f, nb, nw, sep, slow = e
        factor[i] = f
        if sep:
            seps.add(i)
        if slow:
            cut[i] = cut_mph
        held = loads.get(i, 0) * f >= 1
        if C.bk_raw[i] is not None:
            b2[i] = min(C.bk_raw[i], nb)
            if held and not (sep or C.sep_ok[i]):
                b2[i] = max(b2[i], CUT_STRESS)
        w2[i] = min(C.wk_raw[i], nw)
        if held:
            w2[i] = max(w2[i], CUT_STRESS)
    return b2, w2, {"cut": cut, "separates": seps, "block_traffic": {i: f for i, f in enumerate(factor) if f != 1.0}}, factor


def encode_runs(runs):
    """Lines as {n: points per run, d: offsets in 1e-5 degrees}, as site/src/maplibre.mjs encodeRuns writes them
    (tol 0), so the page decodes them with sfMap.decode."""
    n, d = [], []
    cx = cy = 0
    for run in runs:
        pts = []
        for c in run:
            p = (int(round(c[0] * 1e5)), int(round(c[1] * 1e5)))
            if not pts or pts[-1] != p:
                pts.append(p)
        n.append(len(pts))
        for x, y in pts:
            d += [x - cx, y - cy]
            cx, cy = x, y
    return {"n": n, "d": d}


# ---- prepare ------------------------------------------------------------------------------------------------------

def centerlines():
    import sfdata  # lib/, on the path paths puts there
    r = sfdata.fetch("3psu-pn9h", select=CENTERLINE_SELECT, where="active='true'", floor=15000)
    return r.rows, r.fetched_on.isoformat()


def speed_limits():
    import sfdata
    r = sfdata.fetch("3t7b-gebn", floor=15000)
    out = {}
    for row in r.rows:
        c = str(row.get("cnn") or "").split(".")[0]
        try:
            v = int(float(row.get("speedlimit") or 0))
        except ValueError:
            continue
        # 99 marks a freeway with no limit. On a surface block (ramps the centerlines class as streets) it reads as
        # 45 mph, the highest posted limit in the layer, so the table rates it 4 [inference -- mine].
        out[c] = max(out.get(c, 0), 25 if v == 0 else 45 if v == 99 else v)
    return out, r.fetched_on.isoformat()


def lanes():
    sys.path.insert(0, os.path.join(ROOT, "pipeline", "crash-augment", "street"))
    import street_sources
    src = street_sources._arcgis("lanes", False)
    out = {}
    for f in src.rows:
        a = f.get("attributes", f)
        c = str(a.get("CNN") or "").split(".")[0]
        v = a.get("LANES_OP")
        if c and v is not None:
            out[c] = max(out.get(c, 0), int(v))
    return out, src.read_on


def bci():
    d = json.load(open(BCI, encoding="utf-8"))
    out = {}
    for r in d["records"]:
        v = [x for x in (r.get("lts_ft"), r.get("lts_tf")) if x]
        if v:
            out[str(r["cnn"]).split(".")[0]] = max(int(x) for x in v)
    return out, d["fetched_on"]


def all_ages_today():
    """CNNs with a Class I path, a Class IV separated lane or a Slow Street in the latest year of the extended data."""
    d = json.load(open(COMPONENTS, encoding="utf-8"))
    out = set()
    for k, v in d["blocks"].items():
        if set(v.get("m", {})) & {"1", "4"} or v.get("s") is not None:
            out.add(str(k).split(".")[0])
    return out, d["year"]


def plan_blocks():
    d = json.load(open(TRACED, encoding="utf-8"))
    out = {}
    rank = {f: i for i, f in enumerate(("Separated", "Car-free", "Shared-use Path", "Shared L3", "Shared", "Undecided"))}
    for f in d["features"]:
        p = f["properties"]
        c, fac = str(p["cnn"]), p["facility"]
        if fac not in PLAN_CODE:
            continue
        # A block the trace gave two facilities keeps the more separated one.
        if c not in out or rank[fac] < rank[out[c]]:
            out[c] = fac
    return out


COMMUTES_ABOUT = (
    "Jobs in SF held by SF residents, LEHD LODES 8 OD 2023 (S000), by home and work 2020 block group. ends.home[g] and "
    "ends.work[g]: the corners of the Census block standing for block group g's homes and jobs, each [network node, feet "
    "from the block's middle]. pairs[o]: [work bg, jobs, shortest feet on every street, middle to middle] (feet added by "
    "route; null, no street route). crossings: [block, stress] where a block ends at a stressful crossing with no signal. "
    "every_block: the same count from every home block to every work block. Citywide use only: one block stands for each "
    "block group, and some block groups are far off. home[g] and work[g]: the one node "
    "nearest the middle of all its homes or jobs (null where it has none).")


def read_lodes(path):
    """({(home bg, work bg): jobs}, SF-to-SF jobs, {work block: jobs}) for SF home and SF work blocks, S000."""
    pairs = collections.Counter()
    work = collections.Counter()
    total = 0
    with gzip.open(path, "rt", newline="") as fh:
        for row in csv.DictReader(fh):
            h, w = row["h_geocode"], row["w_geocode"]
            if not (h.startswith(SF) and w.startswith(SF)):
                continue
            n = int(row["S000"])
            total += n
            work[w] += n
            pairs[(h[:12], w[:12])] += n
    return pairs, total, work


def prepare(args):
    rows, cl_read = centerlines()
    speed, speed_read = speed_limits()
    lane, lane_read = lanes()
    lts, bci_read = bci()
    aa, aa_year = all_ages_today()
    plan = plan_blocks()
    muni = set(json.load(open(MUNI, encoding="utf-8"))["blocks"])
    cf_rows = json.load(open(CAR_FREE, encoding="utf-8"))["blocks"]
    car_free = {b["cnn"] for b in cf_rows if not b.get("keep_role")}
    gaps = json.load(open(STREET_GAPS, encoding="utf-8"))["mph"]
    one_way_lanes = {b["cnn"] for b in json.load(open(ONE_WAY_LANES, encoding="utf-8"))["blocks"]}

    blocks = []
    for r in rows:
        cls, layer = r.get("classcode") or "0", r.get("layer") or ""
        walk = layer.startswith("STREETS_PEDESTRI")
        if not walk and (cls not in SURFACE or not (layer.startswith("STREETS") or layer.startswith("PARKS"))):
            continue
        g = r.get("line") or {}
        if g.get("type") != "LineString" or len(g.get("coordinates") or []) < 2:
            continue
        a, b = str(r.get("f_node_cnn") or "").split(".")[0], str(r.get("t_node_cnn") or "").split(".")[0]
        if not a or not b:
            continue
        blocks.append((str(r["cnn"]).split(".")[0], r, cls, layer, a, b, g["coordinates"]))
    blocks.sort(key=lambda x: int(x[0]))
    if len({b[0] for b in blocks}) != len(blocks):
        raise SystemExit("prepare: duplicate CNNs among the kept blocks")
    for f, listed in ((CAR_FREE, {b["cnn"] for b in cf_rows}), (ONE_WAY_LANES, one_way_lanes)):
        missing = listed - {b[0] for b in blocks}
        if missing:
            raise SystemExit("prepare: %s names CNNs the centerlines no longer keep: %s" % (os.path.basename(f), sorted(missing)))

    node_ix, node_xy = {}, []
    for _, _, _, _, a, b, co in blocks:
        for n, pt in ((a, co[0]), (b, co[-1])):
            if n not in node_ix:
                node_ix[n] = len(node_xy)
                node_xy.append(pt)

    cols = {k: [] for k in ("cnn", "name", "cls", "role", "why", "today", "lanes", "dir", "mph", "plan", "muni", "a", "b", "ft", "rated")}
    runs = []
    for cnn, r, cls, layer, a, b, co in blocks:
        p = plan.get(cnn, "")
        tunnel = (r.get("streetname") or "").endswith(" TUNL")
        if cnn in car_free:
            role, why = default_role("5", layer, p)
            why = "carfree"
        else:
            role, why = default_role("3" if tunnel else cls, layer, p)
        if tunnel and why == "art":
            why = "tunnel"
        two_way = (r.get("oneway") or "B") == "B"
        per = lane.get(cnn) or 1
        mph = speed.get(cnn) or gaps.get(cnn, [25])[0]      # street-gaps.json: blocks with no row in the speed limits
        # one-way-lanes.json: two-way in the centerlines, one way with LANES_OP lanes in OpenStreetMap, so not doubled
        total_lanes = per * 2 if two_way and cnn not in one_way_lanes else per
        rated = cnn in lts
        if rated:
            t = lts[cnn]
        else:
            t = mixed(mph, total_lanes, per, cls == "5")
        if cnn in aa:
            t = 1
        ft = sum(haversine_ft(co[i], co[i + 1]) for i in range(len(co) - 1))
        cols["cnn"].append(cnn)
        cols["name"].append(r.get("streetname") or "")
        cols["cls"].append(int(cls))
        cols["role"].append(ROLES.index(role))
        cols["why"].append(why)
        cols["today"].append(t)
        cols["lanes"].append(total_lanes)
        cols["dir"].append(per)
        cols["mph"].append(mph)
        cols["plan"].append(PLAN_CODE.get(p, ""))
        cols["muni"].append(1 if cnn in muni else 0)
        cols["a"].append(node_ix[a])
        cols["b"].append(node_ix[b])
        cols["ft"].append(round(ft))
        cols["rated"].append(1 if rated else 0)
        runs.append(co)

    thinned = thin_parallel(cols, runs, ramp_corners(rows, node_ix), park_roads(cols, [x[3] for x in blocks]))

    # The nodes any ridden block touches, gridded for the nearest-corner search below.
    ridden = set()
    for i in range(len(cols["cnn"])):
        if cols["role"][i] != ROLES.index("walk"):
            ridden.add(cols["a"][i])
            ridden.add(cols["b"][i])
    grid = collections.defaultdict(list)
    CELL = 0.004
    for n in sorted(ridden):
        x, y = node_xy[n]
        grid[(int(x / CELL), int(y / CELL))].append(n)
    cb = json.load(open(BLOCKS, encoding="utf-8"))
    pairs, lodes_total, work_jobs = read_lodes(args.lodes)
    # Each block group meets the network at one corner for homes and one for jobs: the corner nearest its
    # residents' centre (Census 2020 block populations) and the one nearest its jobs' centre (LODES work blocks).
    centre = {"home": collections.defaultdict(lambda: [0.0, 0.0, 0.0]), "work": collections.defaultdict(lambda: [0.0, 0.0, 0.0])}
    for rec in cb["records"]:
        g = rec["geoid"][:12]
        for side, w in (("home", rec["pop"]), ("work", work_jobs.get(rec["geoid"], 0))):
            c = centre[side][g]
            c[0] += w * rec["lon"]; c[1] += w * rec["lat"]; c[2] += w
    def nearest(pt):
        gx, gy = int(pt[0] / CELL), int(pt[1] / CELL)
        best, bd, found_at = None, 1e18, None
        for rad in range(0, 12):
            for dx in range(-rad, rad + 1):
                for dy in range(-rad, rad + 1):
                    if max(abs(dx), abs(dy)) != rad:
                        continue
                    for n in grid.get((gx + dx, gy + dy), ()):
                        d = haversine_ft(pt, node_xy[n])
                        if d < bd:
                            best, bd = n, d
            # One ring past the first hit, so a nearer node just over a cell edge is not missed.
            if best is not None and found_at is None:
                found_at = rad
            elif found_at is not None:
                break
        return best, bd
    access = {"home": {}, "work": {}}
    far = 0
    for side in ("home", "work"):
        for g, (x, y, w) in centre[side].items():
            if w <= 0:
                continue
            n, d = nearest((x / w, y / w))
            if n is not None:
                access[side][g] = n
                far += d > 1000

    bgs = sorted({h for h, _ in pairs} | {w for _, w in pairs})
    bgs = [g for g in bgs if g in access["home"] or g in access["work"]]
    bix = {g: i for i, g in enumerate(bgs)}
    lodes_missing = 0
    by_origin = collections.defaultdict(list)
    for (h, w), n in sorted(pairs.items()):
        if h not in access["home"] or w not in access["work"]:
            lodes_missing += n
        elif h != w:
            by_origin[bix[h]].append([bix[w], n])

    meta = {
        "centerlines": "[DataSF 3psu-pn9h — queried %s]" % cl_read,
        "speed": "[DataSF 3t7b-gebn — queried %s]" % speed_read,
        "lanes": "[SFMTA MTA.CTA_trafficlanes — queried %s]" % lane_read,
        "bci": "[SFMTA Bike Comfort Index 2023 draft — queried %s]" % bci_read,
        "bikeways": "extended bikeway data, %s" % aa_year,
        "plan": "Biking and Rolling Plan, March 2025, North Star map traced to CNNs",
        "data_read": max(cl_read, bci_read, lane_read, speed_read),
    }
    streets = {"about": "Street Roles Map blocks, by tools/street-roles/street-roles.py. Columns are parallel lists; "
                        "role indexes roles; a and b index the network's nodes.",
               "roles": list(ROLES), "rules": ROLE_RULES, "plan_codes": {v: k for k, v in PLAN_CODE.items()},
               "nodes": len(node_xy), "meta": meta, "parallel": thinned, "blocks": cols, "lines": encode_runs(runs)}
    streets["rules"] = dict(ROLE_RULES)
    join_closed_roads(streets)
    streets["half"] = divided_streets.halves(streets)
    streets["slow"] = slow_now(streets)
    apply_rulings(streets, load_rulings())
    grade_market(streets)
    commutes = {"about": COMMUTES_ABOUT,
                "lodes": {"file": "ca_od_main_JT00_2023.csv.gz", "sf_to_sf_jobs": lodes_total,
                          "jobs_in_unplaced_block_groups": lodes_missing},
                "bg": bgs, "home": [access["home"].get(g) for g in bgs], "work": [access["work"].get(g) for g in bgs],
                "pairs": [by_origin.get(i, []) for i in range(len(bgs))]}
    trip_ends(streets, commutes, args.lodes)
    os.makedirs(SITE_DATA, exist_ok=True)
    stable.write_json(STREETS, streets, separators=(",", ":"))
    stable.write_json(COMMUTES, commutes, separators=(",", ":"))
    print("prepare: %d blocks, %d nodes, %d block groups, %d SF-to-SF commuters (%d in unplaced block groups), "
          "%d block group centres over 1,000 ft from a corner" % (len(cols["cnn"]), len(node_xy), len(bgs), lodes_total,
                                                                    lodes_missing, far))
    check("prepare")


def parallel(args):
    """Thin the held streets.json again and put rulings.json back on top: the roles prepare would give, with every other
    column left as it is. The layers and ramps come from the held centerlines."""
    rows, _ = centerlines()
    at = {str(r["cnn"]).split(".")[0]: r for r in rows}
    streets = apply_rulings(json.load(open(STREETS, encoding="utf-8")), [])
    B = streets["blocks"]
    before, recs = list(B["role"]), [at[c] for c in B["cnn"]]
    for i, w in enumerate(B["why"]):
        if w == "par":
            role, B["why"][i] = default_role(recs[i]["classcode"], recs[i]["layer"], streets["plan_codes"].get(B["plan"][i], ""))
            B["role"][i] = ROLES.index(role)
    node_ix = {str(r[k]).split(".")[0]: B[e][i] for i, r in enumerate(recs) for k, e in (("f_node_cnn", "a"), ("t_node_cnn", "b"))}
    streets["parallel"] = thin_parallel(B, [r["line"]["coordinates"] for r in recs], ramp_corners(rows, node_ix),
                                        park_roads(B, [r["layer"] for r in recs]))
    moved = ["%s block %s, %s to %s: %s, was %s" % (B["name"][i], B["cnn"][i], recs[i].get("f_st"), recs[i].get("t_st"), ROLES[r],
                                                    ROLES[before[i]]) for i, r in enumerate(B["role"]) if r != before[i]]
    apply_rulings(streets, load_rulings())
    stable.write_json(STREETS, streets, separators=(",", ":"))
    for m in moved:
        print("parallel: " + m)
    print("parallel: %d blocks moved" % len(moved))


def rulings(args):
    """Apply rulings.json to the held streets.json, with no fetch: the same roles and card reasons prepare would write."""
    streets = json.load(open(STREETS, encoding="utf-8"))
    before = list(streets["blocks"]["role"])
    streets["rules"].update(ROLE_RULES)
    join_closed_roads(streets)
    streets["half"] = divided_streets.halves(streets)
    streets["slow"] = slow_now(streets)
    apply_rulings(streets, load_rulings())
    grade_market(streets)
    stable.write_json(STREETS, streets, separators=(",", ":"))
    B, mi = streets["blocks"], street_miles(streets)
    for r in streets["rulings"]:
        moved = [i for i, w in zip(r["blocks"], r["was"]) if w[0] != ROLES.index(r["role"])]
        print("rulings: %s, %s to %s: %s, %d blocks, %.2f miles; the rules gave %d of them, %.2f miles, another role" % (
            r["street"], r["from"], r["to"], r["role"], len(r["blocks"]), sum(mi[i] for i in r["blocks"]),
            len(moved), sum(mi[i] for i in moved)))
    print("rulings: %d blocks differ from the last streets.json" % sum(a != b for a, b in zip(before, B["role"])))
    for i, w in enumerate(B["why"]):
        if w == "par-set":
            print("rulings: %s block %s stays local, though no through street runs beside it now" % (B["name"][i], B["cnn"][i]))


def join_closed_roads(streets):
    """A divided road closed to cars is one place to walk and bike, so its two sides share what the plan and the bikeway
    data give either one. Both draw the Upper Great Highway's path on one side's line only."""
    B = streets["blocks"]
    at = {c: i for i, c in enumerate(B["cnn"]) if B["why"][i] == "carfree"}
    for c, i in at.items():
        for o in divided_streets.other_sides(c):
            j = at.get(o)
            if j is not None and B["plan"][i] and not B["plan"][j]:
                B["plan"][j], B["role"][j] = B["plan"][i], B["role"][i]
            if j is not None:
                B["today"][j] = min(B["today"][i], B["today"][j])


def street_miles(streets):
    """Each block's miles, a divided street's two lines at half each, so a street's miles count once: the one rule for
    every street mile the page, its About page and summary.json give."""
    return [f / (2 if h == "1" else 1) / MILE for f, h in zip(streets["blocks"]["ft"], streets["half"])]


def slow_streets():
    """The CNNs that are a Slow Street today, by the bikeway data."""
    return {str(k).split(".")[0] for k, v in json.load(open(COMPONENTS, encoding="utf-8"))["blocks"].items()
            if v.get("s") is not None}


def slow_now(streets):
    """A string of one digit a block, 1 where it's a Slow Street today, so the page can say a role leaves its traffic
    as it is (role_effect())."""
    slow = slow_streets()
    return "".join("1" if str(c).split(".")[0] in slow else "0" for c in streets["blocks"]["cnn"])


def through_kinds(streets):
    """Through miles: with the plan's separated bikeway, then of the rest major streets, arterials and tunnels,
    collectors, and residential streets (only by hand)."""
    B, mi = streets["blocks"], street_miles(streets)
    m = {"separated": 0, "major": 0, "collector": 0, "residential": 0}
    for i, r in enumerate(B["role"]):
        if ROLES[r] == "through":
            k = ("separated" if B["plan"][i] in ("S", "C", "P") else "major" if B["cls"][i] in (2, 3) or B["why"][i] == "tunnel"
                 else "collector" if B["cls"][i] == 4 else "residential")
            m[k] += mi[i]
    return {k: round(v, 1) for k, v in m.items()}


# ---- route --------------------------------------------------------------------------------------------------------

def adjacency(streets, keep):
    n = streets["nodes"]
    B = streets["blocks"]
    adj = [[] for _ in range(n)]
    for i in range(len(B["cnn"])):
        if keep(i):
            a, b, w = B["a"][i], B["b"][i], max(1, B["ft"][i])
            adj[a].append((b, w))
            adj[b].append((a, w))
    return adj


def dijkstra(adj, sources, limit, feet=None):
    """Shortest feet from the sources, each starting at its own feet (0 unless given), out to limit."""
    dist = {}
    h = list(zip(feet or [0] * len(sources), sources))
    heapq.heapify(h)
    while h:
        d, u = heapq.heappop(h)
        if u in dist:
            continue
        dist[u] = d
        if d > limit:
            break
        for v, w in adj[u]:
            if v not in dist:
                heapq.heappush(h, (d + w, v))
    return dist


def block_adjacency(streets, keep):
    """Like adjacency, with the block index on each edge, so a shortest-path tree can name the blocks it uses."""
    B = streets["blocks"]
    adj = [[] for _ in range(streets["nodes"])]
    for i in range(len(B["cnn"])):
        if keep(i):
            a, b, w = B["a"][i], B["b"][i], max(1, B["ft"][i])
            adj[a].append((b, w, i))
            adj[b].append((a, w, i))
    return adj


def trip_corners(adj, commutes, lo, hi):
    """({home corner: {work corner: commutes}}, commutes): each commute lo to hi feet long, middle to middle, at the
    pair of corners on its shortest route (figure()'s trip ends). A tie goes to the lower corner number."""
    ends = commutes["ends"]
    od, counted = collections.defaultdict(collections.Counter), 0
    for o, row in enumerate(commutes["pairs"]):
        if not row:
            continue
        dist, h = {}, [(ft, n, n) for n, ft in ends["home"][o]]
        heapq.heapify(h)
        while h:
            d, u, root = heapq.heappop(h)
            if u in dist:
                continue
            dist[u] = (d, root)
            if d > hi:
                break
            for e in adj[u]:
                if e[0] not in dist:
                    heapq.heappush(h, (d + e[1], e[0], root))
        for wbg, n, _ in row:
            best = min(((dist[t][0] + ft, t, dist[t][1]) for t, ft in ends["work"][wbg] if t in dist), default=None)
            if best and lo <= best[0] <= hi:
                od[best[2]][best[1]] += n
                counted += n
    return od, counted


def trip_use(streets, commutes, keep, lo, hi):
    """Commutes whose shortest route (on the blocks keep admits) runs along each block, for commutes lo to hi feet
    long. Ties go to the first edge found, so a rerun gives the same tree. Returns (use, commutes counted, commutes
    times route feet), and the last must equal the sum of use times block feet."""
    B = streets["blocks"]
    use = [0] * len(B["cnn"])
    mass = 0
    adj = block_adjacency(streets, keep)
    od, counted = trip_corners(adj, commutes, lo, hi)
    for o in sorted(od):
        dist, via, order = {}, {}, []
        h = [(0, o, -1)]
        while h:
            d, u, e = heapq.heappop(h)
            if u in dist:
                continue
            dist[u] = d
            via[u] = e
            order.append(u)
            if d > hi:
                break
            for v, w, i in adj[u]:
                if v not in dist:
                    heapq.heappush(h, (d + w, v, i))
        load = collections.Counter()
        for t, n in od[o].items():
            load[t] += n
            mass += n * dist[t]
        for u in reversed(order):
            if load[u] and via[u] >= 0:
                i = via[u]
                use[i] += load[u]
                load[B["a"][i] if B["b"][i] == u else B["b"][i]] += load[u]
    return use, counted, mass


def low_share(streets, use, stress):
    """Share of the commuter-feet in use that lie on blocks of stress LOW or less (None: not low)."""
    B = streets["blocks"]
    tot = low = 0
    for i, u in enumerate(use):
        if u:
            f = u * B["ft"][i]
            tot += f
            if stress[i] is not None and stress[i] <= LOW:
                low += f
    return round(low / tot, 4) if tot else 0


def through_reach(streets, through):
    """Share of the other ridden street miles (local and bike) more than a quarter mile along the street network from
    a block through(i) admits."""
    B = streets["blocks"]
    roles = [ROLES[r] for r in B["role"]]
    adj = adjacency(streets, lambda i: roles[i] != "walk")
    src = sorted({n for i in range(len(roles)) if through(i) for n in (B["a"][i], B["b"][i])})
    dist = dijkstra(adj, src, float("inf"))
    tot, far, mi = 0, 0, street_miles(streets)
    for i, r in enumerate(roles):
        if r != "walk" and not through(i):
            tot += mi[i]
            if min(dist.get(B["a"][i], 1e12), dist.get(B["b"][i], 1e12)) > MILE / 4:
                far += mi[i]
    return round(far / tot, 4)


def from_end(adj, end, limit):
    """Shortest feet to every corner from a block's middle, out through any of its corners (end: [[corner, feet], ...])."""
    return dijkstra(adj, [n for n, _ in end], limit, [ft for _, ft in end])


def to_end(dist, end):
    """Shortest feet on to a block's middle, in through any of its corners. None where no corner is reached."""
    return min((dist[n] + ft for n, ft in end if n in dist), default=None)


def crossing_stress(mph, lanes):
    """Mekuria, Furth and Nixon's Table 7: crossing a street with no signal and no median refuge."""
    col = 0 if lanes <= 3 else 1 if lanes <= 5 else 2
    return ((1, 2, 4) if mph <= 30 else (2, 3, 4) if mph <= 35 else (3, 4, 4))[col]


def crossings(streets, signals):
    """[[block, stress], ...]: blocks that end at a crossing worse than LOW, with no signal, of a wider or faster
    street. Lanes and speeds alone set it, so no change of role moves it. The street with the most lanes at a corner
    is the one crossed; where two streets tie, neither is."""
    B, walk = streets["blocks"], ROLES.index("walk")
    at, out = collections.defaultdict(list), {}
    for i, r in enumerate(B["role"]):
        if r != walk:
            for n in {B["a"][i], B["b"][i]}:
                at[n].append(i)
    for n, legs in at.items():
        wide = collections.Counter()
        for i in legs:
            wide[B["name"][i]] = max(wide[B["name"][i]], B["lanes"][i])
        top = [k for k, v in wide.items() if v == max(wide.values())]
        if n in signals or len(wide) < 2 or len(top) > 1:
            continue
        s = max(crossing_stress(B["mph"][i], B["lanes"][i]) for i in legs if B["name"][i] == top[0])
        if s > LOW:
            for i in legs:
                if B["name"][i] != top[0]:
                    out[i] = max(out.get(i, 0), s)
    return [[i, out[i]] for i in sorted(out)]


def load_signals(streets):
    """The corners with a signal, from calm-inputs.json, after checking that its corner numbers are streets.json's:
    every turn it holds must go from one block to another through a corner both blocks end at."""
    inputs = json.load(open(CALM_INPUTS, encoding="utf-8"))
    B = streets["blocks"]
    bad = sum(1 for m in inputs["modes"].values() for j, p, i, _ in m["turns"]
              if max(i, j) >= len(B["a"]) or p not in (B["a"][j], B["b"][j]) or p not in (B["a"][i], B["b"][i]))
    if bad or not inputs["signal_nodes"] or max(inputs["signal_nodes"]) >= streets["nodes"]:
        raise SystemExit("crossings: calm-inputs.json was built on another street network (%d turns don't fit); rerun it" % bad)
    return set(inputs["signal_nodes"])


def calm_side(streets, ends, stress):
    """The trip ends, less any corner that isn't on a calm side of its block: a block with a corner at both ends."""
    B = streets["blocks"]
    at = collections.defaultdict(list)
    for i, s in enumerate(stress):
        if s is not None and s <= LOW:
            at[B["a"][i]].append(B["b"][i])
            at[B["b"][i]].append(B["a"][i])
    return {k: [[[n, ft] for n, ft in e if any(m in {c for c, _ in e} for m in at[n])] for e in v] for k, v in ends.items()}


def one_block_more(streets, ends):
    """The trip ends, and every corner one ridden block past them."""
    adj = adjacency(streets, lambda i: ROLES[streets["blocks"]["role"][i]] != "walk")
    def grow(e):
        out = dict(map(tuple, e))
        for n, ft in e:
            for m, w in adj[n]:
                out[m] = min(out.get(m, float("inf")), ft + w)
        return [[n, out[n]] for n in sorted(out)]
    return {k: [grow(e) for e in v] for k, v in ends.items()}


def counts(ft):
    """Whether a commute counts, by its shortest feet on every street; None, no route, counts as not connected."""
    return ft is None or TRIP_MIN_FT <= ft <= TRIP_MAX_FT


def figure(streets, commutes, stress):
    """(commutes connected at LOW, commutes counted) for a list of block stress values (None: not ridden), with the
    crossings each block ends at (commutes "crossings")."""
    stress = list(stress)
    for i, s in commutes["crossings"]:
        if stress[i] is not None:
            stress[i] = max(stress[i], s)
    adj = adjacency(streets, lambda i: stress[i] is not None and stress[i] <= LOW)
    ends = commutes["ends"]
    conn = tot = 0
    for o, row in enumerate(commutes["pairs"]):
        if not any(counts(r[2]) for r in row):
            continue
        dist = from_end(adj, ends["home"][o], TRIP_MAX_FT * DETOUR_RATIO + DETOUR_FT)
        for d, n, l4 in row:
            if not counts(l4):
                continue
            tot += n
            if l4 is None:
                continue
            lk = to_end(dist, ends["work"][d])
            if lk is not None and (lk < DETOUR_RATIO * l4 or lk - l4 < DETOUR_FT):
                conn += n
    return conn, tot


def trip_feet(adj, commutes):
    """Writes each pair's shortest feet on every street, as its third value."""
    for o, row in enumerate(commutes["pairs"]):
        dist = from_end(adj, commutes["ends"]["home"][o], TRIP_MAX_FT * 2) if row else {}
        for r in row:
            r[2:] = [to_end(dist, commutes["ends"]["work"][r[0]])]


def block_stress(streets):
    """(today, with the roles): each block's bike stress, None on a stairway or path."""
    B = streets["blocks"]
    role = [ROLES[r] for r in B["role"]]
    today = [None if role[i] == "walk" else t for i, t in enumerate(B["today"])]
    net = [stress_with(role[i], {"t": B["today"][i], "l": B["lanes"][i], "d": B["dir"][i], "s": B["mph"][i],
                                 "p": B["plan"][i], "m": B["muni"][i]}) for i in range(len(role))]
    return today, net


def route(args):
    streets = json.load(open(STREETS, encoding="utf-8"))
    commutes = json.load(open(COMMUTES, encoding="utf-8"))
    B = streets["blocks"]
    walk = ROLES.index("walk")
    all_adj = adjacency(streets, lambda i: B["role"][i] != walk)
    trip_feet(all_adj, commutes)
    commutes["crossings"] = crossings(streets, load_signals(streets))
    # Commuters along each block on their shortest route: bike trips in the commute window on rideable blocks,
    # walking trips up to WALK_MAX_FT on every block, stairways and paths included.
    # Walking pairs are between different block groups only, so jobs in the home block group, the shortest walks,
    # aren't counted.
    tree = {"bike": trip_use(streets, commutes, lambda i: B["role"][i] != walk, TRIP_MIN_FT, TRIP_MAX_FT),
            "walk": trip_use(streets, commutes, lambda i: True, 0, WALK_MAX_FT)}
    for k, (use, counted, mass) in tree.items():
        on_blocks = sum(u * max(1, f) for u, f in zip(use, B["ft"]))
        if abs(on_blocks - mass) > 1e-6 * max(1, mass):
            raise SystemExit("route: %s trip use holds %d commuter-feet, the routes %d" % (k, on_blocks, mass))
    commutes["use"] = {"bike": tree["bike"][0], "walk": tree["walk"][0], "walk_max_ft": WALK_MAX_FT,
                       "bike_commuters": tree["bike"][1], "walk_commuters": tree["walk"][1]}
    stable.write_json(COMMUTES, commutes, separators=(",", ":"))

    n = len(B["cnn"])
    today, net = block_stress(streets)
    c0, tot = figure(streets, commutes, today)
    c1, tot1 = figure(streets, commutes, net)
    assert tot == tot1
    more = one_block_more(streets, commutes["ends"])
    span = {k: [figure(streets, dict(commutes, ends=calm_side(streets, commutes["ends"], s)), s)[0],
                figure(streets, dict(commutes, ends=more), s)[0]] for k, s in (("today", today), ("network", net))}
    market = {}
    for g in (2, 3):
        t2, n2 = block_stress(grade_market(copy.deepcopy(streets), g))
        market[str(g)] = {"today": figure(streets, commutes, t2)[0], "network": figure(streets, commutes, n2)[0]}
    paired = [r for row in commutes["pairs"] for r in row]
    size = lambda f: sum(n for _, n, ft in paired if f(ft))  # noqa: E731
    left_out = {"under_half_mile": size(lambda ft: ft is not None and ft < TRIP_MIN_FT),
                "over_the_window": size(lambda ft: ft is not None and ft > TRIP_MAX_FT),
                "inside_one_block_group": commutes["lodes"]["sf_to_sf_jobs"] - commutes["lodes"]["jobs_in_unplaced_block_groups"] - size(lambda ft: True),
                "unplaced": commutes["lodes"]["jobs_in_unplaced_block_groups"]}
    miles, mi = collections.Counter(), street_miles(streets)
    for i in range(n):
        miles[ROLES[B["role"][i]]] += mi[i]
    stress_miles = {"today": collections.Counter(), "network": collections.Counter()}
    for i in range(n):
        if today[i] is not None:
            stress_miles["today"][str(today[i])] += mi[i]
            stress_miles["network"][str(net[i])] += mi[i]
    why = collections.Counter()
    for i in range(n):
        why[B["why"][i]] += mi[i]
    def bk(i):
        return {"t": B["today"][i], "l": B["lanes"][i], "d": B["dir"][i], "s": B["mph"][i], "p": B["plan"][i],
                "m": B["muni"][i]}
    role_of = [ROLES[r] for r in B["role"]]
    walk_today = [walk_stress(role_of[i], bk(i), False) for i in range(n)]
    walk_net = [walk_stress(role_of[i], bk(i), True) for i in range(n)]
    # Much of the gain rests on the local-filter assumption, so the build also reports the network without it: local
    # streets keep today's rating.
    bike_nf = [today[i] if role_of[i] == "local" else net[i] for i in range(n)]
    walk_nf = [walk_today[i] if role_of[i] == "local" else walk_net[i] for i in range(n)]
    ub, uw = commutes["use"]["bike"], commutes["use"]["walk"]
    trips = {
        "bike": {"today": low_share(streets, ub, today), "network": low_share(streets, ub, net),
                 "network_without_filters": low_share(streets, ub, bike_nf), "commuters": commutes["use"]["bike_commuters"]},
        "walk": {"today": low_share(streets, uw, walk_today), "network": low_share(streets, uw, walk_net),
                 "network_without_filters": low_share(streets, uw, walk_nf), "commuters": commutes["use"]["walk_commuters"]},
    }
    through_names = len({B["name"][i] for i in range(n) if ROLES[B["role"][i]] == "through"})
    summary = {
        "about": "Street Roles Map default figures, by tools/street-roles/street-roles.py route.",
        "data_read": streets["meta"]["data_read"],
        "commuters_in_window": tot,
        "bike_max_mi": round(TRIP_MAX_FT / MILE, 2),
        "walk_max_mi": round(WALK_MAX_FT / MILE, 2),
        "connected_today": c0, "connected_network": c1,
        "share_today": round(c0 / tot, 4), "share_network": round(c1 / tot, 4),
        # Every ridden street local: the most commutes a change of roles can connect, as no traffic moves to nearby streets
        "connected_all_local": figure(streets, commutes, [None if t is None else stress_with("local", bk(i)) for i, t in enumerate(today)])[0],
        "range": span,
        "no_route": size(lambda ft: ft is None),   # counted, as not connected
        "left_out": left_out,
        "stressful_crossings": len(commutes["crossings"]),
        "market_grade": MARKET_GRADE,
        "market_if": market,
        "every_block": commutes["every_block"],
        "sf_to_sf_jobs": commutes["lodes"]["sf_to_sf_jobs"],
        "miles_by_role": {k: round(miles[k], 1) for k in ROLES},
        "miles_by_rule": {k: round(why[k], 1) for k in sorted(why)},
        "miles_by_stress": {k: {s: round(v[s], 1) for s in sorted(v)} for k, v in stress_miles.items()},
        "trip_low_share": trips,
        "through_streets": through_names,
        "local_far_from_through": through_reach(streets, lambda i: ROLES[B["role"][i]] == "through"),
        "local_far_arterials_only": through_reach(streets, lambda i: ROLES[B["role"][i]] == "through" and B["cls"][i] in (2, 3)),
        "rulings": [{**{k: r[k] for k in ("id", "street", "from", "to", "role")},
                     "miles": round(sum(mi[i] for i in r["blocks"]), 2)} for r in streets["rulings"]],
        # The through miles by what the plan and the city's classification say of them, stretches set by hand included
        "through_miles": through_kinds(streets),
        "set_by_hand_miles": {role: round(sum(mi[i] for r in streets["rulings"] if r["role"] == role for i in r["blocks"]), 2)
                              for role in ("through", "local")},
        "walk_blocks": sum(1 for r in B["role"] if r == walk),
        "blocks": n,
        "unrated_blocks": n - sum(B["rated"]),
    }
    os.makedirs(OUT, exist_ok=True)
    stable.write_json(SUMMARY, summary, indent=1)
    print(json.dumps(summary, indent=1))
    check("route")


# ---- trip ends ----------------------------------------------------------------------------------------------------

def corners(streets):
    """The ridden network's corners as {node: (x, y)} in feet, read from the blocks' own lines."""
    B, L = streets["blocks"], streets["lines"]
    walk = ROLES.index("walk")
    kx, ky = 364567 * math.cos(math.radians(37.76)) / 1e5, 364000 / 1e5
    out, k, x, y = {}, 0, 0, 0
    for i, n in enumerate(L["n"]):
        pts = []
        for _ in range(n):
            x += L["d"][k]
            y += L["d"][k + 1]
            k += 2
            pts.append((x * kx, y * ky))
        if B["role"][i] != walk:
            out.setdefault(B["a"][i], pts[0])
            out.setdefault(B["b"][i], pts[-1])
    return out, lambda lon, lat: (lon * 1e5 * kx, lat * 1e5 * ky)


def off_line(p, a, b):
    """Feet from a point to a segment."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    n = dx * dx + dy * dy
    t = 0 if n == 0 else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / n))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


def block_corners(xy, rings, middle):
    """[[corner, feet from the block's middle], ...] for the corners within END_FT of a Census block's outline, or the
    one nearest its middle where none is."""
    xs, ys = [c[0] for r in rings for c in r], [c[1] for r in rings for c in r]
    near = [n for n, p in sorted(xy.items())
            if min(xs) - END_FT <= p[0] <= max(xs) + END_FT and min(ys) - END_FT <= p[1] <= max(ys) + END_FT
            and any(off_line(p, r[i], r[i + 1]) <= END_FT for r in rings for i in range(len(r) - 1))]
    far = lambda n: math.hypot(xy[n][0] - middle[0], xy[n][1] - middle[1])  # noqa: E731
    return [[n, int(round(far(n)))] for n in near or [min(xy, key=lambda n: (far(n), n))]]


def typical_block(blocks, at):
    """The block with the least total distance to the rest, each weighted by its jobs. blocks: {block: jobs}."""
    return min(sorted(blocks), key=lambda b: sum(n * math.hypot(at[b][0] - at[o][0], at[b][1] - at[o][1]) for o, n in blocks.items()))


def trip_ends(streets, commutes, lodes):
    """Writes commutes "ends" (the corners of the block standing for each block group's homes and jobs) and "every_block"
    (the same count from every home block to every work block)."""
    xy, feet = corners(streets)
    at = {r["geoid"]: feet(r["lon"], r["lat"]) for r in json.load(open(BLOCKS, encoding="utf-8"))["records"]}
    rings = {r["geoid"]: [[feet(*c) for c in ring] for ring in r["rings"]]
             for r in json.load(open(OUTLINES, encoding="utf-8"))["records"]}
    od = collections.Counter()
    with gzip.open(lodes, "rt", newline="") as fh:
        for row in csv.DictReader(fh):
            if row["h_geocode"].startswith(SF) and row["w_geocode"].startswith(SF):
                od[(row["h_geocode"], row["w_geocode"])] += int(row["S000"])
    if sum(od.values()) != commutes["lodes"]["sf_to_sf_jobs"]:
        raise SystemExit("ends: %s holds %d SF-to-SF jobs, commutes.json %d" % (lodes, sum(od.values()), commutes["lodes"]["sf_to_sf_jobs"]))
    lost = {b for k in od for b in k} - set(rings)
    if lost:
        raise SystemExit("ends: %d LODES blocks have no outline" % len(lost))
    held = {}
    def end(b):
        if b not in held:
            held[b] = block_corners(xy, rings[b], at[b])
        return held[b]
    side = {"home": collections.defaultdict(collections.Counter), "work": collections.defaultdict(collections.Counter)}
    for (h, w), n in od.items():
        side["home"][h[:12]][h] += n
        side["work"][w[:12]][w] += n
    commutes["ends"] = {k: [end(typical_block(side[k][g], at)) if side[k].get(g) else [] for g in commutes["bg"]] for k in side}
    # Every home block to every work block, in the same shape figure() reads
    blocks = sorted({b for k in od for b in k})
    ix = {b: i for i, b in enumerate(blocks)}
    every = {"crossings": crossings(streets, load_signals(streets)), "ends": {k: [end(b) for b in blocks] for k in side}, "pairs": [[] for _ in blocks]}
    for (h, w), n in sorted(od.items()):
        if h != w:
            every["pairs"][ix[h]].append([ix[w], n])
    walk = ROLES.index("walk")
    trip_feet(adjacency(streets, lambda i: streets["blocks"]["role"][i] != walk), every)
    today, net = block_stress(streets)
    (c0, tot), (c1, _) = figure(streets, every, today), figure(streets, every, net)
    commutes["every_block"] = {"window": tot, "today": c0, "network": c1}
    print("ends: %d block groups; every block to every block gives %d of %d commutes connected today, %d with the roles" % (
        len(commutes["bg"]), c0, tot, c1))


def ends(args):
    """The trip ends alone, from the held streets.json and a LODES file, with no fetch. Run route after it."""
    streets, commutes = (json.load(open(p, encoding="utf-8")) for p in (STREETS, COMMUTES))
    trip_ends(streets, commutes, args.lodes)
    commutes["about"] = COMMUTES_ABOUT
    stable.write_json(COMMUTES, commutes, separators=(",", ":"))


# ---- calm ---------------------------------------------------------------------------------------------------------

def _outcomes():
    import importlib.util
    spec = importlib.util.spec_from_file_location("outcomes", OUTCOMES)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def page_share(B, use, w, table, vol, factor):
    """The calm share as the page computes it (site/src/street-roles.mjs calmShare): weights w, crossings from a
    crossing_table() with volumes vol and traffic factors factor."""
    from lib import calm as CALM
    hit = CALM.hits_from_table(table, vol, factor, len(use))
    return CALM.low_share(B, use, w, hit)


def calm(args):
    from lib import calm as CALM
    from lib import trip_weights
    O = _outcomes()
    streets = json.load(open(STREETS, encoding="utf-8"))
    B = streets["blocks"]
    n = len(B["cnn"])
    inputs = trip_weights.with_turns(json.load(open(CALM_INPUTS, encoding="utf-8")))
    N = O.calm_network(streets, inputs)
    C = N["C"]
    allu = trip_weights.use()
    if len(allu["bike"]) != n or len(allu["walk"]) != n:
        raise SystemExit("calm: data/extract/all-trips/use.json holds %d and %d blocks, streets.json %d; rebuild it "
                         "(lib/trip_weights.py build)" % (len(allu["bike"]), len(allu["walk"]), n))
    import hashlib
    streets_sha = hashlib.sha256(open(STREETS, "rb").read()).hexdigest()
    if trip_weights.load()["inputs"].get("streets.json network") != trip_weights.network_sha():
        raise SystemExit("calm: data/extract/all-trips/use.json was built from another street network; rebuild it "
                         "(lib/trip_weights.py build, on the VM)")
    use = {m: allu[m] for m in ("bike", "walk")}
    turns = {m: C.turns(m) for m in ("bike", "walk")}
    ix = {c: i for i, c in enumerate(B["cnn"])}
    loads = {ix[c]: v[0] for c, v in N["traffic"].items() if c in ix}
    slow_today = slow_streets()
    ltn, slow_f, cut_mph = O.FILTER_TRAFFIC["ltn"][0], O.FILTER_TRAFFIC["slow"][0], O.SLOW["mph"][1]
    role_of = [ROLES[r] for r in B["role"]]

    def bk(i):
        return {"t": B["today"][i], "l": B["lanes"][i], "d": B["dir"][i], "s": B["mph"][i], "p": B["plan"][i],
                "m": B["muni"][i]}

    def effects(role):   # role(i): the block's role
        return [role_effect(role(i), bk(i), B["cnn"][i] in slow_today, ltn, slow_f) for i in range(n)]

    # Today: the crash fix explorer's own figure.
    today_w = {m: C.weights(m) for m in ("bike", "walk")}
    today = {m: CALM.low_share(B, use[m], today_w[m], C.hits(m, turns[m], {})) for m in ("bike", "walk")}
    # With the roles: every block as its default role.
    b2, w2, st, factor = calm_state(C, effects(lambda i: role_of[i]), loads, cut_mph)
    net_w = {m: C.weights(m, b2, w2, st) for m in ("bike", "walk")}
    net = {m: CALM.low_share(B, use[m], net_w[m], C.hits(m, turns[m], st)) for m in ("bike", "walk")}
    # The page's tables: each block's weight and factor as each role, so a reader's change recounts in the browser.
    # Two of these, every street local and every street through, are role maps unlike the default; their shares,
    # computed the build's way, let tools/street-roles/parity.mjs check the page's arithmetic off the default map too.
    per_role, fac_role, checks = {}, {}, {}
    for r in ("through", "local", "bike"):
        rb, rw, rst, rf = calm_state(C, effects(lambda i: "walk" if role_of[i] == "walk" else r), loads, cut_mph)
        per_role[r] = {m: C.weights(m, rb, rw, rst) for m in ("bike", "walk")}
        fac_role[r] = rf
        if r != "bike":
            checks["all_" + r] = {m: round(CALM.low_share(B, use[m], per_role[r][m], C.hits(m, turns[m], rst)), 4)
                                  for m in ("bike", "walk")}
    # The plan's separated bikeways alone, every street keeping today's stress and traffic: the part of the gain the
    # roles don't make, for the About page.
    pb, pw, pst, _ = calm_state(C, [None if role_of[i] == "walk" else
                                    (1.0, 1 if B["plan"][i] in ("S", "C", "P") else B["today"][i], C.wk_raw[i],
                                     B["plan"][i] in ("S", "C", "P"), False) for i in range(n)], loads, cut_mph)
    plan_only = {m: round(CALM.low_share(B, use[m], C.weights(m, pb, pw, pst), C.hits(m, turns[m], pst)), 4)
                 for m in ("bike", "walk")}
    tables = {m: CALM.crossing_table(C, m, turns[m]) for m in ("bike", "walk")}
    vol = [round(C.cross_v[i], 2) if i in C.cross_v else None for i in range(n)]
    rnd = lambda xs: [int(x) if x in (0.0, 1.0) else round(x, 4) for x in xs]  # noqa: E731
    fvals = sorted({f for r in fac_role.values() for f in r})
    tables_out = {m: [[j, int(round(t)), [[round(lim, 2), vt, vo] for lim, vt, vo in rows]] for j, t, rows in tb]
                  for m, tb in tables.items()}
    out = {
        "about": "Street Roles Map calm shares, by tools/street-roles/street-roles.py calm: the share of walking and "
                 "biking trip length on calm streets through calm crossings, every trip in SF's ActivitySim run. "
                 "use[m][i]: trips along block i; w[m][r][i]: block i's calm weight as role r (today: as it is); "
                 "fac[r][i]: index into factors, its traffic factor as role r; vol[i]: its two-way peak vehicles an "
                 "hour for crossing it; crossings[m]: [approach block, trips, [[volume limit, two-way blocks, one-way "
                 "blocks], ...]], limit -1 always stressful.",
        "data_read": streets["meta"]["data_read"],
        "streets_sha256": streets_sha,
        "shares": {m: {"today": round(today[m], 4), "network": round(net[m], 4)} for m in ("bike", "walk")},
        "trips": {m: allu[m + "_trips"] for m in ("bike", "walk")},
        "checks": checks,
        "plan_separated_only": plan_only,
        "factors": fvals,
        "factor_basis": {"local": ltn, "through": BOUNDARY, "slow_street": slow_f, "slow_street_mph_cut": cut_mph},
        "use": use,
        "w": {m: {"today": rnd(today_w[m]), **{r: rnd(per_role[r][m]) for r in per_role}} for m in ("bike", "walk")},
        "fac": {r: [fvals.index(f) for f in fac_role[r]] for r in fac_role},
        "vol": vol,
        "crossings": tables_out,
    }
    # The page's arithmetic on the rounded tables must give the build's figures.
    for m in ("bike", "walk"):
        for k, w_, f_ in (("today", out["w"][m]["today"], [1.0] * n),
                          ("network", [out["w"][m][role_of[i]] [i] if role_of[i] != "walk" else out["w"][m]["local"][i]
                                       for i in range(n)], factor)):
            got = page_share(B, use[m], w_, tables_out[m], [v if v is not None else 0 for v in vol], f_)
            if abs(got - out["shares"][m][k]) > 0.0001:
                raise SystemExit("calm: the page's %s %s share %.4f differs from the build's %.4f" % (m, k, got, out["shares"][m][k]))
    stable.write_json(CALM_FILE, out, separators=(",", ":"))
    print("calm: today bike %.2f%%, walk %.2f%%; with the roles bike %.2f%%, walk %.2f%%; %d and %d crossings" % (
        100 * today["bike"], 100 * today["walk"], 100 * net["bike"], 100 * net["walk"], len(tables["bike"]), len(tables["walk"])))
    check("calm")


# ---- comfort ------------------------------------------------------------------------------------------------------

def slow_ratings(streets):
    """({CNN: rating}, [CNNs the index leaves out], the index's read date) for the blocks that are a Slow Street today:
    the Bike Comfort Index's own rating, the worse of its two directions, in place of the 1 all_ages_today() gives
    them. A block it leaves out takes the mixed traffic table without the light-traffic level."""
    B, (index, read) = streets["blocks"], bci()
    out, unrated = {}, []
    for i, s in enumerate(streets["slow"]):
        c = B["cnn"][i]
        if s != "1":
            continue
        if c not in index:
            unrated.append(c)
        out[c] = index.get(c) or mixed(B["mph"][i], B["lanes"][i], B["dir"][i], False)
    return dict(sorted(out.items())), sorted(unrated), read


def slow_counts():
    """{street: [cars a day before it was a Slow Street, in 2023]} from SFMTA's 2023 evaluation, Tables 2 and 3 (None:
    not counted), for the streets it counted before. Its Table 6 prints some of the same counts less rounded, and a few
    differ: Golden Gate 1,620 before and 834 in 2023, Cabrillo 487 in 2023."""
    out = {}
    with open(SLOW_COUNTS, encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["scope"] == "corridor" and r["daily_vehicles"] and r["period"] in ("before", "2023") \
                    and r["source_table"].startswith(("Table 2", "Table 3")):
                row, k = out.setdefault(r["hkz3_street"], [None, None]), 0 if r["period"] == "before" else 1
                if row[k] is not None:
                    raise SystemExit("slow: two %s counts for %s" % (r["period"], r["hkz3_street"]))
                row[k] = int(r["daily_vehicles"])
    return {k: v for k, v in sorted(out.items()) if v[0]}


def slow_shares(streets, cars, new_bikeways=0):
    """{CNN: share comfortable biking, 1e-4} for the Slow Street blocks SFMTA counted before and after, made through
    streets, with today's traffic scaled back to the count from before. comfort.json's own through table, which every
    other Slow Street uses, scales by the average of SF's Slow Streets instead (role_changes()). Stops unless this
    gives comfort.json's own shares when it takes that average.
    new_bikeways: the most blocks, as a share of all, that may differ only because they gained a bikeway since
    comfort.json was built (the bikeway layer refreshes daily, comfort.json doesn't): each must give comfort.json's
    share exactly with its bikeway taken out. They are printed. Any other difference stops it."""
    sys.path.insert(0, os.path.join(ROOT, "lib"))
    import comfort as CF
    RT = paths.load("residents-travel.py", "residents_travel")
    O = _outcomes()
    B, base = streets["blocks"], CF.load()
    f_tod, g_tod = CF.period_factors(B, RT.TRIP_PERIOD)
    roles = ["walk" if ROLES[r] == "walk" else "through" for r in B["role"]]
    factor, sep, on, off = role_changes(B, roles, slow_streets(), O.FILTER_TRAFFIC["ltn"][0], O.FILTER_TRAFFIC["slow"][0])

    def shares(f, at, base=base):
        net = base.with_changes([a * b for a, b in zip(f, f_tod)], sep, on, off, speed_factor=g_tod, tod=True,
                                slow_cut_mph=O.SLOW["mph"][1])
        net.tod_factor = list(f_tod)
        return {i: int(math.floor(10000 * (net.score(i, "bike") or 0.0) + 1e-6)) for i in at}
    el = json.load(open(COMFORT_FILE, encoding="utf-8"))["el"]["bike"]
    block, acc = [], 0
    for step in el["c"]:
        acc += step
        block.append(acc)
    held = {i: el["d"][x] + el["dt"]["through"][x] for x, i in enumerate(block)}
    again = shares(factor, held)
    off_by = [i for i in held if again[i] != held[i]]
    if off_by:
        before = copy.copy(base)   # the network without those blocks' bikeways; a Slow Street designation stays
        before.bikeways = dict(base.bikeways)
        for i in off_by:
            before.bikeways[B["cnn"][i]] = dict(before.bikeways.get(B["cnn"][i]) or {}, m={})
        was = shares(factor, off_by, before)
        other = [i for i in off_by if was[i] != held[i] or not (base.bikeways.get(B["cnn"][i]) or {}).get("m")]
        if other or len(off_by) > new_bikeways * len(held):
            raise SystemExit("slow: the comfort score no longer gives comfort.json's through shares on %d blocks, %d of them for "
                             "another reason than a new bikeway (%s); rerun comfort" % (len(off_by), len(other), ", ".join(
                                 "%s %s" % (B["name"][i], B["cnn"][i]) for i in (other or off_by)[:5])))
        for i in off_by:
            print("slow: %s block %s let through: it gained a bikeway since comfort.json was built (%.1f%% then, %.1f%% now)" % (
                B["name"][i], B["cnn"][i], held[i] / 100, again[i] / 100))
    measured = list(factor)
    back = [i for i in off if all(cars.get(B["name"][i], (None, None)))]
    for i in back:
        before, after = cars[B["name"][i]]
        measured[i] = before / after
    return {B["cnn"][i]: v for i, v in sorted(shares(measured, back).items(), key=lambda t: B["cnn"][t[0]])}


def slow(args):
    """Write slow-index.json from held files, after comfort: what each Slow Street block is rated when a reader makes it
    a through street, SFMTA's car counts from before it was one, the comfort shares those give, and the commutes
    connected with some of them made through, for parity.mjs to check the page's rule."""
    streets, commutes = json.load(open(STREETS, encoding="utf-8")), json.load(open(COMMUTES, encoding="utf-8"))
    B = streets["blocks"]
    ratings, unrated, read = slow_ratings(streets)
    role_of = [ROLES[r] for r in B["role"]]
    cars = {k: v for k, v in slow_counts().items() if any(B["name"][i] == k for i, w in enumerate(streets["slow"]) if w == "1")}

    def connected(name):
        return figure(streets, commutes, [
            stress_with("through", dict(block_inputs(B, i), x=ratings[c])) if c in ratings and name in (None, B["name"][i])
            else stress_with(ROLES[B["role"][i]], block_inputs(B, i)) for i, c in enumerate(B["cnn"])])[0]
    shares = slow_shares(streets, cars)
    stable.write_json(SLOW_FILE, {
        "about": "SFMTA's Bike Comfort Index rating of each block that is a Slow Street today, by CNN, used only where a "
                 "reader makes the block a through street. By tools/street-roles/street-roles.py slow.",
        "source": json.load(open(BCI, encoding="utf-8"))["meta"]["service"],
        "read": read,
        "unrated": unrated,   # not in the index: the mixed traffic table without the light-traffic level
        "ratings": ratings,
        "cars_source": "https://www.sfmta.com/sites/default/files/reports-and-documents/2023/12/2023_slow_streets_evaluation_report_accessible.pdf",
        "cars": cars,   # cars a day before it was a Slow Street, and in 2023
        "shares": shares,
        "connected": {"none": connected(""), "LAKE ST": connected("LAKE ST"), "PAGE ST": connected("PAGE ST"),
                      "every Slow Street": connected(None)},
    }, indent=1)
    check()


def block_inputs(B, i):
    return {"t": B["today"][i], "l": B["lanes"][i], "d": B["dir"][i], "s": B["mph"][i], "p": B["plan"][i],
            "m": B["muni"][i]}


def role_changes(B, roles, slow_today, ltn, slow_f):
    """(factor, separated, slow_on, slow_off) for lib/comfort.py ComfortNetwork.with_changes(), every block as roles[i]
    with the plan network built (module docstring, COMFORT): role_effect()'s traffic factor, the plan's separated
    bikeways, the new Slow Streets, and today's Slow Streets made through streets."""
    n = len(B["cnn"])
    factor, sep, on, off = [1.0] * n, [], [], []
    for i in range(n):
        slow_now = B["cnn"][i] in slow_today
        e = role_effect(roles[i], block_inputs(B, i), slow_now, ltn, slow_f)
        if e is None:
            continue
        f, _nb, _nw, separated, slow = e
        factor[i] = f
        if separated:
            sep.append(i)
        if slow:
            on.append(i)
        if slow_now and roles[i] == "through":
            # its counted traffic is from after it became a Slow Street: undo that before the boundary-road rise
            off.append(i)
            factor[i] = f / slow_f
    return factor, sep, on, off


def encode_routes(agg, d, key, t, n):
    """The page's compact form of the default-role routes. agg: {element tuple, start to end: residents}, with elements
    0..n-1 the blocks (n + j would be corner move j, but corners set no share since 2026-12-08, so key is empty); d,
    t[r]: each element's share (1e-4) with the default roles and with every street as role r; key[j]: the block corner
    move j answers to. Returns (el, trips): el {"c": the block each used
    element answers to (a block itself), "d": its default share, "dt": {r: its share as role r less d}}, and trips, the
    routes as a tree grown from their ends, since routes to one place share their last blocks: {"p": each node's parent
    (-1 at an end, a parent always before its children), "e": its element, "at": each route's start node, "w": its
    residents}. Element ids are renumbered in the order of the elements' old ids. To keep the file small, p is written
    as each node's distance back to its parent (0 at an end), the routes are sorted by start node and at is written as
    the step from the previous route's, and c as the step from the previous element's (decode_routes() undoes it)."""
    used = sorted({e for els in agg for e in els})
    new = {e: x for x, e in enumerate(used)}
    el = {"c": [e if e < n else key[e - n] for e in used], "d": [d[e] for e in used],
          "dt": {r: [t[r][e] - d[e] for e in used] for r in sorted(t)}}
    tr = {"p": [], "e": [], "at": [], "w": []}
    node, starts = {}, []
    for els in sorted(agg):
        par = -1
        for e in reversed(els):
            k = (par, new[e])
            if k not in node:
                node[k] = len(tr["p"])
                tr["p"].append(par)
                tr["e"].append(new[e])
            par = node[k]
        starts.append((par, agg[els]))
    starts.sort()
    tr["w"] = [w for _, w in starts]
    tr["at"] = [a - b for a, b in zip([a for a, _ in starts], [0] + [a for a, _ in starts[:-1]])]
    tr["p"] = [x - q if q >= 0 else 0 for x, q in enumerate(tr["p"])]
    el["c"] = [a - b for a, b in zip(el["c"], [0] + el["c"][:-1])]
    return el, tr


def decode_routes(el, tr):
    """(block per element, parent per node, start node per route) from encode_routes()' steps."""
    c, acc = [], 0
    for x in el["c"]:
        acc += x
        c.append(acc)
    par = [x - q if q else -1 for x, q in enumerate(tr["p"])]
    at, acc = [], 0
    for x in tr["at"]:
        acc += x
        at.append(acc)
    return c, par, at


def fixed_route_estimate(el, trips, role_of, roles=None):
    """With roles None, expected trips comfortable on the default roles' routes, which checks the routes file against the
    build; else the change from the default roles to roles, every trip kept on its route with the default roles, which
    comfort.json's checks set against the rerouted figure. The page shows neither. A block not at its default role takes its default share plus the change its role makes on the role
    tables (el["dt"], every street as that role). Shares are
    in 1e-4 and a trip's level is its lowest share in whole points, rounded to the nearest ((share + 50) // 100), as the
    build's is (residents-travel.py Net.level)."""
    d, dt = el["d"], el["dt"]
    c, parent, at = decode_routes(el, trips)

    def share(x):
        r0, r1 = role_of[c[x]], roles[c[x]]
        if r1 == r0 or r0 == "walk":   # stairways and paths keep their role
            return d[x]
        return max(0, min(10000, d[x] + dt[r1][x] - dt[r0][x]))
    lo0, lo1 = [], []
    for par, x in zip(parent, trips["e"]):
        s0 = d[x]
        s1 = s0 if roles is None else share(x)
        if par >= 0:
            s0, s1 = min(s0, lo0[par]), min(s1, lo1[par])
        lo0.append(s0)
        lo1.append(s1)
    if roles is None:
        return sum(w * ((lo0[a] + 50) // 100) for a, w in zip(at, trips["w"])) / 100.0
    return sum(w * ((lo1[a] + 50) // 100 - (lo0[a] + 50) // 100) for a, w in zip(at, trips["w"])) / 100.0


def trip_weights(shops=None, **shares):
    """{kind of place: its share of the trips SF residents make to the six kinds}, adding to 1, from trip-weights.json.
    shops: "A", "B" or "C", which trips count as ones to a commercial district; the file's own choice by default. shares: another
    share for a part, such as library=0.04; what groceries don't take of shopping still splits evenly over the rest. Stops if the weights written there, which the build uses, aren't what its survey shares give."""
    d = json.load(open(WEIGHTS_FILE, encoding="utf-8"))
    of = {k: d["shops"][shops or d["shops"]["used"]] if k == "commercial" else x["parts"] for k, x in d["kinds"].items()}
    share = {p: x["share"] for p, x in d["parts"].items()}
    if "groceries" in shares:
        share.update({p: (1 - shares["groceries"]) / 3 for p in ("shops", "hardware", "pharmacy")})
    share.update(shares)
    raw = {k: sum(d["trips"]["percent"][d["parts"][p]["purpose"]] * share[p] for p in ps) for k, ps in of.items()}
    w = {k: v / sum(raw.values()) for k, v in raw.items()}
    if shops or shares:
        return w
    held = {k: x["weight"] for k, x in d["kinds"].items()}
    if abs(sum(held.values()) - 1) > 1e-9 or any(abs(held[k] - w[k]) > 0.0001 for k in w):
        raise SystemExit("trip-weights.json's weights %s aren't what its shares give, %s" % (held, w))
    return held


def residents_file(RT, ends_b, nets, homes, gaps, pop, places, limit, fig, kinds, weights, streets_sha):
    """site/data/street-roles/residents.json: comfort's own inputs for biking, so the page can count residents again
    after a reader's change with every trip free to take its new best route, as comfort_access() counts the 400,000
    (site/src/street-roles-residents.mjs). It holds public totals only: how many residents the 2020 census counts on the
    census blocks nearest each corner, the corners beside each kind of place, and each street block's comfort level
    (whole percent, Net's) with the network, as each role, and today. A corner's gap is the feet from it to the home or
    place. closed lists the directions no bike may ride, block * 2, plus 1 for its b to a direction, and closed_today
    the ones today adds or drops. weights are the kinds' shares of trips (trip_weights()), and figures the weighted
    averages the page's count must give, today and with the default roles."""
    steps = lambda v: [a - b for a, b in zip(v, [0] + v[:-1])]   # noqa: E731
    level = {k: [-1 if x is None else int(math.floor(x * RT.LEVELS + 0.5)) for x in nets[k].share] for k in nets}
    a_of = {}
    for i, p in set().union(*(nets[k].wrong for k in nets)):
        a_of[(i, p)] = 2 * i + (0 if p == ends_b[i] else 1)
    shut = {k: sorted(a_of[x] for x in nets[k].wrong) for k in nets}
    for k in ("through", "local", "bike"):
        if shut[k] != shut["network"]:
            raise SystemExit("comfort: the directions closed to bikes change with the roles, which residents.json doesn't carry")
    at = collections.Counter()
    for c, g, p in zip(homes.tolist(), gaps.tolist(), pop.tolist()):
        if c >= 0:
            at[(int(c), round(g, 1))] += int(p)
    rows = sorted(at)
    if max(c for c, _ in rows) >= nets["network"].nn:
        raise SystemExit("comfort: a home's corner is outside streets.json")
    return {
        "about": "How many residents live nearest each corner (2020 census), the corners beside each kind of daily place, "
                 "and each block's biking comfort level by role, for the Street Roles Map to count residents again after a "
                 "change. By tools/street-roles/street-roles.py comfort (residents_file()), with comfort.json.",
        "streets_sha256": streets_sha,
        "limit_ft": limit,
        "homes": {"at": steps([c for c, _ in rows]), "gap": [g for _, g in rows], "pop": [at[k] for k in rows]},
        "places": {k: {"at": steps(sorted(places[k])), "gap": [round(places[k][c], 1) for c in sorted(places[k])]} for k in kinds},
        "weights": {k: weights[k] for k in kinds},
        "level": level,
        "closed": steps(shut["network"]),
        "closed_today": sorted(set(shut["network"]) ^ set(shut["today"])),
        "figures": {k: round(sum(weights[x] * fig[k][x][1] for x in kinds), 2) for k in ("today", "network")},
    }


def comfort(args):
    """site/data/street-roles/comfort.json: residents comfortable walking and biking their 15-minute trips to daily
    places, today and with the roles (module docstring, COMFORT)."""
    import hashlib
    sys.path.insert(0, os.path.join(ROOT, "lib"))
    import comfort as CF
    RT = paths.load("residents-travel.py", "residents_travel")
    O = _outcomes()
    streets = json.load(open(STREETS, encoding="utf-8"))
    B = streets["blocks"]
    n = len(B["cnn"])
    # Scored at How Residents Travel's time of day (its TRIP_PERIOD, the weekday AM peak), so today's figures are its
    # figures. The roles' traffic factors multiply the period's; the period's alone stays the time-of-day factor.
    base = CF.load()
    if base.B["cnn"] != B["cnn"]:
        raise SystemExit("comfort: lib/comfort.py's blocks differ from streets.json")
    f_tod, g_tod = CF.period_factors(B, RT.TRIP_PERIOD)

    def at_period(factor=None, *changes, **kw):
        f = f_tod if factor is None else [a * b for a, b in zip(factor, f_tod)]
        net = base.with_changes(f, *changes, speed_factor=g_tod, tod=True, **kw)
        net.tod_factor = list(f_tod)
        return net
    today = at_period()
    slow_today = slow_streets()
    ltn, slow_f, cut_mph = O.FILTER_TRAFFIC["ltn"][0], O.FILTER_TRAFFIC["slow"][0], O.SLOW["mph"][1]
    role_of = [ROLES[r] for r in B["role"]]
    maps = {"network": role_of}
    for r in ("through", "local", "bike"):
        maps[r] = ["walk" if x == "walk" else r for x in role_of]
    nets = {"today": today}
    for k, roles in maps.items():
        nets[k] = at_period(*role_changes(B, roles, slow_today, ltn, slow_f), slow_cut_mph=cut_mph)
    T = RT.trip_set(streets)
    kinds = [k for k, _ in RT.KINDS if k != "work"]
    weights = trip_weights()
    if set(weights) != set(kinds):
        raise SystemExit("comfort: trip-weights.json weighs %s, not %s" % (sorted(weights), sorted(kinds)))
    pop = T["pop"]
    sha = hashlib.sha256(open(STREETS, "rb").read()).hexdigest()
    at = today.at

    out = {"figures": {}, "checks": {}, "trips": {}, "el": {}}
    for mode, fpm in (("walk", RT.WALK_FPM), ("bike", RT.RIDE_FPM)):
        limit = RT.SHORT_MIN * fpm
        homes, gaps = T["homes"][mode]
        places = {k: T["places"][k][mode] for k in kinds}
        G = {k: RT.Net(streets, nets[k], mode) for k in nets}
        fig, routes = {}, {}
        for k in ("today", "network", "local", "through"):
            fig[k] = RT.comfort_access(streets, nets[k], homes, gaps, pop, places, None, mode, limit, G[k],
                                       routes=routes if k == "network" else None)
            print("comfort %s %s: %s" % (mode, k, {x: [round(v) for v in fig[k][x]] for x in kinds}), file=sys.stderr)
        for k in fig:
            if [fig[k][x][0] for x in kinds] != [fig["today"][x][0] for x in kinds]:
                raise SystemExit("comfort: %s %s counts other short trips than today" % (mode, k))
        # Each short trip's route with the default roles, as the blocks it is scored on (a corner sets no share,
        # Bryan's 2026-12-08 ruling, so a route is its blocks).
        net = G["network"]
        agg = collections.Counter()
        for kind in kinds:
            for h, (how, x) in sorted(routes[kind].items()):
                if how == "own":   # at the place's own corner: scored as the best block there
                    best = max((b for b in at[x] if net.on[b]), key=lambda b: (net.share[b], -b))
                    els = (best,)
                else:
                    els = tuple(e[1] for e in net.elements(x))
                agg[els] += weights[kind] * int(pop[h])
        q = lambda v: int(math.floor(10000 * v + 1e-6))   # floored to 1e-4; the level rounds (q + 50) // 100   # noqa: E731
        d = [q(net.share[i] or 0.0) for i in range(n)]
        t = {r: [q(G[r].share[i] or 0.0) for i in range(n)] for r in ("through", "local", "bike")}
        agg = {k: v for k, v in ((k, round(v, 2)) for k, v in agg.items()) if v > 0}
        el, tr = encode_routes(agg, d, [], t, n)
        short = sum(weights[x] * fig["today"][x][0] for x in kinds)
        comf = {k: sum(weights[x] * fig[k][x][1] for x in kinds) for k in fig}
        fixed = fixed_route_estimate(el, tr, role_of)
        out["figures"][mode] = {"short": round(short), "today": round(comf["today"]), "network": round(comf["network"]),
                                "kinds": {x: {"short": round(fig["today"][x][0]), "today": round(fig["today"][x][1]),
                                              "network": round(fig["network"][x][1])} for x in kinds}}
        out["checks"][mode] = {"fixed_routes_default": round(fixed, 1),
                               **{"all_" + r: {"rerouted": round(comf[r] - comf["network"], 1),
                                               "estimate": round(fixed_route_estimate(el, tr, role_of, maps[r]), 1)}
                                  for r in ("local", "through")}}
        if mode == "bike":
            residents = residents_file(RT, B["b"], G, homes, gaps, pop, places, limit, fig, kinds, weights, sha)
        out["trips"][mode] = tr
        out["el"][mode] = el
        print("comfort %s: %d trips on %d routes; checks %s" % (
            mode, sum(tr["w"]), len(tr["w"]), out["checks"][mode]), file=sys.stderr)
        print("comfort %s: the routes' tree has %d nodes for %d route elements" % (
            mode, len(tr["p"]), sum(len(x) for x in agg)), file=sys.stderr)
    doc = {
        "about": "Street Roles Map comfort figures, by tools/street-roles/street-roles.py comfort: residents with a "
                 "15-minute walk or ride to each kind of daily place (tools/travel/residents-travel.py's trips) and the "
                 "expected number comfortable making it (lib/comfort.py), today and with the default roles, averaged over "
                 "the kinds by weights, their shares of trips (trip-weights.json); kinds holds each kind's own count. trips[m]: each distinct route with the default roles as a tree grown from the route ends: "
                 "p[x] node x's distance back to its parent (0 at an end), e[x] its element, at[k] route k's start node "
                 "less the previous route's, w[k] its residents times their kind's weight. "
                 "el[m]: per element (a block it is scored on), c the block whose role it answers to "
                 "less the previous element's, "
                 "d its share comfortable with the default roles in 1e-4, dt[r] its share with every street as role r "
                 "less d. checks: the fixed-route recount against the rerouted build "
                 "(tools/street-roles/street-roles.py encode_routes(), fixed_route_estimate()).",
        "data_read": streets["meta"]["data_read"],
        "streets_sha256": sha,
        "kinds": kinds,
        "weights": {k: weights[k] for k in kinds},
        "residents": int(pop.sum()),
        "params": {"short_min": RT.SHORT_MIN, "walk_fpm": RT.WALK_FPM, "ride_mph": RT.RIDE_MPH},
        "factor_basis": {"local": ltn, "through": BOUNDARY, "slow_street": slow_f, "slow_street_mph_cut": cut_mph},
        **out,
    }
    # The same trips and the same lib/comfort.py give How Residents Travel's figures today.
    rt_file = os.path.join(ROOT, "site", "data", "residents-travel.json")
    if os.path.exists(rt_file):
        rt = json.load(open(rt_file, encoding="utf-8"))["comfort"]
        for mode in ("walk", "bike"):
            for x in kinds:
                got = [doc["figures"][mode]["kinds"][x][k] for k in ("short", "today")]
                if got != rt[mode][x]:
                    raise SystemExit("comfort: %s %s today %s, How Residents Travel %s; rebuild one of them" % (
                        mode, x, got, rt[mode][x]))
    stable.write_json(COMFORT_FILE, doc, separators=(",", ":"))
    stable.write_json(RESIDENTS_FILE, residents, separators=(",", ":"))
    check()


NEAR_TIE_FT = 25   # corners this much farther than a home's nearest count as nearly as close (recount())


def recount(args):
    """tools/street-roles/residents-cases.json: the biking count for each case's changed streets by the comfort build's own
    search, lib/comfort.py scoring the changed network, for site/tests/street-roles-residents-test.mjs to hold the page's
    recount to. Each case has its edits, a role by CNN; this fills in residents, averaged over the kinds of place by trip_weights(). A
    Slow Street made through takes SFMTA's own counts where it has them, as the page does (slow-index.json).

    near_ties sizes one choice for the About page. A census block's residents all start at its nearest corner, often by
    a foot or two. This counts the first case again with each block split evenly over every corner within NEAR_TIE_FT of
    its nearest. shops gives the first case with each other reading of a commercial district trip, library its loss with
    the least and most library trips, and choices the lowest and highest loss and citywide counts over every combination of
    trip-weights.json's "vary" with A, B and C. `recount --ties` counts only these."""
    sys.path.insert(0, os.path.join(ROOT, "lib"))
    import comfort as CF
    RT = paths.load("residents-travel.py", "residents_travel")
    O = _outcomes()
    streets, cars = json.load(open(STREETS, encoding="utf-8")), json.load(open(SLOW_FILE, encoding="utf-8"))["cars"]
    B, base, slow_today = streets["blocks"], CF.load(), slow_streets()
    f_tod, g_tod = CF.period_factors(B, RT.TRIP_PERIOD)
    T = RT.trip_set(streets)
    weights = trip_weights()
    kinds = list(weights)
    homes, gaps = T["homes"]["bike"]
    places, limit = {k: T["places"][k]["bike"] for k in kinds}, RT.SHORT_MIN * RT.RIDE_FPM
    doc = json.load(open(CASES_FILE, encoding="utf-8"))

    def each(edits, homes, gaps, pop):
        roles = [edits.get(str(c), ROLES[r]) for c, r in zip(B["cnn"], B["role"])]
        f, sep, on, off = role_changes(B, roles, slow_today, O.FILTER_TRAFFIC["ltn"][0], O.FILTER_TRAFFIC["slow"][0])
        for i in off:
            if all(cars.get(B["name"][i], (None, None))):
                f[i] = cars[B["name"][i]][0] / cars[B["name"][i]][1]
        net = base.with_changes([a * b for a, b in zip(f, f_tod)], sep, on, off, slow_cut_mph=O.SLOW["mph"][1], speed_factor=g_tod, tod=True)
        net.tod_factor = list(f_tod)
        fig = RT.comfort_access(streets, net, homes, gaps, pop, places, None, "bike", limit, RT.Net(streets, net, "bike"))
        return {k: fig[k][1] for k in kinds}

    def total(*args, w=weights):
        got = each(*args)
        return sum(w[k] * got[k] for k in kinds)

    if not args.ties:
        for case in doc["cases"]:
            case["residents"] = round(total(case["edits"], homes, gaps, T["pop"]), 2)
            print("recount %s: %.2f" % (case["name"], case["residents"]), file=sys.stderr, flush=True)
    import numpy as np
    corners_ = np.array(T["usable"]["bike"])
    xy = np.array([RT.fxy(*T["pts"][c]) for c in corners_])
    split = []
    for r, h, g, p in zip(T["recs"], homes, gaps, T["pop"]):
        d = np.hypot(*(xy - np.array(RT.fxy(r["lon"], r["lat"]))).T)
        near = np.nonzero(d <= g + NEAR_TIE_FT)[0] if h >= 0 else []
        split += [(corners_[c], d[c], p / len(near)) for c in near] or [(h, g, p)]
    split = [np.array(x) for x in zip(*split)]
    first = doc["cases"][0]
    doc["near_ties"] = {"ft": NEAR_TIE_FT, "name": first["name"], "network": round(total({}, *split), 2), "residents": round(total(first["edits"], *split), 2)}
    print("near ties %s" % doc["near_ties"], file=sys.stderr)
    was, now = (each(e, homes, gaps, T["pop"]) for e in ({}, first["edits"]))
    doc["shops"] = {s: {"network": round(sum(w[k] * was[k] for k in kinds), 2), "residents": round(sum(w[k] * now[k] for k in kinds), 2)}
                    for s, w in ((s, trip_weights(s)) for s in "AC")}
    print("shops %s" % doc["shops"], file=sys.stderr)
    held = json.load(open(WEIGHTS_FILE, encoding="utf-8"))
    today = {k: json.load(open(COMFORT_FILE, encoding="utf-8"))["figures"]["bike"]["kinds"][k]["today"] for k in kinds}
    loss = lambda w: sum(w[k] * (was[k] - now[k]) for k in kinds)   # noqa: E731
    doc["library"] = [round(loss(trip_weights(library=x)), 2) for x in held["vary"]["library"]]
    ways = [trip_weights(s, **dict(zip(("library", "park", "groceries"), x))) for s in "ABC" for x in itertools.product(
        *([held["vary"][p][0], held["parts"][p]["share"], held["vary"][p][1]] for p in ("library", "park", "groceries")))]
    span = lambda v: [round(min(v), 2), round(max(v), 2)]   # noqa: E731
    doc["choices"] = {"loss": span([loss(w) for w in ways]), "today": span([sum(w[k] * today[k] for k in kinds) for w in ways]),
                      "network": span([sum(w[k] * was[k] for k in kinds) for w in ways])}
    print("library %s; every choice together %s" % (doc["library"], doc["choices"]), file=sys.stderr)
    stable.write_json(CASES_FILE, doc, indent=1)


# ---- checks -------------------------------------------------------------------------------------------------------

def check(stage="comfort"):
    """Row counts, required fields, key uniqueness and joins. Raises on a failure, so a bad build stops here.
    After an earlier stage, an output a later stage has yet to rebuild from the new streets.json is named, not failed:
    otherwise a changed role stops at route, before calm and comfort can run."""
    late = {"route": ("slow", "calm", "comfort"), "calm": ("slow", "comfort"), "comfort": ("slow",), "prepare": ("slow", "calm", "comfort")}.get(stage, ())

    def stale(name):
        t = "%s.json was built from another streets.json; rerun %s" % (name, name)
        if name in late:
            print("street-roles: " + t)
        else:
            fails.append(t)

    s = json.load(open(STREETS, encoding="utf-8"))
    c = json.load(open(COMMUTES, encoding="utf-8"))
    B = s["blocks"]
    n = len(B["cnn"])
    fails = []
    if n < 14000:
        fails.append("only %d blocks, below the floor of 14,000" % n)
    for k, v in B.items():
        if len(v) != n:
            fails.append("column %s has %d rows, not %d" % (k, len(v), n))
    if len(set(B["cnn"])) != n:
        fails.append("CNNs are not unique")
    if any(t not in (1, 2, 3, 4) for t in B["today"]):
        fails.append("a block's stress today is outside 1 to 4")
    if any(not (0 <= a < s["nodes"]) for a in B["a"] + B["b"]):
        fails.append("a block names a node outside the node list")
    if sum(s["lines"]["n"]) < 2 * n or len(s["lines"]["n"]) != n:
        fails.append("geometry runs don't match the blocks")
    held = {i: r for r in s.get("rulings", ()) for i in r["blocks"]}
    if [r["id"] for r in s.get("rulings", ())] != [r["id"] for r in load_rulings()]:
        fails.append("streets.json was built from another rulings.json; rerun rulings")
    if any(ROLES[B["role"][i]] != r["role"] or B["why"][i] != "set-" + r["id"] for i, r in held.items()) or any(
            w.startswith("set-") and i not in held for i, w in enumerate(B["why"])):
        fails.append("a block's role isn't the one rulings.json sets")
    joins = {"plan": sum(1 for v in B["plan"] if v), "muni": sum(B["muni"])}
    if joins["plan"] < 2800 or joins["muni"] < 4000:
        fails.append("too few blocks joined the plan network (%d) or the Muni streets (%d)" % (joins["plan"], joins["muni"]))
    if any(v < 1 for v in B["dir"]) or any(not (5 <= v <= 65) for v in B["mph"]):
        fails.append("a block's lanes a direction or speed limit is out of range")
    rated = sum(B["rated"]) / n
    if rated < 0.9:
        fails.append("only %.0f%% of blocks have a Bike Comfort Index rating" % (100 * rated))
    if len(c["bg"]) < 500 or len(c["bg"]) != len(c["home"]) or len(c["bg"]) != len(c["work"]) or len(c["bg"]) != len(c["pairs"]):
        fails.append("block group lists disagree or are short (%d)" % len(c["bg"]))
    placed = c["lodes"]["sf_to_sf_jobs"] - c["lodes"]["jobs_in_unplaced_block_groups"]
    paired = sum(r[1] for row in c["pairs"] for r in row)
    e = c.get("ends") or {"home": [], "work": []}
    if any(len(e[k]) != len(c["bg"]) for k in e):
        fails.append("the trip ends don't cover the block groups; rerun ends")
    elif any(not e["home"][o] or not all(e["work"][r[0]] for r in row) for o, row in enumerate(c["pairs"]) if row):
        fails.append("a commute has no corner at one end")
    if stage != "prepare" and any(not (0 <= i < n) or not (LOW < v <= 4) for i, v in c.get("crossings") or [[-1, 0]]):
        fails.append("the stressful crossings are missing or name a block outside the list; rerun route")
    if c["lodes"]["sf_to_sf_jobs"] < 200000:
        fails.append("only %d SF-to-SF commuters in LODES" % c["lodes"]["sf_to_sf_jobs"])
    if paired > placed:
        fails.append("pairs hold more commuters (%d) than LODES placed (%d)" % (paired, placed))
    use = c.get("use")
    if use is not None:
        for k in ("bike", "walk"):
            if len(use[k]) != n or any(u < 0 for u in use[k]) or sum(1 for u in use[k] if u) < 2000:
                fails.append("trip use for %s doesn't cover the blocks" % k)
    if os.path.exists(SUMMARY):
        m = json.load(open(SUMMARY, encoding="utf-8"))
        for k, v in (m.get("trip_low_share") or {}).items():
            if not (0.2 <= v["today"] <= v["network_without_filters"] <= v["network"] <= 0.95):
                fails.append("%s trip low-stress shares out of order or outside 20%% to 95%%: today %s, without filters %s, "
                             "network %s" % (k, v["today"], v["network_without_filters"], v["network"]))
            if v["commuters"] < (150000 if k == "bike" else 20000):
                fails.append("only %d commuters in the %s trip share" % (v["commuters"], k))
        if m["commuters_in_window"] < 150000:
            fails.append("only %d commuters in the half-mile to 30-minute window" % m["commuters_in_window"])
        if not (0 < m["connected_today"] <= m["connected_network"] <= m["commuters_in_window"] <= placed):
            fails.append("figures out of order: today %d, network %d, window %d, placed %d" % (
                m["connected_today"], m["connected_network"], m["commuters_in_window"], placed))
        for k, (lo, hi) in m["range"].items():
            if not (lo <= m["connected_" + k] <= hi):
                fails.append("commutes connected %s, %d, sit outside their range %d to %d" % (k, m["connected_" + k], lo, hi))
        every = c.get("every_block")
        for k in ("today", "network"):
            if not every or abs(m["connected_" + k] / m["commuters_in_window"] - every[k] / every["window"]) > END_GAP:
                fails.append("commutes connected %s, %d of %d, sit more than %d points from the count by every block, %s" % (
                    k, m["connected_" + k], m["commuters_in_window"], 100 * END_GAP, every))
    if os.path.exists(CALM_FILE):
        k = json.load(open(CALM_FILE, encoding="utf-8"))
        import hashlib
        if k.get("streets_sha256") != hashlib.sha256(open(STREETS, "rb").read()).hexdigest():
            stale("calm")
        nf = len(k["factors"])
        for m in ("bike", "walk"):
            if len(k["use"][m]) != n or any(u < 0 for u in k["use"][m]):
                fails.append("calm.json use.%s doesn't cover the blocks" % m)
            for r, w in k["w"][m].items():
                if len(w) != n or any(not (0 <= x <= 1) for x in w):
                    fails.append("calm.json %s weights as %s aren't %d values from 0 to 1" % (m, r, n))
            for j, t, rows in k["crossings"][m]:
                if not (0 <= j < n) or t < 0 or any(not (0 <= b < n) or k["vol"][b] is None for row in rows for b in row[1] + row[2]):
                    fails.append("calm.json %s crossing at block %s names a block outside the list or with no volume" % (m, j))
                    break
            v = k["shares"][m]
            if not (0.05 <= v["today"] <= v["network"] <= 0.95):
                fails.append("%s calm shares out of order or outside 5%% to 95%%: today %s, with the roles %s" % (m, v["today"], v["network"]))
            if k["trips"][m] < (1000000 if m == "bike" else 500000):
                fails.append("only %d trips in the %s calm share" % (k["trips"][m], m))
        for r, f in k["fac"].items():
            if len(f) != n or any(not (0 <= x < nf) for x in f):
                fails.append("calm.json factors as %s don't cover the blocks" % r)
    if os.path.exists(SLOW_FILE):
        x = json.load(open(SLOW_FILE, encoding="utf-8"))
        slow_cnns = sorted(c for c, w in zip(B["cnn"], s["slow"]) if w == "1")
        if list(x["ratings"]) != slow_cnns or (os.path.exists(SUMMARY) and x["connected"]["none"] != json.load(
                open(SUMMARY, encoding="utf-8"))["connected_network"]):
            stale("slow")
        if any(not (0 <= v <= 10000) for v in x["shares"].values()) or not set(x["shares"]) <= set(x["ratings"]):
            fails.append("slow-index.json has a comfort share outside 0 to 1, or for a block that isn't a Slow Street")
        if any(v not in (1, 2, 3, 4) for v in x["ratings"].values()):
            fails.append("slow-index.json has a rating outside 1 to 4")
        if any(ROLES[B["role"][i]] == "through" for i, w in enumerate(s["slow"]) if w == "1"):
            fails.append("a Slow Street is a through street by default, so the published figures would need its index rating")
    if os.path.exists(RESIDENTS_FILE):
        import hashlib
        w = json.load(open(RESIDENTS_FILE, encoding="utf-8"))
        if w["streets_sha256"] != hashlib.sha256(open(STREETS, "rb").read()).hexdigest():
            stale("comfort")
        else:
            if any(len(v) != n or min(v) < -1 or max(v) > 100 for v in w["level"].values()):
                fails.append("residents.json's comfort levels don't line up with the blocks")
            if len({len(v) for v in w["homes"].values()}) != 1 or sum(w["homes"]["at"]) >= s["nodes"] or min(w["homes"]["pop"]) < 1:
                fails.append("residents.json's homes don't line up")
            for m in ("today", "network"):
                want = json.load(open(COMFORT_FILE, encoding="utf-8"))["figures"]["bike"][m]
                if abs(w["figures"][m] - want) > 0.51:
                    fails.append("residents.json gives %.0f %s, comfort.json %d; rerun comfort" % (w["figures"][m], m, want))
    if os.path.exists(COMFORT_FILE):
        k = json.load(open(COMFORT_FILE, encoding="utf-8"))
        import hashlib
        if k.get("streets_sha256") != hashlib.sha256(open(STREETS, "rb").read()).hexdigest():
            stale("comfort")
        for m in ("walk", "bike"):
            f, el, tr = k["figures"][m], k["el"][m], k["trips"][m]
            if f["short"] < 400000 or not (0 < f["today"] <= f["short"] and 0 < f["network"] <= f["short"]):
                fails.append("comfort.json %s figures out of order: today %s, with the roles %s, short %s" % (
                    m, f["today"], f["network"], f["short"]))
            ne = len(el["d"])
            if len(el["c"]) != ne or set(el["dt"]) != {"through", "local", "bike"} or any(len(v) != ne for v in el["dt"].values()):
                fails.append("comfort.json %s element tables don't line up" % m)
            if any(not (0 <= x <= 10000) for x in el["d"]) or any(
                    not (0 <= x + y <= 10000) for v in el["dt"].values() for x, y in zip(el["d"], v)):
                fails.append("comfort.json %s shares outside 0 to 1" % m)
            cb, parent, at = decode_routes(el, tr)
            if any(not (0 <= x < n) for x in cb):
                fails.append("comfort.json %s an element's block is outside the list" % m)
            nn = len(tr["p"])
            if len(tr["e"]) != nn or any(not (-1 <= q < x) for x, q in enumerate(parent)) or any(not (0 <= e < ne) for e in tr["e"]) \
                    or len(at) != len(tr["w"]) or any(not (0 <= a < nn) for a in at) or any(w <= 0 for w in tr["w"]):
                fails.append("comfort.json %s route tree doesn't line up with its elements" % m)
            if abs(sum(tr["w"]) - f["short"]) > 0.001 * f["short"]:
                fails.append("comfort.json %s routes carry %d trips, the figures %d short" % (m, sum(tr["w"]), f["short"]))
            fx = k["checks"][m]["fixed_routes_default"]
            if abs(fx - f["network"]) > 1000:
                fails.append("comfort.json %s routes give %.0f comfortable with the roles, the build %d" % (m, fx, f["network"]))
    if fails:
        raise SystemExit("street-roles check failed:\n  " + "\n  ".join(fails))
    print("street-roles check: %d blocks, %d block groups, %d commuters paired, all checks pass" % (n, len(c["bg"]), paired))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("prepare")
    p.add_argument("--lodes", required=True, help="ca_od_main_JT00_2023.csv.gz")
    sub.add_parser("parallel")
    sub.add_parser("rulings")
    p = sub.add_parser("ends")
    p.add_argument("--lodes", required=True, help="ca_od_main_JT00_2023.csv.gz")
    sub.add_parser("route")
    sub.add_parser("slow")
    sub.add_parser("calm")
    sub.add_parser("comfort")
    p = sub.add_parser("recount")
    p.add_argument("--ties", action="store_true", help="only near_ties and the ranges for the choices of trip weights")
    sub.add_parser("check")
    a = ap.parse_args()
    {"prepare": prepare, "parallel": parallel, "rulings": rulings, "ends": ends, "route": route, "slow": slow, "calm": calm, "comfort": comfort, "recount": recount, "check": lambda _a: check()}[a.cmd](a)


if __name__ == "__main__":
    main()
