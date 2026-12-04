#!/usr/bin/env python3
"""Two more outcomes per fix for the crash fix explorer, beside people hurt, KSI and car trips cut: calm routes (the
share of walking and biking route length on calm streets, through calm crossings) and health (premature deaths avoided
by the walking and biking new trips add, WHO HEAT).

    python3 analysis/crash-profiles/outcomes.py    # after fix-reach.py, fix-map.py and calm-inputs.py; writes out/crash-augment/profiles/outcomes.json and calm-blocks.json

COMFORT (the figure the explorer ranks on). Bryan ruled on 2026-11-29 that the calm metric is a continuous comfort score
(docs/decisions/street-safety.md in sf-works), so outcomes.json's calm and calm_range are comfort_fixes(): each fix's
change in lib/comfort.py's share comfortable over walking and biking trip length (comfort_share()), signals scored by
lib/signal_comfort.py rather than counted as calm, on the same blocks and corners and the same effect sizes as below
(comfort_state() says how each change reaches the score). The pass or fail test below stays as calm_passfail.

CALM ROUTES, PASS OR FAIL. Bryan's rulings (docs/decisions/street-safety.md in sf-works): a street is calm only with under 100 cars
at the peak hour, both directions together (2026-11-28), and "calm means 100 cars at peak at under 20mph (whatever the
usual international criteria are in terms of characterizing the distribution) so changes that affect speed
distribution are also important" (2026-11-29), and the speed test applies to biking only ("Biking only", 2026-11-29).
The test itself is lib/calm.py, shared with the Street Roles Map.

  Trips. Every trip SF residents make in SF's ActivitySim run, all purposes and modes (lib/trip_weights.py, from
  analysis/crash-profiles/trip-pairs.py; Bryan, 2026-11-29: "Calm routes is not just about commutes. Consider all
  trips from all places"), each on its shortest route: biking trips half a mile to 8 miles (the model's bike
  range), walking trips up to a 30-minute walk. The measure is the share of trip-feet that is calm, once for bike
  trips and once for walking trips. The Street Roles Map's commutes (site/data/street-roles/commutes.json) stay as
  a check: before the volume line, their share must equal the map's own figure.

  A block is calm when all three hold (the second for biking only):
  1. Stress 1 or 2 (the Bike Comfort Index, or Mekuria, Furth and Nixon's Table 4 where it has no score; walking takes
     street-roles.py's walk_stress), and under 100 cars at a measured peak hour (crash-profiles.py's traffic_tests():
     a block it loads at 1 or more reads at least stress 3). For biking, a physically separated bikeway is calm
     whatever the traffic and speed beside it (Bryan by voice, 2026-11-29: "Separated bike lanes if they're high
     quality are fine regardless of traffic beside. The issue is at intersections if there's a lot of traffic so the
     intersections might still be not calm.", then "Lanes with paint don't count. Flex posts do count."), so it skips
     this volume line and test 2 and still faces test 3. It counts when it is a Class I path, or a Class IV lane whose
     SFMTA bikeway network BARRIER names flex posts, concrete, a concrete island, a curb, K-rail, a planter, a
     sidewalk-level lane, a transit boarding island or parking, or whose RAISED is YES (lib/calm.py's POST_BARRIER,
     HARD_BARRIER and separated_calm()), on every separated row of the block. A painted lane or buffer, or a Class IV
     row with a blank BARRIER or only rubber bumps, is held to both tests. calm_if_hard_only is the sensitivity in which
     flex posts don't count, only curb, concrete, parking or off-street separation. The evidence on posts is graded in
     data/evidence/studies.json: monsere-2014-green-lanes-comfort (riders rate posts near curbs),
     dixon-2023-separated-lane-cmfs (posts halve crashes against paint, SF among the cities) and
     cicchino-2020-protected-lane-types (light separation no safer than a major road with no lane).
  2. For biking, 85th percentile car speed of 20 mph or less: SFMTA's corridor counts, or for a Slow Street SFMTA's 2023
     evaluation (calm-inputs.py says how its medians become an 85th, and drops counts from before a block's humps or
     Slow Street). A block with no speed takes, as a probability, the share at or under 20 mph in its pool
     (lib/calm.py): counted blocks that pass the volume line, of its kind (humped residential, other residential or
     main, posted limit, lanes), length band and volume band, the volume from a count or the traffic layer's estimate
     [inference -- mine: the volume line's own "use the measured distribution" rule can't apply, since a block with
     no count keeps its rating]. Counted blocks were often counted because neighbours asked, and long, busy ones run
     fast, so the pool leaves out blocks the volume line fails and bands by length and volume. The range beside the
     headline drops the volume band, or pools humped blocks with the rest less SF's 5.3 mph hump cut. No sample of
     side street speeds drawn other than by request is public (the 2026-11-12 citywide speed sources note in sf-works
     finds INRIX, StreetLight and Replica, all paid or main streets only). Stairways
     and paths are calm for walking. Walking takes no speed test (Bryan, 2026-11-29); calm_walk_with_speed is the
     sensitivity that holds walking to it too. The 95th percentile line is a sensitivity, with each block's 95th estimated
     from its mean and 85th on a normal curve, 95th = mean + (85th - mean) x 1.645 / 1.036 [inference -- mine].
  3. The trip doesn't meet a stressful crossing at the block's far end (Mekuria, Furth and Nixon's rule that an
     approach takes the stress of the crossing it leads to). A route crosses a street where it goes straight through
     a corner, keeping its street name; a turn crosses nothing here [inference -- mine: a left turn crosses traffic,
     which this leaves out]. The walker or rider has to find a gap in traffic that doesn't stop unless the corner has
     a signal or every approach of the crossed street that brings traffic in faces a stop sign (a one-way block
     leaving the corner brings none; calm-inputs.py). Then HCM's uncontrolled crossing method gives the mean wait:
     t_c = L / S + t_s and d = (1/v)(e^(v t_c) - v t_c - 1), v two-way vehicles a second (NCHRP Report 562, pp. 68-69,
     as the 2026-11-28 traffic volume note read it). Walking: S 3.5 ft/s, t_s 3 s. Biking: the crossing at 14.7 ft/s
     plus 6 s to start from a stop, the California MUTCD bicycle minimum green as ITE summarizes it [secondary --
     verify]; a rider who needn't stop (no stop sign on the rider's approach) skips the start and keeps 3 s of margin
     [inference -- mine]. L is 11 ft a lane plus 16 ft of parking, both carriageways of a divided street [inference --
     mine]. The crossing is calm when d is 10 s or less, HCM level of service A or B (NCHRP 562 Table 8). v is the
     crossed street's measured peak hour, else the traffic layer's own figure (its daily count, model or estimate,
     times its K), else the street is calm to cross only at stress 1 or 2 [inference -- mine: without the layer's
     estimates most main streets would have no crossing figure].

  A fix is credited only where it changes one of these by a rule with a source, on the blocks or corners its cost is
  priced on (fixes/reach.json), and the explorer ranks on the mean of the bike and walk point changes. Each rule is in
  calm_fixes()'s R with its effect and source: separated bikeways (stress 1 for bikes, and calm whatever the traffic
  and speed: curb-protected lanes always, quick-build lanes with flex posts except in calm_if_hard_only),
  filters (a traffic factor on counted blocks, and for the LTN cells FILTERS' 0 / 1.5 / 3.5 mph off the 85th percentile of
  cell blocks with no humps or Slow Street today, off Muni lines, one lane a direction; the package of cells with calmed bike corridors adds humps on the bike streets through the cells,
  lib/ltn_corridors.py, where the hump's cut replaces the filters'), lane changes (Table 4's change), measured speed effects in mph on
  the 85th percentile (humps, signs, cameras, road diets, retiming, raised crossings, circles, Slow Streets; a posted
  limit counts only through its measured effect on the 85th percentile, never through Table 4's posted-speed column,
  so a sign-only fix moves nothing at its low and nothing for walking),
  crossing control (signals, all-way stops, beacons, refuges, stop-as-yield for riders) and citywide traffic cuts (a
  fix's car trips cut over SF's car trips, on every block's traffic). A fix whose priced scope includes blocks or corners the rule
  leaves out (humps where humps are, separated lanes where they are, circles at stop-controlled corners) carries a
  cost_share the explorer nets its cost by. A fix not in R has no calm figure;
  NOT_SIZED gives the reason for the street fixes. Credit falls only where a block's state can change: a speed effect
  on a block that fails volume or stress moves nothing. The filter, speed-limit and speed-hump rows overlap, so their
  points don't add.

  STACKS. calm-blocks.json keeps each fix's gain in calm trip-feet on every block it changes, at the middle estimate,
  so the explorer can stack fix-map.json's packages block by block: a block two fixes calm counts once, at the bigger
  gain. calm_stack_check gives each package with all its fixes at once two ways, that union from the unrounded figures
  and every fix's state merged and scored together (calm_joint()); the merge also credits a block only two fixes
  together make calm (a slower street that a filter also brings under the volume line), so it runs at or above the union.


HEALTH is HEAT's physical activity model (WHO, HEAT v4.2, heat4.heatwalkingcycling.org, read 2026-11-28 [primary]):
all-cause mortality relative risk 0.89 (95% CI 0.83 to 0.96) at 168 minutes of walking a week at 5.3 km/h, ages 20
to 74, and 0.90 (0.87 to 0.94) at 100 minutes of cycling a week at 14 km/h, ages 20 to 64, linear below caps of 30%
and 45%, which a commuter's minutes stay under. HEAT's 2017 methods guide gives walking's reference speed as 4.8 km/h
(as an earlier SF Works session read Table 1, p. 30 [secondary -- verify]); v4.2's 5.3 km/h is used here, which gives
about 9% fewer walking minutes a trip. Steady state: HEAT's five-year build-up is left out, as the costs are a year's.
A fix's new walk and bike trips are its car trips cut times its mode shift mix (fixes/mode-shift.json, through
fix-map.json), each the shifted trip length fixes/traffic-lever.json gives (walk 0.5, 0.75, 1.0 miles; bike 2.0,
2.5, 3.0). Minutes a week over the reference minutes, times (1 - RR), times SF's death rate for the age range and
ADULT_SHARE (the share of the new trips made by people in it), gives deaths avoided a year. Death rates: CDPH deaths by
county of residence, 2024 (data.chhs.ca.gov, Death Profiles by County, read 2026-11-28 [primary]: 124, 231, 300, 615
and 1,024 at 25-34 to 65-74) over the ACS 2024 1-year B01001 population (506,567 aged 25 to 64 and 83,580 aged 65 to
74, as an earlier SF Works session read it [secondary -- verify]). CDPH's bands are 15-24 and 25-34, so HEAT's 20-24
is left out. Valued at USDOT's $13.7M a statistical life, the value fix-map.py uses. Low and high pair the low and
high trips, lengths and adult share with the CI's weaker and stronger relative risk. Transit trips' walking to the
stop isn't counted. HEAT's relative risks come from cohorts that include cyclists' own crash deaths, so a fix's
people hurt and its health value overlap slightly. Only fixes whose mix holds walking or biking have a figure. The death rate is the crude rate across the age range,
as HEAT's default is, though new riders likely skew younger, so it runs high.

Standard library only (calm-inputs.py does the routing); a second run writes the same bytes.
"""
import bisect
import collections
import hashlib
import importlib.util
import json
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
PROFILES = os.path.join(ROOT, "out", "crash-augment", "profiles")
OUT = os.path.join(PROFILES, "outcomes.json")
TRIPS_CONNECTED = os.path.join(PROFILES, "trips-connected.json")   # trips-connected.py: the calm figure the explorer ranks on
BLOCKS_OUT = os.path.join(PROFILES, "calm-blocks.json")   # per-block calm gains per fix, for the explorer's stacks
STACK_KEYS = ("area_wide_and_corner_corridor", "area_wide_only", "corner_only", "corridor_only", "area_wide_and_corner",
              "area_wide_and_corridor", "corner_and_corridor_only")   # fix-explorer.py's STACKS
STREETS = os.path.join(ROOT, "site", "data", "street-roles", "streets.json")
COMMUTES = os.path.join(ROOT, "site", "data", "street-roles", "commutes.json")
SUMMARY = os.path.join(ROOT, "out", "street-roles", "summary.json")
LEVER = os.path.join(HERE, "fixes", "traffic-lever.json")
INPUTS = os.path.join(ROOT, "data", "extract", "calm-inputs", "calm-inputs.json")
BIKE_NETWORK = os.path.join(ROOT, "data", "extract", "sfmta-bikeway", "network.json")
DISTRICTS = os.path.join(ROOT, "site", "data", "supervisor-districts.json")   # DataSF cqbw-m5m3, the 2022 lines   # BARRIER: the separation type
Q = ("low", "mid", "high")

_spec = importlib.util.spec_from_file_location("street_roles", os.path.join(ROOT, "tools", "street-roles", "street-roles.py"))
SR = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(SR)
sys.path.insert(0, os.path.join(ROOT, "lib"))
import calm as CALM  # noqa: E402  (lib/calm.py: the calm street test, shared with the Street Roles Map)
import trip_weights  # noqa: E402  (lib/trip_weights.py: per-block use and turns from every trip)
import ltn_corridors  # noqa: E402  (lib/ltn_corridors.py: the calmed bike corridors through low-traffic cells)
import local_mains  # noqa: E402  (lib/local_mains.py: the Street Roles map's local-role main streets)
import comfort as CF  # noqa: E402  (lib/comfort.py: the continuous comfort score the calm routes figure uses)
_spec = importlib.util.spec_from_file_location("crash_profiles", os.path.join(HERE, "crash-profiles.py"))
CP = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(CP)


# HEAT v4.2 (docstring). RR as (weaker, point, stronger): the low, mid and high benefit.
RR = {"walk": (0.96, 0.89, 0.83), "bike": (0.94, 0.90, 0.87)}
REF_MIN_WEEK = {"walk": 168, "bike": 100}
SPEED_MPH = {"walk": 5.3 / 1.609344, "bike": 14 / 1.609344}
DEATHS = {"25-64": 124 + 231 + 300 + 615, "65-74": 1024}
POP = {"25-64": 506567, "65-74": 83580}
MORT = {"bike": DEATHS["25-64"] / POP["25-64"],
        "walk": (DEATHS["25-64"] + DEATHS["65-74"]) / (POP["25-64"] + POP["65-74"])}
ADULT_SHARE = (0.60, 0.70, 0.80)  # new walk and bike trips made by people 25 and over in HEAT's range [assumed]
VSL = 13_700_000
HEAT_SOURCES = [
    {"title": "WHO, Health economic assessment tool (HEAT) for walking and cycling, v4.2", "url": "https://heat4.heatwalkingcycling.org/",
     "tag": "[primary — read 2026-11-28]"},
    {"title": "CDPH, Death Profiles by County, 2014-2024 final deaths by year", "url": "https://data.chhs.ca.gov/dataset/death-profiles-by-county",
     "tag": "[primary — read 2026-11-28]"},
    {"title": "Census Bureau, ACS 2024 1-year, table B01001, San Francisco County", "url": "https://data.census.gov/table/ACSDT1Y2024.B01001?g=050XX00US06075",
     "tag": "[secondary — verify]"},
]

CALM_PEAK = CALM.CALM_PEAK
CALM_MPH, SPEED_MIN, CUT_STRESS, CROSS_DELAY = CALM.CALM_MPH, CALM.SPEED_MIN, CALM.CUT_STRESS, CALM.CROSS_DELAY
low_share = CALM.low_share
WEEKDAYS_A_YEAR = 328.99   # fixes/traffic-lever.json's weekday equivalents a year
# A local-access-only main street's traffic (low, mid, high calm), as a factor on today's on the treated blocks and on
# the parallel through blocks its through drivers move to: Toronto's King Street pilot, King down 64.4%, about 80% and
# 88.6% at its screenlines, the parallel streets up 4.6% and 5.6% at the peaks and Wellington 12% (City of Toronto,
# King Street Transit Pilot annual summary, 2019, p. 7, https://www.toronto.ca/wp-content/uploads/2019/04/8fb5-TS_King-
# Street-Annual-Dashboard_Final.pdf [primary — read 2026-12-03]). Graded in data/evidence/studies.json:
# toronto-2019-king-street-pilot.
LOCAL_MAIN_TRAFFIC = (0.356, 0.2, 0.114)
LOCAL_MAIN_PARALLEL = (1.12, 1.05, 1.0)
# Each filtering fix's own traffic effect on the streets it filters, as a factor on today's measured peak hour.
FILTER_TRAFFIC = {
    "slow": (round(0.38 / 0.875, 3),
             "SF's Slow Streets: traffic down to 0.38 on eleven Slow Streets from counts before the program to 2023 (the "
             "slow-streets-network record's sf_evidence, SFMTA's 2023 evaluation, Table 6), over SF's own background change "
             "in the same years, SFCTA's mid-block counts down 12.5% from 2019 to 2023 (CMP 2025, Attachment 3-1, "
             "https://www.sfcta.org/reports/congestion-management-program-2025): 0.38 / 0.875. The record grades it low: "
             "SF's own before-and-after with no comparison streets"),
    "ltn": (0.68, "London LTNs: traffic inside down 32% at the median against background trends (Thomas and Aldred 2024, "
                  "Case Stud Transp Policy 15:101124; the mean is -46%, which calm_high carries). Graded in "
                  "data/evidence/studies.json: thomas-aldred-2024-ltn-traffic"),
    "hierarchy": (0.68, "no figure of its own in the record; it keeps through traffic off side streets with filters, so it "
                        "takes the London LTN median (Thomas and Aldred 2024) [inference -- mine]. Graded in "
                        "data/evidence/studies.json: thomas-aldred-2024-ltn-traffic"),
}
FILTER_HIGH = {"ltn": 0.54, "hierarchy": 0.54}   # Thomas and Aldred's mean, -46%: the high end, reported, not ranked
LTN_ID, LTN_PACKAGE_ID = "ltn-cell-program-citywide", "ltn-cells-calmed-bike-corridors"
CIRC_ID = "circulation-plan-sectors"
FILTER_HIGH_FIXES = (LTN_ID, LTN_PACKAGE_ID, "street-hierarchy-through-network")

# Speed effects on a block's 85th percentile, in mph off (low, mid, high), or as a share off ("rel"). Each in its
# study's own unit; data/evidence/studies.json and the sf-works notes named carry the grades.
HUMP = {"mph": (3.0, 5.3, 7.0), "src": "SF's own before and after counts on 26 blocks that got speed humps: 85th "
        "percentile 26.8 to 20.0 mph at the median, a 5.3 mph median drop, our range 3 to 7 (data/evidence/studies.json "
        "row sfmta-corridor-counts-hump-speeds, level 2, no comparison blocks). The blocks "
        "got humps because neighbours asked, which favours fast blocks, so the drop may run large on a typical block"}
SIGNS = {"per_mph": (0.0, 0.11, 0.44), "src": "A lower posted limit alone, per mph the limit drops: DfT 2018, 12 "
         "English 30 to 20 mph schemes against comparison areas, 85th percentile 1.1 mph lower due to the limit, 0.11 a "
         "mph of limit (level 3, the middle); Seattle's 2020 case studies, 30 to 25 mph, 31.2 to 29.0 mph pooled, 0.44 a "
         "mph of limit, no comparison (level 2, the high); SF's own nine 2022 corridors, 85th percentile 1 mph higher, so "
         "the low is 0 (lower-speed-limits evidence note in sf-works). A 25 to 20 mph change is 0 / 0.55 / 2.2 mph. Graded in data/evidence/studies.json: dft-2018-20mph-signed, sdot-2020-speed-limit-case-studies"}
CAMERA = {"rel": (0.12, 0.13, 0.14), "src": "SF's 18-month speed camera report: the two sites without counts passed "
          "on a 12% to 14% drop in their 85th percentile speed, before and after with no comparison (speed cameras "
          "18-month report review note in sf-works). Graded in data/evidence/studies.json: sfmta-2026-speed-camera-18-month"}
DIET = {"mph": (1.0, 2.0, 4.0), "src": "Road diets: Seattle's Stone Way, 85th percentile about 37 mph, down 1 and 3 mph "
        "by direction; one Iowa site 4 to 5 mph (FHWA-HRT-10-053), both before and after (road diets evidence note in "
        "sf-works). Graded in data/evidence/studies.json: sdot-2010-stone-way-rechannelization, fhwa-hrt-10-053-road-diet"}
RETIME = {"mph": (0.0, 2.0, 2.0), "src": "SF's Franklin Street retiming cut 85th percentile speeds from 27 to 25 mph "
          "(SFMTA project update, August 2024, signal timing note in sf-works); one corridor, so the low is 0. Graded in data/evidence/studies.json: sfmta-2024-franklin-retiming"}
RAISED = {"mph": (0.0, 2.0, 2.5), "src": "A speed table at Gilbert, Iowa: 85th percentile 34 to 30 and 32 to 27 mph at "
          "the device, 4 and 5 mph (FHWA TechBrief, school placemaking evidence note in sf-works); a block with tables at "
          "its corners is read at half that midblock, 2 to 2.5 mph [inference -- mine]. Graded in data/evidence/studies.json: fhwa-08067-rural-calming-gilbert-table"}
SLOW = {"mph": (1.8, 3.6, 3.6), "src": "SF's Slow Streets: on the 11 streets with a typical median speed before the program "
        "and in 2023, 20.1 to 16.5 mph on average, 3.6 mph lower (SFMTA 2023 evaluation, Table 4, "
        "data/slow-streets/evaluations.csv). A median, not an 85th percentile; the 85th is taken to fall as much "
        "[inference -- mine]; the low is half, for the citywide change over the same years. No comparison streets. Graded in data/evidence/studies.json: sfmta-2023-slow-streets-table-4"}
CIRCLE = {"mph": (0.0, 1.5, 3.0), "src": "Hamilton, Montana traffic circles: 85th percentile 23 to 20 and 22 to 20 mph at "
          "an uncontrolled intersection, 23 to 22 and 24 to 21 midblock, no change at a two-way stop (Madsen and "
          "Gleason 2024, traffic circles evidence note in sf-works). Graded in data/evidence/studies.json: madsen-2024-hamilton-circles"}
FILTERS = {"mph": (0.0, 1.5, 3.5), "src": "Filters alone, on every block inside a low-traffic cell: Haringey's three LTNs, "
           "internal 85th percentile +0.6, +0.2 and -0.9 mph from November 2021 to November 2023, the boundary roads moving "
           "about as much, so the low is 0 (haringey-2024-ltn-final-monitoring); Islington's LTNs net of their boundary "
           "roads, -1.3 and -0.9 mph, with diagonal diverters at -1.4 mph in Ewing and Brown's US table, the middle 1.5 "
           "(islington-2023-ltn-final-monitoring, ewing-brown-2009-diverter-speeds); SF's Slow Streets, typical median "
           "speed down 3.5 mph on the 10 streets with before counts, the high (sfmta-2023-slow-streets-eval). The LTN "
           "speed effects note of 2026-12-03 in sf-works; Bryan chose this range on 2026-12-03. Graded in "
           "data/evidence/studies.json"}
NARROW = {"mph": (0.0, 0.0, 0.0), "src":"FHWA's rural traffic calming TechBrief: \"Lane narrowing using just pavement "
          "markings ... was not effective\" (school placemaking evidence note in sf-works)"}
RRFB_YIELD = (0.35, 0.72, 0.96)   # drivers yielding after an RRFB: Texas +35 points (low), St. Petersburg 72% to 96% at 730 days (FHWA-HRT-10-043)

CALM_SOURCES = [
    {"title": "Jensen, Pedestrian and Bicycle Level of Service on Roadway Segments, TRR 2031 (2007)",
     "url": "https://trafitec.dk/wp-content/uploads/2023/11/68-Pedestrian-and-Bicyclist-Level-of-Service-on-Roadway-Segments.pdf",
     "tag": "[primary — read 2026-11-29, per lib/comfort.py]"},
    {"title": "EMC Research for SFMTA, Active Communities Plan resident survey, 2023, pp. 27-29",
     "url": "https://www.sfmta.com/media/36093/download?inline", "tag": "[primary — read 2026-11-29, per lib/comfort.py]"},
    {"title": "Huff and Liggett, The Highway Capacity Manual's Method for Calculating Bicycle and Pedestrian Levels of Service (UCLA, 2014)",
     "url": "https://www.lewis.ucla.edu/wp-content/uploads/sites/2/2014/09/HCM-BICYCLE-AND-PEDESTRIAN-LEVEL-OF-SERVICE-THE-ULTIMATE-WHITE-PAPER.pdf",
     "tag": "[primary — read 2026-11-30, per lib/signal_comfort.py]"},
    {"title": "Mekuria, Furth and Nixon, Low-Stress Bicycling and Network Connectivity, MTI Report 11-19, 2012, Table 4",
     "url": "https://transweb.sjsu.edu/research/Low-Stress-Bicycling-and-Network-Connectivity", "tag": "[secondary — verify]"},
    {"title": "SFMTA, Slow Streets Evaluation Report, 2023 (Tables 4 and 8)", "url": "https://www.sfmta.com/sites/default/files/reports-and-documents/2023/12/2023_slow_streets_evaluation_report_accessible.pdf", "tag": "[primary — read 2026-10-05, per data/slow-streets/evaluations.csv]"},
    {"title": "SFMTA traffic calming measures (DataSF abhw-ffzx)", "url": "https://data.sfgov.org/d/abhw-ffzx", "tag": "[primary — queried 2026-11-25]"},
    {"title": "SFMTA Corridor Counts (85th percentile and mean speed)", "url": "https://www.sfmta.com/media/40635", "tag": "[primary — read 2026-11-29]"},
    {"title": "Fitzpatrick et al., NCHRP Report 562, 2006, pp. 68-69 and Table 8 (HCM uncontrolled crossing delay)",
     "url": "https://web.archive.org/web/20220627170143id_/https://onlinepubs.trb.org/onlinepubs/nchrp/nchrp_rpt_562.pdf", "tag": "[primary — read 2026-11-28, via our research agent]"},
    {"title": "ITE, Signal timing and phasing for bicycles (California MUTCD bicycle minimum green)",
     "url": "https://www.ite.org/technical-resources/topics/complete-streets/bicycle-signals/signal-timing-and-phasing-for-bicycles/", "tag": "[secondary — verify]"},
    {"title": "SFMTA stop signs (DataSF 4542-gpa3) and traffic signals (ybh5-27n2)", "url": "https://data.sfgov.org/d/4542-gpa3", "tag": "[primary — queried 2026-11-26]"},
    {"title": "Street Roles Map (tools/street-roles/street-roles.py)", "url": "tools/street-roles/street-roles.py", "tag": "[inference — mine]"},
]

# Fixes with no calm figure that act on streets, and why.
NOT_SIZED = {
    "citywide-daylighting-every-corner": "it opens sight lines at corners; it doesn't change traffic, speed or who has to wait to cross",
    "daylighting-hardened": "it opens sight lines at corners; it doesn't change traffic, speed or who has to wait to cross",
    "high-visibility-crosswalk": "no study we hold gives a yielding rate for markings alone in SF's setting",
    "curb-extension-tighter-corner": "SF's one measured neckdown slowed its block 1 mph and the others not at all; no corner bulb speed figure",
    "protected-intersection": "it would make a crossing calm for riders, but it has no cost in the record, so it can't be ranked",
    "school-streets-citywide-program": "no cost in the record, and the school blocks aren't placed on the network",
    "school-zone-measures": "no cost in the record",
    "one-way-to-two-way-conversion": "no cost in the record, and no measured speed or traffic effect in SF's notes",
    "corridor-traffic-calming-through-roads": "no measured speed effect for the Danish corridor treatments in our notes",
    "rotating-mobile-camera-coverage": "no measured speed effect at a rotating site",
    "speed-feedback-signs": "no 85th percentile effect in our notes",
    "superblock-and-car-free-centre-program": "no cost in the record",
    "bus-stop-boarding-islands": "it changes the bus stop, not the street's traffic, speed or crossings",
    "left-turn-calming-hardened-centerline": "it changes turning speed at the corner, not the block's 85th percentile",
    "left-turn-restrictions": "it moves turns, not the block's traffic total or speed",
    "slip-lane-removal": "slip lanes aren't on the network as their own blocks",
    "parking-removal-near-junctions-and-on-bike-routes": "parking removal alone changes no traffic, speed or control",
    "door-zone-buffer": "it changes the door zone, not the stress rating, traffic or speed",
    "mode-shift-safety-in-numbers": "a crediting rule, not a fix",
}


def calm_fixes(C, uses, turns, filters=None, walk_speed=False, only=None, per_block=None, joint=None):
    """(today {mode: share}, {fix: points}, {fix: blocks a filter brings under}, {fix: low and high}). uses: {mode:
    per-block trips}. walk_speed True holds walking to the speed test too (the sensitivity; Bryan's rule, 2026-11-29,
    applies it to biking only). per_block, a dict, gets each fix's calm trip-feet per block at the middle estimate
    ({fix: {mode: [block's (trips - crossing hits) x feet x calm weight]}}, "_base" for today, "_tot" for each mode's
    trip-feet, "_scale" for the fixes priced on a share of their blocks), which the explorer's stack unions block by
    block. joint, {name: [fix ids]}, puts in per_block["_joint"][name] the share with those fixes' states merged and
    applied at once, the stack's independent check (see calm_joint())."""
    filters = filters or FILTER_TRAFFIC
    spd = lambda m: m == "bike" or walk_speed  # noqa: E731
    B, n = C.B, C.n
    bk_raw, wk_raw, bk, wk = C.bk_raw, C.wk_raw, C.bk, C.wk
    place = C.place
    cells, slow = set(place["ltn_cell"]), set(place["slow_street"])
    hin, lim20 = set(place["hin"]), set(place["limit20"])
    base_hits = {m: C.hits(m, turns[m], {}) for m in uses}
    base_w = {m: C.weights(m, speed=spd(m)) for m in uses}
    base = {m: low_share(B, uses[m], base_w[m], base_hits[m]) for m in uses}

    def table_drop(i, mph, lanes, per_dir, low=False):
        return max(0, SR.mixed(B["mph"][i], B["lanes"][i], B["dir"][i], low) - SR.mixed(mph, lanes, per_dir, low))

    def contrib(m, w, hit):
        """Each block's calm trip-feet, the terms low_share() sums."""
        u, ftb = uses[m], B["ft"]
        return [(u[i] - (hit[i] if hit else 0.0)) * ftb[i] * w[i] if u[i] and w[i] else 0.0 for i in range(n)]

    def score(b2, w2, st, scale=1.0):
        """Points from a fix state, and each mode's per-block calm trip-feet."""
        pts, cv = {}, {}
        for m in uses:
            hit = C.hits(m, turns[m], st) if any(k in st for k in ("signal", "walk_signal", "allway", "refuge", "rrfb", "bike_yield", "traffic", "block_traffic")) else base_hits[m]
            w = C.weights(m, b2, w2, st, speed=spd(m))
            pts[m] = round(100 * scale * (low_share(B, uses[m], w, hit) - base[m]), 3)
            if per_block is not None:
                cv[m] = contrib(m, w, hit)
        pts["mean"] = round((pts["bike"] + pts["walk"]) / 2, 3)
        return pts, cv

    def apply(fn=None, scale=1.0, factor=None, separates=False, st=None, q=1, keep=None):
        """fn(i) -> (bike, walk) stress or None, as before; st: speed cuts and crossing changes. separates: "hard" for
        a bikeway with curb, concrete or parking separation or off street, "posts" for one with flex posts (both calm
        for bikes whatever the traffic and speed, posts only while C.posts_ok), or a function of the block giving one
        of those. Points, under."""
        kind = separates if callable(separates) else (lambda i: separates)  # noqa: E731
        exempt_at = lambda i: kind(i) == "hard" or (kind(i) == "posts" and C.posts_ok)  # noqa: E731
        exempt_blocks = set()
        st = dict(st or {})
        b2, w2 = list(bk), list(wk)
        under = 0
        touched = set()
        if fn is not None:
            for i in range(n):
                if C.walk_role[i]:
                    continue
                r = fn(i)
                if r is None:
                    continue
                touched.add(i)
                nb, nw = r
                pb, pw = C.peak_b[i], C.peak_w[i]
                calmed = factor is not None and pw is not None and pw * factor < 1
                if calmed:
                    under += 1
                if separates and exempt_at(i):
                    exempt_blocks.add(i)
                if pb is not None and i not in exempt_blocks and not (factor is not None and pb * factor < 1):
                    nb = max(nb, CUT_STRESS)
                if pw is not None and not calmed:
                    nw = max(nw, CUT_STRESS)
                b2[i], w2[i] = min(b2[i], nb), min(w2[i], nw)
        if exempt_blocks:
            st["separates"] = exempt_blocks
        if factor is not None:
            st["block_traffic"] = {i: factor for i in touched}
        if st.get("traffic", 1.0) < 1.0:   # a citywide traffic cut brings counted blocks under the line
            f = st["traffic"]
            for i in range(n):
                if C.walk_role[i]:
                    continue
                if C.peak_b[i] is not None and C.peak_b[i] * f < 1:
                    b2[i] = min(b2[i], bk_raw[i])
                if C.peak_w[i] is not None and C.peak_w[i] * f < 1:
                    w2[i] = min(w2[i], wk_raw[i])
                    under += 1
        pts, cv = score(b2, w2, st, scale)
        if keep is not None:
            keep.update(c=cv, state=(b2, w2, st))
        return pts, under

    main_ = lambda i: B["cls"][i] in (2, 3, 4)  # noqa: E731
    sep = lambda i: (1, wk_raw[i]) if main_(i) else None  # noqa: E731

    def ltn(i):
        if B["cnn"][i] not in cells:
            return None
        v = SR.mixed(B["mph"][i], B["lanes"][i], B["dir"][i], True)
        return min(bk_raw[i], v), min(wk_raw[i], v)

    def hierarchy(i):
        if B["cls"][i] != 5 or B["muni"][i] or B["cnn"][i] in hin:
            return None
        return bk_raw[i], wk_raw[i]

    def diet_blocks(i):
        return main_(i) and B["dir"][i] == 2

    def diet(i):
        if not diet_blocks(i):
            return None
        lanes = B["lanes"][i] // 2
        return (max(1, bk_raw[i] - table_drop(i, B["mph"][i], lanes, 1)),
                max(1, wk_raw[i] - table_drop(i, B["mph"][i], lanes, 1)))

    def blocks(test):
        return [i for i in range(n) if not C.walk_role[i] and test(i)]

    def nodes_touching(test):
        return {p for p, bl in C.at.items() if len(bl) >= 3 and any(test(k) for k in bl)}

    def cut_on(idx, eff, q, drop=None):
        if "per_mph" in eff:   # drop(i): the block's fall in posted limit
            return {"cut": {i: eff["per_mph"][q] * drop(i) for i in idx}}
        if "mph" in eff:
            return {"cut": {i: eff["mph"][q] for i in idx}}
        return {"rel": {i: eff["rel"][q] for i in idx}}

    def node_blocks(nodes):
        return sorted({k for p in nodes for k in C.at[p]})

    unsig = {p for p, bl in C.at.items() if len(bl) >= 3 and p not in C.signal}
    stopped_nodes = {p for (_, p) in C.stopped}
    partial = {p for p in unsig if p in stopped_nodes and not all((k, p) in C.stopped for k in C.at[p])}
    uncontrolled = {p for p in unsig if p not in stopped_nodes}
    art = lambda k: B["cls"][k] in (2, 3)  # noqa: E731
    art_unsig = {p for p in unsig if any(art(k) for k in C.at[p])}
    art_sig = {p for p in C.signal if any(art(k) for k in C.at[p])}
    local_unsig = {p for p in unsig if all(B["cls"][k] == 5 for k in C.at[p])}
    local_open = local_unsig & uncontrolled   # the circle study found no change at two-way stops
    bumps = set(C.inputs.get("humped", ()))
    unhumped = lambda i: B["cnn"][i] not in bumps  # noqa: E731
    ft = lambda idx: sum(B["ft"][i] for i in idx)  # noqa: E731
    main_idx = blocks(main_)
    main_open = [i for i in main_idx if not C.sep[i]]
    cost_share = {}
    over20 = lambda i: B["mph"][i] > 20  # noqa: E731
    hin_idx = blocks(lambda i: B["cnn"][i] in hin)
    car_trips_day = LEVER_IN["trips_a_weekday"] * LEVER_CAR_SHARE

    # fix -> (rule text, function(q) -> apply kwargs, scale)
    R = {}
    sep_miles = (ft(main_open) / 5280, ft(main_idx) / 5280, (ft(main_idx) - ft(main_open)) / 5280)
    # Only the plan's separated blocks with no separated bikeway today: the miles the card prices (fix-reach.json plan_sep_new_miles).
    # Its car-free and path blocks are not priced by this card, so they get no credit here either.
    plan_s_new = lambda i: B["plan"][i] == "S" and not C.sep[i]  # noqa: E731
    R["quick-build-separated-lane"] = ("the plan's separated blocks with no separated bikeway today become bike stress 1 and calm for "
                                   "biking whatever the traffic beside them (priced as quick-build with flex posts); their "
                                   "intersections are still scored on their own",
                                   lambda q: dict(fn=lambda i: (1, wk_raw[i]) if plan_s_new(i) else None,
                                                  separates=lambda i: "posts"))
    R["curb-protected-bike-lane"] = (
        "the %.0f miles of arterial and collector street without a separated bikeway today (of %.0f miles) get "
        "curb-protected lanes, the lowest bike stress and calm for biking whatever the traffic and speed beside them; "
        "their intersections are still scored on their own. The cost leaves out the %.0f miles already separated. Our "
        "routes take the shortest path, so they overcount riding on main streets" % sep_miles,
        lambda q: dict(fn=sep, separates="hard"))
    cost_share["curb-protected-bike-lane"] = ft(main_open) / ft(main_idx)
    # Filters slow the cell blocks they'd sit on that have had no speed treatment (lib/ltn_corridors.py filter_slowed):
    # a block humped today or a Slow Street today keeps its own measured or pooled speed. The package adds humps on the
    # plan's Shared streets and today's Slow Streets through the cells; on a block it humps, the hump's cut replaces the
    # filters' rather than adding to it, as SF's hump counts were on streets without filters and no study we hold
    # measured the two together [inference -- mine].
    lc = ltn_corridors.corridors(B, SR.ROLES, place, bumps)
    slowed, hump_set = [i for i in lc["filter_slowed"] if not C.walk_role[i]], set(lc["humps"])
    filt_text = ("filters cut traffic in its cells by about a third, so some counted side streets drop under 100 cars at "
                 "the peak hour, and slow the 85th percentile speed %s mph on cell blocks with no humps or Slow Street today, "
                 "off Muni lines and one lane a direction" % "/".join("%g" % x for x in FILTERS["mph"]))
    R[LTN_ID] = (filt_text, lambda q: dict(fn=ltn, factor=filters["ltn"][0], st=cut_on(slowed, FILTERS, q)))

    def package_cut(q):
        cut = cut_on(slowed, FILTERS, q)["cut"]
        for i in hump_set:
            cut[i] = max(cut.get(i, 0.0), HUMP["mph"][q])
        return {"cut": cut}
    R[LTN_PACKAGE_ID] = (
        filt_text + "; and %.0f miles of the Biking and Rolling Plan's Shared streets and today's Slow Streets through the "
        "cells become calmed bike corridors, with humps on the %.0f miles that have none, carry no Muni line and have one lane a direction, cutting "
        "the 85th percentile %s mph there in place of the filters' cut (SF's hump figure is from blocks at 26.8 mph before; "
        "today's Slow Streets, %.0f of those miles, already run slower, so it may run high there)" % (
            lc["corridor_ft"] / 5280, lc["hump_ft"] / 5280, "/".join(str(x) for x in HUMP["mph"]),
            sum(B["ft"][i] for i in hump_set if B["cnn"][i] in slow) / 5280),
        lambda q: dict(fn=ltn, factor=filters["ltn"][0], st=package_cut(q)))
    R["street-hierarchy-through-network"] = ("side streets off the through network go access-only, so some counted ones drop under 100 cars at the peak hour; its effect on speed isn't sized",
                                             lambda q: dict(fn=hierarchy, factor=filters["hierarchy"][0]))
    slow_new = lambda i: B["cnn"][i] in cells and B["cnn"][i] not in slow and B["dir"][i] < 2 and B["mph"][i] <= 25  # noqa: E731
    R["slow-streets-network"] = ("a Slow Street cuts traffic by more than half, so counted side streets drop under 100 cars at the peak hour, and "
                                 "cuts the median speed %s mph, taken as the same cut in the 85th percentile" % "/".join(str(x) for x in SLOW["mph"]),
                                 lambda q: dict(fn=lambda i: (1, 1) if slow_new(i) else None, factor=filters["slow"][0], scale=0.1,
                                                st=cut_on(blocks(slow_new), SLOW, q)))
    R["lane-reduction-road-diet"] = ("two-lane-a-direction main streets go to one lane a direction, and their 85th percentile speed falls %s mph" % "/".join(str(x) for x in DIET["mph"]),
                                     lambda q: dict(fn=diet, st=cut_on(blocks(diet_blocks), DIET, q)))
    lim_text = ("; a 5 mph cut in the limit slows the fastest drivers by 0 to 2.2 mph (0 to 0.44 mph a mph of limit). "
                "The new sign earns nothing by itself: a street's stress follows the speed traffic moves at, so only the "
                "measured slowing counts. It counts for biking only")
    R["twenty-mph-every-street-state-law"] = ("every street over 20 mph is posted 20" + lim_text,
                                              lambda q: dict(st=cut_on(blocks(over20), SIGNS, q, lambda i: B["mph"][i] - 20)))
    hin_fast = lambda i: B["cnn"][i] in hin and B["cnn"][i] not in lim20 and B["mph"][i] > 25  # noqa: E731
    R["lower-speed-limits"] = ("High Injury Network streets over 25 mph drop 5 mph" + lim_text,
                               lambda q: dict(st=cut_on(blocks(hin_fast), SIGNS, q, lambda i: 5)))
    res25 = lambda i: B["mph"][i] == 25 and B["cls"][i] == 5  # noqa: E731
    R["citywide-default-20mph"] = ("every 25 mph street's limit becomes 20 by law, with no new sign on each block" + lim_text,
                                   lambda q: dict(st=cut_on(blocks(lambda i: B["mph"][i] == 25), SIGNS, q, lambda i: 5)))
    R["neighbourhood-signed-20mph-zones"] = ("residential 25 mph streets are signed 20" + lim_text,
                                             lambda q: dict(st=cut_on(blocks(res25), SIGNS, q, lambda i: 5)))
    res_all = lambda i: B["cls"][i] == 5  # noqa: E731
    hump_note = ("; blocks with humps, cushions or tables today (%d) are left out of the blocks and the cost" % len(
        [i for i in blocks(res_all) if not unhumped(i)]))
    R["area-wide-engineered-20mph-zones"] = ("humps and tables on residential 25 mph streets cut the 85th percentile speed 3 to 7 mph (5.3 at SF's median)" + hump_note,
                                             lambda q: dict(st=cut_on(blocks(lambda i: res25(i) and unhumped(i)), HUMP, q)))
    R["vertical-calming-residential"] = ("humps on every residential street cut the 85th percentile speed 3 to 7 mph (5.3 at SF's median)" + hump_note,
                                         lambda q: dict(st=cut_on(blocks(lambda i: res_all(i) and unhumped(i)), HUMP, q)))
    cost_share["area-wide-engineered-20mph-zones"] = ft(blocks(lambda i: res25(i) and unhumped(i))) / ft(blocks(res25))
    cost_share["vertical-calming-residential"] = ft(blocks(lambda i: res_all(i) and unhumped(i))) / ft(blocks(res_all))
    R["lane-narrowing-same-lanes"] = ("painted narrower lanes don't measurably slow traffic",
                                      lambda q: dict(st=cut_on(blocks(main_), NARROW, q)))
    R["raised-crosswalk-or-intersection"] = ("raised crossings at every unsignalized corner cut the 85th percentile speed 0 to 2.5 mph on the blocks between them",
                                             lambda q: dict(st=cut_on(node_blocks(unsig), RAISED, q)))
    R["mini-roundabout-traffic-circle"] = ("circles at the %d corners where only residential streets meet and no approach has a stop sign cut the 85th percentile speed 0 to 3 mph on those blocks; corners with stop signs are left out of the blocks and the cost, as the study found no change there" % len(local_open),
                                           lambda q: dict(st=cut_on(node_blocks(local_open), CIRCLE, q)))
    cost_share["mini-roundabout-traffic-circle"] = len(local_open) / max(1, len(local_unsig))
    R["citywide-signal-retiming-safe-speed"] = ("signals on arterials are timed for the lower limit, cutting the 85th percentile speed 0 to 2 mph",
                                                lambda q: dict(st=cut_on([k for k in node_blocks(art_sig) if art(k)], RETIME, q)))
    R["citywide-speed-camera-network"] = ("cameras at 320 to 740 High Injury Network locations cut the 85th percentile speed 12% to 14% at each, a fifth of the network's blocks at the middle count",
                                          lambda q: dict(st=cut_on(hin_idx, CAMERA, q), scale=(320, 530, 740)[q] / max(1, len(hin_idx))))
    R["fixed-speed-cameras"] = ("SF's 33 camera sites cut the 85th percentile speed 12% to 14% on their blocks",
                                lambda q: dict(st=cut_on(hin_idx, CAMERA, q), scale=33 / max(1, len(hin_idx))))
    R["all-way-stop-conversion"] = ("every two-way stop becomes an all-way stop, so nobody waits for a gap to cross there",
                                    lambda q: dict(st={"allway": partial}))
    R["new-traffic-signal"] = ("every unsignalized corner on an arterial gets a signal, so crossing it is controlled",
                               lambda q: dict(st={"signal": art_unsig}))
    R["pedestrian-hybrid-beacon"] = ("every unsignalized corner on an arterial gets a beacon people walking can stop traffic with",
                                     lambda q: dict(st={"walk_signal": art_unsig}))
    R["median-refuge-island"] = ("every unsignalized corner on an arterial gets a refuge, so the crossing is two shorter gaps",
                                 lambda q: dict(st={"refuge": art_unsig}))
    R["rectangular-rapid-flashing-beacon"] = ("beacons at every corner with no signal or stop sign; 35% to 96% of drivers yield, so that share of walkers needn't wait for a gap",
                                              lambda q: dict(st={"rrfb": uncontrolled, "rrfb_yield": RRFB_YIELD[q]}))
    R["stop-as-yield-law"] = ("riders may roll a stop sign when the way is clear, so crossing a busy street from a stop sign needs a shorter gap",
                              lambda q: dict(st={"bike_yield": True}))
    for fid in sorted(MODE_SHIFT):
        cut = MODE_SHIFT[fid]
        R[fid] = ("its car trips cut lower traffic on every street by %.2f%% at the middle estimate" % (100 * cut[1] / car_trips_day / WEEKDAYS_A_YEAR),
                  (lambda c: lambda q: dict(st={"traffic": 1 - c[q] / car_trips_day / WEEKDAYS_A_YEAR}))(cut))
    out, unders, ranges = {}, {}, {}
    states = {}
    if per_block is not None:
        per_block["_base"] = {m: contrib(m, base_w[m], base_hits[m]) for m in uses}
        per_block["_tot"] = {m: sum(u * B["ft"][i] for i, u in enumerate(uses[m]) if u) for m in uses}
        per_block["_scale"] = {}
    for fid in sorted(R):
        if only is not None and fid not in only:
            continue
        text, kw = R[fid]
        res = []
        for q in (1, 0, 2):
            a = kw(q)
            sc = a.pop("scale", 1.0)
            keep = {} if (per_block is not None and q == 1) else None
            pts, under = apply(scale=sc, q=q, keep=keep, **a)
            res.append((pts, under, a))
            if keep:
                per_block[fid] = keep["c"]
                states[fid] = keep["state"]
                if sc != 1.0:
                    per_block["_scale"][fid] = sc
        pts, under, a = res[0]
        out[fid] = dict(pts, rule=text)
        if fid in cost_share:
            out[fid]["cost_share"] = round(cost_share[fid], 4)
        ranges[fid] = {"low": res[1][0]["mean"], "high": res[2][0]["mean"]}
        if a.get("factor") is not None:
            unders[fid] = under
    if per_block is not None and joint:
        per_block["_joint"] = {}
        for name, ids in sorted(joint.items()):
            ids = [i for i in ids if i in states]
            whole = [i for i in ids if i not in per_block["_scale"]]
            _, cv = score(*calm_joint([states[i] for i in whole], bk, wk))
            res_, uni = {}, {}
            for m in uses:
                c0 = per_block["_base"][m]
                cj, cu = list(cv[m]), list(c0)
                for fid in ids:
                    sc, cf = per_block["_scale"].get(fid, 1.0), per_block[fid][m]
                    cs = [c0[i] + sc * (cf[i] - c0[i]) for i in range(n)]
                    cu = [max(a_, b_) for a_, b_ in zip(cu, cs)]
                    if fid in per_block["_scale"]:   # a fix priced on a share of its blocks adds that share of its gain, block by block
                        cj = [max(a_, b_) for a_, b_ in zip(cj, cs)]
                res_[m] = sum(cj) / per_block["_tot"][m]
                uni[m] = sum(cu) / per_block["_tot"][m]
            per_block["_joint"][name] = res_
            per_block.setdefault("_union", {})[name] = uni
    return base, out, unders, ranges


def calm_joint(states, bk, wk):
    """One fix state from several applied at once: each block keeps its lowest stress, its biggest speed cut and its
    lowest traffic factor, the crossing changes are pooled, and citywide traffic cuts multiply. Speed cuts on one block
    don't add, so a block slowed by two fixes is slowed by the bigger [inference -- mine: no source sizes humps and a
    camera together]."""
    b2, w2, st = list(bk), list(wk), {}
    for sb, sw, s_ in states:
        b2 = [min(x, y) if x is not None and y is not None else (x if y is None else y) for x, y in zip(b2, sb)]
        w2 = [min(x, y) if x is not None and y is not None else (x if y is None else y) for x, y in zip(w2, sw)]
        for k, v in s_.items():
            if k in ("cut", "rel"):
                d = st.setdefault(k, {})
                for i, x in v.items():
                    d[i] = max(d.get(i, 0.0), x)
            elif k == "block_traffic":
                d = st.setdefault(k, {})
                for i, x in v.items():
                    d[i] = min(d.get(i, 1.0), x)
            elif k == "traffic":
                st[k] = st.get(k, 1.0) * v
            elif k in ("bike_yield",):
                st[k] = st.get(k) or v
            elif k == "rrfb_yield":
                st[k] = max(st.get(k, 0.0), v)
            else:   # signal, walk_signal, allway, refuge, rrfb, separates: sets of corners or blocks
                st[k] = set(st.get(k, ())) | set(v)
    return b2, w2, st
# COMFORT. The explorer's calm routes figure is lib/comfort.py's continuous score (comfort_fixes()), Bryan's ruling of
# 2026-11-29 that the calm metric is a continuous comfort score. Fixes the comfort score has no term for, and why.
COMFORT_NOT_SIZED = {
    "median-refuge-island": "the comfort score's crossing levels turn on the crossing's control, the crossed street's "
                            "traffic class and its marking, not its width, so a refuge moves nothing",
    "rectangular-rapid-flashing-beacon": "the comfort score has no term for drivers yielding, and it gives a crossing "
                                         "whose traffic stops the same level as an uncontrolled one with the same traffic",
    "stop-as-yield-law": "the comfort score doesn't score a rider's own stop sign",
    "leading-pedestrian-interval": "the HCM walking score at a signal has no term for a head start; its turning term "
                                   "counts the turns during the walk, which an LPI leaves in place after the first seconds",
    "leading-bike-interval": "the HCM bicycle score at a signal has no term for a head start",
    "countdown-signals": "the HCM walking score at a signal has no term for a countdown",
    "stop-as-yield-at-red-lights": "biking through a signal takes the signal's level; the score has no term for a rider's own red",
}
COMFORT_SCRAMBLE_SRC = (
    "an exclusive pedestrian phase stops every car while people cross, so the HCM walking score's turning term, "
    "Fv = 0.00569 (right turns on red + permissive lefts) / 4 (HCM 2010 p. 18-69, as lib/signal_comfort.py reads it), "
    "goes to zero at every signal: no right turn on red and no permissive left crosses the walk. The longer cycle a "
    "scramble needs, which raises the wait (the HCM's Fdelay term), isn't counted: SF's signal timing cards are by records "
    "request only, so no cycle length is sourced, and Huff and Liggett find delay from 10 to 90 s moves the score by "
    "under an eighth of a grade. Biking through the signal doesn't change")


SPEED_NOTE = (". The comfort score reads a shared street by its posted limit, lanes and traffic, so a slower 85th "
              "percentile counts on walking and on streets with a bike lane, not on a shared street")
FID_LOCAL_MAIN = "local-access-main-streets"
COMFORT_RULE = {
    CIRC_ID: "its car trips cut (Ghent's residents' travel survey, Stad Gent 2019) lowers traffic on residential streets by "
             "the same share, and not on main roads, where Ghent's through traffic went: its sector streets lost 37% of "
             "their peak-hour traffic (Stad Gent, Evaluatierapport Circulatieplan 2019, Tabel 4-2 and 4-3)",
    "quick-build-separated-lane": "the plan's separated blocks with no separated bikeway today get lanes with flex posts, "
                                  "scored at SF residents' 74% (EMC 2023); their corners are still scored on their own",
    "curb-protected-bike-lane": "the %.0f miles of arterial and collector street without a separated bikeway today get "
                                "curb-protected lanes, which SF residents rate 80%% comfortable on average (EMC 2023, a more "
                                "rigid barrier); their corners are still scored on their own",
    LTN_ID: "filters cut traffic on every cell block by about a third (London's median, Thomas and Aldred 2024), and not on "
            "the main roads around the cells, where diverted traffic goes, so each block and each crossing of "
            "a cell street scores on the lower traffic, and slow the 85th percentile 0/1.5/3.5 mph on cell blocks with no "
            "humps or Slow Street today" + SPEED_NOTE,
    LTN_PACKAGE_ID: "the cell program's filters, plus humps on the cells' calmed bike corridors (the Biking and Rolling Plan's "
                    "Shared streets and today's Slow Streets through the cells), cutting the 85th percentile 3/5.3/7 mph there in "
                    "place of the filters' cut" + SPEED_NOTE,
    FID_LOCAL_MAIN: "the main streets the Street Roles map makes local in District 3 go local-access only, their traffic "
                    "down to 0.2 of today's (0.36 to 0.11, Toronto's King Street), and the parallel through streets take "
                    "5% more (0 to 12%); Muni stays",
    "street-hierarchy-through-network": "side streets off the through network go access-only, their traffic down by about a "
                                        "third (London's LTN median, Thomas and Aldred 2024), and not on the through network, "
                                        "where diverted traffic goes, which each block and crossing scores; its effect on speed "
                                        "isn't sized",
    "slow-streets-network": "new Slow Streets on one-lane cell streets posted 25 mph or less score at SF residents' 55% for a "
                            "Slow Street (EMC 2023), with traffic down to 0.43 of today's and speeds 1.8/3.6 mph lower; a "
                            "tenth of the candidate streets, the plan's miles",
    "lane-reduction-road-diet": "two-lane-a-direction main streets go to one lane a direction, and their 85th percentile "
                                "speed falls 1/2/4 mph; crossings get narrower and the four-lane terms drop",
    "lane-narrowing-same-lanes": "painted narrower lanes don't measurably slow traffic",
    "raised-crosswalk-or-intersection": "raised crossings at every unsignalized corner cut the 85th percentile 0 to 2.5 mph "
                                        "on the blocks between them" + SPEED_NOTE,
    "mini-roundabout-traffic-circle": "circles where only residential streets meet and no approach has a stop sign cut "
                                      "the 85th percentile 0 to 3 mph on those blocks" + SPEED_NOTE,
    "citywide-signal-retiming-safe-speed": "arterial signals timed for a lower speed cut the 85th percentile 0 to 2 mph" + SPEED_NOTE,
    "citywide-speed-camera-network": "cameras at 320 to 740 High Injury Network locations cut the 85th percentile 12% to 14% "
                                     "at each" + SPEED_NOTE,
    "fixed-speed-cameras": "SF's 33 camera sites cut the 85th percentile 12% to 14% on their blocks" + SPEED_NOTE,
    "area-wide-engineered-20mph-zones": "humps and tables on residential 25 mph streets cut the 85th percentile 3 to 7 mph" + SPEED_NOTE,
    "vertical-calming-residential": "humps on every residential street cut the 85th percentile 3 to 7 mph" + SPEED_NOTE,
    "all-way-stop-conversion": "every two-way stop becomes an all-way stop; walking across an all-way stop scores below an "
                               "uncontrolled crossing with the same traffic, as SF's per-walker crash rate at all-way stops "
                               "places it (lib/comfort.py), so walking loses comfort",
    "new-traffic-signal": "every unsignalized corner on an arterial gets a signal, scored by the HCM's signal models: a "
                          "signal doesn't make a wide, busy street comfortable to cross",
    "pedestrian-hybrid-beacon": "every unsignalized corner on an arterial gets a beacon, scored for walking as a signal by "
                                "the HCM walking model",
    "exclusive-pedestrian-phase": "at every signal, " + COMFORT_SCRAMBLE_SRC,
    "no-turn-on-red": "no right turn on red at any signal, so the HCM walking score's turning term loses its right "
                      "turns on red (HCM 2010 p. 18-69)",
    "protected-left-turn-phase": "left turns at arterial signals get their own phase, so the HCM walking score's turning "
                                 "term loses its permissive lefts (HCM 2010 p. 18-69)",
    "twenty-mph-every-street-state-law": "every street over 20 mph is posted 20; a 5 mph cut in the limit slows the fastest "
                                         "drivers 0 to 2.2 mph, and only that measured slowing counts" + SPEED_NOTE,
    "lower-speed-limits": "High Injury Network streets over 25 mph drop 5 mph; only the measured slowing, 0 to 2.2 mph, "
                          "counts" + SPEED_NOTE,
    "citywide-default-20mph": "every 25 mph street's limit becomes 20; only the measured slowing, 0 to 2.2 mph, counts" + SPEED_NOTE,
    "neighbourhood-signed-20mph-zones": "residential 25 mph streets are signed 20; only the measured slowing, 0 to 2.2 mph, "
                                        "counts" + SPEED_NOTE,
}


def union_gain(gains):
    """One block's gain from several fixes in a stack: the biggest gain when any fix makes the block more comfortable,
    else the biggest loss, so two fixes on one block count once and a fix that only makes a block less comfortable
    still counts [inference -- mine]. The same rule is in fix-groups.py and fix-explorer.py."""
    up = [g for g in gains if g > 0]
    return max(up) if up else min(gains, default=0.0)


def comfort_share(net, mode, use, turns, cache=None, dist=None, per=None):
    """Comfort-weighted share of trip length: each block's feet x trips x its share comfortable (lib/comfort.py
    ComfortNetwork.score()), and a trip going straight through a corner at the block's far end takes the lower of the
    block's share and its crossings' (ComfortNetwork.crossing(), signals included), Bryan's weakest-link rule read
    block by block on each trip's shortest route [inference -- mine: the trip layer scores a whole route by its worst
    element; the explorer's trips are per-block use on shortest routes, so the rule applies at each block and its far
    corner]. A crossing the score leaves unscored (None) counts as comfortable, as the trip layer counts it. dist: each
    block's supervisor district (block_districts()); then the result is {None: the city's share, district: its share
    over its own blocks}. per, a list as long as the blocks, gets each block's comfort-weighted trip-feet."""
    B = net.B
    tot = val = 0.0
    dt, dv = collections.Counter(), collections.Counter()
    s = [0.0] * net.n
    for i, u in enumerate(use):
        if u:
            x = net.score(i, mode)
            s[i] = x or 0.0
            f = u * B["ft"][i]
            tot += f
            val += f * s[i]
            if per is not None:
                per[i] += f * s[i]
            if dist is not None:
                dt[dist[i]] += f
                dv[dist[i]] += f * s[i]
    for j, p, groups, t in turns:
        if not s[j]:
            continue
        c = 1.0
        for g in groups:
            k = (j, p, g)
            if cache is not None and k in cache:
                x = cache[k]
            else:
                x = net.crossing(mode, j, p, list(g)).get("share")
                if cache is not None:
                    cache[k] = x
            if x is not None:
                c = min(c, x)
        if c < s[j]:
            val -= B["ft"][j] * t * (s[j] - c)
            if per is not None:
                per[j] -= B["ft"][j] * t * (s[j] - c)
            if dist is not None:
                dv[dist[j]] -= B["ft"][j] * t * (s[j] - c)
    if dist is not None:
        out = {d: dv[d] / dt[d] for d in dt if d is not None and dt[d]}
        out[None] = val / tot
        return out
    return val / tot


def block_districts(streets):
    """Each block's supervisor district ("District 1" to "District 11", the explorer's names), by the middle point of
    its drawn line (streets.json lines, offsets in 1e-5 degrees) in DataSF cqbw-m5m3's 2022 lines
    (site/data/supervisor-districts.json); None where the point falls in no district or in two."""
    import pip
    S = json.load(open(DISTRICTS, encoding="utf-8"))
    idx = pip.PolygonIndex([("District %d" % int(x["district"]), x["coords"]) for x in S["districts"]])
    L = streets["lines"]
    out, k, cx, cy = [], 0, 0, 0
    for n_ in L["n"]:
        pts = []
        for _ in range(n_):
            cx += L["d"][k]
            cy += L["d"][k + 1]
            k += 2
            pts.append((cx / 1e5, cy / 1e5))
        a, b = pts[(len(pts) - 1) // 2], pts[len(pts) // 2]
        hit = idx.at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
        out.append(hit[0] if len(hit) == 1 else None)
    if len(out) != len(streets["blocks"]["cnn"]):
        raise SystemExit("outcomes.py: streets.json has %d lines for %d blocks" % (len(out), len(streets["blocks"]["cnn"])))
    return out


def touched(today, kw, n):
    """The blocks a fix state changes, for its district cost share: the blocks it changes or the blocks at the corners it
    changes; a citywide traffic cut, every block."""
    if kw.get("traffic", 1.0) != 1.0:
        return set(range(n))
    out = set(kw.get("factor", {})) | set(kw.get("cut", {})) | set(kw.get("rel", {})) | set(kw.get("lanes", {}))
    out |= set(kw.get("separated", ())) | set(kw.get("hard", ())) | set(kw.get("slow_on", ()))
    for a in ("signal", "walk_signal", "allway", "excl_ped", "ntor", "prot_left"):
        for p in kw.get(a, ()):
            out.update(today.at[p])
    return out


def comfort_state(today, kw, mode):
    """ComfortNetwork for one fix state: kw holds factor {i: f} or traffic (every block), separated [i], hard [i]
    (separated with a rigid barrier, EMC's 80%), slow_on [i] and slow_cut, cut {i: mph off the 85th percentile} or rel
    {i: share off}, lanes {i: (lanes, lanes a direction)}, signal, walk_signal, allway, excl_ped, ntor, prot_left
    (corner sets). A cut in the 85th percentile scales the block's speeds, mean and 85th, by the same proportion
    [inference -- mine]."""
    n, B = today.n, today.B
    fac = [kw.get("traffic", 1.0)] * n
    for i, f in kw.get("factor", {}).items():
        fac[i] *= f
    spd = None
    if kw.get("cut") or kw.get("rel"):
        spd = [1.0] * n
        for i, c in kw.get("cut", {}).items():
            s85 = today.stop_s85(i)[0]
            spd[i] = max(0.0, (s85 - c) / s85) if s85 > 0 else 1.0
        for i, r in kw.get("rel", {}).items():
            spd[i] *= 1.0 - r
    sep = sorted(set(kw.get("separated", ())) | set(kw.get("hard", ())))
    net = today.with_changes(factor=fac, separated=sep, slow_on=kw.get("slow_on", ()),
                             slow_cut_mph=kw.get("slow_cut", 0.0), speed_factor=spd)
    if kw.get("hard"):
        bw = dict(net.bikeways)
        for i in kw["hard"]:
            r = dict(bw[B["cnn"][i]])
            m = dict(r["m"])
            m["1"] = m.get("1", 0.0) + m.pop("4", 0.0)
            r["m"] = m
            bw[B["cnn"][i]] = r
        net.bikeways = bw
    if kw.get("lanes"):
        B2 = dict(B)
        B2["lanes"], B2["dir"] = list(B["lanes"]), list(B["dir"])
        vol = dict(net.vol)
        for i, (ln, d) in kw["lanes"].items():
            if i not in vol:   # a block with no figure keeps today's traffic, not its class's per-lane median
                vol[i] = today.mot(i) * fac[i]
            B2["lanes"][i], B2["dir"][i] = ln, d
        net.B, net.vol = B2, vol
    sig = set(kw.get("signal", ())) | (set(kw.get("walk_signal", ())) if mode == "walk" else set())
    if sig:
        net.signal = today.signal | sig
    if kw.get("allway"):
        net.stopped = today.stopped | {(k, p) for p in kw["allway"] for k in today.at[p] if not today.walk_role[k]}
    for a in ("excl_ped", "prot_left"):
        if kw.get(a):
            setattr(net, a, set(kw[a]))
    if kw.get("ntor"):
        net.ntor = today.ntor | set(kw["ntor"])
    return net


def comfort_kw(C, dist=None):
    """{fix: q -> fix state}: each fix's change at estimate q (0 low, 1 mid, 2 high) in the form comfort_state()
    takes, on the blocks and corners calm_fixes() places it on; a "scale" key is the share of those blocks the fix is
    priced on. trips-connected.py builds its scenarios from the same states."""
    B, n = C.B, C.n
    place = C.place
    cells, slow = set(place["ltn_cell"]), set(place["slow_street"])
    hin, lim20 = set(place["hin"]), set(place["limit20"])
    blocks = lambda test: [i for i in range(n) if not C.walk_role[i] and test(i)]  # noqa: E731
    node_blocks = lambda nodes: sorted({k for p in nodes for k in C.at[p]})  # noqa: E731
    main_ = lambda i: B["cls"][i] in (2, 3, 4)  # noqa: E731
    main_open = blocks(lambda i: main_(i) and not C.sep[i])
    unsig = {p for p, bl in C.at.items() if len(bl) >= 3 and p not in C.signal}
    stopped_nodes = {p for (_, p) in C.stopped}
    partial = {p for p in unsig if p in stopped_nodes and not all((k, p) in C.stopped for k in C.at[p])}
    uncontrolled = {p for p in unsig if p not in stopped_nodes}
    art = lambda k: B["cls"][k] in (2, 3)  # noqa: E731
    art_unsig = {p for p in unsig if any(art(k) for k in C.at[p])}
    signals = {p for p in C.signal if len(C.at[p]) >= 1}
    art_sig = {p for p in signals if any(art(k) for k in C.at[p])}
    local_unsig = {p for p in unsig if all(B["cls"][k] == 5 for k in C.at[p])}
    local_open = local_unsig & uncontrolled
    bumps = set(C.inputs.get("humped", ()))
    unhumped = lambda i: B["cnn"][i] not in bumps  # noqa: E731
    over20 = lambda i: B["mph"][i] > 20  # noqa: E731
    hin_idx = blocks(lambda i: B["cnn"][i] in hin)
    car_trips_day = LEVER_IN["trips_a_weekday"] * LEVER_CAR_SHARE
    lc = ltn_corridors.corridors(B, SR.ROLES, place, bumps)
    slowed, hump_set = [i for i in lc["filter_slowed"] if not C.walk_role[i]], set(lc["humps"])
    cell_idx = blocks(lambda i: B["cnn"][i] in cells)
    hier_idx = blocks(lambda i: B["cls"][i] == 5 and not B["muni"][i] and B["cnn"][i] not in hin)
    lm_set = set(place.get("local_main", ()))
    lm_idx = blocks(lambda i: B["cnn"][i] in lm_set)
    sr = local_mains.load()
    lm_par = [j for j in local_mains.parallel(sr, lm_idx, dist or local_mains.districts(sr)) if B["cnn"][j] not in lm_set]
    slow_new = blocks(lambda i: B["cnn"][i] in cells and B["cnn"][i] not in slow and B["dir"][i] < 2 and B["mph"][i] <= 25)
    diet_idx = blocks(lambda i: main_(i) and B["dir"][i] == 2)
    res25 = lambda i: B["mph"][i] == 25 and B["cls"][i] == 5  # noqa: E731
    res_all = lambda i: B["cls"][i] == 5  # noqa: E731
    hin_fast = lambda i: B["cnn"][i] in hin and B["cnn"][i] not in lim20 and B["mph"][i] > 25  # noqa: E731

    def cut(idx, eff, q, drop=None):
        if "per_mph" in eff:
            return {"cut": {i: eff["per_mph"][q] * drop(i) for i in idx}}
        if "mph" in eff:
            return {"cut": {i: eff["mph"][q] for i in idx}}
        return {"rel": {i: eff["rel"][q] for i in idx}}

    def ltn_kw(q, humps=False):
        c = cut(slowed, FILTERS, q)["cut"]
        if humps:
            for i in hump_set:
                c[i] = max(c.get(i, 0.0), HUMP["mph"][q])
        return {"factor": {i: FILTER_TRAFFIC["ltn"][0] for i in cell_idx}, "cut": c}

    plan_s = blocks(lambda i: B["plan"][i] == "S" and not C.sep[i])   # the unbuilt separated miles the card prices
    K = {
        "quick-build-separated-lane": lambda q: {"separated": plan_s},
        "curb-protected-bike-lane": lambda q: {"hard": main_open},
        "quick-build-separated-lane-curb": lambda q: {"hard": plan_s},
        LTN_ID: lambda q: ltn_kw(q),
        LTN_PACKAGE_ID: lambda q: ltn_kw(q, True),
        "street-hierarchy-through-network": lambda q: {"factor": {i: FILTER_TRAFFIC["hierarchy"][0] for i in hier_idx}},
        FID_LOCAL_MAIN: lambda q: {"factor": {**{j: LOCAL_MAIN_PARALLEL[q] for j in lm_par},
                                              **{i: LOCAL_MAIN_TRAFFIC[q] for i in lm_idx}}},
        "slow-streets-network": lambda q: {"slow_on": slow_new, "slow_cut": SLOW["mph"][q],
                                           "factor": {i: FILTER_TRAFFIC["slow"][0] for i in slow_new}, "scale": 0.1},
        "lane-reduction-road-diet": lambda q: dict(cut(diet_idx, DIET, q), lanes={i: (B["lanes"][i] // 2, 1) for i in diet_idx}),
        "twenty-mph-every-street-state-law": lambda q: cut(blocks(over20), SIGNS, q, lambda i: B["mph"][i] - 20),
        "lower-speed-limits": lambda q: cut(blocks(hin_fast), SIGNS, q, lambda i: 5),
        "citywide-default-20mph": lambda q: cut(blocks(lambda i: B["mph"][i] == 25), SIGNS, q, lambda i: 5),
        "neighbourhood-signed-20mph-zones": lambda q: cut(blocks(res25), SIGNS, q, lambda i: 5),
        "area-wide-engineered-20mph-zones": lambda q: cut(blocks(lambda i: res25(i) and unhumped(i)), HUMP, q),
        "vertical-calming-residential": lambda q: cut(blocks(lambda i: res_all(i) and unhumped(i)), HUMP, q),
        "lane-narrowing-same-lanes": lambda q: cut(blocks(main_), NARROW, q),
        "raised-crosswalk-or-intersection": lambda q: cut(node_blocks(unsig), RAISED, q),
        "mini-roundabout-traffic-circle": lambda q: cut(node_blocks(local_open), CIRCLE, q),
        "citywide-signal-retiming-safe-speed": lambda q: cut([k for k in node_blocks(art_sig) if art(k)], RETIME, q),
        "citywide-speed-camera-network": lambda q: dict(cut(hin_idx, CAMERA, q), scale=(320, 530, 740)[q] / max(1, len(hin_idx))),
        "fixed-speed-cameras": lambda q: dict(cut(hin_idx, CAMERA, q), scale=33 / max(1, len(hin_idx))),
        "all-way-stop-conversion": lambda q: {"allway": partial},
        "new-traffic-signal": lambda q: {"signal": art_unsig},
        "pedestrian-hybrid-beacon": lambda q: {"walk_signal": art_unsig},
        "exclusive-pedestrian-phase": lambda q: {"excl_ped": signals},
        "no-turn-on-red": lambda q: {"ntor": signals},
        "protected-left-turn-phase": lambda q: {"prot_left": art_sig},
    }
    for fid in sorted(MODE_SHIFT):
        c = MODE_SHIFT[fid]
        K[fid] = (lambda c: lambda q: {"traffic": 1 - c[q] / car_trips_day / WEEKDAYS_A_YEAR})(c)
    # A circulation plan moves through traffic off the sector streets onto the main roads around them (Stad Gent,
    # Evaluatierapport Circulatieplan 2019, Tabel 4-2 and 4-3: sector streets' peak traffic -37%), so its car-trip cut
    # lowers traffic on residential streets only, not on main roads [inference -- mine]
    if CIRC_ID in MODE_SHIFT:
        res_idx = blocks(lambda i: B["cls"][i] == 5)
        K[CIRC_ID] = (lambda c: lambda q: {"factor": {i: 1 - c[q] / car_trips_day / WEEKDAYS_A_YEAR for i in res_idx}})(MODE_SHIFT[CIRC_ID])
    return K


def comfort_fixes(C, uses, turns, only=None, dist=None, per_block=None):
    """(today {mode: share}, {fix: {"bike", "walk", "mean", "rule"}}, {fix: {"low", "high"}}, {district: {fix: [bike,
    walk, mean, low, high, cost share]}}): each fix's change in comfort_share(), in points, on the blocks and corners
    calm_fixes() places it on (comfort_kw()), and the same inside each supervisor district (dist: block_districts()),
    where its cost share is the district's share of the feet of the blocks it changes [inference -- mine]."""
    today = CF.load()
    if today.B["cnn"] != C.B["cnn"]:
        raise SystemExit("outcomes.py: lib/comfort.py's blocks differ from streets.json")
    B, n = C.B, C.n
    K = comfort_kw(C, dist)
    base_net = today.with_changes()
    caches = {m: {} for m in uses}
    pb = {m: [0.0] * n for m in uses}
    base_d = {m: comfort_share(base_net, m, uses[m], turns[m], caches[m], dist or [None] * n, pb[m]) for m in uses}
    if per_block is not None:   # comfort-weighted trip-feet per block, today and with each fix at its middle estimate
        per_block.update({"_base": pb, "_scale": {}, "_tot": {m: sum(u * B["ft"][i] for i, u in enumerate(uses[m]) if u) for m in uses}})
    base = {m: base_d[m][None] for m in uses}
    names = sorted({d for d in (dist or ()) if d is not None}, key=lambda d: int(d.split()[-1]))
    out, ranges, by_d = {}, {}, {d: {} for d in names}
    for fid in sorted(K):
        if only is not None and fid not in only:
            continue
        res, res_d = [], []
        for q in (1, 0, 2):
            kw = K[fid](q)
            sc = kw.pop("scale", 1.0)
            pf = {m: [0.0] * n for m in uses} if (per_block is not None and q == 1) else {m: None for m in uses}
            sh = {m: comfort_share(comfort_state(today, kw, m), m, uses[m], turns[m], None, dist or [None] * n, pf[m]) for m in uses}
            if per_block is not None and q == 1:
                per_block[fid] = pf
                if sc != 1.0:
                    per_block["_scale"][fid] = sc
            pts = {m: round(100 * sc * (sh[m][None] - base[m]), 3) for m in uses}
            pts["mean"] = round((pts["bike"] + pts["walk"]) / 2, 3)
            res.append(pts)
            res_d.append({d: {m: 100 * sc * (sh[m].get(d, 0.0) - base_d[m].get(d, 0.0)) for m in uses} for d in names})
            if q == 1:
                tb = touched(today, kw, n)
                tft = sum(B["ft"][i] for i in tb) or 1.0
                share = {d: sum(B["ft"][i] for i in tb if dist[i] == d) / tft for d in names}
        out[fid] = res[0]
        lo, hi = sorted((res[1]["mean"], res[2]["mean"]))
        ranges[fid] = {"low": min(lo, res[0]["mean"]), "high": max(hi, res[0]["mean"])}
        for d in names:
            mean = [(r[d]["bike"] + r[d]["walk"]) / 2 for r in res_d]
            by_d[d][fid] = [round(res_d[0][d]["bike"], 3), round(res_d[0][d]["walk"], 3), round(mean[0], 3),
                            round(min(mean), 3), round(max(mean), 3), round(share[d], 4)]
    return base, out, ranges, by_d


LEVER_IN = {}
LEVER_CAR_SHARE = 0.0
MODE_SHIFT = {}


def health(fix, lever):
    ms = fix.get("mode_shift")
    if not ms or not any((ms.get("mix") or {}).get(m) for m in ("walk", "bike")):
        return None
    deaths, minutes = {}, {}
    for j, q in enumerate(Q):
        d = mins = 0.0
        for m in ("walk", "bike"):
            share = (ms.get("mix") or {}).get(m, 0)
            if not share:
                continue
            trips = ms["car_trips_removed_a_year"][q] * share
            per_week = trips * lever["inputs"]["shifted_trip_miles"][m][q] / SPEED_MPH[m] * 60 / 52 * ADULT_SHARE[j]
            mins += per_week
            d += per_week / REF_MIN_WEEK[m] * (1 - RR[m][j]) * MORT[m]
        deaths[q], minutes[q] = round(d, 3), round(mins)
    return {"deaths_avoided": deaths, "value": {q: round(deaths[q] * VSL) for q in Q},
            "active_minutes_a_week": minutes, "mix": {m: ms["mix"].get(m, 0) for m in ("walk", "bike")}}


def checks(streets, commutes, raw_commute, cal, place, heal, base):
    """Stop on a failed check; nothing is written."""
    errs = []
    summ = json.load(open(SUMMARY, encoding="utf-8"))
    tls = summ.get("trip_low_share") or {}
    for m in ("bike", "walk"):
        want = (tls.get(m) or {}).get("today")
        if want is None or abs(raw_commute[m] - want) > 0.0005:   # commutes, before the cutoff: the Street Roles Map's figure
            errs.append("today's commute %s share %.4f does not match summary.json's %s" % (m, raw_commute[m], want))
    n = len(streets["blocks"]["cnn"])
    for m in ("bike", "walk"):
        if len(commutes["use"][m]) != n:
            errs.append("commutes.json use.%s has %d entries for %d blocks" % (m, len(commutes["use"][m]), n))
    cn = set(streets["blocks"]["cnn"])
    for k in ("ltn_cell", "hin"):
        hit = sum(1 for c in place[k] if c in cn) / max(1, len(place[k]))
        if hit < 0.95:
            errs.append("only %.0f%% of fix-reach's %s blocks are in streets.json" % (100 * hit, k))
    for fid, v in cal.items():
        if v["bike"] < -1e-9 or v["walk"] < -1e-9:
            errs.append("%s makes routes less calm" % fid)
    for m, v in base.items():
        if not 0 < v < 1:
            errs.append("calm share today for %s is %s" % (m, v))
    for fid, h in heal.items():
        d = h["deaths_avoided"]
        if not (0 <= d["low"] <= d["mid"] <= d["high"]):
            errs.append("%s: deaths avoided not ordered low <= mid <= high: %s" % (fid, d))
    if errs:
        sys.exit("outcomes.py checks failed:\n  " + "\n  ".join(errs))


def stack_union(per_block, ids):
    """A stack's comfort share with its fixes unioned block by block (union_gain()), from the unrounded figures."""
    out = {}
    for m in ("bike", "walk"):
        base, gains = per_block["_base"][m], {}
        for fid in ids:
            if fid not in per_block or fid.startswith("_"):
                continue
            sc = per_block["_scale"].get(fid, 1.0)
            for i, (c, c0) in enumerate(zip(per_block[fid][m], base)):
                if abs(c - c0) > 1e-9:
                    gains.setdefault(i, []).append(sc * (c - c0))
        out[m] = (sum(base) + sum(union_gain(g) for g in gains.values())) / per_block["_tot"][m]
    return out


def calm_blocks(per_block, B):
    """calm-blocks.json: each fix's change in comfort-weighted trip-feet a day on each block it changes, at the middle
    estimate, so a stack can union fixes block by block (union_gain())."""
    fixes = {}
    for fid in sorted(k for k in per_block if not k.startswith("_")):
        sc = per_block["_scale"].get(fid, 1.0)
        # to a tenth of a trip-foot, and never rounded to nothing: the union takes a block's biggest gain, or its
        # biggest loss only where no fix gains, so a tiny gain dropped here would flip the block to a loss
        fixes[fid] = {m: [[i, round(d, 1) or math.copysign(0.1, d)] for i, d in
                          ((i, sc * (c - c0)) for i, (c, c0) in enumerate(zip(per_block[fid][m], per_block["_base"][m])))
                          if abs(d) > 1e-9] for m in ("bike", "walk")}
    return {"about": "Comfort-weighted trip-feet a day each fix adds (or takes away) on each block it changes, at the "
                     "middle estimate (outcomes.py comfort_share(): the block's feet times its trips times its share "
                     "comfortable, less the trips whose crossing at its end is less comfortable, after the fix less today, "
                     "to a tenth of a trip-foot, never rounded to zero), already times the share of blocks a fix is priced on where it is priced on "
                     "a share. A block's index is its place in site/data/street-roles/streets.json's blocks columns. "
                     "A stack's share is today's comfort-weighted trip-feet plus, on each block, the biggest gain of any fix "
                     "in it (or, where no fix gains, the biggest loss), over all trip-feet.",
            "blocks": len(B["cnn"]),
            "today": {m: round(sum(per_block["_base"][m]), 1) for m in ("bike", "walk")},
            "trip_feet": {m: round(per_block["_tot"][m], 1) for m in ("bike", "walk")},
            "fixes": fixes}


def write_if_changed(path, text):
    old = open(path, encoding="utf-8").read() if os.path.exists(path) else None
    if text != old:
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)


def calm_network(streets, inputs):
    """The calm test's network today, as the crash fix explorer ranks on it and the Street Roles Map starts from:
    {"C": CalmNetwork with flex posts counting, "C_ex": the same with only hard separation counting, and the inputs
    it was built from}. inputs: calm-inputs.json with each mode's turns (trip_weights.with_turns())."""
    walk_over = CP.calm_cut(bikes=False)
    traffic = CP.traffic_tests()
    with open(CP.TRAFFIC_LAYER) as fh:
        lay = json.load(fh)
    k = lay["k"]
    layer = {}
    for r in lay["blocks"]:
        if r.get("peak") is not None:
            layer[r["cnn"]] = r["peak"]
        elif r.get("daily"):
            layer[r["cnn"]] = r["daily"] * k
    B = streets["blocks"]
    roles = [SR.ROLES[r] for r in B["role"]]
    walk_stress = [SR.walk_stress(roles[i], {"s": B["mph"][i], "l": B["lanes"][i], "d": B["dir"][i], "p": B["plan"][i],
                                             "m": B["muni"][i]}, False) for i in range(len(B["cnn"]))]
    xv = CALM.crossing_volumes(B, traffic, layer)
    pairs = CALM.divided_pairs(B, lay["blocks"])   # a divided street's crossing counts the pair's volume once
    # Bryan, by voice 2026-11-29: a physically separated bikeway (flex posts or better, not paint) is calm for biking
    # whatever the traffic and speed beside it, its corners still tested. The separated blocks are the extended bikeway
    # data's Class I and IV (CP.separated_today()); a Class I block there counts, and a Class IV block counts when
    # SFMTA's network rows for it all carry posts, curb, concrete or parking separation (lib/calm.py separated_calm()).
    # C_ex is the sensitivity in which only curb, concrete, parking or off-street separation counts.
    separated = CP.separated_today()
    with open(CP.BIKEWAYS) as fh:
        class_one = {str(k_).split(".")[0] for k_, v in json.load(fh)["blocks"].items() if "1" in v.get("m", {})}
    with open(BIKE_NETWORK, encoding="utf-8") as fh:
        net_rows = json.load(fh)["records"]
    ok_posts, net_sep = CALM.separated_calm(net_rows)
    ok_hard, _ = CALM.separated_calm(net_rows, posts=False)
    sep_posts = (class_one | (ok_posts & separated)) & separated
    sep_hard = (class_one | (ok_hard & separated)) & separated
    over_for = lambda keep: {c: v for c, v in walk_over.items() if c not in keep}  # noqa: E731
    C = CALM.CalmNetwork(B, B["today"], walk_stress, [r == "walk" for r in roles], (over_for(sep_posts), walk_over),
                         separated, inputs, xv, low=SR.LOW, sep_calm=sep_posts, pairs=pairs)
    C_ex = CALM.CalmNetwork(B, B["today"], walk_stress, [r == "walk" for r in roles], (over_for(sep_hard), walk_over),
                            separated, inputs, xv, low=SR.LOW, sep_calm=sep_hard, pairs=pairs)
    C.posts_ok, C_ex.posts_ok = True, False
    return {"C": C, "C_ex": C_ex, "walk_over": walk_over, "traffic": traffic, "layer": layer, "separated": separated,
            "class_one": class_one, "net_sep": net_sep, "sep_posts": sep_posts, "sep_hard": sep_hard, "over_for": over_for,
            "walk_stress": walk_stress, "roles": roles}


def prepare():
    """The inputs every fix state is built from: {"streets", "inputs", "place", "fm", "lever", "N" (calm_network())},
    with LEVER_IN, LEVER_CAR_SHARE and MODE_SHIFT set. main() and trips-connected.py start here."""
    global LEVER_IN, LEVER_CAR_SHARE
    streets = json.load(open(STREETS, encoding="utf-8"))
    inputs = trip_weights.with_turns(json.load(open(INPUTS, encoding="utf-8")))
    place = json.load(open(os.path.join(PROFILES, "fix-reach.json"), encoding="utf-8"))["place_blocks"]
    fm = json.load(open(os.path.join(PROFILES, "fix-map.json"), encoding="utf-8"))
    lever = json.load(open(LEVER, encoding="utf-8"))
    LEVER_IN = lever["inputs"]
    LEVER_CAR_SHARE = lever["car_share_today"] / 100
    own_rule = {LTN_ID, LTN_PACKAGE_ID, "quick-build-separated-lane", "street-hierarchy-through-network", "slow-streets-network"}
    MODE_SHIFT.clear()
    for f in fm["fixes"]:
        ms = f.get("mode_shift") or {}
        c = ms.get("car_trips_removed_a_year")
        if c and c.get("mid") and f["id"] not in own_rule:
            MODE_SHIFT[f["id"]] = (c["low"], c["mid"], c["high"])
    N = calm_network(streets, inputs)
    N["C"].place = N["C_ex"].place = place
    return {"streets": streets, "inputs": inputs, "place": place, "fm": fm, "lever": lever, "N": N}


def main():
    P = prepare()
    streets, inputs, place, fm, lever, N = P["streets"], P["inputs"], P["place"], P["fm"], P["lever"], P["N"]
    commutes = json.load(open(COMMUTES, encoding="utf-8"))
    C, C_ex, walk_over, traffic, separated = N["C"], N["C_ex"], N["walk_over"], N["traffic"], N["separated"]
    class_one, net_sep, sep_posts, sep_hard, over_for = N["class_one"], N["net_sep"], N["sep_posts"], N["sep_hard"], N["over_for"]
    B = streets["blocks"]
    commute = {m: commutes["use"][m] for m in ("bike", "walk")}
    all_use = trip_weights.use()
    trips = {m: all_use[m] for m in ("bike", "walk")}   # the trip weighting the fixes are ranked on: every trip
    turns = {m: C.turns(m) for m in ("bike", "walk")}

    # today's share under each step of the definition
    raw_w = {"bike": [1.0 if v is not None and v <= SR.LOW else 0.0 for v in C.bk_raw],
             "walk": [1.0 if v is not None and v <= SR.LOW else 0.0 for v in C.wk_raw]}
    vol_w = {m: C.weights(m, speed=False) for m in ("bike", "walk")}
    spd_w = {m: C.weights(m) for m in ("bike", "walk")}
    hits = {m: C.hits(m, turns[m], {}) for m in ("bike", "walk")}
    v95 = C.v95()
    kind85 = C.kind
    _, d95 = C._speed_kinds(v95)
    p95_w = {m: C.weights(m, v=v95, dist=d95) for m in ("bike", "walk")}
    C.kind = kind85
    pct = lambda x: round(100 * x, 2)  # noqa: E731
    raw_commute = {m: round(low_share(B, commute[m], raw_w[m]), 4) for m in ("bike", "walk")}
    both = lambda f: {m: pct(f(m)) for m in ("bike", "walk")}  # noqa: E731
    steps = [
        ["Bike Comfort Index or speed and lanes only", both(lambda m: low_share(B, trips[m], raw_w[m]))],
        ["and under 100 cars at the peak hour", both(lambda m: low_share(B, trips[m], vol_w[m]))],
        ["and, biking only, an 85th percentile speed of 20 mph or less", both(lambda m: low_share(B, trips[m], spd_w[m]))],
        ["and calm crossings", both(lambda m: low_share(B, trips[m], spd_w[m], hits[m]))],
        ["with the 95th percentile in place of the 85th", both(lambda m: low_share(B, trips[m], p95_w[m], hits[m]))],
    ]

    # the pools unmeasured blocks draw on: the headline bands by length and by the volume crossing_volumes() gives (a
    # count, else the traffic layer's model or estimate); "len" leaves volume out; "hump_cut" pools humped blocks with
    # the rest and cuts them SF's 5.3 mph
    def variant(name):
        if name == "len":
            C.use_strata("len")
            st = {}
        else:
            C.use_strata("len_vol", hump_pool=False)
            st = {"cut": {i: HUMP["mph"][1] for i in range(C.n) if C.humped[i] and C.v85[i] is None}}
        r = {m: low_share(B, trips[m], C.weights(m, st=st), hits[m]) for m in ("bike", "walk")}
        C.use_strata("len_vol")
        return r
    alt = {k_: variant(k_) for k_ in ("len", "hump_cut")}
    walk_sp = low_share(B, trips["walk"], C.weights("walk", speed=True), hits["walk"])
    base_ex = {m: low_share(B, trips[m], C_ex.weights(m), C_ex.hits(m, turns[m], {})) for m in ("bike", "walk")}
    res_pass = lambda i: C.v85[i] is not None and C.vsrc[i] == "count" and B["cls"][i] == 5 and C.peak_b[i] is None \
        and C.peak_w[i] is None and C._volume_band(i) != CALM.BUSY  # noqa: E731
    pool = [C.v85[i] for i in range(C.n) if res_pass(i) and not C.humped[i]]
    hpool = [C.v85[i] for i in range(C.n) if C.v85[i] is not None and C.vsrc[i] == "count" and B["cls"][i] == 5 and C.humped[i]]
    at = lambda xs, m: round(sum(1 for x in xs if x <= m + 1e-9) / len(xs), 3)  # noqa: E731
    cliff = {str(m): at(pool, m) for m in (20, 22, 25)}
    hump_check = {"humped_counted": len(hpool), "humped_share_20_or_less": at(hpool, CALM_MPH),
                  "unhumped_counted": len(pool), "unhumped_share_after_cut": at(pool, CALM_MPH + HUMP["mph"][1])}

    stack_ids = {k_: [x["id"] for x in v["steps"]] for k_, v in fm["stacks"].items() if k_ in STACK_KEYS}
    base, cal, unders, ranges = calm_fixes(C, trips, turns)
    sep_ids = ("quick-build-separated-lane", "curb-protected-bike-lane")
    _, cal_ex, _, _ = calm_fixes(C_ex, trips, turns, only=sep_ids)
    # The separated lanes' band (studies.json: cicchino-2020-protected-lane-types, monsere-2014-green-lanes-comfort,
    # dixon-2023-separated-lane-cmfs): the low is calm_if_hard_only, the reading Cicchino et al. 2020 supports (light
    # separation, posts among it, no safer than a major road with no lane); the mid and high are Bryan's rule that flex
    # posts count, which Monsere et al. 2014 (riders rate posts near curbs) supports. A curb-protected lane counts in
    # both, so its band is only the speed pools' spread below.
    for fid in sep_ids:
        ranges[fid] = {"low": min(ranges[fid]["low"], cal_ex[fid]["mean"]), "high": max(ranges[fid]["high"], cal_ex[fid]["mean"])}
    cal["quick-build-separated-lane"]["rule"] += (
        ". The low, %.1f points, is the reading in which flex posts don't count, as Cicchino et al. 2020 found light "
        "separation no safer than a major road with no lane; the middle and high count them, since riders rate posts "
        "near the curb as calmer (Monsere et al. 2014)" % cal_ex["quick-build-separated-lane"]["mean"])
    cal["curb-protected-bike-lane"]["rule"] += (
        ". A curb counts in every reading; the range runs to %.1f points where only curb, concrete, parking or "
        "off-street separation counts today. No source we have says how many riders would switch to main streets" % cal_ex["curb-protected-bike-lane"]["mean"])
    for fid in sep_ids:
        cal[fid]["rule"] += (". A signal counts as a calm crossing and turns aren't scored, so a busy intersection along "
                             "the lane is mostly not tested")
    for k_ in ("len", "hump_cut"):   # the bikeways' only spread is the pool their blocks' speed comes from
        if k_ == "len":
            C.use_strata("len")
        else:
            C.use_strata("len_vol", hump_pool=False)
        _, cal_k, _, _ = calm_fixes(C, trips, turns, only=sep_ids)
        C.use_strata("len_vol")
        for fid in sep_ids:
            ranges[fid] = {"low": min(ranges[fid]["low"], cal_k[fid]["mean"]), "high": max(ranges[fid]["high"], cal_k[fid]["mean"])}
    _, cal_sp, _, ranges_sp = calm_fixes(C, trips, turns, walk_speed=True)
    hi = dict(FILTER_TRAFFIC, ltn=(FILTER_HIGH["ltn"], ""), hierarchy=(FILTER_HIGH["hierarchy"], ""))
    _, cal_hi, unders_hi, _ = calm_fixes(C, trips, turns, hi)
    cells = set(place["ltn_cell"])
    lcor = ltn_corridors.corridors(B, SR.ROLES, place, C.inputs.get("humped", ()))
    tested = sum(1 for c in cells if c in traffic)
    heal = {}
    for f in fm["fixes"]:
        h = health(f, lever)
        if h:
            heal[f["id"]] = h
    checks(streets, commutes, raw_commute, cal, place, heal, base)
    # The calm routes figure the explorer ranks on: lib/comfort.py's continuous score (COMFORT above). The pass or fail
    # calm test stays beside it as calm_passfail, the summary figure.
    per_block = {}
    cbase, ccal, cranges, cdist = comfort_fixes(C, trips, turns, dist=block_districts(streets), per_block=per_block)
    per_block.pop("quick-build-separated-lane-curb", None)
    open_mi = sum(B["ft"][i] for i in range(C.n) if not C.walk_role[i] and B["cls"][i] in (2, 3, 4) and not C.sep[i]) / 5280
    comfort_calm = {}
    curb = ccal.pop("quick-build-separated-lane-curb")
    cranges.pop("quick-build-separated-lane-curb")
    for d_ in cdist.values():
        d_.pop("quick-build-separated-lane-curb", None)
    for fid, v in ccal.items():
        rule = COMFORT_RULE.get(fid)
        if rule is None:
            rule = cal[fid]["rule"] if fid in MODE_SHIFT else ""
        if "%.0f" in rule:
            rule = rule % open_mi
        comfort_calm[fid] = dict(v, rule=rule)
        if "cost_share" in cal.get(fid, {}):
            comfort_calm[fid]["cost_share"] = cal[fid]["cost_share"]
    comfort_calm["quick-build-separated-lane"]["curb"] = curb["mean"]   # the merged card's curb-protected line
    for fid, v in comfort_calm.items():
        if not v["rule"]:
            sys.exit("outcomes.py: %s has a comfort figure but no rule text" % fid)
        if not (cranges[fid]["low"] <= v["mean"] + 1e-9 and v["mean"] <= cranges[fid]["high"] + 1e-9):
            sys.exit("outcomes.py: %s comfort range does not hold its middle" % fid)
    # The figure the explorer ranks on: trips possible on calm streets (trips-connected.py, Mekuria, Furth and Nixon's
    # percent trips connected at the comfort score's 70% line), on the same fix states as the comfort figure, whose
    # rule text it keeps. The comfort figure stays beside it as "comfort".
    tc = json.load(open(TRIPS_CONNECTED, encoding="utf-8"))
    for p_ in (trip_weights.PAIRS, trip_weights.USE):
        if hashlib.sha256(open(p_, "rb").read()).hexdigest() != tc["inputs"].get(os.path.basename(p_)):
            sys.exit("outcomes.py: %s changed since trips-connected.json was built; rerun trips-connected.py" % os.path.basename(p_))
    if set(tc["fixes"]) != set(comfort_calm) | {"quick-build-separated-lane-curb"}:
        sys.exit("outcomes.py: trips-connected.json's fixes differ from the comfort figure's; rerun trips-connected.py")
    trips_calm = {}
    for fid, v in comfort_calm.items():
        t = {k_: tc["fixes"][fid][k_] for k_ in ("bike", "walk", "mean", "trips_bike", "trips_walk")}
        trips_calm[fid] = dict(t, rule=v["rule"], **{k_: v[k_] for k_ in ("cost_share",) if k_ in v})
    trips_calm["quick-build-separated-lane"]["curb"] = tc["fixes"]["quick-build-separated-lane-curb"]["mean"]
    trips_dist = {d_: {fid: x + [cdist[d_][fid][5]] for fid, x in v.items() if fid in comfort_calm}
                  for d_, v in tc["districts"].items()}
    not_sized = dict(NOT_SIZED, **COMFORT_NOT_SIZED)
    speed_meas = sum(1 for v in C.v85 if v is not None)
    kinds = {" ".join(k_): {"measured": len(v), "share_20_or_less": round(sum(1 for x in v if x <= CALM_MPH) / len(v), 3),
                            "median": v[len(v) // 2]} for k_, v in sorted(C.dist.items()) if len(v) >= SPEED_MIN}
    fixes_ids = {f["id"] for f in fm["fixes"]}
    out = {
        "about": __doc__.split("\n")[0],
        "calm_today": {m: pct(base[m]) for m in ("bike", "walk")},
        "calm_today_range": {m: [pct(min(base[m], *(a[m] for a in alt.values()))), pct(max(base[m], *(a[m] for a in alt.values())))]
                             for m in ("bike", "walk")},
        "calm_today_pools": {k_: {m: pct(a[m]) for m in a} for k_, a in sorted(alt.items())},
        "calm_today_range_basis": "the headline pools unmeasured blocks with counted blocks of the same kind, length "
                                  "band and volume band (a count, else the traffic layer's estimate), humped blocks "
                                  "apart; len leaves the volume band out; hump_cut pools humped blocks with the rest "
                                  "less SF's 5.3 mph hump cut",
        "calm_if_hard_only": {"about": "sensitivity: only curb, concrete, parking-protected or off-street separation "
                                       "counts as calm whatever the traffic and speed; a lane with only flex posts faces "
                                       "the volume and speed tests",
                              "today": {m: pct(base_ex[m]) for m in ("bike", "walk")},
                              "fixes": {fid: cal_ex[fid] for fid in sep_ids}},
        "calm_separated": {"blocks": len(separated), "count": len(sep_posts), "hard_only": len(sep_hard),
                           "post_words": list(CALM.POST_BARRIER), "hard_words": list(CALM.HARD_BARRIER),
                           "class_iv_not_in_network": len({c for c in separated - class_one if c not in net_sep})},
        "calm_hump_check": hump_check,
        "calm_walk_with_speed": {"about": "sensitivity: walking held to the 85th percentile 20 mph test too, which "
                                          "Bryan's rule (2026-11-29) applies to biking only",
                                 "today": pct(walk_sp), "fixes": {fid: v["walk"] for fid, v in sorted(cal_sp.items())},
                                 "low": {fid: ranges_sp[fid]["low"] for fid in sorted(ranges_sp)}},
        "calm_speed_cliff": {"blocks": len(pool), "share_at_or_under": cliff,
                             "about": "residential counted blocks with no humps that pass the volume line: share with "
                                      "an 85th percentile at or under 20, 22 and 25 mph"},
        "calm_speed_span": inputs["speed_span"],
        "calm_speed_sources": {k_: inputs["sources"][k_] for k_ in ("speeds", "speeds_placed", "speed_blocks_counted", "slow_speeds", "humps")},
        "calm_steps": steps,
        "calm_cutoff": {"peak_hour_vehicles": CALM_PEAK, "day_vehicles": CP.CALM_DAY, "speed_85th_mph": CALM_MPH,
                        "stress": CUT_STRESS, "blocks_held_bike": len(over_for(sep_posts)), "blocks_held_walk": len(walk_over),
                        "blocks_with_speed": speed_meas, "speed_kinds": kinds, "crossing_delay_s": CROSS_DELAY,
                        "source": os.path.relpath(CP.TRAFFIC_LAYER, ROOT)},
        "filter_traffic": {k_: {"factor": v[0], "basis": v[1]} for k_, v in FILTER_TRAFFIC.items()},
        "filter_blocks_brought_under": unders,
        "ltn_corridors": {k_: round(v / 5280, 1) for k_, v in (("corridor_miles", lcor["corridor_ft"]), ("hump_miles", lcor["hump_ft"]))},
        "filter_tested": {"cell_blocks": len(cells), "with_a_count": tested},
        "calm_high": {fid: dict(cal_hi[fid], blocks_brought_under=unders_hi.get(fid)) for fid in sorted(FILTER_HIGH_FIXES)},
        "calm": trips_calm,
        "calm_range": {fid: tc["ranges"][fid] for fid in trips_calm},
        "calm_measure": "trips_connected",
        "trips_connected": {k_: tc[k_] for k_ in ("rule", "today", "today_by_district", "calm_blocks", "barred_moves",
                                                    "straight_moves")},
        "comfort": comfort_calm,
        "comfort_range": cranges,
        "comfort_today": {m: pct(cbase[m]) for m in ("bike", "walk")},
        "comfort_by_district": cdist,
        "calm_by_district": {"about": "per supervisor district: each fix's [bike, walk, mean, low, high] points of the "
                                      "trips starting in the district that are possible on calm streets, and the "
                                      "district's share of the feet of the blocks the fix changes, its cost share there",
                             "districts": trips_dist},
        "comfort_scramble": COMFORT_SCRAMBLE_SRC,
        "calm_passfail": cal,
        "calm_passfail_range": ranges,
        "calm_effects": {k_: v["src"] for k_, v in (("humps", HUMP), ("filters", FILTERS), ("signs", SIGNS), ("cameras", CAMERA), ("road diets", DIET),
                                                     ("retiming", RETIME), ("raised crossings", RAISED), ("circles", CIRCLE),
                                                     ("painted narrowing", NARROW),
                                                     ("Slow Streets", SLOW))},
        "calm_not_sized": {k_: v for k_, v in sorted(not_sized.items()) if k_ in fixes_ids and k_ not in comfort_calm},
        "calm_sources": CALM_SOURCES,
        "health": heal,
        "health_inputs": {"rr": RR, "ref_min_week": REF_MIN_WEEK, "speed_mph": {k_: round(v, 3) for k_, v in SPEED_MPH.items()},
                          "death_rate_per_100k": {k_: round(v * 1e5, 1) for k_, v in MORT.items()},
                          "adult_share": ADULT_SHARE, "vsl": VSL},
        "health_sources": HEAT_SOURCES,
        "calm_pool": {"length_bands_ft": list(CALM.LEN_BANDS), "volume_bands_vph": list(CALM.VOL_BANDS) + [CALM_PEAK]},
        "calm_trips": {m: all_use[m + "_trips"] for m in ("bike", "walk")},
    }
    # each stack with all its fixes, the block-by-block union the explorer draws, from the full per-block figures
    # rather than calm-blocks.json's rounded ones, so the explorer can check its own
    out["comfort_stack_check"] = {k_: {"union": {m: round(100 * v[m], 3) for m in ("bike", "walk")}}
                                  for k_, v in sorted((k_, stack_union(per_block, ids)) for k_, ids in stack_ids.items())}
    # the trips connected stacks: the pair-by-pair union the explorer draws, and every fix routed together
    out["calm_stack_check"] = tc["stacks"]
    write_if_changed(BLOCKS_OUT, json.dumps(calm_blocks(per_block, B), sort_keys=True, separators=(",", ":")) + "\n")
    text = json.dumps(out, indent=1, sort_keys=True, ensure_ascii=False) + "\n"
    old = open(OUT, encoding="utf-8").read() if os.path.exists(OUT) else None
    if text != old:
        with open(OUT, "w", encoding="utf-8") as f:
            f.write(text)
    print("comfort today (all trips): bike %.2f%%, walk %.2f%%; %d fixes move it" % (
        100 * cbase["bike"], 100 * cbase["walk"], sum(1 for v in ccal.values() if abs(v["mean"]) > 0.0005)))
    print("calm today (all trips): bike %.2f%%, walk %.2f%%; %d fixes with calm points, %d with health; wrote %s%s" % (
        100 * base["bike"], 100 * base["walk"], sum(1 for v in cal.values() if v["mean"] > 0), len(heal),
        os.path.relpath(OUT, ROOT), "" if text != old else " (unchanged)"))
    for k_, v in steps:
        print("  %-48s bike %6.2f%%  walk %6.2f%%" % (k_, v["bike"], v["walk"]))
    print("  walking with the speed test too %.2f%%; if only hard separation counted: bike %.2f%%; separated blocks counted %d (hard only %d) of %d" % (
        100 * walk_sp, 100 * base_ex["bike"], len(sep_posts), len(sep_hard), len(separated)))
    print("  pools: %s; hump check %s" % (out["calm_today_pools"], hump_check))
    print("  range over pools: bike %s, walk %s; cliff %s" % (out["calm_today_range"]["bike"], out["calm_today_range"]["walk"], cliff))


if __name__ == "__main__":
    main()
