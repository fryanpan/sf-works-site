"""The comfort score: each block's share of people who would be comfortable walking or biking it. Standard library
only. Corners are not scored: Bryan, 2026-12-08 (docs/decisions/street-safety.md in sf-works, "Drop intersection
comfort scores; intersections add wait time only"), so the crossing, signal and left-turn models that were here are
gone, and a corner adds only waiting time (lib/corner_waits.py, read by tools/travel/convenience-map.py).

Bryan's ruling (docs/decisions/street-safety.md in sf-works, 2026-11-29): the calm metric is a continuous comfort
score, the share of people comfortable, counted over trips. This module is the block layer. The trip layer (best
route within the time limit, scored by its worst block) is built elsewhere and calls:

    import comfort
    net = comfort.load()                      # reads the held SF inputs (paths below)
    net.block("10546000")                     # {"walk": 0.71, "bike": 0.62}: share comfortable, None if not ridden
    net.blocks()                              # {cnn: {"walk": ..., "bike": ...}} for every block

THE MODEL. Jensen's Danish satisfaction models, fitted with cumulative logit regression to 7,596 bicyclist and 7,724
pedestrian video ratings by 407 randomly selected Danes (segments):
  Segments:  S. U. Jensen, "Pedestrian and Bicycle Level of Service on Roadway Segments", TRR 2031 (2007), Table 4
             (pedestrian) and Table 5 (bicycle).
             https://trafitec.dk/wp-content/uploads/2023/11/68-Pedestrian-and-Bicyclist-Level-of-Service-on-Roadway-Segments.pdf
             [primary — read 2026-11-29]
Every coefficient below was transcribed from those tables (read as rendered page images, since the text layer drops
minus signs), and the transcription reproduces all eight worked comparisons on pp. 16-17 of the segments paper to
within 0.02 on the nominal scale (lib/tests/test_comfort.py).

The share comfortable is Jensen's share "satisfied": very, moderately or a little satisfied, the top three of his
six levels, so P = 1 / (1 + exp(-(alpha_ls + U))) on Jensen's Danish scale, with alpha_ls the "a little satisfied"
intercept (the paper's SHARE formulas, p. 11). Bike blocks add their facility type's SF shift (below). The proposal treats satisfied as comfortable (research/notes/street-safety-2026-11/
2026-11-29-calm-metric-proposal.mdx in sf-works). `level="ms"` gives the top two levels.

CALIBRATED TO SF. Bryan, answering "Calibrate it to SF's survey, or keep pass or fail?" on 2026-11-29
(docs/decisions/street-safety.md in sf-works): "Calibrate to SF". Under that ruling the bike score takes each facility
type's level from SF residents' own answers and uses Jensen's model only to rank blocks within a type (the lead agent's
method choice, 2026-11-30, in the same log). EMC Research for SFMTA asked 1,000 residents in 2023 how comfortable they
would be in pictures of six kinds of street (https://www.sfmta.com/media/36093/download?inline, pp. 27-29
[primary — read 2026-11-29]; comfortable is 4 or 5 of 5). Each direction of a ridden block takes one type:
  flex        Class IV separated lane                         EMC "separated with flexible posts"        74%
  rigid       Class I path                                    EMC "a more rigid barrier"                 80%
  paint       Class II painted lane, not on an arterial       EMC "a regular painted bike lane"          53%
  paint_busy  Class II painted lane on an arterial            EMC "on a busy street"                     24%
  slow        no lane, on a block a Slow Street covers        EMC "a Slow Street"                        55%
  shared      no lane (or Class III), anywhere else           EMC "cars and ... share the same lane"     24%
An arterial is centerline class 2 or 3, the city's own classification, so busy means the class, not a traffic count:
the same painted block reads about 17 points lower on a class 3 street than a class 4 one, and Polk and Valencia,
class 5, read as the regular painted lane. A Slow Street with a lane takes the better of the two types' shares, so
painting one never lowers it. A Class I path stands in for a rigid barrier
because both keep cars out of the lane [inference — mine]; the rigid level is fitted on Class IV blocks, as they would
read with a barrier, so a fix that hardens a flex-post lane moves it from 74% to 80% on average. Within a type a block
is P = logistic(alpha_ls + BIKE_SLOPE x U + BIKE_TYPE_SHIFT[type]), with U Jensen's utility on the block's own
volume, speed and lanes, BIKE_SLOPE the rate UC Davis's panel's comfort falls with U (0.41 of Jensen's; below), and the
shift the value (to 0.01) that makes the type's length-weighted mean over SF's ridden blocks equal
EMC's share (analysis/crash-profiles/comfort-check.py --fit). The shifts are fixed constants, not refit per run, so a
fix that changes a street's traffic or facility is scored on today's scale.
One shift for every type, BIKE_CUTOFF_SHIFT, is the comparison the check prints. It reproduces the three pictures it
was fitted to (flex posts, rigid barrier, busy-street paint) but misses the other three by 11 to 33 points (a painted
lane 42%, sharing the lane 11%, a Slow Street 22%), because Jensen's gap between a track and a painted lane is about
twice the gap in EMC's answers.
Not calibrated, for want of SF ratings: walking (EMC asked about biking facilities only). The trip layer no longer
reads walking shares (walking counts by time only, 2026-12-08).

SHARED STREETS. load() turns this on (simple=True). Bryan, 2026-12-04 (docs/decisions/street-safety.md in sf-works,
"Comfort scores go continuous"): no score steps at a traffic line.
  Shared streets (shared_share()): one smooth curve on Jensen's utility for riding in the drive lane, from 42% on quiet
  streets (UC Davis's ratings reweighted to SF adults, QUIET_ANCHOR) falling with traffic and speed toward and past
  EMC's 24% (SHARED_A, SHARED_B = BIKE_SLOPE). Separated lanes, paint and Slow Streets keep Jensen's ranking within
  their EMC level, on the same flatter slope. A painted direction never scores below the shared curve on the same
  traffic and speed (PAINT NEVER LOWERS A BLOCK, painted_share()).
  Uncounted blocks (expected_share()): a block with no traffic figure, and a crossed street with none, takes the mean
  of its shares over the measured per-lane volumes of its centerline class (VOLUME_QUANTILES quantiles), not its share
  at the class median, so a residential street with no count reads as the average counted residential street of its
  width would.

NOT REFIT. The proposal asked to refit the weights on the UC Davis Bay Area ratings (rosap.ntl.bts.gov/view/dot/55698)
where they allow. That page and its files returned HTTP 403 on 2026-11-29, so these are Jensen's published
coefficients, unchanged, as the proposal's fallback says.

INPUTS FOR SF. Jensen's models take inputs SF's held data does not carry (sidewalk and lane widths, parked cars,
pedestrian and bicycle volumes, trees, medians, bus stops, land use). Where a value is missing, the default is
Jensen's own base condition from the segments paper's Figure 2 caption ("Nearest drive lane is 3.75 m wide, urban
residential road with sidewalks", a 2.2 m bicycle track, a 1.5 m bicycle lane) or his pp. 16-17 comparison base
(1.8 m sidewalk), and every default is a named constant in DEFAULTS that a caller can override. What SF's data gives:
  MOT    two-way peak hour vehicles: a measured peak (crash-profiles.py traffic_tests()), else the residential
         traffic layer's peak, else its daily figure x K (the same order as calm.crossing_volumes() in outcomes.py),
         else for its share the mean over the measured per-lane volumes of its centerline class times the road's lanes (expected_share()), its median where one figure is needed
         (class_per_lane()). A block closed to private cars
         (tools/street-roles/car-free.json) takes that file's figure instead, 0 where no vehicle may use it, and
         is left out of the class medians (load_car_free()). Walking holds
         MOT at the bottom of Jensen's quadratic (ped_mot_floor(), our adjustment [inference — mine]), since his
         MOT^2 term would otherwise score a 6,000-an-hour arterial 99.9% comfortable.
  SPEED  Jensen's average speed: the measured mean from calm-inputs.json where SFMTA counted the block, else the
         posted limit (street-gaps.json's where SFMTA's table has no row for the block, load_speed_gaps()) times the median ratio of measured mean to posted limit over the counted blocks of the same
         kind (residential or main street; speed_ratio()). A Slow Street's limit is SLOW_MPH. SF has no mean speed for most blocks, and counted blocks
         run well under their limit.
  LANE   four or more drive lanes on the road: the block's lanes, plus its other carriageway's on a divided street
         (the traffic layer's divided_with). A block tools/street-roles/one-way-lanes.json lists (two-way in the
         centerlines, one way with LANES_OP lanes in OpenStreetMap) has LANES_OP lanes, not twice it
         (load_one_way_lanes()). A two-way block with more lanes one way than the other
         has the road's own count, not twice the busier direction (tools/street-roles/uneven-lanes.json,
         load_uneven_lanes()), and a one-way or divided block SFMTA's layer has no count for, or counts as one lane
         where newer sources count more, has theirs (tools/street-roles/one-lane-blocks.json,
         load_one_lane_blocks()). The bike score drops it when riding in traffic (bike_segment_utility()).
  facility  the extended bikeway data (site/data/bike-history/components.json), by direction of travel: Class I
         path and Class IV separated lane (flex posts or harder, Bryan's ruling of 2026-11-29) read as Jensen's
         "bicycle path / track" (PATH); Class II painted lane as his urban bicycle lane (ULAN); Class III or nothing
         as riding in the drive lane (DBL). A block with a facility in one direction only scores each direction
         separately and averages them. Jensen's model has one track category, so it gives a flex-post lane and a
         rigid barrier the same utility; their types differ. On a divided street the bikeway data can put both directions' miles on one
         carriageway, so the two carriageways pool their miles and share one split.
  Not in the held data, so the same everywhere (DEFAULTS): pedestrians, land use (residential), bus stops. Each
         bike type's shift absorbs their average effect on that type, and the bike score keeps DEFAULTS for parked
         cars too, because the shifts were fitted with them.

WALKING INPUTS PER BLOCK (Bryan approved adding the rest of Jensen's pedestrian inputs, 2026-11-30). Jensen's Table 4
definitions [primary — read 2026-11-30]: SB "width of walking area, if this is a sidewalk" (m); BUF "width of buffer
area between walking area and drive lane" (m), which "includes the width of marked or curbed on-street parking, but
also a 2 meter wide 'parking lane' if there is 3 or more parked cars per 100 meter roadside with no marking/curbing"
(p. 11) and bicycle facilities; PARK "parked motor vehicle on road per 100 meters"; MED "median dummy"; TREE "one tree
or more on road per 50 meters". tools/travel/walk-inputs.py writes the SF figures per cnn
(data/extract/walk-inputs/blocks.json), and walk_inputs() turns them into the model's:
  SB     DataSF 4g86-grxu sidewalk_f (feet, AECOM 2014) x 0.3048, held within Jensen's sampled sidewalks, 0.8 to 4.5 m
         (segments paper p. 6), so the model isn't read past its data. A row naming one side stands for both. No
         width (0, varies, or no row): the median measured width of the block's centerline class
         (sidewalk_class_medians()), since DEFAULTS' 1.8 m sits below nearly every measured SF sidewalk. Some
         zeros are streets with no sidewalk at all, scored as having the class's. The width is curb to property
         line, so it includes the furniture and tree zone a Danish "walking area" may not [inference — mine], and
         about half the measured blocks reach the 4.5 m hold.
  PARK   DataSF 9ivs-nf5y prkg_sply (both sides, SFMTA 2008-2014) per 100 m of the block's centerline length, capped
         at PARK_MAX (both curbs full at the census's 17 ft a space; about 190 blocks count more, angled parking or
         a census segment longer than the block), times OCCUPANCY. "On road" is read as both sides, as Jensen's
         bicycle model says "nearest roadside" when it means one side [inference — mine]; the build's one-side
         sensitivity is OCCUPANCY 0.43. On a divided street the road's spaces are both carriageways'. No census
         row: DEFAULTS.
  BUF    PARK_LANE_M (Jensen's 2 m rule; SF records no parking lane width per block) when the census gives 3 or more
         spaces per 100 m of one roadside, taking half the block's spaces as the walker's side (symmetric
         [assumption — mine]), or on a divided street the carriageway's own spaces; plus the bike lane or track
         width, as before. Spaces stand in for parked cars here,
         since Jensen's rule counts cars and OCCUPANCY times spaces under 3.5 rarely decides it [inference — mine].
  MED    1 on a divided street (the traffic layer's divided_with, as LANE reads it) or where the Street Tree
         Inventory has median trees (siteinfo "Median") at one or more per 50 m of the block. Jensen's +1.02 for a
         median holds on six-lane arterials too, so Geary and 19th Avenue rise most [inference — mine: his
         urban roads carried at most 30,000 vehicles a day].
  TREE   1 when the block's trees (DataSF tkzw-k3nq by cnn, yard trees left out, both sides and median) number one or
         more per 50 m of its length. "On road" again read as the whole road, not per side.
  OCCUPANCY  0.86: the mean weekday 10am-12pm and 2-4pm occupancy over the 15 neighborhood routes SFMTA and Arup
         counted in late 2015 and early 2016, Residential Permit Parking Evaluation and Reform Project, Table 3,
         pp. 22-23 (https://www.sfmta.com/media/10164/download) [primary — read 2026-11-30]. Those routes were picked
         next to hospitals, transit centres and commercial corridors, so they likely run fuller than the average
         block; OCCUPANCY_RANGE is the sensitivity the build reports (0.60, SFpark's target floor, to 0.95).
Stairways and paths keep DEFAULTS: no curb parking, and the datasets key on street centerlines.

CAR-FREE PATHS (Bryan, 2026-12-06, on Sunset Dunes: "Sunset Dunes should be just as comfy as JFK at this point -- it's
totally car free, even if it looks like a road in some data set"). A block car-free.json lists with no vehicles at all
(car_free_path(): JFK Promenade, Sunset Dunes on the old Upper Great Highway, Twin Peaks Blvd's east side) is scored
as a path, whatever the centerlines still record for it: no drive lanes (road_lanes() 0, so no LANE term and no
"four or more" lanes to cross), and the speed a 25 mph residential street with no count takes (CAR_FREE_MPH times the
residential speed_ratio()), not its old posted limit or a count taken when cars drove it. Walking it takes the
stairway-and-path share (ped_segment() with no traffic). Every such block rides at CAR_FREE_BIKE_SHARE,
81%, the survey's car-free street (Bryan, 2026-12-06), so Sunset Dunes and JFK Promenade read alike; an off-street
Class I path on a block open to cars keeps the path model's share, held to the same 81% (bike_cap()): about 20% of
people won't bike at all, so no street or path beats a car-free street. A street with buses or other vehicles left (Market Street) keeps its road scoring.

"""
import collections
import functools
import importlib.util
import json
import math
import os

import calm as CALM

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
STREETS = os.path.join(ROOT, "site", "data", "street-roles", "streets.json")
INPUTS = os.path.join(ROOT, "data", "extract", "calm-inputs", "calm-inputs.json")
TRAFFIC = os.path.join(ROOT, "data", "extract", "residential-traffic", "blocks.json")
BIKEWAYS = os.path.join(ROOT, "site", "data", "bike-history", "components.json")
WALK_INPUTS = os.path.join(ROOT, "data", "extract", "walk-inputs", "blocks.json")
CAR_FREE = os.path.join(ROOT, "tools", "street-roles", "car-free.json")
ONE_WAY_LANES = os.path.join(ROOT, "tools", "street-roles", "one-way-lanes.json")
STREET_GAPS = os.path.join(ROOT, "tools", "street-roles", "street-gaps.json")
ONE_LANE_BLOCKS = os.path.join(ROOT, "tools", "street-roles", "one-lane-blocks.json")
UNEVEN_LANES = os.path.join(ROOT, "tools", "street-roles", "uneven-lanes.json")
# Per-block traffic and speed factors for a time of day (lib/traffic_periods.py), written by tools/travel/comfort-map.py
# for the period its map shows by default, so a trip tool can score on the same network: load(period=...).
# Tracked, because the scheduled refresh runs tools/travel/residents-travel.py (which reads it) and not the comfort
# map: a comfort map rebuild rewrites it, and that change is committed with the map's files, so the trips and the
# published map read the same traffic. lib/tests/test_period_factors.py fails when it is missing or stale.
PERIOD_FACTORS = os.path.join(ROOT, "data", "extract", "traffic-periods", "factors.json")

KMH_PER_MPH = 1.609344
M_PER_FT = 0.3048

# ---- Jensen 2007, segments. Table 5, bicycle model (p. 13). [primary — read 2026-11-29] ----
BIKE_ALPHA = {"vs": -1.3652, "ms": 0.3741, "ls": 1.5512, "ld": 2.4805, "md": 3.8449}
BIKE_AREA = {"residential": 0.0557, "shopping": -0.3400, "mixed": -0.0334, "rural fields": -0.0196,
             "rural forest": 0.3369}
BIKE_B = {
    "MOT": -0.0005585, "LBUF": -2.3895, "MOT*LBUF": 0.0004691, "SPEED": -0.0958, "SPEED^2": 0.000421,
    "MOT*SPEED": -0.000002913, "LBUF*SPEED": 0.0402, "MOT*LBUF*SPEED": 0.000002446, "PED": -0.001623,
    "PED^2": 0.0000008309, "PARK": -0.09416, "PATH": 1.7782, "ULAN": 1.3938, "RSHO": 2.5196, "DBL": 0.2413,
    "RBUF": -0.2593, "SW": 1.2694, "BUS": -0.6988, "LANE": 0.6821,
}

# ---- Jensen 2007, segments. Table 4, pedestrian model (p. 12). [primary — read 2026-11-29] ----
PED_ALPHA = {"vs": -2.8526, "ms": -1.2477, "ls": -0.0646, "ld": 0.8758, "md": 2.2543}
PED_WA = {"sidewalk concrete flags": 3.5486, "sidewalk asphalt": 1.9149, "bicycle path / track": 1.0124,
          "bikelane / paved shoulder": -2.8293, "driving lane": -3.6464}
PED_AREA = {"residential": 0.4871, "shopping": 0.5385, "mixed": -1.6349, "rural fields": 1.2380,
            "rural forest": 0.5122}
PED_B = {
    "MOT": -0.002476, "MOT^2": 0.0000003364, "SPEED": -0.0303, "SPEED*MOT": 0.00002211, "PED": -0.005432,
    "PED^2": 0.000005062, "BIKE": -0.003772, "BIKE^2": 0.000003111, "BUF": 0.4408, "BUF^2": -0.0365,
    "PARK": -0.05286, "MED": 1.0180, "SB": 0.2938, "BL": 0.6277, "LANE": 0.7380, "TREE": 0.3311,
}

# Inputs SF's data lacks: Jensen's base conditions (segments paper, Figure 2 caption and pp. 16-17). Not coefficients.
DEFAULTS = {
    "lane_m": 3.75,        # Figure 2: "Nearest drive lane is 3.75 m wide"
    "track_m": 2.2,        # Figure 2: "2.2 m bicycle track"
    "bike_lane_m": 1.5,    # Figure 2: "1.5 m bicycle lane on urban roads"
    "sidewalk_m": 1.8,     # pp. 16-17 comparison base: "1.8 meters wide sidewalks"
    "area": "residential",  # Figure 2: "urban residential road with sidewalks"
    "walk_area": "sidewalk concrete flags",   # SF sidewalks are concrete [inference — mine]
    "park": 0.0, "ped": 0.0, "bike_vol": 0.0, "median": 0, "tree": 0, "bus_stop": 0,  # not in the held data
}

# Walking inputs per block (docstring, WALKING INPUTS PER BLOCK).
SB_RANGE_M = (0.8, 4.5)      # Jensen 2007 p. 6: "Sidewalk width: 0.8-4.5 meters" in the rated videos
PARK_LANE_M = 2.0            # Jensen 2007 p. 11: a "2 meter wide 'parking lane'"
PARK_LANE_MIN = 3.0          # ... "if there is 3 or more parked cars per 100 meter roadside"
PARK_MAX = 2 * 100 / (17 * M_PER_FT)   # both curbs full at 17 ft a space (9ivs-nf5y's rule): 38.6 per 100 m
TREE_PER_M = 1 / 50.0        # Jensen 2007 Table 4: "one tree or more on road per 50 meters"
OCCUPANCY = 0.86             # SFMTA RPP Evaluation, Table 3, pp. 22-23, weekday daytime mean (docstring)
OCCUPANCY_RANGE = (0.60, 0.95)

SNAP = 0.1
# BIKE_SLOPE: how fast comfort falls with Jensen's utility U, as a fraction of Jensen's own rate, for every bike type
# (shared, paint, paint_busy, slow, flex, rigid): P = logistic(alpha_ls + BIKE_SLOPE x U + BIKE_TYPE_SHIFT[type]).
# Fitted on UC Davis's video ratings (Fitch, Carlen and Handy 2020, doi 10.25338/B8KG77): a UC Davis campus panel
# rating Bay Area videos, reweighted to SF adults, rates the 12 videos with no bike lane as falling with U at 0.409
# times Jensen's rate (0.392 on the 9 urban ones), with Jensen's slope of 1 about 4.3 standard errors away
# (sf-works research/notes/model-validation-2026-12/2026-12-08-shared-street-slope-check.md, scripts/
# ucdavis-shared-slope-check.py). The bike-lane videos give 0.48 (13 videos) to 0.53 (8 plain lanes), on class
# readings of their traffic only, so the flatter slope holds with a lane too and applies to every type, not shared
# streets alone: one slope keeps the facility order on any inputs (a painted lane never scores under a shared street
# with the same traffic), which a flatter shared slope alone breaks above about 1,000 an hour.
BIKE_SLOPE = 0.41
# Fitted 2026-12-10 by comfort-check.py --fit at BIKE_SLOPE: each type's mean over SF's ridden blocks equals EMC's
# share (docstring, CALIBRATED TO SF).
BIKE_TYPE_SHIFT = {"flex": -1.56, "rigid": -0.9, "paint": -2.0, "paint_busy": -2.95, "slow": -1.56, "shared": -2.43}
EMC_SHARE = {"flex": 0.74, "rigid": 0.80, "paint": 0.53, "paint_busy": 0.24, "slow": 0.55, "shared": 0.24}
# The comparison: one shift for every type, fitted to flex posts, rigid barrier and busy-street paint alone.
BIKE_CUTOFF_SHIFT = -3.15

FACILITY_RANK = {"1": "rigid", "4": "flex", "2b": "lane", "2c": "lane", "3b": None, "3c": None}
JENSEN_FACILITY = {"rigid": "track", "flex": "track", "lane": "lane", None: None}
ARTERIAL_CLS = (2, 3)
# A Slow Street's posted limit where SFMTA hasn't counted it: EMC's question to residents, "the speed limit is 15 mph"
# (EMC 2023, p. 29); the street layer still reads 25 for these blocks.
SLOW_MPH = 15
CAR_FREE_MPH = 25   # CAR-FREE PATHS: the speed a block with no cars is read at, as a 25 mph residential street
# CAR-FREE PATHS: the biking share of every block with no cars, the survey's car-free street (Bryan, 2026-12-06: "Use
# the survey's 81% — We should score them like car-free streets"). It is also the ceiling on every biking share, block,
# (bike_cap()): about 20% of people won't bike at all, so no street beats a car-free
# street (Bryan, 2026-12-06: "Nothing should be in the 80% plus range ... 20% of people don't want to bike at all").
CAR_FREE_BIKE_SHARE = 0.81


def bike_cap(s):
    """A biking share held to CAR_FREE_BIKE_SHARE: no street or path is more comfortable to ride than a
    car-free street, because about one in five people won't bike at all. None stays None."""
    return s if s is None else min(s, CAR_FREE_BIKE_SHARE)


# SHARED STREETS (docstring). Fitted on today's network (peak hour, no time-of-day factors) and held fixed, so a
# changed street is scored on today's scale.
# Shared streets: one curve for every shared-lane direction, P = logistic(SHARED_A + SHARED_B x U), with U Jensen's
# 2007 utility for riding in the drive lane (bike_segment_utility(mot, speed, None)) on the block's traffic and speed.
# SHARED_B is BIKE_SLOPE, the slope every bike type takes; SHARED_A puts the length-weighted mean over SF's quiet set (shared directions
# posted 25 mph or less on two or three lanes, one a direction, under QUIET_SET_VPH an hour at the class median) at
# QUIET_ANCHOR, UC Davis's four quiet two-lane 25 mph urban streets with no bike lane (Fitch, Carlen and Handy 2020,
# doi 10.25338/B8KG77; research/notes/street-safety-2026-11/2026-12-01-ucdavis-bike-refit.md in sf-works), with the
# raters reweighted to SF adults. Bryan, 2026-12-04, "Reweight to SF" (docs/decisions/street-safety.md in sf-works).
# The panel is a 2017 UC Davis campus survey, 45% of whom usually biked to campus, so it is raked to three SF margins:
# how often they bike (usual mode to campus a bike: daily; second mode a bike: weekly; else monthly or less), against
# EMC's non-electric bicycle use, daily 4%, weekly 14%, monthly or less or never 82% (Q5-13, p. 8); and gender and
# age (18-29 to 65+) against SF's adults in the ACS 2023 1-year table B01001, each video's own raters raked separately.
# Share comfortable is a rating of 5 or more of 7, each video's weighted share, averaged over the four. Unweighted that
# is 49%; reweighted it is 42% (90% bootstrap interval 39% to 47%; other weightings give 40% to 46%)
# [inference — mine on the frequency mapping]. The
# method and figures: research/notes/street-safety-2026-11/2026-12-04-ucdavis-sf-reweight.md in sf-works. The curve
# then falls with traffic and speed toward and past EMC's 24% for "cars and ... share the same lane" (where it
# crosses 24%: corner-levels.py's summary). Bryan, 2026-12-04, "#4 sounds good", on running the shared-street score
# smoothly from the quiet streets' level toward EMC's 24% as traffic rises
# (docs/decisions/street-safety.md in sf-works). The quiet set only picks which blocks the anchor averages over; no
# block's score steps at QUIET_SET_VPH.
QUIET_ANCHOR = 0.42
QUIET_SET_VPH = 90
SHARED_A, SHARED_B = -0.185, BIKE_SLOPE
# An uncounted block's volume: the measured per-lane volumes of its centerline class (class_per_lane_quantiles()),
# read at VOLUME_QUANTILES evenly spaced quantiles. Its share is the mean of its shares at each (expected_share()).
VOLUME_QUANTILES = 20


def mixed_lts(mph, total, per_dir, low):
    """Mekuria, Furth and Nixon, Table 4, mixed traffic (MTI Report 11-19, 2012), as tools/street-roles/street-roles.py
    mixed() reads it: up to 25 mph, 2-3 lanes LTS 1 (the lower value, with low traffic) or 2, 4-5 lanes 3, 6+ 4;
    30 mph, 2-3 lanes 2 or 3, 4+ 4; 35+ mph 4; two or more lanes a direction at least 3."""
    if mph > 30 or total >= 6:
        return 4
    if total >= 4:
        return 3 if mph <= 25 else 4
    lower = low and total < 3
    v = (1 if lower else 2) if mph <= 25 else (2 if lower else 3)
    return max(v, 3) if per_dir >= 2 else v


def bike_type(facility, arterial, slow):
    """The EMC picture one direction of a block reads as (docstring, CALIBRATED TO SF)."""
    if facility in ("flex", "rigid"):
        return facility
    if facility == "lane":
        return "paint_busy" if arterial else "paint"
    return "slow" if slow else "shared"


def bike_type_share(u, btype, level="ls", shifts=None):
    """Share comfortable for Jensen utility u on a block of type btype, on BIKE_SLOPE."""
    return share(BIKE_ALPHA, BIKE_SLOPE * u + (shifts or BIKE_TYPE_SHIFT)[btype], level)


def shared_curve(u_drive):
    """The shared-street curve on Jensen's utility for riding in the drive lane (SHARED_A, SHARED_B)."""
    return logistic(SHARED_A + SHARED_B * u_drive)


# PAINT NEVER LOWERS A BLOCK, the Slow Street guard's principle (direction_share()) applied to paint: a painted
# direction, plain or arterial, scores max(its type's share, the shared curve on the same traffic and speed). EMC puts
# arterial paint and sharing the lane both at 24%, but the shared curve is anchored to UC Davis's quiet streets at 42%
# (QUIET_ANCHOR), so on one slope (BIKE_SLOPE) arterial paint's level sits below the shared curve on every input; the
# floor keeps adding a painted lane from ever reading as a loss. Lead agent, 2026-12-08, row 3 of the Part 1 model plan.
PAINT_TYPES = ("paint", "paint_busy")


def painted_share(btype, u_lane, u_drive, level="ls", shifts=None):
    """A painted direction's share: its type's on its own utility, never below shared_curve() on the drive-lane
    utility at the same traffic and speed (PAINT NEVER LOWERS A BLOCK)."""
    return max(bike_type_share(u_lane, btype, level, shifts), shared_curve(u_drive))


def direction_share(btype, u, u_slow=None, level="ls", shifts=None):
    """One direction's share: its type's, or on a Slow Street with a lane, the better of that and the Slow Street's,
    so painting a Slow Street never lowers it; never above CAR_FREE_BIKE_SHARE (bike_cap()), so an off-street Class I
    path the path model puts near 95% reads as a car-free street."""
    p = bike_type_share(u, btype, level, shifts)
    return bike_cap(p if u_slow is None else max(p, bike_type_share(u_slow, "slow", level, shifts)))


def logistic(x):
    return 1.0 / (1.0 + math.exp(-x))


def share(alpha, u, level="ls"):
    """Share at `level` or better: "ls" (very, moderately or a little satisfied) is the comfort share; "ms" the
    top two levels. Jensen's SHARE formulas, segments paper p. 11."""
    return logistic(alpha[level] + u)


def nominal(alpha, u):
    """Mean rating on Jensen's 1 (very satisfied) to 6 (very dissatisfied) scale, the figure his pp. 16-17
    comparisons quote; used to check the transcription."""
    cum = [logistic(alpha[k] + u) for k in ("vs", "ms", "ls", "ld", "md")] + [1.0]
    shares = [cum[0]] + [cum[i] - cum[i - 1] for i in range(1, 6)]
    return sum((i + 1) * s for i, s in enumerate(shares))


def bike_utility(mot, speed, path=0.0, ulan=0.0, dbl=0.0, lbuf=0.0, rbuf=0.0, sw=1, park=0.0, ped=0.0, bus=0,
                 lane=0, rsho=0.0, area="residential"):
    """Jensen's Table 5 utility. mot vehicles an hour both directions, speed average km/h, widths in metres."""
    b = BIKE_B
    return (BIKE_AREA[area] + b["MOT"] * mot + b["LBUF"] * lbuf + b["MOT*LBUF"] * mot * lbuf + b["SPEED"] * speed
            + b["SPEED^2"] * speed ** 2 + b["MOT*SPEED"] * mot * speed + b["LBUF*SPEED"] * lbuf * speed
            + b["MOT*LBUF*SPEED"] * mot * lbuf * speed + b["PED"] * ped + b["PED^2"] * ped ** 2 + b["PARK"] * park
            + b["PATH"] * path + b["ULAN"] * ulan + b["RSHO"] * rsho + b["DBL"] * dbl + b["RBUF"] * rbuf
            + b["SW"] * sw + b["BUS"] * bus + b["LANE"] * lane)


def ped_utility(mot, speed, walk_area="sidewalk concrete flags", sb=0.0, bl=0.0, buf=0.0, park=0.0, ped=0.0,
                bike=0.0, med=0, lane=0, tree=0, area="residential"):
    """Jensen's Table 4 utility. sb: sidewalk or track width; bl: walking area plus nearest drive lane width when
    walking in a bike lane, shoulder or drive lane; buf: buffer between walking area and drive lane (m)."""
    b = PED_B
    return (PED_WA[walk_area] + PED_AREA[area] + b["MOT"] * mot + b["MOT^2"] * mot ** 2 + b["SPEED"] * speed
            + b["SPEED*MOT"] * speed * mot + b["PED"] * ped + b["PED^2"] * ped ** 2 + b["BIKE"] * bike
            + b["BIKE^2"] * bike ** 2 + b["BUF"] * buf + b["BUF^2"] * buf ** 2 + b["PARK"] * park + b["MED"] * med
            + b["SB"] * sb + b["BL"] * bl + b["LANE"] * lane + b["TREE"] * tree)


def bike_segment_utility(mot, speed, facility, lane=0, d=DEFAULTS):
    """Jensen's utility for riding one direction of a block with facility "track", "lane" or None (in traffic).

    OUR ADJUSTMENT [inference — mine], like ped_segment()'s cap on the walking upturn: riding in traffic (no
    facility) drops Jensen's LANE term, +0.68 for four or more drive lanes, so a wider road never scores better for
    a rider sharing the lane. Jensen's reason for the term is that "the average motor vehicle drives further away
    from pedestrians and bicyclists as the number of drive lanes increases" given the same volume (segments paper,
    p. 14 [primary — read 2026-12-01]). That holds for a rider in a lane or on a track of their own, so the term
    stays there; a rider in the outer drive lane is passed in that lane whatever the road's width. The UC Davis
    videos agree: the two four-lane arterials with no bike lane rate among the lowest five of 25 (sf-works
    research/notes/street-safety-2026-11/2026-12-01-ucdavis-bike-refit.md). Dropping the term for shared directions
    raises the Spearman correlation with SFMTA's draft BCI from 0.31 to 0.37 over 14,663 blocks; dropping it for
    painted lanes too lifts the painted type (0.26 to 0.36) but lowers busy-street paint (0.08 to 0.04) and the
    whole (0.37 to 0.36), so the BCI doesn't argue against Jensen's reason there."""
    facility = JENSEN_FACILITY.get(facility, facility)
    if facility is None:
        lane = 0
    kw = dict(mot=mot, speed=speed, dbl=d["lane_m"], sw=1, park=d["park"], ped=d["ped"], bus=d["bus_stop"],
              lane=lane, area=d["area"])
    if facility == "track":
        kw["path"] = d["track_m"]
    elif facility == "lane":
        kw["ulan"] = d["bike_lane_m"]
    return bike_utility(**kw)


def bike_segment(mot, speed, facility, lane=0, d=DEFAULTS, level="ls", shift=0.0):
    """Share comfortable riding one direction of a block with facility "track", "lane" or None (in traffic) at a
    cutoff shift (0.0 is Jensen's Danish scale; ComfortNetwork applies the type's SF shift)."""
    return share(BIKE_ALPHA, bike_segment_utility(mot, speed, facility, lane, d) + shift, level)


def ped_mot_floor(speed):
    """The two-way vehicles an hour at which Jensen's pedestrian utility is lowest for average speed `speed` (km/h):
    d/dMOT of MOT*b1 + MOT^2*b2 + SPEED*MOT*b3 is zero at MOT = -(b1 + b3*SPEED) / (2*b2). Table 4's MOT^2 term is
    positive, so past this point the fitted curve climbs again: at 40 km/h it bottoms near 2,400 an hour and is back
    to 99.9% comfortable by about 6,000. Never negative (at 112 km/h and up the minimum would sit below zero)."""
    b = PED_B
    return max(0.0, -(b["MOT"] + b["SPEED*MOT"] * speed) / (2 * b["MOT^2"]))


def ped_segment(mot, speed, facility=None, lane=0, d=DEFAULTS, level="ls", inp=None):
    """Share comfortable walking a block's sidewalk; a bike lane or track beside it widens the buffer to traffic
    (Jensen's BUF includes "bicycle facilities"). inp: the block's own walking inputs (walk_inputs()): sidewalk_m,
    park, park_lane_m, median, tree; any left out takes DEFAULTS.
    OUR ADJUSTMENT [inference — mine]: the vehicle volume is held at ped_mot_floor(speed), the bottom of Table 4's
    quadratic in MOT, so more traffic never scores better. Jensen's rated roads carried up to roughly 30,000 vehicles
    a day (about 3,000 an hour at a 10% peak), so the upturn past the bottom is the fitted curve read beyond its
    data, not something his raters said."""
    inp = inp or {}
    mot = min(mot, ped_mot_floor(speed))
    buf = {"track": d["track_m"], "lane": d["bike_lane_m"]}.get(facility, 0.0) + inp.get("park_lane_m", 0.0)
    u = ped_utility(mot, speed, walk_area=d["walk_area"], sb=inp.get("sidewalk_m", d["sidewalk_m"]), buf=buf,
                    park=inp.get("park", d["park"]), ped=d["ped"], bike=d["bike_vol"],
                    med=inp.get("median", d["median"]), lane=lane, tree=inp.get("tree", d["tree"]), area=d["area"])
    return share(PED_ALPHA, u, level)


def walk_inputs(rec, length_ft, divided, occupancy=OCCUPANCY, pair_rec=None, sidewalk_fallback_m=None):
    """The block's Jensen pedestrian inputs from its walk-inputs.json record (or None), its centerline length and
    whether it is a divided street (pair_rec: the other carriageway's record): {"sidewalk_m", "park",
    "park_lane_m", "median", "tree"} for the values the data gives, "src", which of them came from the block's own
    data, and "sidewalk_from". A block with no sidewalk width takes sidewalk_fallback_m (its street class's median
    measured width) when given; values with no figure at all are left out, so DEFAULTS apply."""
    out, src = {}, []
    len_m = max(length_ft, 1) * M_PER_FT
    rec = rec or {}
    if rec.get("sw_ft"):
        out["sidewalk_m"] = min(max(rec["sw_ft"] * M_PER_FT, SB_RANGE_M[0]), SB_RANGE_M[1])
        out["sidewalk_from"] = "data"
        src.append("sidewalk")
    elif sidewalk_fallback_m is not None:
        out["sidewalk_m"] = sidewalk_fallback_m
        out["sidewalk_from"] = "class median"
    if rec.get("spaces") is not None:
        own = rec["spaces"] * 100.0 / len_m
        if divided:
            # A carriageway's spaces sit mostly on its own curb, the walker's side; the road's PARK adds the other
            # carriageway's (taken as the same when the census has no row for it).
            other = (pair_rec or {}).get("spaces")
            road, side = own + (own if other is None else other * 100.0 / len_m), own
        else:
            road, side = own, own / 2.0   # both curbs; the walker's side taken as half (symmetric)
        out["park"] = min(road, PARK_MAX) * occupancy
        out["park_lane_m"] = PARK_LANE_M if side >= PARK_LANE_MIN else 0.0
        src.append("parking")
    if divided or rec.get("median_trees", 0) * 50.0 / len_m >= 1:
        out["median"] = 1   # a planted median: its trees at Jensen's tree density, one or more per 50 m
    out["tree"] = 1 if rec.get("trees", 0) * 50.0 / len_m >= 1 else 0
    out["src"] = src
    return out


def directions(codes, block_mi, one_way):
    """[(fraction of directions, facility)] from the bikeway data's row miles by code (per direction of travel):
    the best facility takes its share first, the rest rides in traffic. Row miles are rounded to 0.0001 and drawn on
    the bikeway's own geometry, so a share within SNAP of one direction (0.5) or all (1.0) is taken as that; across
    SF's blocks the shares cluster there (comfort-check.py's data, 2026-11-29)."""
    span = block_mi * (1 if one_way else 2)
    out, left = [], 1.0
    for want in ("rigid", "flex", "lane"):
        mi = sum(v for k, v in (codes or {}).items() if FACILITY_RANK.get(k) == want)
        f = mi / span if span > 0 else 0.0
        half = round(f * 2) / 2.0
        if half and abs(f - half) <= SNAP:
            f = half
        f = min(left, f)
        if f > 1e-9:
            out.append((f, want))
            left -= f
    if left > 1e-9:
        out.append((left, None))
    return out


class ComfortNetwork:
    """Block comfort shares on the Street Roles network."""

    def __init__(self, blocks, inputs, volumes, bikeways, pairs=None, walk_role=None, defaults=None, level="ls",
                 shifts=None, walk_data=None, occupancy=OCCUPANCY, res_peak=None, nofig_vol="class",
                 simple=False, car_free=None, layer_lanes=None):
        """blocks: streets.json blocks columns. inputs: calm-inputs.json. volumes: {block index: two-way peak
        vehicles an hour} (calm.crossing_volumes()). bikeways: {cnn: {code: row miles}}. pairs: {block index: index
        of the other carriageway} on divided streets. walk_role: stairways and paths, which carry no cars and no
        bikes. walk_data: {cnn: walk-inputs.json record}, the walking inputs per block (None: DEFAULTS everywhere).
        occupancy: the share of curb spaces taken, for PARK. res_peak: {block index: the traffic layer's residents-only
        peak} and nofig_vol ("class" or "res_peak"): kept for callers; no score reads them since corners went.
        car_free: {block index:
        (two-way peak vehicles an hour, source)} for blocks closed to private cars (load_car_free()): that figure
        replaces the block's own, and the block is left out of the class medians."""
        self.B = B = blocks
        self.n = len(B["cnn"])
        self.ix = {c: i for i, c in enumerate(B["cnn"])}
        self.inputs = inputs
        self.car_free = dict(car_free or {})
        open_vol = {i: v for i, v in volumes.items() if i not in self.car_free}   # the class medians' blocks
        self.vol = dict(open_vol)
        self.vol.update({i: float(v) for i, (v, _src) in self.car_free.items()})
        self.bikeways = bikeways
        self.layer_lanes = dict(layer_lanes or {})   # load_lanes(): traffic_lanes() alone reads it
        self.pairs = pairs or {}
        self.walk_role = walk_role or [False] * self.n
        self.walk_data = walk_data
        self.occupancy = occupancy
        self.res_peak = res_peak or {}
        self.nofig_vol = nofig_vol
        self.sw_class = sidewalk_class_medians(B, walk_data, self.walk_role) if walk_data else {}
        self.d = dict(DEFAULTS, **(defaults or {}))
        # simple: shared-lane directions take the shared curve (docstring, SHARED STREETS); False keeps Jensen's
        # ranking of shared streets
        self.simple = simple and level == "ls"
        self.level = level
        if shifts is None and (level != "ls" or defaults):
            raise ValueError("BIKE_TYPE_SHIFT was fitted at level 'ls' with DEFAULTS; refit (comfort-check.py --fit) "
                             "and pass shifts= for another level or other inputs")
        self.shifts = dict(shifts or BIKE_TYPE_SHIFT)
        sp = inputs["speed"]
        self.mean_mph = [sp[c][1] if c in sp and sp[c][4] == "count" else None for c in B["cnn"]]
        self.v85 = [sp[c][0] if c in sp and sp[c][4] == "count" else None for c in B["cnn"]]
        self.speed_ratio = speed_ratio(B, self.mean_mph)
        self.cls_volume = class_volumes(B, open_vol, self.walk_role)
        self.cls_per_lane = class_per_lane(B, open_vol, self.walk_role, self.traffic_lanes)
        self.cls_lane_q = class_per_lane_quantiles(B, open_vol, self.walk_role, self.traffic_lanes)
        self._q = None   # expected_share(): the quantile of its class's per-lane volumes an uncounted block reads
        self.signal = set(inputs["signal_nodes"])
        self.stopped = {(i, p) for i, p in inputs["stopped_approaches"]}
        self.outbound = {(i, p) for i, p in inputs.get("outbound_only", ())}
        self.at = collections.defaultdict(list)
        for i in range(self.n):
            self.at[B["a"][i]].append(i)
            self.at[B["b"][i]].append(i)

    # ---- changed blocks (the Street Roles Map's roles) ----
    factor = None   # per-block traffic factor from with_changes(); None: today's traffic
    vol0 = None
    base = None   # on a changed network (with_changes()), today's network

    def vol_factor(self, i):
        """Block i's traffic factor (1.0 on today's network), for the volumes a block with no figure of its own takes."""
        return 1.0 if self.factor is None else self.factor[i]

    tod_factor = None     # the factor when it is a time of day's (with_changes(tod=True))
    speed_factor = None   # per-block speed factor from with_changes(); None: today's speeds

    def spd_factor(self, i):
        """Block i's speed factor (1.0 on today's network): multiplies its average and 85th percentile speeds, counted
        or from the limit (speed_kmh()). Used for a time of day."""
        return 1.0 if self.speed_factor is None else self.speed_factor[i]

    def with_changes(self, factor=None, separated=(), slow_on=(), slow_off=(), slow_cut_mph=0.0, speed_factor=None, tod=False):
        """A copy of this network with blocks changed, scored on today's scale. factor[i] multiplies block i's peak
        traffic, its own figure or, where it has none, its class's median (mot()). separated: blocks given a separated lane (flex posts) in every direction they carry traffic,
        a Class I path kept. slow_on: blocks made a Slow Street, their measured mean and 85th percentile speeds cut by
        slow_cut_mph (an uncounted one already takes SLOW_MPH as its limit, speed_kmh()). slow_off: blocks no longer a
        Slow Street, their counted speeds raised by slow_cut_mph. speed_factor[i] multiplies block i's speeds, counted or from the
        limit (spd_factor(); lib/traffic_periods.py's time-of-day factors). tod True marks factor as a time of day's, which
        leaves daily traffic alone. Everything fitted or read over the whole city stays today's: the class volume
        medians, the speed ratios, the sidewalk medians and the bike type shifts, as the shifts do, so a
        change is scored against today's scale. Used by tools/street-roles/street-roles.py comfort."""
        import copy
        if self.factor is not None:
            raise ValueError("with_changes() applies to today's network, not to a changed one")
        new = copy.copy(self)
        B = self.B
        new.factor = [1.0] * self.n if factor is None else [float(x) for x in factor]
        new.speed_factor = None if speed_factor is None else [float(x) for x in speed_factor]
        new.tod_factor = new.factor if tod else None
        new.vol = {i: v * new.factor[i] for i, v in self.vol.items()}
        new.vol0 = self.vol   # today's volumes
        new.base = self.base if self.base is not None else self   # today's network
        bw = dict(self.bikeways)

        def rec(i):
            r = dict(bw.get(B["cnn"][i]) or {})
            r["m"] = dict(r.get("m") or {})
            bw[B["cnn"][i]] = r
            return r

        def span_mi(i):   # direction-miles: a one-way block carries traffic one way
            return B["ft"][i] / 5280.0 * (1 if self.one_way(i) else 2)
        for i in separated:
            # a divided street can hold both carriageways' miles on one of them (facilities() pools the pair), so
            # the posts cover the pair's span, and never fewer miles than the block already has
            r = rec(i)
            j = self.pairs.get(i)
            span = span_mi(i) + (span_mi(j) if j is not None else 0.0)
            r["m"] = {k: v for k, v in r["m"].items() if k in ("1", "4")}
            r["m"]["4"] = max(r["m"].get("4", 0.0), span)
        for i in slow_off:
            rec(i).pop("s", None)
        cut = set(slow_on)
        for i in cut:
            rec(i)["s"] = span_mi(i)
        new.bikeways = bw
        off = set(slow_off)
        # a new Slow Street's counted speeds drop by the cut; one that stops being a Slow Street gets it back
        lower = lambda v, i: v if v is None else max(0.0, v - slow_cut_mph) if i in cut else \
            v + slow_cut_mph if i in off else v   # noqa: E731
        new.mean_mph = [lower(v, i) for i, v in enumerate(self.mean_mph)]
        return new

    # ---- block inputs ----
    def one_way(self, i):
        return (i, self.B["a"][i]) in self.outbound or (i, self.B["b"][i]) in self.outbound

    def car_free_path(self, i):
        """Block i is closed to every vehicle (car-free.json with no vph): scored as a path (CAR-FREE PATHS)."""
        return i in self.car_free and self.car_free[i][0] == 0

    def speed_kmh(self, i):
        """Measured mean, else the posted limit (SLOW_MPH on a Slow Street) times the counted blocks' ratio. A car-free
        path: CAR_FREE_MPH times the residential ratio, at every time of day (CAR-FREE PATHS)."""
        if self.car_free_path(i):
            return CAR_FREE_MPH * self.speed_ratio["res"] * KMH_PER_MPH
        m = self.mean_mph[i]
        if m is None:
            limit = min(self.B["mph"][i], SLOW_MPH) if self.slow(i) else self.B["mph"][i]
            m = limit * self.speed_ratio[road_kind(self.B, i)]
        return m * self.spd_factor(i) * KMH_PER_MPH

    def road_lanes(self, i):
        """Drive lanes on the road, both carriageways of a divided street; 0 on a car-free path (CAR-FREE PATHS)."""
        if self.car_free_path(i):
            return 0
        j = self.pairs.get(i)
        return self.B["lanes"][i] + (self.B["lanes"][j] if j is not None else 0)

    def traffic_lanes(self, i):
        """road_lanes() as SFMTA's lane layer counts them, for estimating traffic where a block has no figure: the
        per-lane medians are taken over that layer's counts, so correcting a block's lanes (load_lanes()) moves
        neither its estimated traffic nor any other block's."""
        if self.car_free_path(i):
            return 0
        return sum(self.layer_lanes.get(k, self.B["lanes"][k]) for k in (i, self.pairs.get(i)) if k is not None)

    def mot(self, i):
        """Two-way peak vehicles an hour: the block's figure, else the median per lane over blocks of its centerline
        class with a figure, times the road's lanes (class_per_lane()). A whole-road class median gave a two-lane collector 1,030 an hour where the
        class's two-lane blocks run about 700, and a two-lane arterial 1,533 for about 755 (held data, 2026-12-01);
        on two-lane residential blocks, most of those with no figure, the two agree (160 and 170). A road with no
        lanes recorded keeps the whole-road class median (class_volumes())."""
        if self.walk_role[i]:
            return 0.0
        v = self.vol.get(i)
        if v is not None:
            return float(v)
        cls, lanes = self.B["cls"][i], self.traffic_lanes(i)
        if lanes and cls in self.cls_per_lane:
            per = self.cls_per_lane[cls] if self._q is None else self.cls_lane_q[cls][self._q]
            return per * lanes * self.vol_factor(i)
        return self.cls_volume.get(cls, 0.0) * self.vol_factor(i)

    def _pooled(self, i):
        """(row miles by code, Slow Street miles, span in direction-miles) over the block and, on a divided street,
        its other carriageway."""
        B = self.B
        codes = collections.Counter()
        slow = span = 0.0
        for k in [i] + ([self.pairs[i]] if i in self.pairs else []):
            rec = self.bikeways.get(B["cnn"][k], {})
            codes.update(rec.get("m") or {})
            slow += rec.get("s", 0.0)
            span += B["ft"][k] / 5280.0 * (1 if self.one_way(k) else 2)
        return dict(codes), slow, span

    def facilities(self, i):
        """[(fraction of directions, facility "rigid", "flex", "lane" or None)]. A car-free path rides as a Class I
        path whether or not the bikeway data lists one (CAR-FREE PATHS)."""
        if self.car_free_path(i):
            return [(1.0, "rigid")]
        codes, _, span = self._pooled(i)
        return directions(codes, span, True)

    def slow(self, i):
        """A Slow Street designation covers the block end to end (within SNAP, as directions() reads row miles)."""
        _, s, span = self._pooled(i)
        return span > 0 and s / span >= 1 - SNAP

    def arterial(self, i):
        return self.B["cls"][i] in ARTERIAL_CLS

    def bike_types(self, i):
        """[(fraction of directions, facility, type)] for a ridden block."""
        art, slow = self.arterial(i), self.slow(i)
        return [(w, f, bike_type(f, art, slow)) for w, f in self.facilities(i)]

    def bike_parts(self, i):
        """[(fraction, type, utility, utility riding in traffic if the block is a Slow Street else None)]."""
        mot, spd = self.mot(i), self.speed_kmh(i)
        lane = 1 if self.road_lanes(i) >= 4 else 0
        slow = self.slow(i)
        if self.car_free_path(i):   # every car-free block rides at CAR_FREE_BIKE_SHARE (CAR-FREE PATHS)
            return [(1.0, "rigid", self.car_free_utility(), None)]
        out = []
        for w, f, t in self.bike_types(i):
            u = bike_segment_utility(mot, spd, f, lane, self.d)
            if t == "shared" and self.simple:
                u = self.shared_utility(i)
            elif t in PAINT_TYPES and self.simple:   # PAINT NEVER LOWERS A BLOCK: floored at the shared curve
                u = self.type_utility(t, painted_share(t, u, self.shared_drive_utility(i), self.level, self.shifts))
            u_slow = bike_segment_utility(mot, spd, None, lane, self.d) if slow and f is not None else None
            out.append((w, t, u, u_slow))
        return out

    def bike_block_share(self, i):
        """Block i's biking share on this network as the map draws it: its direction parts' shares weighted by their
        fractions (no expected_share() spread over volumes)."""
        return sum(w * direction_share(t, u, us, self.level, self.shifts) for w, t, u, us in self.bike_parts(i))

    def shared_share(self, i):
        """A shared-lane direction's share: the shared curve (SHARED_A, SHARED_B) on Jensen's utility for riding in
        the drive lane at the block's traffic and speed on this network (docstring, SIMPLIFIED CORNERS AND SHARED
        STREETS). It runs smoothly with volume and speed: no step at any traffic line."""
        return shared_curve(self.shared_drive_utility(i))

    def shared_drive_utility(self, i):
        """Jensen's utility for riding in the drive lane at block i's traffic and speed, the shared curve's input."""
        return bike_segment_utility(self.mot(i), self.speed_kmh(i), None, 0, self.d)

    def type_utility(self, btype, s):
        """The utility that, with btype's shift on BIKE_SLOPE, gives share s (the inverse of bike_type_share())."""
        s = min(max(s, 1e-6), 1 - 1e-6)
        return (math.log(s / (1 - s)) - BIKE_ALPHA["ls"] - self.shifts[btype]) / BIKE_SLOPE

    def shared_utility(self, i):
        """The utility that, with the shared type's shift, gives shared_share(): so every caller of bike_parts() and
        direction_share() reads the table's share."""
        return self.type_utility("shared", self.shared_share(i))

    def car_free_utility(self):
        """The utility that, with the rigid type's shift, gives CAR_FREE_BIKE_SHARE, as shared_utility() does."""
        s = CAR_FREE_BIKE_SHARE
        return (math.log(s / (1 - s)) - BIKE_ALPHA["ls"] - self.shifts["rigid"]) / BIKE_SLOPE

    def ped_inputs(self, i):
        """The block's own Jensen pedestrian inputs (walk_inputs()); {} for a stairway or path, or with no walk data."""
        if self.walk_data is None or self.walk_role[i]:
            return {}
        j = self.pairs.get(i)
        pair = self.walk_data.get(self.B["cnn"][j]) if j is not None else None
        return walk_inputs(self.walk_data.get(self.B["cnn"][i]), self.B["ft"][i], j is not None, self.occupancy,
                           pair, self.sw_class.get(self.B["cls"][i]))

    # ---- block scores ----
    def uncounted(self, i):
        """Block i has no traffic figure of its own and takes its class's per-lane volumes (mot())."""
        return (not self.walk_role[i] and self.vol.get(i) is None and bool(self.road_lanes(i))
                and self.B["cls"][i] in self.cls_lane_q)

    def expected_share(self, fn, blocks):
        """fn() averaged over VOLUME_QUANTILES quantiles of the class per-lane volumes, read at the same quantile on
        every uncounted block in `blocks` (a street's blocks carry like traffic), or fn() once when none is uncounted.
        Its share is the expected share over the counted blocks' spread, not the share at the class median (Bryan,
        2026-12-04, "Let's do the cheap fix"). FUTURE WORK, not built: a block-level volume model from street layout
        (connectivity, through routes, land use), checked against Telraam's counters and SFMTA's counts, after a
        prior-work search for such models."""
        if self._q is not None or not any(self.uncounted(k) for k in blocks):
            return fn()
        tot = 0.0
        try:
            for q in range(VOLUME_QUANTILES):
                self._q = q
                v = fn()
                if v is None:
                    return None
                tot += v
        finally:
            self._q = None
        return tot / VOLUME_QUANTILES

    def score(self, i, mode):
        """Share comfortable on block index i for "walk" or "bike" (None: bikes don't ride it). An uncounted block
        takes the mean of its shares over its class's measured volumes (expected_share())."""
        return self.expected_share(lambda: self._score(i, mode), (i,))

    def _score(self, i, mode):
        if self.walk_role[i]:
            return None if mode == "bike" else ped_segment(0.0, 0.0, None, 0, self.d, self.level)
        if mode == "walk" and self.car_free_path(i):   # walking a car-free path is walking a path (CAR-FREE PATHS)
            return ped_segment(0.0, 0.0, None, 0, self.d, self.level)
        mot, spd = self.mot(i), self.speed_kmh(i)
        lane = 1 if self.road_lanes(i) >= 4 else 0
        if mode == "bike":
            return self.bike_block_share(i)
        inp = self.ped_inputs(i)
        return sum(w * ped_segment(mot, spd, JENSEN_FACILITY[f], lane, self.d, self.level, inp)
                   for w, f in self.facilities(i))

    def block(self, cnn):
        """{"walk": share, "bike": share or None} for one block: the call the trip layer makes."""
        i = self.ix[cnn]
        return {"walk": self.score(i, "walk"), "bike": self.score(i, "bike")}

    def blocks(self):
        return {c: self.block(c) for c in self.B["cnn"]}

def sidewalk_class_medians(B, walk_data, walk_role):
    """{centerline class: median sidewalk width (m, held within SB_RANGE_M) over the street blocks with one}, the
    width a block with no figure takes: 1.8 m would sit below nearly every measured SF sidewalk (5th percentile
    7 ft), so a missing width would read as a narrow one."""
    by = collections.defaultdict(list)
    for i, c in enumerate(B["cnn"]):
        r = walk_data.get(c)
        if r and r.get("sw_ft") and not walk_role[i]:
            by[B["cls"][i]].append(min(max(r["sw_ft"] * M_PER_FT, SB_RANGE_M[0]), SB_RANGE_M[1]))
    out = {}
    for k, v in by.items():
        v = sorted(v)
        out[k] = (v[(len(v) - 1) // 2] + v[len(v) // 2]) / 2.0
    return out


def class_volumes(B, volumes, walk_role):
    """{centerline class: median two-way peak vehicles an hour over the ridden blocks with a figure}, for the blocks
    the traffic layer has no figure for."""
    by = collections.defaultdict(list)
    for i, v in volumes.items():
        if not walk_role[i]:
            by[B["cls"][i]].append(v)
    out = {}
    for c, v in by.items():
        v = sorted(v)
        out[c] = (v[(len(v) - 1) // 2] + v[len(v) // 2]) / 2.0
    return out


def class_per_lane(B, volumes, walk_role, road_lanes):
    """{centerline class: median two-way peak vehicles an hour per lane of road over the ridden blocks with a figure
    and a lane count}, a divided street's lanes and volume both counted over the pair (road_lanes())."""
    by = collections.defaultdict(list)
    for i, v in volumes.items():
        if not walk_role[i] and road_lanes(i):
            by[B["cls"][i]].append(v / road_lanes(i))
    out = {}
    for c, v in by.items():
        v = sorted(v)
        out[c] = (v[(len(v) - 1) // 2] + v[len(v) // 2]) / 2.0
    return out


def class_per_lane_quantiles(B, volumes, walk_role, road_lanes, n=None):
    """{centerline class: [the per-lane volume at quantile (k + 0.5) / n for k in 0..n-1]} over the same blocks
    class_per_lane() takes its medians from: the measured spread an uncounted block of that class is averaged over
    (ComfortNetwork.expected_share())."""
    n = n or VOLUME_QUANTILES
    by = collections.defaultdict(list)
    for i, v in volumes.items():
        if not walk_role[i] and road_lanes(i):
            by[B["cls"][i]].append(v / road_lanes(i))
    out = {}
    for c, v in by.items():
        v = sorted(v)
        out[c] = [v[min(len(v) - 1, int((k + 0.5) / n * len(v)))] for k in range(n)]
    return out


def road_kind(B, i):
    return "res" if B["cls"][i] == 5 else "main"


def speed_ratio(B, mean_mph):
    """{road kind: median of measured mean speed over posted limit} over SFMTA's counted blocks."""
    r = collections.defaultdict(list)
    for i, m in enumerate(mean_mph):
        if m is not None and B["mph"][i]:
            r[road_kind(B, i)].append(m / B["mph"][i])
    out = {}
    for k in ("res", "main"):
        v = sorted(r[k] or [x for xs in r.values() for x in xs])
        out[k] = (v[(len(v) - 1) // 2] + v[len(v) // 2]) / 2.0 if v else 1.0   # nothing counted: the limit
    return out


divided_pairs = CALM.divided_pairs   # {block index: other carriageway's index} from the layer's divided_with


def load_walk_data(path=WALK_INPUTS):
    """{cnn: {"sw_ft", "sw_side", "spaces", "trees", "median_trees"}} from tools/travel/walk-inputs.py's columns."""
    W = json.load(open(path, encoding="utf-8"))
    cols = ("sw_ft", "sw_side", "spaces", "trees", "median_trees")
    return {c: dict(zip(cols, vals)) for c, *vals in zip(W["cnn"], *(W[k] for k in cols))}


def load_car_free(B, path=CAR_FREE, counted=None):
    """{block index: (two-way peak vehicles an hour, source)} for the blocks car-free.json lists: its vph (Market
    Street's buses, taxis and commercial vehicles), else 0, no cars at all. counted: {cnn: year} of the traffic
    layer's measured counts; a count taken in or after a row's ban_year keeps its block's figure, since an estimate
    never replaces a count of the same street since the ban (Market St, Taylor to 7th: Telraam's 105 in 2026)."""
    with open(path, encoding="utf-8") as fh:
        rows = json.load(fh)["blocks"]
    ix = {c: i for i, c in enumerate(B["cnn"])}
    missing = sorted(r["cnn"] for r in rows if r["cnn"] not in ix)
    if missing:
        raise ValueError("car-free.json names CNNs streets.json doesn't hold: %s" % missing)
    counted = counted or {}
    return {ix[r["cnn"]]: (float(r.get("vph", 0)), r.get("vph_source") or "Closed to private cars: " + r["why"])
            for r in rows
            if not (r.get("vph") and r.get("ban_year") and counted.get(r["cnn"], 0) >= r["ban_year"])}


def load_one_way_lanes(B, path=ONE_WAY_LANES):
    """Set each listed block's lanes to its lanes a direction where streets.json doubled them (a streets.json built
    before one-way-lanes.json existed; one built since already has them). Returns the block indexes changed."""
    with open(path, encoding="utf-8") as fh:
        rows = json.load(fh)["blocks"]
    ix = {c: i for i, c in enumerate(B["cnn"])}
    changed = []
    for r in rows:
        i = ix.get(r["cnn"])
        if i is None:
            raise ValueError("one-way-lanes.json names a CNN streets.json doesn't hold: %s" % r["cnn"])
        if B["lanes"][i] == 2 * B["dir"][i] and B["dir"][i] == r["lanes_op"]:
            B["lanes"][i] = B["dir"][i]
            changed.append(i)
    return changed


@functools.lru_cache(maxsize=None)
def uneven_lanes(path=UNEVEN_LANES):
    """{cnn: row} of uneven-lanes.json's blocks, the ones SFMTA and OpenStreetMap agree on."""
    with open(path, encoding="utf-8") as fh:
        return {r["cnn"]: r for r in json.load(fh)["blocks"]}


def load_uneven_lanes(B, path=UNEVEN_LANES):
    """Set the lanes of the two-way blocks uneven-lanes.json lists, which streets.json counts as twice the busier
    direction: 4 lanes for 3 one way and 1 the other, not 6. The one place the walking score, the bike score and the
    Comfort Map's block panel get the corrected count. Returns {block index: the lanes streets.json had}."""
    ix = {c: i for i, c in enumerate(B["cnn"])}
    was = {}
    for r in uneven_lanes(path).values():
        i = ix.get(r["cnn"])
        if i is None:
            raise ValueError("uneven-lanes.json names a CNN streets.json doesn't hold: %s" % r["cnn"])
        if B["dir"][i] != r["lanes_op"] or B["lanes"][i] != 2 * r["lanes_op"]:
            raise ValueError("uneven-lanes.json: %s no longer has twice %d lanes in streets.json (rerun "
                             "tools/street-roles/uneven-lanes.py)" % (r["cnn"], r["lanes_op"]))
        was[i] = B["lanes"][i]
        B["lanes"][i], B["dir"][i] = r["lanes"], r.get("busier", r["lanes_op"])
    return was


@functools.lru_cache(maxsize=None)
def one_lane_blocks(path=ONE_LANE_BLOCKS):
    """{cnn: row} of one-lane-blocks.json's blocks, the ones with more than the one lane streets.json gives them."""
    with open(path, encoding="utf-8") as fh:
        return {r["cnn"]: r for r in json.load(fh)["blocks"]}


def load_one_lane_blocks(B, path=ONE_LANE_BLOCKS):
    """Set the lanes of the one-way and divided blocks one-lane-blocks.json lists. streets.json has one lane on each, most
    of them because SFMTA's layer has no count. Returns {block index: the lanes streets.json had}."""
    ix = {c: i for i, c in enumerate(B["cnn"])}
    was = {}
    for r in one_lane_blocks(path).values():
        i = ix.get(r["cnn"])
        if i is None:
            raise ValueError("one-lane-blocks.json names a CNN streets.json doesn't hold: %s" % r["cnn"])
        if B["dir"][i] != 1 or B["lanes"][i] != 1:
            raise ValueError("one-lane-blocks.json: %s no longer has one lane in streets.json (rerun "
                             "tools/street-roles/one-lane-blocks.py)" % r["cnn"])
        was[i] = 1
        B["lanes"][i] = B["dir"][i] = r["lanes"]
    return was


@functools.lru_cache(maxsize=None)
def speed_gaps(path=STREET_GAPS):
    """{cnn: (limit, source)} of street-gaps.json."""
    with open(path, encoding="utf-8") as fh:
        return {c: tuple(v) for c, v in json.load(fh)["mph"].items()}


def load_speed_gaps(B, path=STREET_GAPS):
    """Set the limits street-gaps.json lists, for blocks with no row in SFMTA's speed limits, which streets.json has at
    25 mph. Returns the block indexes changed."""
    rows = speed_gaps(path)
    ix = {c: i for i, c in enumerate(B["cnn"])}
    gone = sorted(set(rows) - set(ix))
    if gone:
        raise ValueError("street-gaps.json names CNNs streets.json doesn't hold: %s" % gone[:5])
    changed = [ix[c] for c, (mph, _source) in rows.items() if B["mph"][ix[c]] != mph]
    for c, (mph, _source) in rows.items():
        B["mph"][ix[c]] = mph
    return changed


def load_lanes(B):
    """Every correction to streets.json's lanes, in the one place the walking grades, the bike score and the block panel
    get them. Returns {block index: the lanes streets.json had}, for traffic_lanes()."""
    load_one_way_lanes(B)
    return {**load_uneven_lanes(B), **load_one_lane_blocks(B)}


def period_factors_path(period):
    """tools/travel/comfort-map.py's factors file for a period: PERIOD_FACTORS for the default, else beside it."""
    import traffic_periods
    if period == traffic_periods.DEFAULT:
        return PERIOD_FACTORS
    return os.path.join(os.path.dirname(PERIOD_FACTORS), "factors-%s.json" % period)


def period_factors(B, period, path=None):
    """([traffic factor], [speed factor]) per block for a time of day, from tools/travel/comfort-map.py's file."""
    path = path or period_factors_path(period)
    with open(path, encoding="utf-8") as fh:
        d = json.load(fh)
    if d["period"] != period:
        raise ValueError("%s holds period %r, not %r (rerun tools/travel/comfort-map.py)" % (path, d["period"], period))
    if d["cnn"] != B["cnn"]:
        raise ValueError("%s lists other blocks than streets.json (rerun tools/travel/comfort-map.py)" % path)
    return d["f"], d["g"]


def node_xy(streets):
    """Each corner's (lon, lat) from streets.json's block lines (sfMap encodeRuns, 1e-5 degrees, offsets running
    across runs), as residents-travel.py's node_xy(); None for a corner no block reaches."""
    B, L = streets["blocks"], streets["lines"]
    pts = [None] * streets["nodes"]
    d, k, cx, cy = L["d"], 0, 0, 0
    for i, n in enumerate(L["n"]):
        run = []
        for _ in range(n):
            cx += d[k]
            cy += d[k + 1]
            k += 2
            run.append((cx / 1e5, cy / 1e5))
        for node, pt in ((B["a"][i], run[0]), (B["b"][i], run[-1])):
            if pts[node] is None:
                pts[node] = pt
    return pts


def load(level="ls", defaults=None, shifts=None, walk_data=True, occupancy=OCCUPANCY, nofig_vol="class",
         simple=True, period=None):
    """A ComfortNetwork over the held SF inputs, with volumes read as outcomes.py reads them. walk_data False scores
    walking on DEFAULTS alone (the score before the per-block walking inputs). period: a lib/traffic_periods.py period id ("am"): the network at that time of day,
    with_changes(tod=True) on the factors tools/travel/comfort-map.py wrote for it, the network its map shows; None,
    the peak hour."""
    spec = importlib.util.spec_from_file_location(
        "crash_profiles", os.path.join(ROOT, "analysis", "crash-profiles", "crash-profiles.py"))
    CP = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(CP)
    streets = json.load(open(STREETS, encoding="utf-8"))
    inputs = json.load(open(INPUTS, encoding="utf-8"))
    lay = json.load(open(TRAFFIC, encoding="utf-8"))
    # keyed as segments.json's key, some with a ".0" suffix (crash-profiles.py separated_today() strips it too)
    bikeways = {(str(c)[:-2] if str(c).endswith(".0") else str(c)): v
                for c, v in json.load(open(BIKEWAYS, encoding="utf-8"))["blocks"].items()}
    k = float(lay["k"])
    layer = {}
    for r in lay["blocks"]:
        if r.get("peak") is not None:
            layer[r["cnn"]] = r["peak"]
        elif r.get("daily"):
            layer[r["cnn"]] = r["daily"] * k
    B = streets["blocks"]
    layer_lanes = load_lanes(B)
    load_speed_gaps(B)
    vol = CALM.crossing_volumes(B, CP.traffic_tests(), layer)
    ix = {c: i for i, c in enumerate(B["cnn"])}
    res_peak = {ix[r["cnn"]]: float(r["res_peak"]) for r in lay["blocks"]
                if r.get("res_peak") is not None and r["cnn"] in ix}
    pairs = divided_pairs(B, lay["blocks"])
    counted = {r["cnn"]: int(r.get("year") or 0) for r in lay["blocks"] if r.get("kind") == "measured"}
    walk_role = [streets["roles"][r] == "walk" for r in B["role"]]
    wd = load_walk_data() if walk_data else None
    net = ComfortNetwork(B, inputs, vol, bikeways, pairs, walk_role, defaults, level, shifts, wd, occupancy,
                         res_peak, nofig_vol, simple, load_car_free(B, counted=counted),
                         layer_lanes)
    net.node_pts = node_xy(streets)   # the corners' points, for the signal score's local 65+ share
    if period is None:
        return net
    f, g = period_factors(B, period)
    return net.with_changes(factor=f, speed_factor=g, tod=True)
