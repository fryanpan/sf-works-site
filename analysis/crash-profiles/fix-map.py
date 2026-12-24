#!/usr/bin/env python3
"""Merge the crash-fix lanes into one map of SF crash groups to fixes, with people hurt and KSI avoided, cost per injury avoided and stacked packages.

Reads analysis/crash-profiles/fixes/lanes/*.json (critique.json is read for gaps
only; fill.json is applied last and overrides by id), merges records that are
the same treatment under different names (ALIASES), validates every record
against the schema in analysis/crash-profiles/fixes/README.md, joins SF counts
from out/crash-augment/profiles/results.json, and writes
out/crash-augment/profiles/fix-map.json.

Counting rules (each one is also in the README):

- People hurt and KSI people are the collision years results.json counts
  (crash-profiles.py's YEARS, 2018 to 2025), from size_families.families. A
  year is the count over the number of years.
- The lanes' target_share texts quote 2017 to 2024 counts, the window they
  were researched on. fixes/lane-counts.json holds those counts (written once
  from the 2017 to 2024 results.json with --freeze-lane-counts), so an "A of
  B" text whose B is a 2017 to 2024 group total is still read as the share
  A / B, and that share is applied to the current window's counts.
- An effect is normalised to a fraction r of the target crashes removed
  (positive is fewer): "% fewer" is r = v/100; "% change" is r = -v/100;
  a CMF, rate ratio, odds ratio or RR is r = 1 - v. Low, mid and high are
  re-sorted so low is the smallest cut.
- An effect is applied only where it is a crash or injury reduction: its unit
  must name a crash or injury outcome (not speeding, violations, yielding, an
  exponent or elasticity, a hazard, a share of crashes, or a per-trip injury
  odds ratio, NOT_A_REDUCTION), its applies_to must not say it is not one to use
  here (an emergency department sample, a rural design, DO_NOT_APPLY), and an
  effect that names one road user (pedestrian, cyclist) is applied only to that
  mode's groups. A fix whose rows left after that are all harmful, while a
  row was dropped for its unit, counts only a side effect of what its studies
  measured, and is not computable (side_effect_only). EFFECT_FROM_GROUP gives an entry the record's own value where
  its lane value is a manual one that is not about the group.
- Severity is read per value (value_scope): from the unit, and from the
  applies_to and source where they tie a value to a severity ("Mid: London KSI
  -12%", "(high: killed)", "pedestrian severe injuries (0.67)"). A value on
  killed or seriously injured only ("fatal and serious", "KSI", "killed", "crash
  deaths") applies to KSI people; an all-injury value applies to everyone hurt.
  For people hurt, a KSI-only value is replaced by the nearest smaller all-injury
  value of the same record; an effect with no all-injury value removes KSI
  people only, who are counted as people hurt avoided too.
- Reach: a fix listed in analysis/crash-profiles/fixes/reach.json takes each
  family pair's share from out/crash-augment/profiles/fix-reach.json (written
  by fix-reach.py): the group's people hurt (and KSI people) in the place the
  fix goes, within the entry's movement if it names one, over the group's
  total. reach.json can keep the lane's own share where it names a party or
  crash type and multiply it by the place's fraction ("text": "multiply"). Its
  units name SF's count of those places, which replaces UNITS for that fix, and
  its life_years fills a record that has none (Caltrans LRSM Expected Life).
- Target share, for every other fix, is read from the record's target_share text: an explicit
  "N% of the group" wins; else "A of B" where B is the group's people hurt (or
  KSI people) total; else the whole group where the text says so; else the
  movement's share from size_families when the entry names a movement. Text
  that matches none of these leaves the pair not computable.
- SF's own evidence (SF_EVIDENCE, from the whitepaper's outcomes section and
  methods-by-intervention note, 2026-11-24) sets the low end where a lane's low
  is more hopeful: no effect where SF's 95% range includes 1, else 1 - SF's
  ratio (20 mph blocks, corrected for selection, 1.10, so a low of a 10% rise).
  Where SF's check passes the test of the 2026-12-05 ruling (SF_MIDDLE: a
  comparison group that passes its placebo, windows of 2 years or more, an
  interval that could detect the study's middle, and no pandemic colouring),
  it sets the middle for people hurt instead, and the study's middle becomes
  their high. SF's checks count injury crashes of every severity, so KSI people
  keep the study's own values. Each pair records which it did.
- reach.json also nets out sites SF has already treated (treated: a fraction of
  the crashes reached and the units priced, or an exclusion in the place); a
  placed fix with no count says "most it could reach". Its cost replaces a
  lane's labour-only signal price, and its upkeep adds a yearly cost per unit.
- Counted crash by crash (Crashes, on fix-reach.py's crash records): each
  family entry reaches a set of crashes (a placed fix's place and movements; a
  text share's crashes the text names where a crash field records them, such as
  the at-fault party, the collision type, solo crashes or the street class, else
  the entry's movement, else the whole family, text_reach) and removes rho =
  share x r / f on each, f the fraction of the family's people those crashes
  hold, rho at most RHO_MAX (1, all of them) and with no floor, so a study's
  rise in crashes is applied in full. Each crash's KSI people and other people hurt
  are kept apart: a fix's people hurt avoided are its KSI people avoided plus
  its other people hurt avoided. A row's own avoided a year is group count a
  year x share x r, for the groups listing.
- Each fix's stack_terms in fix-map.json give, for every family it reaches,
  the share, the effect, the crashes it reaches (place and movements, and how
  they were picked) and its rho, so fix-groups.py can recount it.
- Annual cost: a per-year cost is used as is; a one-time cost is divided by
  life_years. A per-unit cost (per corner, mile, signal, camera) is multiplied
  by the SF unit count in UNITS, taken from the record's own text or from
  results.json; with no count, or with no life_years for a one-time cost, the
  fix's cost per injury is not computable. Dollar years are as the records give
  them and are not converted.
- Cost per person hurt avoided low = cost low / avoided high, mid = cost mid /
  avoided mid, high = cost high / avoided low.
- Value of injuries avoided, per KSI person and per other person hurt, each
  weighted by SF's 2022-2024 police grade mix (GRADE_MIX, 2026-11-18
  injury-costs note). SF Budget and Legislative Analyst, Economic Costs and
  Fiscal Impacts of Traffic Collisions (2025), economic cost only: a death
  $1,604,902 (Exhibit 8), a severe injury the MAIS 3 to 5 average and any other
  injury the MAIS 1 and 2 average of Exhibit 5's NHTSA costs per person
  ($19,344 to $979,328), in 2019 dollars, x $2,524,990,016 / $2,135,839,973 to
  2024 dollars. Also USDOT BCA 2026 comprehensive values by grade.
- Power model: an entry's speed_change (a measured or cited change in mean
  speed, as before and after speeds or a % change at low, mid and high) gives
  KSI people and other people hurt their own cut, 1 - (v_after / v_before)^p,
  with Trafikverket's 2026 urban exponents (killed 3.8, seriously injured 2.6,
  slightly injured 1.4) at mid and high and 1.6 for KSI at the low (Cameron
  and Elvik 2010, urban arterials), a KSI person weighted killed or seriously
  injured by GRADE_MIX (POWER_EXPONENTS, power_model). It never adds to a
  study's crash effect: use "effect" makes it the entry's effect only when its
  own effect is not a crash outcome; "bounds" keeps the study's mid and widens
  low and high to the power model's; "check" shows it beside the study effect
  and applies nothing. counting.power_model lists every entry.
- Overlap: fixes on the same group are not summed in the ranking; each fix is
  ranked on its own. A stack counts one fix of each kind on each crash
  (one_per_kind.py): fixes/change-groups.json groups the fixes by what they
  change, the strongest in each group counts on a crash, and the groups multiply
  (TRL PPR844), each on what the others left. So two fixes that both slow drivers
  count once, and no fix is credited with more people than its crashes hold. A
  step's people avoided are what the stack's total gains when its fix joins, which
  is nothing where a stronger fix of its kind is already in. Which fixes a stack
  holds is settled first, by choose(): cheapest first per person avoided with
  every fix counting, so a fix that helps is in even where a stronger one of its
  kind counts instead. What a crash keeps
  is never below 0 and has no ceiling, so harm is counted in full. The families include mode not
  stated, so they hold everyone hurt. "all other families" entries are applied
  to each family outside the chart, unless a fix maps that family itself.
  Cross-cut groups ("place |", "who |", "time |", crash types) overlap the
  families and are reported, not stacked. Every stack is checked: no crash or
  family has more people avoided than it holds.
- CONFLICTS lists fixes that are versions of one another, or alternatives at
  one place (the left-turn treatments at an arterial corner, a raised or a
  high-visibility crosswalk at an unsignalized crossing); a stack takes the
  first of a conflicting set and skips the others.
- reach.json every_family maps a fix whose study measured every injury in its area to every family in its place,
  with the study's effect for each family's road users (every_family_groups); not_computable leaves a fix out with
  its reason.
- at_budgets: what each of BUDGETS a year buys from the stack's own fixes, cheapest first per person avoided on what is
  left, skipping a fix that adds no one or would go over what is left of the budget and going on, with its actual spend.
- Each stack's steps carry the cumulative figures with every effect at its low
  and at its high (same order and costs). The optimistic and pessimistic stacks
  replay greedy_by_people_hurt's fixes in its order with every effect at its
  high (costs low) and its low (costs high), harmful lows included. The
  optimistic stack then adds the fixes greedy_by_people_hurt left out because
  their middle avoids no one, where their high does.
- Fewer car trips: fixes/mode-shift.json gives the share of SF's car trips a fix removes, where a study measured
  fewer car trips, cars or miles (a cordon, a per-mile charge, parking cash-out, low traffic cells, a circulation
  plan), the miles it removes where measured, and where the removed trips go (mix). fix_lever applies modeshift.py's
  multipliers per road-user group (car occupant, people walking, biking or other hit by a moving car, the
  no-moving-car groups), written out from fixes/traffic-lever.json's own inputs (the P_CITY exponents, network
  built); check_lever stops the run unless they reproduce the export's 30% and 20% factors. Each crash's people hurt
  take their groups' factors (fix-reach.json's users); where the fix's own effect already holds its area's traffic
  fall (outside_reach), only the part of each crash its terms don't count as in the area takes them. The people hurt
  on the new transit trips are taken off. So the cut is part of the fix's people avoided, its rank and its stack
  step. Each stack step carries the car share after it, today's times (1 - cut) over the fixes so far; the product
  of the fixes' factors stands in for the factor at that share. The lever's 30% and 20% scenarios, alone on every
  crash, must match modeshift's own result within max(TRAFFIC_TOLERANCE, 10%).
- phase_in: a fill record's phase_in text (a vehicle rule that takes full effect only once the fleet turns over) is
  copied to the fix's output row.

Standard library only. Deterministic: sorted keys and lists, no wall clock.

    python3 analysis/crash-profiles/fix-map.py
    python3 analysis/crash-profiles/fix-map.py --freeze-lane-counts RESULTS_2017_2024.json   # once, see above
"""

import collections
import glob
import importlib.util
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import one_per_kind  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
LANES = os.path.join(ROOT, "analysis", "crash-profiles", "fixes", "lanes")
RESULTS = os.path.join(ROOT, "out", "crash-augment", "profiles", "results.json")
OUT = os.path.join(ROOT, "out", "crash-augment", "profiles", "fix-map.json")

YEARS = None  # the number of collision years in results.json, set in main()
Q = ("low", "mid", "high")
LANE_COUNTS = os.path.join(ROOT, "analysis", "crash-profiles", "fixes", "lane-counts.json")
LANE_YEARS = [2017, 2024]  # the window the lanes' target_share texts were researched on
LEVERS = [
    "street design", "signals", "speed management", "traffic volume and filtering",
    "pricing", "vehicles and fleets", "automated enforcement", "behaviour programs",
    "transit and land use", "policy and law",
]
LANE_ORDER = ["area", "junction", "pedestrian", "speed", "bike", "crosscut"]
BUDGETS = [10e6, 50e6, 100e6, 500e6]

# SF police grades 2022-2024 (108 killed K, 815 severe A, 2,771 other visible B, 7,465 complaint of pain C), from the
# 2026-11-18 injury-costs note: the mix every per-person value below is weighted by.
GRADE_MIX = {"K": 108, "A": 815, "B": 2771, "C": 7465}
KSI_KILLED_SHARE = GRADE_MIX["K"] / (GRADE_MIX["K"] + GRADE_MIX["A"])

# BLA 2025 (read 2026-11-26), economic cost only, 2019 dollars, scaled to 2024 by Exhibit 8's own totals. A death is
# Exhibit 8's average, $1,604,902. Injuries take Exhibit 5's NHTSA cost per person by MAIS grade, each band averaged
# over its national incidence: police severe (A) as MAIS 3 to 5, police other visible and complaint of pain (B, C) as
# MAIS 1 and 2. Mapping police grades onto MAIS bands is [inference — mine]: the BLA itself used one average injury
# ($36,949) because SF's grades do not align with MAIS, and NHTSA's KABCO-to-MAIS translator would refine it.
BLA_TO_2024 = 2524990016 / 2135839973
BLA_MAIS = {  # Exhibit 5: grade -> (national incidents, cost per person, 2019 dollars)
    1: (3875265, 19344), 2: (427119, 71419), 3: (141167, 280726), 4: (19285, 675727), 5: (7187, 979328)}
BLA_KILLED = 1604902


def _band(grades):
    n = sum(BLA_MAIS[g][0] for g in grades)
    return sum(BLA_MAIS[g][0] * BLA_MAIS[g][1] for g in grades) / n


BLA_SERIOUS = _band((3, 4, 5))
BLA_OTHER = _band((1, 2))
BLA_PER_KSI_2024 = (KSI_KILLED_SHARE * BLA_KILLED + (1 - KSI_KILLED_SHARE) * BLA_SERIOUS) * BLA_TO_2024
BLA_PER_OTHER_HURT_2024 = BLA_OTHER * BLA_TO_2024
BLA_SOURCE = {
    "title": "SF Budget and Legislative Analyst, Economic Costs and Fiscal Impacts of Traffic Collisions, 2025-04-23, Exhibits 5 and 8",
    "url": "https://sfbos.archive.sf.gov/sites/default/files/BLA.Traffic_Crash_Costs.042325.pdf",
    "tag": "[primary — read 2026-11-26]; mapping police grades to MAIS bands is [inference — mine]",
    "note": ("Economic cost only, 2019 dollars x %.4f to 2024 dollars from Exhibit 8's totals. Killed $1,604,902 (Exhibit 8); "
             "severe injury (A) $%s, the MAIS 3 to 5 average of Exhibit 5's $280,726, $675,727 and $979,328; other injury "
             "(B, C) $%s, the MAIS 1 and 2 average of $19,344 and $71,419. A KSI person is %.1f%% killed by SF's 2022-2024 "
             "grades. The BLA also scales police counts by 1.47 for unreported injuries; that multiplier is not applied "
             "here, so the value is a floor.") % (BLA_TO_2024, format(round(BLA_SERIOUS), ","), format(round(BLA_OTHER), ","),
                                                   100 * KSI_KILLED_SHARE),
}
# USDOT BCA 2026 Table A-1 (2024 dollars), weighted by SF police grades 2022-2024, from the 2026-11-18 note.
USDOT_PER_KSI = (GRADE_MIX["K"] * 13_700_000 + GRADE_MIX["A"] * 1_302_300) / (GRADE_MIX["K"] + GRADE_MIX["A"])
USDOT_PER_OTHER_HURT = (GRADE_MIX["B"] * 256_300 + GRADE_MIX["C"] * 122_400) / (GRADE_MIX["B"] + GRADE_MIX["C"])

# Power model (Nilsson): people hurt at a severity after a change in mean speed = before x (v_after / v_before)^p.
# Mid and high: Trafikverket, Normalvärden och förbättringsåtgärder trafiksäkerhet (2026), Tabell 42, urban ("Tätort")
# column, pp. 66-67: killed 3.8, seriously injured 2.6, slightly injured 1.4 [primary — read 2026-11-26].
# Low: deaths and serious injuries 1.6 on urban arterials (Cameron and Elvik 2010, Accident Analysis & Prevention 42,
# 1908-1915, cumulative categories), read in Frith and Tate 2024, "Using Speed-Crash Models Appropriately", Table 1
# [secondary — verify]; the repo's exponents note (2026-11-18) cites the same value. Slight injuries keep 1.4 at the
# low: no lower urban value was read.
POWER_EXPONENTS = {
    "low": {"killed": 1.6, "serious": 1.6, "slight": 1.4},
    "mid": {"killed": 3.8, "serious": 2.6, "slight": 1.4},
    "high": {"killed": 3.8, "serious": 2.6, "slight": 1.4},
}
POWER_SOURCES = [
    {"title": "Trafikverket, Normalvärden och förbättringsåtgärder trafiksäkerhet (2026), Potensmodellen, Tabell 42, pp. 66-67",
     "url": "https://bransch.trafikverket.se/contentassets/6172806b6959485d895374173243047f/2026/normalvarden-och-forbattringsatgarder-trafiksakerhet.pdf",
     "tag": "[primary — read 2026-11-26]"},
    {"title": "Cameron and Elvik 2010, Nilsson's Power Model connecting speed and road trauma, AAP 42:1908-1915 (urban arterial DSI power 1.6), via Frith and Tate 2024, Table 1",
     "url": "https://wsp.com/-/media/insights/new-zealand/documents/paper---using-speed-crash-models-appropriately.pdf",
     "tag": "[secondary — verify]"},
]
USDOT_SOURCE = {
    "title": "USDOT Benefit-Cost Analysis Guidance 2026, Table A-1, via research/notes/whitepaper-2026-11/part-1/2026-11-18-injury-costs-and-burden.md",
    "url": "research/notes/whitepaper-2026-11/part-1/2026-11-18-injury-costs-and-burden.md",
    "tag": "[secondary — verify] (the note read the table as primary on 2026-11-18); grade weighting is [inference — mine]",
}

# Same treatment under different names: alias id -> canonical id.
ALIASES = {
    "congestion-pricing": "area-cordon-congestion-charge",
    "congestion-pricing-cordon": "area-cordon-congestion-charge",
    "low-traffic-neighbourhood": "ltn-cell-program-citywide",
    "low-traffic-neighbourhoods": "ltn-cell-program-citywide",
    "through-traffic-filters": "ltn-cell-program-citywide",
    "superblocks": "superblock-and-car-free-centre-program",
    "school-streets": "school-streets-citywide-program",
    "filtered-bike-routes": "slow-streets-network",
    "hardened-daylighting": "daylighting-hardened",
    "daylighting-state-rule-ab413": "citywide-daylighting-every-corner",
    "corner-sight-lines": "citywide-daylighting-every-corner",
    "area-traffic-calming": "vertical-calming-residential",
    "speed-humps-area-calming": "vertical-calming-residential",
    "road-diet": "lane-reduction-road-diet",
    "road-diet-four-to-three": "lane-reduction-road-diet",
    "raised-median-corridor": "curbed-median",
    "raised-median-urban": "curbed-median",
    "hardened-centerline-turn-calming": "left-turn-calming-hardened-centerline",
    "left-turn-ban": "left-turn-restrictions",
    "left-turn-lane-and-phase": "protected-left-turn-phase",
    "speed-cameras": "fixed-speed-cameras",
    "speed-safety-cameras": "fixed-speed-cameras",
    "mobile-speed-cameras": "rotating-mobile-camera-coverage",
    "isa-new-vehicle-mandate": "isa-new-vehicles-mandate",
    "pedestrian-aeb": "aeb-fleet-and-mandate",
    "aeb-cyclist-detection-fleet": "aeb-fleet-and-mandate",
    "junction-aeb-fleet-rules": "aeb-fleet-and-mandate",
    "rear-cameras-sensors-and-rear-aeb": "rear-visibility",
    "automated-vehicles": "automated-vehicle-fleets",
    "raised-intersection": "raised-crosswalk-or-intersection",
    "intersection-lighting": "street-lighting-upgrade",
    "crossing-lighting": "street-lighting-upgrade",
    "signal-progression-at-safe-speed": "citywide-signal-retiming-safe-speed",
    "signal-progression-low-speed": "citywide-signal-retiming-safe-speed",
    "bike-speed-signal-timing": "citywide-signal-retiming-safe-speed",
    "lower-limit-signs-only": "lower-speed-limits",
    "signal-at-unsignalized-or-all-way-stop": "new-traffic-signal",
    "direct-vision-large-vehicles": "direct-vision-standard-trucks",
    "truck-direct-vision": "direct-vision-standard-trucks",
    "protected-bike-lane-corner": "quick-build-separated-lane",
    "fewer-car-miles-volume": "mode-shift-safety-in-numbers",
    "front-end-and-weight-rules": "pedestrian-protecting-front-ends",
}

# Versions of one another: a stack takes only one of each pair.
_CONFLICT_SETS = [
    ["citywide-default-20mph", "neighbourhood-signed-20mph-zones", "lower-speed-limits", "twenty-mph-every-street-state-law"],
    ["area-wide-engineered-20mph-zones", "vertical-calming-residential"],
    ["citywide-speed-camera-network", "fixed-speed-cameras", "lift-camera-cap", "rotating-mobile-camera-coverage",
     "section-control-corridor-cameras"],
    # Engineered 20 mph zones lower the limit too: with any of the limit changes, the limit would count twice.
    ["area-wide-engineered-20mph-zones", "citywide-default-20mph", "neighbourhood-signed-20mph-zones", "lower-speed-limits",
     "twenty-mph-every-street-state-law"],
    ["ltn-cell-program-citywide", "ltn-cells-calmed-bike-corridors", "street-hierarchy-through-network",
     "superblock-and-car-free-centre-program", "slow-streets-network"],
    ["citywide-daylighting-every-corner", "daylighting-hardened", "parking-removal-near-junctions-and-on-bike-routes"],
    ["curb-protected-bike-lane", "quick-build-separated-lane", "connected-network-plan"],
    ["roundabout-conversion", "separated-path-roundabout", "mini-roundabout-traffic-circle", "all-way-stop-conversion",
     "new-traffic-signal"],
    ["midblock-pedestrian-signal", "pedestrian-hybrid-beacon", "rectangular-rapid-flashing-beacon"],
    ["leading-pedestrian-interval", "exclusive-pedestrian-phase"],
    # Retting and Chapline's retiming lengthened the yellow and the all-red together.
    ["yellow-change-interval-standard", "all-red-clearance"],
    ["school-streets-citywide-program", "school-zone-measures"],
    # A Muni Forward corridor package already holds its transit lanes and signal priority.
    ["muni-corridor-package", "muni-signal-priority"],
    ["muni-corridor-package", "red-transit-lanes"],
    ["longer-crossing-time-older-pedestrians", "safe-streets-for-seniors-program"],
    ["curb-extension-tighter-corner", "daylighting-hardened"],
    ["red-light-cameras", "civil-red-light-penalty-opt-in"],
    ["aeb-fleet-and-mandate", "fleet-purchasing-safety-rating-rule"],
    ["publicized-sobriety-checkpoints", "mass-media-with-dui-enforcement"],
    # Alternatives at one place, each costed at every place of its kind: one left-turn treatment per arterial corner,
    # and one crosswalk treatment per unsignalized crossing.
    ["left-turn-restrictions", "curbed-median", "left-turn-lane-channelisation", "left-turn-calming-hardened-centerline",
     "protected-left-turn-phase"],
    ["raised-crosswalk-or-intersection", "high-visibility-crosswalk"],
]
_BUNDLES = {
    "systemic-hin-intersection-program": ["leading-pedestrian-interval", "daylighting-hardened", "citywide-daylighting-every-corner", "protected-left-turn-phase"],
    "dui-checkpoints-and-limits": ["bac-limit-0-05", "publicized-sobriety-checkpoints", "ignition-interlocks-all-offenders", "late-night-transit"],
    "community-area-safety-plans": [],
}
CONFLICTS = set()
for s in _CONFLICT_SETS:
    for a in s:
        for b in s:
            if a != b:
                CONFLICTS.add((a, b))
for a, members in _BUNDLES.items():
    for b in members:
        CONFLICTS.add((a, b))
        CONFLICTS.add((b, a))

# SF unit counts for per-unit costs. Each count is quoted from the merged
# record's own unit or cost text, or from results.json; nothing here is a guess.
# SF's signal count is fix-reach.json's signalized_intersections (ybh5-27n2 today), set in main(); the lanes' "1,249"
# is results.json's count of crashes' signal flags, not a count of signals.
SIGNALS_NOTE = "%s signalized intersections (fix-reach.json units.signalized_intersections, %s); assumes every signal is treated"
# Counts that are only part of the stock the target_share text describes: for
# these a pair needs an explicit "N% of the group" share, or it is not computed.
PARTIAL_UNITS = {"fixed-speed-cameras", "slow-streets-network", "school-crossing-guards"}
# Fixes whose reach no record gives, so a whole-group share in the text overstates it.
REACH_UNKNOWN = {
    "automated-vehicle-fleets": "reach is the share of SF vehicle miles moved to driverless cars, which no record gives (critique misfit)",
    "micromobility-speed-and-night-limits": "reach is the shared-scooter share of the group, which no record gives",
    # Equipment: the study compares equipped riders or vehicles with unequipped ones, so its effect reaches only the
    # crashes of the share a program would equip, which no record gives (effect scope audit, 2026-12-03).
    "bike-running-lights": "reach is the share of SF's riders a giveaway or shared-bike rule would equip with lights, which no record gives",
    "fleet-purchasing-safety-rating-rule": "reach is the share of these crashes involving City-owned or permitted vehicles, which no record gives",
    "blind-spot-and-lane-keeping-assist": "reach is the share of vehicle miles driven in equipped vehicles, which no record gives",
    "rear-visibility": "reach is the share of the fleet without rear sensors and rear braking, which no record gives",
    # Site studies with no count of the sites SF would treat: a whole-family or movement share would credit crashes
    # far from any treated site.
    "midblock-pedestrian-signal": "the study counts pedestrian crashes at the crossing and up to 150 m from it, and SF has no list or count of candidate midblock crossings",
    "two-way-track-crossing-redesign": "the study counts crashes where a two-way cycle track crosses a side street, and SF's two-way track crossings are not listed",
    "fixed-object-removal-breakaway": "the study counts run-off crashes at treated rural sites, and SF has no count of the objects that would be removed",
}
UNITS = {
    "ltn-cell-program-citywide": (152, 152, "SF's 152 candidate cells (record unit, out/low-traffic-cells/candidates.json)"),
    "citywide-speed-camera-network": (320, 740, "about 320 to 740 locations for a network design test (record unit)"),
    "fixed-speed-cameras": (33, 33, "SF's 33 camera locations under AB 645 (record name and cost text)"),
    "citywide-daylighting-every-corner": (8900, 8900, "8,900 SF intersections (record unit; 'paint everywhere $4.45M' in the cost text)"),
    "slow-streets-network": (30, 85, "the repo's first 30 miles to the plan's 85 miles of Shared streets (record unit)"),
    "school-streets-citywide-program": (230, 230, "more than 230 schools named for safety work by 2028 (record unit)"),
    "school-crossing-guards": (90, 97, "about 90 to 97 schools with guards (record cost text)"),
    "publicized-sobriety-checkpoints": (52, 52, "52 checkpoints a year, weekly, the schedule of the West Virginia low-staff "
                                        "program NHTSA evaluated (DOT HS 812 420); SFPD ran about 4 in 2025 (record sf_now)"),
}
# Rotating mobile speed cameras, sized at the enforcement the ACT ran while its result was measured: 14,373 camera
# hours in 2017 from 6 units (Budd, Newstead et al. 2018, Table 23) over the ACT's 410,300 residents at 30 June 2017
# (ABS 3101.0, June 2017), 35.0 hours per 1,000 residents a year. SF's residents are Census 2020's 873,965
# (denominators.json, DataSF p2fw-hsrv). A unit is counted at 6 hours a day every day, 2,190 hours a year
# [inference — mine: the ACT ran its 6 units about 2,400 hours each, so a unit could run longer, which lowers the count].
MOBILE_HOURS_PER_1000 = 14373 / 410.3
MOBILE_UNIT_HOURS = 6 * 365
DENOMINATORS = os.path.join(ROOT, "out", "crash-augment", "profiles", "denominators.json")


def mobile_units():
    census = next(f for f in load(DENOMINATORS)["feasibility"] if f["source"].startswith("Census 2020 block population"))
    residents = census["coverage"]["residents"]
    hours = MOBILE_HOURS_PER_1000 * residents / 1000
    n = hours / MOBILE_UNIT_HOURS
    return (n, n, "%.1f camera units: the ACT's %.1f camera hours per 1,000 residents a year while its result was "
            "measured (2017), x SF's %s residents (Census 2020) = %s hours, at %s hours a unit a year"
            % (n, MOBILE_HOURS_PER_1000, "{:,}".format(residents), "{:,.0f}".format(hours), "{:,}".format(MOBILE_UNIT_HOURS)))


SIGNAL_TIMING_IDS = [
    "leading-pedestrian-interval", "all-red-clearance", "yellow-change-interval-standard",
    "no-late-night-signal-flash", "exclusive-pedestrian-phase", "leading-bike-interval",
    "longer-crossing-time-older-pedestrians", "shorter-pedestrian-waits",
]
# The signal-count fixes take SF's signal count in main(), from fix-reach.json.
SIGNAL_COUNT_IDS = SIGNAL_TIMING_IDS + ["systemic-hin-intersection-program"]
# The street hierarchy, priced as Bryan chose on 2026-11-29 ("Cells and mains"): every neighbourhood cell filtered,
# at the LTN cell program's own annual cost (build over its life plus filter upkeep), plus what the through streets need
# to carry the traffic the cells push onto them: the corridor calming package (corridor-traffic-calming-through-roads'
# per-mile build cost and life) on every through-street mile of the Street Roles map, and a signal retiming at every
# SF signal (the timing band in reach.json, LRSM SI03's 10 years). No city has published the cost of a whole
# hierarchy with its main streets, so the parts are SF's own unit costs [inference — mine].
STREET_ROLES = os.path.join(ROOT, "out", "street-roles", "summary.json")
HIERARCHY_ID = "street-hierarchy-through-network"
# Listed and priced, but never stacked: the hierarchy's cost is the LTN cell program, the corridor calming package and a
# signal retiming added up (hierarchy_cost()), and its lane record says building it "is priced in the LTN, calming and
# arterial records", so stacking it beside those fixes would count the same work twice.
NOT_STACKABLE = {HIERARCHY_ID: "built through the LTN cell, corridor calming and signal programs, which are stacked on their own"}
HIERARCHY_PARTS = {"cells": "ltn-cell-program-citywide", "mains": "corridor-traffic-calming-through-roads",
                   "signals": "yellow-change-interval-standard"}


def hierarchy_cost(costs, merged, reach, units):
    """The street hierarchy's annual cost from its parts' own costs and SF's through miles and signals."""
    cells = costs.get(HIERARCHY_PARTS["cells"])
    if cells is None:
        return None, "the LTN cell program has no annual cost to build on"
    roles = load(STREET_ROLES)
    miles = roles["miles_by_role"]["through"]
    mc = merged[HIERARCHY_PARTS["mains"]]["cost"]
    life_m = merged[HIERARCHY_PARTS["mains"]]["life_years"]
    m_lo, m_hi = mc["low"] * miles / life_m, mc["high"] * miles / life_m
    sc = reach.cfg[HIERARCHY_PARTS["signals"]]["cost"]
    life_s = reach.cfg[HIERARCHY_PARTS["signals"]]["life_years"]
    nsig = units["signalized_intersections"]["value"]
    s_lo, s_hi = sc["low"] * nsig / life_s, sc["high"] * nsig / life_s
    lo, hi = cells["low"] + m_lo + s_lo, cells["high"] + m_hi + s_hi
    basis = ("cells and mains: the LTN cell program's $%s to $%s a year; plus the corridor calming package at $%s to $%s a mile "
             "over %s years on the Street Roles map's %s through-street miles (out/street-roles/summary.json, read %s), "
             "$%s to $%s a year; plus a signal retiming at SF's %s signals at $%s to $%s each over %s years, $%s to $%s a year. "
             "No published cost of a whole hierarchy with its main streets was found, so the parts are SF's own unit costs "
             "[inference — mine]" % tuple(["{:,.0f}".format(x) for x in (cells["low"], cells["high"], mc["low"], mc["high"])] +
                                           [life_m, miles, roles["data_read"]] +
                                           ["{:,.0f}".format(x) for x in (m_lo, m_hi)] + ["{:,}".format(nsig)] +
                                           ["{:,.0f}".format(x) for x in (sc["low"], sc["high"])] + [life_s] +
                                           ["{:,.0f}".format(x) for x in (s_lo, s_hi)]))
    return {"low": lo, "mid": (lo + hi) / 2, "high": hi, "basis": basis}, None


# LTN cells with calmed bike corridors, the package Bryan described on 2026-12-03 ("LTNs need to be combined with humps
# and/or Slow Streets or bike priority streets on some corridors to create a safe bikeway"): the LTN cell program's own
# annual cost, plus speed humps on the corridor blocks lib/ltn_corridors.py picks, at vertical-calming-residential's
# cost a device and its devices a mile and life from reach.json. The record takes the LTN program's crash groups
# (groups_from in fill.json): SF's own hump result is about no change (SF_EVIDENCE), so the humps add no crash effect.
PACKAGE_ID = "ltn-cells-calmed-bike-corridors"
PACKAGE_PARTS = {"cells": "ltn-cell-program-citywide", "humps": "vertical-calming-residential"}
STREETS = os.path.join(ROOT, "site", "data", "street-roles", "streets.json")
CALM_INPUTS = os.path.join(ROOT, "data", "extract", "calm-inputs", "calm-inputs.json")


def package_cost(costs, merged, reach):
    """The package's annual cost: the LTN program's, plus humps on the corridors' unhumped miles."""
    cells = costs.get(PACKAGE_PARTS["cells"])
    if cells is None:
        return None, "the LTN cell program has no annual cost to build on"
    sys.path.insert(0, os.path.join(ROOT, "lib"))
    import ltn_corridors  # lib/ltn_corridors.py, the same blocks outcomes.py scores
    streets = load(STREETS)
    lc = ltn_corridors.corridors(streets["blocks"], streets["roles"], reach.data["place_blocks"], load(CALM_INPUTS)["humped"])
    miles = lc["hump_ft"] / 5280
    hc = merged[PACKAGE_PARTS["humps"]]["cost"]
    hr = reach.cfg[PACKAGE_PARTS["humps"]]
    per_mile, life = hr["units_scale"], hr["life_years"]
    h_lo, h_hi = hc["low"] * per_mile * miles / life, hc["high"] * per_mile * miles / life
    lo, hi = cells["low"] + h_lo, cells["high"] + h_hi
    basis = ("the LTN cell program's $%s to $%s a year; plus speed humps on %.1f of the %.1f miles of calmed bike corridor "
             "through the cells (the Biking and Rolling Plan's Shared streets and today's Slow Streets, less blocks with "
             "humps today, on a Muni line or with two lanes a direction; lib/ltn_corridors.py), %s devices a mile at $%s to "
             "$%s a device over %s years, $%s to $%s a year [inference — mine]" % (
                 "{:,.0f}".format(cells["low"]), "{:,.0f}".format(cells["high"]), miles, lc["corridor_ft"] / 5280, per_mile,
                 "{:,.0f}".format(hc["low"]), "{:,.0f}".format(hc["high"]), life, "{:,.0f}".format(h_lo), "{:,.0f}".format(h_hi)))
    return {"low": lo, "mid": (lo + hi) / 2, "high": hi, "basis": basis}, None


# Cost text that gives a total over several years rather than a unit price.
COST_TOTAL_OVER_YEARS = {"pedestrian-education": 5}  # "FY27 to 31 total"

# SF's own before-and-after results, which set the low end where an outside effect is more hopeful. ratio is the
# change in injury crashes on treated streets (1 is no change), lo and hi its 95% range (hi None: no upper bound).
# modes limits a result to the groups of those modes. The low becomes no effect where the range includes 1, else
# 1 - ratio; it is changed only where the lane's own low is more hopeful than that.
_SF_SRC = ("SF Works whitepaper Part 1, outcomes section and methods-by-intervention note, 2026-11-24, from DataSF "
           "ubvf-ztfx and the treatment datasets named there. [DataSF ubvf-ztfx — queried 2026-11-24] [inference — mine]")
# The 20 mph result uses the corrected reading: the raw 1.27 (1.20 to 1.34) carries a 6 to 16 point selection lean
# on these blocks, and after either correction crashes still ran 10% to 20% above expected, unexplained.
_TWENTY = {"ratio": 1.10, "lo": 1.10, "hi": 1.20, "modes": None, "what": "821 dated 20 mph blocks, corrected reading: injury crashes ran 10% to 20% above expected (1.10 to 1.20), unexplained; the raw 1.27 (1.20 to 1.34) includes 6 to 16 points of selection lean (methods-by-intervention note). The low is the 10% rise"}
# Each SF corridor feeds only the fix that matches its main type (sf-works scripts/safety-outcomes-more.py
# CORRIDOR_TYPE, from each SFMTA project page): a lane cut makes it a road diet, else a protected bikeway a separated
# bikeway, else calming only; corridors whose page doesn't settle it feed no fix.
_CALM = {"ratio": 0.802, "lo": 0.63, "hi": 0.975, "modes": None, "what": "4 calming-only quick-build corridors (Anza, Franklin, Guerrero, Lincoln), Empirical Bayes with traffic volumes: 0.80 (0.63 to 0.98); two have under 2 years after"}
_BIKEWAY = {"ratio": 1.067, "lo": 0.85, "hi": 1.283, "modes": None, "what": "7 separated bikeway corridors (Valencia, Indiana, Townsend, Beale, Central Embarcadero, 3rd, Frida Kahlo), Empirical Bayes with traffic volumes: 1.07 (0.85 to 1.28), about no change"}
_HUMPS = {"ratio": 1.04, "lo": 0.51, "hi": None, "modes": None, "what": "818 hump blocks: 0.82 (0.60 to 1.20) against waiting blocks, about no change (1.04, 0.51 with no upper bound) after their pre-trend"}
_CAMS = [{"ratio": 0.80, "lo": 0.53, "hi": 1.20, "modes": ["pedestrian involved"], "what": "33 camera locations, crashes involving someone walking after the matched-street check: 0.80 (0.53 to 1.20)"},
         {"ratio": 0.91, "lo": 0.77, "hi": 1.08, "modes": None, "what": "33 camera locations, all injury crashes after the matched-street check: 0.91 (0.77 to 1.08)"}]
SF_EVIDENCE = {
    "citywide-default-20mph": [_TWENTY], "neighbourhood-signed-20mph-zones": [_TWENTY], "lower-speed-limits": [_TWENTY],
    "twenty-mph-every-street-state-law": [_TWENTY],
    "lane-reduction-road-diet": [{"ratio": 0.789, "lo": 0.683, "hi": 0.895, "modes": None, "what": "7 road diets with no other project at the time, with traffic volumes in the model: 0.79 (0.68 to 0.90)"}],
    "corridor-traffic-calming-through-roads": [_CALM], "quick-build-separated-lane": [_BIKEWAY],
    "citywide-daylighting-every-corner": [{"ratio": 1.07, "lo": 0.86, "hi": 1.30, "modes": ["pedestrian involved"], "what": "249 painted safety zones: pedestrians hurt 1.07 (0.86 to 1.30) against nearby unpainted corners"}],
    "vertical-calming-residential": [_HUMPS], "area-wide-engineered-20mph-zones": [_HUMPS],
    "fixed-speed-cameras": _CAMS, "citywide-speed-camera-network": _CAMS, "rotating-mobile-camera-coverage": _CAMS,
    "slow-streets-network": [{"ratio": 0.73, "lo": 0.58, "hi": 0.88, "modes": None, "what": "19 Slow Streets: injury crashes 0.73 (0.58 to 0.88); 15 opened in 2020-2021, and SFMTA's counts show traffic at 0.38 of before, so the fall looks like less traffic"}],
}


# SF's own checks that set an effect's middle, under Bryan's ruling of 2026-12-05 (sf-works
# docs/decisions/street-safety.md): SF's check sets the middle only when it used a stronger method than SFMTA's usual
# before and after (a comparison group that passes its placebo, before and after windows of 2 years or more, an
# interval, and enough crashes to detect the study's middle) and is not coloured by the pandemic (its windows skip
# 2020 and 2021, or a run that skips them agrees). Where it qualifies, the middle becomes 1 - ratio, the low the
# lane's low or 1 - hi, whichever is less hopeful, and the high the study's own middle. Every other fix keeps the
# study's middle and SF_EVIDENCE's low. The per-tool test is in sf-works research/notes/street-safety-2026-11/
# 2026-12-04-sf-effect-sizes.mdx and data/evidence/sf-effect-sizes.json. unit, when set, limits a result to the
# groups whose effect unit matches it. Slow Streets, the LTN rows and Market Street don't qualify: the Slow Streets
# windows can't separate the 2020-21 openings from the traffic collapse, and Market Street has no placebo run. Corridor
# calming doesn't qualify: only 4 SF corridors were calming alone, and two of them have under 2 years after.
SF_MIDDLE = {
    # Road diets show both readings (Bryan, 2026-12-05: "present both local and outside data"): SF's
    # untouched streets, the 7 road diets with no other project at the time, set the rank under the ruling above, and
    # the outside study is shown beside it. "local" and "outside" label the two in the explorer's detail.
    "lane-reduction-road-diet": {"ratio": 0.789, "lo": 0.683, "hi": 0.895, "unit": None,
                                 "what": "7 road diets with no other project at the time, Empirical Bayes with traffic volumes, 2020 and 2021 left out, finish dates from each SFMTA page: injury crashes 0.79 (0.68 to 0.90), placebo 1.12 (0.97 to 1.27)",
                                 "local": "7 road diets with no other project at the time: 21% fewer injury crashes (11% to 32% fewer)",
                                 "outside": "FHWA, urban California and Washington road diets: 19% fewer crashes"},
    "red-transit-lanes": {"ratio": 0.855, "lo": 0.781, "hi": 0.929, "unit": None,
                          "what": "12 red transit lane stretches, Empirical Bayes with traffic volumes, 2020 and 2021 left out: injury crashes 0.86 (0.78 to 0.93), placebo 1.01 (0.91 to 1.10); the lanes built 2014 to 2019 alone give 0.83 (0.68 to 0.97)"},
}

# Tools SF builds in a weaker version than the study tested (Bryan, 2026-12-06: "Keep both effect sizes and flag why
# SF's implementation is worse"). The study sets the rank; the explorer's detail shows SF's version beside it with the
# reason. Mirrors sf_version in sf-works data/evidence/sf-effect-sizes.json.
SF_VERSION = {
    "citywide-daylighting-every-corner": {
        "best": "NYC corners kept clear by a physical object: 32% fewer pedestrian injuries",
        "sf": "249 painted safety zones: pedestrians hurt 7% more (14% fewer to 30% more)",
        "flag": "SF daylights with paint and red curb; NYC's drop came from corners with a physical object, and its painted ones showed none"},
    "curb-extension-tighter-corner": {
        "best": "Swedish built-out corners: 5% fewer pedestrian crashes",
        "sf": "Not measured: no dated SF corner list",
        "flag": "SF's bulb-outs are often paint and posts rather than concrete"},
    "mini-roundabout-traffic-circle": {
        "best": "Vancouver's small circles: car-only injury crashes 0.53",
        "sf": "Not measured: too few dated SF circles",
        "flag": "SF's circles have a 2 inch mountable apron that larger vehicles drive over; whether that weakens the effect is untested"},
    "quick-build-separated-lane": {
        "best": "Dixon's pooled separation, concrete and parked cars included: 50% fewer bike crashes",
        "sf": "7 separated bikeway corridors: injury crashes 7% more (15% fewer to 28% more)",
        "flag": "Posts are the lightest separation in Dixon's pool"},
    "corridor-traffic-calming-through-roads": {
        "best": "Danish rebuilds with concrete islands and raised crossings: 29% fewer injury crashes (0 to 38% fewer)",
        "sf": "4 calming-only quick-build corridors: 20% fewer (3% to 37% fewer), two with under 2 years after",
        "flag": "SF's quick-builds are mostly paint and posts, not concrete"},
    "vertical-calming-residential": {
        "best": "Norway's average over 11 controlled studies: 23% fewer injury crashes (13% to 32% fewer)",
        "sf": "Cushion blocks 2% more (34% fewer to 64% more); full humps and tables 33% fewer (55% fewer to 14% more)",
        "flag": "About half of SF's devices are cushions, which have cutouts so buses and fire trucks pass unaffected"},
    "area-wide-engineered-20mph-zones": {
        "best": "London zones with a device on nearly every block: 29% fewer injury crashes (15% to 46% fewer)",
        "sf": "SF hump blocks 18% fewer (40% fewer to 20% more), about no change once an earlier fall is taken out",
        "flag": "SF's program treats single blocks on request, not whole zones"},
    "ltn-cell-program-citywide": {
        "best": "London filters drivers can't pass: 35% fewer injuries inside (4% to 40% fewer)",
        "sf": "Slow Streets 27% fewer (12% to 42% fewer), mostly from less traffic",
        "flag": "SFMTA's own crews put in post filters, which drivers can pass; concrete waits for Public Works"},
}


def sf_middle(ev, eff):
    """The effect with SF's result as the middle for people hurt, the study's middle as their high and the less
    hopeful low. SF's checks count injury crashes of every severity and can't tell a KSI effect from that, so KSI
    people keep the study's own values (low, mid, high at the top level; effect.hurt carries the people hurt values).
    An effect scoped to KSI only or mixed would be overwritten wrongly: stop instead."""
    if eff.get("scope") != "all":
        raise SystemExit("SF_MIDDLE: effect scope %r, SF's result is for all injury crashes" % eff.get("scope"))
    mid = 1 - ev["ratio"]
    k = {"low": min(eff["low"], 1 - ev["hi"], mid), "mid": mid, "high": max(eff["mid"], mid)}
    out = {q: round(eff[q], 6) for q in k}
    out["hurt"] = {q: round(v, 6) for q, v in k.items()}
    out["scopes"] = {q: "all" for q in k}
    out["scope"] = "all"
    return out


def sf_low(ev):
    """The low effect (fraction removed) SF's result sets: none where its range includes 1, else 1 - ratio."""
    if ev["hi"] is None or ev["lo"] <= 1 <= ev["hi"]:
        return 0.0
    return 1 - ev["ratio"]


# ---------------------------------------------------------------- reach (fix-reach.json, reach.json)

REACH_FILE = os.path.join(ROOT, "analysis", "crash-profiles", "fixes", "reach.json")
FIX_REACH = os.path.join(ROOT, "out", "crash-augment", "profiles", "fix-reach.json")
TIME_SUFFIX = {"late night (11 pm-6 am)": "late_night"}


def parse_movements(mv, known):
    """An entry's movement text as (movements, extra place) or raises ValueError. Pieces are split on ';'."""
    if not mv:
        return None, None
    out, extra = [], None
    for piece in [p.strip() for p in mv.split(";") if p.strip()]:
        for suf, tag in TIME_SUFFIX.items():
            if piece.endswith(", " + suf):
                piece, extra = piece[: -len(suf) - 2].strip(), tag
        if piece not in known:
            raise ValueError("movement %r not in size_families" % piece)
        out.append(piece)
    return out, extra


def and_tag(place, tag):
    """place & tag, with "&" distributed over each "|" alternative ("&" binds first in fix-reach.py's expressions)."""
    if not tag:
        return place
    return "|".join("%s&%s" % (alt, tag) for alt in place.split("|"))


class Reach(object):
    """Shares of a group in a kind of place, from fix-reach.json, for the fixes reach.json maps."""

    def __init__(self, fam, remainder):
        self.cfg = load(REACH_FILE)["fixes"] if os.path.exists(REACH_FILE) else {}
        self.data = load(FIX_REACH) if os.path.exists(FIX_REACH) else None
        self.fam, self.remainder = fam, remainder
        self.known = sorted({m for f in fam.values() for m in f["movements"]})

    def place_of(self, cid, gname, crash_type=None):
        c = self.cfg[cid]
        return and_tag(((c.get("by_group") or {}).get(gname) or {}).get("place") or c["place"], crash_type)

    def text_mode(self, cid, gname):
        return ((self.cfg[cid].get("by_group") or {}).get(gname) or {}).get("text", "replace")

    def counts(self, gname, place, mvs):
        """(place hurt, place ksi, group hurt, group ksi, movement hurt, movement ksi) for a family or the remainder."""
        members = self.remainder if gname == "all other families" else [gname]
        tot = [0, 0, 0, 0, 0, 0]
        for m in members:
            g = self.data["groups"].get(m)
            if g is None:
                raise KeyError("group %r not in fix-reach.json" % m)
            P = g["places"].get(place)
            if P is None:
                raise KeyError("place %r not in fix-reach.json; run fix-reach.py after editing reach.json" % place)
            tot[2] += g["people_hurt"]
            tot[3] += g["ksi"]
            if mvs:
                for mv in mvs:
                    v = P["by_movement"].get(mv, [0, 0])
                    tot[0] += v[0]
                    tot[1] += v[1]
                    fm = self.fam[m]["movements"].get(mv, (0, 0))
                    tot[4] += fm[0]
                    tot[5] += fm[1]
            else:
                tot[0] += P["people_hurt"]
                tot[1] += P["ksi"]
                tot[4] += g["people_hurt"]
                tot[5] += g["ksi"]
        return tot

    def share(self, cid, gname, movement, text_share, crash_type=None):
        """(share hurt, share ksi, basis) or (None, None, reason)."""
        if self.data is None:
            return None, None, "out/crash-augment/profiles/fix-reach.json missing; run fix-reach.py"
        place = self.place_of(cid, gname, crash_type)
        try:
            mvs, extra = parse_movements(movement, self.known)
            if extra:
                place = "%s&%s" % (place, extra) if "|" not in place else None
                if place is None:
                    raise KeyError("an or-place with a time movement is not supported")
            ph, pk, gh, gk, mh, mk = self.counts(gname, place, mvs)
        except (KeyError, ValueError) as e:
            if cid in STUDY_SCOPE:   # a stale fix-reach.json must not quietly drop a site-scoped fix's figure
                raise SystemExit("fix-map: %s's place %s can't be counted (%s); rerun fix-reach.py" % (cid, place, e.args[0]))
            return None, None, "reach: %s" % e.args[0]
        if not gh:
            return None, None, "reach: group has nobody hurt"
        scale = self.cfg[cid].get("share_scale", 1.0)
        left = self.left(cid)
        mode = self.text_mode(cid, gname)
        if mode == "multiply" and text_share is not None:
            th, tk = text_share
            fh = ph / mh if mh else 0.0
            fk = pk / mk if mk else fh
            sh, sk = th * fh, tk * fk
            basis = "lane share x %s fraction of %s (fix-reach.json)" % (place, "the movement" if mvs else "the group")
        else:
            sh = ph / gh
            sk = pk / gk if gk else sh
            basis = "%s share of the group%s (fix-reach.json)" % (place, " within " + "; ".join(mvs) if mvs else "")
        if scale != 1.0:
            sh, sk = sh * scale, sk * scale
            basis += ", x %s (%s)" % (scale, self.cfg[cid].get("scale_basis", ""))
        if left != 1.0:
            sh, sk = sh * left, sk * left
            basis += ", x %s not yet treated" % round(left, 4)
        return sh, sk, basis

    def reach_set(self, cid, gname, movement, crash_type=None):
        """(place expression, movements) of the crashes a placed fix reaches in a family, as share() counts them."""
        place = self.place_of(cid, gname, crash_type)
        mvs, extra = parse_movements(movement, self.known)
        if extra:
            place = "%s&%s" % (place, extra)
        return place, mvs

    def left(self, cid):
        """The fraction of sites not yet treated: reach.json's count of what is done, else fixes/fix-status.json's
        share in place, unless reach.json nets by place or the fix's place rule already leaves the built part out."""
        t = (self.cfg.get(cid) or {}).get("treated") or {}
        if "fraction" in t:
            return 1.0 - t["fraction"]
        st = STATUS["fixes"].get(cid) or {}
        if "by_place" in t or st.get("net") is False or not st.get("share_in_place"):
            return 1.0
        return max(0.0, 1.0 - st["share_in_place"])

    def net_note(self, cid):
        t = (self.cfg.get(cid) or {}).get("treated") or {}
        if not t and self.left(cid) != 1.0:
            st = STATUS["fixes"][cid]
            return "already in place netted out: %s%% (fixes/fix-status.json: %s %s)" % (
                round(100 * st["share_in_place"], 1), st.get("source_url") or "", st.get("tag") or "")
        if t.get("fraction") == 0:
            return "nothing to net out: " + t["basis"]
        if "fraction" in t:
            return "already treated netted out: %s%% of sites (%s)" % (round(100 * t["fraction"]), t["basis"])
        if "by_place" in t:
            return "already treated netted out by place: " + t["by_place"]
        return "most it could reach: SF has no count of the sites already treated, so none are netted out"

    def units(self, cid):
        c = self.cfg.get(cid) or {}
        key = c.get("units")
        if not key or self.data is None:
            return None
        u = self.data["units"].get(key)
        if not u or u.get("value") is None:
            return None
        n = u["value"] * c.get("units_scale", 1) * self.left(cid)
        note = "%s %s (%s; %s)" % (("{:,.1f}" if isinstance(u["value"], float) else "{:,}").format(u["value"]),
                                   key.replace("_", " "), u["how"], u["tag"])
        if c.get("units_scale"):
            note += " x %s (%s)" % (c["units_scale"], c.get("scale_basis", ""))
        if self.left(cid) != 1.0:
            note += " x %s not yet treated" % round(self.left(cid), 4)
        return (n, n, note)

    def upkeep(self, cid):
        """(low, high, basis) a year, or None."""
        k = (self.cfg.get(cid) or {}).get("upkeep")
        if not k or self.data is None:
            return None
        u = self.data["units"].get(k["units"]) or {}
        if u.get("value") is None:
            return None
        n = u["value"]
        if k["units"] == (self.cfg.get(cid) or {}).get("units"):  # the units the cost is priced on: same scale and netting
            n = n * (self.cfg[cid].get("units_scale", 1)) * self.left(cid)
        return (k["low_per_unit"] * n, k["high_per_unit"] * n,
                "upkeep $%s to $%s a year per %s x %s (%s)" % ("{:,}".format(k["low_per_unit"]), "{:,}".format(k["high_per_unit"]),
                                                             k.get("unit_name") or k["units"].replace("_", " ").rstrip("s"),
                                                             ("{:,.1f}" if n != int(n) else "{:,.0f}").format(n), k["basis"]))

# Fixes outside reach.json whose program is the most it could reach, because SF has no full count of what is done.
MOST_IT_COULD_REACH = {
    "muni-corridor-package": "only built transit lanes in SFMTA's 2021 layer are netted out (fixes/corridor-miles.json); "
                             "later lanes, bulbs, signal priority and stop changes are not",
}

# Laws that only allow another fix: the benefit and the cost sit with that fix.
ENABLERS = {
    "camera-enforced-filters-state-law": "ltn-cell-program-citywide",
    "lift-camera-cap": "citywide-speed-camera-network",
    "civil-red-light-penalty-opt-in": "red-light-cameras",
}

NUM = r"(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)"
CROSS_PREFIXES = ("place |", "who |", "time |", "pedestrian |")


def num(s):
    return float(s.replace(",", ""))


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def lane_name(path):
    return os.path.splitext(os.path.basename(path))[0]


# ---------------------------------------------------------------- merging

def read_lanes():
    lanes = {}
    for path in sorted(glob.glob(os.path.join(LANES, "*.json"))):
        name = lane_name(path)
        if name == "critique":
            continue
        lanes[name] = load(path)
    return lanes


def group_key(g):
    return (g.get("group") or "", g.get("movement") or "")


def apply_fill(records, fill):
    """records: {(lane, id): record}. Applies fill.json actions in file order."""
    log = []
    for x in fill.get("fixes", []):
        act = x.get("fill_action")
        ext = x.get("extends") or ""
        if ":" in ext:
            lane, tid = ext.split(":", 1)
            lane = lane.replace(".json", "")
        else:
            lane, tid = None, x["id"]
        key = (lane, tid) if lane else None
        if key not in records:
            cands = sorted(k for k in records if k[1] == tid)
            key = cands[0] if cands else None
        body = {k: v for k, v in x.items() if k not in ("fill_action", "extends")}
        if act == "new" or key is None:
            records[("fill", x["id"])] = body
            log.append({"action": act or "new", "id": x["id"], "target": "fill"})
            continue
        tgt = records[key]
        if act == "add_groups":
            have = {json.dumps(g, sort_keys=True) for g in tgt.get("groups") or []}
            for g in x.get("groups") or []:
                if json.dumps(g, sort_keys=True) not in have:
                    tgt.setdefault("groups", []).append(g)
            for k, v in body.items():
                if k not in ("groups", "id") and tgt.get(k) in (None, "", []) and v not in (None, "", []):
                    tgt[k] = v
        elif act == "misfit_corrected":
            new_groups = x.get("groups") or []
            names = {g.get("group") for g in new_groups}
            if new_groups:
                tgt["groups"] = [g for g in tgt.get("groups") or [] if g.get("group") not in names] + new_groups
            for k, v in body.items():
                if k not in ("groups", "id") and v not in (None, "", []):
                    tgt[k] = v
        elif act == "cost_added":
            if x.get("cost"):
                tgt["cost"] = x["cost"]
            if x.get("unit") and not tgt.get("unit"):
                tgt["unit"] = x["unit"]
            if x.get("life_years") is not None:
                tgt["life_years"] = x["life_years"]
            if x.get("phase_in"):
                tgt["phase_in"] = x["phase_in"]
        log.append({"action": act, "id": x["id"], "target": "%s:%s" % key})
    return log


def cost_known(c):
    return isinstance(c, dict) and (c.get("low") is not None or c.get("high") is not None)


def every_family_groups(cid, rec, ef, fam):
    """The groups of a fix whose study measured every injury in the place it covers (reach.json every_family): one
    entry for every family, whole family, with the effect the study gives that family's mode (effects keyed by mode,
    "*" for every other mode), so the study is applied to everyone it measured and to no one else. An effect is a
    reference to one of the record's own entries ({"from_group": name, "movement": m}) or an effect written out. A mode
    with no effect keeps the record's entries for its families, not computable, with no_effect_why. Cross-cut entries
    stay as they are; "all other families" entries go, since every family is mapped itself."""
    old = rec.get("groups") or []

    def effect_for(mode, effects=None):
        effects = ef.get("effects", {}) if effects is None else effects
        spec = effects.get(mode, effects.get("*"))
        if spec is None:
            return None
        if "from_group" not in spec:
            return dict(spec)
        src = next((g for g in old if g.get("group") == spec["from_group"] and (g.get("movement") or None) == spec.get("movement")
                    and g.get("effect")), None)
        if src is None:
            raise SystemExit("every_family: %s has no entry %r" % (cid, spec))
        return dict(src["effect"])

    new = [dict(g) for g in old if (g.get("group") or "") not in fam and g.get("group") != "all other families"]
    for name in sorted(fam):
        mine = [g for g in old if g.get("group") == name]
        # crash_types: a study that splits its effect by type of collision (red-light cameras: fewer broadsides, more
        # rear-ends) gives each type its own entry, on that type's crashes only, in every family whose mode it covers
        typed = []
        for ct in sorted(ef.get("crash_types") or {}):
            spec = ef["crash_types"][ct]
            e = effect_for(fam[name]["mode"], spec["effects"])
            if e is not None:
                typed.append({"group": name, "crash_type": ct, "mechanism": spec["mechanism"],
                              "target_share": "every %s crash of the family in the place (reach.json every_family)" % ct.replace("_", "-"),
                              "effect": e, "from": "every_family"})
        if typed:
            new.extend(typed)
            continue
        e = effect_for(fam[name]["mode"])
        if e is None:
            for g in mine:
                new.append(dict(g, _no_effect=ef["no_effect_why"]))
            continue
        row = {"group": name, "mechanism": (mine[0].get("mechanism") if mine else None) or ef["mechanism"],
               "target_share": "every crash of the family in the place (reach.json every_family)", "effect": e,
               "from": "every_family"}
        sc = next((g["speed_change"] for g in mine if g.get("speed_change")), None)
        if sc:
            row["speed_change"] = sc
        new.append(row)
    return new


def merge(records):
    """Merge by canonical id. The canonical id's own record leads; aliases add groups and fill gaps."""
    order = {n: i for i, n in enumerate(LANE_ORDER + ["fill"])}
    by = {}
    for (lane, rid), rec in records.items():
        cid = ALIASES.get(rid, rid)
        by.setdefault(cid, []).append((0 if rid == cid else 1, order.get(lane, 99), lane, rid, rec))
    merged = {}
    for cid, items in by.items():
        items.sort(key=lambda t: (t[0], t[1], t[3]))
        base = json.loads(json.dumps(items[0][4]))
        base["id"] = cid
        base["merged_from"] = sorted({"%s:%s" % (t[2], t[3]) for t in items})
        groups, seen = [], set()
        for _, _, lane, rid, rec in items:
            for g in rec.get("groups") or []:
                sig = json.dumps(g, sort_keys=True)
                if sig in seen:
                    continue
                seen.add(sig)
                g = dict(g)
                g["from"] = "%s:%s" % (lane, rid)
                groups.append(g)
            for k, v in rec.items():
                if k in ("groups", "id"):
                    continue
                if k == "cost":
                    if not cost_known(base.get("cost")) and cost_known(v):
                        base["cost"] = v
                        if rec.get("life_years") is not None:
                            base["life_years"] = rec["life_years"]
                    continue
                if base.get(k) in (None, "", []) and v not in (None, "", []):
                    base[k] = v
            if k == "sources":
                pass
        srcs, sseen = [], set()
        for _, _, _, _, rec in items:
            for s in rec.get("sources") or []:
                sig = (s.get("title"), s.get("url"))
                if sig not in sseen:
                    sseen.add(sig)
                    srcs.append(s)
        base["sources"] = srcs
        base["groups"] = groups
        merged[cid] = base
    return merged


# ---------------------------------------------------------------- validation

def validate(rec, family_names):
    errs = []
    for k in ("id", "name", "lever", "how_it_works", "groups", "unit", "cost",
              "life_years", "sf_now", "sf_evidence", "who_decides", "evidence_grade", "sources"):
        if k not in rec:
            errs.append("missing field %s" % k)
    if rec.get("lever") not in LEVERS:
        errs.append("lever not in list: %r" % rec.get("lever"))
    if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", rec.get("id") or ""):
        errs.append("id not kebab-case")
    c = rec.get("cost")
    if not isinstance(c, dict) or any(k not in c for k in ("low", "high", "year", "unit", "source", "tag")):
        errs.append("cost missing low/high/year/unit/source/tag")
    for i, g in enumerate(rec.get("groups") or []):
        for k in ("group", "mechanism", "target_share", "effect"):
            if k not in g:
                errs.append("group %d missing %s" % (i, k))
        e = g.get("effect")
        if not isinstance(e, dict) or any(k not in e for k in ("low", "mid", "high", "unit", "applies_to", "source", "tag")):
            errs.append("group %d effect missing keys" % i)
        sc = g.get("speed_change")
        if sc is not None and (not isinstance(sc, dict) or any(k not in sc for k in ("measure", "use", "source", "tag"))
                               or not (("before" in sc and "after" in sc) or all(q in sc for q in Q))):
            errs.append("group %d speed_change needs measure, use, source, tag and before/after or low/mid/high" % i)
        name = g.get("group") or ""
        if name not in family_names and not name.startswith(CROSS_PREFIXES) and name != "all other families" \
                and " | crash type " not in name and "(cross-cut" not in name:
            errs.append("group %d not a size_families row or cross-cut: %r" % (i, name))
    for s in rec.get("sources") or []:
        if not all(k in s for k in ("title", "url", "tag")):
            errs.append("source missing title/url/tag")
            break
    return errs


# ---------------------------------------------------------------- effects

NON_CRASH = re.compile(
    r"speeding incid|drivers going|share of|yielding|close calls|restraint use|exponent|elasticity|"
    r"behaviour odds|^count$|association|rate of crossing|not crashes|worse outcome|hazard|"
    r"tracks present|block with construction|^direction only$|see components|wearing rate|"
    r"no measured|no crash effect|no effect", re.I)
# Units that are never a crash or injury reduction, whatever crash word they also carry: a share of crashes rather
# than a change ("% of track crashes ... (none found)"), and a per-trip injury odds ratio from emergency department
# case-control studies, which measures a rider's risk on a facility, not the crashes a fix removes.
NOT_A_REDUCTION = re.compile(
    r"not crashes|exponent|elasticity|worse outcome|hazard|tracks present|block with construction|wearing rate|"
    r"association|none found|^%\s+of\b|per trip", re.I)
# applies_to text that says the effect is not one to use here: an emergency department sample (the per-trip odds
# ratios above), a rural design the handbook says to credit through the power model instead, a rural clear zone.
DO_NOT_APPLY = re.compile(r"emergency department|rural design|not urban streets", re.I)
CRASH_WORDS = re.compile(r"crash|injur|casualt|collision|accident|death|killed|fatal|ksi|^cmf|cmf\b|^rr\b|rate ratio|odds ratio|incidence", re.I)
# A record's own other value replaces one entry's effect: (fix, group) -> (group whose effect is used, why).
EFFECT_FROM_GROUP = {
    ("lane-reduction-road-diet", "vehicles only | red light"): (
        "vehicles only | vehicle right of way",
        "the entry's 35% is the LRSM's manual CRF for all crashes and not red-light specific; the record's own corridor "
        "value (FHWA-HRT-10-053, CMF 0.81, with SF's 16 corridors as the low) is used, as on its other groups"),
}

# ---- severity: which values measure every injury and which killed or seriously injured (KSI) only
ALL_SEV = re.compile(
    r"fatal\w*\s*(?:and|or|&|\+)\s*(?:all\s+|minor\s+)?injur\w*|injur\w*\s+(?:and|or)\s+fatal\w*|fatal and non-?fatal|"
    r"all severities|every severity|\bkabc\b|any injur\w*|serious\w*\s+(?:and|or)\s+minor|minor\s+(?:and|or)\s+serious|"
    r"\bslight", re.I)
_KQ = r"(?:\bksi\b|\bk\+a\b|killed|fatal\w*|serious\w*|severe\w*|deaths?\b)"
KSI_NP = re.compile(
    r"\b(?:crash|collision|traffic|road)\w*\s+(?:deaths?|fatalit\w*)\b|" + _KQ + r"(?:\s*(?:and|or|,|&)\s*" + _KQ +
    r")*(?:\s+[\w\-]+){0,3}?\s+(?:crash\w*|injur\w*|casualt\w*|collision\w*|accident\w*|victims?\b|outcomes?\b|"
    r"people\b|involvements?\b)|" + _KQ, re.I)
GENERIC = re.compile(r"injur|casualt|crash|collision|accident|\bhurt\b", re.I)
QLABEL = re.compile(r"\b(low|mid|high)\b(?:\s+and\s+(low|mid|high)\b)?(?:\s*\([^()]*\))?\s*:", re.I)
LABELLED_PAREN = re.compile(r"\([^()]*\b(?:low|mid|high)\b[^()]*:[^()]*\)", re.I)
NUMTOK = re.compile(r"(?<![\w.])[-+−]?(\d+(?:\.\d+)?)\s*(%)?")
# Values whose severity the record's text gives only by naming the study: fix -> [(r, scope, why)].
SEVERITY_BY_VALUE = {
    "midblock-pedestrian-signal": [(0.446, "ksi", "CMF 0.554 is Fitzpatrick et al. 2024 (CMF Clearinghouse 11753), "
                                                  "the FHWA value applies_to calls fatal and serious vehicle-pedestrian crashes")],
}


def classify(text):
    """'all', 'ksi' or None: whether a phrase measures every injury severity, killed or seriously injured only, or
    names no outcome. An every-severity phrase ("fatal and injury", "injuries and fatalities") is all; otherwise a
    killed or serious qualifier with its noun ("fatal crashes", "KSI casualties", "fatal and serious crashes",
    "crash deaths") is taken out, and the phrase is all if an unqualified outcome word is left, KSI if not."""
    t = text or ""
    if ALL_SEV.search(t):
        return "all"
    s = KSI_NP.sub(" ", t)
    if GENERIC.search(s):
        return "all"
    return "ksi" if s != t else None


def segments(text):
    """{'low' | 'mid' | 'high': text} from 'Low: ... Mid: ... High: ...' labels in a unit or applies_to."""
    out, ms = {}, list(QLABEL.finditer(text or ""))
    for i, m in enumerate(ms):
        seg = text[m.end():ms[i + 1].start() if i + 1 < len(ms) else len(text)]
        for g in (m.group(1), m.group(2)):
            if g:
                out.setdefault(g.lower(), seg)
    return out


def decimals(v):
    t = repr(float(v))
    return 0 if t.endswith(".0") else len(t.split(".")[1])


def number_scope(raw, ratio, text):
    """The scope of the clauses in text where the effect's own number appears, as a percent or as a ratio, matched at
    the lane value's precision (a lane 46 matches a text 46.3%, a lane 11.1 does not match 10.8%); None when it does
    not appear or its clauses disagree."""
    r = 1 - raw if ratio else raw / 100
    if abs(r) < 0.005:
        return None
    d = max(0, decimals(raw) - 2) if ratio else decimals(raw)
    want = round(abs(r) * 100, d)
    found = set()
    for m in NUMTOK.finditer(text or ""):
        n = float(m.group(1))
        p = n if m.group(2) else ((1 - n) * 100 if "." in m.group(1) and n < 3 else None)
        if p is None or abs(round(abs(p), d) - want) > 1e-9:
            continue
        start = max(text.rfind(c, 0, m.start()) for c in (";", ":", ",", ". ", ")"))
        sc = classify(text[start + 1:m.start()])
        if sc:
            found.add(sc)
    return found.pop() if len(found) == 1 else None


def value_scope(cid, q, raw, ratio, e):
    """'all' or 'ksi' for one of an effect's values (q its low, mid or high field, raw its value, ratio whether it is a
    ratio rather than a percent). The record's measure is the unit without its labelled parentheses, else its
    applies_to; when that measure is killed or seriously injured only, so is every value. Otherwise a value is KSI only
    when SEVERITY_BY_VALUE says so, or the unit's or applies_to's segment labelled with q ("Mid: London KSI -12%",
    "(high: killed)") reads so by the clause holding the value's number or as a whole, or the clause holding the
    value's number anywhere in applies_to, unit or source reads so."""
    r = 1 - raw if ratio else None
    for r0_, sc, _why in SEVERITY_BY_VALUE.get(cid, []):
        if r is not None and abs(abs(r) - r0_) < 0.0005:
            return sc
    unit, app, src = e.get("unit") or "", e.get("applies_to") or "", e.get("source") or ""
    base = classify(LABELLED_PAREN.sub(" ", unit)) or classify(app) or "all"
    if base == "ksi":
        return "ksi"
    seg = segments(unit).get(q) or segments(app).get(q)
    spec = None
    if seg is not None:
        spec = number_scope(raw, ratio, seg) or classify(seg)
    if spec is None:
        spec = number_scope(raw, ratio, app + " ; " + unit + " ; " + src)
    return spec or base


def ratio_unit(u):
    u = u.strip().lower()
    return u in ("cmf", "odds ratio", "rate ratio", "fatality risk") or u.startswith("rr")


def normalise_effect(e, group_mode, cid=None):
    """Return (effect, None) or (None, reason). effect has low, mid and high as fractions removed (every value, for
    KSI people), hurt (the values for people hurt, or None when every value is KSI only), scopes (each of low, mid
    and high: all or ksi) and scope (all, mixed or ksi)."""
    unit = (e.get("unit") or "").strip()
    vals = [e.get(k) for k in ("low", "mid", "high")]
    nums = [v for v in vals if isinstance(v, (int, float))]
    if not nums:
        return None, "no effect size"
    if not unit:
        return None, "effect has no unit"
    if NOT_A_REDUCTION.search(unit):
        return None, "effect is not a crash or injury reduction (%s)" % unit[:80]
    if NON_CRASH.search(unit) and not re.search(r"injur|crash|casualt", unit, re.I):
        return None, "effect is not a crash or injury outcome (%s)" % unit[:80]
    if not CRASH_WORDS.search(unit) and not unit.startswith("%"):
        return None, "effect unit does not name a crash outcome (%s)" % unit[:80]
    d = DO_NOT_APPLY.search(e.get("applies_to") or "")
    if d:
        return None, "the effect's own applies_to says it is not one to use here ('%s')" % d.group(0)
    if ratio_unit(unit):
        conv = [None if v is None else 1 - v for v in vals]
    elif "fewer" in unit.lower():
        conv = [None if v is None else v / 100 for v in vals]
    elif "%" in unit or unit.lower().startswith("% "):
        conv = [None if v is None else -v / 100 for v in vals]
    else:
        return None, "effect unit not recognised (%s)" % unit[:80]
    sc_raw = [None if v is None else value_scope(cid, q, v, ratio_unit(unit), e) for q, v in zip(("low", "mid", "high"), vals)]
    present = [(v, s) for v, s in zip(conv, sc_raw) if v is not None]
    if conv[1] is None:
        mid = sum(v for v, _ in present) / len(present)
        mid_s = "all" if all(s == "all" for _, s in present) else "ksi"
    else:
        mid, mid_s = conv[1], sc_raw[1]
    vs = present + [(mid, mid_s)]
    lo, hi = min(v for v, _ in vs), max(v for v, _ in vs)
    if lo < -5 or hi > 1.0001:
        return None, "effect outside a plausible range after normalising (%s)" % unit[:60]
    k = {"low": lo, "mid": mid, "high": hi}
    sc = {"low": "all" if any(s == "all" for v, s in vs if v == lo) else "ksi", "mid": mid_s,
          "high": "all" if any(s == "all" for v, s in vs if v == hi) else "ksi"}
    all_vals = sorted(v for v, s in vs if s == "all")
    hurt = None if not all_vals else {
        q: k[q] if sc[q] == "all" else max([a for a in all_vals if a <= k[q] + 1e-12] or [all_vals[0]]) for q in k}
    u = unit.lower()
    names_ped = re.search(r"pedestrian", u)
    names_bike = re.search(r"cyclist|bicycl|bike", u)
    if names_ped and not names_bike and group_mode not in ("pedestrian involved", "pedestrian", "who"):
        if group_mode in ("vehicles only", "bicycle involved"):
            return None, "effect is for pedestrians, group is %s" % group_mode
    if names_bike and not names_ped and group_mode in ("vehicles only", "pedestrian involved"):
        if not re.search(r"vehicle-bicycle|vehicle and bicycle|cyclist-car", u):
            return None, "effect is for cyclists, group is %s" % group_mode
    out = {q: round(v, 6) for q, v in k.items()}
    out["hurt"] = None if hurt is None else {q: round(v, 6) for q, v in hurt.items()}
    out["scopes"] = sc
    out["scope"] = "all" if all(s == "all" for s in sc.values()) else ("ksi" if hurt is None else "mixed")
    return out, None


SPEED_USES = ("effect", "bounds", "check")


def power_model(ratio, q):
    """(KSI people removed, other people hurt removed), as fractions, when mean speed changes by the ratio v_after /
    v_before: 1 - ratio^p per severity with POWER_EXPONENTS[q]. A KSI person is killed or seriously injured in SF's
    grade mix (KSI_KILLED_SHARE), and the other people hurt are slightly injured. A rise in speed gives a negative
    fraction, more people hurt."""
    e = POWER_EXPONENTS[q]
    k = 1 - (KSI_KILLED_SHARE * ratio ** e["killed"] + (1 - KSI_KILLED_SHARE) * ratio ** e["serious"])
    return k, 1 - ratio ** e["slight"]


def speed_effect(sc):
    """The power model's effect from an entry's speed_change, in normalise_effect's form, or (None, reason).
    speed_change gives either before and after speeds (one value, used at low, mid and high) or a % change in mean
    speed at low, mid and high; each is run through power_model() with that quantile's exponents."""
    if not isinstance(sc, dict):
        return None, "no speed change"
    if sc.get("use") not in SPEED_USES:
        raise SystemExit("speed_change.use must be one of %s, not %r" % (SPEED_USES, sc.get("use")))
    if sc.get("before") is not None:
        r = sc["after"] / sc["before"]
        ratios = {q: r for q in Q}
    else:
        ratios = {q: 1 + sc[q] / 100 for q in Q if sc.get(q) is not None}
        if len(ratios) != 3:
            return None, "speed change needs low, mid and high, or before and after"
    k, o = {}, {}
    for q in Q:
        k[q], o[q] = power_model(ratios[q], q)
    # low is the smallest cut: re-sort the pairs by KSI cut, keeping each quantile's KSI and other cut together
    order = sorted(Q, key=lambda q: (k[q], Q.index(q)))
    k, o = {q: k[s] for q, s in zip(Q, order)}, {q: o[s] for q, s in zip(Q, order)}
    out = {q: round(k[q], 6) for q in Q}
    out["hurt"] = {q: round(o[q], 6) for q in Q}
    out["scopes"] = {q: "by severity" for q in Q}
    out["scope"] = "by severity"
    out["speed_ratio"] = {q: round(ratios[s], 6) for q, s in zip(Q, order)}
    return out, None


def apply_speed_change(sc, eff, ereason):
    """(effect, reason, note) for an entry with a speed_change. The power model never adds to a study's crash effect:
    'effect' uses it only when the entry's own effect is not a crash outcome; 'bounds' keeps the study's mid and takes
    the power model's low and high where they are wider; 'check' computes it beside the study effect and applies
    nothing. Without a speed_change the effect passes through."""
    if not sc:
        return eff, ereason, None
    pm, why = speed_effect(sc)
    note = {k: sc[k] for k in sorted(sc)}
    if pm is None:
        note["applied"] = "not computed: " + why
        return eff, ereason, note
    note["power_model"] = pm
    if sc["use"] == "effect" and eff is None:
        note["applied"] = "the power model is this entry's effect; its own effect was dropped (%s)" % ereason
        return pm, None, note
    if sc["use"] == "bounds" and eff is not None:
        if not eff["hurt"]:
            raise SystemExit("speed_change bounds need an all-injury study effect: %r" % sc)
        out = dict(eff, low=round(min(eff["low"], pm["low"], eff["mid"]), 6), high=round(max(eff["high"], pm["high"], eff["mid"]), 6))
        h = eff["hurt"]
        out["hurt"] = {"low": round(min(h["low"], pm["hurt"]["low"], h["mid"]), 6), "mid": h["mid"],
                       "high": round(max(h["high"], pm["hurt"]["high"], h["mid"]), 6)}
        note["applied"] = "the study's mid is kept; low and high widened to the power model's where wider"
        return out, ereason, note
    if eff is not None:
        note["applied"] = "not applied: the entry's study effect on crashes is used, and the power model is shown beside it"
    else:
        note["applied"] = "not applied (%s); the entry has no crash effect" % sc["use"]
    return eff, ereason, note


# ---------------------------------------------------------------- target share

DISQUALIFY = re.compile(
    r"not computed|not in results\.json|not split|not known|unknown|not linkable|not measured|is not coded|"
    r"\bonly (?:on|at|in|inside|where|blocks|treated|camera|crashes|the part|miles|approaches|the zone|"
    r"the (?:treated |plan )?areas?)\b|"
    r"\bonly\b[^.;]{0,30}\b(?:blocks|streets|corridors?|sites|corners|zones?|cells|treated areas?)\b", re.I)
WHOLE = re.compile(r"whole group|all in reach|every crash in the group|the whole family|group in reach|\ball\s+" + NUM + r"\s+people hurt", re.I)


def parse_share(text, tot_h, tot_k, movement, movements, lane=None):
    """Return (share_hurt, share_ksi, basis) or (None, None, reason).

    An explicit "N% of the group" wins. Text that says the reachable share is
    not computed, unknown, or limited to some blocks, corridors or sites leaves
    the pair not computable, because the street-class or movement counts beside
    such a caveat overstate the reach. lane is the group's (people hurt, KSI
    people) in LANE_YEARS, the counts the text quotes; a total matches either
    those or the current window's."""
    t = text or ""
    lh, lk = lane if lane else (None, None)

    def is_h(b):
        return any(x and abs(b - x) < 0.5 for x in (lh, tot_h))

    def is_k(b):
        return any(x is not None and x and abs(b - x) < 0.5 for x in (lk, tot_k))
    m = re.search(r"(\d+(?:\.\d+)?)\s*%\s+of\s+(?:the|each|every)\s+group", t)
    if m:
        s = float(m.group(1)) / 100
        return s, s, "stated %s%% of the group" % m.group(1)
    d = DISQUALIFY.search(t)
    if d:
        return None, None, "text says the reachable share is not computed or narrower than the counts given ('%s')" % d.group(0)
    sh = sk = None
    # "H / K of BH / BK" is a movement's people hurt and KSI people out of the group's: the share is H of BH and K of
    # BK. Read as "K of BH" it was the KSI count over the people-hurt total, a share several times too small.
    # "H / K / D of BH / BK" (D killed) reads the same: the first two counts are hurt and KSI.
    for lead0, lead, a, b, tail in re.findall(r"(?:" + NUM + r"\s*/\s*)?(?:" + NUM + r"\s*/\s*)?" + NUM
                                              + r"\s+of\s+(?:the\s+)?" + NUM + r"(?:\s*/\s*" + NUM + r")?", t):
        if lead0 and lead:
            lead, a = lead0, lead
        elif lead0:
            lead = lead0
        if lead:
            h_, k_, b = num(lead), num(a), num(b)
            if sh is None and is_h(b) and h_ <= b:
                sh = h_ / b
                if sk is None and tail and is_k(num(tail)) and k_ <= num(tail):
                    sk = k_ / num(tail)
            continue
        a, b = num(a), num(b)
        if sh is None and is_h(b) and a <= b:
            sh = a / b
        elif sk is None and is_k(b) and a <= b:
            sk = a / b
    if sh is not None:
        if sk is None:
            m2 = re.search(r"\(\s*" + NUM + r"\s+(?:of\s+" + NUM + r"\s+)?KSI", t)
            base_k = lk if lk else tot_k
            if m2 and base_k and num(m2.group(1)) <= base_k:
                sk = num(m2.group(1)) / base_k
        if sk is None:
            return sh, sh, "people-hurt share from text; KSI share taken equal"
        return sh, sk, "shares from text"
    if WHOLE.search(t):
        return 1.0, 1.0, "text says the whole group is in reach"
    if not re.search(r"group total", t, re.I):
        m3 = re.match(r"\s*" + NUM + r"\s*(?:people hurt)?\s*[,/(]\s*" + NUM + r"\s*(?:KSI)?", t)
        if m3 and any(x and abs(num(m3.group(1)) - x) < 0.5 and y is not None and abs(num(m3.group(2)) - y) < 0.5
                      for x, y in ((lh, lk), (tot_h, tot_k))):
            return 1.0, 1.0, "text gives the whole group's counts as the reach"
    if movement and movement in movements:
        mh, mk = movements[movement]
        if tot_h:
            return mh / tot_h, (mk / tot_k if tot_k else mh / tot_h), "movement share from size_families"
    return None, None, "target share not parseable from text"


# Reasons that drop a row because its unit is not a crash count: the rows a side effect may be left beside.
NON_CRASH_UNIT = ("effect is not a crash or injury reduction", "effect is not a crash or injury outcome",
                  "effect unit does not name a crash outcome", "the effect's own applies_to says")


def side_effect_only(pairs):
    """The reason a fix is not computable when every row with a crash effect is harmful and at least one row was
    dropped for a non-crash unit (the benefit its studies measured some other way), else None."""
    kept = [r for r in pairs if r["computable"]]
    dropped = [r for r in pairs if not r["computable"] and (r.get("reason") or "").startswith(NON_CRASH_UNIT)]
    if not kept or not dropped or any(r["effect_fraction"]["mid"] >= 0 for r in kept):
        return None
    if any("per trip" in ((r.get("effect") or {}).get("unit") or "") for r in dropped):
        return "side effect only: per trip: its studies measure injury risk per trip, not crashes"
    return "side effect only: its studies measure the benefit in something other than crashes"


# ---------------------------------------------------------------- crash by crash

RHO_MAX = 1.0  # one entry removes at most all the people in a crash it reaches; a harmful entry (rho < 0) has no floor
TEXT_FIT = 0.15           # a text share fits a set of crashes holding at least share / (1 + TEXT_FIT) of the family
# A lane's target_share text that names a kind of crash a crash field records: (start of the text, the crash-type tag
# fix-reach.py puts on those crashes, the movements it names).
SUBSET_TEXT = [
    (r"driver at fault turning left", "driver_at_fault", ["left or U-turn"]),
    (r"driver at fault turning", "driver_at_fault", ["left or U-turn", "right turn"]),
    (r"driver at fault", "driver_at_fault", None),
    (r"bicyclist at fault", "bicyclist_at_fault", None),
    (r"pedestrian at fault", "pedestrian_at_fault", None),
    (r"sideswipes?\b", "sideswipe", None),
    (r"broadside", "broadside", None),
    (r"rear[- ]ends?\b", "rear_end", None),
    (r"head[- ]on", "head_on", None),
    (r"solo\b", "solo", None),
    (r"left-turn share", None, ["left or U-turn"]),
    (r"going-straight share", None, ["going straight"]),
]
PLACED = "the places the fix goes (reach.json)"
# Crashes with no motor vehicle (fix-reach.py's no_motor tag: a bike fall, a bike hitting someone walking, about 99
# people hurt and 21 KSI a year) are out of reach of a fix that works on drivers or vehicles: a camera, a limit, a
# lane or a car-trip cut can't prevent them. Only these fixes, which work on the street surface, the light, the
# rider or the bike, reach them. A term of any other fix keeps its rho, the share of its whole place it removes, and
# applies it to the crashes there with a motor vehicle, so the people in no-motor crashes are not moved onto them.
NON_MOTOR_FIXES = {
    "surface-hazard-repair", "high-friction-surface", "rail-track-crossings", "two-way-track-crossing-redesign",
    "street-lighting-upgrade", "bike-running-lights", "helmet-promotion", "micromobility-speed-and-night-limits",
    "stop-as-yield-law", "stop-as-yield-at-red-lights",
}


def rho_clamp(x):
    return min(RHO_MAX, x)


class Crashes(object):
    """Every crash in the window with its family, movement, place tags, KSI people and other people hurt, from
    fix-reach.py's compute(), the records the reach shares are counted with. A fix's people avoided are counted on
    these crashes: each crash keeps the fraction of its KSI people and of its other people hurt that the fixes
    before have left."""

    def __init__(self):
        spec = importlib.util.spec_from_file_location("fix_reach", os.path.join(os.path.dirname(__file__), "fix-reach.py"))
        fr = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(fr)
        self.fr = fr
        _out, recs, _ = fr.compute()
        self.case, self.fam, self.mv, self.tags, self.k, self.o, self.users = [], [], [], [], [], [], []
        self.by_fam = collections.defaultdict(list)
        for r in recs:
            i = len(self.case)
            name = "%s | %s" % (r["mode"], r["violation"])
            self.case.append(r["case"])
            self.fam.append(name)
            self.mv.append(r["movement"])
            self.tags.append(r["tags"])
            self.k.append(r["ksi"])
            self.o.append(r["hurt"] - r["ksi"])
            self.users.append(r["users"])
            if (sum(v[0] for v in r["users"].values()), sum(v[1] for v in r["users"].values())) != (r["hurt"], r["ksi"]):
                raise SystemExit("fix-map: crash %s's road-user groups do not add to its people hurt and KSI" % r["case"])
            self.by_fam[name].append(i)
        self.n = len(self.case)
        self._fam_tot = {g: (sum(self.k[i] + self.o[i] for i in ix), sum(self.k[i] for i in ix)) for g, ix in self.by_fam.items()}

    def totals(self, gname):
        return self._fam_tot.get(gname, (0, 0))

    def reached(self, gname, place, mvs):
        ev = self.fr.evaluate
        return [i for i in self.by_fam.get(gname, ()) if (not mvs or self.mv[i] in mvs) and (not place or ev(place, self.tags[i]))]

    def frac(self, gname, idx):
        H, K = self.totals(gname)
        return (sum(self.k[i] + self.o[i] for i in idx) / H if H else 0.0,
                sum(self.k[i] for i in idx) / K if K else 0.0)

    def rho(self, gname, t):
        """What a term removes on each crash it reaches: rho = share x r / f, where f is the fraction of the family's
        people (people hurt for the other-hurt pool, KSI people for the KSI pool) those crashes hold, so a placed fix
        removes r there and a text share is spread over the crashes it names. KSI people take every value of the effect
        and the others only its all-injury values (effect.hurt), so a KSI-only effect removes KSI people alone. When
        the crashes reached hold no KSI people, the term's KSI share is spread over the family's crashes with KSI
        people in its movements (all of them, if none). rho is at most RHO_MAX, with no floor."""
        idx = self.reached(gname, t["place"], t["movements"])
        fh, fk = self.frac(gname, idx)
        eff = t["effect"]
        kidx, fallback = idx, False
        if not fk and t["share_ksi"] and any(eff[q] for q in Q):
            kidx = [i for i in self.by_fam[gname] if self.k[i] and (not t["movements"] or self.mv[i] in t["movements"])] \
                or [i for i in self.by_fam[gname] if self.k[i]]
            fk, fallback = self.frac(gname, kidx)[1], True
        if t.get("motor_only"):  # NON_MOTOR_FIXES: same rho, on the crashes with a motor vehicle only
            idx = [i for i in idx if "no_motor" not in self.tags[i]]
            kidx = [i for i in kidx if "no_motor" not in self.tags[i]]
        raw_o = {q: t["share_hurt"] * eff["hurt"][q] / fh if eff["hurt"] and fh else 0.0 for q in Q}
        raw_k = {q: t["share_ksi"] * eff[q] / fk if fk else 0.0 for q in Q}
        return {"rho_other": {q: round(rho_clamp(v), 9) for q, v in raw_o.items()},
                "rho_ksi": {q: round(rho_clamp(v), 9) for q, v in raw_k.items()},
                "rho_clamped": any(rho_clamp(v) != v for v in list(raw_o.values()) + list(raw_k.values())),
                "ksi_fallback": fallback, "crashes_reached": len(idx),
                "_idx": idx, "_kidx": kidx}

    def factors(self, term_sets):
        """{q: (crash indexes, KSI factor, other factor)}: on each crash the fix reaches, the fraction of its KSI people
        and of its other people hurt it leaves, the product over its terms of (1 - rho), at least 0."""
        out = {}
        for q in Q:
            fk, fo = {}, {}
            for ts in term_sets.values():
                for t in ts:
                    for i in t["_idx"]:
                        fo[i] = fo.get(i, 1.0) * (1 - t["rho_other"][q])
                    for i in t["_kidx"]:
                        fk[i] = fk.get(i, 1.0) * (1 - t["rho_ksi"][q])
            ix = sorted(set(fk) | set(fo))
            out[q] = (ix, [max(0.0, fk.get(i, 1.0)) for i in ix], [max(0.0, fo.get(i, 1.0)) for i in ix])
        return out

    def avoided(self, fac):
        """(people hurt, KSI people) avoided a year by one fix alone: KSI people avoided plus other people hurt avoided."""
        ix, fk, fo = fac
        dk = sum(self.k[i] * (1 - a) for i, a in zip(ix, fk))
        do = sum(self.o[i] * (1 - b) for i, b in zip(ix, fo))
        return (dk + do) / YEARS, dk / YEARS


# ---------------------------------------------------------------- study scope

# Spot and site studies, each with the places its study counted crashes in (effect scope audit, 2026-12-03, Bryan:
# "Check that all effects are being handled correctly and we're not upgrading spot fixes to community wide effects").
# Every crash a fix's own terms reach must be in that place, as fix-reach.py tags it; check_study_scope stops the run
# otherwise. A fix in STEP_IDS or REACH_UNKNOWN must carry no figure at all.
STUDY_SCOPE = {
    "rotating-mobile-camera-coverage": ("mobile_site_500m&!camera_corridor",
                                        "casualty crashes within 0.5 km of a mobile camera site (ACT)"),
    "citywide-speed-camera-network": ("arterial&!camera_corridor|collector&!camera_corridor",
                                      "crashes on the camera's street near the camera (SF, NYC)"),
    "street-hierarchy-through-network": ("residential", "crashes inside residential zones with no through traffic"),
    "single-colored-bike-crossing": ("signalized", "bike crashes at signalized junctions with a coloured crossing"),
}
CAMERA_NETWORK = "citywide-speed-camera-network"
FIXED_CAMERA_LOCATIONS = 33


def camera_network_locations():
    """The camera network's new locations at the middle of its priced count: the record's 320 to 740 include SF's 33
    locations today, whose corridors the reach already leaves out."""
    return (UNITS[CAMERA_NETWORK][0] + UNITS[CAMERA_NETWORK][1]) / 2 - FIXED_CAMERA_LOCATIONS


def camera_network_scale(units):
    """The share of the arterial and collector miles outside today's camera corridors that the camera network's new
    locations cover, each covering what one of SF's 33 locations covers today."""
    corridor = units["speed_camera_corridor_miles"]["value"]
    n = camera_network_locations()
    return min(1.0, n * corridor / FIXED_CAMERA_LOCATIONS / (units["arterial_collector_miles"]["value"] - corridor))


def camera_network_basis(units):
    corridor = units["speed_camera_corridor_miles"]["value"]
    return ("%d new locations (the middle of the record's 320 to 740, less SF's 33 today), each covering the %.2f mile of "
            "camera street one of SF's 33 locations covers today (%.1f corridor miles), over the %.1f arterial and collector "
            "miles outside today's corridors. The 320 to 740 is the number of locations a network design test would "
            "need, not a network anyone has drawn; the reach assumes the new corridors carry the average crashes a mile "
            "of those streets; the cost prices the whole 320 to 740 while the benefit counts these %d [inference — mine]"
            % (camera_network_locations(), corridor / FIXED_CAMERA_LOCATIONS, corridor,
               units["arterial_collector_miles"]["value"] - corridor, camera_network_locations()))


def check_study_scope(cid, reach, factors, crashes, any_pair, spot=None):
    """Stop the run when a step or a fix with no known reach carries a figure, a spot fix (spot_of() set) carries one
    with no place in reach.json, or a site-scoped fix reaches a crash outside the place its study counted."""
    if (cid in STEP_IDS or cid in REACH_UNKNOWN) and any_pair:
        raise SystemExit("fix-map: %s carries a figure, but it is %s" % (
            cid, "a step" if cid in STEP_IDS else "a fix whose reach no record gives (REACH_UNKNOWN)"))
    if spot and any_pair and reach is not None and cid not in reach.cfg:
        raise SystemExit("fix-map: %s is a %s fix with a figure but no place in reach.json, so its study's sites would "
                         "be spread over every crash" % (cid, spot))
    if cid not in STUDY_SCOPE or not factors:
        return
    expr, what = STUDY_SCOPE[cid]
    ev = crashes.fr.evaluate
    out = sorted({i for q in Q for i in factors[q][0] if not ev(expr, crashes.tags[i])})
    if out:
        raise SystemExit("fix-map: %s reaches %d crashes outside its study's scope (%s: %s), e.g. case %s"
                         % (cid, len(out), what, expr, crashes.case[out[0]]))
    if cid == CAMERA_NETWORK and reach.data is not None:
        want = camera_network_scale(reach.data["units"])
        have = reach.cfg[cid].get("share_scale", 1.0)
        if have > want + 0.005:
            raise SystemExit("fix-map: %s's share_scale %s is wider than the corridors its priced locations cover (%.4f)"
                             % (cid, have, want))


# ---------------------------------------------------------------- traffic lever (fixes/traffic-lever.json)

TRAFFIC_FILE = os.path.join(ROOT, "analysis", "crash-profiles", "fixes", "traffic-lever.json")
TRAFFIC_CASES = ("network_built", "no_network")
# How far the lever read crash by crash on this window's crashes may sit from modeshift.py's own citywide result,
# which counts 2017 to 2024: 2 points, or 10% of modeshift's figure where that is larger. The no-network case nearly
# doubles KSI on seven times the riding, and 2018 to 2025 holds 192 KSI people in bike crashes with no motor vehicle
# against 2017 to 2024's 179, which moves it about 4 points. A bigger gap means the road-user groups no longer match.
TRAFFIC_TOLERANCE = 0.02


def crash_traffic_factor(users, F, q):
    """(KSI factor, other-hurt factor) on one crash: what the car-trip cut leaves of its KSI people and of its other
    people hurt, each person taking their road-user group's multiplier from modeshift.py (KSI people its KSI one,
    everyone else its people-hurt one). users is fix-reach.py's {group: (people hurt, KSI people)}. A factor above 1
    is more people hurt."""
    K = sum(v[1] for v in users.values())
    O = sum(v[0] - v[1] for v in users.values())
    k = sum(v[1] * F[g]["ksi"][q] for g, v in users.items())
    o = sum((v[0] - v[1]) * F[g]["hurt"][q] for g, v in users.items())
    return (k / K if K else 1.0), (o / O if O else 1.0)


def traffic_factors(lever, crashes, scen, case, q):
    """crash_traffic_factor on every crash, as two lists (KSI, other hurt)."""
    F = lever["scenarios"][scen][case]["factors"]
    pairs = [crash_traffic_factor(u, F, q) for u in crashes.users]
    return [a for a, _ in pairs], [b for _, b in pairs]


def traffic_avoided(crashes, remk, remo, fk, fo, added):
    """(people hurt, KSI people) a year the car-trip cut avoids on what remk, remo leave, net of the people hurt on the
    new transit trips (added, a year), who are on no crash in the police data."""
    dk = sum(K * r * (1 - f) for K, r, f in zip(crashes.k, remk, fk))
    do = sum(O * r * (1 - f) for O, r, f in zip(crashes.o, remo, fo))
    return (dk + do) / YEARS - added["hurt"], dk / YEARS - added["ksi"]


MODE_SHIFT_FILE = os.path.join(ROOT, "analysis", "crash-profiles", "fixes", "mode-shift.json")


LEVER_GROUPS = ("occupant", "ped_mv", "bike_mv", "other_mv", "bike_nomv", "other_nomv", "parked_other")


def lever_multipliers(lever, V, d, q):
    """modeshift.run's multipliers, written out from traffic-lever.json's own inputs (the P_CITY exponents, network
    built): V the motor-vehicle-miles factor, d the points of all trips that move to walking, transit and biking.
    Returns ({group: {"hurt": {q: x}, "ksi": {q: x}}}, (people hurt, KSI people) a year on the new transit trips).
    check_lever() holds it to the export's own 30% and 20% factors."""
    inp, old = lever["inputs"], lever["trip_shares_today"]
    E = {k: v[q] for k, v in inp["exponents"].items()}
    W = (old["walk"] + d["walk"]) / old["walk"]
    B = (old["bike"] + d["bike"]) / old["bike"]
    vru = V ** E["e_mv_vru"]
    m = {"occupant": (V ** E["e_occ_h"], V ** E["e_occ_k"]), "ped_mv": (vru * W ** E["s_ped"],) * 2,
         "bike_mv": (vru * B ** E["s_bike"],) * 2, "other_mv": (vru,) * 2, "bike_nomv": (B ** E["s_nomv"],) * 2,
         "other_nomv": (1.0, 1.0), "parked_other": (1.0, 1.0)}
    nt = d["transit"] / 100 * inp["trips_a_weekday"] * inp["weekday_equivalents_a_year"] / 1e6
    return ({g: {"hurt": {q: m[g][0]}, "ksi": {q: m[g][1]}} for g in LEVER_GROUPS},
            (nt * E["transit_h"], nt * E["transit_k"]))


def vfac_from_trips(lever, d, q):
    """modeshift.vfac: 1 less the vehicle miles the shifted car trips no longer drive, over SF's street miles."""
    inp = lever["inputs"]
    cut = sum(d[m] / 100 * inp["trips_a_weekday"] * inp["shifted_trip_miles"][m][q] for m in d) / inp["car_occupancy"][q]
    return 1 - cut / inp["vehicle_miles_a_weekday"][q]


def check_lever(lever):
    """lever_multipliers must give the export's own network-built factors and transit riders at 30% and 20%."""
    old = lever["trip_shares_today"]
    for s, sc in lever["scenarios"].items():
        d = {m: sc["trip_shares"][m] - old[m] for m in ("walk", "transit", "bike")}
        nb = sc["network_built"]
        for q in Q:
            V = vfac_from_trips(lever, d, q)
            F, add = lever_multipliers(lever, V, d, q)
            bad = abs(V - nb["motor_vehicle_miles_factor"][q]) > 1e-5 or any(
                abs(F[g][x][q] - nb["factors"][g][x][q]) > 1e-5 for g in LEVER_GROUPS for x in ("hurt", "ksi")) or any(
                abs(a - nb["transit_riders_added_a_year"][x][q]) > max(0.01, 0.001 * a) for a, x in zip(add, ("hurt", "ksi")))
            if bad:
                raise SystemExit("fix-map: lever_multipliers no longer reproduces traffic-lever.json at %s%% %s" % (s, q))


def fix_lever(lever, ms, q):
    """A fix's lever multipliers and transit riders: its cut of car trips moves 53 x cut points of trips to walking,
    transit and biking in its own mix (what is left of the mix is trips not made); its vehicle miles fall by the miles
    its study measured, or else by the shifted trips' miles as modeshift counts them."""
    pts = lever["trip_shares_today"]["car"] * ms["cut"][q]
    d = {m: pts * ms["mix"].get(m, 0.0) for m in ("walk", "transit", "bike")}
    V = 1 - ms["miles"][q] if ms.get("miles") else vfac_from_trips(lever, d, q)
    return lever_multipliers(lever, V, d, q)


def car_share_after(lever, ms, ids, q):
    """Today's car share times (1 - cut) for every fix in ids with a measured car-trip cut."""
    x = lever["car_share_today"]
    for i in ids:
        if i in ms:
            x *= 1 - ms[i]["cut"][q]
    return x


def text_reach(crashes, gname, text, entry_mvs, share, known):
    """(place expression, movements, how) for an entry whose share comes from its target_share text: the crashes the
    text names where a crash field records them (SUBSET_TEXT, the street classes of a "residential ... + collector ...
    = A of B" text, a movement the text opens with, "in the dark"), within the entry's movement when they hold the
    share there; else the entry's movement; else the whole family. A set is used only if it holds at least the share
    (within TEXT_FIT), so the share is spread over crashes that can carry it."""
    low = (text or "").strip().lower()
    tag, tmvs = None, None
    for pat, tg, mv in SUBSET_TEXT:
        if re.match(r"\W*" + pat, low):
            tag, tmvs = tg, mv
            break
    if tag is None and tmvs is None:
        m = re.match(r"\s*((?:residential|collector|arterial)\b.*?)=\s*[\d,]+\s+of\b", low)
        if m:
            cls = sorted(set(re.findall(r"(?:^|\+)\s*(arterial|collector|residential)\b", m.group(1))))
            tag = "|".join(cls) or None
    if tag is None and tmvs is None:
        tmvs = next(([mv] for mv in sorted(known, key=lambda x: (-len(x), x)) if low.startswith(mv.lower())), None)
    if tag is None and re.search(r"\bin the dark\b", low):
        tag = "dark"
    cands = []
    if tag:
        cands.append((tag, tmvs or entry_mvs, "the crashes the text names"))
        if tmvs is None and entry_mvs:
            cands.append((tag, None, "the crashes the text names"))
    if tmvs or entry_mvs:
        cands.append((None, tmvs or entry_mvs, "the movement the entry names"))
    cands.append((None, None, "the whole family"))
    for place, mvs, how in cands:
        fh = crashes.frac(gname, crashes.reached(gname, place, mvs))[0]
        if how == "the whole family" or fh * (1 + TEXT_FIT) >= share:
            return place, mvs, how


# ---------------------------------------------------------------- cost

def first_clause(u):
    return re.split(r"[;(]", u or "", maxsplit=1)[0].strip().lower()


PUT_IN_PLACE_FILE = os.path.join(ROOT, "analysis", "crash-profiles", "fixes", "put-in-place.json")
PUT_IN_PLACE = json.load(open(PUT_IN_PLACE_FILE, encoding="utf-8")) if os.path.exists(PUT_IN_PLACE_FILE) else {"fixes": {}}


def put_in_place_cost(pip):
    """A yearly public cost for a fix whose record gives none (a law, a rule, a permit term): its one-time lawmaking and
    rollout cost, a statewide one at SF's share of California's residents, spread over life_years, plus any yearly
    administration. outside_budget (car buyers, bars) is carried beside it and never added."""
    share = PUT_IN_PLACE["sf_residents"] / PUT_IN_PLACE["california_residents"]
    life = pip["life_years"]
    lo = (pip["statewide_once"][0] * share + pip["sf_once"][0]) / life + pip.get("yearly", [0, 0])[0]
    hi = (pip["statewide_once"][1] * share + pip["sf_once"][1]) / life + pip.get("yearly", [0, 0])[1]
    out = {"low": lo, "mid": (lo + hi) / 2, "high": hi,
           "basis": "cost to put in place (%s): %s %s" % (pip["kind"], pip["inputs"], PUT_IN_PLACE["tag"]), "put_in_place": True}
    if pip.get("outside_budget"):
        out["outside_budget"] = pip["outside_budget"]
    if pip.get("published"):  # the nearest published fiscal analysis, and whether it sets, bounds or only frames the figure
        pb = pip["published"]
        out["published"] = {"figure": pb["figure"], "url": pb["url"], "tag": pb["tag"], "use": pb["use"]}
    return out


def annual_cost(rec):
    """Return ({low, mid, high, basis}, None) or (None, reason)."""
    c = rec.get("cost") or {}
    lo, hi = c.get("low"), c.get("high")
    if lo is None and hi is None:
        return None, "no cost"
    one_bound = lo is None or hi is None
    lo = hi if lo is None else lo
    hi = lo if hi is None else hi
    unit = c.get("unit") or ""
    fc = first_clause(unit)
    life = rec.get("life_years")
    note = []
    if one_bound:
        note.append("one cost bound only")
    if lo == 0 and hi == 0:
        pip = PUT_IN_PLACE["fixes"].get(rec["id"])
        if pip is None:
            raise SystemExit("fix-map: %s has no public cost; give it a cost to put in place in %s" % (rec["id"], PUT_IN_PLACE_FILE))
        return put_in_place_cost(pip), None
    rid = rec["id"]
    annual = bool(re.search(r"\b(a|per) year\b|annual", fc))
    per_unit = bool(re.search(r"\bper (?!year\b)\w+", fc)) and not re.search(r"^per year", fc)
    mult_lo = mult_hi = 1
    if rid in COST_TOTAL_OVER_YEARS:
        n = COST_TOTAL_OVER_YEARS[rid]
        return {"low": lo / n, "mid": (lo + hi) / 2 / n, "high": hi / n,
                "basis": "program total over %d years (%s)" % (n, fc[:60])}, None
    if per_unit:
        if rid not in UNITS:
            return None, "per-unit cost (%s) and the record gives no SF unit count to reach the target share" % fc[:70]
        mult_lo, mult_hi, ub = UNITS[rid]
        note.append("units: " + ub)
    if annual:
        a_lo, a_hi = lo * mult_lo, hi * mult_hi
        note.insert(0, "per-year cost")
    else:
        if not life:
            return None, "one-time cost (%s) with no life_years" % fc[:70]
        a_lo, a_hi = lo * mult_lo / life, hi * mult_hi / life
        note.insert(0, "one-time cost over %s years" % life)
    return {"low": a_lo, "mid": (a_lo + a_hi) / 2, "high": a_hi, "basis": "; ".join(note)}, None


# ---------------------------------------------------------------- scope

AREA_IDS = {
    "ltn-cell-program-citywide", "ltn-cells-calmed-bike-corridors", "street-hierarchy-through-network", "circulation-plan-sectors",
    "superblock-and-car-free-centre-program", "citywide-default-20mph", "neighbourhood-signed-20mph-zones",
    "area-wide-engineered-20mph-zones", "citywide-speed-camera-network", "rotating-mobile-camera-coverage",
    "school-streets-citywide-program", "citywide-daylighting-every-corner", "slow-streets-network",
    "area-cordon-congestion-charge", "community-area-safety-plans",
    "camera-enforced-filters-state-law", "lift-camera-cap", "connected-network-plan",
}
SPOT_LEVERS = {"street design", "signals"}
# Fixes outside those levers that are still installed at chosen sites or corridors: cameras on set approaches or
# streets, signs, islands, guards at schools, transit lanes, track crossings and street-by-street truck limits.
SPOT_IDS = {
    "fixed-speed-cameras", "red-light-cameras", "stop-and-turn-cameras", "failure-to-yield-cameras",
    "section-control-corridor-cameras", "bike-lane-parking-cameras", "phone-detection-cameras",
    "double-parking-and-loading-enforcement", "speed-feedback-signs", "bus-stop-boarding-islands",
    "school-crossing-guards", "school-zone-measures", "red-transit-lanes", "rail-track-crossings",
    "heavy-truck-street-and-time-limits",
}


SCOPE_OVERRIDE = {}  # from reach.json "scope", for street-by-street fixes whose lever is not street design or signals


def scope_of(rec):
    if rec["id"] in SCOPE_OVERRIDE:
        return SCOPE_OVERRIDE[rec["id"]]
    if rec["id"] in AREA_IDS or any(m.startswith("area:") for m in rec.get("merged_from", [])):
        return "area-wide"
    if rec.get("lever") in SPOT_LEVERS or rec["id"] in SPOT_IDS:
        return "corner or corridor"
    # Bryan, 2026-11-28: anything not installed at individual places or corridors, that takes effect across the city,
    # a district or a zone, is area-wide: vehicle and fleet rules, laws and limits, citywide programs and enforcement.
    return "area-wide"


# Bryan, 2026-12-03, on the explorer's scope control: "Separate this to show Area-wide, corner, and corridor as
# checkbox multiselect and default to all selected." So a corner-or-corridor fix is one or the other: a corner fix acts
# at intersections (its reach.json place names a corner class, or it is a signal, crossing or turn treatment with no
# place), a corridor fix along blocks.
CORNER_PLACES = ("signalized", "unsignalized", "intersection", "stop_controlled", "uncontrolled", "all_way_stop")
CORNER_IDS = {  # corner fixes reach.json doesn't place
    "crossing-guardrail", "grade-separated-crossing", "protected-intersection", "single-colored-bike-crossing",
    "slip-lane-removal", "two-way-track-crossing-redesign", "school-crossing-guards", "stop-and-turn-cameras",
    "failure-to-yield-cameras", "rail-track-crossings",
}


# fixes/fix-steps.json: a step (a law or plan a fix needs), a subset (a part of a fix) or a duplicate keeps its record
# and id, but is neither ranked nor stacked; fix-explorer.py folds its card into its first parent's. Protected bike
# lanes is quick-build-separated-lane on the plan's unbuilt separated miles (reach.json), with the plan's car-trip
# credit (mode-shift.json) and curb protection on the same miles beside it; the plan and the curb-protected lane fold
# into it (Bryan, 2026-12-03: "Why is build protected bike network as a whole separate from quick build and curb
# protected lanes?").
STEPS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixes", "fix-steps.json")
with open(STEPS_FILE, encoding="utf-8") as _f:
    FOLDED = {k: {"class": v["class"], "parents": v["parent"] if isinstance(v["parent"], list) else [v["parent"]]}
              for k, v in json.load(_f)["fixes"].items() if v["class"] != "fix"}
MERGED_INTO = {k: v["parents"][0] for k, v in FOLDED.items()}
_bad = {k: p for k, v in FOLDED.items() for p in v["parents"] if p in FOLDED}
assert not _bad, "fix-steps.json: every parent must be class fix: %s" % _bad
# A step (a law, plan or pilot a fix needs) carries no figure of its own: its studies measured the places the fixes it
# leads to were built, so its benefit is those fixes' (effect scope audit, 2026-12-03).
STEP_IDS = {k for k, v in FOLDED.items() if v["class"] == "step"}
STEP_REASON = "step: a law, plan or pilot that leads to %s, which carry the benefit, so it has no figure of its own"
with open(STEPS_FILE, encoding="utf-8") as _f:
    REMOVED = json.load(_f).get("removed", {})
BIKE_CARD = "quick-build-separated-lane"
# How much of each fix SF already has; at threshold_in_place or more a fix is listed as already in place, not ranked
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixes", "fix-status.json"), encoding="utf-8") as _f:
    STATUS = json.load(_f)
IN_PLACE = {k for k, v in STATUS["fixes"].items() if (v.get("share_in_place") or 0) >= STATUS["threshold_in_place"]}


def spot_of(rec, place):
    """"corner" or "corridor" for a corner-or-corridor fix; None for an area-wide one."""
    if scope_of(rec) != "corner or corridor":
        return None
    if place:
        toks = [t for t in re.split(r"[&|]", place) if not t.startswith("!")]
        return "corner" if any(t in CORNER_PLACES or t.endswith("_corner") for t in toks) else "corridor"
    return "corner" if rec["id"] in CORNER_IDS or rec.get("lever") == "signals" else "corridor"


# ---------------------------------------------------------------- main

def r0(x, n=2):
    return None if x is None else round(x, n)


def group_counts(res):
    """{group name: [people hurt, KSI people]} for every family, the chart's "all other families" row and every
    cross-cut bar in grouping_alternatives, keyed as group_totals() matches them."""
    out = {}
    for f in res["size_families"]["families"]:
        out["%s | %s" % (f["mode"], f["violation"])] = [f["people_injured"], f["ksi_people"]]
    other = next(c for c in res["size_families"]["chart"] if c["mode"] == "all other families")
    out["all other families"] = [other["people_injured"], other["ksi_people"]]
    for g in res["grouping_alternatives"]["groupings"]:
        for b in g["top_bars"]:
            out.setdefault(" | ".join(b["group"]), [b["people_injured"], b["ksi_people"]])
    return dict(sorted(out.items()))


def freeze_lane_counts(path):
    """Write LANE_COUNTS from a results.json counted over LANE_YEARS, the counts the lanes' texts quote."""
    res = load(path)
    if res["years"] != LANE_YEARS:
        raise SystemExit("--freeze-lane-counts needs a results.json for %s, got %s" % (LANE_YEARS, res["years"]))
    out = {"about": "People hurt and KSI people by group, %d to %d, the counts the lanes' target_share texts quote. "
                    "Written once by fix-map.py --freeze-lane-counts from crash-profiles.py --years %d %d; fix-map.py "
                    "reads an 'A of B' text whose B is one of these totals as the share A / B." % tuple(LANE_YEARS * 2),
           "years": LANE_YEARS, "inputs_read_on": res.get("inputs_read_on"), "groups": group_counts(res)}
    with open(LANE_COUNTS, "w", encoding="utf-8") as f:
        f.write(json.dumps(out, indent=1, sort_keys=True, ensure_ascii=False) + "\n")
    print("wrote %s (%d groups)" % (os.path.relpath(LANE_COUNTS, ROOT), len(out["groups"])), file=sys.stderr)


def main():
    global YEARS
    if sys.argv[1:2] == ["--freeze-lane-counts"]:
        return freeze_lane_counts(sys.argv[2])
    res = load(RESULTS)
    YEARS = res["years"][1] - res["years"][0] + 1
    lane_counts = load(LANE_COUNTS)
    if lane_counts["years"] != LANE_YEARS:
        raise SystemExit("%s is for %s, not %s" % (LANE_COUNTS, lane_counts["years"], LANE_YEARS))
    lane_counts = lane_counts["groups"]
    fams = res["size_families"]["families"]
    fam = {}
    for f in fams:
        name = "%s | %s" % (f["mode"], f["violation"])
        fam[name] = {
            "people_hurt": f["people_injured"], "ksi": f["ksi_people"], "mode": f["mode"],
            "movements": {m["movement"]: (m["people_injured"], m["ksi_people"]) for m in f.get("by_movement", [])},
        }
    chart_names = {"%s | %s" % (c["mode"], c["violation"]) for c in res["size_families"]["chart"] if c["mode"] != "all other families"}
    remainder = sorted(n for n in fam if n not in chart_names)
    other_row = next(c for c in res["size_families"]["chart"] if c["mode"] == "all other families")
    tot_h, tot_k = res["totals"]["people_injured"], res["totals"]["ksi_people"]
    stress = {}
    for row in res["family_stress"].get("families", []) if isinstance(res["family_stress"].get("families"), list) else []:
        stress["%s | %s" % (row.get("mode"), row.get("violation"))] = row
    # Cross-cut group names matched exactly, never by substring (a bare "1" sits inside "11 pm"): "<grouping id> |
    # <bar>" for every grouping_alternatives bar, the bar alone when no other grouping has the same bar, and "time |
    # <band>" for each time band's total in level1_margins. Each value is (people hurt, KSI people, the bar's key in
    # lane-counts.json or None).
    cross_totals, bare = {}, collections.defaultdict(list)
    for g in res["grouping_alternatives"]["groupings"]:
        for b in g["top_bars"]:
            key = " | ".join(b["group"])
            cross_totals["%s | %s" % (g["id"], key)] = (b["people_injured"], b["ksi_people"], key)
            bare[key].append((b["people_injured"], b["ksi_people"], key))
    for key, vals in bare.items():
        if len(vals) == 1:
            cross_totals.setdefault(key, vals[0])
    for t in res["level1_margins"]["time"]:
        cross_totals.setdefault("time | " + t["value"], (t["people_injured"], t["ksi_people"], None))

    lanes = read_lanes()
    fill = lanes.pop("fill", {"fixes": [], "gaps": []})
    records = {}
    for ln in sorted(lanes):
        for x in lanes[ln].get("fixes", []):
            records[(ln, x["id"])] = json.loads(json.dumps(x))
    fill_log = apply_fill(records, fill)
    merged = merge(records)
    for cid in sorted(merged):   # a package record takes another fix's crash groups (fill.json groups_from)
        src = merged[cid].pop("groups_from", None)
        if src:
            if src not in merged:
                raise SystemExit("fix-map: %s takes its groups from %s, which is no fix" % (cid, src))
            merged[cid]["groups"] = json.loads(json.dumps(merged[src]["groups"]))
    critique = load(os.path.join(LANES, "critique.json"))

    family_names = set(fam)
    reach = Reach(fam, remainder)
    sig = reach.data["units"]["signalized_intersections"]
    for _i in SIGNAL_COUNT_IDS:
        UNITS[_i] = (sig["value"], sig["value"], SIGNALS_NOTE % ("{:,}".format(sig["value"]), sig["tag"]))
    UNITS["rotating-mobile-camera-coverage"] = mobile_units()
    reach.cfg[CAMERA_NETWORK]["share_scale"] = round(camera_network_scale(reach.data["units"]), 4)
    reach.cfg[CAMERA_NETWORK]["scale_basis"] = camera_network_basis(reach.data["units"])
    reach.cfg[CAMERA_NETWORK]["reach_confidence"] = {
        "level": "low", "why": "Low confidence on reach: the 320 to 740 is how many locations a network design test would "
        "need, not a network anyone has drawn; the reach assumes the new corridors carry the average crashes a mile of "
        "SF's arterials and collectors; and the benefit counts %d new locations while the cost prices all 320 to 740."
        % camera_network_locations()}
    crashes = Crashes()
    lever = load(TRAFFIC_FILE)
    check_lever(lever)
    MODE_SHIFT = load(MODE_SHIFT_FILE)
    for g in fam:
        if crashes.totals(g) != (fam[g]["people_hurt"], fam[g]["ksi"]):
            raise SystemExit("fix-map: %s holds %s in fix-reach.py's crashes and %s in results.json"
                             % (g, crashes.totals(g), (fam[g]["people_hurt"], fam[g]["ksi"])))
    if sum(crashes.totals(g)[0] for g in fam) != tot_h or sum(crashes.totals(g)[1] for g in fam) != tot_k:
        raise SystemExit("fix-map: the families do not add to everyone hurt")
    for _i in sorted(NON_MOTOR_FIXES - set(merged)):
        raise SystemExit("fix-map: NON_MOTOR_FIXES names %s, which is no fix" % _i)
    for _i in sorted(set(MODE_SHIFT["fixes"]) | set(MODE_SHIFT["none"])):
        if _i not in merged:
            raise SystemExit("fix-map: %s names %s, which is no fix" % (MODE_SHIFT_FILE, _i))
    spread_log = []
    reach_log = {}
    for cid in sorted(reach.cfg):
        if cid not in merged:
            reach_log[cid] = {"error": "fix id not in the lanes"}
            continue
        c = reach.cfg[cid]
        entry = {"place": c["place"], "why": c.get("why")}
        if c.get("scope"):
            SCOPE_OVERRIDE[cid] = c["scope"]
            entry["scope"] = c["scope"]
        u = reach.units(cid)
        if u is not None:
            UNITS[cid] = u
            entry["units"] = u[2]
        elif c.get("units"):
            entry["units_error"] = "unit %r not in fix-reach.json" % c["units"]
        elif cid in UNITS and reach.left(cid) != 1.0:
            lo_, hi_, nb = UNITS[cid]
            UNITS[cid] = (lo_ * reach.left(cid), hi_ * reach.left(cid), nb + " x %s not yet treated" % round(reach.left(cid), 4))
            entry["units"] = UNITS[cid][2]
        if c.get("cost"):
            entry["cost_replaced"] = {"lane": merged[cid].get("cost"), "why": "the lane priced timing labour only"}
            merged[cid]["cost"] = dict(c["cost"])
        if c.get("reach_confidence"):
            entry["reach_confidence"] = c["reach_confidence"]
        entry["treated"] = reach.net_note(cid)
        if merged[cid].get("life_years") in (None, "") and c.get("life_years"):
            merged[cid]["life_years"] = c["life_years"]
            entry["life_years"] = "%s (%s)" % (c["life_years"], c.get("life_basis", ""))
        PARTIAL_UNITS.discard(cid)
        reach_log[cid] = entry
    validation = {}
    for cid in sorted(merged):
        errs = validate(merged[cid], family_names)
        if errs:
            validation[cid] = errs

    def group_totals(name, text):
        """(people hurt, KSI people, mode, movements, kind, the LANE_YEARS counts or None)."""
        if name in fam:
            return (fam[name]["people_hurt"], fam[name]["ksi"], fam[name]["mode"], fam[name]["movements"], "family",
                    lane_counts.get(name))
        if name == "all other families":
            return other_row["people_injured"], other_row["ksi_people"], "all", {}, "remainder", lane_counts.get(name)
        exact = re.sub(r" \(cross-cut[^)]*\)$", "", name)
        if exact in cross_totals:
            h, k, key = cross_totals[exact]
            mode = "pedestrian" if "pedestrian" in name else ("who" if name.startswith("who") else "cross")
            return h, k, mode, {}, "cross-cut", lane_counts.get(key) if key else None
        m = re.search(NUM + r"\s+(?:people\s+)?hurt\s*/\s*" + NUM + r"\s+KSI", text or "")
        if m:
            mode = "pedestrian" if "pedestrian" in name else "cross"
            return num(m.group(1)), num(m.group(2)), mode, {}, "cross-cut (count from target_share text)", None
        return None, None, None, {}, "cross-cut, no count found", None

    out_fixes, not_computable, pair_rows = [], [], {}
    annual_costs = {}
    for cid in sorted(merged):
        rec = merged[cid]
        if cid in reach.cfg and reach.cfg[cid].get("every_family"):
            rec = dict(rec, groups=every_family_groups(cid, rec, reach.cfg[cid]["every_family"], fam))
        cost, cost_reason = annual_cost(rec)
        if cid in reach.cfg:
            up = reach.upkeep(cid)
            if cost is not None and up is not None:
                cost = {"low": cost["low"] + up[0], "mid": cost["mid"] + (up[0] + up[1]) / 2, "high": cost["high"] + up[1],
                        "basis": cost["basis"] + "; plus " + up[2]}
        if cid == HIERARCHY_ID:
            cost, cost_reason = hierarchy_cost(annual_costs, merged, reach, reach.data["units"])
        if cid == PACKAGE_ID:
            cost, cost_reason = package_cost(annual_costs, merged, reach)
        annual_costs[cid] = cost
        pairs = []
        chosen = {}
        last_share = {}
        for g in rec.get("groups") or []:
            name = g.get("group") or ""
            if "status" in g and "remove" in str(g["status"]).lower():
                continue
            h, k, mode, movements, kind, lane = group_totals(name, g.get("target_share"))
            e = g.get("effect") or {}
            borrowed = EFFECT_FROM_GROUP.get((cid, name))
            if borrowed:
                src_g = next((x for x in rec.get("groups") or [] if x.get("group") == borrowed[0] and x.get("effect")), None)
                if src_g is None:
                    raise SystemExit("EFFECT_FROM_GROUP: %s has no group %r" % (cid, borrowed[0]))
                e = dict(src_g["effect"])
            eff, ereason = normalise_effect(e, mode if mode != "all" else None, cid)
            if g.get("_no_effect"):
                eff, ereason = None, g["_no_effect"]
            elif cid in reach.cfg and reach.cfg[cid].get("not_computable"):
                eff, ereason = None, reach.cfg[cid]["not_computable"]
            elif cid in STEP_IDS:
                eff, ereason = None, STEP_REASON % ", ".join(FOLDED[cid]["parents"])
            eff, ereason, speed_note = apply_speed_change(g.get("speed_change"), eff, ereason)
            sh = sk = None
            sbasis = None
            ts = str(g.get("target_share") or "")
            reach_row = None
            if h is not None and cid in reach.cfg and kind in ("family", "remainder"):
                tsh = None
                if reach.text_mode(cid, name) == "multiply":
                    a, b, _ = parse_share(ts, h, k, g.get("movement"), movements, lane)
                    tsh = (a, b) if a is not None else None
                sh, sk, sbasis = reach.share(cid, name, g.get("movement"), tsh, g.get("crash_type"))
                reach_row = {"place": reach.place_of(cid, name, g.get("crash_type")), "text_share": tsh}
                last_share[(name, g.get("movement") or "")] = (sh, sk, sbasis)
            elif h is not None:
                if re.match(r"\s*same (reach|basis)", ts, re.I) and (name, g.get("movement") or "") in last_share:
                    sh, sk, sbasis = last_share[(name, g.get("movement") or "")]
                    sbasis = "same reach as the entry before: " + str(sbasis)
                else:
                    sh, sk, sbasis = parse_share(ts, h, k, g.get("movement"), movements, lane)
                last_share[(name, g.get("movement") or "")] = (sh, sk, sbasis)
            reason = None
            if sh is not None and cid in REACH_UNKNOWN:
                sh = sk = None
                sbasis = REACH_UNKNOWN[cid]
            elif sh is not None and cid in PARTIAL_UNITS and not str(sbasis).startswith("stated"):
                sh = sk = None
                sbasis = "the SF unit count covers only part of the reach the text describes (%s)" % UNITS[cid][2]
            sf_note = None
            sm = SF_MIDDLE.get(cid)
            if eff is not None and sm and (sm["unit"] is None or re.search(sm["unit"], str(e.get("unit") or ""))):
                if speed_note:
                    raise SystemExit("SF_MIDDLE: %s has a speed_change effect, which SF's result would overwrite" % cid)
                sf_note = {"sf_result": sm["what"], "sf_middle": round(1 - sm["ratio"], 4), "lane_mid": eff["mid"],
                           "source": _SF_SRC,
                           "applied": "people hurt: middle set to SF's injury crash result, the study's middle kept as the high (ruling of 2026-12-05); killed or seriously hurt: the study's own figure, since SF's check counts injury crashes only and the study has no separate KSI effect"}
                eff = sf_middle(sm, eff)
            elif eff is not None and cid in SF_EVIDENCE:
                ev = next((x for x in SF_EVIDENCE[cid] if x["modes"] is None or mode in x["modes"]), None)
                if ev is not None:
                    lowest = sf_low(ev)
                    sf_note = {"sf_result": ev["what"], "sf_low": round(lowest, 4), "lane_low": eff["low"], "source": _SF_SRC}
                    hurt_hopeful = bool(eff["hurt"]) and eff["hurt"]["low"] > lowest + 1e-9
                    if eff["low"] > lowest + 1e-9 or hurt_hopeful:
                        eff = dict(eff, low=round(min(eff["low"], lowest), 6))
                        if hurt_hopeful:
                            eff["hurt"] = dict(eff["hurt"], low=round(lowest, 6))
                        sf_note["applied"] = "low set to SF's result (lane low was more hopeful)"
                    else:
                        sf_note["applied"] = "no change: the lane's low is already at or below SF's result"
            if h is None:
                reason = "group has no SF count"
            elif eff is None:
                reason = ereason
            elif sh is None:
                reason = sbasis
            row = {
                "_i": len(pairs),
                "group": name, "movement": g.get("movement"), "crash_type": g.get("crash_type"), "kind": kind, "from": g.get("from"),
                "mechanism": g.get("mechanism"), "target_share_text": g.get("target_share"),
                "effect": e, "group_people_hurt": h, "group_ksi": k,
            }
            if reach_row:
                row["reach_place"] = reach_row["place"]
                row["_text_share"] = reach_row["text_share"]
            if sf_note:
                row["sf_evidence"] = sf_note
            if speed_note:
                row["speed_change"] = speed_note
            if borrowed:
                row["effect_from"] = {"group": borrowed[0], "why": borrowed[1]}
            if reason:
                row["computable"] = False
                row["reason"] = reason
            else:
                if reach_row:
                    row["_set"] = reach.reach_set(cid, name, g.get("movement"), g.get("crash_type"))
                else:
                    row["_set"] = None  # a text share: text_reach() picks the crashes per family
                hy, ky = h / YEARS, k / YEARS
                rh = eff["hurt"]
                ak = {q: ky * sk * eff[q] for q in Q}
                ah = {q: (hy - ky) * sh * rh[q] + ak[q] if rh else ak[q] for q in Q}
                row.update({
                    "computable": True, "share_hurt": r0(sh, 4), "share_ksi": r0(sk, 4), "share_basis": sbasis,
                    "effect_fraction": eff, "effect_scope": eff["scope"],
                    "hurt_avoided_per_year": {q: r0(v) for q, v in ah.items()},
                    "ksi_avoided_per_year": {q: r0(v, 3) for q, v in ak.items()},
                })
                if eff["scope"] == "ksi":
                    row["note"] = ("effect measured on killed or seriously injured only: it removes KSI people, who are "
                                   "counted as people hurt avoided too, and no one else")
                elif eff["scope"] == "by severity":
                    row["note"] = ("effect from the power model on the measured change in mean speed (speed_change): KSI "
                                   "people and other people hurt each take their own severity's cut")
                elif eff["scope"] == "mixed":
                    row["note"] = ("some of the effect's values are on killed or seriously injured only: those apply to "
                                   "KSI people, and people hurt take the nearest smaller all-injury value (effect_fraction.hurt)")
                # a crash-type entry (reach.json every_family by_crash_type) reaches only crashes of that type, so
                # entries for different types of one family and movement add
                gk = (name, (g.get("movement") or "") + ("#" + g["crash_type"] if g.get("crash_type") else ""))
                # one entry per group and movement: the first computable in lane order
                if gk not in chosen:
                    chosen[gk] = row
                    row["used"] = True
                else:
                    row["used"] = False
                    row["note"] = (row.get("note", "") + "; " if row.get("note") else "") + "alternate estimate; the first computable entry for this group is used"
            pairs.append(row)
        # A fix whose benefit rows were all dropped as non-crash units, leaving only a harmful side effect, is not
        # computable: its count would be the side effect alone.
        side = side_effect_only(pairs)
        if side:
            for row in pairs:
                if row["computable"]:
                    row["computable"], row["used"], row["reason"] = False, False, side
            chosen = {}
        # A fix that maps one group several times with different movements: those add.
        # A group mapped both without movement and with movements: keep the no-movement entry only.
        by_group = {}
        for (gname, mv), row in chosen.items():
            by_group.setdefault(gname, {})[mv] = row
        use = {}
        for gname, mvs in by_group.items():
            if "" in mvs and len(mvs) > 1:
                for mv, row in mvs.items():
                    if mv:
                        row["used"] = False
                        row["note"] = (row.get("note", "") + "; " if row.get("note") else "") + "covered by this fix's whole-group entry"
                use[gname] = [mvs[""]]
            else:
                use[gname] = [mvs[mv] for mv in sorted(mvs)]
        # effects per family for stacking: (share_h*r, share_k*r) per quantile
        fam_effects = {}
        cross_effects = {}
        for gname, rows in use.items():
            for row in rows:
                if row["kind"] == "family":
                    fam_effects.setdefault(gname, []).append(row)
                elif row["kind"] == "remainder":
                    fam_effects.setdefault("__remainder__", []).append(row)
                else:
                    cross_effects.setdefault(gname, []).append(row)
        # expand remainder to member families not mapped directly
        expanded = {}
        for gname, rows in fam_effects.items():
            if gname == "__remainder__":
                for member in remainder:
                    if member not in fam_effects:
                        mrows = []
                        for r in rows:
                            r2 = dict(r, remainder_applied=True)
                            if r.get("reach_place"):
                                a, b, _ = reach.share(cid, member, r["movement"], r.get("_text_share"), r.get("crash_type"))
                                r2["share_hurt"], r2["share_ksi"] = r0(a or 0.0, 4), r0(b or 0.0, 4)
                                r2["_set"] = reach.reach_set(cid, member, r["movement"], r.get("crash_type"))
                            mrows.append(r2)
                        expanded[member] = mrows
            else:
                expanded[gname] = rows
        # each family term reaches a set of crashes and removes rho of the people in each, crash by crash
        term_sets = {}
        for gname, rows in sorted(expanded.items()):
            sets = []
            for row in rows:
                if row["_set"] is None:
                    try:
                        emv, extra = parse_movements(row["movement"], reach.known)
                    except ValueError:
                        emv, extra = None, None
                    place, mvs, how = text_reach(crashes, gname, row["target_share_text"], None if extra else emv,
                                                 row["share_hurt"], reach.known)
                else:
                    (place, mvs), how = row["_set"], PLACED
                t = {"share_hurt": row["share_hurt"], "share_ksi": row["share_ksi"], "effect": row["effect_fraction"],
                     "place": place, "movements": mvs, "row": row["_i"], "reach": how,
                     "motor_only": cid not in NON_MOTOR_FIXES}
                t.update(crashes.rho(gname, t))
                sets.append(t)
            term_sets[gname] = sets
        factors = crashes.factors(term_sets)
        # the study's place, on the fix's own terms, before mode shift spreads its factors to every crash
        check_study_scope(cid, reach, factors if term_sets else None, crashes, False)
        ms = None if cid in STEP_IDS else MODE_SHIFT["fixes"].get(cid)
        added_fix = {q: (0.0, 0.0) for q in Q}
        if ms:
            # the car trips the fix removes, priced by the traffic lever at 53% x (1 - cut), crash by crash; on the
            # crashes its own effect reaches only when that effect did not already hold its area's traffic fall
            # inside: how much of each crash its own terms count as in the fix's area (1 where placed, the text
            # share over the crashes it is spread on otherwise); outside_reach leaves the cut that part
            inside = {}
            if ms["outside_reach"]:
                for gname, ts in term_sets.items():
                    for t in ts:
                        fh = crashes.frac(gname, t["_idx"])[0]
                        v = min(1.0, t["share_hurt"] / fh) if fh else 1.0
                        for i in t["_idx"]:
                            inside[i] = max(inside.get(i, 0.0), v)
            for q in Q:
                F, added_fix[q] = fix_lever(lever, ms, q)
                ix, fk, fo = factors[q]
                have = dict(zip(ix, zip(fk, fo)))
                nk, no = [], []
                for i in range(crashes.n):
                    a, b = have.get(i, (1.0, 1.0))
                    tk, to = crash_traffic_factor(crashes.users[i], F, q)
                    w = 1 - inside.get(i, 0.0)
                    if w > 0:
                        a, b = a * tk ** w, b * to ** w
                    nk.append(a)
                    no.append(b)
                factors[q] = (list(range(crashes.n)), nk, no)
        tot = {q: list(crashes.avoided(factors[q])) for q in Q}
        for q in Q:
            tot[q][0] -= added_fix[q][0]
            tot[q][1] -= added_fix[q][1]
        for gname, sets in term_sets.items():  # each row's own reach, for the text-share report
            for t in sets:
                spread_log.append({"fix": cid, "family": gname, "row": t["row"], "reach": t["reach"],
                                   "text_share": t["reach"] != PLACED and t["share_hurt"] < 0.9999})
        stack_terms = term_sets
        basis = "families"
        if not stack_terms and cross_effects:
            basis = "cross-cut groups only (not stacked)"
            for gname, rows in cross_effects.items():
                for row in rows:
                    for q in tot:
                        if row.get("hurt_avoided_per_year"):
                            tot[q][0] += row["hurt_avoided_per_year"][q]
                        tot[q][1] += row["ksi_avoided_per_year"][q]
        hurt = {q: tot[q][0] for q in tot}
        ksi = {q: tot[q][1] for q in tot}
        any_pair = bool(stack_terms or cross_effects or ms)
        check_study_scope(cid, reach, None, crashes, any_pair, spot_of(rec, (reach.cfg.get(cid) or {}).get("place")))
        rec_out = {k: rec.get(k) for k in ("id", "name", "lever", "how_it_works", "unit", "cost", "life_years",
                                          "sf_now", "sf_evidence", "who_decides", "evidence_grade", "sources",
                                          "merged_from", "notes", "displacement", "phase_in")}
        rec_out["scope"] = scope_of(rec)
        rec_out["spot"] = spot_of(rec, (reach.cfg.get(cid) or {}).get("place"))
        if cid in MERGED_INTO:
            rec_out["merged_into"] = MERGED_INTO[cid]
            rec_out["folded"] = FOLDED[cid]
        if cid in REMOVED:
            rec_out["removed"] = REMOVED[cid]
        if cid in IN_PLACE:
            rec_out["already_in_place"] = STATUS["fixes"][cid]["share_in_place"]
        if cid in MOST_IT_COULD_REACH:
            rec_out["reach_treated"] = "most it could reach: " + MOST_IT_COULD_REACH[cid]
        if cid in reach.cfg:
            rec_out["reach_treated"] = reach.net_note(cid)
            t_ = reach.cfg[cid].get("treated") or {}
            if t_.get("card"):   # a fix SF already runs in full: the card says so, with its source
                rec_out["in_place"] = {"text": t_["card"], "url": t_.get("card_url"), "source": t_.get("card_source")}
            rec_out["reach_confidence"] = reach.cfg[cid].get("reach_confidence", {"level": "as mapped"})
            if reach.cfg[cid].get("cost"):
                rec_out["cost_replaced_by_reach_json"] = True
        rec_out["groups"] = pairs
        # people avoided a year in each family, mid, counted on the same crashes as the total (the no-motor rule, the
        # overlap of a fix's own terms and its car-trip cut all included), so the families add to the total before
        # the new transit riders' injuries are taken off
        if stack_terms or ms:
            byf = collections.defaultdict(lambda: [0.0, 0.0])
            ix, fk, fo = factors["mid"]
            for i, a, b in zip(ix, fk, fo):
                v = byf[crashes.fam[i]]
                v[0] += (crashes.k[i] * (1 - a) + crashes.o[i] * (1 - b)) / YEARS
                v[1] += crashes.k[i] * (1 - a) / YEARS
            rec_out["by_family"] = {g: [r0(v[0]), r0(v[1], 3)] for g, v in sorted(byf.items()) if abs(v[0]) >= 0.005 or abs(v[1]) >= 0.0005}
            rec_out["by_family_transit_riders"] = [r0(-added_fix["mid"][0]), r0(-added_fix["mid"][1], 3)]
        rec_out["validation_errors"] = validation.get(cid, [])
        rec_out["avoided_basis"] = basis if any_pair else None
        rec_out["hurt_avoided_per_year"] = {q: r0(v) for q, v in hurt.items()} if any_pair else None
        rec_out["ksi_avoided_per_year"] = {q: r0(v, 3) for q, v in ksi.items()} if any_pair else None
        rec_out["annual_cost"] = None if cost is None else {k: (r0(v, 0) if isinstance(v, float) else v) for k, v in cost.items()}
        reasons = []
        if cid in ENABLERS:
            reasons.append("enabler: its benefit comes from building %s, which carries the cost and is ranked instead" % ENABLERS[cid])
        if cid in STEP_IDS:
            reasons.append(STEP_REASON % ", ".join(FOLDED[cid]["parents"]))
        if side:
            reasons.append(side)
        elif not any_pair:
            reasons.append("no computable fix x group pair")
        if cost is None:
            reasons.append(cost_reason)
        cph = cpk = None
        rec_out_note = None
        if any_pair and cost is not None:
            def per(av, q_cost, q_av):
                a = av[q_av]
                if a is None or a <= 0:
                    return None
                return cost[q_cost] / a
            cph = {"low": per(hurt, "low", "high"), "mid": per(hurt, "mid", "mid"), "high": per(hurt, "high", "low")}
            cpk = {"low": per(ksi, "low", "high"), "mid": per(ksi, "mid", "mid"), "high": per(ksi, "high", "low")}
            if cph["mid"] is None and hurt["mid"] <= 0:
                rec_out_note = "no people hurt avoided at mid (effect zero or harmful); ranked by KSI only"
            else:
                rec_out_note = None
        rec_out["cost_per_person_hurt_avoided"] = None if cph is None else {q: r0(v, 0) for q, v in cph.items()}
        rec_out["cost_per_ksi_avoided"] = None if cpk is None else {q: r0(v, 0) for q, v in cpk.items()}
        if any_pair:
            other_h = {q: max(hurt[q] - ksi[q], 0) for q in hurt}
            v_bla = {q: ksi[q] * BLA_PER_KSI_2024 + other_h[q] * BLA_PER_OTHER_HURT_2024 for q in hurt}
            v_us = {q: ksi[q] * USDOT_PER_KSI + other_h[q] * USDOT_PER_OTHER_HURT for q in hurt}
            rec_out["value_avoided_per_year"] = {
                "bla_economic_2024": {q: r0(v, 0) for q, v in v_bla.items()},
                "usdot_comprehensive_2024": {q: r0(v, 0) for q, v in v_us.items()},
            }
            if cost is not None and cost["mid"] > 0:
                rec_out["benefit_cost_ratio_mid"] = {
                    "bla_economic": r0(v_bla["mid"] / cost["mid"], 2),
                    "usdot_comprehensive": r0(v_us["mid"] / cost["mid"], 2),
                }
            else:
                rec_out["benefit_cost_ratio_mid"] = None
        rec_out["computable"] = not reasons
        if any_pair and cost is not None and rec_out_note:
            rec_out["note"] = rec_out_note
        rec_out["not_computable_reasons"] = reasons
        rec_out["_factors"] = factors if (stack_terms or ms) else None
        rec_out["_added"] = added_fix
        if ms:
            car_trips_year = lever["inputs"]["trips_a_weekday"] * lever["car_share_today"] / 100 * lever["inputs"]["weekday_equivalents_a_year"]
            removed = {q: ms["cut"][q] * car_trips_year for q in Q}
            rec_out["mode_shift"] = {
                "cut": ms["cut"], "car_share_after": {q: r0(lever["car_share_today"] * (1 - ms["cut"][q]), 3) for q in Q},
                "car_trips_removed_a_year": {q: r0(v, 0) for q, v in removed.items()},
                "transit_riders_added_a_year": {q: {"hurt": r0(added_fix[q][0], 3), "ksi": r0(added_fix[q][1], 4)} for q in Q},
                "cost_per_car_trip_removed": None if cost is None else {
                    "low": r0(cost["low"] / removed["high"], 2) if removed["high"] > 0 else None,
                    "mid": r0(cost["mid"] / removed["mid"], 2) if removed["mid"] > 0 else None,
                    "high": r0(cost["high"] / removed["low"], 2) if removed["low"] > 0 else None},
                "outside_reach": ms["outside_reach"], "mix": ms["mix"], "miles": ms.get("miles"), "measured": ms["measured"], "how": ms["how"],
                "studies": ms["studies"], "source": ms["source"]}
        elif cid in MODE_SHIFT.get("audit", {}):
            rec_out["mode_shift_none"] = MODE_SHIFT["audit"][cid]["line"]
        elif cid in MODE_SHIFT["none"]:
            rec_out["mode_shift_none"] = MODE_SHIFT["none"][cid]
        rec_out["stack_terms"] = {g: [{k: v for k, v in t.items() if not k.startswith("_")} for t in ts]
                                  for g, ts in term_sets.items()} if any_pair else None
        if cid in NOT_STACKABLE:
            rec_out["not_stackable"] = NOT_STACKABLE[cid]
        out_fixes.append(rec_out)
        for row in pairs:
            if not row["computable"]:
                not_computable.append({"fix": cid, "group": row["group"], "movement": row["movement"], "reason": row["reason"]})
        if any_pair and cost is None:
            not_computable.append({"fix": cid, "group": "(cost)", "movement": None, "reason": cost_reason})

    # ---------------------------------------------------------------- ranking
    # the merged Protected bike lanes card also shows curb protection on its own miles: the curb-protected record's
    # cost a mile, on the plan's unbuilt separated miles (the card's units, plan_sep_new_miles)
    by_id = {f["id"]: f for f in out_fixes}
    cnp, curb = by_id.get(BIKE_CARD), by_id.get("curb-protected-bike-lane")
    u_card, u_curb = reach.units(BIKE_CARD), reach.units("curb-protected-bike-lane")
    if cnp and curb and curb.get("annual_cost") and u_card and u_curb and u_curb[0]:
        k_ = round(u_card[0] / u_curb[0], 4)   # the card's unbuilt plan miles over the curb record's own (netted) miles
        cnp["alt_cost"] = {"label": "concrete curbs", "low": r0(curb["annual_cost"]["low"] * k_, 0),
                           "mid": r0(curb["annual_cost"]["mid"] * k_, 0), "high": r0(curb["annual_cost"]["high"] * k_, 0),
                           "basis": "curb-protected-bike-lane's cost a mile on the card's %s miles (x %s of the curb record's miles)" % (round(u_card[0], 1), k_)}
    ranked = [f for f in out_fixes if f["computable"] and f["cost_per_person_hurt_avoided"] and f["id"] not in MERGED_INTO
              and f["id"] not in IN_PLACE and f["id"] not in REMOVED
              and f["cost_per_person_hurt_avoided"]["mid"] is not None and f["avoided_basis"] == "families"]
    ranked.sort(key=lambda f: (f["cost_per_person_hurt_avoided"]["mid"], -f["hurt_avoided_per_year"]["mid"], f["id"]))
    ranking = [{
        "rank": i + 1, "id": f["id"], "name": f["name"], "lever": f["lever"], "scope": f["scope"],
        "cost_per_person_hurt_avoided_mid": f["cost_per_person_hurt_avoided"]["mid"],
        "cost_per_ksi_avoided_mid": f["cost_per_ksi_avoided"]["mid"] if f["cost_per_ksi_avoided"] else None,
        "hurt_avoided_per_year_mid": f["hurt_avoided_per_year"]["mid"],
        "ksi_avoided_per_year_mid": f["ksi_avoided_per_year"]["mid"],
        "annual_cost_mid": f["annual_cost"]["mid"], "evidence_grade": f.get("evidence_grade"),
        "put_in_place": bool(f["annual_cost"].get("put_in_place")),
        "reach_confidence": (f.get("reach_confidence") or {}).get("level"),
        "most_it_could_reach": str(f.get("reach_treated", "")).startswith("most it could reach"),
    } for i, f in enumerate(ranked)]
    ksi_ranked = [f for f in out_fixes if f["computable"] and f["cost_per_ksi_avoided"] and f["id"] not in MERGED_INTO
                  and f["id"] not in IN_PLACE and f["id"] not in REMOVED
                  and f["cost_per_ksi_avoided"]["mid"] is not None and f["avoided_basis"] == "families"]
    ksi_ranked.sort(key=lambda f: (f["cost_per_ksi_avoided"]["mid"], -f["ksi_avoided_per_year"]["mid"], f["id"]))
    ranking_ksi = [{"rank": i + 1, "id": f["id"], "cost_per_ksi_avoided_mid": f["cost_per_ksi_avoided"]["mid"],
                    "ksi_avoided_per_year_mid": f["ksi_avoided_per_year"]["mid"]} for i, f in enumerate(ksi_ranked)]

    # ---------------------------------------------------------------- stacks
    stackable = [f for f in out_fixes if f["computable"] and f["avoided_basis"] == "families"
                 and f["annual_cost"] is not None and not f.get("not_stackable") and f["id"] not in MERGED_INTO
                 and f["id"] not in IN_PLACE and f["id"] not in REMOVED]
    year_h, year_k = tot_h / YEARS, tot_k / YEARS
    K, O = crashes.k, crashes.o

    counted = {f["id"]: f for f in out_fixes if f["_factors"]}
    where = one_per_kind.places()
    count = one_per_kind.Count(K, O, {i: f["_factors"] for i, f in counted.items()}, {i: f["_added"] for i, f in counted.items()},
                               [where[c] for c in crashes.case], YEARS)

    def apply(f, q, remk, remo):
        """choose()'s count, every fix on its own: (people hurt, KSI people) a year the fix avoids on what remK, remO
        leave, and the new remainders."""
        ix, fk, fo = f["_factors"][q]
        dk = do = 0.0
        nk, no = [], []
        for i, a, b in zip(ix, fk, fo):
            rk, ro = remk[i], remo[i]
            x, y = rk * a, ro * b
            dk += K[i] * (rk - x)
            do += O[i] * (ro - y)
            nk.append(x)
            no.append(y)
        ah, ak = f["_added"][q]
        return (dk + do) / YEARS - ah, dk / YEARS - ak, (ix, nk, no)

    def step_row(n, f, c, dh, dk, cum_cost, cum_h, cum_k):
        return {
            "step": n, "id": f["id"], "scope": f["scope"], "annual_cost": r0(c, 0),
            "marginal_hurt_avoided": r0(dh), "marginal_ksi_avoided": r0(dk, 3),
            "marginal_cost_per_person_hurt": r0(c / dh, 0) if dh > 0 else None,
            "marginal_cost_per_ksi": r0(c / dk, 0) if dk > 0 else None,
            "cumulative_annual_cost": r0(cum_cost, 0), "cumulative_hurt_avoided": r0(cum_h),
            "cumulative_ksi_avoided": r0(cum_k, 3),
            "share_of_people_hurt_avoided": r0(cum_h / year_h, 4), "share_of_ksi_avoided": r0(cum_k / year_k, 4),
        }

    def check_remaining(remk, remo, label):
        """Allocation check: no crash has more avoided than it holds (remaining at least 0), and no family has more
        KSI people or other people hurt avoided than it holds. Harm added has no ceiling."""
        by = collections.defaultdict(lambda: [0.0, 0.0])
        for i in range(crashes.n):
            if not (remk[i] >= -1e-12 and remo[i] >= -1e-12):
                raise SystemExit("fix-map: %s leaves crash %s at %s, %s" % (label, crashes.case[i], remk[i], remo[i]))
            by[crashes.fam[i]][0] += K[i] * (1 - remk[i]) + O[i] * (1 - remo[i])
            by[crashes.fam[i]][1] += K[i] * (1 - remk[i])
        for g, (h, k) in by.items():
            fk_, fo_ = fam[g]["ksi"], fam[g]["people_hurt"] - fam[g]["ksi"]
            if not (k <= fk_ + 1e-6 and h - k <= fo_ + 1e-6):
                raise SystemExit("fix-map: %s avoids %.3f hurt and %.3f KSI in %s, which holds %s and %s"
                                 % (label, h, k, g, fam[g]["people_hurt"], fam[g]["ksi"]))

    def choose(cands, metric):
        """The fixes a stack holds, before any order: cheapest first per person avoided at the middle, each on what every
        fix before it left, one from each set of versions or alternatives, until no other helps anyone. Every fix
        counts here, whatever its kind, so a fix is left out only when it helps no one."""
        remk, remo = [1.0] * crashes.n, [1.0] * crashes.n
        added = set()
        pool = sorted(cands, key=lambda f: f["id"])
        while True:
            best = None
            for f in pool:
                if f["id"] in added or any((f["id"], a) in CONFLICTS for a in added):
                    continue
                dh, dk, new = apply(f, "mid", remk, remo)
                gain = dh if metric == "hurt" else dk
                if gain <= 1e-9:
                    continue
                key = (f["annual_cost"]["mid"] / gain, -gain, f["id"])
                if best is None or key < best[0]:
                    best = (key, f, new)
            if best is None:
                return added
            _, f, (ix, nk, no) = best
            for i, x, y in zip(ix, nk, no):
                remk[i], remo[i] = x, y
            added.add(f["id"])

    def build_stack(cands, metric):
        """choose()'s fixes, cheapest first per person avoided with one fix of each kind counted on a crash, then any that
        add no one."""
        ids = choose(cands, metric)
        order = count.order(ids, 0 if metric == "hurt" else 1, {i: by_id[i]["annual_cost"]["mid"] for i in ids})
        return {"steps": replay(order, "mid", "mid"), "not_added": sorted(f["id"] for f in cands if f["id"] not in ids)}

    by_id = {f["id"]: f for f in out_fixes}

    def replay(order, q, cq):
        """The same fixes in the same order with every effect at q and every cost at cq, harmful effects included."""
        steps, cum_cost, cum_h, cum_k = [], 0.0, 0.0, 0.0
        rows, left = count.replay(order, q)
        for fid, (dh, dk) in zip(order, rows):
            f = by_id[fid]
            cum_cost += f["annual_cost"][cq]
            cum_h += dh
            cum_k += dk
            steps.append(step_row(len(steps) + 1, f, f["annual_cost"][cq], dh, dk, cum_cost, cum_h, cum_k))
        check_remaining(left.k, left.o, "a stack at %s" % q)
        return steps

    def add_band(st):
        """Each step's cumulative people avoided with every effect at its low and at its high, same order and costs."""
        order = [x["id"] for x in st["steps"]]
        for qq in ("low", "high"):
            for s_, r_ in zip(st["steps"], replay(order, qq, "mid")):
                for k_ in ("cumulative_hurt_avoided", "cumulative_ksi_avoided", "share_of_people_hurt_avoided",
                           "share_of_ksi_avoided"):
                    s_[k_ + "_" + qq] = r_[k_]

    def budget_row(budget, steps):
        """What a budget buys: the package's fixes, its actual annual spend and the people it avoids."""
        last = steps[-1] if steps else None
        if last is None:
            return {"budget": budget, "fixes": 0, "ids": [], "annual_cost": 0, "hurt_avoided": 0, "ksi_avoided": 0,
                    "share_of_people_hurt_avoided": 0, "share_of_ksi_avoided": 0}
        return {"budget": budget, "fixes": len(steps), "ids": [x["id"] for x in steps],
                "annual_cost": last["cumulative_annual_cost"],
                "hurt_avoided": last["cumulative_hurt_avoided"], "ksi_avoided": last["cumulative_ksi_avoided"],
                "share_of_people_hurt_avoided": last["share_of_people_hurt_avoided"],
                "share_of_ksi_avoided": last["share_of_ksi_avoided"]}

    def fill_budgets(ids, metric):
        """For each budget, the stack's fixes that fit, cheapest first per person avoided on what is left."""
        price = {i: by_id[i]["annual_cost"]["mid"] for i in ids}
        return [budget_row(b, replay(count.order(ids, 0 if metric == "hurt" else 1, price, b), "mid", "mid")) for b in BUDGETS]

    def fill_in_order(order, q, cq):
        """For each budget, the fixes of a fixed order that fit, in that order (a fix that does not fit is skipped and
        the fill goes on), replayed at effect q and cost cq."""
        out = []
        for b in BUDGETS:
            pick, spent = [], 0.0
            for fid in order:
                c = by_id[fid]["annual_cost"][cq]
                if spent + c <= b + 1e-6:
                    pick.append(fid)
                    spent += c
            out.append(budget_row(b, replay(pick, q, cq)))
        return out

    def summarise(stack, budgets):
        end = stack["steps"][-1] if stack["steps"] else None
        return {"at_budgets": budgets,
                "end": None if end is None else {k: end[k] for k in (
                    "step", "cumulative_annual_cost", "cumulative_hurt_avoided", "cumulative_ksi_avoided",
                    "share_of_people_hurt_avoided", "share_of_ksi_avoided")}}

    stacks = {}
    for name, cands, metric in [
        ("greedy_by_people_hurt", stackable, "hurt"),
        ("greedy_by_ksi", stackable, "ksi"),
        ("area_wide_only", [f for f in stackable if f["scope"] == "area-wide"], "hurt"),
        ("corner_and_corridor_only", [f for f in stackable if f["scope"] == "corner or corridor"], "hurt"),
        ("area_wide_and_corner_corridor", [f for f in stackable if f["scope"] in ("area-wide", "corner or corridor")], "hurt"),
        # the explorer's scope checkboxes take any union of area-wide, corner and corridor (spot_of())
        ("corner_only", [f for f in stackable if f.get("spot") == "corner"], "hurt"),
        ("corridor_only", [f for f in stackable if f.get("spot") == "corridor"], "hurt"),
        ("area_wide_and_corner", [f for f in stackable if f["scope"] == "area-wide" or f.get("spot") == "corner"], "hurt"),
        ("area_wide_and_corridor", [f for f in stackable if f["scope"] == "area-wide" or f.get("spot") == "corridor"], "hurt"),
    ]:
        st = build_stack(cands, metric)
        add_band(st)
        st.update(summarise(st, fill_budgets([x["id"] for x in st["steps"]], metric)))
        st["ranked_by"] = "cost per %s avoided on what remains, mid" % ("person hurt" if metric == "hurt" else "KSI person")
        st["candidates"] = len(cands)
        stacks[name] = st
        # no two fixes in one stack credit the same mode-shift source, or the car trips it found count twice. A source
        # is a study and the effect taken from it: Handy et al.'s review gives the Muni levers two different
        # elasticities (in-vehicle time, frequency), which are two sources
        seen = {}
        for x in st["steps"]:
            ms_ = MODE_SHIFT["fixes"].get(x["id"]) or {}
            for sid in ms_.get("studies", []):
                key = (sid, ms_.get("measured"))
                if key in seen:
                    sys.exit("fix-map: %s and %s in stack %s both credit mode-shift study %s for the same effect"
                             % (seen[key], x["id"], name, sid))
                seen[key] = x["id"]
    order = [x["id"] for x in stacks["greedy_by_people_hurt"]["steps"]]

    def optimistic_order():
        """greedy_by_people_hurt's order, then the fixes it left out because their middle avoids no one but whose
        high does: added greedily at their high (costs low) on what the order before them leaves, so an optimistic
        stack keeps every fix at its optimistic value rather than dropping it on the middle's sign."""
        _, left = count.replay(order, "high")
        out, added = list(order), set(order)
        while True:
            best = None
            for f in sorted(stackable, key=lambda f: f["id"]):
                if f["id"] in added or any((f["id"], a) in CONFLICTS for a in added):
                    continue
                dh = left.gain(f["id"])[0]
                if dh <= 1e-9:
                    continue
                key = (f["annual_cost"]["low"] / dh, -dh, f["id"])
                if best is None or key < best[0]:
                    best = (key, f["id"])
            if best is None:
                return out
            left.add(best[1])
            out.append(best[1])
            added.add(best[1])

    for label, eq, cq in (("optimistic", "high", "low"), ("pessimistic", "low", "high")):
        o_ = optimistic_order() if label == "optimistic" else order
        st = {"steps": replay(o_, eq, cq)}
        sm = summarise(st, fill_in_order(o_, eq, cq))
        stacks["greedy_by_people_hurt_" + label] = {
            "end": sm["end"], "at_budgets": sm["at_budgets"], "steps": st["steps"],
            "note": ("greedy_by_people_hurt's fixes in its order, every effect at its %s value (harmful ones included) "
                     "and every cost at its %s value" % (eq, cq))
                    + ("; then the fixes it left out whose high avoids people, added greedily at their high"
                       if label == "optimistic" else "")}
    stacks["about"] = (
        "One fix of each kind counts on each crash: fixes/change-groups.json groups the fixes by what they change, the "
        "strongest in each group counts, and the groups multiply (TRL PPR844), each on the people the others left. So "
        "fixes that do the same thing on the same crashes count once. The low end also keeps every rise a study found. A crash keeps the fraction of its KSI people and of its other "
        "people hurt still there; a fix removes rho of each on every crash it reaches (rho at most %s, so a crash "
        "never drops below none, and a study's rise in crashes is applied in full). The package total sums over the %d mode x family groups, which hold "
        "everyone hurt. It assumes the groups' effects are independent. Only fixes with an annual cost and at least one "
        "computable family pair are stacked; CONFLICTS keeps one version of a fix, or one of the alternatives at one "
        "place. Each step also carries the cumulative figures with every effect at its low and at its high. Shares are "
        "of %d people hurt and %d KSI people a year (%d-%d over %d). Annual cost mixes dollar years."
        % (RHO_MAX, len(fam), round(year_h), round(year_k), res["years"][0],
           res["years"][1], YEARS))

    # ---------------------------------------------------------------- traffic lever, after each stack's street fixes
    factors = {(s, c, q): traffic_factors(lever, crashes, s, c, q)
               for s in lever["scenarios"] for c in TRAFFIC_CASES for q in Q}
    added = {(s, c, q): {m: lever["scenarios"][s][c]["transit_riders_added_a_year"][m][q] for m in ("hurt", "ksi")}
             for s in lever["scenarios"] for c in TRAFFIC_CASES for q in Q}
    ones = [1.0] * crashes.n
    traffic_out = {"about": (
        "modeshift.py's citywide car-trip cut, from %d%% of trips today to 30%% or 20%%, read crash by crash: each "
        "injured person takes the multiplier modeshift.py gives their road-user group (fixes/traffic-lever.json, written "
        "by the private repo's scripts/crash-fixes/traffic-lever-export.py), and the people hurt on the new transit trips "
        "are added on top. It is a check, not a step: alone it must land on modeshift.py's own result. A fix with a "
        "measured car-trip cut (fixes/mode-shift.json) uses the same multipliers from the lever's grid at its own car "
        "share, network built, and a stack's car share is today's times (1 - cut) over its fixes." % lever["car_share_today"]),
        "made_by": lever["made_by"], "groups": lever["groups"], "car_share_today": lever["car_share_today"],
        "sources": lever["sources"], "scenarios": {}}
    for s in sorted(lever["scenarios"]):
        sc = lever["scenarios"][s]
        row = {"car_share": sc["car_share"], "trip_shares": sc["trip_shares"]}
        for c in TRAFFIC_CASES:
            alone = {q: traffic_avoided(crashes, ones, ones, *factors[(s, c, q)], added[(s, c, q)]) for q in Q}
            row[c] = {
                "alone_share_of_people_hurt_avoided": {q: r0(alone[q][0] / year_h, 4) for q in Q},
                "alone_share_of_ksi_avoided": {q: r0(alone[q][1] / year_k, 4) for q in Q},
                "modeshift_share_avoided": sc[c]["modeshift_share_avoided"],
                "motor_vehicle_miles_factor": sc[c]["motor_vehicle_miles_factor"],
                "transit_riders_added_a_year": sc[c]["transit_riders_added_a_year"],
            }
            for q in Q:
                for mine, theirs in ((alone[q][0] / year_h, sc[c]["modeshift_share_avoided"]["hurt"][q]),
                                     (alone[q][1] / year_k, sc[c]["modeshift_share_avoided"]["ksi"][q])):
                    if abs(mine - theirs) > max(TRAFFIC_TOLERANCE, 0.1 * abs(theirs)):
                        raise SystemExit("fix-map: the traffic lever alone avoids %.3f at %s%% %s %s, modeshift.py %.3f"
                                         % (mine, s, c, q, theirs))
        traffic_out["scenarios"][s] = row
    # ---------------------------------------------------------------- car share after each step
    ms_fixes = MODE_SHIFT["fixes"]
    for name, st in stacks.items():
        if not isinstance(st, dict) or "steps" not in st:
            continue
        qs = {"greedy_by_people_hurt_optimistic": ("high",), "greedy_by_people_hurt_pessimistic": ("low",)}.get(name, Q)
        ids = []
        for step in st["steps"]:
            ids.append(step["id"])
            for q in qs:
                step["car_share" + ("" if q in ("mid",) or len(qs) == 1 else "_" + q)] = r0(car_share_after(lever, ms_fixes, ids, q), 3)
        for b in st.get("at_budgets") or []:
            b["car_share"] = r0(car_share_after(lever, ms_fixes, b["ids"], qs[0] if len(qs) == 1 else "mid"), 3)

    # ---------------------------------------------------------------- groups
    fix_by_group = {}
    for f in out_fixes:
        for row in f["groups"]:
            fix_by_group.setdefault(row["group"], []).append({
                "id": f["id"], "movement": row["movement"], "computable": row["computable"],
                "used": row.get("used", False),
                "effect": row["effect"], "effect_fraction": row.get("effect_fraction"),
                "share_hurt": row.get("share_hurt"), "share_ksi": row.get("share_ksi"),
                "hurt_avoided_per_year": row.get("hurt_avoided_per_year"),
                "ksi_avoided_per_year": row.get("ksi_avoided_per_year"),
                "reason": row.get("reason"),
            })
    fs = res["family_stress"]
    stress_rows = {}
    for key in ("families", "by_family", "groups"):
        if isinstance(fs.get(key), list):
            for row in fs[key]:
                stress_rows["%s | %s" % (row.get("mode"), row.get("violation"))] = row
    groups_out = []
    for name in sorted(fam):
        st = stress_rows.get(name)
        groups_out.append({
            "group": name, "people_hurt": fam[name]["people_hurt"], "ksi": fam[name]["ksi"],
            "in_chart": name in chart_names,
            "movement_split": [{"movement": m, "people_hurt": v[0], "ksi": v[1]} for m, v in sorted(fam[name]["movements"].items(), key=lambda kv: (-kv[1][0], kv[0]))],
            "stress_split": None if st is None else {k: st[k] for k in ("by_stress", "by_street_class") if k in st},
            "fixes": sorted(fix_by_group.get(name, []), key=lambda r: (r["id"], r["movement"] or "")),
        })
    cross_out = []
    for name in sorted(n for n in fix_by_group if n not in fam):
        cross_out.append({"group": name, "fixes": sorted(fix_by_group[name], key=lambda r: (r["id"], r["movement"] or ""))})

    # ---------------------------------------------------------------- gaps
    gaps = ["fill: " + g for g in fill.get("gaps", [])]
    for ln in sorted(lanes):
        gaps += ["%s: %s" % (ln, g if isinstance(g, str) else json.dumps(g, sort_keys=True)) for g in lanes[ln].get("gaps", [])]
    corrected = {(x["id"]) for x in fill.get("fixes", []) if x.get("fill_action") == "misfit_corrected"}
    for m in critique.get("misfits", []):
        if ALIASES.get(m["fix"], m["fix"]) not in corrected and m["fix"] not in corrected:
            gaps.append("critique misfit not corrected: %s on %s: %s" % (m["fix"], m["group"], m["issue"]))
    for n in critique.get("no_cost", []):
        cid = ALIASES.get(n["fix"], n["fix"])
        if cid in merged and not cost_known(merged[cid].get("cost")):
            gaps.append("critique no_cost still uncosted: %s (%s)" % (n["fix"], n.get("unit")))
    mapped = {(row["group"]) for f in out_fixes for row in f["groups"]}
    for m in critique.get("missing", []):
        if m["group"] not in mapped:
            gaps.append("critique missing, group still has no fix: %s: %s" % (m["group"], m["fix"]))

    for f in out_fixes:
        f.pop("_factors", None)
        f.pop("_added", None)
        for row in f["groups"]:
            row.pop("_text_share", None)
            row.pop("_set", None)
            row.pop("_i", None)
    reasons_count = {}
    for n in not_computable:
        key = re.sub(r"\(.*", "", n["reason"]).strip()
        reasons_count[key] = reasons_count.get(key, 0) + 1
    n_pairs = sum(len(f["groups"]) for f in out_fixes)
    out = {
        "about": __doc__.split("\n")[0],
        "inputs": {
            "lanes": sorted(lanes) + ["fill"], "results": "out/crash-augment/profiles/results.json",
            "years": res["years"], "people_hurt_total": tot_h, "ksi_total": tot_k,
            "value_sources": [BLA_SOURCE, USDOT_SOURCE],
            "value_per_ksi_bla_economic_2024": round(BLA_PER_KSI_2024),
            "value_per_other_hurt_bla_economic_2024": round(BLA_PER_OTHER_HURT_2024),
            "value_per_ksi_usdot_2024": round(USDOT_PER_KSI), "value_per_other_hurt_usdot_2024": round(USDOT_PER_OTHER_HURT),
        },
        "summary": {
            "fixes": len(out_fixes), "fixes_computable": sum(f["computable"] for f in out_fixes),
            "fix_group_pairs": n_pairs, "pairs_not_computable": sum(1 for n in not_computable if n["group"] != "(cost)"),
            "fixes_without_annual_cost": sum(1 for n in not_computable if n["group"] == "(cost)"),
            "families_with_a_fix": sum(1 for g in groups_out if g["fixes"]),
            "families_with_a_computable_fix": sum(1 for g in groups_out if any(x["computable"] for x in g["fixes"])),
            "not_computable_by_reason": dict(sorted(reasons_count.items())),
            "records_with_validation_errors": len(validation),
            "fixes_placed_by_reach": sum(1 for v in reach_log.values() if "error" not in v),
        },
        "groups": groups_out,
        "cross_cut_groups": cross_out,
        "fixes": out_fixes,
        "ranking": ranking,
        "ranking_by_ksi": ranking_ksi,
        "stacks": stacks,
        "traffic_lever": traffic_out,
        "not_computable": sorted(not_computable, key=lambda n: (n["fix"], n["group"], n["movement"] or "")),
        "validation": validation,
        "fill_log": fill_log,
        "aliases": dict(sorted(ALIASES.items())),
        "conflicts": sorted([list(p) for p in CONFLICTS if p[0] < p[1]]),
        "units": {k: {"low": v[0], "high": v[1], "basis": v[2]} for k, v in sorted(UNITS.items())},
        "no_motor": {"about": "people a year in crashes with no motor vehicle, which only NON_MOTOR_FIXES reach",
                     "people_hurt": round(sum(crashes.k[i] + crashes.o[i] for i in range(crashes.n) if "no_motor" in crashes.tags[i]) / YEARS, 2),
                     "ksi": round(sum(crashes.k[i] for i in range(crashes.n) if "no_motor" in crashes.tags[i]) / YEARS, 2),
                     "fixes": sorted(NON_MOTOR_FIXES)},
        "reach": {
            "about": "fixes placed by analysis/crash-profiles/fixes/reach.json: each family pair's share is the group's "
                     "share in the named place (out/crash-augment/profiles/fix-reach.json), and a per-unit cost is "
                     "multiplied by SF's count of those places",
            "fixes": reach_log,
            "not_placed": (load(REACH_FILE).get("not_placed") if os.path.exists(REACH_FILE) else {}),
        },
        "sf_evidence": {k: ([dict(SF_MIDDLE[k], middle_it_sets=round(1 - SF_MIDDLE[k]["ratio"], 4))] if k in SF_MIDDLE else
                            [dict(ev, low_it_sets=round(sf_low(ev), 4)) for ev in SF_EVIDENCE[k]])
                        for k in sorted(set(SF_EVIDENCE) | set(SF_MIDDLE))},
        "sf_version": SF_VERSION,
        "counting": {
            "change_groups": count.group,
            "rho_max": RHO_MAX, "text_fit": TEXT_FIT,
            "text_share_reach_about": "entries whose share of a family (under 1) comes from their target_share text, by the crashes it is spread over",
            "text_share_reach": dict(sorted(collections.Counter(x["reach"] for x in spread_log if x["text_share"]).items())),
            "text_share_whole_family": sorted({(x["fix"], x["family"]) for x in spread_log
                                               if x["text_share"] and x["reach"] == "the whole family"}),
            "terms_with_rho_clamped": sorted({(f["id"], g) for f in out_fixes for g, ts in (f.get("stack_terms") or {}).items()
                                              for t in ts if t["rho_clamped"]}),
            "severity_by_value": {k: [{"r": r_, "scope": sc_, "why": w_} for r_, sc_, w_ in v] for k, v in sorted(SEVERITY_BY_VALUE.items())},
            "effect_from_group": {"%s | %s" % k: {"group": v[0], "why": v[1]} for k, v in sorted(EFFECT_FROM_GROUP.items())},
            "power_model": {
                "exponents": POWER_EXPONENTS, "ksi_killed_share": round(KSI_KILLED_SHARE, 4), "sources": POWER_SOURCES,
                "entries": sorted([{"fix": f["id"], "group": r["group"], "movement": r["movement"],
                                    "applied": r["speed_change"]["applied"],
                                    "power_model": (r["speed_change"].get("power_model") or {}),
                                    "study_effect": r.get("effect_fraction") if not r["speed_change"]["applied"].startswith("the power model is") else None}
                                   for f in out_fixes for r in f["groups"] if r.get("speed_change")],
                                  key=lambda x: (x["fix"], x["group"], x["movement"] or "")),
            },
        },
        "gaps": gaps,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    text = json.dumps(out, indent=1, sort_keys=True, ensure_ascii=False) + "\n"
    old = open(OUT, encoding="utf-8").read() if os.path.exists(OUT) else None
    if text != old:
        with open(OUT, "w", encoding="utf-8") as f:
            f.write(text)
    print("fixes %d (computable %d), pairs %d, not computable pairs %d, wrote %s%s" % (
        out["summary"]["fixes"], out["summary"]["fixes_computable"], n_pairs,
        out["summary"]["pairs_not_computable"], os.path.relpath(OUT, ROOT), "" if text != old else " (unchanged)"),
        file=sys.stderr)


if __name__ == "__main__":
    main()
