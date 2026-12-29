#!/usr/bin/env python3
"""Build the crash fix explorer, one self-contained HTML page of SF crash groups, the fixes mapped to them, their cost per person hurt avoided and stacked packages.

Reads out/crash-augment/profiles/fix-map.json, fix-groups.json, fix-reach.json,
outcomes.json, calm-blocks.json and results.json (written by fix-map.py,
fix-groups.py, fix-reach.py, outcomes.py and crash-profiles.py) and writes
out/crash-augment/profiles/fix-explorer.html with the data inlined as JSON and
plain SVG and HTML for the charts, so it opens with no network.

    python3 analysis/crash-profiles/fix-explorer.py [--profiles DIR] [--out FILE] [--site [DIR]]

--profiles names the folder holding the six inputs (default this repo's
out/crash-augment/profiles), so the page can be rebuilt on revised numbers.

--site also writes the page for sf-works.org into site/data/fix-explorer/
(site/src/pages/transportation-fix-explorer.mjs publishes it), split so a phone
loads the first view alone: page.html carries what the Combined Fixes view
draws, and each other view fetches its own side file when it opens (a fix's
Knowledge Base entry and photo, a grouping, a district or neighborhood, a stack
the reader edits); split_data() says which. check_split() stops the build unless
the side files put back together to the whole data. The single file carries the
same side files inline, so it still opens with no network.

The four stacks come from fix-map.json's stacks (area_wide_only,
corner_and_corridor_only, area_wide_and_corner_corridor, and
greedy_by_people_hurt, shown as "Both, plus laws"). Each step carries
the mid and the low and high band, which fix-map.py counts crash by crash in
the same order with every effect at its low and at its high. The script stops
if a step's band does not hold its mid: a band that does not surround its line
would be wrong.

Fewer car trips are part of the fixes that measured them (a cordon, a per-mile
charge, parking cash-out, low traffic cells; fixes/mode-shift.json): fix-map.py
counts each one's car-trip cut in its people avoided, and each step carries the
car share after it, today's 53% times (1 - cut) over the fixes so far. There is
no separate car-share control.

One fix of each kind counts on each crash (one_per_kind.py): of the fixes that
change the same thing, such as speed, the strongest counts, and the kinds
multiply. customSteps() does the same in the page for a stack the reader edits,
so a fix picked alone shows its own effect. The headline over the chart is the
stack's end with its range, and what it would be without the rotating cameras,
one study's result. Calm routes and car trips have their own rules, below and above.

The Count choice "Calm routes" draws the same stacks as the share of walking
and biking trip length on calm streets after each step, citywide. A stack's
share is unioned block by block from outcomes.py's calm-blocks.json (CalmUnion):
today's calm trip-feet plus, on each block, the biggest gain any fix so far
makes there, so a block two fixes calm counts once. A fix with no calm figure
adds nothing, and one in outcomes.json's calm_not_sized says so. The script
stops if a stack's end differs from outcomes.py's union of the same fixes from
its unrounded figures, or is above every fix's state merged and scored at once
(calm_stack_check).

Each stack is shown in the order of the chosen count (fix-groups.json orders,
fix-groups.py stack_orders()): added cheapest per calm route point, person hurt
or KSI person first, each on what the steps before it left, and every people hurt
and KSI step adds someone. Each count picks its own fixes, one from each set of
alternatives (fix-map.json conflicts), so the three
counts can end on different fixes; KSI and calm routes then take a stronger
alternative in place of a cheaper one where it raises their end (swap_pass()).
A fix a count's stack leaves out is listed
under the step it is a version of, or as adding nothing on what is left.

A reader can edit the stack: add, remove and move fixes. The page recounts it in the reader's order from
fix-cells.json (fix-cells.py: every fix's cuts on each group of crashes it treats alike, checked there against
fix-map.json's stacks) and a packed copy of calm-blocks.json, which build() checks reproduces every stack's calm
routes; the address carries it as `st=<slug>,<slug>,...`. Each fix's slug comes from lib/fix_slugs.py, which keeps
data/fix-slugs.json growing only, and `#fix=<slug>` (or `v=rank&f=<slug>`) opens its Knowledge Base entry.

Where: all of SF, a supervisor district (fix-groups.py's allocation) or an analysis neighborhood (recounted on the
page from fix-cells.json's cells, which carry both). In either, a transit fix's cuts are scaled by the place's transit
stress, transit_stress(): Muni's excess wait at the place's frequent stops (data/muni-ewt/stops, site/data/muni-map.json,
the district and neighborhood outlines) against SF's (Bryan, 2026-12-04: "a best guess at how much each tool will
work in a neighborhood based on its injury causes and traffic and transit stress sources").

The Knowledge Base view (formerly Solutions; its hash is still v=rank) is the menu of every fix, grouped by where it
goes (at corners, along streets, across a whole area), each row with its cost per person hurt avoided beside how much
of it SF has built (Unknown where no sourced count exists), its effect, cost, evidence and who decides. It opens sorted
High return, little built: priced fixes under half built first, then those with no built count, then the rest, each
by cost per person hurt avoided (Bryan, 2026-12-04: "show that SFMTA is not using top tools"). Best return drops the
built bands. The other sorts order by a fix's stand-alone effect
on one outcome: calm routes (outcomes.py and lib/calm.py, the mean
of the bike and walk shares), people hurt, people killed or seriously hurt, car
trips cut (fixes/mode-shift.json) or premature deaths avoided by more walking
and biking (outcomes.py, WHO HEAT), with its cost a year. Its detail adds who
decides (fixes/who-decides.json) and, once each lands, how much of SF already
has it (fixes/deployment.json), likely opposition and key steps
(fixes/opposition.json) and a photo with its credit (fixes/images.json, files
in site/static/fix-images/, inlined as data URIs up to IMAGE_MAX bytes each).
A WebP photo is inlined as a copy EMBED_WIDTH px wide made with cwebp and kept
in scratch/runs/fix-image-embeds/ (gitignored), so the page stays light; with
no cwebp on the machine the original is inlined and the run says so. The list
carries no thumbnails: a photo is drawn only in an open fix's detail. Source
links come from each file's sources list, its source text (deployment.json) or
the sources inside who[] and history[] (opposition.json); a repo file named
without a URL shows as its name.

The Crash Groups view offers every grouping in fix-groups.json. A grouping with
more than GROUP_ROWS + 1 groups shows its GROUP_ROWS biggest named groups (no
catch-all value) and one row over the rest, so the rows add to everyone hurt.
A row's fixes are the people each fix avoids in that row's crashes, as
fix-groups.py spreads them crash by crash, so a fix's rows in any grouping add
to its total. The years and the yearly average come from results.json.

Standard library only. A second run on the same inputs writes the same bytes.
"""

import argparse
import base64
import collections
import csv
import json
import math
import os
import hashlib
import importlib.util
import re
import shutil
import subprocess
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, ROOT)
from lib import divided_streets, fix_slugs  # noqa: E402
DEFAULT_PROFILES = os.path.join(ROOT, "out", "crash-augment", "profiles")
YEARS = None  # the number of collision years in results.json, set in build()
CATCH = {"not stated", "unknown", "other", "Other", "Not Stated", "not stated or other", "age not stated",
         "time not stated", "role not stated", "0 (layer gap)", "District not stated"}
GROUP_ROWS = 12  # named groups shown per grouping before the "All other" row
MIN_SHOWN = (0.05, 0.005)  # a fix is listed on a row when it avoids this many people hurt or KSI people a year there

# How much of a fix is built, where the card should say so up top. Bryan, 2026-12-03, on Protected bike lanes:
# "How is protected bike network widespread? We're maybe less than half done?"
BUILT = {
    "quick-build-separated-lane": {
        "text": "34.5 of 90.3 planned separated miles built, 11.2 with a curb", "share": 34.5 / 90.3,
        "unit": "the plan's separated miles",
        "source": "SFMTA bikeway layer, read 2026-12-02",
        "url": "https://services.sfmta.com/arcgis/rest/services/Bicycle/bicycle/MapServer/0"},
}

# The plan's own cost, shown beside the bike card's as a cross-check: it covers 90 prioritized miles of every facility
# type, not the separated miles alone, so it doesn't set the card's figure.
PLAN_COST = {"quick-build-separated-lane": {
    "text": "The plan's appendix quotes \"roughly $250-$300 million\" for \"90 miles of prioritized 'corridors'\" of every "
            "facility type (ConnectSF Active Transportation Study, 2022), about $12.5M to $15M a year over 20 years",
    "source": "Biking and Rolling Plan appendix", "url": "https://www.sfmta.com/media/41946/download"}}

# Each union of the scope checkboxes, keyed by its letters: a, c, r. Bryan, 2026-12-03: "Separate this to show
# Area-wide, corner, and corridor as checkbox multiselect and default to all selected." The labels say where a fix
# is placed (Whole area, Corner, Street), because "Area-wide" read as how far along it is ("How is protected bike
# network widespread? We're maybe less than half done?", same day).
STACKS = [
    ("acr", "area_wide_and_corner_corridor", "Whole area, corner and street"),
    ("a", "area_wide_only", "Whole area"),
    ("c", "corner_only", "Corner"),
    ("r", "corridor_only", "Street"),
    ("ac", "area_wide_and_corner", "Whole area and corner"),
    ("ar", "area_wide_and_corridor", "Whole area and street"),
    ("cr", "corner_and_corridor_only", "Corner and street"),
]
# The Source filter: each authoritative list in fixes/guidance-lists.json, in this order, with a short name.
GUIDES = [
    ("fhwa-psc", "FHWA Proven Safety Countermeasures"),
    ("cmf-clearinghouse", "FHWA CMF Clearinghouse"),
    ("nhtsa-ctw", "NHTSA Countermeasures That Work"),
    ("nacto", "NACTO guides"),
    ("danish-list", "Danish road directorate handbook"),
    ("vz-cities", "Vision Zero city toolkits"),
    ("who-irap", "WHO or iRAP"),
]
GUIDE_FILE = os.path.join(ROOT, "analysis", "crash-profiles", "fixes", "guidance-lists.json")
# Who decides each fix, where it has been used and studied, researched per fix with provenance tags.
WHO_FILE = os.path.join(ROOT, "analysis", "crash-profiles", "fixes", "who-decides.json")
# The Knowledge Base view's per-fix extras, each optional until its research lands: how much of SF a fix already covers,
# who is likely to oppose it and what steps it needs, and a photo with its credit (files in IMAGE_DIR).
DEPLOY_FILE = os.path.join(ROOT, "analysis", "crash-profiles", "fixes", "deployment.json")
STATUS_FILE = os.path.join(ROOT, "analysis", "crash-profiles", "fixes", "fix-status.json")
QUAL = {"proxy": "a stand-in", "upper bound": "an upper bound", "floor": "a floor"}


def in_place_line(fid, st, dep, built, card, netted=True):
    """How much SF already has. pct, the Done so far column: the share ("38%") or "Unknown". text, the row's detail:
    the share of what, the count, the year it began and what the figures count because of it. The share is
    fix-status.json's; the built count, where we hold one, is BUILT's."""
    st = st or {}
    dep = dep or {}
    sh = built["share"] if built else st.get("share_in_place")
    unit = built["unit"] if built else dep.get("u") or (st.get("denominator") if isinstance(st.get("denominator"), str) else None)
    pct = "Unknown" if sh is None else "<1%" if 0 < sh < 0.01 else "%d%%" % round(100 * sh)
    head = "Unknown" if sh is None else ("under 1%" if pct == "<1%" else pct) + (" of %s" % unit if unit else "")
    if built:
        return {"pct": pct, "text": "%s: %s; the figures count the rest" % (head, built["text"]), "source": built["source"], "url": built["url"]}
    if card:
        return {"pct": pct, "text": "%s: %s" % (head, card["text"]), "source": card.get("source"), "url": card.get("url")}
    src = {"source": "source", "url": st.get("source_url")} if st.get("source_url") else {"source": None, "url": None}
    if sh is None:
        return dict(src, pct=pct, text="Unknown; the figures count every eligible place")
    cnt = []
    if dep.get("d") is not None and dep.get("e") is not None:
        cnt.append("{:,} of {:,}".format(*(int(x) if float(x).is_integer() else x for x in (dep["d"], dep["e"]))))
    if dep.get("q"):
        cnt.append(QUAL.get(dep["q"], dep["q"]))
    since = st.get("since")
    since = ", since %s" % since.split(";")[0].split(" (")[0] if since and since[:1].isdigit() else ""
    rest = ("; the figures count every eligible place" if sh == 0 else
            "; listed under Already in place, not ranked" if sh >= 0.9 else "; the figures count the rest" if netted else
            "; the figures count every eligible place" + (", since %s" % st["net_why"][0].lower() + st["net_why"][1:].rstrip(".")
                                                         if st.get("net_why") else ""))
    head = head[0].upper() + head[1:]
    return dict(src, pct=pct, text="%s%s%s%s" % (head, " (%s)" % "; ".join(cnt) if cnt else "", since, rest))


OPPOSE_FILE = os.path.join(ROOT, "analysis", "crash-profiles", "fixes", "opposition.json")
IMAGES_FILE = os.path.join(ROOT, "analysis", "crash-profiles", "fixes", "images.json")
IMAGE_DIR = os.path.join(ROOT, "site", "static", "fix-images")
LEVERS = [
    ("street design", "Street Design"),
    ("signals", "Signals"),
    ("speed management", "Speed"),
    ("traffic volume and filtering", "Traffic Volume and Filtering"),
    ("pricing", "Pricing"),
    ("vehicles and fleets", "Vehicles and Fleets"),
    ("automated enforcement", "Enforcement"),
    ("behaviour programs", "Behavior"),
    ("transit and land use", "Transit and Land Use"),
    ("policy and law", "Policy"),
]
MODES = {"vehicles only": "Vehicles only", "pedestrian involved": "Someone walking hit", "bicycle involved": "Crash with someone biking"}
# A violation is the crash's primary collision factor, which police assign to the party at fault. VERBS says it with
# the actor in front ("Driver speeding"); NOUNS without one, for a family no one party type dominates.
VERBS = {
    "unsafe speed": "speeding", "following too closely": "following too closely",
    "dooring": "opening a door into traffic", "unsafe starting or backing": "starting or backing unsafely",
    "failure to yield to pedestrian": "failing to yield to someone walking",
    "vehicle right of way": "failing to yield right of way", "red light": "running a red light",
    "stop sign or other sign": "running a stop sign or other sign", "pedestrian violation": "crossing against the rules",
    "DUI": "under the influence", "unsafe turn or lane use": "turning or changing lanes unsafely",
    "bike or scooter rules": "breaking a bike or scooter rule", "phone use": "using a phone",
}
NOUNS = {
    "DUI": "Driving under the influence", "not stated": "Cause not stated", "other": "Other violation",
    "failure to yield to pedestrian": "Failure to yield to someone walking",
    "pedestrian violation": "Violation by the person walking", "unsafe turn or lane use": "Unsafe turn or lane change",
    "bike or scooter rules": "Bike or scooter rule broken",
}
ACTORS = {"Driver": "Driver", "Pedestrian": "Person walking", "Bicyclist": "Bicyclist",
          "Parked Vehicle": "Parked car's occupant", "Other": "Scooter rider or other"}
ACTOR_LOW = {"Driver": "driver", "Pedestrian": "person walking", "Bicyclist": "bicyclist",
             "Parked Vehicle": "parked car's occupant", "Other": "scooter rider or other"}
DOMINANT = 0.8  # one at-fault party type holding more than this share of a family's people hurt names the actor
ROLES = {"pedestrian": "Person walking", "bicyclist": "Person biking", "driver": "Driver", "passenger": "Passenger",
         "scooter or other": "Scooter rider or other", "role not stated": "Role not stated"}
AGES = {"child under 18": "under 18", "adult 18 to 64": "18 to 64", "65 and over": "65 and over", "age not stated": "age not stated"}
TURNS = {"going straight": "going straight", "left or U-turn": "turning left or U-turning", "right turn": "turning right",
         "other movement": "other movement", "not stated or other": "movement not stated"}
STRESS = {"high (LTS 3-4)": "High bike traffic stress", "low (LTS 1-2)": "Low bike traffic stress",
          "unknown": "Bike traffic stress not known"}
ONE_FIELD = {
    "speed_limit": {"25 or under": "Posted 25 mph or under", "30": "Posted 30 mph", "35 or more": "Posted 35 mph or more",
                    "unknown": "Speed limit not known"},
    "lanes": {"1": "1 lane each way (or 1 on a one-way street)", "2": "2 lanes each way", "3 or more": "3 or more lanes each way",
              "0 (layer gap)": "Lanes not known (0 in SFMTA's layer)", "unknown": "Not in SFMTA's lanes layer"},
    "light": {"daylight": "Daylight", "dusk or dawn": "Dusk or dawn", "dark": "Dark", "not stated": "Light not stated"},
    "epc": {"in EPC": "In an Equity Priority Community", "outside EPC": "Outside Equity Priority Communities",
            "unknown": "Not known"},
    "weight": {"under 3,500 lb": "Heaviest vehicle under 3,500 lb", "3,500 to 5,000 lb": "Heaviest vehicle 3,500 to 5,000 lb",
               "over 5,000 lb": "Heaviest vehicle over 5,000 lb", "no weight": "No vehicle weight on record",
               "bus or heavy truck": "A bus or heavy truck", "motorcycle or scooter": "A motorcycle or scooter, no weighed vehicle",
               "no motor vehicle": "No motor vehicle", "weight from body type only": "Weight from body type only"},
}
# The Crash Groups select, in this order: fix-groups.json grouping id and its label.
GROUPINGS = [
    ("family", "Violation and who was hit"), ("hybrid", "Crash type"), ("hybrid_turn", "Crash type and turn"),
    ("place", "Place"), ("what_where", "Violation and bike traffic stress"), ("who", "Who was hurt, by age"),
    ("who_what", "Who was hurt, by violation"), ("time", "Time of day"), ("light", "Light"),
    ("speed_limit", "Speed limit"), ("lanes", "Number of lanes"), ("weight", "Heaviest vehicle's weight"),
    ("epc", "Equity Priority Community"), ("district", "Supervisor district"),
]
NOTES = {
    "family": ["The violation is the crash's primary collision factor, which police assign to the party at fault."],
    "place": ["Road class from the city's street map: major and arterial streets carry through traffic, collectors feed them, residential streets serve homes. At a corner, the biggest street meeting there.",
              "High bike traffic stress: fast, wide or busy streets with no separated bike lane."],
    "what_where": ["High bike traffic stress: fast, wide or busy streets with no separated bike lane."],
    "district": ["Today's district lines, drawn in 2022, for every year."],
    "weight": ["A crash with a bus or heavy truck is named first. The weight bands use only weights read from the make and model; a weight guessed from the body type alone (a third of 2018's vehicles, a sixth from 2019 on) is its own row."],
    "lanes": ["SFMTA's lanes layer counts lanes in one direction on a two-way street."],
}
# The technical definitions behind NOTES, shown in About the Data rather than beside the controls.
TECH_NOTES = [
    "Road class is the classcode in DataSF's street centerlines (3psu-pn9h): 2 major, 3 arterial, 4 collector, 5 residential. "
    "At an intersection it is the most major street meeting there.",
    "High bike traffic stress is level of traffic stress (LTS) 3 or 4 in SFMTA's Bike Comfort Index on any block the crash touches. "
    "LTS rises with posted speed, lanes and traffic volume, and falls with separated bike lanes. "
    "The calm routes measure is the comfort score: the share of people who would be comfortable walking or biking each block and "
    "each crossing, from its traffic, speed, lanes and bike facility, calibrated for biking to SF residents' own ratings.",
]
# Study-design terms in the evidence grades, said in plain words on the page; About the Data defines them.
PLAIN = [
    (r"\s*\(CMF \d+\)", ""), (r"the CMF Clearinghouse", "FHWA's crash-effect clearinghouse"),
    (r"empirical Bayes CMFs", "controlled before-and-after crash effects"), (r"empirical Bayes", "controlled before-and-after"),
    (r"\bEB study", "controlled before-and-after study"), (r"\bCMFs\b", "crash effects"), (r"\bCMF\b", "crash effect"),
    (r"\bCRFs\b", "crash effects"), (r"\bTAG\b", "UK appraisal guidance"),
]
GLOSSARY = ("A <i>crash effect</i> is the share of crashes a fix removes, which engineers call a crash modification factor (CMF); "
            "a <i>controlled before-and-after</i> study is one that corrects for the dip after a bad year, called empirical Bayes; "
            "a <i>meta-analysis</i> pools many studies.")


def plain(text):
    if not text:
        return text
    for a, b in PLAIN:
        text = re.sub(a, b, text)
    return text


# Fix records cite this project's own notes, scripts and data files, which a reader can't open. reader() takes those
# citations out of the text the page shows and keeps the study named beside them; build() stops on one it missed.
_N = r"(?:[\w'\-]+ ){0,6}?[Nn]otes?\b(?: in sf-works)?(?: [\w\-]+\.mdx?)?"   # "the red-light note", "signal timing note in sf-works"
_ID = r"[a-z]+(?:-[a-z0-9]+){2,}"                                           # a study's id in our evidence log
_YID = r"[a-z]+(?:-[a-z0-9]+)*-(?:19|20)\d\d(?:-[a-z0-9]+)+"
READER = [(re.compile(a), b) for a, b in [
    (r"(?:(?:repo )?note )?research/notes/[\w./-]*[\w]", "an SF Works research note"),
    (r"research/notes sf-now", "SF Works research"),
    (r"[;,.]? *(?:[Gg]raded in )?data/evidence/studies\.json(?:: *%s(?: \([^()]*\))?(?:(?:, | and )%s(?: \([^()]*\))?)*)?" % (_ID, _ID), ""),
    (r"\s*\(%s(?:, %s)*\)" % (_YID, _YID), ""),
    (r"fix-map\.json sf_now(?:,? (?:\(?the lane research\)?|\(lane research\)|from the school lane's research))?", "SF Works' review of what SF has today"),
    (r"^(?:[\w\-]+/)+[\w\-]+\.(?:json|csv) \(((?:DataSF|SFMTA)[^()]*)\)", r"\1"),
    (r"^site/data/street-roles/streets\.json$", "SF Works' street map"),
    (r"^risk_factor field; results\.json vehicle_weight$", "SF's crash records"),
    (r",? ?(?:in )?repo (?:mirror|copy|archive) (?:data/[\w./\-]*|an SF Works research note)", ""),
    (r", cached [\d\-]+ at \.cache/[\w./\-]+", ""),
    (r", data/[\w./\-]+\.csv", ""),
    (r"\bSF area-plans-before-after\.py\b", "our own before and after check of SF's area plans"),
    (r"\bSF before-after scripts\b", "our own before and after check of SF's area plans"),
    (r"(?:^|(?<=; ))SF methods(?:-by-intervention)? note", "our own before and after check of SF streets"),
    (r"(?:^|(?<=; ))methods(?:-by-intervention)? note, Slow Streets", "our own before and after check of Slow Streets"),
    (r",? both via studies\.json", ""),
    (r",? as lib/\w+\.py reads it", ""),
    (r"\s*\((?:[\w.\- ]*[\s,;])?[\w./\-]+\.(?:py|json|mdx?)\b[^()]*\)", ""),
    (r"\s*\((?:speed|pedestrian|crosscut) lane\)|,? via (?:the )?crosscut(?: and pedestrian)? lanes?|\s*\((?:the )?lane research\)", ""),
    (r"(?i)summarized in an SF Works research note", "SF Works research"),
    (r" in repo mirror, counts mine", ", our count"),
    (r",? per notes an SF Works research note, an SF Works research note", ", SF Works research"),
    (r"^Repo what-we-know and road-diets notes, ", ""),
    (r"[,;]? ?\b(?:via|per) (?!an SF Works)%s,?" % _N, ""),
    (r" The LTN speed effects note of [\d\-]+ in sf-works; (?:We|Bryan) chose this range on [\d\-]+\.", ""),
    (r",\s*(?:[\w\-]+ ){1,6}notes?(?: in sf-works)?(?=\))", ""),
    (r"\((?:[\w\-]+ ){1,5}note, ", "("),
    (r"\s*\((?:[\w\-]+ ){1,6}notes?,?(?: in sf-works)?\)", ""),
    (r"(?:^|; ?)(?:DUI|ped-violation) note$|^prior-work note \(Wales\) and ", ""),
    (r"^speed-cameras-2026-10/[\w\-]+\.mdx$", ""),
    (r" in (?:our|SF's) notes\b", " that we found"),
    (r",? this session\b", ""),
    (r"\bA lower per se limit makes\b", "A lower legal limit makes"),
    (r"make the crossing conspicuous and reduce multiple-threat masking", "make the crossing stand out, and keep a car stopped for someone crossing from hiding them from the next lane"),
    (r"\bmultiple-threat crashes\b", "crashes where one stopped car hides a person from the next lane"),
    (r"\bthe multiple-threat crash\b", "crashes where one stopped car hides a person from the next lane"),
    (r"^Vertical deflection every few hundred feet", "A hump or raised table every few hundred feet"), (r"^A vertical deflection holds", "A raised crossing holds"),
    (r"\bvia search\b", "seen only in search results"), (r"\bThe effect's own applies_to says\b", "Its own record says"),
    (r"candidate low-traffic cells", "possible low-traffic neighborhoods"), (r"\bKSI\b", "killed or seriously hurt"),
    (r"\(\s*(\x00\d+\x00)\s*\)", r"\1"), (r"\s*\(\s*[,;]?\s*\)", ""), (r" +([,;.])(?=\s|$)", r"\1"),
]]
INTERNAL = re.compile(r"\brepo\b|(?<![\w/]\w)\.(?:py|json|mdx?)\b|\w\.(?:py|json|mdx)\b|(?:speed|pedestrian|crosscut) lane\)|lane research|this session|crosscut|sf-works\b(?!\.org)|studies\.json"
                      r"|(?<!research )(?<!fiscal )(?<!it )\bnotes?\b(?! (?:that|\"))", re.I)


def reader(t):
    """A text with this project's own files and notes taken out. Provenance tags in brackets are kept as written."""
    tags = []
    t = re.sub(r"\bper note research/notes/[\w./-]*\w", "SF Works research", t.replace(" in repo mirror, counts mine", ", our count"))
    t = re.sub(r"\[[^\]]*\]", lambda m: tags.append(m.group(0)) or "\x00%d\x00" % (len(tags) - 1), t)
    for a, b in READER:
        t = a.sub(b, t)
    return re.sub(r"\x00(\d+)\x00", lambda m: tags[int(m.group(1))], t).strip()


_NUM = r"-?\d+(?:\.\d+)?"
_UNIT = r"(km/h|kilomet(?:re|er)s?|km|met(?:re|er)s?|m)"
METRIC = re.compile(r"(?<![$\w.,])(%s)(?:( to |-| and )(%s))?[ -]?%s(?![\w²³]|/s)" % (_NUM, _NUM, _UNIT))
METRIC_WORDS = re.compile(r"\bkm/h\b|\bkilomet(?:re|er)s?\b|\bmetres?\b|(?<![$\w.,])\d[\d.]*[ -]?(?:km|m)(?![\w²³]|/s)|\d met(?:er|re)s?\b")


def us_units(t):
    """A text with its metres in feet, its kilometres in miles and its km/h in mph. Feet under 20 are whole, the rest to 10."""
    t = re.sub(r"(%s) km/h \((%s) mph\)" % (_NUM, _NUM), r"\2 mph", t)
    t = t.replace("mean speed -2 to -10 km/h, about 5 on average", "mean speed -1 to -6 mph, about 3 on average")
    t = re.sub(r"(%s)%% per metre\b" % _NUM, lambda m: "%.1f%% per foot" % (float(m.group(1)) * 0.3048), t)

    def one(m):
        lo, mid, hi, unit = m.groups()
        if unit == "km/h":
            f, word = lambda v: "%d" % round(float(v) / 1.609344), "mph"
        elif unit.startswith("k"):
            f, word = lambda v: "%g" % (round(float(v) / 1.609344, 1) if float(v) < 1.6 else round(float(v) / 1.609344)), "miles"
        else:
            ft = lambda v: float(v) / 0.3048  # noqa: E731
            f, word = lambda v: "%d" % (round(ft(v)) if ft(v) < 20 else round(ft(v), -1)), "feet"
        return f(lo) + (mid + f(hi) if hi else "") + " " + word
    return METRIC.sub(one, re.sub(r"\bkilomet(?:re|er)s\s+long", "miles long", t))


def for_readers(data):
    """The page's data with reader() over every text a reader can see. Stops if one still cites our own files."""
    def walk(o, at):
        if isinstance(o, dict):
            return {k: v if k in ("slug", "u", "img") else walk(v, at + "." + str(k)) for k, v in o.items()}
        if isinstance(o, list):
            return [walk(v, at) for v in o]
        if not isinstance(o, str) or o.startswith("http"):
            return o
        t = us_units(reader(o))
        if METRIC_WORDS.search(t):
            raise SystemExit("fix-explorer: %s is still metric: %r" % (at, METRIC_WORDS.sub(lambda m: ">>" + m.group(0), t)[-300:]))
        m = INTERNAL.search(TAG_RE.sub("", t))
        if m:
            raise SystemExit("fix-explorer: %s cites our own notes or files: %r" % (at, t[max(0, m.start() - 80):m.end() + 40]))
        return t
    return {k: v if k in ("cells", "cb", "dist", "stacks", "slugs") else walk(v, k) for k, v in data.items()}


# 7. A short display name for each fix: its name up to the first colon or parenthesis, unless this says otherwise.
DISPLAY = {
    "dilemma-zone-detection": "Signals that hold green when drivers can't stop in time",
    "signal-head-visibility": "Bigger, brighter traffic signals with reflective borders",
    "truncated-cycle-track": "Protected bike lanes that merge with cars before signals",
    "bar-hours-outlets-and-server-rules": "Bar closing time, outlet limits and server rules",
    "blind-spot-and-lane-keeping-assist": "Blind spot and lane departure warning",
    "citywide-speed-camera-network": "Citywide speed camera network",
    "civil-red-light-penalty-opt-in": "Civil red-light tickets to fund more cameras",
    "community-area-safety-plans": "Neighborhood safety plans",
    "muni-corridor-package": "Muni corridor packages on every frequent bus line",
    "muni-frequency-10pct": "Muni: 10% more trips on every frequent bus line",
    "muni-signal-priority": "Muni signal priority on every frequent bus line",
    "fixed-object-removal-breakaway": "Remove or soften fixed objects at the curb",
    "ignition-interlocks-all-offenders": "Ignition interlocks for every convicted drunk driver",
    "lift-camera-cap": "Lift the state's 33-camera cap",
    "micromobility-speed-and-night-limits": "Speed and night limits for shared scooters and e-bikes",
    "mode-shift-safety-in-numbers": "Traffic reduction and mode shift",
    "older-driver-signs-and-licensing": "Larger signs and vision checks for older drivers",
    "passenger-loading-zones": "Loading zones away from the bike lane",
    "publicized-sobriety-checkpoints": "Publicized sobriety checkpoints and patrols",
    "rotating-mobile-camera-coverage": "Rotating mobile speed cameras",
    "seat-belt-enforcement-rear-seat": "Seat belt enforcement",
    "separated-path-roundabout": "Roundabout with a separate bike path",
    "shorter-pedestrian-waits": "Shorter signal cycles and pedestrian waits",
    "usage-based-insurance-telematics": "Usage-based insurance or fleet telematics",
    "high-visibility-crosswalk": "High-visibility crosswalk markings",
    "income-scaled-speeding-fines": "Income-scaled speeding fines",
    "random-breath-testing": "Random breath testing",
    "slip-lane-removal": "Slip lane removal",
    "fleet-purchasing-safety-rating-rule": "City purchasing rule for safer vehicles",
    "circulation-plan-sectors": "Circulation plan with sectors cars can't cross",
    "street-hierarchy-through-network": "Street hierarchy with access-only side streets",
    "local-access-main-streets": "Local-access-only main streets, District 3",
    "split-phase-bike-signal": "Fully split bike signal phase",
    "area-wide-engineered-20mph-zones": "20 mph zones with speed humps on residential streets",
    "lane-reduction-road-diet": "Road diet",
    "quick-build-separated-lane": "Build the Biking and Rolling Plan's separated bikeways with posts",
    "connected-network-plan": "The Biking and Rolling Plan's connected network",
    "school-zone-measures": "School zone measures",
    "setback-stop-line-and-bike-box": "Set-back stop line and bike box",
    "lower-speed-limits": "Lower posted limits without physical change",
    "curb-extension-tighter-corner": "Curb extension and tighter corner",
    "post-crash-care-ems-and-trauma": "Post-crash care",
    "longer-crossing-time-older-pedestrians": "Longer crossing times where older people walk",
    "yellow-change-interval-standard": "Yellow lights timed to the engineers' standard formula",
    "exclusive-pedestrian-phase": "Exclusive pedestrian phase (scramble)",
    "ride-hail-and-safe-ride-home": "Subsidized safe rides home at closing time",
    "twenty-four-seven-sobriety": "24/7 Sobriety program for DUI offenders",
    "municipal-fleet-bus-safety-standard": "Safety standard for Muni buses and city trucks",
    "corridor-traffic-calming-through-roads": "Islands, raised crossings and bulb-outs on High Injury Network streets",
    "delivery-and-ride-hail-fleet-rules": "Speed limiters and direct vision in delivery and ride-hail permits",
    "double-parking-and-loading-enforcement": "Camera tickets for blocking bike and bus lanes; loading zones",
    "left-turn-calming-hardened-centerline": "Centerline bumps that slow left turns at intersections",
    "left-turn-safety-campaign": "Left-turn safety campaign at 7 high-crash intersections",
    "rail-track-crossings": "Square track crossings and bike routes off streetcar streets",
    "safe-passing-enforcement": "Tickets for passing bike riders closer than 3 feet",
    "section-control-corridor-cameras": "Average-speed cameras that time drivers along a whole street",
    "sideshow-and-street-racing-countermeasures": "Raised dots, islands and posts at sideshow intersections",
    "yield-enforcement-and-education": "Failure-to-yield tickets back to 2019's 6,500 a year",
}
DISPLAY_WORDS = 10


def display_name(fid, name):
    """The fix's short name for lists and charts; the full name goes in its detail."""
    short = DISPLAY.get(fid) or re.split(r"[:(]", name, maxsplit=1)[0].strip().rstrip(",;")
    short = feet(short)
    if len(short.split()) > DISPLAY_WORDS:
        raise SystemExit("fix-explorer: display name for %s is over %d words; add it to DISPLAY" % (fid, DISPLAY_WORDS))
    return short
WHERE = [("signalized", "At a signalized corner"), ("hin", "On the High Injury Network"),
         ("ltn_cell", "Inside a residential cell"), ("school_zone", "In a school zone"), ("dark", "After dark")]
REASONS = [
    ("side effect only: per trip", "Its studies measure injury risk per trip, not crashes"),
    ("side effect only", "Its studies measure the benefit in something other than crashes"),
    ("no effect size", "No study gives its effect on crashes"),
    ("text says the reachable share", "We can't yet count how much of this group it reaches"),
    ("same reach as the entry before", "We can't yet count how much of this group it reaches"),
    ("target share not parseable", "We can't yet count how much of this group it reaches"),
    ("group has no SF count", "SF has no count for this group"),
    ("effect is not a crash or injury outcome", "Its studies measure speed or behaviour, not crashes"),
    ("effect unit does not name a crash outcome", "Its studies measure speed or behaviour, not crashes"),
    ("effect is for pedestrians", "Its effect was measured for people walking only"),
    ("effect outside a plausible range", "Its study's effect is outside a plausible range"),
    ("reach is the share", "No record gives the share it would reach"),
    ("reach:", "We can't place it on SF's street map yet"),
    ("enabler", "A law that allows another fix; its benefit is counted with that fix"),
    ("no computable fix x group pair", "No crash group it reaches can be counted yet"),
    ("no cost", "No cost estimate"),
    ("per-unit cost", "Priced per unit, and SF has no count of the places it would go"),
    ("one-time cost", "One-time cost with no service life to spread it over"),
]


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


# Why a fix fits a crash group: one sentence under the fix's name in a group's list. It is the pair's own mechanism
# from the lanes ("written"). A pair whose mechanism only says "Same." takes the nearest written one before it in the
# same fix ("same"); a pair with none takes the fix's how_it_works ("how"). An area-wide pair (reach.json
# every_family) shares one mechanism across every family, so it says the study counted every injury crash in its area
# ("area"). FIT_COUNT tallies each kind for the build's summary line.
SAME = re.compile(r"^\s*(same|as above|ditto)\b[^a-z]*$", re.I)
FIT_COUNT = collections.Counter()


def sentence(t):
    t = re.sub(r"\s+", " ", (t or "").strip())
    if not t:
        return t
    return cap(t) if t.endswith((".", "!", "?")) else cap(t) + "."


def fit_of(fix, row_i, family_label=None):
    """(sentence, kind) for row row_i of a fix-map.json fix."""
    rows = fix.get("groups") or []
    r = rows[row_i] if row_i is not None and 0 <= row_i < len(rows) else {}
    mech, kind = (r.get("mechanism") or "").strip(), "written"
    if not mech or SAME.match(mech):
        prev = next((x.get("mechanism") for x in reversed(rows[:row_i or 0])
                     if (x.get("mechanism") or "").strip() and not SAME.match(x["mechanism"])), None)
        mech, kind = (prev, "same") if prev else (fix.get("how_it_works") or "", "how")
    mech = sentence(feet(mech))
    if r.get("from") == "every_family" and not r.get("crash_type") and family_label:
        shared = sum(1 for x in rows if x.get("from") == "every_family" and x.get("mechanism") == r.get("mechanism"))
        if shared > 1:
            mech = "%s Its study measured all injury crashes in the area, not one kind, so it is applied to %s crashes there too." % (mech, family_label.lower())
            kind = "area"
    return mech, kind


# Effect figures only (percentages, ratios such as 0.71): the row shows the effect itself in its detail.
FIGURE = re.compile(r"[-+−]?\d[\d,.]*\s*%(?:\s*(?:to|-|–)\s*[-+−]?\d[\d,.]*\s*%)?|(?<![\w.-])[-+−]?[0-2]\.\d+(?:\s*(?:to|-|–)\s*[0-2]\.\d+)?(?![\w.])")


def measured_of(fix, row_i):
    """What the study measured, short: the mid clause of the pair's effect.applies_to (or its first), up to the first
    ';' or parenthesis, with effect figures taken out since the row shows the effect in its detail. "As above" or
    "Same" takes the nearest earlier pair's text. None when nothing is left."""
    rows = fix.get("groups") or []
    i = row_i if row_i is not None and 0 <= row_i < len(rows) else None
    t = ""
    while i is not None and i >= 0:
        t = ((rows[i].get("effect") or {}).get("applies_to") or "").strip()
        if t and not SAME.match(t) and not re.match(r"^\s*(?:as above|the same study|same\b)", t, re.I):
            break
        t, i = "", i - 1
    if not t or t.lower().startswith(("missing", "no effect", "no study", "none")):
        return None
    m = re.search(r"\bMid(?: and high)?\s*:\s*(.*)", t)
    t = m.group(1) if m else re.sub(r"^\s*(?:Low|High)(?: and (?:mid|high))?\s*:\s*", "", t)
    t = re.split(r";|\(|\. |\b(?:Low|High)\s*:", t, maxsplit=1)[0]
    t = FIGURE.sub("", t)
    t = re.sub(r"\b(?:CMF|CRF|RR|OR)\b\s*", "", t)
    t = re.sub(r"\s+([,.:])", r"\1", re.sub(r"\s+", " ", t)).strip(" ,.:-—")
    words = t.split()
    if len(words) < 2:
        return None
    if len(words) > 16:
        t = " ".join(words[:16]).rstrip(",;:") + "…"
    return cap(t)


# Who decides, by body: the primary bodies whose support a fix needs, read from the record's who_decides.
BODIES = [
    ("SFMTA Board", r"\bSFMTA\b|City Traffic Engineer"),
    ("Board of Supervisors", r"Board of Supervisors|\bSupervisors\b|\bordinance\b|\bthe Board\b"),
    ("Mayor", r"\bMayor\b|City Administrator"),
    ("State Legislature", r"Legislature|state law|Governor|Vehicle Code|\bstate\b"),
    ("State agency", r"Caltrans|\bCPUC\b|\bDMV\b|\bABC\b|\bCHP\b|Insurance Commissioner|\bOTS\b|CalSTA"),
    ("Voters", r"ballot|voters|\bProp(?:osition)?\b"),
    ("Federal government", r"\bNHTSA\b|\bFHWA\b|federal|FMVSS|\bUSDOT\b"),
]


def bodies_of(text):
    t = text or ""
    return [name for name, pat in BODIES if re.search(pat, t)]


def lead_effect(f):
    """The study effect of the pair that avoids the most people, in the study's own units, with its source."""
    rows = [r for r in f.get("groups") or [] if r.get("effect") and (r.get("effect") or {}).get("unit")]
    if not rows:
        return None
    best = max(rows, key=lambda r: (bool(r.get("used")), ((r.get("hurt_avoided_per_year") or {}).get("mid") or 0)))
    e = best["effect"]
    vals = [e.get(q) for q in ("low", "mid", "high")]
    if all(v is None for v in vals):
        return None
    shown = " to ".join(format(v, "g") for v in sorted({v for v in vals if v is not None}, key=lambda v: vals.index(v)))
    mid = e.get("mid")
    txt = "%s %s" % (format(mid, "g") if mid is not None else shown, e["unit"])
    if mid is not None and len({v for v in vals if v is not None}) > 1:
        txt += " (range %s)" % shown
    return plain(feet(txt + "; " + (e.get("source") or "")))


def plain_reason(r):
    if not r:
        return None
    for key, text in REASONS:
        if r.startswith(key) or key in r[:60]:
            return text
    return r[0].upper() + r[1:]


def cap(t):
    return t[:1].upper() + t[1:]


class Labels(object):
    """Row labels. A family's actor comes from results.json's by_at_fault_party_type: the party type holding most of
    its people hurt names the actor when it holds more than DOMINANT; otherwise the violation is named alone, with the
    driver's share."""

    def __init__(self, res):
        self.fault = {}
        for f in res["size_families"]["families"]:
            a = f.get("by_at_fault_party_type", {}).get("people_injured") or {}
            t = sum(a.values())
            self.fault["%s | %s" % (f["mode"], f["violation"])] = {k: v / t for k, v in a.items()} if t else {}

    def violation(self, mode, viol, actor=True):
        """(label, at-fault line or None) for a mode x violation family."""
        shares = self.fault.get("%s | %s" % (mode, viol), {})
        noun = NOUNS.get(viol, cap(viol))
        if viol not in VERBS or not shares or not actor:
            return noun, None
        top, top_share = max(shares.items(), key=lambda kv: (kv[1], kv[0]))
        if top_share > DOMINANT and top in ACTORS:
            # the label names the party, so no at-fault line repeats it
            return "%s %s" % (ACTORS[top], VERBS[viol]), None
        # the label names no party; the shares are said once, in the group's detail panel
        ranked = sorted(((v, k) for k, v in shares.items() if v >= 0.02), reverse=True)
        line = ", ".join("%s at fault in %d%%" % (ACTORS.get(k, k), round(100 * v)) if i == 0 else "%s %d%%" % (ACTOR_LOW.get(k, k), round(100 * v))
                         for i, (v, k) in enumerate(ranked))
        return noun, line or None

    def mode_sub(self, mode, viol=None):
        if mode == "bicycle involved" and viol is not None:
            shares = self.fault.get("%s | %s" % (mode, viol), {})
            if shares.get("Driver", 0.0) > DOMINANT:
                return "Someone biking hit"
        return MODES.get(mode, cap(mode))

    def family(self, name):
        """(label, sub, at-fault line) for a family name, or the chart's remainder."""
        if name == "all other families":
            return "All other crashes", "", None
        mode, _, viol = name.partition(" | ")
        label, line = self.violation(mode, viol)
        return label, self.mode_sub(mode, viol), line

    def row(self, gid, key):
        """(label, sub, at-fault line) for a fix-groups.json group key."""
        if gid == "family":
            return self.family(" | ".join(key))
        if gid == "who":
            return "%s, %s" % (ROLES.get(key[0], cap(key[0])), AGES.get(key[1], key[1])), "", None
        if gid == "who_what":
            return self.violation(None, key[1], actor=False)[0], "%s hurt" % ROLES.get(key[0], cap(key[0])), None
        if gid == "place":
            stress, cls, where = key
            if cls in ("unknown", "other", ""):
                label = "%s, street class not known" % cap(where)
            else:
                art = "an" if cls[:1] in "aeiou" else "a"
                label = "%s on %s %s street" % ("Intersection" if where == "intersection" else "Midblock", art, cls)
            return label, STRESS.get(stress, stress), None
        if gid == "time":
            mode, band, day = key
            label = cap(band)
            if not band.startswith(("weekday", "weekend")):
                label += ", " + day
            return label, MODES.get(mode, cap(mode)), None
        if gid in ("hybrid", "hybrid_turn"):
            mode = key[0]
            if mode == "vehicles only":
                return cap(key[1].lower()), MODES[mode], None
            label, sub, line = self.family("%s | %s" % (mode, key[1]))
            if gid == "hybrid_turn":
                # the movement is the at-fault party's, or the first driver's when a person walking was at fault
                shares = self.fault.get("%s | %s" % (mode, key[1]), {})
                who = "driver " if shares.get("Pedestrian", 0.0) > DOMINANT else ""
                label += ", " + who + TURNS.get(key[2], key[2])
            return label, sub, line
        if gid == "what_where":
            label, sub, line = self.family("%s | %s" % (key[0], key[1]))
            return label, sub + " · " + STRESS.get(key[2], key[2]), line
        if gid == "district":
            return key[0], "", None
        if gid in ONE_FIELD:
            return ONE_FIELD[gid].get(key[0], cap(key[0])), "", None
        return " / ".join(key), "", None


US_WORDS = [
    (r"\bneighbourhood", "neighborhood"), (r"\bNeighbourhood", "Neighborhood"), (r"behaviour", "behavior"),
    (r"Behaviour", "Behavior"), (r"channelis", "channeliz"), (r"ignalis", "ignaliz"), (r"categoris", "categoriz"),
    (r"\bcentre", "center"), (r"\bcentres", "centers"), (r"colour", "color"), (r"\blicence", "license"),
    (r"\bHIN\b", "High Injury Network"), (r"\bKSI\b", "killed or seriously hurt"),
]


def feet(text):
    """Metres in record text to feet and British spellings and acronyms to the site's US words."""
    if not text:
        return text
    text = re.sub(r"(?<![$\d.])(\d+(?:\.\d+)?) m\b(?![\w/])",
                  lambda m: "%d ft" % round(float(m.group(1)) * 3.281), text)
    for a, b in US_WORDS:
        text = re.sub(a, b, text)
    return text


def sig3(x):
    """x to three significant figures, enough for the two the page prints."""
    if not x:
        return 0
    return round(x, max(0, 2 - int(math.floor(math.log10(abs(x))))))


def r3(x):
    return None if x is None else round(x, 4)


def q3(d):
    return None if not d else {k: r3(d[k]) for k in ("low", "mid", "high")}


def effect_text(eff, speed=None):
    """The study's effect as a fraction removed, low to high, from effect_fraction. An effect from the power model
    (scope "by severity") also carries its cut in other people hurt and the speed change it came from."""
    if not eff:
        return None
    out = {"l": r3(eff["low"]), "m": r3(eff["mid"]), "h": r3(eff["high"]), "ksi_only": eff.get("scope") == "ksi"}
    h = eff.get("hurt")
    if eff.get("scope") == "all" and h and any(abs(h[q] - eff[q]) > 1e-9 for q in ("low", "mid", "high")):
        # SF_MIDDLE: people hurt take SF's own result, KSI people the study's
        out.update({"sl": r3(h["low"]), "sm": r3(h["mid"]), "sh": r3(h["high"])})
    if eff.get("scope") == "by severity" and speed:
        out["hm"] = r3(eff["hurt"]["mid"])
        out["pm"] = "%s %s%% slower" % (speed["measure"], format(-speed["mid"], "g")) if speed.get("mid") is not None \
            else "%s %s to %s %s" % (speed["measure"], format(speed["before"], "g"), format(speed["after"], "g"), speed["unit"])
    return out


def source_link(fix, src_text):
    """The fix's source whose title starts with the effect source's first word, else its first linked source."""
    srcs = [s for s in fix.get("sources") or [] if s.get("url", "").startswith("http")]
    if not srcs:
        return None
    word = re.split(r"[ ,(]", (src_text or "").strip())[0].lower()
    if word:
        for s in srcs:
            if s["title"].lower().startswith(word):
                return s["url"]
    return srcs[0]["url"]


IMAGE_MAX = 120_000  # bytes per inlined photo; a bigger one is left out, so the page stays light
EMBED_WIDTH, EMBED_Q = 480, 50  # the inlined copy of a WebP photo: wide enough for the detail panel at 2x on a phone
EMBED_DIR = os.path.join(ROOT, "scratch", "runs", "fix-image-embeds")
TAG_RE = re.compile(r"\s*\[([^\]]*(?:—|verify|inference|queried|read|unretrieved|settled|cite pending)[^\]]*)\]")
URL_RE = re.compile(r"https?://[^\s\])]+")


def per_fix(path):
    """{fix id: record} from an optional fixes/ file, or {} until it lands. It may hold {"fixes": {id: record}},
    {"fixes": [{"id": ...}, ...]} or {id: record} at its top."""
    if not os.path.exists(path):
        return {}
    with open(path, encoding="utf-8") as f:
        d = json.load(f)
    d = d.get("fixes", d) if isinstance(d, dict) else d
    if isinstance(d, list):
        return {r["id"]: r for r in d if isinstance(r, dict) and r.get("id")}
    return {k: v for k, v in d.items() if isinstance(v, dict)}


def first(r, *keys):
    for k in keys:
        if r.get(k) not in (None, "", []):
            return r[k]
    return None


def text_of(v):
    if isinstance(v, list):
        return "; ".join(text_of(x) for x in v if x)
    if isinstance(v, dict):
        return text_of(first(v, "text", "summary", "who", "what", "name", "step") or "")
    return plain(feet(str(v))) if v else ""


def split_top(text, sep=";"):
    """text split on sep outside brackets and parentheses, so a tag or an aside holding sep stays whole."""
    out, depth, cur = [], 0, ""
    for ch in text:
        if ch in "([":
            depth += 1
        elif ch in ")]":
            depth -= 1
        if ch == sep and depth <= 0:
            out.append(cur)
            cur = ""
        else:
            cur += ch
    return [x.strip() for x in out + [cur] if x.strip()]


def src_items(text):
    """Links from a source string ("Title, publisher, date, https://... [tag]; next ..."): each part with a URL
    links it under its title (the text before the URL, else the tag's name, else the site); a part naming a repo
    file with no URL keeps its name with no link."""
    out = []
    for part in split_top(str(text or "")):
        m = URL_RE.search(part)
        tags = TAG_RE.findall(part)
        bare = TAG_RE.sub("", part).strip()
        if m:
            u = m.group(0).rstrip(".,;")
            t = bare[:bare.find(m.group(0))].strip(" ,:-") if m.group(0) in bare else ""
            if not t and tags:
                t = re.split(r"\s+—\s+", tags[0])[0].strip()
            out.append({"t": plain(t or re.sub(r"^https?://(www\.)?", "", u).split("/")[0]), "u": u})
        elif bare and bare.lower() not in ("no inventory", "same page", "same blog", "same article", "same search results"):
            out.append({"t": plain(bare), "u": None})
    return out


def links_of(r, n=3):
    """A record's source links: its sources list, else its source text, then the sources of its who[] and
    history[] rows; one entry per URL or name, at most n."""
    got = [{"t": x.get("title") or x.get("t") or x["url"], "u": x["url"]} for x in (r.get("sources") or [])
           if isinstance(x, dict) and str(x.get("url", "")).startswith("http")]
    if not got and isinstance(r.get("source"), str):
        got = src_items(r["source"])
    for row in (r.get("who") or []) + (r.get("history") or []):
        if isinstance(row, dict):
            got += src_items(row.get("source"))
    seen, out = set(), []
    for x in got:
        k = x["u"] or x["t"]
        if k not in seen:
            seen.add(k)
            out.append(x)
    return out[:n]


def tags_in(text):
    """The provenance tags in a text, in order, once each."""
    out = []
    for t in TAG_RE.findall(str(text or "")):
        if t.strip() not in out:
            out.append(t.strip())
    return out


def deployment_of(r):
    """How much of its kind SF already has: a share (0 to 1, or a percent over 1) and a short tag."""
    if not r:
        return None
    sh = first(r, "share", "deployment_share", "deployed_share", "share_deployed")
    if isinstance(sh, dict):
        sh = first(sh, "mid", "value")
    sh = None if sh is None else (sh / 100 if sh > 1 else sh)
    num_ = lambda v: v if isinstance(v, (int, float)) and not isinstance(v, bool) else None  # noqa: E731
    return {"s": None if sh is None else round(sh, 3), "t": text_of(first(r, "tag", "label", "status")) or None,
            "q": r.get("qualifier") or None, "p20": r.get("posted20"),
            "d": num_(r.get("deployed")), "e": num_(r.get("eligible")), "u": text_of(r.get("unit")) or None,
            "has": r.get("has") if isinstance(r.get("has"), bool) else None,
            "n": text_of(first(r, "note", "basis", "why", "text")) or None, "src": links_of(r)}


def opposition_of(r):
    """Who is likely to oppose a fix and the steps it needs: the level and its reason, and up to three parties, each
    reason with its provenance tags beside it."""
    if not r:
        return None
    o = text_of(first(r, "opposition", "opponents", "who_opposes", "text", "summary")) or None
    out = {"o": o, "st": text_of(first(r, "steps", "key_steps", "process")) or None,
           "src": links_of({"history": r.get("history")}) if r.get("who") else links_of(r)}
    if o is None and r.get("level"):
        out["lvl"] = {"unknown": "No record found"}.get(r["level"], str(r["level"]).capitalize())
        out["why"] = [plain(TAG_RE.sub("", r.get("level_why") or "")).strip(), tags_in(r.get("level_why"))]
        out["who"] = [[plain(w["party"]), plain(w["position"]), plain(TAG_RE.sub("", w.get("why") or "")).strip(),
                       tags_in(w.get("why")), src_items(w.get("source"))[:2]]
                      for w in (r.get("who") or []) if isinstance(w, dict) and w.get("party") and w.get("position")][:3]
        out["o"] = out["lvl"]
        shown = {x["u"] or x["t"] for w in out["who"] for x in w[4]}
        out["src"] = [x for x in out["src"] if (x["u"] or x["t"]) not in shown]
    return out


def image_of(r):
    """A photo as a data URI (the board's mockup frame can't reach site/static), with its credit."""
    if not r:
        return None
    name = first(r, "file", "path", "src", "image")
    if not name:
        return None
    path = name if os.path.isabs(name) else os.path.join(IMAGE_DIR, os.path.basename(name))
    if not os.path.exists(path):
        print("fix-explorer: photo %s is not in %s, left out" % (name, IMAGE_DIR), file=sys.stderr)
        return None
    raw = open(path, "rb").read()
    if len(raw) > IMAGE_MAX:
        print("fix-explorer: photo %s is %d bytes, over %d, left out" % (name, len(raw), IMAGE_MAX), file=sys.stderr)
        return None
    ext = os.path.splitext(path)[1].lower().lstrip(".")
    if ext == "webp":
        raw = embed_copy(path, raw)
    mime = {"jpg": "jpeg", "jpeg": "jpeg", "png": "png", "webp": "webp", "gif": "gif", "svg": "svg+xml"}.get(ext, "jpeg")
    return {"u": "data:image/%s;base64,%s" % (mime, base64.b64encode(raw).decode("ascii")),
            "c": text_of((first(r, "credit", "attribution", "caption") or "").replace(" (%s)" % r.get("licence_url"), "")) or None,
            "a": text_of(first(r, "alt", "description", "title")) or None,
            "l": first(r, "source_url", "credit_url", "url"),
            "lic": r.get("licence") or None, "lu": r.get("licence_url") or None}


NORTH_STAR = {"plan": "https://www.sfmta.com/projects/biking-and-rolling-plan",
              "bikeways": "https://services.sfmta.com/arcgis/rest/services/Bicycle/bicycle/MapServer/0"}


def bikeway_colours(st, bikeways):
    """One letter a block for north_star_map(): b a separated bikeway or path built, p planned and not built, o neither.
    The bikeway data draws a path on one side's line only, so a road closed to cars counts as built on both sides."""
    B = st["blocks"]
    built = {(c[:-2] if c.endswith(".0") else c) for c, v in bikeways.items() if set(v.get("m", {})) & {"1", "4"}}
    built |= {c for c, w in zip(B["cnn"], B["why"]) if w == "carfree" and built & set(divided_streets.other_sides(c))}
    return ["b" if c in built else "p" if p in ("S", "C", "P") else "o" for c, p in zip(B["cnn"], B["plan"])]


def north_star_map(built_text):
    """A small static map for the Protected bike lanes card, as an SVG data URI: blocks with a Class I path or Class IV
    separated lane today (site/data/bike-history/components.json) in the ramp's top colour, the North Star map's
    Separated, Car-free and Path blocks not yet built (streets.json plan S, C, P) in its middle colour, every other
    street faint. Geometry is streets.json's lines: per block n points, coordinates in 1e-5 degrees as running deltas."""
    st = json.load(open(os.path.join(ROOT, "site", "data", "street-roles", "streets.json"), encoding="utf-8"))
    bw = json.load(open(os.path.join(ROOT, "site", "data", "bike-history", "components.json"), encoding="utf-8"))
    colours, L = bikeway_colours(st, bw["blocks"]), st["lines"]
    x = y = 0
    k = 0
    pts = []
    for n in L["n"]:
        line = []
        for _ in range(n):
            x += L["d"][2 * k]
            y += L["d"][2 * k + 1]
            k += 1
            line.append((x, y))
        pts.append(line)
    xs = [p[0] for ln in pts for p in ln]
    ys = [p[1] for ln in pts for p in ln]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    import math
    kx = math.cos(math.radians((y0 + y1) / 2e5))
    W = 600
    sc = W / ((x1 - x0) * kx)
    H = int((y1 - y0) * sc) + 1
    P = lambda p: (round((p[0] - x0) * kx * sc), round((y1 - p[1]) * sc))  # noqa: E731
    # each colour's blocks as one path in relative moves, a block that starts where the last one ended carrying on
    # from it with round joins, so the drawing is the same and the file a third the size
    paths = {"o": [], "p": [], "b": []}
    end = {"o": None, "p": None, "b": None}
    for i, ln in enumerate(pts):
        if len(ln) < 2:
            continue
        key = colours[i]
        q = [P(p) for p in ln]
        at = end[key]
        if at != q[0]:
            paths[key].append("M%d %d" % q[0] if at is None else "m%d %d" % (q[0][0] - at[0], q[0][1] - at[1]))
        paths[key].append("".join("l%d %d" % (b[0] - a[0], b[1] - a[1]) for a, b in zip(q, q[1:])))
        end[key] = q[-1]
    style = {"o": 'stroke="#dfe3e8" stroke-width="1"', "p": 'stroke="#c8a25e" stroke-width="3"',
             "b": 'stroke="#2f7d76" stroke-width="3"'}
    svg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" height="%d">'
           '<rect width="100%%" height="100%%" fill="#fff"/>' % (W, H, W, H)
           + "".join('<path fill="none" stroke-linecap="round" stroke-linejoin="round" %s d="%s"/>' % (style[k_], "".join(paths[k_])) for k_ in ("o", "p", "b"))
           + '<g font-family="sans-serif" font-size="15"><rect x="0" y="%d" width="250" height="52" fill="#fff" opacity="0.9"/>'
             '<rect x="8" y="%d" width="14" height="4" fill="#2f7d76"/>'
             '<text x="28" y="%d">Separated bikeway built</text><rect x="8" y="%d" width="14" height="4" fill="#c8a25e"/>'
             '<text x="28" y="%d">Planned separated, not yet built</text></g></svg>' % (H - 54, H - 40, H - 34, H - 18, H - 12))
    return {"u": "data:image/svg+xml;base64," + base64.b64encode(svg.encode()).decode("ascii"), "map": True,
            "a": "Map of San Francisco's built separated bikeways and the North Star network's unbuilt separated miles",
            "c": "SFMTA Biking and Rolling Plan North Star map (March 2025) on SFMTA's bikeway layer. " + built_text,
            "l": NORTH_STAR["plan"], "lic": None, "lu": None}


def embed_copy(path, raw):
    """A smaller copy of a WebP photo for the page, EMBED_WIDTH px wide, cached by the original's hash; the original
    when cwebp is missing or fails."""
    out = os.path.join(EMBED_DIR, "%s-%s-%d-%d.webp" % (os.path.splitext(os.path.basename(path))[0],
                                                       hashlib.sha1(raw).hexdigest()[:10], EMBED_WIDTH, EMBED_Q))
    if not os.path.exists(out):
        exe = shutil.which("cwebp")
        if not exe:
            print("fix-explorer: no cwebp on this machine; %s inlined at full size" % os.path.basename(path), file=sys.stderr)
            return raw
        os.makedirs(EMBED_DIR, exist_ok=True)
        try:
            subprocess.run([exe, "-quiet", "-q", str(EMBED_Q), "-resize", str(EMBED_WIDTH), "0", "-metadata", "none", path, "-o", out + ".tmp"],
                           check=True)
            os.replace(out + ".tmp", out)
        except (subprocess.CalledProcessError, OSError) as e:
            print("fix-explorer: cwebp failed on %s (%s); inlined at full size" % (os.path.basename(path), e), file=sys.stderr)
            return raw
    small = open(out, "rb").read()
    return small if len(small) < len(raw) else raw


class CalmUnion:
    """Calm routes for a set of fixes from outcomes.py's calm-blocks.json: today's calm trip-feet plus, on each block,
    the biggest gain any fix in the set makes there, over all trip-feet, so a block two fixes make calm counts once.
    A fix with no calm figure adds nothing."""

    def __init__(self, cb):
        self.cb = cb
        self.best = None

    def start(self):
        self.best = {"bike": {}, "walk": {}}
        return self

    def add(self, fid):
        # outcomes.py union_gain(): on each block the biggest gain, or where no fix gains, the biggest loss
        f = self.cb["fixes"].get(fid)
        if not f:
            return
        for m, best in self.best.items():
            for i, d in f[m]:
                a = best.get(i)
                best[i] = d if a is None else (max(a, d) if a > 0 or d > 0 else min(a, d))

    def share(self):
        return {m: 100 * (self.cb["today"][m] + sum(b.values())) / self.cb["trip_feet"][m] for m, b in self.best.items()}

    def of(self, ids):
        self.start()
        for i in ids:
            self.add(i)
        return [round(v, 2) for v in (self.share()["bike"], self.share()["walk"])]


# ---------------------------------------------------------------- build data
def build(profiles):
    global YEARS
    fm = load(os.path.join(profiles, "fix-map.json"))
    fg = load(os.path.join(profiles, "fix-groups.json"))
    fr = load(os.path.join(profiles, "fix-reach.json"))
    oc = load(os.path.join(profiles, "outcomes.json"))
    cb = load(os.path.join(profiles, "calm-blocks.json"))
    res = load(os.path.join(profiles, "results.json"))
    years = res["years"]
    if fm["inputs"]["years"] != years or fg["years"] != years or fr["years"] != years:
        raise SystemExit("fix-explorer: inputs are for different years; rerun fix-reach.py, fix-map.py, fix-groups.py")
    YEARS = years[1] - years[0] + 1
    labels = Labels(res)
    fixes = {f["id"]: f for f in fm["fixes"]}
    guide = json.load(open(GUIDE_FILE, encoding="utf-8"))
    who = json.load(open(WHO_FILE, encoding="utf-8"))["fixes"]
    deploy, oppose, images = per_fix(DEPLOY_FILE), per_fix(OPPOSE_FILE), per_fix(IMAGES_FILE)
    status = json.load(open(STATUS_FILE, encoding="utf-8"))
    for name_, d_ in (("deployment.json", deploy), ("opposition.json", oppose), ("images.json", images)):
        extra = sorted(set(d_) - set(fixes))
        if extra:
            raise SystemExit("fix-explorer: %s names fixes that don't exist: %s" % (name_, extra[:5]))
    if set(who) != set(fixes):
        raise SystemExit("fix-explorer: %s does not match the fixes; missing %s, extra %s" % (WHO_FILE, sorted(set(fixes) - set(who))[:5], sorted(set(who) - set(fixes))[:5]))
    if sorted(guide["fixes"]) != sorted(fixes):
        raise SystemExit("fix-explorer: %s does not list every fix; missing %s" % (GUIDE_FILE, sorted(set(fixes) - set(guide["fixes"]))[:5]))
    if sorted(guide["lists"]) != sorted(k for k, _ in GUIDES):
        raise SystemExit("fix-explorer: GUIDES does not match %s's lists" % GUIDE_FILE)
    fam = {g["group"]: g for g in fm["groups"]}
    fam_label = {}
    for g in fam:
        if " | " in g and not g.startswith(("place |", "who |", "time |")):
            try:
                lab, sub_, _ = labels.family(g)
                fam_label[g] = "%s (%s)" % (lab, sub_.lower()) if sub_ else lab
            except (KeyError, ValueError):
                pass
    remainder = sorted(g for g, v in fam.items() if not v["in_chart"])
    year_h = fm["inputs"]["people_hurt_total"] / YEARS
    year_k = fm["inputs"]["ksi_total"] / YEARS

    calm_union = CalmUnion(cb)
    regroup = grouped_headline()
    regroup_model, regroup_order, _, regroup_cg = regroup.read()
    conflicts = {(a, b) for a, b in fm["conflicts"]} | {(b, a) for a, b in fm["conflicts"]}
    stacks = {}
    for key, src, label in STACKS:
        st = fm["stacks"][src]
        steps = []
        cu = calm_union.start()
        for s in st["steps"]:
            h = [s["share_of_people_hurt_avoided_low"], s["share_of_people_hurt_avoided"], s["share_of_people_hurt_avoided_high"]]
            k = [s["share_of_ksi_avoided_low"], s["share_of_ksi_avoided"], s["share_of_ksi_avoided_high"]]
            if not (h[0] <= h[1] + 1e-4 and h[1] <= h[2] + 1e-4 and k[0] <= k[1] + 1e-4 and k[1] <= k[2] + 1e-4):
                raise SystemExit("fix-explorer: %s step %d (%s): the band %s / %s does not hold its mid; band not drawn"
                                 % (src, s["step"], s["id"], h, k))
            steps.append({
                "id": s["id"], "cost": s["cumulative_annual_cost"], "add": s["annual_cost"],
                "h": [r3(x) for x in h], "k": [r3(x) for x in k],
                "dh": round(s["marginal_hurt_avoided"], 1), "dk": round(s["marginal_ksi_avoided"], 2),
                "car": round(s["car_share"], 1),
            })
            before = cu.share()
            cu.add(s["id"])
            after = cu.share()
            steps[-1]["c"] = [round(after[m], 3) for m in ("bike", "walk")]
            steps[-1]["dc"] = [round(after[m] - before[m], 3) for m in ("bike", "walk")]
            steps[-1]["cn"] = 1 if s["id"] in oc["calm_not_sized"] else 0
        # the stack's end, unioned here from calm-blocks.json, against outcomes.py's union of the same fixes from its
        # unrounded per-block figures
        chk = oc["calm_stack_check"][src]
        end = cu.share()
        for m in ("bike", "walk"):
            if abs(end[m] - chk["union"][m]) > 0.01:
                raise SystemExit("fix-explorer: %s's calm %s share is %.3f stacked step by step, %.3f in outcomes.py's union"
                                 % (src, m, end[m], chk["union"][m]))
        print("calm stack %s: bike %.2f%%, walk %.2f%%" % (src, end["bike"], end["walk"]), file=sys.stderr)
        # what each yearly budget buys: fix-map.py fills it with the cheapest fixes per person that fit, skipping one
        # that doesn't fit what is left and going on, so the spend is the package's own, at or under the budget
        budgets = [{"b": x["budget"], "spent": x["annual_cost"], "n": x["fixes"],
                    "h": round(x["hurt_avoided"], 2), "k": round(x["ksi_avoided"], 2),
                    "c": calm_union.of(x["ids"])} for x in st["at_budgets"]]
        for x in budgets:
            if x["spent"] > x["b"] + 1:
                raise SystemExit("fix-explorer: %s spends %s at a budget of %s" % (src, x["spent"], x["b"]))
        # one order per count (fix-groups.py stack_orders()), added cheapest per unit of the chosen count first, each
        # count with its own pick from each set of alternatives. The people hurt order is fix-map.json's own, rebuilt
        # here as a check
        by_m = {}
        for m in ("h", "k", "c"):
            cu = calm_union.start()
            out_, cum, ch, ck = [], 0.0, 0.0, 0.0
            for r in fg["orders"][src]["SF"][m]:
                fid, add = r[0], fixes[r[0]]["annual_cost"]["mid"]
                cum, ch, ck = cum + add, ch + r[1], ck + r[2]
                before = cu.share()
                cu.add(fid)
                after = cu.share()
                out_.append({"id": fid, "cost": round(cum), "add": round(add),
                             "h": [r3(r[3] / year_h), r3(ch / year_h), r3(r[4] / year_h)],
                             "k": [r3(r[5] / year_k), r3(ck / year_k), r3(r[6] / year_k)],
                             "dh": round(r[1], 1), "dk": round(r[2], 2), "car": round(r[7], 1),
                             "c": [round(after[x], 3) for x in ("bike", "walk")],
                             "dc": [round(after[x] - before[x], 3) for x in ("bike", "walk")],
                             "cn": 1 if fid in oc["calm_not_sized"] else 0})
            by_m[m] = out_
        if [x["id"] for x in by_m["h"]] != [x["id"] for x in steps] or any(
                abs(a["cost"] - b["cost"]) > 2 or a["car"] != b["car"] or a["c"] != b["c"]
                or max(abs(a[q][j] - b[q][j]) for q in ("h", "k") for j in range(3)) > 0.002
                for a, b in zip(by_m["h"], steps)):
            raise SystemExit("fix-explorer: %s's people hurt order from fix-groups.json differs from fix-map.json's stack" % src)
        eligible = [x["id"] for x in steps] + list(st["not_added"])
        for m in ("k", "c"):
            ids_m = [x["id"] for x in by_m[m]]
            if not set(ids_m) <= set(eligible) or any((a, b) in conflicts for a in ids_m for b in ids_m):
                raise SystemExit("fix-explorer: %s's %s order holds a fix outside the stack or two alternatives" % (src, m))
            if sorted(ids_m) == sorted(x["id"] for x in steps) and by_m[m] and (
                    by_m[m][-1]["c"] != steps[-1]["c"] or abs(by_m[m][-1]["cost"] - steps[-1]["cost"]) > 2
                    or abs(by_m[m][-1]["h"][1] - steps[-1]["h"][1]) > 0.002):
                raise SystemExit("fix-explorer: %s's %s order holds the stack's fixes and ends off it" % (src, m))
        by_m["h"] = steps
        # each fix a count's stack leaves out: under the step it is a version of (fix-map.json's conflicts, the
        # earliest such step), or, conflicting with none, one that avoids no one on what the steps left
        covered, nothing = {}, {}
        for m in ("h", "k", "c"):
            in_m = [x["id"] for x in by_m[m]]
            covered[m], nothing[m] = {}, []
            for fid in eligible:
                if fid in in_m:
                    continue
                by = next((s_ for s_ in in_m if (fid, s_) in conflicts), None)
                if by:
                    covered[m].setdefault(by, []).append(fid)
                else:
                    nothing[m].append(fid)
        # the headline: each count's people avoided at the stack's end, low, mid and high, and the cameras' part of it
        o_ = fg["orders"][src]
        e_ = st["steps"][-1]
        end_ = {"h": [e_["cumulative_hurt_avoided_low"], e_["cumulative_hurt_avoided"], e_["cumulative_hurt_avoided_high"]],
                "k": [o_["SF"]["k"][-1][5], sum(r[2] for r in o_["SF"]["k"]), o_["SF"]["k"][-1][6]]}
        stacks[key] = {"label": label, "steps": by_m, "covered": covered, "nothing": nothing, "budgets": budgets,
                       # two decimals: 1,809.49 kept as 1,809.5 would read as 1,810
                       "end": {m: [round(x, 2) for x in v] for m, v in end_.items()},
                       "regroup": [round(x) for x in regroup.regrouped(regroup_model, [x["id"] for x in st["steps"]], regroup_cg)],
                       "cam": {m: round(v, 2) for m, v in o_["cameras"].items()},
                       # the steps of the two vehicle rules, which SF can't make for all new cars
                       "cars": {m: round(sum(r[j] for r in o_["SF"][m] if r[0] in CAR_RULES), 2) for m, j in (("h", 1), ("k", 2))}}

    # groups: every grouping in fix-groups.json, each row with the fixes that reach its crashes
    def where_of(names):
        tot_h = sum(fr["groups"][n]["people_hurt"] for n in names)
        out = []
        for place, label in WHERE:
            ph = sum(fr["groups"][n]["places"][place]["people_hurt"] for n in names)
            out.append([label, r3(ph / tot_h) if tot_h else None])
        return out

    mapped = {}  # fix-map.json group name -> {fix id: rows}, for the fixes mapped there that can't be counted
    for f in fm["fixes"]:
        for r in f["groups"]:
            g = r["group"]
            m = re.match(r"pedestrian \| (.*?) \(cross-cut", g)
            g = "who | pedestrian | " + m.group(1) if m else g
            mapped.setdefault(g, {}).setdefault(f["id"], []).append(r)

    refs = {}

    def ref(fid, row_i):
        """The id of the mechanism, effect and source shown for a fix on a row, from its fix-map.json row."""
        key = "%s:%s" % (fid, -1 if row_i is None else row_i)
        if key not in refs:
            fix = fixes[fid]
            r = fix["groups"][row_i] if row_i is not None else {}
            fit, kind = fit_of(fix, row_i, fam_label.get(r.get("group")))
            FIT_COUNT[kind] += 1
            refs[key] = {"mech": feet(r.get("mechanism") or fix.get("how_it_works")), "fit": fit,
                         "meas": measured_of(fix, row_i),
                         "eff": effect_text(r.get("effect_fraction"), r.get("speed_change")),
                         "src": (("People hurt: SF's own check, %s. Killed or seriously hurt: the study's figure, as SF's check "
                                  "counts injury crashes only. Study: " % r["sf_evidence"]["sf_result"])
                                 if "sf_middle" in (r.get("sf_evidence") or {}) else "")
                                + (plain(feet(((r.get("speed_change") or {}) if (r.get("effect_fraction") or {}).get("scope") == "by severity"
                                            else (r.get("effect") or {})).get("source"))) or ""),
                         "url": source_link(fix, (r.get("effect") or {}).get("source"))}
        return key

    def fix_list(members, people, mapped_keys):
        """The counted fixes over fix-groups.json groups `members`, then the mapped fixes that can't be counted."""
        acc = {}
        for g in members:
            for fid, v in g["fixes"].items():
                a = acc.setdefault(fid, {"h": [0.0] * 3, "k": [0.0] * 3, "reached": 0.0, "best": (-1.0, None)})
                for j in range(3):
                    a["h"][j] += v["hurt"][j]
                    a["k"][j] += v["ksi"][j]
                a["reached"] += v["reached_hurt"]
                if v["hurt"][1] > a["best"][0]:
                    a["best"] = (v["hurt"][1], v["row"])
        out = []
        for fid, a in sorted(acc.items()):
            if abs(a["h"][1]) < MIN_SHOWN[0] and abs(a["k"][1]) < MIN_SHOWN[1]:
                continue
            ref(fid, a["best"][1])
            out.append({"id": fid, "h": [sig3(x) for x in a["h"]] if any(a["h"]) else None, "k": [sig3(x) for x in a["k"]],
                        "s": r3(a["reached"] / people) if people else None, "r": -1 if a["best"][1] is None else a["best"][1]})
        shown = {x["id"] for x in out}
        for mk in mapped_keys:
            for fid, rows in sorted(mapped.get(mk, {}).items()):
                if fid in shown or fid in acc:
                    continue
                shown.add(fid)
                r0 = next((r for r in rows if r.get("reason")), rows[0])
                why = plain_reason(r0.get("reason")) or plain_reason((fixes[fid].get("not_computable_reasons") or [None])[0]) \
                    or "Not counted"
                i0 = fixes[fid]["groups"].index(r0)
                out.append({"id": fid, "why": why, "r": ref(fid, i0)})
        out.sort(key=lambda x: ("why" in x, -((x.get("h") or [0, 0])[1]), -((x.get("k") or [0, 0])[1]), x["id"]))
        return out

    def stack_end(members):
        out = {}
        for key, src, _ in STACKS:
            out[key] = [round(sum(sum(g["stacks"][src]["hurt"]) for g in members), 1),
                        round(sum(sum(g["stacks"][src]["ksi"]) for g in members), 2)]
        return out

    def make_row(gid, key, members, label, sub, line, where, mapped_keys, mix=None):
        h = sum(g["people_hurt"] for g in members)
        k = sum(g["ksi"] for g in members)
        row = {"key": key, "label": label, "sub": sub, "at": line, "h": round(h / YEARS), "k": round(k / YEARS, 1),
               "where": where, "fixes": fix_list(members, h, mapped_keys), "st": stack_end(members)}
        if mix:
            row["mix"] = mix
        return row

    # A district's crash mix: its share of people hurt in the biggest families beside the citywide share, the family
    # furthest above the city first. The mode is named only where two rows would otherwise share a label. One bar
    # scale serves every district (mix_max), so the citywide tick stays put from district to district. "District not
    # stated" has no mix: too few people hurt to read one.
    mixes = {}
    for d in res["district_mix"]["districts"]:
        if d["district"] == "District not stated":
            continue
        rows_ = []
        for f in d["families"]:
            lab, sub_, _ = labels.family("%s | %s" % (f["mode"], f["violation"]))
            rows_.append([lab, sub_.lower(), r3(f["share_of_people_injured"]), r3(f["citywide_share"]),
                          r3(f["share_of_ksi_people"]), r3(f["citywide_ksi_share"])])
        seen = collections.Counter(x[0] for x in rows_)
        # each row: label, district share of people hurt, city's, district share of KSI people, city's; the page orders
        # the rows by the selected measure's distance above the city
        rows_ = [["%s, %s" % (lab, sub_) if seen[lab] > 1 and sub_ else lab, v, c, kv, kc] for lab, sub_, v, c, kv, kc in rows_]
        rows_.sort(key=lambda x: (-(x[1] - x[2]), x[0]))
        mixes[d["district"]] = rows_
    mix_max = max((max(x or 0 for x in r[1:]) for rows_ in mixes.values() for r in rows_), default=0)

    fg_by = {g["id"]: g for g in fg["groupings"]}
    if sorted(gid for gid, _ in GROUPINGS) != sorted(fg_by):
        raise SystemExit("fix-explorer: GROUPINGS does not name every grouping in fix-groups.json")
    groupings = {}
    fam_groups = {" | ".join(g["key"]): g for g in fg_by["family"]["groups"]}
    rows = []
    for c in res["size_families"]["chart"]:
        name = "all other families" if c["mode"] == "all other families" else "%s | %s" % (c["mode"], c["violation"])
        members = remainder if name == "all other families" else [name]
        label, sub, line = labels.family(name)
        row = make_row("family", name, [fam_groups[m] for m in members], label, sub, line, where_of(members), [name])
        if name != "all other families" and row["h"] != round(c["people_injured"] / YEARS):
            raise SystemExit("fix-explorer: family %s differs between results.json and fix-groups.json" % name)
        rows.append(row)
    groupings["family"] = rows
    prefixes = {"place": "place | ", "who": "who | "}
    for gid, _ in GROUPINGS:
        if gid == "family":
            continue
        gs = fg_by[gid]["groups"]
        if len(gs) <= GROUP_ROWS + 1:
            shown, rest = gs, []
        else:
            named = [g for g in gs if not any(v in CATCH for v in g["key"])]
            shown = named[:GROUP_ROWS]
            rest = [g for g in gs if g not in shown]
        rows = []
        for g in shown:
            label, sub, line = labels.row(gid, g["key"])
            key = " | ".join(g["key"])
            rows.append(make_row(gid, gid + " | " + key, [g], label, sub, line, None,
                                 [prefixes[gid] + key] if gid in prefixes else [],
                                 mixes.get(g["key"][0]) if gid == "district" else None))
        if rest:
            rows.append(make_row(gid, gid + " | rest", rest, "All other %s" % ("people hurt" if fg_by[gid]["unit"] == "person" else "crashes"),
                                 "%d smaller groups%s" % (len(rest), ", and those not stated" if any(any(v in CATCH for v in g["key"]) for g in rest) else ""),
                                 None, None, []))
        groupings[gid] = rows

    # districts: the whole tool recounted on one supervisor district's crashes, from fix-groups.py's crash-by-crash
    # allocation. A fix's people avoided there are its allocation; its cost there is its citywide cost times the
    # district's share of the people hurt in the crashes it reaches [inference — mine]; each count's stack order is
    # the district's own (fix-groups.py stack_orders()), calm routes' the citywide one. Group rows are the citywide rows' keys counted inside the district, the rest in one row.
    def stack_end_d(members):
        return {key: [round(sum(g["stacks"][src][0] for g in members), 1), round(sum(g["stacks"][src][1] for g in members), 2)]
                for key, src, _ in STACKS}

    D_FIXES = 12  # counted fixes kept per district row; the page adds the citywide row's fixes that can't be counted

    def make_row_d(key, members, label, sub, line, mapped_keys):
        """A district row, compact: [key, people hurt a year, KSI a year, [[fix, h low, mid, high, k low, mid, high,
        share reached, row], ...], stack ends]. Labels come from the citywide row with the same key."""
        h = sum(g["people_hurt"] for g in members)
        k = sum(g["ksi"] for g in members)
        fl = [x for x in fix_list(members, h, []) if "why" not in x][:D_FIXES]
        return [key, round(h / YEARS), round(k / YEARS, 1),
                [[x["id"]] + (x["h"] or [None] * 3) + x["k"] + [x["s"], x["r"]] for x in fl], stack_end_d(members)]

    reached_city = collections.Counter()
    for g in fg_by["district"]["groups"]:
        for fid, v in g["fixes"].items():
            reached_city[fid] += v["reached_hurt"]
    districts = sorted((g["key"][0] for g in fg_by["district"]["groups"] if g["key"][0] != "District not stated"),
                       key=lambda d: int(d.split()[-1]))
    dist = {}
    sum_check = {key: [0.0, 0.0] for key, _, _ in STACKS}
    for g in fg_by["district"]["groups"]:
        d = g["key"][0]
        for key, src, _ in STACKS:
            sum_check[key][0] += sum(g["stacks"][src]["hurt"])
            sum_check[key][1] += sum(g["stacks"][src]["ksi"])
        if d == "District not stated":
            continue
        dfx = {fid: [round(x, 3) for x in v["hurt"]] + [round(x, 4) for x in v["ksi"]]
               + [round(v["reached_hurt"] / reached_city[fid], 5) if reached_city[fid] else 0.0]
               for fid, v in sorted(g["fixes"].items())}
        # each count's order in the district: [fix, people hurt, KSI (the step's own), cumulative people hurt low,
        # high, KSI low, high, car share after]; every order ends where the citywide order's allocation does
        dst = {}
        for key, src, _ in STACKS:
            dst[key] = {m: [[r[0], round(r[1], 2), round(r[2], 3), round(r[3], 2), round(r[4], 2), round(r[5], 3),
                             round(r[6], 3), round(r[7], 1)] for r in rows_]
                        for m, rows_ in fg["orders"][src][d].items()}
            # an order holding the stack's own fixes ends on the stack's allocation in the district; one that picked
            # other alternatives can't, and fix-groups.py checks its districts add to its citywide figure instead
            h_ids = sorted(r[0] for r in fg["orders"][src]["SF"]["h"])
            for m, rows_ in fg["orders"][src][d].items():
                if sorted(r[0] for r in rows_) != h_ids:
                    continue
                if abs(sum(r[1] for r in rows_) - sum(g["stacks"][src]["hurt"])) > 0.01 or \
                        abs(sum(r[2] for r in rows_) - sum(g["stacks"][src]["ksi"])) > 0.001:
                    raise SystemExit("fix-explorer: %s's %s order in %s ends off its allocation" % (src, m, d))
        bd = {gid: {tuple(r["key"]): r for r in fg_by[gid]["by_district"].get(d, [])} for gid, _ in GROUPINGS}
        dgs = {}
        # family rows: the chart's families, then every other family in one row
        fam_rows = bd["family"]
        rows, used = [], set()
        for c in res["size_families"]["chart"]:
            if c["mode"] == "all other families":
                continue
            name = "%s | %s" % (c["mode"], c["violation"])
            kk = (c["mode"], c["violation"])
            if kk not in fam_rows:
                continue
            used.add(kk)
            label, sub, line = labels.family(name)
            rows.append(make_row_d(name, [fam_rows[kk]], label, sub, line, [name]))
        rest = [r for kk, r in sorted(fam_rows.items()) if kk not in used]
        if rest:
            label, sub, line = labels.family("all other families")
            rows.append(make_row_d("all other families", rest, label, sub, line, []))
        dgs["family"] = rows
        for gid, _ in GROUPINGS:
            if gid == "family":
                continue
            city_keys = [r["key"] for r in groupings[gid] if not r["key"].endswith(" | rest")]
            rows, used = [], set()
            for ck in city_keys:
                kk = tuple(ck[len(gid) + 3:].split(" | "))
                if kk not in bd[gid]:
                    continue
                used.add(kk)
                label, sub, line = labels.row(gid, list(kk))
                rows.append(make_row_d(ck, [bd[gid][kk]], label, sub, line,
                                       [prefixes[gid] + " | ".join(kk)] if gid in prefixes else []))
            rest = [r for kk, r in sorted(bd[gid].items()) if kk not in used]
            if rest:
                rows.append(make_row_d(gid + " | rest", rest, "All other %s" % ("people hurt" if fg_by[gid]["unit"] == "person" else "crashes"),
                                       "%d smaller groups" % len(rest), None, []))
            dgs[gid] = rows
        dist[d] = {"h": round(g["people_hurt"] / YEARS), "k": round(g["ksi"] / YEARS, 1), "fx": dfx, "st": dst, "groupings": dgs,
                   # calm routes inside the district: [bike, walk, mean, low, high, cost share] (outcomes.py comfort_fixes())
                   "calm": oc["calm_by_district"]["districts"].get(d, {})}
    # the districts, with crashes whose district isn't stated, add to the citywide stack ends
    for key, src, _ in STACKS:
        end = fm["stacks"][src]["steps"][-1]
        # new transit riders' injuries are on no crash, so in no district
        for st_ in fm["stacks"][src]["steps"]:
            ms_ = fixes[st_["id"]].get("mode_shift")
            if ms_:
                sum_check[key][0] -= ms_["transit_riders_added_a_year"]["mid"]["hurt"]
                sum_check[key][1] -= ms_["transit_riders_added_a_year"]["mid"]["ksi"]
        if abs(sum_check[key][0] - end["cumulative_hurt_avoided"]) > 0.05 or abs(sum_check[key][1] - end["cumulative_ksi_avoided"]) > 0.005:
            raise SystemExit("fix-explorer: %s's districts add to %.2f hurt and %.3f KSI, the city's stack to %s and %s"
                             % (key, sum_check[key][0], sum_check[key][1], end["cumulative_hurt_avoided"], end["cumulative_ksi_avoided"]))
    print("districts add to the citywide stacks: %s" % {k: [round(v[0], 2), round(v[1], 3)] for k, v in sum_check.items()}, file=sys.stderr)

    # fixes
    fx = {}
    for f in fm["fixes"]:
        reasons = f.get("not_computable_reasons") or []
        ranked_reason = None
        harm = f["avoided_basis"] == "families" and (f.get("hurt_avoided_per_year") or {}).get("mid", 0) < 0
        if harm:
            ranked_reason = "At the middle estimate it adds more people hurt than it avoids, so it is not ranked or stacked"
        elif not (f["computable"] and f["avoided_basis"] == "families" and f.get("cost_per_person_hurt_avoided")):
            ranked_reason = plain_reason(reasons[0]) if reasons else (
                "Reaches only groups that overlap the crash families, so it is not ranked" if f["avoided_basis"] else "Not counted")
        # fix-map.py's by_family: people avoided in each family on the same crashes as the total, so they add to it
        top = sorted(((g, v[0]) for g, v in (f.get("by_family") or {}).items()), key=lambda x: (-x[1], x[0]))
        fx[f["id"]] = {
            "name": display_name(f["id"], f["name"]), "full": feet(f["name"]), "lever": f["lever"], "area": f["scope"] == "area-wide",
            "sc": "a" if f["scope"] == "area-wide" else "c" if f.get("spot") == "corner" else "r",
            "merged": f.get("merged_into"),
            "fold": (f.get("folded") or {}).get("class"),
            "removed": f.get("removed"),
            "alt": None if not f.get("alt_cost") else {"label": f["alt_cost"]["label"], "cost": q3(f["alt_cost"])},
            "how": feet(f.get("how_it_works")), "grade": plain(feet(f.get("evidence_grade"))),
            "cost": q3(f.get("annual_cost")) if f.get("annual_cost") else None,
            "cph": q3(f.get("cost_per_person_hurt_avoided")), "cpk": q3(f.get("cost_per_ksi_avoided")),
            "ah": q3(f.get("hurt_avoided_per_year")) if f["avoided_basis"] == "families" else None,
            "ak": q3(f.get("ksi_avoided_per_year")) if f["avoided_basis"] == "families" else None,
            "sf": feet(f.get("sf_evidence")) if f["id"] in fm["sf_evidence"] else None,
            # a fix with both readings shown (fix-map.py SF_MIDDLE "local" and "outside"): local sets the rank
            "both": next(([e["local"], e["outside"], next((r["rank"] for r in fm["ranking"] if r["id"] == f["id"]), None), len(fm["ranking"])]
                          for e in fm["sf_evidence"].get(f["id"], []) if e.get("local") and e.get("outside")), None),
            # a tool SF builds in a weaker version (fix-map.py SF_VERSION): the study, which sets the rank, and SF's version
            "weaker": (lambda v: [v["best"], v["sf"], v["flag"]] if v else None)((fm.get("sf_version") or {}).get(f["id"])),
            "top": [["%s (%s)" % (labels.family(g)[0], labels.family(g)[1].lower()), round(v, 1)] for g, v in top[:3] if v > 0],
            "sources": [{"t": s["title"], "u": s["url"]} for s in f.get("sources") or [] if s.get("url", "").startswith("http")][:4],
            "why": ranked_reason,
            "lowconf": feet(((f.get("reach_confidence") or {}).get("why") or "").replace("Low confidence on reach: ", "")) or None
            if (f.get("reach_confidence") or {}).get("level") == "low" else None,
            "most": (f.get("reach_treated") or "").startswith("most it could reach"),
            "inplace": in_place_line(f["id"], status["fixes"].get(f["id"]), deployment_of(deploy.get(f["id"])),
                                     BUILT.get(f["id"]), f.get("in_place"),
                                     f["computable"] and ((f.get("reach_treated") or "").startswith("already") or (
                                         (status["fixes"].get(f["id"]) or {}).get("net") is False
                                         and not status["fixes"][f["id"]].get("net_none")))),
            "done": f.get("already_in_place") is not None,
            "plan": PLAN_COST.get(f["id"]),
            "phase": feet(f.get("phase_in")) or None,
            "pip": bool((f.get("annual_cost") or {}).get("put_in_place")),
            "nst": f.get("not_stackable"),
            "out": (f.get("annual_cost") or {}).get("outside_budget"),
            "pub": (f.get("annual_cost") or {}).get("published"),
            "info": {"now": plain(feet(f.get("sf_now"))) or None, "eff": lead_effect(f),
                     "who": plain(feet(who[f["id"]]["who"])) or None, "bodies": who[f["id"]]["bodies"],
                     "where": plain(feet(who[f["id"]]["where"])) or None,
                     "law": [{"t": x["title"], "u": x["url"]} for x in who[f["id"]]["sources"] if x.get("url", "").startswith("http")][:2]},
            "ms": None if not f.get("mode_shift") else {
                "cut": [round(100 * f["mode_shift"]["cut"][q], 2) for q in ("low", "mid", "high")],
                "car": round(f["mode_shift"]["car_share_after"]["mid"], 1),
                "trips": f["mode_shift"]["car_trips_removed_a_year"]["mid"],
                "tq": [f["mode_shift"]["car_trips_removed_a_year"][q] for q in ("low", "mid", "high")],
                "per": q3(f["mode_shift"]["cost_per_car_trip_removed"]) if f["mode_shift"]["cost_per_car_trip_removed"] else None,
                "measured": plain(f["mode_shift"]["measured"])},
            "msn": f.get("mode_shift_none"),
            "calm": None if f["id"] not in oc["calm"] else {
                "b": oc["calm"][f["id"]]["bike"], "w": oc["calm"][f["id"]]["walk"], "m": oc["calm"][f["id"]]["mean"],
                "rule": oc["calm"][f["id"]]["rule"], "l": oc["calm_range"][f["id"]]["low"], "h": oc["calm_range"][f["id"]]["high"],
                "k": oc["calm"][f["id"]].get("cost_share", 1), "curb": oc["calm"][f["id"]].get("curb")},
            "hl": None if f["id"] not in oc["health"] else {
                "d": oc["health"][f["id"]]["deaths_avoided"], "v": oc["health"][f["id"]]["value"]["mid"]},
            # the source filter and counts use lists that name the fix itself; general entries show on a smaller line
            "gl": sorted({x["list"] for x in guide["fixes"][f["id"]] if x["match"] == "specific"}, key=[k for k, _ in GUIDES].index),
            "glg": sorted({x["list"] for x in guide["fixes"][f["id"]] if x["match"] == "general"}
                          - {x["list"] for x in guide["fixes"][f["id"]] if x["match"] == "specific"}, key=[k for k, _ in GUIDES].index),
            "glr": any(x["match"] == "removed" for x in guide["fixes"][f["id"]]),
            "dep": deployment_of(deploy.get(f["id"])), "opp": opposition_of(oppose.get(f["id"])),
            "img": north_star_map("%d%% done: %s." % (round(100 * BUILT[f["id"]]["share"]), BUILT[f["id"]]["text"])) if f["id"] in BUILT else image_of(images.get(f["id"])),
        }
    # fixes/fix-steps.json: each parent card names the steps it needs and the parts and duplicates it includes
    for fid, kind in fm["counting"]["change_groups"].items():
        fx[fid]["kind"] = kind   # what it changes: a crash counts one fix of each kind
    for f in fm["fixes"]:
        fo = f.get("folded")
        if fo:
            for p in fo["parents"]:
                fx[p].setdefault("needs" if fo["class"] == "step" else "incl", []).append(fx[f["id"]]["name"])
    for v in fx.values():
        for k_ in ("needs", "incl"):
            if k_ in v:
                v[k_].sort()
    ranking = [r["id"] for r in fm["ranking"]]

    # about
    sf_by_what = {}
    for fid, evs in sorted(fm["sf_evidence"].items()):
        for e in evs:
            sf_by_what.setdefault(e["what"], {"what": e["what"], "low": e.get("low_it_sets"), "mid": e.get("middle_it_sets"),
                                              "fixes": []})["fixes"].append(display_name(fid, fixes[fid]["name"]))
    sf_rows = sorted(sf_by_what.values(), key=lambda x: x["what"])
    reason_counts = {}
    for n in fm["not_computable"]:
        t = plain_reason(n["reason"])
        reason_counts[t] = reason_counts.get(t, 0) + 1
    about = {
        "people_year": round(year_h), "ksi_year": round(year_k), "years": fm["inputs"]["years"],
        "fixes": len(fm["fixes"]), "computable": fm["summary"]["fixes_computable"], "ranked": len(ranking),
        "sf": sf_rows, "no_motor": [round(fm["no_motor"]["people_hurt"]), round(fm["no_motor"]["ksi"])],
        "swaps": [round(x, d) for x, d in zip(regroup.swapped(regroup_model, regroup_order, fm), (1, 0, 0))],
        "gaps": sorted(([k, v] for k, v in reason_counts.items()), key=lambda x: (-x[1], x[0]))[:6],
        "values": [{"t": s["title"], "u": s["url"]} for s in fm["inputs"]["value_sources"]],
        "read": sorted(set(fr["sources"].values()))[-1],
        "tech": TECH_NOTES + (["%s crashes have no row in the victims table, so the %s people they list as hurt are in no count here."
                               % (nv["crashes"], nv["number_injured"] + nv["number_killed"])]
                              if (nv := res["totals"].get("crashes_without_victim_rows")) and nv["crashes"] else []), "glossary": GLOSSARY,
    }
    tl = fm["traffic_lever"]
    about["car_today"] = tl["car_share_today"]
    about["calm_today"] = {k: round(v, 1) for k, v in oc["calm_today"].items()}
    # The all-scopes stack's people hurt across the 11 named districts, against the citywide figure: the districts leave out the
    # crashes with no district stated, and the citywide figure takes off new transit riders' injuries, on no crash
    src_b = dict((k_, s_) for k_, s_, _ in STACKS)["acr"]
    d_sum = sum(r[1] for d in districts for r in fg["orders"][src_b][d]["h"])
    d_none = sum(sum(g["stacks"][src_b]["hurt"]) for g in fg_by["district"]["groups"] if g["key"][0] == "District not stated")
    city_b = fm["stacks"][src_b]["steps"][-1]["cumulative_hurt_avoided"]
    transit = d_sum + d_none - city_b
    if not 0 <= transit < 0.05 * city_b:
        raise SystemExit("fix-explorer: The all-scopes stack's districts (%.1f) and District not stated (%.1f) don't reach its citywide %.1f"
                         % (d_sum, d_none, city_b))
    about["dist_sum"] = [round(d_sum), round(d_none), round(transit), round(city_b)]
    about["calm_today_x"] = [round(100 * cb["today"][m] / cb["trip_feet"][m], 3) for m in ("bike", "walk")]
    about["comfort_today"] = {k: round(v, 1) for k, v in oc["comfort_today"].items()}
    about["calm_steps"] = [[k, round(v["bike"], 1), round(v["walk"], 1)] for k, v in oc["calm_steps"]]
    about["calm_hump"] = oc["calm_hump_check"]
    about["calm_hard"] = oc["calm_if_hard_only"]["today"]
    about["calm_sep"] = oc["calm_separated"]
    about["calm_pandemic"] = oc["calm_speed_sources"]["speeds_placed"].get("blocks with only pandemic counts", 0)
    about["calm_range"] = {m: [round(x, 1) for x in v] for m, v in oc["calm_today_range"].items()}
    about["calm_cliff"] = oc["calm_speed_cliff"]["share_at_or_under"]
    about["calm_span"] = [y for y, _ in oc["calm_speed_span"]]
    about["calm_walk_sp"] = round(oc["calm_walk_with_speed"]["today"], 1)
    about["calm_pool"] = oc["calm_pool"]
    about["calm_trips"] = {m: oc["calm_trips"][m] for m in ("bike", "walk")}
    about["calm_speed"] = [oc["calm_speed_sources"]["speed_blocks_counted"], oc["calm_cutoff"]["blocks_with_speed"] - oc["calm_speed_sources"]["speed_blocks_counted"]]
    about["calm_effects"] = oc["calm_effects"]
    about["ltn_corridors"] = oc["ltn_corridors"]
    about["calm_not_sized"] = [[i, r] for i, r in sorted(oc["calm_not_sized"].items()) if i in fx]
    about["filter_tested"] = [oc["filter_tested"]["cell_blocks"], oc["filter_tested"]["with_a_count"]]
    about["calm_sources"] = [{"t": x["title"], "u": x["url"]} for x in oc["calm_sources"] if x["url"].startswith("http")]
    about["heat"] = {"rate": oc["health_inputs"]["death_rate_per_100k"], "vsl": oc["health_inputs"]["vsl"],
                     "sources": [{"t": x["title"], "u": x["url"]} for x in oc["health_sources"]]}
    about["traffic_sources"] = [{"t": x["what"], "u": x["url"]} for x in tl["sources"]]
    hier = fixes.get("street-hierarchy-through-network")
    about["hierarchy"] = [round(hier["hurt_avoided_per_year"]["mid"]), round(hier["ksi_avoided_per_year"]["mid"])] \
        if hier and not hier["computable"] and hier.get("hurt_avoided_per_year") else None
    about["extras"] = {"dep": bool(deploy), "opp": bool(oppose), "img": bool(images)}

    # stable slugs (lib/fix_slugs.py): each fix's address in the page, kept for good in data/fix-slugs.json
    named = [{"id": fid, "name": v["name"]} for fid, v in sorted(fx.items())]
    reg = fix_slugs.assign(named, fm.get("aliases") or {})
    bad = fix_slugs.problems(reg, fix_ids=list(fx))
    if bad:
        raise SystemExit("fix-explorer: fix slugs: %s" % "; ".join(bad[:3]))
    for n_ in named:
        fx[n_["id"]]["slug"] = n_["slug"]
    slugs = {}
    for sl in sorted(reg):
        end = fix_slugs.resolve(reg, sl)
        slugs[sl] = reg[end]["fix"] if end and reg[end].get("listed") else None

    # a stack a reader builds: fix-cells.json's crash cells (people hurt and KSI, checked there against fix-map.json's
    # stacks) and calm-blocks.json's per-block gains in units of QUANT of a mode's trip-feet, so the page can recount
    # any list of fixes in any order
    fc = load(os.path.join(profiles, "fix-cells.json"))
    if fc["years"] != YEARS or fc["districts"] != districts:
        raise SystemExit("fix-explorer: fix-cells.json is for other years or districts; rerun fix-cells.py")
    QUANT = 1e-9
    cbc = {"n": cb["blocks"], "tf": [cb["trip_feet"][m] for m in ("bike", "walk")],
           "today": [cb["today"][m] for m in ("bike", "walk")], "q": QUANT, "f": {}}
    for fid, v in sorted(cb["fixes"].items()):
        e = {}
        for m, k_ in (("bike", "b"), ("walk", "w")):
            prev, gaps, vals = -1, [], []
            for i, d in sorted(v[m]):
                gaps.append(i - prev)
                prev = i
                u = round(d / (cb["trip_feet"][m] * QUANT))
                vals.append(u if u or not d else (1 if d > 0 else -1))  # a gain stays a gain: the union reads the sign
            e[k_], e[k_ + "v"] = gaps, vals
        cbc["f"][fid] = e

    def calm_q(ids):
        """The page's calm union on the packed gains, as the page counts it: [biking, walking] percent."""
        out = []
        for j, k_ in enumerate(("b", "w")):
            best = {}
            for fid in ids:
                e = cbc["f"].get(fid)
                if not e:
                    continue
                i = -1
                for g, d in zip(e[k_], e[k_ + "v"]):
                    i += g
                    a = best.get(i)
                    best[i] = d if a is None else (max(a, d) if a > 0 or d > 0 else min(a, d))
            out.append(100 * cbc["today"][j] / cbc["tf"][j] + 100 * QUANT * sum(best.values()))
        return out
    for key, st_ in stacks.items():
        for m in ("h", "k", "c"):
            ids = [x["id"] for x in st_["steps"][m]]
            for n_ in range(1, len(ids) + 1):
                got, want = calm_q(ids[:n_]), st_["steps"][m][n_ - 1]["c"]
                if max(abs(got[0] - want[0]), abs(got[1] - want[1])) > 0.01:
                    raise SystemExit("fix-explorer: packed calm gains give %s for %s %s step %d; the stack has %s" % (got, key, m, n_, want))
    fix_slugs.save(reg)  # last, so a build that stops on a check leaves the registry as it was
    return {"stack_order": [k for k, _, _ in STACKS], "stacks": stacks, "groupings": groupings,
            "grouping_order": [[gid, label] for gid, label in GROUPINGS], "notes": NOTES, "refs": refs, "mix_max": mix_max,
            "fixes": fx, "ranking": ranking, "levers": LEVERS, "guides": [[k, t] for k, t in GUIDES], "about": about,
            "districts": districts, "dist": dist, "slugs": slugs, "nhoods": fc["nhoods"],
            "cells": {"cells": fc["cells"], "years": fc["years"], "fixes": fc["fixes"]}, "cb": cbc,
            "transit": transit_stress(districts, fc["nhoods"], fx),
            "conf": sorted([a, b] for a, b in fm["conflicts"])}


MUNI_MAP = os.path.join(ROOT, "site", "data", "muni-map.json")
MUNI_STOPS = os.path.join(ROOT, "data", "muni-ewt", "stops")
DISTRICT_FILE = os.path.join(ROOT, "site", "data", "supervisor-districts.json")
NHOOD_FILE = os.path.join(ROOT, "data", "extract", "neighborhoods", "analysis-neighborhoods.geojson")
TRANSIT_MONTHS = 3  # the newest months of excess wait averaged
CABLE_CARS = {"CA", "PH", "PM"}  # no bus lane, signal priority or frequency fix here runs on them


def transit_stress(districts, nhoods, fx):
    """Each place's transit stress, the best guess the page weights transit fixes by: the excess wait riders meet at
    the place's frequent Muni stops (data/muni-ewt/stops, ewt_stops.py: actual less scheduled wait, minutes, weighted
    by scheduled departures, over the newest TRANSIT_MONTHS months; cable cars left out), placed by the stop's
    position in muni-map.json, against the citywide figure. A transit fix (lever "transit and land use", counted
    through fewer car trips) cuts its crashes in a place by its citywide cut times that ratio, at most all of them
    [inference — mine]. Returns {"fixes": [ids], "months": [...], "city": minutes, "d": {district: [minutes, ratio,
    stops]}, "n": {neighborhood: ...}}."""
    xy = {s["stop"]: (s["lon"], s["lat"]) for s in json.load(open(MUNI_MAP, encoding="utf-8"))["stops"]}
    months = sorted(f for f in os.listdir(MUNI_STOPS) if f[:2] == "20" and f.endswith(".csv"))[-TRANSIT_MONTHS:]
    ew = collections.defaultdict(lambda: [0.0, 0.0])
    for mo in months:
        with open(os.path.join(MUNI_STOPS, mo), newline="", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                if r["route"] in CABLE_CARS or not r["ewt"] or not float(r["eb"]):
                    continue
                a = ew[r["stop"]]
                a[0] += float(r["eb"]) * float(r["ewt"])
                a[1] += float(r["eb"])

    def inside(x, y, ring):
        c = False
        for i in range(len(ring)):
            (x1, y1), (x2, y2) = ring[i][:2], ring[i - 1][:2]
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                c = not c
        return c

    def holds(polys, x, y):
        # polys: [[outer ring, hole, ...], ...]
        return any(inside(x, y, p[0]) and not any(inside(x, y, h) for h in p[1:]) for p in polys)

    sd = json.load(open(DISTRICT_FILE, encoding="utf-8"))
    d_poly = {"District %d" % d["district"]: d["coords"] for d in sd["districts"]}
    nh = json.load(open(NHOOD_FILE, encoding="utf-8"))
    n_poly = {f_["properties"]["nhood"]: (f_["geometry"]["coordinates"] if f_["geometry"]["type"] == "MultiPolygon"
                                          else [f_["geometry"]["coordinates"]]) for f_ in nh["features"]}
    if sorted(d_poly) != sorted(districts) or set(nhoods) - set(n_poly):
        raise SystemExit("fix-explorer: the district or neighborhood boundaries don't match the crash places")
    tot = [0.0, 0.0]
    by = {"d": collections.defaultdict(lambda: [0.0, 0.0, 0]), "n": collections.defaultdict(lambda: [0.0, 0.0, 0])}
    placed = 0
    for s in sorted(ew):
        if s not in xy:
            continue
        x, y = xy[s]
        a, b = ew[s]
        tot[0] += a
        tot[1] += b
        for kind, polys in (("d", d_poly), ("n", n_poly)):
            for name in sorted(polys):
                if holds(polys[name], x, y):
                    g = by[kind][name]
                    g[0] += a
                    g[1] += b
                    g[2] += 1
                    placed += kind == "d"
                    break
    if tot[1] == 0 or placed < 0.9 * len(ew):
        raise SystemExit("fix-explorer: transit stress placed %d of %d stops" % (placed, len(ew)))
    city = tot[0] / tot[1]
    out = {"months": [m[:-4] for m in months], "city": round(city, 2), "d": {}, "n": {}}
    for kind, names in (("d", districts), ("n", nhoods)):
        for name in names:
            a, b, k = by[kind].get(name, (0.0, 0.0, 0))
            # a place with no frequent stop keeps the citywide figure
            out[kind][name] = [round(a / b, 2), round(a / b / city, 2), k] if b else [None, 1.0, 0]
    out["fixes"] = sorted(i for i, f in fx.items() if f.get("lever") == "transit and land use" and f.get("ms"))
    return out


PAGE = r"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Effects of SF Crash Fixes</title>
<style>
:root { --ink:#15181c; --muted:#59626f; --line:#d9dde2; --soft:#f4f6f8; --teal:#2f7d76; --teal-soft:#d4e6e4; --brown:#9c5f3c; --gold:#efb118; --link:#b8322a; }
* { box-sizing: border-box; }
html, body { margin:0; height:100%; }
body { color:var(--ink); background:#fff; font: 14px/1.4 "Public Sans", ui-sans-serif, system-ui, -apple-system, sans-serif; }
a { color:var(--link); text-underline-offset:2px; }
header { height:56px; display:flex; align-items:center; gap:20px; padding:0 16px; border-bottom:1px solid var(--line); }
header h1 { font: 700 17px/1.2 Archivo, "Public Sans", sans-serif; margin:0; white-space:nowrap; }
nav { display:flex; gap:4px; }
nav button, .chips button { font:inherit; border:1px solid var(--line); background:#fff; color:var(--ink); border-radius:16px; padding:5px 12px; cursor:pointer; white-space:nowrap; }
nav button[aria-pressed=true], .chips button[aria-pressed=true] { background:var(--ink); border-color:var(--ink); color:#fff; }
main { display:grid; grid-template-columns: 230px minmax(0,1fr) 380px; height:calc(100vh - 56px); }
#left { border-right:1px solid var(--line); padding:14px; overflow:auto; }
#mid { padding:14px 18px; overflow:auto; }
#right { border-left:1px solid var(--line); padding:14px; overflow:auto; background:#fcfcfd; }
h2 { font: 700 15px/1.25 Archivo, "Public Sans", sans-serif; margin:0 0 6px; }
h3 { font: 600 13px/1.3 "Public Sans", sans-serif; margin:14px 0 6px; color:var(--muted); text-transform:none; }
.label { font-size:12px; color:var(--muted); margin:0 0 6px; }
.chips { display:flex; flex-direction:column; gap:6px; margin-bottom:16px; align-items:flex-start; }
.checks { display:flex; flex-direction:column; gap:4px; margin-bottom:16px; }
.checks label { display:flex; align-items:center; gap:6px; cursor:pointer; }
select { font:inherit; width:100%; padding:5px 8px; border:1px solid var(--line); border-radius:6px; background:#fff; color:var(--ink); margin:2px 0 8px; }
label.label { display:block; }
#groupNote p { color:var(--muted); font-size:12px; margin:0 0 6px; }
.note { color:var(--muted); font-size:12.5px; margin:6px 0 0; }
svg text { font-family: inherit; }
#loadNote:empty { display:none; } #loadNote { margin:0 0 8px; }
body.wait #mid .view, body.wait #right .view { opacity:.45; }
.view { display:none; } .view.on { display:block; }
.ctl { display:none; } .ctl.on { display:block; }
#stackHead { margin:0 0 8px; font-size:15px; line-height:1.45; min-height:4.35em; }   /* three lines on every count, so the chart keeps its place */
.steps .v small { display:block; color:var(--muted); font-weight:400; }
/* stack list */
.steps { list-style:none; margin:0; padding:0; }
.steps li { display:grid; grid-template-columns: 24px 1fr auto auto; gap:6px; padding:6px 4px; border-bottom:1px solid var(--line); cursor:pointer; align-items:baseline; }
.steps li .n { font-weight:700; color:var(--teal); }
.steps li .v { font-variant-numeric: tabular-nums; text-align:right; white-space:nowrap; }
.steps li .v.ns { color:var(--muted); font-size:12.5px; }
.steps li.sel { background:var(--teal-soft); }
.steps li.aside { cursor:default; color:var(--muted); font-size:12.5px; }
.steps li.cov { padding:2px 4px 4px; border-bottom:1px dashed var(--line); }
.steps li.cov > span:nth-child(2)::before { content:'\21B3\00a0'; }
.steps li .more { grid-column: 2 / 5; display:none; color:var(--muted); font-size:12.5px; }
.steps li.open .more { display:block; }
.tag.q { background:#eef0f3; color:#59626f; }
.tag { display:inline-block; font-size:11px; padding:0 6px; border-radius:8px; background:#fdf1d3; color:#6b4e00; margin-left:4px; white-space:nowrap; vertical-align:1px; }
/* group bars */
.gb { width:100%; border-collapse:collapse; }
.gb th { text-align:left; font-weight:600; font-size:12px; color:var(--muted); padding:0 6px 6px 0; }
.gb td { padding:3px 6px 3px 0; vertical-align:middle; }
.gb tr.row { cursor:pointer; }
.gb tr.row:hover td { background:var(--soft); }
.gb tr.sel td { background:var(--teal-soft); }
.gb .name { width:38%; } .gb .name small { display:block; color:var(--muted); font-size:11.5px; }
.bar { display:flex; align-items:center; gap:6px; }
.bar i { display:block; height:14px; border-radius:2px; background:var(--teal); min-width:1px; }
.bar.k i { background:var(--brown); }
.bar b { font-weight:500; font-variant-numeric:tabular-nums; font-size:12.5px; }
/* fix rows in panels */
.fx { border-bottom:1px solid var(--line); padding:7px 0; }
.fx summary { list-style:none; cursor:pointer; display:grid; grid-template-columns: 1fr auto; gap:8px; align-items:baseline; }
.fx summary::-webkit-details-marker { display:none; }
.fx .v { font-variant-numeric:tabular-nums; white-space:nowrap; font-weight:600; }
.fx.off summary { color:var(--muted); }
details.info { margin:4px 0 2px; font-size:12.5px; }
details.info > summary { cursor:pointer; color:var(--teal); list-style:revert; }
details.info dl { margin:4px 0 0; display:grid; grid-template-columns: 96px 1fr; gap:3px 8px; }
details.info dt { color:var(--muted); } details.info dd { margin:0; overflow-wrap:anywhere; }
.fx .fit { display:block; font-size:12.5px; line-height:1.35; color:var(--ink, #2b2f36); font-weight:400; margin-top:2px; }
.fx .fit i { font-style:normal; color:var(--muted); }
.fx.off .fit { color:var(--muted); }
.fx.off .v { font-weight:400; font-size:12px; }
.fx dl { margin:6px 0 2px; display:grid; grid-template-columns: 118px 1fr; gap:3px 8px; font-size:12.5px; }
.fx dt { color:var(--muted); } .fx dd { margin:0; }
.where { display:grid; grid-template-columns: 1fr 90px; gap:3px 8px; font-size:12.5px; align-items:center; }
.where .bar i { height:10px; background:var(--teal); }
.mix { display:grid; grid-template-columns: 1fr 190px; gap:6px 8px; font-size:12.5px; align-items:center; }
.mix .mrow { display:grid; grid-template-columns: 30px 100px 1fr; gap:4px; align-items:center; }
.mix .mrow small { color:var(--muted); font-size:11px; }
.mix .track.k i { background:var(--brown); }
.mix .track { position:relative; height:10px; }
.mix .track i { position:absolute; left:0; top:0; height:10px; background:var(--teal); }
.mix .track u { position:absolute; top:-3px; width:2px; height:16px; background:var(--ink); }
.mix .v { font-variant-numeric:tabular-nums; white-space:nowrap; }
.mix .v span { color:var(--muted); font-size:11px; }
/* ranking */
.rk { width:100%; border-collapse:collapse; }
.rk td { padding:3px 6px 3px 0; vertical-align:middle; }
.rk tr.row { cursor:pointer; } .rk tr.row:hover td { background:var(--soft); } .rk tr.sel td { background:var(--teal-soft); }
.rk .name { width:42%; font-size:13px; }
.rk .v { text-align:right; white-space:nowrap; font-variant-numeric:tabular-nums; width:86px; }
.rk svg { display:block; }
.rk tr.unsz td.v:nth-child(3) { color:var(--muted); font-size:12.5px; }
.rk tr.axis td.axt { font-size:11.5px; color:var(--muted); white-space:normal; line-height:1.2; }
.pv { color:#59626f; font-size:11px; margin-left:2px; } ul.opp { margin:4px 0 4px 16px; padding:0; } ul.opp li { margin:2px 0; }
figure.ph { margin:4px 0 8px; } figure.ph img { width:100%; max-height:240px; object-fit:cover; border-radius:4px; display:block; }
figure.ph img.map { max-height:none; object-fit:contain; border:1px solid #eceff2; }
figure.ph figcaption { font-size:11.5px; color:var(--muted); margin-top:2px; }
.big { font: 700 30px/1.1 Archivo, "Public Sans", sans-serif; color:var(--teal); margin:4px 0 2px; }
details.about summary { cursor:pointer; font-weight:600; }
details.about { font-size:12.5px; border-top:1px solid var(--line); padding-top:10px; margin-top:8px; }
details.about p, details.about li { margin:4px 0; }
details.about ul { padding-left:16px; margin:4px 0; }
.unr { color:var(--muted); font-size:12.5px; }
.unr .warn { color:var(--brown); }
table.bud { border-collapse:collapse; font-size:13px; margin-top:2px; max-width:100%; }
table.bud th { font-weight:600; color:var(--muted); font-size:12px; text-align:right; padding:2px 8px 4px 0; vertical-align:bottom; }
table.bud td { text-align:right; padding:3px 8px 3px 0; border-top:1px solid #eceff2; font-variant-numeric:tabular-nums; }
table.bud th:first-child, table.bud td:first-child { text-align:left; }
.unr li { margin:3px 0; }
#aboutPhone { display:none; }
.share { margin-left:auto; font:inherit; font-size:13px; border:1px solid var(--line); background:#fff; color:var(--ink); border-radius:16px; padding:4px 12px; cursor:pointer; white-space:nowrap; }
.tag.dep { background:#e4eefb; color:#24467f; }
.tag.ns { background:#fff; color:#59626f; border:1px solid var(--line); }
.legend { color:var(--muted); font-size:12px; margin:8px 0 0; line-height:1.7; }
.legend .tag { margin-left:0; }
td.dn { white-space:nowrap; } @media (max-width: 600px) { td.dn { font-size:12px; } }
.full { display:block; color:var(--muted); font-size:12.5px; margin:4px 0 2px; }
.steps li .more .full { margin:0 0 4px; }
.gb tr.rest td { border-top:1px solid var(--line); }
.gb tr.rest .name { color:var(--muted); font-style:italic; }
.gb tr.rest .bar i { opacity:.45; }
.gb tr.inl > td, .rk tr.inl > td { padding:6px 10px 12px; background:#fcfcfd; border-bottom:2px solid var(--teal-soft); }
.rk tr.axis td { vertical-align:bottom; padding-bottom:2px; }
.axt { font-size:11.5px; color:var(--muted); text-align:center; margin-bottom:1px; }
.rk td.v .axt { text-align:right; display:none; line-height:1.2; }
.bigsub { margin:0 0 6px; color:var(--muted); font-size:13px; }
.fx.sec dl { font-size:12px; }
.phoneOnly { display:none; }
.ed { display:flex; gap:2px; align-self:center; }
.ed button { font:inherit; font-size:12px; line-height:1; width:22px; height:22px; padding:0; border:1px solid var(--line); background:#fff; color:var(--muted); border-radius:4px; cursor:pointer; }
.ed button:hover { color:var(--ink); border-color:var(--muted); }
.ed button:disabled { opacity:.35; cursor:default; }
#stackEdit { display:flex; gap:6px; align-items:center; margin:2px 0 8px; }
#stackEdit select { margin:0; flex:1; min-width:0; }
#stackEdit button, .addbtn { font:inherit; font-size:13px; border:1px solid var(--line); background:#fff; color:var(--ink); border-radius:16px; padding:4px 12px; cursor:pointer; white-space:nowrap; }
.addbtn { margin:0 0 8px; } .inStack { color:var(--muted); font-size:12.5px; margin:0 0 8px; }
a.kb { display:inline-block; margin-top:4px; }
.mn { width:100%; border-collapse:collapse; font-size:13px; }
.mn td { padding:4px 6px 4px 0; vertical-align:top; border-bottom:1px solid #eceff2; }
.mn tr.row { cursor:pointer; } .mn tr.row:hover td { background:var(--soft); } .mn tr.sel td { background:var(--teal-soft); }
.mn tr.hd td { font-size:11.5px; color:var(--muted); vertical-align:bottom; border-bottom:1px solid var(--line); }
.mn tr.sec td { font: 700 13px/1.3 Archivo, "Public Sans", sans-serif; padding:12px 0 4px; border-bottom:1px solid var(--line); }
.mn tr.band td { font-size:12px; color:var(--muted); font-style:italic; padding:8px 0 2px; }
.mn .v { text-align:right; white-space:nowrap; font-variant-numeric:tabular-nums; }
.mn .nb { color:var(--muted); }
.mn .who, .mn .rt { font-size:12px; color:var(--muted); }
.mn tr.inl > td { padding:6px 10px 12px; background:#fcfcfd; border-bottom:2px solid var(--teal-soft); }
.tag.g { background:#eef0f3; color:#59626f; font-weight:400; font-family:"Public Sans", sans-serif; }
@media (max-width: 760px) {
  header { height:auto; flex-wrap:wrap; gap:8px; padding:10px 12px; }
  nav { overflow-x:auto; max-width:100%; }
  #stackHead { min-height:0; }
  main { display:block; height:auto; }
  #left, #mid, #right { border:0; overflow:visible; padding:10px 12px; }
  #left { padding-bottom:0; }
  .chips { flex-direction:row; flex-wrap:wrap; margin-bottom:6px; }
  .checks { flex-direction:row; flex-wrap:wrap; gap:12px; margin-bottom:6px; }
  .chips button { padding:4px 10px; }
  .phoneOnly { display:block !important; }
  #right { border-top:1px solid var(--line); }
  #left details.about { display:none; }
  #aboutPhone { display:block; padding:0 12px 20px; }
  .gb .name { width:44%; }
  .rk .name { width:auto; font-size:12.5px; }
  .wideOnly { display:none !important; }
  .rk .v { width:84px; font-size:12.5px; }
  .rk td.v .axt.phoneOnly { display:block !important; }
  .rk .v { width:auto; white-space:normal; padding-right:4px; } .rk td.dn { width:40px; white-space:normal; }
  body[data-view=groups] #right, body[data-view=rank] #right { display:none; }
  .mn .name { width:auto; }
  .ed { gap:4px; } .ed button { width:34px; height:34px; font-size:15px; }
  header h1 { order:1; } .share { order:2; padding:3px 10px; } nav { order:3; flex-basis:100%; }
}
</style>
</head>
<body>
<header>
  <h1>Effects of SF Crash Fixes</h1>
  <nav aria-label="Views">
    <button data-view="stack" aria-pressed="true">Combined Fixes</button>
    <button data-view="groups" aria-pressed="false">Crash Groups</button>
    <button data-view="rank" aria-pressed="false">Knowledge Base</button>
  </nav>
  <button id="share" class="share" title="Copy a link to this view, your stack included">Copy link</button>
</header>
<main>
  <section id="left">
    <label class="label" for="distSel">Where</label>
    <select id="distSel"></select>
    <p class="label" title="Where each fix is placed, not how much of it is built">Which fixes, by where they go</p>
    <div class="checks" id="scopeChecks"></div>
    <div class="ctl on" data-for="stack">
      <p class="label">Count</p>
      <div class="chips" id="measureChips"></div>
    </div>
    <div class="ctl" data-for="groups">
      <label class="label" for="groupSel">Group crashes by</label>
      <select id="groupSel"></select>
      <div id="groupNote"></div>
    </div>
    <div class="ctl" data-for="rank">
      <label class="label" for="bySel">Sort by</label>
      <select id="bySel"></select>
      <p class="label">Kind of fix</p>
      <div class="chips" id="leverChips"></div>
      <label class="label" for="srcSel">Source</label>
      <select id="srcSel"></select>
    </div>
    <details class="about" id="aboutBox"><summary>About the Data</summary><div class="aboutBody"></div></details>
  </section>
  <section id="mid">
    <p class="note" id="loadNote" role="status" aria-live="polite"></p>
    <div class="view on" data-for="stack">
      <p id="stackHead"></p>
      <h2 id="stackTitle"></h2>
      <div id="stackChart"></div>
      <p class="note" id="stackNote"></p>
      <h3>What a Yearly Budget Buys</h3>
      <table class="bud" id="budTable"></table>
      <p class="note" id="budNote"></p>
    </div>
    <div class="view" data-for="groups">
      <h2 id="groupTitle">Who Gets Hurt, a Year</h2>
      <table class="gb" id="groupTable"></table>
      <p class="note" id="groupFoot"></p>
    </div>
    <div class="view" data-for="rank">
      <h2 id="rankTitle">Knowledge Base</h2>
      <table class="mn" id="rankTable"></table>
      <p class="note"><span id="rankNote"></span>Each fix on its own, a year, at every place of its kind.</p>
      <div id="rankLegend"></div>
    </div>
  </section>
  <section id="right">
    <div class="view on" data-for="stack"><h2 id="stepTitle">Fixes in the Order Added</h2><p class="note" id="stepTop"></p><div id="stackEdit"></div><ol class="steps" id="stepList"></ol><div id="stepLegend"></div></div>
    <div class="view" data-for="groups"><div id="groupDetail"></div></div>
    <div class="view" data-for="rank"><div id="fixDetail"></div></div>
  </section>
</main>
<details class="about" id="aboutPhone"><summary>About the Data</summary><div class="aboutBody"></div></details>
<script id="data" type="application/json">__DATA__</script>
<script id="files" type="application/json">__FILES__</script>
<script>
const D = JSON.parse(document.getElementById('data').textContent);
// What the first view doesn't draw is in side files beside the page (fix-explorer.py split_data()), each fetched when a
// view needs it: render() asks for every file in needs() and draws once they're here. A single-file build carries
// them all inline in #files, so it opens with no network.
const CACHE = new Map(Object.entries(JSON.parse(document.getElementById('files').textContent))), PEND = new Map();
const got = u => CACHE.get(u);
function load(u) {
  if (CACHE.has(u)) return Promise.resolve(CACHE.get(u));
  if (!PEND.has(u)) PEND.set(u, fetch(u).then(r => { if (!r.ok) throw new Error(u + ': ' + r.status); return r.json(); })
    .then(v => { CACHE.set(u, v); PEND.delete(u); return v; }, e => { PEND.delete(u); throw e; }));
  return PEND.get(u);
}
const U = { fix: id => `fix/${SLUG(id)}.json`, cuts: id => `cuts/${SLUG(id)}.json`, calm: id => `calm/${SLUG(id)}.json`,
  place: p => `place/${D.pf[p]}.json`, group: g => `groups/${g}.json`, dgroup: (g, p) => `groups/${g}/${D.pf[p]}.json`, cells: 'cells.json' };
// the fixes with crash cuts (fix-cells.json) and with calm gains (calm-blocks.json)
const CUTSET = new Set(D.cells.ids), CALMSET = new Set(D.cb.ids);
let F = D.fixes, RANK = D.ranking;
// A place: a supervisor district or an analysis neighborhood, every view recounted on its crashes. A district reads
// fix-groups.py's allocation; a neighborhood recounts fix-cells.json's cells here. A fix's cost there is its citywide
// cost times the place's share of the people hurt in the crashes it reaches. A transit fix's cuts are scaled by the
// place's transit stress (D.transit, fix-explorer.py transit_stress()).
const isN = p => !!p && D.nhoods.includes(p);
const placeOk = p => !!p && (D.districts.includes(p) || isN(p));
const TFIX = new Set(D.transit.fixes);
// [minutes of excess wait, ratio to SF's, stops] in the place shown
const tStress = () => S.dist ? (D.transit[isN(S.dist) ? 'n' : 'd'][S.dist] || [null, 1, 0]) : [D.transit.city, 1, 0];
// a place's part of the citywide budgets: a tenth for a district, a neighborhood's share of SF's people hurt
const budScale = () => !S.dist ? 1 : isN(S.dist) ? DD.h * D.cells.years / D.cells.h : 0.1;
const tScale = id =>S.dist && TFIX.has(id) ? tStress()[1] : 1;
// the cell field and index a place matches: [2, district] or [3, neighborhood]; null for all of SF
const placeKey = () => !S.dist ? null : isN(S.dist) ? [3, D.nhoods.indexOf(S.dist)] : [2, D.districts.indexOf(S.dist)];
// DDfor: the place DD, PL and F are for; null while its file is on the way
let DD = null, SH = {}, PL = null, DDfor = '';
function applyDist() {
  MEMO.clear(); GMEMO.clear();
  if (!placeOk(S.dist)) { S.dist = ''; DD = null; SH = {}; PL = null; DDfor = ''; F = D.fixes; RANK = D.ranking; return; }
  const pack = got(U.place(S.dist));
  if (!pack) { DD = null; SH = {}; PL = null; DDfor = null; F = D.fixes; RANK = D.ranking; return; }   // render() fetches it
  PL = placeCells(pack); DDfor = S.dist;
  const q3 = (a, b, c) => ({ low: a, mid: b, high: c });
  if (isN(S.dist)) {
    const Y = D.cells.years;
    let h = 0, k = 0;
    for (const i of PL.idx) { const c = PL.cells[i]; h += c[0]; k += c[1]; }
    DD = { h: h / Y, k: k / Y, fx: {}, st: null, groupings: null, calm: {} };
  } else DD = pack.d;
  const dd = DD;
  F = {}; SH = {};
  for (const [i, f] of Object.entries(D.fixes)) {
    const v = dd.fx[i] && !TFIX.has(i) ? dd.fx[i] : cellFx(i);
    SH[i] = v ? v[6] : 0;
    if (!v || !f.cost) { F[i] = v ? Object.assign({}, f, { ah: q3(v[0], v[1], v[2]), ak: q3(v[3], v[4], v[5]) }) : f; continue; }
    const sh = v[6], cost = { low: f.cost.low * sh, mid: f.cost.mid * sh, high: f.cost.high * sh };
    const ah = q3(v[0], v[1], v[2]), ak = q3(v[3], v[4], v[5]);
    const per = (c, a) => a > 0 ? c / a : null;
    F[i] = Object.assign({}, f, { cost, ah, ak,
      cph: f.cph ? q3(per(cost.low, ah.high), per(cost.mid, ah.mid), per(cost.high, ah.low)) : null,
      cpk: f.cpk ? q3(per(cost.low, ak.high), per(cost.mid, ak.mid), per(cost.high, ak.low)) : null,
      out: f.out ? Object.assign({}, f.out, { low: f.out.low != null ? f.out.low * sh : null }) : null });
  }
  // calm routes inside a district: its own trip length, the fix's cost at the district's share of the blocks it changes
  for (const [i, v] of Object.entries(dd.calm || {})) {
    const f = F[i], c = D.fixes[i].calm;
    if (!f || !c) continue;
    F[i] = Object.assign({}, f, { calm: Object.assign({}, c, { b: v[0], w: v[1], m: v[2], l: v[3], h: v[4] }),
      ccost: D.fixes[i].cost && v[5] > 0 ? { low: D.fixes[i].cost.low * v[5], mid: D.fixes[i].cost.mid * v[5], high: D.fixes[i].cost.high * v[5] } : null });
  }
  RANK = D.ranking.filter(i => F[i].cph && F[i].cph.mid != null && F[i].ah.mid > 0)
    .sort((a, b) => F[a].cph.mid - F[b].cph.mid || F[b].ah.mid - F[a].ah.mid);
}
// a place's file as the page reads it: its cells at their index in fix-cells.json, and each fix's cuts on them
function placeCells(p) {
  if (p.read) return p.read;
  const cells = [], idx = [], cuts = {};
  let g = -1;
  for (const c of p.cells) { g += c[0]; cells[g] = c.slice(1); idx.push(g); }
  for (const [id, x] of Object.entries(p.cuts)) { let q = -1; cuts[id] = { c: x.c.map(d => idx[q += d]), v: x.i.map(j => x.v[j]), add: null }; }
  return (p.read = { cells, idx, cuts, all: p.all });
}
// a grouping's rows where the reader is: a district's own counts on the city's labels and fixes; a neighborhood's
// crash groups are the city's
const GMEMO = new Map();
function groupsOf(gid) {
  const cityRows = got(U.group(gid)).rows;
  if (!S.dist || isN(S.dist)) return cityRows;
  const key = gid + '|' + S.dist;
  if (GMEMO.has(key)) return GMEMO.get(key);
  const city = Object.fromEntries(cityRows.map(r => [r.key, r]));
  const rows = got(U.dgroup(gid, S.dist)).map(([key, h, k, fl, st]) => { const c = city[key] || { label: 'All other', sub: '', at: null, fixes: [] };
    return { key, label: c.label, sub: c.sub, at: c.at, h, k, where: null, mix: c.mix, st,
      fixes: fl.map(([id, h0, h1, h2, k0, k1, k2, s, r]) => ({ id, h: h1 == null ? null : [h0, h1, h2], k: [k0, k1, k2], s, r }))
        .concat(c.fixes.filter(x => x.why)) }; });
  GMEMO.set(key, rows);
  return rows;
}
// a fix alone in the place shown, from fix-cells.json: [hurt low, mid, high, KSI low, mid, high, the place's share of the
// people hurt in the crashes it reaches], as fix-groups.py writes by_district; null for a fix with no crash cuts
function cellFx(id) {
  const cu = cutsOf(id); if (!cu) return null;
  // the place's file holds the fix's cuts on the place's cells, and its people hurt over all of them (all)
  const cells = PL.cells, Y = D.cells.years, o = [0, 0, 0, 0, 0, 0], pk = placeKey(), t = tScale(id);
  let inD = 0; const all = PL.all[id];
  cu.c.forEach((ci, j) => { const c = cells[ci], h = c[0], k = c[1]; if (pk && c[pk[0]] !== pk[1]) return; inD += h;
    for (let q = 0; q < 3; q++) { const ak = k * Math.min(1, cu.v[j][2 * q] * t), ao = (h - k) * Math.min(1, cu.v[j][2 * q + 1] * t);
      o[q] += (ak + ao) / Y; o[3 + q] += ak / Y; } });
  return o.concat([all ? inD / all : 0]);
}
const distName = () => S.dist || 'SF';
const S = { custom:null, view:'stack', stack:'acr', measure:'c', by:'u', src:'all', dist:'', grouping:'family', group:null, lever:'all', fix:null, step:0 };
// the Kind of fix and Source filters: a fix on several lists shows under each
const onList = i => S.src === 'all' || (S.src === 'none' ? !F[i].gl.length : F[i].gl.includes(S.src));
const keep = i => !F[i].merged && !F[i].done && !F[i].removed && (S.lever === 'all' || F[i].lever === S.lever) && onList(i) && S.stack.includes(F[i].sc);
// Slugs (data/fix-slugs.json, lib/fix_slugs.py): a fix's address in links and in a shared stack. An old slug resolves
// to the fix that took it over.
const SLUG = id => (D.fixes[id] && D.fixes[id].slug) || id;
const BYSLUG = s => s in D.slugs ? D.slugs[s] : null;
const guess = () => S.dist ? ' <span class="tag g">Best guess</span>' : '';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthSpan = ms => { const f = m => MONTHS[+m.slice(5) - 1], a = ms[0], b = ms[ms.length - 1];
  return a === b ? `${f(a)} ${a.slice(0, 4)}` : `${f(a)}${a.slice(0, 4) === b.slice(0, 4) ? '' : ' ' + a.slice(0, 4)} to ${f(b)} ${b.slice(0, 4)}`; };

/* ---------- a stack the reader builds, recounted here as fix-cells.py checks it against fix-map.py's stacks ---------- */
const B62 = '0123456789abcdefghijklmnopqrstuvwxyz' + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const CUTS = {}, CALMB = {};
function cutsOf(id) {
  if (S.dist) return PL.cuts[id] || null;   // in a place, its cuts there from the place's file
  if (id in CUTS) return CUTS[id];
  if (!CUTSET.has(id)) return (CUTS[id] = null);
  const f = got(U.cuts(id));
  if (!f) throw new Error('cuts not loaded: ' + id);
  const w = f.w, k = f.k, idx = [];
  for (let i = 0; i < k.length; i += w) idx.push(w === 1 ? B62.indexOf(k[i]) : B62.indexOf(k[i]) * 62 + B62.indexOf(k[i + 1]));
  let cells = idx.map((_, i) => i);
  if (f.c) { cells = []; let p = -1; for (const g of f.c) { p += g; cells.push(p); } }
  const c = [], v = [];
  cells.forEach((ci, j) => { const t = f.v[idx[j]]; if (t.some(x => x)) { c.push(ci); v.push(t); } });
  return (CUTS[id] = { c, v, add: f.add });
}
function calmOf(id) {
  if (id in CALMB) return CALMB[id];
  if (!CALMSET.has(id)) return (CALMB[id] = null);
  const f = got(U.calm(id));
  if (!f) throw new Error('calm gains not loaded: ' + id);
  return (CALMB[id] = ['b', 'w'].map(k => { let i = -1; return f[k].map((g, j) => { i += g; return [i, f[k + 'v'][j]]; }); }));
}
const CONF = new Set(D.conf.flatMap(([a, b]) => [a + '|' + b, b + '|' + a]));
const NOT_SIZED = new Set(D.about.calm_not_sized.map(x => x[0]));
// a fix a reader can stack: priced, counted on crashes or on calm routes, and not already in place or folded into another
const canStack = i => { const f = D.fixes[i]; return !!(f && f.cost && !f.merged && !f.removed && !f.done && !f.nst && !(f.ah && f.ah.mid < 0)
  && (CUTSET.has(i) || CALMSET.has(i))); };
const MEMO = new Map();
// one kind of fix on every cell: the fix that counts there, what it spares, the share of people it leaves [low, mid,
// high][KSI, others], and the rises the low keeps from the kind's other fixes
const oneKind = n => { const one = () => new Float64Array(n).fill(1);
  return { id: new Array(n), s: new Float64Array(n), l: new Float64Array(n), keep: [0, 1, 2].map(() => [one(), one()]), rise: [one(), one()] }; };
// withCalm: count calm routes too, which only the Calm routes count draws (and only it fetches their files)
function customSteps(ids, withCalm) {
  const key = ids.join(',') + '|' + S.dist + '|' + (withCalm ? 1 : 0);
  if (MEMO.has(key)) return MEMO.get(key);
  const cells = S.dist ? PL.cells : got(U.cells), n = D.cells.n, Y = D.cells.years;
  const pk = placeKey(), dd = S.dist ? DD : null;
  const totH = dd ? dd.h : cells.reduce((a, c) => a + c[0], 0) / Y, totK = dd ? dd.k : cells.reduce((a, c) => a + c[1], 0) / Y;
  const left = [0, 1, 2].map(() => [new Float64Array(n).fill(1), new Float64Array(n).fill(1)]), kinds = {};
  const cum = [[0, 0], [0, 0], [0, 0]], best = [new Map(), new Map()], csum = [0, 0];
  const base = [0, 1].map(j => 100 * D.cb.today[j] / D.cb.tf[j]), calmNow = () => [0, 1].map(j => base[j] + 100 * D.cb.q * csum[j]);
  let cost = 0, car = D.about.car_today;
  const steps = ids.map(id => {
    const f = D.fixes[id], cu = cutsOf(id), g = [[0, 0], [0, 0], [0, 0]], t = tScale(id);
    if (cu) {
      // on each cell, the fix of this kind that spares the most people at the middle estimate counts alone. The low
      // also keeps every rise in people hurt that the others' studies found (one_per_kind.py)
      const G = kinds[f.kind] = kinds[f.kind] || oneKind(n), rest = Object.values(kinds).filter(x => x !== G), c = [0, 0, 0, 0, 0, 0];
      for (let j = 0; j < cu.c.length; j++) {
        const ci = cu.c[j], cell = cells[ci];
        if (pk && cell[pk[0]] !== pk[1]) continue;
        for (let i = 0; i < 6; i++) c[i] = Math.min(1, cu.v[j][i] * t);
        const K = cell[1], O = cell[0] - cell[1], s = K * c[2] + O * c[3], l = K * c[0] + O * c[1], was = G.id[ci];
        const wins = !was || s > G.s[ci] || (s === G.s[ci] && (l < G.l[ci] || (l === G.l[ci] && id < was)));
        for (let e = 0; e < 2; e++) G.rise[e][ci] *= Math.max(1, wins ? G.keep[0][e][ci] : 1 - c[e]);
        if (wins) { G.id[ci] = id; G.s[ci] = s; G.l[ci] = l; }
        for (let q = 0; q < 3; q++) {
          if (q && !wins) break;
          const now = [0, 1].map(e => { if (wins) G.keep[q][e][ci] = 1 - c[2 * q + e];
            let x = G.keep[q][e][ci] * (q ? 1 : G.rise[e][ci]);
            for (const r of rest) x *= r.keep[q][e][ci] * (q ? 1 : r.rise[e][ci]);
            return x; });
          const [lk, lo] = left[q], dk = K * (lk[ci] - now[0]);
          g[q][1] += dk; g[q][0] += dk + O * (lo[ci] - now[1]);
          lk[ci] = now[0]; lo[ci] = now[1];
        }
      }
    }
    if (cu) for (let q = 0; q < 3; q++) {
      g[q][0] /= Y; g[q][1] /= Y;
      if (!dd) { g[q][0] -= cu.add[q][0]; g[q][1] -= cu.add[q][1]; }   // new transit riders' injuries, on no crash
      cum[q][0] += g[q][0]; cum[q][1] += g[q][1];
    }
    const add = f.cost.mid * (dd ? SH[id] || 0 : 1);
    cost += add;
    if (f.ms) car *= 1 - f.ms.cut[1] / 100;
    const s = { id, add, cost: Math.max(cost, 1), dh: g[1][0], dk: g[1][1], car: Math.round(car * 10) / 10,
      // a place with no one killed or seriously hurt in the years counted has nothing to avoid (Seacliff)
      h: [0, 1, 2].map(q => totH ? cum[q][0] / totH : 0), k: [0, 1, 2].map(q => totK ? cum[q][1] / totK : 0),
      end: { h: cum.map(x => x[0]), k: cum.map(x => x[1]) } };
    if (!withCalm) return s;
    const before = calmNow(), ca = calmOf(id);
    if (ca) [0, 1].forEach(j => { const m = best[j]; for (const [i, d] of ca[j]) { const a = m.get(i);
      const v = a === undefined ? d : (a > 0 || d > 0 ? Math.max(a, d) : Math.min(a, d)); csum[j] += v - (a || 0); m.set(i, v); } });
    const after = calmNow();
    return Object.assign(s, { c: after, dc: [after[0] - before[0], after[1] - before[1]], cn: NOT_SIZED.has(id) ? 1 : 0 });
  });
  if (MEMO.size > 40) MEMO.clear();
  MEMO.set(key, steps);
  return steps;
}
// the stack being shown: the reader's own, or the cheapest-first one for the boxes ticked
const stepsOf = key => S.custom && key === S.stack ? customSteps(S.custom, S.measure === 'c') : baseSteps(key);
const calmSteps = () => S.custom ? customSteps(S.custom, true) : D.stacks[S.stack].steps.c;
// every stack the axes must hold, so they don't move when a chip is tapped
const allSteps = m => D.stack_order.map(k => m === 'c' ? D.stacks[k].steps.c : baseSteps(k)).concat(S.custom ? [customSteps(S.custom, m === 'c')] : []);
const editable = () => (S.custom ? S.custom : stepsOf(S.stack).map(s => s.id)).slice();
function setCustom(ids) { S.custom = ids; OPEN = -1; if (S.step >= ids.length) S.step = ids.length - 1; render(); }
function addFix(id) { const ids = editable().filter(x => !CONF.has(x + '|' + id) && x !== id); ids.push(id); setCustom(ids); }
function baseSteps(key) {
  const city = D.stacks[key].steps[S.measure];
  if (!S.dist || S.measure === 'c') return city;
  // in a place, the stack's fixes recounted on its crashes, each at its cost there. A district keeps its own order
  // for the count (fix-groups.py); a neighborhood takes the city's fixes cheapest per person avoided there first.
  // Calm routes are citywide, so their order and figures are the city's
  const byId = Object.fromEntries(city.map(s => [s.id, s]));
  let ids;
  if (DD.st) ids = DD.st[key][S.measure].map(r => r[0]);
  else {
    const per = i => { const c = S.measure === 'k' ? F[i].cpk : F[i].cph; return c && c.mid != null ? c.mid : Infinity; };
    ids = city.map(s => s.id).map((id, j) => [per(id), j, id]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
  }
  return customSteps(ids, false).map(s => Object.assign({}, byId[s.id], s));
}
// the stack's end on people hurt or KSI: [low, mid, high] people a year, and what it loses without the rotating cameras,
// whose effect is one study's
const CAM = 'rotating-mobile-camera-coverage';
function stackEnd(m) {
  const built = !S.custom && !S.dist && D.stacks[S.stack];
  if (built) return { n: built.end[m], cam: built.cam[m] || 0 };
  const steps = stepsOf(S.stack), ids = steps.map(s => s.id), n = steps[steps.length - 1].end[m];
  if (!ids.includes(CAM)) return { n, cam: 0 };
  const w = ids.length > 1 ? customSteps(ids.filter(i => i !== CAM), false) : null;
  return { n, cam: n[1] - (w ? w[w.length - 1].end[m][1] : 0) };
}
const count = v => Math.abs(v) >= 100 ? Math.round(v).toLocaleString('en-US') : num(v);   // a headline's own figure, unrounded
// the two vehicle rules, which only the state or the federal government can make for all new cars
const CAR_RULES = { 'isa-new-vehicles-mandate': 'speed assistance', 'aeb-fleet-and-mandate': 'automatic braking' };
function carRules(m) {
  const here = stepsOf(S.stack).filter(s => CAR_RULES[s.id]);
  const v = !S.custom && !S.dist ? D.stacks[S.stack].cars[m] : here.reduce((a, s) => a + (m === 'h' ? s.dh : s.dk), 0);
  if (!here.length || v < 0.05) return '';
  return ` About ${count(v)} come from ${here.map(s => CAR_RULES[s.id]).join(' and ')}, which SF can't require on all new cars${here.some(s => s.id === 'aeb-fleet-and-mandate') ? ' (a federal braking rule starts in 2029)' : ''}.`;
}
const people = m => m === 'h' ? (S.dist ? DD.h : D.about.people_year) : (S.dist ? DD.k : D.about.ksi_year);
const tally = v => `${count(Math.abs(v))} ${v < 0 ? 'more' : 'fewer'}`;
function headline(m) {
  const { n: [lo, mid, hi], cam } = stackEnd(m), who = m === 'h' ? 'hurt' : 'killed or seriously hurt';
  const range = lo < 0 && hi > 0 ? `${tally(lo)} to ${tally(hi)}` : hi <= 0 ? `${count(-hi)} to ${tally(lo)}` : `${count(lo)} to ${count(hi)}`;
  return `<b>About ${count(Math.abs(mid))} ${mid < 0 ? 'more' : 'fewer'} people ${who} a year</b>, out of ${count(people(m))} (range ${range}).` + carRules(m)
    + (cam >= 0.05 ? ` Without rotating speed cameras (one study, in Canberra), it's about ${mid < cam ? tally(mid - cam) : count(mid - cam)}.` : '');
}
// what the shaded band holds, what it leaves out, and how far below zero it would go
function bandNote(m, steps) {
  const lo = Math.min(...steps.map(s => s[m][0])), end = stackEnd(m).n[0], last = steps[steps.length - 1][m][0];
  const g = m === 'h' && !S.custom && !S.dist && D.stacks[S.stack].regroup;
  return ` Shaded band: every study at its low, up to every study at its high.${-lo * people(m) >= 0.05 ? ` It's cut off at zero, but the low goes to ${count(lo === last ? -end : -lo * people(m))} more ${m === 'h' ? 'people hurt' : 'killed or seriously hurt'}.` : ''}`
    + ` It doesn't cover which fixes we count as the same kind${g ? `: other groupings give about ${count(g[0])} to ${count(g[1])}` : ''}.`;
}
const sgn = v => (v < 0 ? '−' : '+') + num(Math.abs(v));
const signed = v => v < 0 ? num(-v) + ' more' : num(v);   // people avoided; a rise says more, never a minus sign
const fewer = (v, what) => [num(Math.abs(v)), `${v < 0 ? 'more' : 'fewer'} ${what}`];   // a big figure and the words under it
const more = (v, unit) => v < 0 ? `${num(-v)} more${unit}` : `${num(v)} fewer${unit}`;
const untag = s => String(s == null ? '' : s).replace(/\s*\[(?:[^\]]*(?:—|verify|inference|queried|read|unretrieved|settled|cite pending))[^\]]*\]/g, '').replace(/,\s*\)/g, ')');
const esc = s => untag(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const phone = () => window.innerWidth <= 760;
function sig(x, n=2) { if (x === 0) return '0'; const a = Math.abs(x); const e = Math.floor(Math.log10(a)) - n + 1; const v = Math.round(x / Math.pow(10, e)) * Math.pow(10, e); return e < 0 ? v.toFixed(-e) : String(Math.round(v)); }
function num(x) { if (x == null) return ''; const a = Math.abs(x); if (a >= 100) return Number(sig(x)).toLocaleString('en-US'); if (a >= 10) return sig(x); if (a >= 1) return Number(sig(x)).toFixed(a < 10 && Number(sig(x)) % 1 ? 1 : 0); return Number(sig(x)).toString(); }
function money2(x) { return x == null ? '' : '$' + (x >= 10 ? Math.round(x).toLocaleString('en-US') : x.toFixed(2)); }
function money(x) { if (x == null) return ''; if (x === 0) return '$0'; const a = Math.abs(Number(sig(x)));
  if (a >= 1e9) return '$' + sig(x / 1e9) + 'B'; if (a >= 1e6) return '$' + sig(x / 1e6) + 'M'; if (a >= 1e3) return '$' + Number(sig(x)).toLocaleString('en-US'); return '$' + (a >= 1 ? Math.round(x) : sig(x)); }
function pct(x) { return (x == null) ? '' : (Math.round(x * 1000) / 10 >= 10 || Math.abs(x) < 0.001 ? Math.round(x * 100) : (Math.round(x * 1000) / 10)) + '%'; }
function effText(e) { if (!e) return ''; if (e.pm) return `${pct(e.hm)} fewer people hurt and ${pct(e.m)} fewer killed or seriously hurt, from the power model on a ${e.pm}`; const f = v => v >= 0 ? pct(v) + ' fewer' : pct(-v) + ' more';
  if (e.sm != null) return effText({l: e.sl, m: e.sm, h: e.sh}) + ' people hurt, from SF\'s own check; ' + effText({l: e.l, m: e.m, h: e.h}) + ' killed or seriously hurt, from the study';
  const lo = e.l, hi = e.h; if (pct(lo) === pct(hi)) return f(e.m) + (e.ksi_only ? ', killed or seriously hurt only' : ''); if (hi < 0) return f(e.m) + ` (${pct(-hi)} to ${pct(-lo)} more)` + (e.ksi_only ? ', killed or seriously hurt only' : ''); return f(e.m) + ' (' + (lo < 0 ? pct(-lo) + ' more' : pct(lo)) + ' to ' + (hi < 0 ? pct(-hi) + ' more' : pct(hi) + ' fewer') + ')' + (e.ksi_only ? ', killed or seriously hurt only' : ''); }
// a range of people avoided. A low end below zero adds people, and one wholly below zero says "more" once: a caller whose
// own words say "fewer" passes nothing and gets the direction here
const span = q => { const lo = num(q.low), hi = num(q.high); if (lo === hi) return num(Math.abs(q.mid != null ? q.mid : q.low)) + ((q.mid != null ? q.mid : q.low) < 0 ? ' more' : '');
  return q.high < 0 ? `${num(-q.high)} to ${num(-q.low)} more` : q.low < 0 ? (hi === '0' ? `0 to ${num(-q.low)} more` : `between ${num(-q.low)} more and ${hi} fewer`) : `${lo} to ${hi}`; };
const rg = (q, money_) => { if (!money_) return num(q.low) === num(q.high) ? '' : ` (${span(q)})`;
  if (q.high == null) return q.low == null ? '' : ` (${money(q.low)} or more)`;
  return money(q.low) === money(q.high) ? '' : ` (${money(q.low)} to ${money(q.high)})`; };

/* ---------- tags: where the fix goes, and at most one caveat on its reach ---------- */
// The all-scopes stack's fixes under the chosen count, which picks its own fix from each set of alternatives
const STACKED = { has: id => D.stacks.acr.steps[S.measure].some(s => s.id === id) };
// a fix the all-scopes stack leaves out because it's a version of one of The all-scopes stack's steps: that step
const coverOf = id => { const c = D.stacks.acr.covered[S.measure]; return Object.keys(c).find(k => c[k].includes(id)); };
// a fix's own effect on the chosen count, alone at every place of its kind, short for a list row
function alone(i, m) {
  if (m === 'c') { const c = D.fixes[i].calm; return c && c.m > 0 ? `+${num(c.m)} points` : 'No change'; }
  const a = m === 'k' ? F[i].ak : F[i].ah;
  return a ? more(a.mid, m === 'k' ? '' : ' hurt') : 'Not counted';
}
const tags = () => '';   // no chips in any list (Bryan, 2026-12-03); what they said is in the row's detail
const legend = () => '';
const fullName = id => '';  // the record's long name lists its study cities, which About and Sources carry

function chips(el, items, key, after) {
  const box = document.getElementById(el);
  box.innerHTML = items.map(([v, t]) => `<button data-v="${esc(v)}" aria-pressed="${S[key] === v}">${esc(t)}</button>`).join('');
  box.onclick = e => { const b = e.target.closest('button'); if (!b) return; S[key] = b.dataset.v;
    [...box.children].forEach(c => c.setAttribute('aria-pressed', c.dataset.v === S[key])); after(); };
}

/* ---------- view 1: stacked curve ---------- */
function drawStack() {
  if (!ready()) return render();
  if (S.measure === 'c') return drawCalm();
  document.getElementById('stackNote').textContent = `${S.custom ? 'Your stack, in your order.' : `Fixes are added cheapest per ${S.measure === 'h' ? 'person hurt' : 'person killed or seriously hurt'} avoided first.`}${S.measure === 'k' && !S.custom ? ' Where fixes are alternatives, a stronger one replaces a cheaper one where it reaches more.' : ''} Where two change the same thing, like speed, only the stronger one counts on each crash.` + bandNote(S.measure, stepsOf(S.stack));
  const m = S.measure, steps = stepsOf(S.stack);
  if (S.step >= steps.length) S.step = 0;
  const last = steps[steps.length - 1];
  document.getElementById('stackHead').innerHTML = headline(m);
  document.getElementById('stackTitle').innerHTML = esc(m === 'h' ? `Share of ${distName()} People Hurt Avoided a Year` : `Share of ${distName()} People Killed or Seriously Hurt Avoided a Year`) + guess();
  const box = document.getElementById('stackChart');
  const W = Math.max(300, box.clientWidth || 600), ph = W < 520;
  const H = ph ? 300 : Math.min(470, Math.max(320, window.innerHeight - 56 - 150));
  const ml = 44, mr = ph ? 74 : 84, mt = 12, mb = 40;
  const iw = W - ml - mr, ih = H - mt - mb;
  // the cost axis starts at the cheapest priced step; laws with no city cost sit on its left edge
  let first = 1e9; for (const ss of allSteps(m)) for (const s of ss) if (s.cost > 1) first = Math.min(first, s.cost);
  const lx0 = Math.floor(Math.log10(first)), x0 = Math.pow(10, lx0);
  const X = v => ml + (Math.log10(Math.max(v, x0)) - lx0) / (9 - lx0) * iw;
  // the axis starts at 0: a fix's low end can be no effect, and the band is clipped there. One scale for every
  // choice, so the axis never moves when a chip is tapped
  let yhi = 0.4;
  for (const ss of allSteps(m)) for (const s of ss) yhi = Math.max(yhi, s.h[2], s.k[2]);
  yhi = Math.ceil(yhi * 10) / 10;
  const Y = v => mt + (yhi - Math.max(0, v)) / yhi * ih;
  let g = '';
  for (let v = 0; v <= yhi + 1e-9; v += 0.1) { const y = Y(v); g += `<line x1="${ml}" x2="${ml + iw}" y1="${y}" y2="${y}" stroke="${v < 1e-9 ? '#9aa3ad' : '#eceff2'}"/><text x="${ml - 6}" y="${y + 4}" text-anchor="end" font-size="11" fill="#59626f">${Math.round(v * 100)}%</text>`; }
  [[1e4,'$10,000'],[1e5,'$100,000'],[1e6,'$1M'],[1e7,'$10M'],[1e8,'$100M'],[1e9,'$1B']].filter(([v]) => v >= x0).forEach(([v, t], i, arr) => { if (ph && arr.length > 4 && i % 2) return; const x = X(v); g += `<line x1="${x}" x2="${x}" y1="${mt}" y2="${mt + ih}" stroke="#eceff2"/><text x="${x}" y="${mt + ih + 16}" text-anchor="middle" font-size="11" fill="#59626f">${t}</text>`; });
  g += `<text x="${ml + iw / 2}" y="${H - 4}" text-anchor="middle" font-size="12" fill="#15181c">Cost a year, all fixes so far (log scale)</text>`;
  const up = [], dn = [], px = X(x0);
  up.push(`M${px},${Y(0)}`);
  steps.forEach((s, i) => { const x = X(s.cost); up.push(`L${x},${Y(i ? steps[i-1][m][2] : 0)}`, `L${x},${Y(s[m][2])}`); });
  up.push(`L${ml + iw},${Y(last[m][2])}`, `L${ml + iw},${Y(last[m][0])}`);
  for (let i = steps.length - 1; i >= 0; i--) { const x = X(steps[i].cost); dn.push(`L${x},${Y(steps[i][m][0])}`, `L${x},${Y(i ? steps[i-1][m][0] : 0)}`); }
  dn.push(`L${px},${Y(0)}Z`);
  g += `<path d="${up.join('') + dn.join('')}" fill="#d4e6e4" opacity="0.9"/>`;
  let line = `M${px},${Y(0)}`;
  steps.forEach((s, i) => { const x = X(s.cost); line += `L${x},${Y(i ? steps[i-1][m][1] : 0)}L${x},${Y(s[m][1])}`; });
  line += `L${ml + iw},${Y(last[m][1])}`;
  g += `<path d="${line}" fill="none" stroke="#2f7d76" stroke-width="2.2"/>`;
  // a marker carries its number only where it has room: the selected step first, then in order, none closer than ROOM px
  const P = steps.map((s, i) => ({ i, x: X(s.cost), y: Y(s[m][1]) })), ROOM = 19, lab = [];
  const fits = p => lab.every(q => Math.hypot(p.x - q.x, p.y - q.y) >= ROOM);
  lab.push(P[S.step]); P.forEach(p => { if (p.i !== S.step && fits(p)) lab.push(p); });
  const on = new Set(lab.map(p => p.i));
  P.forEach(p => { if (!on.has(p.i)) g += `<circle cx="${p.x}" cy="${p.y}" r="3" fill="#2f7d76"/>`; });
  lab.slice(1).concat([lab[0]]).forEach(p => { const sel = p.i === S.step;
    g += `<circle cx="${p.x}" cy="${p.y}" r="${sel ? 9 : 7.5}" fill="${sel ? '#15181c' : '#fff'}" stroke="${sel ? '#15181c' : '#2f7d76'}" stroke-width="1.6"/><text x="${p.x}" y="${p.y + 3.6}" text-anchor="middle" font-size="${p.i >= 9 ? 8.5 : 10}" font-weight="700" fill="${sel ? '#fff' : '#2f7d76'}">${p.i + 1}</text>`; });
  const ey = Y(last[m][1]);
  const cnt = stackEnd(m).n[1];
  // a stack can end on a small rise where an area fix's displaced traffic is all a place's crashes see (fix-map.py's
  // boundary-street term): said as more, never as a negative share
  g += `<text x="${ml + iw + 6}" y="${ey - 2}" font-size="${ph ? 15 : 18}" font-weight="700" fill="#2f7d76">${count(Math.abs(cnt))}</text><text x="${ml + iw + 6}" y="${ey + 13}" font-size="10.5" fill="#59626f">${cnt < 0 ? 'more' : `fewer, ${pct(last[m][1])}`}</text>`;
  if (cnt < 0 && DD) { const ppl = Math.round((m === 'h' ? DD.h : DD.k) * D.cells.years), yrs = D.about.years[1] - D.about.years[0] + 1;
    document.getElementById('stackNote').textContent = `${num(-cnt)} more ${m === 'h' ? 'people hurt' : 'killed or seriously hurt'} a year (${ppl} ${ppl === 1 ? 'person' : 'people'} in ${yrs} years here), from traffic an area fix moves onto its boundary streets. ` + document.getElementById('stackNote').textContent; }
  // the band's top edge says what it is: the package with every study at its high
  const hy = Math.max(mt + 11, Y(last[m][2]) - 5);
  if (Y(last[m][2]) < ey - 24) g += `<text x="${ml + iw - 4}" y="${hy}" text-anchor="end" font-size="11" fill="#59626f">Every study at its high: ${pct(last[m][2])}</text>`;
  g += `<rect class="hit" x="${ml}" y="${mt}" width="${iw}" height="${ih}" fill="transparent" style="cursor:pointer"/>`;
  box.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Share avoided against cost a year">${g}</svg>`;
  box.querySelector('.hit').onclick = e => { const r = box.querySelector('svg').getBoundingClientRect(), best = tapped(P, lab, e.clientX - r.left, e.clientY - r.top);
    S.step = best; OPEN = best; drawStack(); drawSteps(true); writeHash();
    if (phone()) document.querySelector('#stepList .sel').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
}
// Calm routes: the share of trip length on calm streets after each step, biking and walking, citywide. outcomes.py's
// calm-blocks.json unions the fixes block by block (fix-explorer.py CalmUnion), so a block two fixes calm counts once
const CALM_C = { bike: '#4269d0', walk: '#efb118' }, CALM_T = { bike: '#4269d0', walk: '#8a6100' };
const calmPts = x => x < 0.005 ? '0' : x < 0.1 ? x.toFixed(2) : x < 10 ? x.toFixed(1) : String(Math.round(x));
function drawCalm() {
  const steps = calmSteps(), t0 = D.about.calm_today_x;
  if (S.step >= steps.length) S.step = 0;
  document.getElementById('stackHead').innerHTML = `<b>Today ${D.about.comfort_today.bike}% of biking and ${D.about.comfort_today.walk}% of walking trip length is on calm streets.</b> That's every trip SF residents make by bike or within a 30-minute walk.`;
  document.getElementById('stackTitle').textContent = 'Share of SF Trip Length on Calm Streets';
  document.getElementById('stackNote').textContent = `${S.custom ? 'Your stack, in your order.' : 'Fixes are added cheapest per point of calm trip length first, then the ones that add no calm, by people hurt; where fixes are alternatives, a stronger one replaces a cheaper one where it reaches more.'} A block two fixes calm counts once.${S.dist ? ' Calm routes are citywide only, so this chart is all of SF.' : ''}`;
  const box = document.getElementById('stackChart');
  const W = Math.max(300, box.clientWidth || 600), ph = W < 520;
  const H = ph ? 300 : Math.min(470, Math.max(320, window.innerHeight - 56 - 150));
  const ml = 44, mr = ph ? 64 : 74, mt = 12, mb = 40;
  const iw = W - ml - mr, ih = H - mt - mb;
  let first = 1e9; for (const ss of allSteps('c')) for (const s of ss) if (s.cost > 1) first = Math.min(first, s.cost);
  const lx0 = Math.floor(Math.log10(first)), x0 = Math.pow(10, lx0);
  const X = v => ml + (Math.log10(Math.max(v, x0)) - lx0) / (9 - lx0) * iw;
  // one scale for every stack, so the axis never moves when a chip is tapped
  let yhi = Math.max(...t0);
  for (const ss of allSteps('c')) for (const s of ss) yhi = Math.max(yhi, ...s.c);
  yhi = Math.min(100, Math.ceil(yhi / 10) * 10);
  const Y = v => mt + (yhi - Math.max(0, v)) / yhi * ih;
  let g = '';
  for (let v = 0; v <= yhi + 1e-9; v += 10) { const y = Y(v); g += `<line x1="${ml}" x2="${ml + iw}" y1="${y}" y2="${y}" stroke="${v < 1e-9 ? '#9aa3ad' : '#eceff2'}"/><text x="${ml - 6}" y="${y + 4}" text-anchor="end" font-size="11" fill="#59626f">${v}%</text>`; }
  [[1e4,'$10,000'],[1e5,'$100,000'],[1e6,'$1M'],[1e7,'$10M'],[1e8,'$100M'],[1e9,'$1B']].filter(([v]) => v >= x0).forEach(([v, t], i, arr) => { if (ph && arr.length > 4 && i % 2) return; const x = X(v); g += `<line x1="${x}" x2="${x}" y1="${mt}" y2="${mt + ih}" stroke="#eceff2"/><text x="${x}" y="${mt + ih + 16}" text-anchor="middle" font-size="11" fill="#59626f">${t}</text>`; });
  g += `<text x="${ml + iw / 2}" y="${H - 4}" text-anchor="middle" font-size="12" fill="#15181c">Cost a year, all fixes so far (log scale)</text>`;
  const px = X(x0), ends = {};
  ['walk', 'bike'].forEach(mode => { const j = mode === 'bike' ? 0 : 1;
    let line = `M${px},${Y(t0[j])}`;
    steps.forEach((s, i) => { const x = X(s.cost); line += `L${x},${Y(i ? steps[i-1].c[j] : t0[j])}L${x},${Y(s.c[j])}`; });
    line += `L${ml + iw},${Y(steps.length ? steps[steps.length - 1].c[j] : t0[j])}`;
    g += `<path d="${line}" fill="none" stroke="${CALM_C[mode]}" stroke-width="2.2"/>`;
    ends[mode] = steps.length ? steps[steps.length - 1].c[j] : t0[j]; });
  // numbered markers ride the biking line, which moves most; the selected step first, none closer than ROOM px
  const P = steps.map((s, i) => ({ i, x: X(s.cost), y: Y(s.c[0]) })), ROOM = 19, lab = [];
  const fits = p => lab.every(q => Math.hypot(p.x - q.x, p.y - q.y) >= ROOM);
  lab.push(P[S.step]); P.forEach(p => { if (p.i !== S.step && fits(p)) lab.push(p); });
  const on = new Set(lab.map(p => p.i));
  P.forEach(p => { if (!on.has(p.i)) g += `<circle cx="${p.x}" cy="${p.y}" r="3" fill="${CALM_C.bike}"/>`; });
  lab.slice(1).concat([lab[0]]).forEach(p => { const sel = p.i === S.step;
    g += `<circle cx="${p.x}" cy="${p.y}" r="${sel ? 9 : 7.5}" fill="${sel ? '#15181c' : '#fff'}" stroke="${sel ? '#15181c' : CALM_C.bike}" stroke-width="1.6"/><text x="${p.x}" y="${p.y + 3.6}" text-anchor="middle" font-size="${p.i >= 9 ? 8.5 : 10}" font-weight="700" fill="${sel ? '#fff' : CALM_C.bike}">${p.i + 1}</text>`; });
  // end labels, pushed apart when the two lines finish close together
  let yb = Y(ends.bike), yw = Y(ends.walk);
  if (Math.abs(yb - yw) < 32) { const mid = (yb + yw) / 2, up = yb <= yw ? -16 : 16; yb = mid + up; yw = mid - up; }
  [['bike', yb, 'biking'], ['walk', yw, 'walking']].forEach(([mode, y, word]) => {
    g += `<text x="${ml + iw + 6}" y="${y + 2}" font-size="${ph ? 15 : 18}" font-weight="700" fill="${CALM_T[mode]}">${Math.round(ends[mode])}%</text><text x="${ml + iw + 6}" y="${y + 15}" font-size="10.5" fill="#59626f">${word}</text>`; });
  g += `<rect class="hit" x="${ml}" y="${mt}" width="${iw}" height="${ih}" fill="transparent" style="cursor:pointer"/>`;
  box.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Share of trip length on calm streets against cost a year">${g}</svg>`;
  box.querySelector('.hit').onclick = e => { const r = box.querySelector('svg').getBoundingClientRect(), best = tapped(P, lab, e.clientX - r.left, e.clientY - r.top);
    S.step = best; OPEN = best; drawStack(); drawSteps(true); writeHash();
    if (phone()) document.querySelector('#stepList .sel').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
}
// the step a tap picks: the numbered marker under it, or else the step nearest along the cost axis
function tapped(P, lab, x, y) {
  let hit = null; lab.forEach(p => { const d = Math.hypot(p.x - x, p.y - y); if (d <= 16 && (!hit || d < hit.d)) hit = { i: p.i, d }; });
  if (hit) return hit.i;
  let best = 0; P.forEach(p => { if (Math.abs(p.x - x) < Math.abs(P[best].x - x)) best = p.i; });
  return best;
}
function drawBudgets() {
  if (!ready()) return render();
  const st = D.stacks[S.stack], hk = S.measure === 'h', cm = S.measure === 'c';
  // a district's budgets are a tenth of the city's, and buy the stack's fixes in order, at their district cost, until
  // the next would go over; the city's skip-ahead pick would need each skipped fix's effect recounted on the crashes
  const steps = stepsOf(S.stack);
  // calm routes are citywide only, so with them a district keeps the citywide budgets, and each buys the calm order's
  // fixes in turn until the next would go over, so the table follows the chart
  const inOrder = (ss, scale) => st.budgets.map(b0 => { const b = b0.b * scale; let n = 0, h = 0, k = 0, spent = 0;
    while (n < ss.length && ss[n].add + spent <= b) { spent += ss[n].add; h += ss[n].dh; k += ss[n].dk; n++; }
    return { b, n, h, k, spent, c: n ? ss[n - 1].c : D.about.calm_today_x }; });
  // people hurt keeps fix-map.py's skip-ahead packages citywide; KSI and calm routes pick their own fixes, so their
  // budgets buy their own order
  const budgets = hk && !S.dist && !S.custom ? st.budgets : inOrder(cm ? calmSteps() : steps, S.dist && !cm ? budScale() : 1);
  const row = b => b;
  const all = b => b.n >= steps.length;
  const cols = cm ? [['Calm, biking', b => Math.round(b.c[0]) + '%'], ['Calm, walking', b => Math.round(b.c[1]) + '%']]
    : [[hk ? 'People hurt avoided' : 'Killed or seriously hurt avoided', b => (v => v < 0 ? count(-v) + ' more' : count(v))(all(b) ? stackEnd(S.measure).n[1] : hk ? b.h : b.k) + (all(b) ? ', the whole stack' : '')]];
  document.getElementById('budTable').innerHTML = `<tr><th>Budget a year</th><th>Spent</th><th class="wideOnly">Fixes</th>${cols.map(([t]) => `<th>${t}</th>`).join('')}</tr>`
    + budgets.map((b, i) => `<tr><td>${money(b.b)}</td><td>${money(b.spent)}</td><td class="wideOnly">${b.n}</td>${cols.map(([, f]) => `<td>${f(row(b, i))}</td>`).join('')}</tr>`).join('');
  document.getElementById('budNote').textContent = S.dist && !cm ? `${isN(S.dist) ? `The citywide budgets times ${S.dist}'s share of SF's people hurt, ${budScale() < 0.005 ? 'under 1%' : pct(budScale())}.` : "A tenth of the citywide budgets, about one district's part of SF's."} Each buys the stack's fixes in order, at their ${S.dist} cost, until the next would go over.`
    : !hk || S.custom ? 'Each buys the fixes in the order above until the next would go over.'
    : 'The cheapest fixes per person hurt avoided that fit, skipping any that would go over and going on to the next.';
}
// the step whose row is open: none until a row or the chart is tapped, so a row's details stay hidden until it opens
let OPEN = -1;
// why a fix adds no one where it joins: a stronger fix of its kind counts on its crashes. Injuries to its new transit
// riders, and the crashes it adds where no fix of its kind helps (rear-end crashes at red-light cameras), still count
const noGain = (s, m) => { const f = D.fixes[s.id], d = m === 'h' ? s.dh : s.dk;
  return `A stronger fix for ${esc(f.kind)} already counts on the same crashes${d > -0.005 ? '' : f.ms ? ". Injuries to its new transit riders are still added" : ". The crashes its study found it adds still count"}.`; };
// a fix's effect alone, beside a step that adds under half of it
const byItself = (s, m) => { const a = m === 'k' ? F[s.id].ak : F[s.id].ah, d = m === 'h' ? s.dh : s.dk;
  return a && a.mid >= 0.05 && d < a.mid / 2 ? `<small>${alone(s.id, m)} alone</small>` : ''; };
// the cameras' step against what the whole stack loses without them
const camNote = (s, m) => { const cam = stackEnd(m).cam;
  return s.id !== CAM || !(cam >= 0.05) ? '' : `<br>They add ${count(m === 'h' ? s.dh : s.dk)} at this step. Without them the total drops by only ${count(cam)}, because other fixes that slow drivers would then count on many of the same crashes. Both rest on one study, of the mobile cameras in Canberra, Australia.`; };
// the six fixes that add the most, in one line over a long list
const SHORT = Object.assign({ 'rotating-mobile-camera-coverage': 'rotating cameras', 'twenty-mph-every-street-state-law': '20 mph limits', 'area-wide-engineered-20mph-zones': '20 mph zones with humps',
  'ltn-cell-program-citywide': 'low traffic neighborhoods', 'protected-left-turn-phase': 'protected left turns', 'street-lighting-upgrade': 'street lighting', 'daylighting-hardened': 'hardened daylighting', 'citywide-daylighting-every-corner': 'daylighting',
  'all-way-stop-conversion': 'all-way stops', 'signal-head-visibility': 'brighter signals', 'raised-crosswalk-or-intersection': 'raised crosswalks', 'stop-warning-beacons': 'stop sign beacons', 'lane-reduction-road-diet': 'road diets',
  'red-transit-lanes': 'red transit lanes', 'vertical-calming-residential': 'speed humps', 'corridor-traffic-calming-through-roads': 'calmed High Injury streets', 'speed-feedback-signs': 'speed feedback signs' }, CAR_RULES);
function topSix(steps, m) {
  if (m === 'c' || steps.length < 9) return '';
  const d = s => m === 'h' ? s.dh : s.dk, all = stackEnd(m).n[1];
  if (all < 0.05) return '';
  const six = steps.slice().sort((a, b) => d(b) - d(a)).slice(0, 6);
  return `Six fixes add ${count(six.reduce((t, s) => t + d(s), 0))} of the ${count(all)}: ${six.map(s => SHORT[s.id] || D.fixes[s.id].name).join('; ')}.`;
}
function drawSteps(scroll) {
  if (!ready()) return render();
  const st = D.stacks[S.stack], m = S.measure, steps = stepsOf(S.stack), cu = !!S.custom;
  const inIds = new Set(steps.map(s => s.id));
  const opts = Object.keys(D.fixes).filter(i => canStack(i) && !inIds.has(i)).sort((a, b) => D.fixes[a].name.localeCompare(D.fixes[b].name));
  document.getElementById('stepTitle').textContent = cu ? 'Your Stack' : 'Fixes in the Order Added';
  document.getElementById('stepTop').textContent = topSix(steps, m);
  const box = document.getElementById('stackEdit');
  const swaps = i => steps.filter(s => CONF.has(s.id + '|' + i)).map(s => D.fixes[s.id].name);
  box.innerHTML = `<select id="addSel" aria-label="Add a fix"><option value="">Add a fix</option>${opts.map(i => { const w = swaps(i);
      return `<option value="${esc(i)}">${esc(D.fixes[i].name)}${w.length ? ` (replaces ${esc(w.join(', '))})` : ''}</option>`; }).join('')}</select>`
    + (cu ? '<button id="resetStack" title="Back to the stack we picked">Reset</button>' : '');
  box.querySelector('#addSel').onchange = e => { if (e.target.value) addFix(e.target.value); };
  if (cu) box.querySelector('#resetStack').onclick = () => { S.custom = null; S.step = 0; OPEN = -1; render(); };
  const ol = document.getElementById('stepList');
  const unit = m === 'h' ? ' hurt' : '';
  const nsWhy = Object.fromEntries(D.about.calm_not_sized);
  // in a place, the steps that add no one there share one line; a tap on the chart still opens one
  const idle = (s, i) => m !== 'c' && !cu && i !== OPEN && Math.abs(m === 'h' ? s.dh : s.dk) < 0.005, idles = steps.filter(idle);
  ol.innerHTML = steps.map((s, i) => { if (idle(s, i)) return '';
    const f = F[s.id], cf = D.fixes[s.id] && D.fixes[s.id].calm;
    const v = m !== 'c' ? (Math.abs(m === 'h' ? s.dh : s.dk) < 0.005 ? 'Adds no one' : more(m === 'h' ? s.dh : s.dk, unit)) + byItself(s, m)
      : s.cn ? 'Not sized' : `biking +${calmPts(s.dc[0])}<br>walking +${calmPts(s.dc[1])}`;
    const per = m === 'c' ? (s.cn ? `Its effect on calm routes isn't sized: ${esc(nsWhy[s.id] || '')}.`
        : !cf || !(cf.m > 0) ? "It doesn't change a street's traffic, speed or crossings, so calm routes don't move."
        : s.dc[0] < 0.005 && s.dc[1] < 0.005 ? 'The streets it calms are already calm from the fixes before it.'
        : `After this step, ${calmPts(s.c[0])}% of biking and ${calmPts(s.c[1])}% of walking trip length is on calm streets.`)
      : (m === 'h' ? s.dh : s.dk) < 0.005 ? noGain(s, m) : s.add === 0 ? 'No city cost at this step.' : 'About ' + (m === 'h' ? money(s.add / Math.max(s.dh, 1e-9)) + ' per person hurt avoided' : money(s.add / Math.max(s.dk, 1e-9)) + ' per person killed or seriously hurt avoided') + ' at this step' + (f.out ? `, leaving out what ${esc(f.out.who.split(',')[0])} pay` : '') + '.';
    const ed = `<span class="ed"><button data-act="up" aria-label="Move up" title="Move up"${i ? '' : ' disabled'}>&uarr;</button><button data-act="dn" aria-label="Move down" title="Move down"${i < steps.length - 1 ? '' : ' disabled'}>&darr;</button><button data-act="rm" aria-label="Remove" title="Remove"${steps.length > 1 ? '' : ' disabled'}>&times;</button></span>`;
    return `<li data-i="${i}" class="${i === S.step ? 'sel' : ''}${i === OPEN ? ' open' : ''}" aria-expanded="${i === OPEN}"><span class="n">${i + 1}</span><span>${esc(f.name)}${tags(s.id)}</span><span class="v${m === 'c' && s.cn ? ' ns' : ''}">${v}</span>${ed}
      <span class="more">${fullName(s.id)}${esc(f.how)}<br>${per}${m === 'c' ? '' : camNote(s, m)}${f.ms ? ` Car trips fall to ${s.car}% of trips.` : ''}<br><a class="kb" href="#v=rank&amp;f=${esc(SLUG(s.id))}">Knowledge base entry</a>${infoBlock(s.id)}</span></li>`
      + (cu ? [] : st.covered[m][s.id] || []).map(j => `<li class="aside cov"><span></span><span>${esc(F[j].name)}. Not added: overlaps step ${i + 1}</span><span class="v">${alone(j, m)}${m === 'c' ? '' : ' alone'}</span></li>`).join(''); }).join('')
    + (idles.length ? `<li class="aside idle" style="display:block">Add no one here: ${idles.map(s => `${esc(F[s.id].name)} (step ${steps.indexOf(s) + 1})`).join('; ')}.</li>` : '')
    + (!cu && st.nothing[m].length ? `<li class="aside" style="display:block">${m === 'c' ? "Add no calm routes on what's left" : 'Left out, since on top of these fixes each would add no one, or add injuries'}: ${st.nothing[m].map(j => `${esc(F[j].name)} (alone, ${alone(j, m)})`).join('; ')}.</li>` : '');
  const endCar = steps.length ? steps[steps.length - 1].car : D.about.car_today;
  document.getElementById('stepLegend').innerHTML = (endCar < D.about.car_today ? `<p class="legend">Car trips: ${D.about.car_today}% of trips today, ${endCar}% with every fix here, from the fixes that measured fewer car trips.</p>` : '') + legend(steps.map(s => s.id));
  // a tap inside a row's details block or on a link opens it; redrawing the list here would close it again
  ol.onclick = e => { const b = e.target.closest('button[data-act]');
    if (b) { const li_ = b.closest('li[data-i]'), j = +li_.dataset.i, ids = editable();
      if (b.dataset.act === 'rm') { ids.splice(j, 1); if (S.step > j) S.step--; }
      else { const t = b.dataset.act === 'up' ? j - 1 : j + 1; [ids[j], ids[t]] = [ids[t], ids[j]]; if (S.step === j) S.step = t; else if (S.step === t) S.step = j; }
      setCustom(ids); return; }
    if (e.target.closest('details, a')) return; const li = e.target.closest('li[data-i]'); if (!li) return;
    const i = +li.dataset.i; OPEN = OPEN === i ? -1 : i; S.step = i; drawStack(); drawSteps(false); writeHash(); };
  if (scroll) { const sel = ol.querySelector('.sel'); if (sel && !phone()) sel.scrollIntoView({ block: 'nearest' }); }
}

/* ---------- view 2: groups ---------- */
const isRest = r => r.key === 'all other families' || / \| rest$/.test(r.key);
function drawGroups() {
  if (!ready()) return render();
  const all = groupsOf(S.grouping), rows = all.filter(r => !isRest(r)).concat(all.filter(isRest));
  document.getElementById('groupNote').innerHTML = (D.notes[S.grouping] || []).map(t => `<p>${esc(t)}</p>`).join('');
  document.getElementById('groupTitle').textContent = isN(S.dist) ? 'Who Gets Hurt in SF, a Year' : 'Who Gets Hurt, a Year';
  document.getElementById('groupFoot').textContent =`${S.dist && !isN(S.dist) ? S.dist + ' ' : 'SF '}crashes ${D.about.years[0]} to ${D.about.years[1]}, a yearly average.${isN(S.dist) ? ' Groups are citywide, not by neighborhood.' : ''} Tap a group to see the fixes that reach it.`;
  if (S.group && !rows.some(r => r.key === S.group)) S.group = null;
  if (!S.group && !phone()) S.group = rows[0].key;
  const mh = Math.max(...rows.map(r => r.h)), mk = Math.max(...rows.map(r => r.k));
  const g = rows.find(r => r.key === S.group);
  const t = document.getElementById('groupTable');
  t.innerHTML = `<tr><th></th><th>People hurt</th><th>Killed or seriously hurt</th></tr>` + rows.map(r => `<tr class="row ${r.key === S.group ? 'sel' : ''} ${isRest(r) ? 'rest' : ''}" data-k="${esc(r.key)}"><td class="name">${esc(r.label)}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</td>
    <td><div class="bar"><i style="width:${(r.h / mh * 70).toFixed(1)}%"></i><b>${num(r.h)}</b></div></td>
    <td><div class="bar k"><i style="width:${(r.k / mk * 60).toFixed(1)}%"></i><b>${num(r.k)}</b></div></td></tr>`
    + (phone() && r.key === S.group ? `<tr class="inl"><td colspan="3">${groupDetail(r)}</td></tr>` : '')).join('');
  t.onclick = e => { const tr = e.target.closest('tr.row'); if (!tr) return;
    S.group = phone() && S.group === tr.dataset.k ? null : tr.dataset.k; drawGroups(); writeHash();
    if (phone()) { const now = t.querySelector(`tr.row[data-k="${CSS.escape(tr.dataset.k)}"]`); if (now) now.scrollIntoView({ block: 'nearest' }); } };
  document.getElementById('groupDetail').innerHTML = !phone() && g ? groupDetail(g) : '';
}
function groupDetail(g) {
  let h = `<h2>${esc(g.label)}${g.sub ? ` <span style="font-weight:400;color:#59626f">· ${esc(g.sub)}</span>` : ''}</h2>`;
  if (g.at) h += `<p class="note" style="margin:0 0 6px">${esc(g.at)}</p>`;
  const j = S.measure === 'k' ? 1 : 0;
  const sv = g.st[S.stack][j], base = S.measure === 'k' ? g.k : g.h;
  const stackWho = D.stacks[S.stack].label.toLowerCase();
  h += `<p class="note" style="margin:4px 0 0">Our pick of ${stackWho} fixes together: ${more(sv, S.measure === 'k' ? ' killed or seriously hurt' : ' people hurt')} a year${isN(S.dist) ? ' in SF' : ' here'}${base ? ', ' + pct(Math.abs(sv) / base) + ' of this group' : ''}.</p>`;
  if (g.where) h += `<h3>Where These Crashes Happen</h3><p class="note" style="margin:0 0 4px">Places overlap, so the shares add to more than 100%.</p><div class="where">` + g.where.map(([l, v]) => `<span>${esc(l)}</span><div class="bar"><i style="width:${Math.round((v || 0) * 50)}px"></i><b>${pct(v)}</b></div>`).join('') + `</div>`;
  if (g.mix) { const w = v => (100 * (v || 0) / D.mix_max).toFixed(1), whole = v => Math.round(100 * (v || 0)) + '%';
    const kOrder = S.measure === 'k', rows = g.mix.slice().sort((a, b) => kOrder ? ((b[3] - b[4]) - (a[3] - a[4])) : ((b[1] - b[2]) - (a[1] - a[2])));
    const bar = (lab, v, c, cls) => `<div class="mrow"><small>${lab}</small><div class="track ${cls}"><i style="width:${w(v)}px"></i><u style="left:${w(c)}px"></u></div><span class="v"><b>${whole(v)}</b> <span>city ${whole(c)}</span></span></div>`;
    h += `<h3>Crash Mix</h3><p class="note" style="margin:0 0 4px">Each kind of crash's share of the district's people hurt (top bar) and of its killed or seriously hurt (severe, lower bar), furthest above the city first for the measure chosen. The dark tick is the citywide share.</p><div class="mix">`
      + rows.map(([l, v, c, kv, kc]) => `<span>${esc(l)}</span><div>${bar('hurt', v, c, '')}${bar('severe', kv, kc, 'k')}</div>`).join('') + `</div>`; }
  const mv = x => S.measure === 'k' ? x.k[1] : (x.h ? x.h[1] : -1);
  const shown = g.fixes.filter(x => !F[x.id] || !F[x.id].merged);
  const on = shown.filter(x => !x.why).sort((a, b) => mv(b) - mv(a)), off = shown.filter(x => x.why);
  h += `<h3>Fixes That Reach It, Most ${S.measure === 'k' ? 'Killed or Seriously Hurt' : 'People Hurt'} Avoided First</h3>`;
  if (!g.fixes.length) h += `<p class="note">No fix in the research is mapped to this group yet.</p>`;
  h += on.map(x => fixRow(x)).join('') + off.map(x => fixRow(x)).join('') + legend(shown.map(x => x.id));
  return h;
}
function fitLine(r) {
  if (!r.fit) return '';
  return `<small class="fit">${esc(r.fit)}${r.meas ? ` <i>Study measured: ${esc(r.meas)}.</i>` : ''}</small>`;
}
function fixRow(x) {
  const f = F[x.id];
  const refs = got(U.group(S.grouping)).refs;
  if (!x.why) x = Object.assign({}, refs[x.id + ':' + x.r], x, { ah: x.h ? { low: x.h[0], mid: x.h[1], high: x.h[2] } : null,
    ak: { low: x.k[0], mid: x.k[1], high: x.k[2] }, share: x.s });
  if (x.why) { const rf = refs[x.r] || {};
    return `<details class="fx off"><summary><span>${esc(f.name)}${tags(x.id)}${fitLine(rf)}</span><span class="v">Can't count yet</span></summary>${fullName(x.id)}<dl><dt>Why not counted</dt><dd>${esc(x.why)}</dd></dl>${infoBlock(x.id)}</details>`; }
  const useK = S.measure === 'k' || !x.ah;
  const v = useK ? num(x.ak.mid) + (S.measure === 'k' ? ' a year' : ' killed or seriously hurt a year') : num(x.ah.mid) + ' a year';
  const rng = useK ? `${span(x.ak)} killed or seriously hurt a year` : `${span(x.ah)} people hurt a year`;
  const cost = costLine(f);
  const per = S.measure === 'k' ? f.cpk : f.cph;
  const cph = per ? `${money(per.mid)}${rg(per, true)}, all groups together` : (f.why ? esc(f.why) : 'Not computed');
  return `<details class="fx"><summary><span>${esc(f.name)}${tags(x.id)}${fitLine(x)}</span><span class="v">${v}</span></summary>${fullName(x.id)}<dl>
    <dt>Reaches</dt><dd>${x.share != null ? pct(x.share) + ' of the group\'s people hurt' : ''}</dd>
    <dt>Effect</dt><dd>${effText(x.eff)}. ${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.src)}</a>` : esc(x.src)}</dd>
    <dt>Range</dt><dd>${rng}</dd>
    <dt>Cost</dt><dd>${cost}</dd>
    <dt>${S.measure === 'k' ? 'Per person killed or seriously hurt avoided' : 'Per person hurt avoided'}</dt><dd>${cph}</dd></dl>${infoBlock(x.id)}</details>`;
}

/* ---------- view 3: solutions ---------- */
// Every fix on its own, sorted by its stand-alone effect on one outcome. People hurt and KSI follow the district;
// the other three are citywide. The cost column is the fix's cost a year where the reader is (district or city).
const tripsOf = f => f.ms ? { low: f.ms.tq[0], mid: f.ms.tq[1], high: f.ms.tq[2] } : null;
// how much of a fix SF has built, as a share, from its sourced count (fixes/fix-status.json, deployment.json); null when unknown
const builtShare = i => { const p = F[i].inplace && F[i].inplace.pct; if (!p || p === 'Unknown') return null; if (p[0] === '<') return 0.005; const v = parseFloat(p); return isNaN(v) ? null : v / 100; };
const rating = i => { const g = /^(very low|low to moderate|low|moderate|high|none)/.exec(F[i].grade || ''); return g ? g[1][0].toUpperCase() + g[1].slice(1) : 'Not graded'; };
const retOf = i => F[i].cph && F[i].cph.mid != null && F[i].ah && F[i].ah.mid > 0 ? F[i].cph.mid : null;
const BY = {
  u: { label: 'High return, little built', head: 'People hurt', amt: i => F[i].ah, fmt: v => more(v, ''), none: () => 'Not counted' },
  r: { label: 'Best return', head: 'People hurt', amt: i => F[i].ah, fmt: v => more(v, ''), none: () => 'Not counted' },
  c: { label: 'Calm routes', head: 'Calm points', amt: i => { const c = F[i].calm; return c && c.m > 0 ? { low: c.l, mid: c.m, high: c.h } : null; },
       fmt: v => '+' + num(v), none: i => F[i].calm ? (F[i].calm.m < 0 ? sgn(F[i].calm.m) + ', less comfortable' : 'No change') : 'Not sized' },
  h: { label: 'People hurt', head: 'People hurt', amt: i => F[i].ah, fmt: v => more(v, ''), none: () => 'Not counted' },
  k: { label: 'Killed or seriously hurt', head: 'Killed or seriously hurt', amt: i => F[i].ak, fmt: v => more(v, ''), none: () => 'Not counted' },
  t: { label: 'Car trips cut', head: 'Car trips cut', amt: i => tripsOf(D.fixes[i]), fmt: v => num(v / 1e6) + 'M', none: i => { const t = D.fixes[i].msn || ''; return /^(Not expected|No study)/.test(t) ? t : t ? 'Not counted' : 'Not yet checked'; } },
  x: { label: 'Health (deaths avoided)', head: 'Deaths avoided', amt: i => D.fixes[i].hl ? D.fixes[i].hl.d : null, fmt: v => num(v), none: () => 'None measured' },
};
// a calm fix whose low estimate calms nothing
const lowZero = i => { const c = F[i].calm; return c && !(c.l > 0) ? 1 : 0; };
const SCOPES = [['c', 'At Corners'], ['r', 'Along Streets'], ['a', 'Across a Whole Area']];
function drawRank() {
  if (!ready()) return render();
  const B = BY[S.by], all = Object.keys(F).filter(keep), retSort = S.by === 'u' || S.by === 'r';
  const val = i => { const a = B.amt(i); return a && a.mid != null ? a : null; };
  // High return, little built: priced fixes with a known built share under half first, then unknown, then half or
  // more, each by cost per person hurt avoided; unpriced fixes last. Best return drops the built bands.
  const band = i => S.by === 'r' ? 0 : (b => b == null ? 1 : b < 0.5 ? 0 : 2)(builtShare(i));
  const order = retSort
    ? (a, b) => (retOf(a) == null) - (retOf(b) == null) || band(a) - band(b) || (retOf(a) || 0) - (retOf(b) || 0) || F[a].name.localeCompare(F[b].name)
    : (a, b) => (!val(a)) - (!val(b)) || (val(a) && val(b) ? val(b).mid - val(a).mid : 0) || F[a].name.localeCompare(F[b].name);
  const bySc = SCOPES.map(([k, t]) => [t, all.filter(i => F[i].sc === k).sort(order)]).filter(([, l]) => l.length);
  const ids = bySc.flatMap(([, l]) => l);
  if (S.fix && !ids.includes(S.fix)) S.fix = null;
  if (!S.fix && !phone()) S.fix = ids[0] || null;
  const inl = i => phone() && i === S.fix ? `<tr class="inl"><td colspan="7">${fixDetail(i)}</td></tr>` : '';
  const n = Object.keys(F).length;
  document.getElementById('rankTitle').innerHTML = `Knowledge Base (${ids.length}${ids.length < n ? ' of ' + n : ''})` + guess();
  document.getElementById('rankNote').textContent = S.dist && !['h', 'k', 'u', 'r'].includes(S.by) ? 'Citywide figures. ' : '';
  // on a phone the row keeps the name, the figure it is sorted by and how much is built
  const rc = retSort ? '' : ' wideOnly', ec = retSort ? ' wideOnly' : '';
  const ret = i => f => f.nst ? 'In other programs' : retOf(i) != null ? money(retOf(i)) : f.cost ? 'Not counted' : 'Not priced';
  const head = `<tr class="hd"><td></td><td class="v${rc}">Per person hurt avoided</td><td class="v">SF has built</td><td class="v${ec}">${esc(B.head)}</td><td class="v wideOnly">Cost a year</td><td class="wideOnly">Evidence</td><td class="wideOnly">Who decides</td></tr>`;
  const t = document.getElementById('rankTable');
  const BANDS = ['Under half built', 'Built share unknown', 'Half or more built'];
  const bandRow = (list, j) => { if (S.by !== 'u' || retOf(list[j]) == null) return ''; const b = band(list[j]);
    return j && band(list[j - 1]) === b && retOf(list[j - 1]) != null ? '' : `<tr class="band"><td colspan="7">${BANDS[b]}</td></tr>`; };
  t.innerHTML = bySc.map(([title, list]) => `<tr class="sec"><td colspan="7">${esc(title)}</td></tr>` + head + list.map((i, j) => { const f = F[i], a = val(i), b = builtShare(i);
      return bandRow(list, j) + `<tr class="row ${i === S.fix ? 'sel' : ''}" data-i="${i}"><td class="name">${esc(f.name)}</td><td class="v${rc}${retOf(i) == null ? ' nb' : ''}">${ret(i)(f)}</td><td class="v${b == null ? ' nb' : ''}">${b == null ? 'Unknown' : esc(f.inplace.pct)}</td><td class="v${ec}${a ? '' : ' nb'}">${a ? B.fmt(a.mid) : B.none(i)}</td><td class="v wideOnly">${f.cost ? money(f.cost.mid) : 'Not priced'}</td><td class="rt wideOnly">${esc(rating(i))}</td><td class="who wideOnly">${esc(((f.info || {}).bodies || []).join(', ') || 'Not yet researched')}</td></tr>` + inl(i); }).join('')).join('');
  const done = Object.keys(F).filter(i => F[i].done && !F[i].merged && (S.lever === 'all' || F[i].lever === S.lever));
  document.getElementById('rankLegend').innerHTML = legend(ids, true)
    + (done.length ? `<p class="legend"><b>Already in place</b> (90% or more built, so not ranked): ${done.map(i => `${esc(F[i].name)} (${esc(F[i].inplace.pct)})`).join('; ')}.</p>` : '');
  t.onclick = e => { const tr = e.target.closest('tr.row'); if (!tr) return;
    S.fix = phone() && S.fix === tr.dataset.i ? null : tr.dataset.i; drawRank(); writeHash();
    if (phone()) { const now = document.querySelector(`#mid tr.row[data-i="${CSS.escape(tr.dataset.i)}"]`); if (now) now.scrollIntoView({ block: 'nearest' }); } };
  const d = document.getElementById('fixDetail');
  if (phone()) { d.innerHTML = ''; return; }
  d.innerHTML = S.fix ? fixDetail(S.fix) : '<p class="note">No fix of this kind.</p>';
}
// One details block for a fix wherever it shows (ranked list, stack, group rows, unranked list), collapsed by default.
function infoBlock(id, noWho) {
  const f = F[id], i = f.info || {};
  const src = f.sources.slice(0, 3).map(s => `<a href="${esc(s.u)}" target="_blank" rel="noopener">${esc(s.t.length > 70 ? s.t.slice(0, 68) + '…' : s.t)}</a>`).join('; ');
  return `<details class="info"><summary>Where it's used, its effect, who decides</summary><dl>
    ${i.where || src ? `<dt>Used and studied</dt><dd>${i.where ? esc(i.where) + (src ? ' ' : '') : ''}${src}</dd>` : ''}${i.now ? `<dt>In SF now</dt><dd>${esc(i.now)}</dd>` : ''}
    ${i.eff ? `<dt>Effect</dt><dd>${esc(i.eff)}. Evidence: ${esc(f.grade || 'not graded')}</dd>` : `<dt>Evidence</dt><dd>${esc(f.grade || 'not graded')}</dd>`}
    <dt>On guidance lists</dt><dd>${f.gl.length ? f.gl.map(gName).join('; ') : 'None of the major lists by name'}${f.glr ? `<br>Formerly on FHWA's Proven list (removed July 2026)` : ''}${f.glg.length ? `<br><small>Also covered generally by ${f.glg.map(gName).join('; ')}</small>` : ''}</dd>
    ${f.ms ? `<dt>Car trips, measured</dt><dd>${esc(f.ms.measured)}</dd>` : f.msn ? `<dt>Car trips</dt><dd>${esc(f.msn)}</dd>` : ''}
    ${i.who && !noWho ? `<dt>Who decides</dt><dd>${i.bodies.length ? `<b>${esc(i.bodies.join(', '))}.</b> ` : ''}${esc(i.who)}${i.law.length ? ' ' + i.law.map(s => `<a href="${esc(s.u)}" target="_blank" rel="noopener">${esc(s.t.length > 60 ? s.t.slice(0, 58) + '…' : s.t)}</a>`).join('; ') : ''}</dd>` : ''}</dl></details>`;
}
const gName = k => esc(D.guides.find(g => g[0] === k)[1]);
const short = t => t.length > 60 ? t.slice(0, 58) + '…' : t;
const links = ls => ls && ls.length ? ' ' + ls.map(s => s.u ? `<a href="${esc(s.u)}" target="_blank" rel="noopener">${esc(short(s.t))}</a>` : esc(short(s.t))).join('; ') : '';
// provenance tags shown as written, beside the reason they back
const pv = ts => ts && ts.length ? ts.map(t => `<span class="pv">[${t.replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))}]</span>`).join('') : '';
function oppHtml(op) {
  if (!op || !op.o) return 'Not yet researched';
  if (!op.lvl) return esc(op.o) + links(op.src);
  const who = (op.who || []).map(([p, pos, why, ts, src]) => `<li><b>${esc(p)}</b> (${esc(pos)})${why ? ': ' + esc(why) : ''} ${pv(ts)}${links(src)}</li>`).join('');
  return `<b>${esc(op.lvl)}.</b> ${esc(op.why[0])} ${pv(op.why[1])}${who ? `<ul class="opp">${who}</ul>` : ''}${op.src && op.src.length ? 'Record:' + links(op.src) : ''}`;
}
function costLine(f) {
  if (f.nst) return `In other programs: ${esc(f.nst)}, so it isn't stacked${f.cost ? `; its parts add up to about ${money(f.cost.mid)} a year` : ''}`;
  if (!f.cost) return 'Not priced';
  const c = `${money(f.cost.mid)} a year${rg(f.cost, true)}${f.pip ? ' to put in place (lawmaking, staff time and rollout)' : ''}`;
  return c + (f.pub && f.pub.use !== 'context only' ? `; <a href="${esc(f.pub.url)}" target="_blank" rel="noopener">published fiscal analysis</a> ${f.pub.use === 'sets the figure' ? 'sets it' : 'bounds it'}` : '')
    + (f.out ? `; paid by others, not the city: ${f.out.low != null ? money(f.out.low) + ' a year, ' : ''}${esc(f.out.who)} (${esc(f.out.basis)})` : '');
}
// an image credit: the work's text linked to its file page, the licence name linked to the licence
function credit(m) {
  const a = (t, u) => u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>` : esc(t);
  const k = m.lic && m.lu ? m.c.indexOf(m.lic) : -1;
  return k < 0 ? a(m.c, m.l) : a(m.c.slice(0, k), m.l) + a(m.lic, m.lu) + esc(m.c.slice(k + m.lic.length));
}
function fixDetail(id) {
  const f = F[id], c = D.fixes[id], by = S.by === 'u' || S.by === 'r' ? 'h' : S.by;   // the return sorts show people hurt
  const BIG = {
    h: f.ah ? fewer(f.ah.mid, 'people hurt a year') : null,
    k: f.ak ? fewer(f.ak.mid, 'killed or seriously hurt a year') : null,
    c: f.calm && f.calm.m > 0 ? ['+' + num(f.calm.m), `points of comfort over ${S.dist && !isN(S.dist) ? S.dist : 'SF'}'s walking and biking trip length`] : null,
    t: c.ms ? [num(c.ms.trips / 1e6) + 'M', `fewer car trips a year, ${c.ms.cut[1]}% of SF's`] : null,
    x: c.hl ? [num(c.hl.d.mid), 'premature deaths avoided a year from more walking and biking'] : null,
  }[by] || (f.ah ? fewer(f.ah.mid, 'people hurt a year') : null);
  const rows = [];
  if (by !== 'h' && f.ah) rows.push(['People hurt', `${more(f.ah.mid, '')} a year${rg(f.ah)}`]);
  else if (by === 'h' && f.ah && num(f.ah.low) !== num(f.ah.high)) rows.push(['Range, people hurt', `${span(f.ah)} a year`]);
  if (!f.ah && f.why) rows.push(['People hurt', esc(f.why)]);
  if (f.ak && by !== 'k') rows.push(['Killed or seriously hurt', `${more(f.ak.mid, '')} a year${rg(f.ak)}`]);
  else if (f.ak && by === 'k' && num(f.ak.low) !== num(f.ak.high)) rows.push(['Range, killed or seriously hurt', `${span(f.ak)} a year`]);
  rows.push(['Cost' + (S.dist ? ', citywide' : ''), costLine(c)]);
  if (c.alt) rows.push(['With concrete curbs instead', `${money(c.alt.cost.mid)} a year${rg(c.alt.cost, true)} on the same miles`
    + (c.calm && c.calm.curb != null ? `, ${sgn(c.calm.curb)} points of calm routes` : '')]);
  if (S.dist && f.cost && !c.nst) rows.push([`Cost, ${esc(S.dist)}`, `${money(f.cost.mid)} a year${rg(f.cost, true)}`]);
  if (S.dist && TFIX.has(id)) { const [w, r] = tStress();
    rows.push(['Transit stress', w == null ? 'No frequent stop: citywide cut'
      : `Waits ${w.toFixed(1)} min over schedule (SF ${D.transit.city.toFixed(1)}), so cut ×${r.toFixed(2)}`]); }
  if (c.ms && by !== 't') rows.push(['Fewer car trips', `${c.ms.cut[1]}% of SF's car trips (${num(c.ms.trips / 1e6)} million a year)`]);
  const cm = f.calm;
  if (cm && by !== 'c') rows.push(['Calm routes', Math.abs(cm.m) >= 0.0005 ? `${sgn(cm.m)} points: ${esc(cm.rule)} (biking ${sgn(cm.b)}, walking ${sgn(cm.w)})` : `No change: ${esc(cm.rule)}`]);
  else if (cm && by === 'c') rows.push(['What changes', `${esc(cm.rule)} (biking ${sgn(cm.b)}, walking ${sgn(cm.w)} points)`]);
  if (c.hl && by !== 'x') rows.push(['Health', `${num(c.hl.d.mid)} premature deaths avoided a year (${span(c.hl.d)})`]);
  else if (c.hl && by === 'x') rows.push(['Range, deaths avoided', `${span(c.hl.d)} a year`]);
  if (f.top.length) rows.push([f.top.length > 1 ? 'Groups it helps most' : 'Group it helps most', f.top.map(([g]) => esc(g)).join('; ')]);
  if (f.plan) rows.push(["The plan's own figure", `${esc(f.plan.text)} (<a href="${esc(f.plan.url)}" target="_blank" rel="noopener">${esc(f.plan.source)}</a>)`]);
  if (f.needs) rows.push(['Needs', esc(f.needs.join('; '))]);
  if (f.incl) rows.push(['Includes', esc(f.incl.join('; '))]);
  if (f.inplace) rows.unshift(['Done so far', esc(f.inplace.text) + (f.inplace.url ? ` (<a href="${esc(f.inplace.url)}" target="_blank" rel="noopener">${esc(f.inplace.source || 'source')}</a>)` : '')]);
  if (f.lowconf) rows.push(['Rough count of where it fits', esc(f.lowconf)]);
  if (f.both) { const [loc, out, rk, nr] = f.both;
    rows.push(['SF streets, which set the rank', esc(loc) + (rk ? `. Ranked ${rk} of ${nr} by cost per person hurt avoided` : '')]);
    rows.push(['Outside study', esc(out)]); }
  else if (f.weaker) { const [best, sfv, why] = f.weaker;
    rows.push(['Best practice, which sets the rank', esc(best)]);
    rows.push(["SF's weaker version", `${esc(sfv)}. ${esc(why)}`]); }
  else if (f.sf) rows.push(["SF's own result", esc(f.sf)]);
  if (S.custom) rows.push(['In the stack', S.custom.includes(id) ? 'In your stack' : 'Not in your stack']);
  else if (coverOf(id)) rows.push(['In the stack', `Not added: overlaps ${esc(F[coverOf(id)].name)}`]);
  else if (!STACKED.has(id)) rows.push(['In the stack', "Left out: it can't be counted, or it adds no one on top of the fixes that are in"]);
  if (f.phase) rows.push(['Full effect', 'Takes 15 to 20 years, once most cars on the road have it']);
  // its opposition and photo are in its own file, fetched when the entry first opens
  const xd = got(U.fix(id));
  if (!xd) load(U.fix(id)).then(() => { if (S.view === 'rank' && S.fix === id) drawRank(); }, () => {});
  const inf = f.info || {}, op = xd && xd.opp;
  if (inf.who) rows.push(['Who decides', `${inf.bodies.length ? `<b>${esc(inf.bodies.join(', '))}.</b> ` : ''}${esc(inf.who)}${links(inf.law)}`]);
  if (op && op.st) rows.push(['Key steps', esc(op.st)]);
  rows.push(['Likely opposition', xd ? oppHtml(op) : 'Loading…']);
  const im = xd && xd.img;
  const img = im ? `<figure class="ph"><img${im.map ? ' class="map"' : ''} src="${im.u}" alt="${esc(im.a || '')}">${im.c ? `<figcaption>${credit(im)}</figcaption>` : ''}</figure>` : '';
  const cur = S.custom || stepsOf(S.stack).map(s => s.id), inYours = cur.includes(id);
  const rivals = cur.filter(x => CONF.has(x + '|' + id)).map(x => D.fixes[x].name);
  const addB = !canStack(id) ? '' : inYours ? '<p class="inStack">In the stack</p>'
    : `<button class="addbtn" data-add="${esc(id)}">${rivals.length ? 'Swap into the stack' : 'Add to the stack'}</button>${rivals.length ? `<p class="inStack">Replaces ${esc(rivals.join(', '))}</p>` : ''}`;
  return `<h2>${esc(f.full)}${tags(id, true)}</h2>${addB}${img}<p>${esc(f.how)}</p>
    ${BIG ? `<div class="big">${BIG[0]}</div><p class="bigsub">${esc(BIG[1])}</p>` : ''}
    <div class="fx sec" style="border:0"><dl>${rows.map(([t, v]) => `<dt>${t}</dt><dd>${v}</dd>`).join('')}</dl></div>${infoBlock(id, true)}`;
}

/* ---------- about ---------- */
const leftOut = () => D.stacks.acr.nothing.h.length + Object.values(D.stacks.acr.covered.h).reduce((n, v) => n + v.length, 0);
function about() {
  const a = D.about;
  const h = `<p>Crashes are SF's injury crashes ${a.years[0]} to ${a.years[1]} from the Transportation Injury Mapping System and DataSF, about ${a.people_year.toLocaleString('en-US')} people hurt and ${a.ksi_year} killed or seriously hurt a year. Places come from DataSF street, signal, stop sign and High Injury Network data read ${esc(a.read)}.</p>
  <p><b>What is stacked.</b> Whole-area fixes are everything that takes effect across the city, a district or a zone rather than at chosen corners or streets: laws and limits such as stop-as-yield for people biking and a 20 mph limit on every street (which needs a state law), vehicle and fleet rules such as automatic emergency braking, which federal rules require on new cars, and citywide programs and enforcement such as rotating mobile cameras. The vehicle rules cost the city nothing, and their effect is the one once most cars on the road have them. Corner fixes go at chosen intersections, such as signal timing, crossings and turn treatments; corridor fixes go along chosen streets, such as bike lanes, road diets and humps. The Which fixes boxes pick any mix of the three, and with all three ticked the people hurt stack holds ${D.stacks.acr.steps.h.length} of the ${D.stacks.acr.steps.h.length + leftOut()} fixes we could count and price: the cheapest first, one from each set of alternatives, as long as it still adds someone. Costlier versions could prevent more: ${a.swaps[2]} swaps would bring it to about ${count(a.swaps[0])} fewer people hurt, at ${money(a.swaps[1])} a year. Where fixes are versions of one another, such as quick-build lanes on every main street and the connected bike network plan, a stack takes one: for calm routes and for people killed or seriously hurt, cheapest first, then a stronger alternative replaces a cheaper one where it reaches more, so the three counts can end on different fixes.${a.hierarchy ? ` A street hierarchy that keeps through traffic on main streets would avoid about ${num(a.hierarchy[0])} people hurt a year if its sources hold, but SF has no cost for it, so it isn't stacked.` : ''}</p>
  <p><b>Fewer trips by car.</b> Today ${esc(a.car_today)}% of trips to, from and within SF go by car (<a href="https://www.sfmta.com/sites/default/files/reports-and-documents/2020/01/sfmta_travel_decision_survey_2019.pdf" target="_blank" rel="noopener">SFMTA Travel Decision Survey 2019</a>). Where a study measured fewer car trips, cars or miles, as for a downtown charge, a per-mile charge, parking cash-out and low traffic neighborhoods, that cut is part of the fix's effect, and the car share falls by it, fix after fix. So car trips add up every fix in the stack, while injuries count only the strongest fix of each kind on a crash. The trips that leave cars go to walking, transit and biking in the mix our model of a 30% car share uses. The trips that switch are short, so vehicle miles fall less than car trips. People in cars are hurt in step with vehicle miles. People walking and biking are hurt in step with about the square root of traffic, and per trip they're hurt less as more of them ride and walk, as London's and New York's riders were while their networks grew. New transit riders add a few injuries, which are on no crash, so a crash group's figure leaves them out. Where a fix's own study already counted its area's fall in traffic, the cut counts only outside that area. Its sources: ${a.traffic_sources.map(s => `<a href="${esc(s.u)}" target="_blank" rel="noopener">${esc(s.t)}</a>`).join('; ')}.</p>
  <p><b>Calm routes.</b> Calm routes is the comfort score over trip length: on each trip's shortest route, over every trip SF residents make in the city in SF's ActivitySim travel model (the ${a.calm_trips.walk.toLocaleString('en-US')} trips a day within a 30-minute walk and the ${a.calm_trips.bike.toLocaleString('en-US')} from half a mile to 8 miles by bike), each block counts by the share of people who would be comfortable walking or biking it, and a trip that goes straight across a street at the block's end counts by the lower of that and the crossing's share. Today that's ${a.comfort_today.bike}% for biking and ${a.comfort_today.walk}% for walking. A block's share comes from its traffic, speed, lanes, sidewalk, parking and bike facility (Jensen's Danish rating models), and for biking each kind of street takes the share SF residents gave a picture of it in SFMTA's 2023 survey: a lane with flex posts 74%, a rigid barrier 80%, a painted lane 53%, on a busy street 24%, a Slow Street 55%, sharing the lane 24%, and 42% for a quiet street with no lane. Crossings at a signal count by the Highway Capacity Manual's signal models, so a signal on a wide, busy street isn't comfortable; other corners count by their control and whether the street crossed carries 90 or more cars an hour. A point is one percentage point of that share, averaged over biking and walking.</p>
  <p><b>What earns calm points.</b> A fix earns points where it changes a block's traffic, speed, lanes or bike facility, or a corner's control, on the streets it's priced on, and the comfort score is rerun with that change. Filters in low-traffic cells cut a cell street's traffic by 32% (London's median) and slow it 0 to 3.5 mph; speed fixes cut the 85th percentile by what their studies measured. The comfort score reads a shared street by its posted limit, lanes and traffic, so a speed cut counts on walking and on streets with a bike lane, not on a shared street. An exclusive pedestrian phase (scramble), no turn on red and a protected left phase take turning cars out of the walk, which the signal model's turning term counts. Some fixes score below zero: walking across an all-way stop or a busy signal scores below an uncontrolled crossing of the same street, so all-way stops, new signals and beacons make walking less comfortable on this score, and they're listed, not ranked. In a district, a fix's points are on the district's own trips, and its cost is the district's share of the street length it changes. The effects: ${Object.entries(a.calm_effects).map(([k, v]) => `${esc(k)}, ${esc(v)}`).join('; ')}. The filter, speed limit and hump rows overlap, so their points don't add.</p>
  <p><b>Health.</b> Health is the premature deaths a year that the walking and biking in a fix's new trips avoid, by the WHO's HEAT method: ${a.heat.rate.walk} deaths a year per 100,000 people aged 25 to 74 and ${a.heat.rate.bike} aged 25 to 64 in SF, each death valued at ${money(a.heat.vsl)}. Sources: ${a.calm_sources.concat(a.heat.sources).map(s => `<a href="${esc(s.u)}" target="_blank" rel="noopener">${esc(s.t)}</a>`).join('; ')}.</p>
  <p><b>Counting rule.</b> A fix's effect comes from its studies, applied to the crashes it reaches. In a stack, fixes are grouped by what they change (speed, traffic volume, turning conflicts, visibility, separation, signals and stops, automatic braking, impairment), and only the strongest fix in each group counts on a crash. The groups then multiply, each on the people the others left (TRL PPR844), which assumes they work independently. The low end also keeps every rise in people hurt that a study found. An effect measured on deaths and serious injuries only counts those people, who are also people hurt. About ${num(a.no_motor[0])} people a year (${num(a.no_motor[1])} killed or seriously hurt) are hurt in crashes with no motor vehicle, such as a bike fall or a bike hitting someone walking. A fix that works on drivers or vehicles, like a camera, a lower limit or fewer car trips, can't prevent those, so only fixes to the street surface, the lighting, the rider or the bike count them. Where a study's reach is a share of a group that the crash data can't pick out, such as the downtown charging zone, it is spread over the whole group. A study measured at sites reaches only the kind of place it counted: mobile cameras the crashes within 0.3 miles of a site on the High Injury Network or at a school, the camera network the stretches of main street its cameras cover, and the street hierarchy residential streets, not collectors. A fix whose study compared equipped riders or vehicles with unequipped ones has no figure until we know how many would be equipped, and a step, such as a plan or a law, has none of its own: its benefit is the fixes it leads to. Costs are a year: a build cost is spread over its service life, the one-off cost of passing a law or rule over 20 years, the life most builds take, and a fix is priced at every place of its kind in SF. Dollar years are as each source gives them. In a supervisor district, every fix, placed or citywide, costs its citywide cost times the district's share of the people hurt in the crashes the fix reaches citywide, and the district's budgets are a tenth of the city's. The 11 districts add to more than the city: for Both by people hurt, ${a.dist_sum[0].toLocaleString('en-US')} across the districts, plus ${a.dist_sum[1].toLocaleString('en-US')} in crashes with no district stated, less ${a.dist_sum[2].toLocaleString('en-US')} hurt among new transit riders, who are on no crash, is about the citywide ${a.dist_sum[3].toLocaleString('en-US')}.</p>
  <p><b>Your own stack.</b> The stack opens on our pick for the boxes ticked: fixes added cheapest per unit of the chosen count first. Add, remove or move fixes and the chart, the budgets and the list recount in your order, with the same rules as the built-in stacks. Adding a fix that is a version of one already in the stack, such as a raised and a high-visibility crosswalk at the same crossing, takes the other out. The page recounts from every fix's effect on each group of crashes it treats alike, kept to four significant figures, which matches the built-in stacks to within 1%. The link Copy link makes carries the stack as a list of each fix's short name (its slug), which never changes; a renamed fix's old name still opens it.</p>
  <p><b>A district or neighborhood: a best guess.</b> Under Where, pick a supervisor district or one of DataSF's 41 <a href="https://data.sfgov.org/d/j2bu-swwd" target="_blank" rel="noopener">analysis neighborhoods</a>. A fix's people hurt and killed or seriously hurt there are its effect on that place's own crashes: the same study effect, counted only on the crashes it treats that happened there. So a fix aimed at a crash type the place has few of does little there. Its cost is its citywide cost times the place's share of the people hurt in the crashes it reaches. Transit fixes (${D.transit.fixes.map(i => esc(D.fixes[i].name)).join(', ')}) also scale with transit stress: how many minutes past the schedule Muni riders wait at the place's frequent stops, from our <a href="https://sf-works.org/transportation/muni/about" target="_blank" rel="noopener">Muni wait measure</a> over ${monthSpan(D.transit.months)}, against ${num(D.transit.city)} minutes across SF. Where riders wait twice as long past the schedule, the fix prevents twice the share of crashes there. That's our assumption, not a study's: better service should win back more car trips where service is worse. Crowding isn't counted. An area fix such as low-traffic cells can push traffic onto its boundary streets, so a place whose crashes are all on boundary streets can show a small rise. New transit riders add a few injuries of their own, and we take those off the citywide figures only, so the places add up to slightly more than the city. In a district, each stack keeps the district's own order and its own calm routes figure. In a neighborhood, the stack's fixes go in order of cost per person avoided there, and calm routes and crash groups are citywide. These are best guesses at how a fix would work in a place, not a plan for it.</p>
  <p><b>The shaded band.</b> It runs from the studies' low to high effects. A fix's low end can be no effect, or even a few more crashes, so the band is cut off at zero and the note under the chart says how far below it goes. The band keeps our choice of which fixes are the same kind.</p>
  <p><b>What SF's own results did.</b> Where SF tested a fix against comparison streets that passed a placebo check, with two years or more before and after, enough crashes to detect the study's effect and 2020 and 2021 left out, its result sets the middle and the study's middle sets the high. Where SF's test falls short of that, the study sets the middle and SF's result sets the low end where the studies were more hopeful:</p>
  <ul>${a.sf.map(s => `<li>${esc(s.fixes.join('; '))}: ${esc(s.what)}. ${s.mid != null ? 'Middle set to ' + (s.mid < 0 ? pct(-s.mid) + ' more crashes' : s.mid === 0 ? 'no effect' : pct(s.mid) + ' fewer') : 'Low end set to ' + (s.low < 0 ? pct(-s.low) + ' more crashes' : s.low === 0 ? 'no effect' : pct(s.low) + ' fewer')}.</li>`).join('')}</ul>
  <p><b>Done so far.</b> The share of the places a fix could go that SF already has (each fix's count, source and since-year are in its detail). Where that count covers the places a fix is priced on, its figures count only the places left, and the detail says when they don't; one at 90% or more is listed as already in place and is not ranked.</p>
  <p><b>Place and bike traffic stress.</b> ${a.tech.map(esc).join(' ')}</p>
  <p><b>Study terms.</b> ${a.glossary}</p>
  <p><b>Gaps.</b> ${a.computable} of ${a.fixes} fixes can be counted and ${a.ranked} ranked, so the stacks understate what a full package could do. The most common reasons a fix and group can't be counted:</p>
  <ul>${a.gaps.map(([t, n]) => `<li>${esc(t)}: ${n}</li>`).join('')}</ul>
  <p><b>Injury values.</b> ${a.values.map(v => v.u.startsWith('http') ? `<a href="${esc(v.u)}" target="_blank" rel="noopener">${esc(v.t)}</a>` : esc(v.t)).join('; ')}.</p>`;
  document.querySelectorAll('.aboutBody').forEach(b => b.innerHTML = h);
}

/* ---------- state in the address: tab, stack, count, step, grouping, group, kind of fix, fix ---------- */
function readHash() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (['stack', 'groups', 'rank'].includes(h)) { S.view = h; return; }
  const q = new URLSearchParams(location.hash.slice(1));
  if (['stack', 'groups', 'rank'].includes(q.get('v'))) S.view = q.get('v');
  // old links: s=area, corner (corner and corridor) and both
  const sOld = { area: 'a', corner: 'cr', both: 'acr' }, sq = sOld[q.get('s')] || q.get('s');
  if (D.stacks[sq]) S.stack = sq;
  if (['h', 'k', 'c'].includes(q.get('m'))) S.measure = q.get('m');
  if (BY[q.get('by')]) S.by = q.get('by');
  if (q.get('n') && +q.get('n') >= 1) S.step = Math.floor(+q.get('n')) - 1;
  if (D.grouping_order.some(([g]) => g === q.get('g'))) S.grouping = q.get('g');
  if (placeOk(q.get('d'))) S.dist = q.get('d');
  if (q.get('r')) S.group = q.get('r');
  if (D.levers.some(([k]) => k === q.get('l'))) S.lever = q.get('l');
  if (q.get('src') === 'none' || D.guides.some(([k]) => k === q.get('src'))) S.src = q.get('src');
  const fq = q.get('fix') || q.get('f'), fid = fq ? (BYSLUG(fq) || (F[fq] ? fq : null)) : null;
  if (q.get('fix')) S.view = 'rank';
  if (fid && F[fid] && !F[fid].removed) S.fix = F[fid].merged || fid;   // an id merged into another opens that card
  if (q.get('st')) { const ids = [];
    for (const i of q.get('st').split(',').map(BYSLUG)) if (i && canStack(i) && !ids.some(x => x === i || CONF.has(x + '|' + i))) ids.push(i);
    S.custom = ids.length ? ids : null; MEMO.clear(); }
}
function writeHash() {
  const q = new URLSearchParams();
  q.set('v', S.view); if (S.dist) q.set('d', S.dist); q.set('s', S.stack); q.set('m', S.measure); q.set('n', S.step + 1); q.set('g', S.grouping);
  if (S.group) q.set('r', S.group);
  if (S.lever !== 'all') q.set('l', S.lever);
  if (S.src !== 'all') q.set('src', S.src);
  if (S.by !== 'u') q.set('by', S.by);
  if (S.fix) q.set('f', SLUG(S.fix));
  // a slug is lower-case words and hyphens, so the stack's list needs no escaping and reads in the address
  const st = S.custom ? '&st=' + S.custom.map(SLUG).join(',') : '';
  try { history.replaceState(null, '', '#' + q.toString() + st); } catch (e) { /* a sandboxed frame may refuse; the page still works */ }
}

/* ---------- wiring ---------- */
function setView(v) { S.view = v; document.body.dataset.view = v;
  document.querySelectorAll('nav button').forEach(x => x.setAttribute('aria-pressed', x.dataset.view === S.view));
  document.querySelectorAll('.view, .ctl').forEach(x => x.classList.toggle('on', x.dataset.for === S.view)); }
document.querySelector('nav').onclick = e => { const b = e.target.closest('button'); if (!b) return; setView(b.dataset.view); render(); };
readHash();
applyDist();
const dsel = document.getElementById('distSel');
const opt = v => `<option value="${esc(v)}">${esc(v)}</option>`;
dsel.innerHTML = '<option value="">All of SF</option>' + `<optgroup label="Supervisor districts">${D.districts.map(opt).join('')}</optgroup>`
  + `<optgroup label="Neighborhoods">${D.nhoods.map(opt).join('')}</optgroup>`;
dsel.value = S.dist;
dsel.onchange = () => { S.dist = dsel.value; applyDist(); S.fix = null; S.group = null; render(); };
setView(S.view);
// three checkboxes; the stack is the union of the ticked scopes, and the last ticked box can't be cleared
const scopeBox = document.getElementById('scopeChecks');
const SCOPE_TIP = { a: 'Placed across a whole area: a law, a rule, a program or a network', c: 'Placed at chosen corners',
  r: 'Placed along chosen streets' };
scopeBox.innerHTML = [['a', 'Whole area'], ['c', 'Corner'], ['r', 'Street']].map(([v, t]) =>
  `<label title="${SCOPE_TIP[v]}, not how much is built"><input type="checkbox" value="${v}"${S.stack.includes(v) ? ' checked' : ''}> ${t}</label>`).join('');
scopeBox.onchange = e => { const on = [...scopeBox.querySelectorAll('input')].filter(x => x.checked).map(x => x.value).join('');
  if (!on) { e.target.checked = true; return; }
  S.stack = on; S.custom = null; S.step = 0; OPEN = -1; render(); };
chips('measureChips', [['c', 'Calm routes'], ['h', 'People hurt'], ['k', 'Killed or seriously hurt']], 'measure', () => { S.step = 0; OPEN = -1; render(); });
const gsel = document.getElementById('groupSel');
gsel.innerHTML = D.grouping_order.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('');
gsel.value = S.grouping;
gsel.onchange = () => { S.grouping = gsel.value; S.group = null; render(); };
const leverItems = [['all', 'All']].concat(D.levers.filter(([k]) => Object.keys(F).some(i => F[i].lever === k)));
if (!leverItems.some(([k]) => k === S.lever)) S.lever = 'all';
chips('leverChips', leverItems, 'lever', render);
const bsel = document.getElementById('bySel');
bsel.innerHTML = Object.entries(BY).map(([v, b]) => `<option value="${v}">${esc(b.label)}</option>`).join('');
bsel.value = S.by;
bsel.onchange = () => { S.by = bsel.value; S.fix = null; render(); };
const ssel = document.getElementById('srcSel');
const nOn = k => Object.keys(F).filter(i => k === 'none' ? !F[i].gl.length : F[i].gl.includes(k)).length;
ssel.innerHTML = [['all', 'All sources']].concat(D.guides, [['none', 'On no major list']])
  .map(([v, t]) => `<option value="${esc(v)}">${esc(t)}${v === 'all' ? '' : ` (${nOn(v)})`}</option>`).join('');
ssel.value = S.src;
ssel.onchange = () => { S.src = ssel.value; render(); };
const shareBtn = document.getElementById('share');
shareBtn.onclick = async () => { writeHash(); const u = location.href; let ok = false;
  try { await navigator.clipboard.writeText(u); ok = true; } catch (e) {
    const ta = document.createElement('textarea'); ta.value = u; document.body.appendChild(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch (e2) { ok = false; } ta.remove(); }
  shareBtn.textContent = ok ? 'Link copied' : 'Copy the address bar'; setTimeout(() => { shareBtn.textContent = 'Copy link'; }, 2000); };
// Add to my stack, from a fix's knowledge base entry
document.addEventListener('click', e => { const b = e.target.closest('.addbtn'); if (!b) return; addFix(b.dataset.add); setView('stack'); render(); });
// a link inside the page (a step's knowledge base entry) changes the address; follow it without a reload
function syncControls() {
  dsel.value = S.dist; gsel.value = S.grouping; bsel.value = S.by; ssel.value = S.src;
  [['measureChips', 'measure'], ['leverChips', 'lever']].forEach(([el, k]) => [...document.getElementById(el).children].forEach(c => c.setAttribute('aria-pressed', c.dataset.v === S[k])));
  scopeBox.querySelectorAll('input').forEach(x => { x.checked = S.stack.includes(x.value); });
}
window.addEventListener('hashchange', () => { readHash(); applyDist(); syncControls(); setView(S.view); render();
  if (S.view === 'rank' && phone()) { const r = document.querySelector('#mid tr.row.sel'); if (r) r.scrollIntoView({ block: 'center' }); } });
// crash groups aren't counted by neighborhood, so on that tab the picker offers only what changes it
function pickerFor() { const g = document.getElementById('distSel').querySelector('optgroup[label="Neighborhoods"]'); if (g) g.disabled = S.view === 'groups' && !isN(S.dist); }
// the side files the view on screen needs: the place's, the grouping's, and a stack the reader edited, its cells and
// cuts citywide (a place's are in its file) and, for the Calm routes count, its fixes' calm gains
function needs() {
  const u = [];
  if (S.dist) u.push(U.place(S.dist));
  if (S.view === 'groups') { u.push(U.group(S.grouping)); if (S.dist && !isN(S.dist)) u.push(U.dgroup(S.grouping, S.dist)); }
  if (S.view === 'stack' && S.custom) {
    if (!S.dist) { u.push(U.cells); for (const i of S.custom) if (CUTSET.has(i)) u.push(U.cuts(i)); }
    if (S.measure === 'c') for (const i of S.custom) if (CALMSET.has(i)) u.push(U.calm(i));
  }
  return u;
}
const ready = () => (!S.dist || DDfor === S.dist) && needs().every(u => CACHE.has(u));
// while a view's files load, the view dims and says so; a tap still shows at once
let WAIT = 0;
function busy(st) { document.body.classList.toggle('wait', st === 1);
  document.getElementById('loadNote').textContent = st === 1 ? 'Loading…' : st === 2 ? "This view's data didn't load. Reload the page to try again." : ''; }
function render() {
  pickerFor();
  if (S.dist && DDfor !== S.dist && CACHE.has(U.place(S.dist))) applyDist();
  const miss = needs().filter(u => !CACHE.has(u));
  if (miss.length) { const n = ++WAIT; busy(1);
    Promise.all(miss.map(load)).then(() => { if (n === WAIT) render(); }, () => { if (n === WAIT) busy(2); });
    return; }
  WAIT++; busy(0);
  if (S.view === 'stack') { drawStack(); drawBudgets(); drawSteps(false); } else if (S.view === 'groups') drawGroups(); else drawRank(); writeHash(); }
about(); render();
let rt, lastW = window.innerWidth; window.addEventListener('resize', () => { if (window.innerWidth === lastW) return; lastW = window.innerWidth; clearTimeout(rt); rt = setTimeout(render, 120); });
</script>
</body>
</html>
"""


# What the page reads only when a view needs it, so a phone loads the first view alone (Bryan, 2026-12-05: "Every page
# on site must work quickly on mobile and every interaction needs to feel smooth"). split_data() moves each of these out
# of the page's inline data into a file of its own beside the page; a single-file build inlines the same files.
DETAIL = ("opp", "dep", "img")  # a fix's opposition, deployment record and photo: drawn only in its open entry
REF_UNREAD = ("mech",)  # a source row's fields the page never reads, left out of its files
B62 = "0123456789abcdefghijklmnopqrstuvwxyz" + "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
IMAGE_EXT = {"image/webp": "webp", "image/svg+xml": "svg", "image/jpeg": "jpg", "image/png": "png"}


def dumps(x):
    return json.dumps(x, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def slug_of(name):
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def decode_cuts(f):
    """A fix's packed cuts from fix-cells.json as the page's cutsOf() decodes them: the cells with a nonzero cut, in
    order, and each one's cut row."""
    w, k = f["w"], f["k"]
    idx = [B62.index(k[i]) if w == 1 else B62.index(k[i]) * 62 + B62.index(k[i + 1]) for i in range(0, len(k), w)]
    cells = list(range(len(idx)))
    if f.get("c") is not None:
        cells, p = [], -1
        for g in f["c"]:
            p += g
            cells.append(p)
    out = []
    for j, ci in enumerate(cells):
        t = f["v"][idx[j]]
        if any(t):
            out.append((ci, t))
    return out


def gaps(xs):
    out, p = [], -1
    for x in xs:
        out.append(x - p)
        p = x
    return out


def place_file(cells, cuts, field, index):
    """A place's cells and every fix's cuts on them, with each fix's people hurt over all its cells: all the page needs
    to recount a district or neighborhood (cellFx(), customSteps()). Cells are [gap to its index in fix-cells.json,
    then the cell]; a fix's cuts are c, gaps between its cells' positions in that list, and i, each one's row in v."""
    keep = [i for i, c in enumerate(cells) if c[field] == index]
    inside = {ci: j for j, ci in enumerate(keep)}
    out, total = {}, {}
    for fid, cu in sorted(cuts.items()):
        t = 0
        for ci, _ in cu:
            t += cells[ci][0]
        total[fid] = t
        rows, at, c_, i_ = [], {}, [], []
        for ci, v in cu:
            if ci not in inside:
                continue
            key = tuple(v)
            if key not in at:
                at[key] = len(rows)
                rows.append(v)
            c_.append(inside[ci])
            i_.append(at[key])
        out[fid] = {"c": gaps(c_), "i": i_, "v": rows}
    return {"cells": [[g] + cells[i] for g, i in zip(gaps(keep), keep)], "cuts": out, "all": total}


CAR_RULES = ("isa-new-vehicles-mandate", "aeb-fleet-and-mandate")


def grouped_headline():
    """grouped-headline.py, for what other groupings of the fixes would give."""
    spec = importlib.util.spec_from_file_location("grouped_headline", os.path.join(os.path.dirname(os.path.abspath(__file__)), "grouped-headline.py"))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


def split_data(data):
    """The page's data as what its first view needs, inline, and side files keyed by their path beside the page.

    Inline: every fix's figures and text but its DETAIL fields, the stacks, budgets and About. Side files, each fetched
    when a view draws it: fix/<slug>.json (an open Knowledge Base entry), groups/<grouping>.json with the source rows
    its fixes cite, groups/<grouping>/<district>.json, place/<place>.json (a district's counts and every place's crash
    cells and cuts), cells.json and cuts/<slug>.json (a stack the reader edits, citywide) and calm/<slug>.json (its calm
    routes). check_split() proves they put back together to the data."""
    files = {}
    fx = data["fixes"]
    slug = lambda fid: fx[fid]["slug"] if fid in fx and fx[fid].get("slug") else fid  # noqa: E731
    core = {k: v for k, v in data.items() if k not in ("groupings", "refs", "dist", "cells", "cb", "fixes")}
    core["fixes"] = {fid: {k: v for k, v in f.items() if k not in DETAIL} for fid, f in fx.items()}
    for fid, f in fx.items():
        d = {k: f[k] for k in DETAIL if k in f}
        if d:
            files["fix/%s.json" % slug(fid)] = d
    places = list(data["districts"]) + list(data["nhoods"])
    core["pf"] = {p: slug_of(p) for p in places}
    if len(set(core["pf"].values())) != len(places):
        raise SystemExit("fix-explorer: two places share a file name")
    # crash groups: a grouping's rows, the source rows any of its fixes cite there or in a district, and each
    # district's own counts
    refs = data["refs"]
    for gid, rows in data["groupings"].items():
        want = set()
        for r in rows:
            for x in r["fixes"]:
                want.add(x["r"] if x.get("why") else "%s:%s" % (x["id"], x["r"]))
        for d in data["districts"]:
            for row in data["dist"][d]["groupings"][gid]:
                for x in row[3]:
                    want.add("%s:%s" % (x[0], x[8]))
        files["groups/%s.json" % gid] = {"rows": rows, "refs": {k: {f: v for f, v in refs[k].items() if f not in REF_UNREAD}
                                                                for k in sorted(want) if k in refs}}
        for d in data["districts"]:
            files["groups/%s/%s.json" % (gid, core["pf"][d])] = data["dist"][d]["groupings"][gid]
    cells = data["cells"]["cells"]
    h = 0
    for c in cells:
        h += c[0]
    core["cells"] = {"years": data["cells"]["years"], "n": len(cells), "h": h, "ids": sorted(data["cells"]["fixes"])}
    files["cells.json"] = cells
    cuts = {}
    for fid, f in data["cells"]["fixes"].items():
        files["cuts/%s.json" % slug(fid)] = f
        cuts[fid] = decode_cuts(f)
    for j, p in enumerate(places):
        isd = j < len(data["districts"])
        pf = place_file(cells, cuts, 2 if isd else 3, j if isd else j - len(data["districts"]))
        pf["d"] = {k: v for k, v in data["dist"][p].items() if k != "groupings"} if isd else None
        files["place/%s.json" % core["pf"][p]] = pf
    core["cb"] = {k: v for k, v in data["cb"].items() if k != "f"}
    core["cb"]["ids"] = sorted(data["cb"]["f"])
    for fid, f in data["cb"]["f"].items():
        files["calm/%s.json" % slug(fid)] = f
    if len(set(k for k in files if k.startswith(("fix/", "cuts/", "calm/")))) != \
            sum(1 for k in files if k.startswith(("fix/", "cuts/", "calm/"))):
        raise SystemExit("fix-explorer: two fixes share a file name")
    check_split(data, core, files)
    return core, files


def check_split(data, core, files):
    """The inline data and the side files put back together are the page's data, every field of it; the place files
    hold exactly each fix's cuts on that place's cells. Stops the build otherwise."""
    pf = core["pf"]
    fx = {}
    for fid, f in core["fixes"].items():
        fx[fid] = dict(f, **files.get("fix/%s.json" % (f.get("slug") or fid), {}))
    back = {k: v for k, v in core.items() if k not in ("pf", "cells", "cb", "fixes")}
    back["fixes"] = fx
    back["groupings"] = {g: files["groups/%s.json" % g]["rows"] for g, _ in data["grouping_order"]}
    back["refs"] = {}
    for g, _ in data["grouping_order"]:
        back["refs"].update(files["groups/%s.json" % g]["refs"])
    back["dist"] = {d: dict(files["place/%s.json" % pf[d]]["d"], groupings={g: files["groups/%s/%s.json" % (g, pf[d])]
                    for g, _ in data["grouping_order"]}) for d in data["districts"]}
    slug = lambda fid: data["fixes"][fid].get("slug") or fid  # noqa: E731
    back["cells"] = {"cells": files["cells.json"], "years": core["cells"]["years"],
                     "fixes": {fid: files["cuts/%s.json" % slug(fid)] for fid in core["cells"]["ids"]}}
    back["cb"] = dict({k: v for k, v in core["cb"].items() if k != "ids"},
                      f={fid: files["calm/%s.json" % slug(fid)] for fid in core["cb"]["ids"]})
    unused = sorted(set(data["refs"]) - set(back["refs"]))
    # a source row no shown fix row points at (a fix under MIN_SHOWN in every row) is never read by the page
    data = dict(data, refs={k: {f: v for f, v in r.items() if f not in REF_UNREAD} for k, r in data["refs"].items()
                            if k not in unused})
    if set(data) != set(back) or set(data["groupings"]) != set(back["groupings"]):
        raise SystemExit("fix-explorer: the split page lost a part of its data")
    for k in data:
        if dumps(data[k]) != dumps(back[k]):
            raise SystemExit("fix-explorer: the split page's %s doesn't put back together" % k)
    cells = data["cells"]["cells"]
    for j, p in enumerate(list(data["districts"]) + list(data["nhoods"])):
        field, index = (2, j) if j < len(data["districts"]) else (3, j - len(data["districts"]))
        got = files["place/%s.json" % pf[p]]
        idx, at = [], -1
        for c in got["cells"]:
            at += c[0]
            idx.append(at)
            if c[1:] != cells[at]:
                raise SystemExit("fix-explorer: %s's cells don't match fix-cells.json" % p)
        if idx != [i for i, c in enumerate(cells) if c[field] == index]:
            raise SystemExit("fix-explorer: %s's cells don't match fix-cells.json" % p)
        for fid, f in data["cells"]["fixes"].items():
            want = [(ci, t) for ci, t in decode_cuts(f) if cells[ci][field] == index]
            g, at, back_ = got["cuts"][fid], -1, []
            for d, i in zip(g["c"], g["i"]):
                at += d
                back_.append((idx[at], g["v"][i]))
            if back_ != want:
                raise SystemExit("fix-explorer: %s's cuts in %s don't match fix-cells.json" % (fid, p))
            t = 0
            for ci, _ in decode_cuts(f):
                t += cells[ci][0]
            if got["all"][fid] != t:
                raise SystemExit("fix-explorer: %s's people hurt in all its cells is off in %s's file" % (fid, p))


def image_files(files):
    """Each fix's photo or map as an image file beside the page, in place of the data URI a single-file page inlines."""
    out = {}
    for path, d in list(files.items()):
        im = d.get("img") if path.startswith("fix/") and isinstance(d, dict) else None
        if not im or not im["u"].startswith("data:"):
            continue
        head, b64 = im["u"].split(",", 1)
        mime = head[5:].split(";")[0]
        name = "img/%s.%s" % (path[4:-5], IMAGE_EXT[mime])
        out[name] = base64.b64decode(b64)
        files[path] = dict(d, img=dict(im, u=name))
    return out


# The site publishes only site/, and site/scripts/check-public.mjs fails a file there that names a working note of the
# research repo ("notes/", "topics/" and the like, wherever they appear) or a person who asked for a choice. Fix records
# cite those notes by path, and a few name who chose, so the site's copy says what they are instead; the single file
# keeps them as written. IIHS's old /topics/ addresses redirect (301) to /research-areas/, so the site links there.
SITE_SCRUB = [
    (re.compile(r"(?:(?:repo )?note )?research/notes/[\w./-]*[\w]"), "an SF Works research note"),
    (re.compile(r"https?://(?:www\.)?iihs\.org/topics/bibliography/"), "https://www.iihs.org/research-areas/bibliography/"),
    (re.compile(r"\bBryan chose\b"), "We chose"),
    (re.compile(r"\(Bryan, (\d{4}-\d{2}-\d{2})\)"), r"(\1)"),
]
SITE_PRIVATE = re.compile(r"\b(?:notes|topics|proposals|digests)/|\bBryan\b")


def site_scrub(t):
    for pat, to in SITE_SCRUB:
        t = pat.sub(to, t)
    return t


def site_text(t):
    t = site_scrub(t)
    m = SITE_PRIVATE.search(t)
    if m:
        raise SystemExit("fix-explorer: the site's copy still names %r" % t[max(0, m.start() - 40):m.end() + 40])
    return t


def site_core(core):
    """The inline data as the site publishes it: an About source whose web address check-public.mjs would read as a
    private path (ITE's /technical-resources/topics/...) is left out of the list, and the run names it."""
    c = json.loads(dumps(core))
    keep = [x for x in c["about"]["calm_sources"] if not SITE_PRIVATE.search(site_scrub(x["u"]))]
    for x in c["about"]["calm_sources"]:
        if x not in keep:
            print("fix-explorer: the site's About leaves out %s (%s): its address has a path check-public.mjs flags"
                  % (x["t"], x["u"]))
    c["about"]["calm_sources"] = keep
    return c


def write_site(site_dir, page, core, files, images):
    """The page and its side files under site_dir, the folders it owns cleared first so a fix or place that goes
    leaves no file behind."""
    for sub in ("fix", "groups", "place", "cuts", "calm", "img"):
        shutil.rmtree(os.path.join(site_dir, sub), ignore_errors=True)
    os.makedirs(site_dir, exist_ok=True)
    out = {"page.html": site_text(page).encode("utf-8")}
    out.update({p: site_text(dumps(v)).encode("utf-8") for p, v in files.items()})
    out.update(images)
    for p, b in sorted(out.items()):
        full = os.path.join(site_dir, p)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "wb") as f:
            f.write(b)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--profiles", default=DEFAULT_PROFILES, help="folder with fix-map.json, fix-reach.json, results.json")
    ap.add_argument("--out", default=None, help="output HTML (default <profiles>/fix-explorer.html)")
    ap.add_argument("--site", nargs="?", const=os.path.join(ROOT, "site", "data", "fix-explorer"), default=None,
                    help="also write the page for the site, its side files beside it (default site/data/fix-explorer)")
    a = ap.parse_args()
    data = for_readers(build(a.profiles))
    core, files = split_data(data)
    # the date the crash data was read, which the site lists as the page's "Data updated"
    core["read_on"] = load(os.path.join(a.profiles, "results.json"))["inputs_read_on"]
    esc = lambda x: dumps(x).replace("</", "<\\/")  # noqa: E731
    out = a.out or os.path.join(a.profiles, "fix-explorer.html")
    # the single file: the side files inline too, so it opens with no network (a board mockup's frame can't fetch)
    page = PAGE.replace("__DATA__", esc(core)).replace("__FILES__", esc(files))
    with open(out, "w", encoding="utf-8") as f:
        f.write(page)
    print("wrote %s (%d bytes, %d fixes, %d ranked)" % (os.path.relpath(out, ROOT) if out.startswith(ROOT) else out,
                                                     len(page.encode("utf-8")), len(data["fixes"]), len(data["ranking"])))
    if a.site:
        images = image_files(files)
        site_page = PAGE.replace("__DATA__", esc(site_core(core))).replace("__FILES__", "{}")
        wrote = write_site(a.site, site_page, core, files, images)
        print("wrote %s: page.html (%d bytes inline data) and %d side files (%d bytes)" % (
            os.path.relpath(a.site, ROOT) if a.site.startswith(ROOT) else a.site, len(site_page.encode("utf-8")),
            len(wrote) - 1, sum(len(b) for p, b in wrote.items() if p != "page.html")))


if __name__ == "__main__":
    sys.exit(main())
