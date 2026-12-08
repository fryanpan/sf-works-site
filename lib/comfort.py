"""The comfort score: each block's share of people who would be comfortable walking or biking it, each
uncontrolled crossing's share, and each walking or biking crossing at a signal (lib/signal_comfort.py). Standard
library only.

Bryan's ruling (docs/decisions/street-safety.md in sf-works, 2026-11-29): the calm metric is a continuous comfort
score, the share of people comfortable, counted over trips. This module is the block and crossing layer. The trip
layer (best route within the detour cap, scored by its worst block or crossing) is built elsewhere and calls:

    import comfort
    net = comfort.load()                      # reads the held SF inputs (paths below)
    net.block("10546000")                     # {"walk": 0.71, "bike": 0.62}: share comfortable, None if not ridden
    net.blocks()                              # {cnn: {"walk": ..., "bike": ...}} for every block
    net.crossing("walk", j, p, group)         # one crossing of street group `group` at corner p, arriving on block j
    net.left_turn(j, p, k, legs)              # a bike left from block j onto block k at corner p (lib/bike_turns.py)

THE MODEL. Jensen's Danish satisfaction models, fitted with cumulative logit regression to 7,596 bicyclist and 7,724
pedestrian video ratings by 407 randomly selected Danes (segments), and to ratings of 158 crossings (crossings):
  Segments:  S. U. Jensen, "Pedestrian and Bicycle Level of Service on Roadway Segments", TRR 2031 (2007), Table 4
             (pedestrian) and Table 5 (bicycle).
             https://trafitec.dk/wp-content/uploads/2023/11/68-Pedestrian-and-Bicyclist-Level-of-Service-on-Roadway-Segments.pdf
             [primary — read 2026-11-29]
  Crossings: S. U. Jensen, "Pedestrian and Bicycle Level of Service at Intersections, Roundabouts and other
             Crossings" (submitted 2012), Figure 2 (pedestrian) and Figure 3 (bicycle), the non-signalized
             intersection models.
             https://trafitec.dk/wp-content/uploads/2023/07/158-Pedestrian-and-Bicycle-Level-of-Service-at-Intersections-Roundabouts-and-other-Crossings.pdf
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
is P = logistic(alpha_ls + U + BIKE_TYPE_SHIFT[type]), with U Jensen's utility on the block's own volume, speed and
lanes, and the shift the value (to 0.01) that makes the type's length-weighted mean over SF's ridden blocks equal
EMC's share (analysis/crash-profiles/comfort-check.py --fit). The shifts are fixed constants, not refit per run, so a
fix that changes a street's traffic or facility is scored on today's scale.
One shift for every type, BIKE_CUTOFF_SHIFT, is the comparison the check prints. It reproduces the three pictures it
was fitted to (flex posts, rigid barrier, busy-street paint) but misses the other three by 11 to 33 points (a painted
lane 42%, sharing the lane 11%, a Slow Street 22%), because Jensen's gap between a track and a painted lane is about
twice the gap in EMC's answers.
Not calibrated, for want of SF ratings: walking (EMC asked about biking facilities only) and the crossing models.
Walking across a signal and biking straight through one are scored by lib/signal_comfort.py, which explains its own
models and sources.

WALKING ACROSS A STOPPED STREET. Bryan answered "Find a model first" on 2026-12-01 (review item "All-way stops: how
should walking be scored?"); the search is research/notes/street-safety-2026-11/2026-12-02-all-way-stop-walking-
model.mdx in sf-works. A walking crossing of a street whose approaches here face a stop sign (an all-way stop, or the
stopped side street at a two-way stop) is scored with the FHWA Pedestrian Intersection Safety Index: Carter, Hunter,
Zegeer, Stewart and Huang, FHWA-HRT-06-125 (2006), Chapter 6, Tables 21 and 22
(https://www.fhwa.dot.gov/publications/research/safety/pedbike/06125/chapter6.cfm) [primary — read 2026-12-01 in the
note]. It is a regression (R² 0.83) on mean 1-to-6 comfort ratings of filmed US crosswalks:
    ISI = 2.372 - 1.867 SIGNAL - 1.807 STOP + 0.335 THRULNS + 0.018 SPEED + 0.006 (MAINADT x SIGNAL) + 0.238 COMM
with STOP = 1 and SIGNAL = 0 here (volume enters only at signals, so it plays no part at a stop). THRULNS is the
crossed street's lanes, both directions, on its widest arm at the corner (a divided street's carriageways added,
crossed()); SPEED its 85th percentile mph, SFMTA's count where it has one (calm-inputs.json speed, v85), else the
posted limit (a Slow Street's taken as SLOW_MPH), averaged over the crossed blocks; COMM, the commercial land use
flag, is ISI_COMM = 0 everywhere, since land use is not in the held data, which leaves a commercial corner up to 0.24
rating points too comfortable. OUR CONVERSION [inference — mine]: the ISI is a mean rating, not a share, so it is
read as the mean rating on Jensen's six-level crossing scale. isi_share() finds the Jensen crossing utility whose
mean rating (nominal() on XPED_ALPHA) equals the ISI and returns Jensen's comfortable share at that utility, borrowing
his spread of individual ratings around a mean. Both scales run 1 (very comfortable or satisfied) to 6, but the ISI
raters were mostly professionals and Jensen's were the Danish public, so that the two line up is our assumption.
Driver compliance (rolling stops) is not modelled: no study found links it to a pedestrian's rated comfort.
analysis/crash-profiles/stop-crossing-check.py compares the result with the CPBS 2024 Pedestrian LTS stop-sign rows.
A group whose approaches all leave the corner (a one-way street's outbound leg) has no stopped traffic to score and
keeps share None, so the trip layer reads it with the rest of its street. Biking across a stopped street is not
scored yet (share None, counted as comfortable by the trip layer).

SIMPLIFIED CORNERS AND SHARED STREETS. load() turns these on (simple=True); ComfortNetwork(simple=False), the
default for a network built by hand, keeps the per-crossing models alone. Bryan, 2026-12-04, on the audit of places
where the model sorts a continuous input into categories: "#2 sounds good do that", "#3 Let's do the cheap fix",
"#4 sounds good" (docs/decisions/street-safety.md in sf-works, "Comfort scores go continuous"). So no score steps at a
traffic line: every crossing and shared street is scored on its own traffic and speed on the network's own hour (on a
time-of-day network, the period's).
  Corners (crossing()): walking across a signal keeps its per-crossing HCM share, which moves with traffic, speed and
  width (Bryan's ruling on walking signal stress, 2026-12-02), and biking through a signal takes its own HCM bicycle
  share (lib/signal_comfort.py). A crossing with no control (the unstopped street at a two-way stop included), walking
  across a stopped side street and biking across an all-way stop take Jensen 2012's share for that crossing
  (jensen_share()): the crossed street's traffic, and when walking its marking (MARKED CROSSWALKS), when biking its
  limit and the width of the road arrived on. The FHWA Ped ISI conversion alone puts walking across a stopped street
  near 95%, above nearly every uncontrolled corner, while the ISI weights a stop sign almost as a signal (-1.807
  against -1.867), so a stop sign takes the same traffic's uncontrolled share rather than more. Walking across an
  all-way stop scores like a signal on the same street, and never below the same crossing with no stop sign: the
  higher of lib/signal_comfort.py's HCM share on the crossed street's lanes, traffic, speed and width, with no signal
  wait and no seniors' walk-time term (its docstring, 6), and the crossing's own Jensen 2012 share, marking
  included. Every source that rates stop signs puts them at or above an uncontrolled crossing. Bryan, 2026-12-04 (docs/decisions/street-safety.md in sf-works): "Remove my penalty -- the logic
  doesn't make sense and it's unnecessary extra logic to explain. Keep it simple", then "Stop signs should be closer
  to controlled crossings." Biking across a stopped side street stays unscored (share None, counted as
  comfortable by the trip layer: the rider has the right of way). Control is the per-crossing model's own
  (crossing_model(), so the BIG_LANES gate holds). Left turns keep the per-crossing models (lib/bike_turns.py calls
  crossing_model()).
  Shared streets (shared_share()): one smooth curve on Jensen's utility for riding in the drive lane, from 42% on quiet
  streets (UC Davis's ratings reweighted to SF adults, QUIET_ANCHOR) falling with traffic and speed toward and past EMC's 24% (SHARED_A, SHARED_B). Separated lanes, paint and
  Slow Streets keep Jensen's ranking within their EMC level.
  Uncounted blocks (expected_share()): a block with no traffic figure, and a crossed street with none, takes the mean
  of its shares over the measured per-lane volumes of its centerline class (VOLUME_QUANTILES quantiles), not its share
  at the class median, so a residential street with no count reads as the average counted residential street of its
  width would. Signals keep the class median for an uncounted street (lib/signal_comfort.py class_vph()).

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
         (class_per_lane(), the rule signals use too). A block closed to private cars
         (tools/street-roles/car-free.json) takes that file's figure instead, 0 where no vehicle may use it, and
         is left out of the class medians (load_car_free()). A crossed street with no
         figure takes the same fallback, so its uncontrolled crossing is scored (crossed_volume()). Walking holds
         MOT at the bottom of Jensen's quadratic (ped_mot_floor(), our adjustment [inference — mine]), since his
         MOT^2 term would otherwise score a 6,000-an-hour arterial 99.9% comfortable.
  SPEED  Jensen's average speed: the measured mean from calm-inputs.json where SFMTA counted the block, else the
         posted limit times the median ratio of measured mean to posted limit over the counted blocks of the same
         kind (residential or main street; speed_ratio()). A Slow Street's limit is SLOW_MPH. SF has no mean speed for most blocks, and counted blocks
         run well under their limit.
  LANE   four or more drive lanes on the road: the block's lanes, plus its other carriageway's on a divided street
         (the traffic layer's divided_with). A block tools/street-roles/one-way-lanes.json lists (two-way in the
         centerlines, one way with LANES_OP lanes in OpenStreetMap) has LANES_OP lanes, not twice it
         (load_one_way_lanes()). The bike score drops it when riding in traffic (bike_segment_utility()).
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
stairway-and-path share (ped_segment() with no traffic). At a corner it is a street of its own (_street_key()), so
crossing it is crossing a path (no_cars(), share None) even where the same name runs on, open to cars, past the corner
(the Great Highway north of Lincoln Way and south of Sloat Boulevard). Every such block rides at CAR_FREE_BIKE_SHARE,
81%, the survey's car-free street (Bryan, 2026-12-06), so Sunset Dunes and JFK Promenade read alike; an off-street
Class I path on a block open to cars keeps the path model's share, held to the same 81% (bike_cap()): about 20% of
people won't bike at all, so no street, path or crossing beats a car-free street. A street with buses or other vehicles left (Market Street) keeps its road scoring.

MARKED CROSSWALKS (Bryan, 2026-12-01: "Are SFMTA's striping records available from DataSF? If so, let's use them.").
Jensen 2012's crossing model scores a crossing facility: "zebra" (+0.3957) or "roadway" (-0.3957), so marking an
uncontrolled crossing adds 0.79 logits. SFMTA publishes no citywide marked-crosswalk inventory: DataSF g9zy-srvv holds
continental crosswalks only, one row per intersection with at least one, and leaves out pre-2015 ones off the High
Injury Network. So each leg's marking comes from tools/travel/crossing-markings.py (MARKINGS): OpenStreetMap's crossing
nodes, joined to the leg they sit on, first. A leg with no OSM node, at a corner g9zy-srvv lists as continental where
no tagged leg is marked (so the row's "at least one" is still unaccounted for), reads as marked with the chance OSM's
tags give at such corners (continental_share(): 0.49 on the held data of 2026-12-01, 165 of 337 tagged uncontrolled
legs) [inference — mine: the row says one leg is marked, not which]. Any other leg stays unmarked, as before,
though 42% of the OSM-tagged uncontrolled legs elsewhere are marked, because mappers draw a marked crossing more
often than an unmarked one [inference — mine]. A crossing of several legs (a divided pair, or a whole street) takes
the mean of its legs' values, the share comfortable then being that mix of the zebra and
roadway shares, since we don't know which side of the street the walker crosses on [inference — mine]. We read OSM's
marked crossing as Jensen's zebra: a Danish zebra crossing is a striped one with pedestrian priority, and a California
driver must yield at any crosswalk, marked or not, so the marking is the difference the term carries [inference —
mine]. defaults={"crosswalk": ...} still forces one facility everywhere (the sensitivity runs).
"""
import collections
import importlib.util
import json
import math
import os

import bike_turns as TURNS
import calm as CALM
import signal_comfort as SIGNAL

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
STREETS = os.path.join(ROOT, "site", "data", "street-roles", "streets.json")
INPUTS = os.path.join(ROOT, "data", "extract", "calm-inputs", "calm-inputs.json")
TRAFFIC = os.path.join(ROOT, "data", "extract", "residential-traffic", "blocks.json")
BIKEWAYS = os.path.join(ROOT, "site", "data", "bike-history", "components.json")
WALK_INPUTS = os.path.join(ROOT, "data", "extract", "walk-inputs", "blocks.json")
MARKINGS = os.path.join(ROOT, "data", "extract", "crossing-markings", "crossing-markings.json")
CAR_FREE = os.path.join(ROOT, "tools", "street-roles", "car-free.json")
ONE_WAY_LANES = os.path.join(ROOT, "tools", "street-roles", "one-way-lanes.json")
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

# ---- Jensen 2012, crossings. Figure 2, pedestrian, non-signalized intersections, crossing main road (p. 12). ----
# [primary — read 2026-11-29]. TRA is vehicles per second on the crossed road.
XPED_ALPHA = {"vs": -1.8957, "ms": -0.2380, "ls": 0.9503, "ld": 2.0246, "md": 3.4307}
XPED_WALK = {"separate path": 1.2059, "sidewalk": 0.8540, "roadway": -2.0599}
XPED_TRA = -5.1583
XPED_CF = {"zebra": 0.3957, "roadway": -0.3957}

# ---- Jensen 2012, crossings. Figure 3, bicycle, non-signalized intersections, crossing main road (p. 15). ----
# [primary — read 2026-11-29]. TRAFFI vehicles per second on the crossed road, RW width of the roadway the rider
# arrives on excluding parking (m), SPEED the crossed road's speed limit (km/h).
# A street this big reads as stopped at a corner only at an all-way stop (ComfortNetwork.crossing()).
BIG_LANES, BIG_VPH = 3, 1000

XBIKE_ALPHA = {"vs": -0.1837, "ms": 1.5270, "ls": 2.6982, "ld": 3.8060, "md": 5.4034}
XBIKE_TRAFFI, XBIKE_RW, XBIKE_SPEED = -11.1843, -0.1532, -0.0186

# ---- FHWA Pedestrian Intersection Safety Index, FHWA-HRT-06-125, Chapter 6, Tables 21 and 22. ----
# [primary — read 2026-12-01, research/notes/street-safety-2026-11/2026-12-02-all-way-stop-walking-model.mdx in
# sf-works]. Walking across a stopped street (docstring, WALKING ACROSS A STOPPED STREET).
ISI_B = {"const": 2.372, "SIGNAL": -1.867, "STOP": -1.807, "THRULNS": 0.335, "SPEED": 0.018, "MAINADT*SIGNAL": 0.006,
         "COMM": 0.238}
ISI_COMM = 0   # commercial land use: not in the held data, so 0 everywhere (docstring)

# Inputs SF's data lacks: Jensen's base conditions (segments paper, Figure 2 caption and pp. 16-17). Not coefficients.
DEFAULTS = {
    "lane_m": 3.75,        # Figure 2: "Nearest drive lane is 3.75 m wide"
    "track_m": 2.2,        # Figure 2: "2.2 m bicycle track"
    "bike_lane_m": 1.5,    # Figure 2: "1.5 m bicycle lane on urban roads"
    "sidewalk_m": 1.8,     # pp. 16-17 comparison base: "1.8 meters wide sidewalks"
    "area": "residential",  # Figure 2: "urban residential road with sidewalks"
    "walk_area": "sidewalk concrete flags",   # SF sidewalks are concrete [inference — mine]
    "park": 0.0, "ped": 0.0, "bike_vol": 0.0, "median": 0, "tree": 0, "bus_stop": 0,  # not in the held data
    "crosswalk": "roadway",  # a leg with no marking record (docstring, MARKED CROSSWALKS) is scored unmarked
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
# Fitted 2026-12-01 by comfort-check.py --fit: each type's mean over SF's ridden blocks equals EMC's share
# (docstring, CALIBRATED TO SF). Refit when riding in traffic dropped the four-lane term (bike_segment_utility()).
BIKE_TYPE_SHIFT = {"flex": -3.22, "rigid": -2.82, "paint": -2.94, "paint_busy": -3.37, "slow": -1.86, "shared": -2.12}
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
# crossing or left turn (bike_cap()): about 20% of people won't bike at all, so no street or crossing beats a car-free
# street (Bryan, 2026-12-06: "Nothing should be in the 80% plus range ... 20% of people don't want to bike at all").
CAR_FREE_BIKE_SHARE = 0.81


def bike_cap(s):
    """A biking share held to CAR_FREE_BIKE_SHARE: no street, path or crossing is more comfortable to ride than a
    car-free street, because about one in five people won't bike at all. None stays None."""
    return s if s is None else min(s, CAR_FREE_BIKE_SHARE)


def cap_bike_shares(out):
    """A biking crossing or left turn's dict with its share, and every figure riding along as *_share, under
    bike_cap(), so the panel's rows agree with the score."""
    return {k: bike_cap(v) if (k == "share" or k.endswith("_share")) and isinstance(v, (int, float)) else v
            for k, v in out.items()}

# SIMPLIFIED CORNERS AND SHARED STREETS (docstring). Fitted by analysis/crash-profiles/corner-levels.py on today's
# network (peak hour, no time-of-day factors) and held fixed, so a changed street is scored on today's scale.
CORNER_CONTROLS = ("signal", "all_way", "side_stop", "uncontrolled")
# Shared streets: one curve for every shared-lane direction, P = logistic(SHARED_A + SHARED_B x U), with U Jensen's
# 2007 utility for riding in the drive lane (bike_segment_utility(mot, speed, None)) on the block's traffic and speed.
# SHARED_B is 1, Jensen's own slope; SHARED_A puts the length-weighted mean over SF's quiet set (shared directions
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
SHARED_A, SHARED_B = 0.016, 1.0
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
    """Share comfortable for Jensen utility u on a block of type btype."""
    return share(BIKE_ALPHA, u + (shifts or BIKE_TYPE_SHIFT)[btype], level)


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


def ped_crossing(vph, walk="sidewalk", crosswalk="roadway", level="ls"):
    """Share comfortable crossing a road without a signal or stop, vph vehicles an hour on it."""
    u = XPED_WALK[walk] + XPED_TRA * vph / 3600.0 + XPED_CF[crosswalk]
    return share(XPED_ALPHA, u, level)


def bike_crossing(vph, approach_width_m, limit_kmh, level="ls"):
    """Share comfortable riding across a road without a signal or stop."""
    u = XBIKE_TRAFFI * vph / 3600.0 + XBIKE_RW * approach_width_m + XBIKE_SPEED * limit_kmh
    return share(XBIKE_ALPHA, u, level)


def ped_isi(thru_lanes, speed_mph, stop=1, signal=0, main_adt_k=0.0, comm=ISI_COMM):
    """FHWA Pedestrian Intersection Safety Index (FHWA-HRT-06-125, Chapter 6, Tables 21 and 22): the predicted mean
    rating, 1 (very comfortable) to 6 (very uncomfortable), of one crosswalk (docstring, WALKING ACROSS A STOPPED
    STREET). thru_lanes: through lanes crossed, both directions; speed_mph: the crossed street's 85th percentile;
    main_adt_k: its ADT in thousands (used only at a signal); comm: commercial land use."""
    b = ISI_B
    return (b["const"] + b["SIGNAL"] * signal + b["STOP"] * stop + b["THRULNS"] * thru_lanes + b["SPEED"] * speed_mph
            + b["MAINADT*SIGNAL"] * main_adt_k * signal + b["COMM"] * comm)


def utility_at_rating(alpha, rating, lo=-30.0, hi=30.0):
    """The utility u at which nominal(alpha, u) equals rating, by bisection: the inverse of nominal(). nominal()
    falls as u rises, from 6 towards 1, so a rating outside that range returns the nearer end of [lo, hi]."""
    for _ in range(100):
        mid = (lo + hi) / 2.0
        if nominal(alpha, mid) > rating:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2.0


def isi_share(isi, level="ls"):
    """OUR CONVERSION [inference — mine]: a Ped ISI mean rating read as a mean rating on Jensen's six-level crossing
    scale, turned into Jensen's comfortable share at the crossing utility with that mean (docstring, WALKING ACROSS
    A STOPPED STREET)."""
    return share(XPED_ALPHA, utility_at_rating(XPED_ALPHA, isi), level)


def ped_stop_crossing(thru_lanes, speed_mph, comm=ISI_COMM, level="ls"):
    """(share comfortable, ISI) walking across a stop-controlled street."""
    isi = ped_isi(thru_lanes, speed_mph, comm=comm)
    return isi_share(isi, level), isi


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
    """Block and crossing comfort shares on the Street Roles network."""

    def __init__(self, blocks, inputs, volumes, bikeways, pairs=None, walk_role=None, defaults=None, level="ls",
                 shifts=None, walk_data=None, occupancy=OCCUPANCY, res_peak=None, nofig_vol="class", markings=None,
                 simple=False, car_free=None):
        """blocks: streets.json blocks columns. inputs: calm-inputs.json. volumes: {block index: two-way peak
        vehicles an hour} (calm.crossing_volumes()). bikeways: {cnn: {code: row miles}}. pairs: {block index: index
        of the other carriageway} on divided streets. walk_role: stairways and paths, which carry no cars and no
        bikes. walk_data: {cnn: walk-inputs.json record}, the walking inputs per block (None: DEFAULTS everywhere).
        occupancy: the share of curb spaces taken, for PARK. res_peak: {block index: the traffic layer's residents-only
        peak} and nofig_vol ("class" or "res_peak"): the volume a crossed street with no figure takes
        (crossed_volume()). markings: crossing-markings.json (load_markings()), or None to score every uncontrolled
        crossing with DEFAULTS' crosswalk and every signal with signal_comfort's ROR_SHARE. car_free: {block index:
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
        self.pairs = pairs or {}
        self.walk_role = walk_role or [False] * self.n
        self.walk_data = walk_data
        self.occupancy = occupancy
        self.res_peak = res_peak or {}
        self.nofig_vol = nofig_vol
        self.sw_class = sidewalk_class_medians(B, walk_data, self.walk_role) if walk_data else {}
        self.d = dict(DEFAULTS, **(defaults or {}))
        self.cw_forced = "crosswalk" in (defaults or {})
        m = markings or {}
        self.leg_marked = {(k, p): v for k, p, v in m.get("legs", ())}
        self.continental = set(m.get("continental_nodes", ()))
        self.ntor = set(m.get("ntor_signal_nodes", ()))
        self.marked_corners = {p for (k, p), v in self.leg_marked.items() if v}
        self.has_markings = markings is not None
        # simple: corners take their per-crossing shares and shared-lane directions the shared curve (docstring, SIMPLIFIED CORNERS
        # AND SHARED STREETS); False keeps the per-crossing models and Jensen's ranking of shared streets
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
        self.cls_per_lane = class_per_lane(B, open_vol, self.walk_role, self.road_lanes)
        self.cls_lane_q = class_per_lane_quantiles(B, open_vol, self.walk_role, self.road_lanes)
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
        or from the limit (speed_kmh(), stop_s85(), lib/signal_comfort.py s85()). Used for a time of day."""
        return 1.0 if self.speed_factor is None else self.speed_factor[i]

    def with_changes(self, factor=None, separated=(), slow_on=(), slow_off=(), slow_cut_mph=0.0, speed_factor=None, tod=False):
        """A copy of this network with blocks changed, scored on today's scale. factor[i] multiplies block i's peak
        traffic, its own figure or, where it has none, its class's median (mot(), and lib/signal_comfort.py's
        class_vph()). separated: blocks given a separated lane (flex posts) in every direction they carry traffic,
        a Class I path kept. slow_on: blocks made a Slow Street, their measured mean and 85th percentile speeds cut by
        slow_cut_mph (an uncounted one already takes SLOW_MPH as its limit, speed_kmh()). slow_off: blocks no longer a
        Slow Street, their counted speeds raised by slow_cut_mph. speed_factor[i] multiplies block i's speeds, counted or from the
        limit (spd_factor(); lib/traffic_periods.py's time-of-day factors). tod True marks factor as a time of day's, which
        leaves daily traffic alone (lib/bike_turns.py's ADT divides it back out). Everything fitted or read over the whole city stays today's: the class volume medians, the speed
        ratios, the sidewalk medians, the bike type shifts and lib/signal_comfort.py's inputs, as the shifts do, so a
        change is scored against today's scale. Used by tools/street-roles/street-roles.py comfort."""
        import copy
        if self.factor is not None:
            raise ValueError("with_changes() applies to today's network, not to a changed one")
        if getattr(self, "_sig", None) is None:
            self._sig = SIGNAL.Inputs(self)
        new = copy.copy(self)
        new._street_cache = None   # street scores read this network's traffic (ONE SCORE PER STREET)
        new.changed = None
        B = self.B
        new.factor = [1.0] * self.n if factor is None else [float(x) for x in factor]
        new.speed_factor = None if speed_factor is None else [float(x) for x in speed_factor]
        new.tod_factor = new.factor if tod else None
        new.vol = {i: v * new.factor[i] for i, v in self.vol.items()}
        new.vol0 = self.vol   # today's volumes, for crossing()'s sign-mismatch gate
        new.base = self.base if self.base is not None else self   # today's network, for the same gate with its fallbacks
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
        sig = copy.copy(self._sig)
        sig.v85 = [lower(v, i) for i, v in enumerate(self._sig.v85)]
        new._sig = sig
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

    def mot(self, i):
        """Two-way peak vehicles an hour: the block's figure, else the median per lane over blocks of its centerline
        class with a figure, times the road's lanes (class_per_lane()), the same rule lib/signal_comfort.py
        class_vph() uses at signals. A whole-road class median gave a two-lane collector 1,030 an hour where the
        class's two-lane blocks run about 700, and a two-lane arterial 1,533 for about 755 (held data, 2026-12-01);
        on two-lane residential blocks, most of those with no figure, the two agree (160 and 170). A road with no
        lanes recorded keeps the whole-road class median (class_volumes())."""
        if self.walk_role[i]:
            return 0.0
        v = self.vol.get(i)
        if v is not None:
            return float(v)
        cls, lanes = self.B["cls"][i], self.road_lanes(i)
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
            u_slow = bike_segment_utility(mot, spd, None, lane, self.d) if slow and f is not None else None
            out.append((w, t, u, u_slow))
        return out

    def bike_block_share(self, i):
        """Block i's biking share on this network as the map draws it: its direction parts' shares weighted by their
        fractions (no expected_share() spread over volumes). A biking move through a corner is never scored above the
        blocks it rides (comfort-map.py bike_crossing_min())."""
        return sum(w * direction_share(t, u, us, self.level, self.shifts) for w, t, u, us in self.bike_parts(i))

    def no_cars(self, g):
        """True when every block of group g that isn't a stairway or path is car-free.json's with no vehicles (JFK
        Promenade, the Upper Great Highway): crossing it is crossing a path."""
        rest = [k for k in g if not self.walk_role[k]]
        return bool(rest) and all(k in self.car_free and self.car_free[k][0] == 0 for k in rest)

    def shared_share(self, i):
        """A shared-lane direction's share: the shared curve (SHARED_A, SHARED_B) on Jensen's utility for riding in
        the drive lane at the block's traffic and speed on this network (docstring, SIMPLIFIED CORNERS AND SHARED
        STREETS). It runs smoothly with volume and speed: no step at any traffic line."""
        u = bike_segment_utility(self.mot(i), self.speed_kmh(i), None, 0, self.d)
        return logistic(SHARED_A + SHARED_B * u)

    def shared_utility(self, i):
        """The utility that, with the shared type's shift, gives shared_share(): so every caller of bike_parts() and
        direction_share() reads the table's share."""
        s = min(max(self.shared_share(i), 1e-6), 1 - 1e-6)
        return math.log(s / (1 - s)) - BIKE_ALPHA["ls"] - self.shifts["shared"]

    def car_free_utility(self):
        """The utility that, with the rigid type's shift, gives CAR_FREE_BIKE_SHARE, as shared_utility() does."""
        s = CAR_FREE_BIKE_SHARE
        return math.log(s / (1 - s)) - BIKE_ALPHA["ls"] - self.shifts["rigid"]

    def corner_control(self, p):
        """"signal", "all_way" (every block bringing cars in faces a stop sign), "side_stop" (some do) or
        "uncontrolled"."""
        if p in self.signal:
            return "signal"
        app = [k for k in self.at[p] if not self.walk_role[k] and (k, p) not in self.outbound]
        st = [k for k in app if (k, p) in self.stopped]
        if app and len(st) == len(app):
            return "all_way"
        return "side_stop" if st else "uncontrolled"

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

    # ---- crossings ----
    def crossed(self, g):
        """(lanes, two-way vehicles an hour, speed limit mph) of a crossed street group at a corner, read the way
        calm.CalmNetwork.cross_stress() reads it (calm.arm_lanes_volume()): a divided street's two carriageways are
        one arm, their lanes added and their volume, the pair's two-way total on each, counted once, then the widest
        and busiest arm. A street with no traffic figure takes the volume its blocks are scored on (crossed_volume())."""
        lanes, v, _ = self.crossed_volume(g)
        return lanes, v, max(self.B["mph"][k] for k in g)

    def crossed_volume(self, g):
        """(lanes, two-way vehicles an hour or None, source) of a crossed street group. source "figure": a measured
        count or the residential traffic layer's peak (self.vol, calm.crossing_volumes()). Where no block of the
        group has one, the same fallback its blocks take in mot(), the median over blocks of the street's centerline
        class (times the block's traffic factor on a changed network): source "class". So an uncontrolled crossing of
        a street with no figure gets a Jensen share instead of no score, which the trip layer used to count as fully
        comfortable (Fable review, 2026-12-01: 4,581 crossing legs, 169 of them collectors and 66 arterials).
        nofig_vol "res_peak" (the sensitivity run) uses the traffic layer's residents-only peak (res_peak, its
        housing units times the residential trip rate) for those blocks where it has one, else the class median.
        Stairways and paths carry no cars: a group of only those has no volume (None, None)."""
        lanes, v = CALM.arm_lanes_volume(self.B, g, self.pairs, self.vol)
        if v is not None:
            return lanes, v, "figure"
        fb, src = {}, "class"
        for k in g:
            if self.walk_role[k]:
                continue
            if self.nofig_vol == "res_peak" and k in self.res_peak:
                fb[k] = self.res_peak[k] * self.vol_factor(k)
                src = "res_peak"
            else:
                fb[k] = self.mot(k)
        if not fb:
            return lanes, None, None
        return lanes, CALM.arm_lanes_volume(self.B, g, self.pairs, fb)[1], src

    def marked(self, g, p):
        """(share of the legs of g at corner p with a marked crosswalk, source): each leg its OSM tag ("osm"), else at
        a corner g9zy-srvv lists where no OSM-tagged leg is marked, continental_share() ("continental"), else 0
        ("none"); the mean over the legs, so a street group scores as the mean of its arms scored one by one
        (docstring, MARKED CROSSWALKS). The source is "osm" when any leg of g has a tag."""
        vals, srcs = [], set()
        for k in g:
            if (k, p) in self.leg_marked:
                vals.append(self.leg_marked[(k, p)]); srcs.add("osm")
            elif p in self.continental and p not in self.marked_corners:
                vals.append(self.continental_share()); srcs.add("continental")
            else:
                vals.append(0.0); srcs.add("none")
        src = "osm" if "osm" in srcs else ("continental" if "continental" in srcs else "none")
        return sum(vals) / float(len(vals)), src

    def continental_share(self):
        """The share marked among OSM-tagged uncontrolled legs (no signal, the leg's own traffic not stopped) at the
        corners g9zy-srvv lists where no other tagged leg is marked: the chance an untagged leg at such a corner is
        the continental one."""
        if getattr(self, "_cont_share", None) is None:
            n_marked = collections.Counter(p for (k, p), m in self.leg_marked.items() if m)
            v = [m for (k, p), m in self.leg_marked.items() if p in self.continental and p not in self.signal
                 and (k, p) not in self.stopped and (k, p) not in self.outbound and n_marked[p] - m == 0]
            self._cont_share = sum(v) / float(len(v)) if v else 1.0
        return self._cont_share

    def all_way(self, p):
        """Every block bringing cars into corner p faces a stop sign."""
        return all((k, p) in self.stopped or (k, p) in self.outbound for k in self.at[p] if not self.walk_role[k])

    def stop_s85(self, i):
        """(85th percentile mph, "count" or "limit") for block i, as the Ped ISI takes it: SFMTA's count, else the
        posted limit, a Slow Street's taken as SLOW_MPH (docstring, WALKING ACROSS A STOPPED STREET)."""
        sig = getattr(self, "_sig", None)   # with_changes() lowers a new Slow Street's counts there
        x = (sig.v85 if sig is not None else self.v85)[i]
        f = self.spd_factor(i)
        if x is not None:
            return x * f, "count"
        return (min(self.B["mph"][i], SLOW_MPH) if self.slow(i) else self.B["mph"][i]) * f, "limit"

    def stop_crossing(self, g, lanes):
        """{"share", "isi", "lanes", "s85", "s85_src"} walking across stopped street group g with `lanes` lanes on
        its widest arm: the Ped ISI and our conversion to a share (ped_stop_crossing()). s85_src is "count" when
        every crossed block is counted, "limit" when none is, else "mixed"."""
        sp = [self.stop_s85(k) for k in g if not self.walk_role[k]]
        speed = sum(x for x, _ in sp) / len(sp)
        s, isi = ped_stop_crossing(lanes, speed, ISI_COMM, self.level)
        return {"share": s, "isi": round(isi, 3), "lanes": lanes, "s85": round(speed, 1),
                "s85_src": "count" if all(src == "count" for _, src in sp) else
                "limit" if all(src == "limit" for _, src in sp) else "mixed"}

    def crossing(self, mode, j, p, g):
        """One crossing of street group g at corner p, arriving on block j: _crossing_today()'s share, or with
        corner_mode "two" (load()'s default, ONE SCORE PER STREET) the street's one score at the corner, the per-crossing
        share riding along as today_share. A biking crossing's shares are held to CAR_FREE_BIKE_SHARE (bike_cap())."""
        out = self._crossing_today(mode, j, p, g)
        cap = cap_bike_shares if mode == "bike" else (lambda x: x)
        if self.corner_mode is None:
            return cap(out)
        keys = {self._street_key(k) for k in g if not self.walk_role[k]}
        if not keys:
            return cap(out)
        s = self.corner_score(mode, p) if self.corner_mode == "one" else self._min_streets(mode, p, keys)
        self._note(mode, p, out.get("share"), s)
        return cap(dict(out, share=s, today_share=out.get("share")))

    def _crossing_today(self, mode, j, p, g):
        """One crossing of street group g at corner p, arriving on block j, scored on its own. With simple off, the
        per-crossing model (crossing_model()). With simple on, every crossing is scored on its own traffic (docstring,
        SIMPLIFIED CORNERS AND SHARED STREETS): walking across a signal keeps its HCM share and biking through one its
        HCM bicycle share (crossing_model()); a crossing with no control, walking across a stopped side street and
        biking across an all-way stop take Jensen 2012's share for that crossing (jensen_share(), its marking included
        when walking); walking across an all-way stop takes the higher of that share and lib/signal_comfort.py's walking
        share as at a signal, with no signal wait and no seniors' term (signal_comfort.score(all_way=True)), both
        riding along as jensen_share and signal_share. Biking across a
        stopped side street, a crossing of only stairways or paths, and a stopped group whose legs only leave the
        corner keep share None. The per-crossing model's own share rides along as model_share, the control as
        corner_control. A crossed street with no traffic figure takes the expected share over its class's volumes
        (expected_share())."""
        out = self.crossing_model(mode, j, p, g)
        if not self.simple:
            return out
        if out["control"] == "signal":
            return dict(out, model_share=out.get("share"), corner_control="signal")
        if not [k for k in g if not self.walk_role[k]] or self.no_cars(g) or \
                (out["control"] == "none" and out.get("share") is None):
            return out
        if out["control"] == "stop":
            if out.get("share") is None and all((k, p) in self.outbound for k in g if not self.walk_role[k]):
                return out
            ctl = "all_way" if self.corner_control(p) == "all_way" else "side_stop"
        else:
            ctl = "uncontrolled"
        base = dict(out, model_share=out.get("share"), corner_control=ctl)
        if mode == "bike" and ctl == "side_stop":
            return base
        sh = self.expected_share(lambda: self.jensen_share(mode, j, p, g), g)
        if mode == "walk" and "marked" not in base:
            f, msrc = self.marked(g, p) if self.has_markings and not self.cw_forced else \
                ((1.0 if self.d["crosswalk"] == "zebra" else 0.0), "default")
            base.update(marked=f, marked_src=msrc)
        if mode == "walk" and ctl == "all_way":   # as at a signal, never below the same crossing with no control
            # the signal figures ride along under "signal"; an uncounted crossed street takes its class median there,
            # as at a signal (lib/signal_comfort.py class_vph()), and the expected share on the Jensen side
            sig = SIGNAL.score(self, j, p, g, all_way=True)
            win = "signal" if sh is None or sig["share"] >= sh else "jensen"
            return dict(base, share=sig["share"] if win == "signal" else sh, signal=sig, signal_share=sig["share"],
                        jensen_share=sh, share_src=win)
        if sh is None:
            return base
        return dict(base, share=sh)

    def jensen_share(self, mode, j, p, g):
        """Jensen 2012's non-signalized share for crossing street group g at corner p arriving on block j, whatever
        the control: walking, the crossing's marked share mixing his zebra and roadway terms (docstring, MARKED
        CROSSWALKS); biking, the crossed street's traffic and limit and the width of the road arrived on. None when
        the group carries no cars."""
        _lanes, v, _src = self.crossed_volume(g)
        if v is None:
            return None
        if mode == "walk":
            if self.has_markings and not self.cw_forced:
                f, _ = self.marked(g, p)
                return (f * ped_crossing(v, "sidewalk", "zebra", self.level)
                        + (1 - f) * ped_crossing(v, "sidewalk", "roadway", self.level))
            return ped_crossing(v, "sidewalk", self.d["crosswalk"], self.level)
        mph = max(self.B["mph"][k] for k in g)
        return bike_crossing(v, self.B["lanes"][j] * self.d["lane_m"], mph * KMH_PER_MPH, self.level)

    def crossing_model(self, mode, j, p, g):
        """One crossing of street group g (block indexes) at corner p, arriving on block j. Returns {"control",
        "share", "hcm_wait_s", "calm"}: control is "signal", "stop" (every approach bringing traffic in faces a stop
        sign) or "none". A street of BIG_LANES lanes and BIG_VPH vehicles an hour reads as stopped only at an all-way
        stop. calm-inputs.py match_stops() gives a sign only to an arm of the street it names, but a sign row can
        still be wrong, and an arterial read as stopped is the costliest error (Fable review, 2026-11-30: 4th St at
        Clementina, Bryant at Zoe); the gate also scores a big one-way street's leaving arm as uncontrolled. Walking across a street at a signal gets lib/signal_comfort.py's share, because a signal
        doesn't make a wide, busy, fast street comfortable to cross: the HCM pedestrian score turned into a share, less
        the older walkers who can't cross in the walk time (its other figures ride along). Biking through a signal gets
        its HCM bicycle score turned into a share the same way, from the traffic on the street ridden and the width of
        the street crossed. Walking across a crossed street every one of whose approaches here faces a stop sign (an
        all-way stop, or the stopped side street at a two-way stop) gets the FHWA Ped ISI turned into a share by our
        conversion (stop_crossing(); docstring, WALKING ACROSS A STOPPED STREET), its inputs riding along. Biking
        across one, a group whose approaches only leave the corner, and a corner where only stairways or paths are
        crossed return share None: not scored, and the trip layer counts it as comfortable. Crossing the unstopped major street at a
        two-way stop is scored as an uncontrolled crossing, since the stop test asks whether the crossed street's own
        approaches stop. A street with no traffic figure takes its class median (crossed_volume()), and the result then
        carries "vph" and "vol_src". hcm_wait_s is HCM's mean wait for a gap (calm.hcm_delay(), the same critical gap
        calm.py uses) and calm is calm.py's pass line on it (CROSS_DELAY seconds). Both are None at a control."""
        if p in self.signal:
            if all(self.walk_role[k] for k in g) or self.no_cars(g):   # nothing to wait for: a path or a car-free one
                return {"control": "signal", "share": None, "hcm_wait_s": None, "calm": True}
            f = SIGNAL.score if mode == "walk" else SIGNAL.bike_score
            return dict(f(self, j, p, g), control="signal", hcm_wait_s=None, calm=True)
        lanes, v, src = self.crossed_volume(g)
        mph = max(self.B["mph"][k] for k in g)
        # the gate catches a sign matched to the wrong street, a fact about today's street: it reads today's volume
        # on a changed network, today's crossed_volume(), so a street with no count takes the same class median
        v0 = v if self.base is None else self.base.crossed_volume(g)[1]
        if self.no_cars(g):   # a stop sign left on a car-free street still has no car behind it (CAR-FREE PATHS)
            return {"control": "none", "share": None, "hcm_wait_s": None, "calm": None}
        if all((k, p) in self.stopped or (k, p) in self.outbound for k in g) and not (
                lanes >= BIG_LANES and v0 is not None and v0 >= BIG_VPH and not self.all_way(p)):
            out = {"control": "stop", "share": None, "hcm_wait_s": None, "calm": True}
            if mode == "walk" and any((k, p) in self.stopped and not self.walk_role[k] for k in g):
                out.update(self.stop_crossing(g, lanes))
            return out
        if v is None or self.no_cars(g):   # only stairways or paths crossed, or only blocks closed to every vehicle
            return {"control": "none", "share": None, "hcm_wait_s": None, "calm": None}
        W = CALM.LANE_FT * lanes + CALM.PARK_FT
        if mode == "walk":
            tc = W / CALM.WALK_FPS + CALM.WALK_TS
            if self.has_markings and not self.cw_forced:
                f, msrc = self.marked(g, p)
                s = (f * ped_crossing(v, "sidewalk", "zebra", self.level)
                     + (1 - f) * ped_crossing(v, "sidewalk", "roadway", self.level))
            else:
                f, msrc = (1.0 if self.d["crosswalk"] == "zebra" else 0.0), "default"
                s = ped_crossing(v, "sidewalk", self.d["crosswalk"], self.level)
        else:
            rolling = (j, p) not in self.stopped
            tc = W / CALM.BIKE_FPS + (CALM.BIKE_MARGIN if rolling else CALM.BIKE_START)
            rw = self.B["lanes"][j] * self.d["lane_m"]
            s = bike_crossing(v, rw, mph * KMH_PER_MPH, self.level)
        wait = CALM.hcm_delay(v, tc)
        out = {"control": "none", "share": s, "hcm_wait_s": round(wait, 1), "calm": wait <= CALM.CROSS_DELAY}
        if mode == "walk":
            out.update(marked=f, marked_src=msrc)
        if src != "figure":
            out.update(vph=round(v, 1), vol_src=src)   # no traffic figure: the volume is estimated
        return out


    def left_turn(self, j, p, k, legs):
        """A bike left from block j onto block k at corner p, legs the blocks at p: lib/bike_turns.py
        left_turn(), the FHWA Bike ISI left-turn score turned into a share, or two crossings on a separated lane.
        With corner_mode set and corner_lefts "fold", the left takes the corner's score instead (ONE SCORE PER
        STREET). Its shares are held to CAR_FREE_BIKE_SHARE (bike_cap())."""
        out = TURNS.left_turn(self, j, p, k, legs)
        if self.corner_mode is None or self.corner_lefts != "fold":
            return cap_bike_shares(out)
        if self.corner_mode == "one":
            s = self.corner_score("bike", p)
        else:
            s = self._min_streets("bike", p, {self._street_key(j), self._street_key(k)})
        s = CAR_FREE_BIKE_SHARE if s is None else s
        self._note("bike", p, out["share"], s)
        return cap_bike_shares(dict(out, share=s, today_share=out["share"]))

    # ---- ONE SCORE PER STREET (Bryan, 2026-12-04, "One per street", option B of
    # research/notes/street-safety-2026-11/2026-12-03-intersection-score-options.mdx in sf-works) ----
    # load() sets corner_mode "two": each street at a corner takes one score per mode, whatever block the walker or
    # rider arrives on, so the two crosswalks across one street share the lower of their scores. A street at a corner
    # is its legs there with one name (a divided street's two carriageways are one street, and an unnamed leg is a
    # street of its own). Its score is the lowest of _crossing_today() read on all its legs together and on each arm
    # alone, arriving on the busiest other leg (the arrival corner_costs() in tools/travel/residents-travel.py uses for
    # walking). corner_lefts "keep": a bike left keeps its own Bike ISI share. For comparison runs only: corner_mode
    # None (each crossing on its own, the default for a network built by hand) and "one" (one score per corner, the
    # lowest of its streets'), and corner_lefts "fold" (a left takes the corner's or the two streets' score).
    corner_mode = None
    corner_lefts = "fold"

    def _street_key(self, k):
        """A car-free path is a street of its own at a corner, apart from the same name open to cars beyond it."""
        key = self.B["name"][k] or "#%d" % k
        return key + " (car-free)" if self.car_free_path(k) else key

    def corner_streets(self, p):
        """{street key: tuple of legs} at corner p, stairways and paths left out."""
        if getattr(self, "_streets_at", None) is None:
            self._streets_at = {}
        if p not in self._streets_at:
            g = collections.defaultdict(list)
            for k in sorted(set(self.at[p])):
                if not self.walk_role[k] and self.B["a"][k] != self.B["b"][k]:
                    g[self._street_key(k)].append(k)
            self._streets_at[p] = {key: tuple(v) for key, v in sorted(g.items())}
        return self._streets_at[p]

    def street_score(self, mode, p, key):
        """The one score for crossing street `key` at corner p (None: today's rules give it none)."""
        if getattr(self, "_street_cache", None) is None:
            self._street_cache = {}
        ck = (mode, p, key)
        if ck not in self._street_cache:
            streets = self.corner_streets(p)
            g = streets.get(key)
            s = None
            if g:
                others = [k for kk, v in streets.items() if kk != key for k in v]
                if others:
                    # the lowest of the whole street's read and each arm's alone, so a street whose arms differ
                    # (one without a traffic figure, one stopped) takes its harder arm
                    j = max(others, key=lambda k: (self.mot(k), -k))
                    reads = [g] + [tuple(a) for a in CALM.street_arms(list(g), self.pairs) if tuple(a) != g]
                    v = [self._crossing_today(mode, j, p, x).get("share") for x in reads]
                    v = [x for x in v if x is not None]
                    s = min(v) if v else None
            self._street_cache[ck] = s
        return self._street_cache[ck]

    def corner_score(self, mode, p):
        """The one score for corner p: the lowest of its streets' scores (None if none is scored)."""
        return self._min_streets(mode, p, set(self.corner_streets(p)))

    def _min_streets(self, mode, p, keys):
        v = [self.street_score(mode, p, key) for key in sorted(keys) if key in self.corner_streets(p)]
        v = [x for x in v if x is not None]
        return min(v) if v else None

    def _note(self, mode, p, old, new):
        """Record the largest change from today's share at each corner (for the comparison script)."""
        if getattr(self, "changed", None) is None:
            self.changed = {}
        a = 1.0 if old is None else old
        b = 1.0 if new is None else new
        key = (mode, p)
        self.changed[key] = max(self.changed.get(key, 0.0), abs(a - b))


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


def load_markings(path=MARKINGS):
    """tools/travel/crossing-markings.py's legs, continental corners and no-turn-on-red signals."""
    return json.load(open(path, encoding="utf-8"))   # fail loudly: without it every leg would read unmarked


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


def load(level="ls", defaults=None, shifts=None, walk_data=True, occupancy=OCCUPANCY, nofig_vol="class",
         markings=True, simple=True, period=None):
    """A ComfortNetwork over the held SF inputs, with volumes read as outcomes.py reads them. walk_data False scores
    walking on DEFAULTS alone (the score before the per-block walking inputs). nofig_vol: crossed_volume(). markings
    False scores every uncontrolled crossing unmarked and every signal with ROR_SHARE (the score before
    crossing-markings.json). period: a lib/traffic_periods.py period id ("am"): the network at that time of day,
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
    load_one_way_lanes(B)
    vol = CALM.crossing_volumes(B, CP.traffic_tests(), layer)
    ix = {c: i for i, c in enumerate(B["cnn"])}
    res_peak = {ix[r["cnn"]]: float(r["res_peak"]) for r in lay["blocks"]
                if r.get("res_peak") is not None and r["cnn"] in ix}
    pairs = divided_pairs(B, lay["blocks"])
    counted = {r["cnn"]: int(r.get("year") or 0) for r in lay["blocks"] if r.get("kind") == "measured"}
    walk_role = [streets["roles"][r] == "walk" for r in B["role"]]
    wd = load_walk_data() if walk_data else None
    mk = load_markings() if markings is True else (markings or None)   # a dict: those markings (comparison runs)
    net = ComfortNetwork(B, inputs, vol, bikeways, pairs, walk_role, defaults, level, shifts, wd, occupancy,
                         res_peak, nofig_vol, mk, simple, load_car_free(B, counted=counted))
    # ONE SCORE PER STREET at each corner, bike lefts keeping their own (Bryan, 2026-12-04, "One per street").
    # COMFORT_CORNER_MODE "off" (per-crossing scores) or "one" (one per corner), and COMFORT_CORNER_LEFTS "fold",
    # are for comparison runs of whole pipelines (analysis/crash-profiles/intersection-options.py).
    mode = os.environ.get("COMFORT_CORNER_MODE") or "two"
    net.corner_mode = None if mode == "off" else mode
    net.corner_lefts = os.environ.get("COMFORT_CORNER_LEFTS") or "keep"
    if net.corner_mode not in (None, "one", "two") or net.corner_lefts not in ("fold", "keep"):
        raise ValueError("COMFORT_CORNER_MODE is off, one or two, COMFORT_CORNER_LEFTS fold or keep")
    if period is None:
        return net
    f, g = period_factors(B, period)
    return net.with_changes(factor=f, speed_factor=g, tod=True)
