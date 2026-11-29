#!/usr/bin/env python3
"""Add a clean make, model, estimated curb weight and estimated height to every row of DataSF's crash parties and victims tables.

    python3 pipeline/crash-augment/vehicles/vehicle-fields.py            # build from the cached DataSF reads
    python3 pipeline/crash-augment/vehicles/vehicle-fields.py --update   # first re-read any table DataSF changed
    python3 pipeline/crash-augment/vehicles/vehicle_checks.py            # the checks alone, on the built files

INPUTS. Three DataSF tables, from the held copy ../crash_tables.py keeps (data/socrata-cache/crash-augment/,
gitignored): parties 8gtc-pjc6 and victims nwes-mmgh, for their vehicle_make, vehicle_year, stwd_vehicle_type and
party_type; and crashes ubvf-ztfx, for its case ids and dates. NHTSA's vPIC API names the makes and
models and gives curb weights and overall heights (vehicle_vpic.py, cached under .cache/crash-augment/vpic/).

--update first brings that held copy up to date (crash_tables.refresh: DataSF's `rowsUpdatedAt`, then only the
rows whose `data_updated_at` moved, recorded as "crash-augment:<id>" in data/pipeline-state/sources.json), unless
CRASH_TABLES_HELD is set because ../crash-augment.py already did. vPIC is asked only for makes and model years it
has not answered before, so a rerun with no new data makes no network call at all.

OUTPUTS, in .cache/crash-augment/vehicles/ (gitignored; CRASH_AUGMENT_VEHICLES_OUT moves it), sorted by
key, with no run stamps:

  parties-vehicles.csv   one row per parties row, keyed by unique_id
  victims-vehicles.csv   one row per victims row, keyed by unique_id (victim_id beside it)
  crashes-vehicles.csv   one row per crash, keyed by case_id_pkey: its moving and parked motor vehicles and the heaviest,
                         with that heaviest vehicle's height and front-end height
  inputs.json            each input's row count and the content hash of the held copy it read (crash_tables.info),
                         which the checks hold the outputs to

and, committed beside this script because they are small and are what a reviewer reads:

  make-model-lookup.csv  every distinct vehicle_make string, as the parser keys it, with the clean make
                         and model it reads and the rows that carry it
  body-type-averages.json  the body-type fallback weights and heights, and the rows each is averaged over
  match-summary.json     how many rows and distinct strings each match method covers

THE NEW COLUMNS (parties and victims alike; a victim's columns describe the vehicle the victim was in or
on, read from the victim row's own party fields):

  vehicle_make_clean           vPIC's make name, e.g. TOYOTA, MERCEDES-BENZ; empty when not recognised
  vehicle_model_clean          vPIC's model name, e.g. Highlander, F-150, Model 3; empty when not named
  estimated_vehicle_weight_lb  curb weight in pounds, rounded to the pound; empty when there is no source
  vehicle_match_method         how the weight was found:
      exact_make_model_year    mean curb weight of the model's trims in its model year
      model_10yr_avg           the model with no usable year: mean over the ten model years ending at the
                               crash year, or, when a year is given but Transport Canada has no trims
                               for it, over the ten model years around it (year-5 to year+4)
      type_typical             a motorcycle, scooter, moped, full-size van or medium or heavy truck with no model weight: the
                               typical curb weight of its type or GVWR class (vehicle_class.py,
                               type-typical-weights.csv, which cites the spec sheets and NRC 2010 Table 2-1)
      body_type_avg            no model weight: the mean of every exact_make_model_year weight among
                               parties rows of the same light body type (body-type-averages.json). The body
                               type is the text's own where it names one (CHEVROLET/PK is a pickup) or the model
                               is a minivan (MINIVAN_MODELS), else the officer's
      unmatched                no weight, for the reason given
      not_applicable           a pedestrian, a bicyclist, or a non-motor body type; its make and model
                               are left empty too, since vPIC lists no bicycles
  vehicle_match_reason         why a row fell back or has no weight; empty for exact_make_model_year
  vehicle_body_type_clean      stwd_vehicle_type with its typos folded ("Passenge Car" is Passenger Car)
  estimated_vehicle_height_in  overall height in inches, to a tenth, from Transport Canada's `OH`; empty when
                               there is no source
  vehicle_height_match_method  how the height was found, by the same methods and the same rules as the weight:
                               the model's trims in its model year, the ten-year window, the mean exact height
                               of the light body type, unmatched or not_applicable. It differs from
                               vehicle_match_method only where Transport Canada gives one figure and not the
                               other for a model and year. A row whose weight conflicts with its body type has
                               no height either, and a two-wheeled or heavy row gets a height only when it got
                               a weight to check it against
  vehicle_class                light vehicle, full-size van, motorcycle or scooter, medium truck (3-6), heavy truck (7-8), bus,
                               or construction or heavy equipment (no weight); empty when nothing says which
  vehicle_gvwr_class           a truck's GVWR class, 3 to 8, read from the maker's page (vehicle-classes.csv);
                               vPIC gives GVWR only when it decodes a VIN, which the tables do not carry
  estimated_front_end_height_in  front-end height in inches, to a tenth: Transport Canada's overall height OH less
                               its side glass height C less 6 cm. The measure is Justin Tyndall's, "Pedestrian
                               deaths and large vehicles", UHERO Working Paper 2024-1 (p. 7), later in Economics of
                               Transportation 37 (2024): https://uhero.hawaii.edu/wp-content/uploads/2024/01/UHEROwp2401.pdf
  vehicle_front_end_match_method  how it was found, by the height's steps; the body-type average only beside a
                               body-type average height

Nothing is guessed. A string the parser cannot read stays empty with its reason, and a body type with no
average (motorcycles, buses, heavy trucks, which Transport Canada does not measure) stays unmatched.
After every build the checks in vehicle_checks.py run on the new files before they replace the old
ones; a failing check leaves the previous build in place and exits 1.
"""

import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import collections
import concurrent.futures as cf
import csv
import io
import json
import os
import re
import shutil
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))  # crash_tables.py, the held DataSF tables every lane reads
import vehicle_class  # noqa: E402
import vehicle_parse  # noqa: E402
import vehicle_vpic  # noqa: E402
import vehicle_weight  # noqa: E402

OUT = os.environ.get("CRASH_AUGMENT_VEHICLES_OUT") or os.path.join(paths.ROOT, ".cache", "crash-augment", "vehicles")
LOOKUP = os.path.join(HERE, "make-model-lookup.csv")
BODY_AVG = os.path.join(HERE, "body-type-averages.json")
SUMMARY = os.path.join(HERE, "match-summary.json")

PARTIES, VICTIMS, CRASHES = "8gtc-pjc6", "nwes-mmgh", "ubvf-ztfx"
VEHICLE_COLS = ["unique_id", "case_id_pkey", "party_number_ckey", "party_type", "collision_datetime",
                "vehicle_year", "vehicle_make", "stwd_vehicle_type"]
SELECT = {PARTIES: ",".join(VEHICLE_COLS), VICTIMS: ",".join(VEHICLE_COLS + ["victim_id"]),
          CRASHES: "case_id_pkey,collision_datetime"}

NEW_COLS = ["vehicle_make_clean", "vehicle_model_clean", "estimated_vehicle_weight_lb", "vehicle_match_method",
            "vehicle_match_reason", "vehicle_body_type_clean", "estimated_vehicle_height_in", "vehicle_height_match_method",
            "vehicle_class", "vehicle_gvwr_class", "estimated_front_end_height_in", "vehicle_front_end_match_method"]
PARKED = "Parked Vehicle"  # the party_type of a parked car, left out of the crash rollup's moving vehicles
PARTY_OUT = ["unique_id", "case_id_pkey", "party_number_ckey"] + NEW_COLS
VICTIM_OUT = ["unique_id", "victim_id", "case_id_pkey", "party_number_ckey"] + NEW_COLS
CRASH_OUT = ["case_id_pkey", "motor_vehicle_parties", "parked_vehicle_parties", "vehicles_with_weight",
             "heaviest_vehicle_weight_lb", "heaviest_vehicle_make_clean", "heaviest_vehicle_model_clean",
             "heaviest_vehicle_height_in", "heaviest_vehicle_front_end_height_in"]
METHODS = ("exact_make_model_year", "model_10yr_avg", "type_typical", "body_type_avg", "unmatched", "not_applicable")
WEIGHED = METHODS[:4]

# stwd_vehicle_type spellings folded into one, so a typo does not make its own body type.
BODY_SPELLINGS = {"Passenge Car": "Passenger Car", "Sports Utility Vehicle": "Sport Utility Vehicle",
                  "Sport Utility Vehicleicle": "Sport Utility Vehicle", "Minvian": "Minivan",
                  "Other Commerical": "Other Commercial"}
# The light body types a body-type average may stand in for. Heavier types (buses, tractors, two-axle trucks)
# and motorcycles get no average: Transport Canada measures neither, so an average of the light vehicles
# that happen to be coded that way would be a guess.
LIGHT_BODY = ("Passenger Car", "Sport Utility Vehicle", "Pickup or Panel Truck", "Minivan", "Police Car",
              "Passenger Car with Trailer", "Pickup or Panel Truck with Trailer")
BODY_AVG_MIN_ROWS = 100
# A body word in the text names the body type whose average a row with no model weight takes, over the officer's
# (vehicle_parse.body_named). A full-size van, scooter or moped is classed and weighed by type instead.
TEXT_BODY = {"pickup": "Pickup or Panel Truck", "minivan": "Minivan", "suv": "Sport Utility Vehicle"}
# Minivan models, which take the Minivan average when Transport Canada has no trims for their year whatever the
# officer's body type (a 1990s DODGE/CARAVAN coded Passenger Car).
MINIVAN_MODELS = {"DODGE": {"Caravan", "Grand Caravan", "Caravan/Grand Caravan"}, "CHRYSLER": {"Town and Country", "Voyager", "Caravan", "Grand Caravan"},
                  "PLYMOUTH": {"Voyager", "Grand Voyager"}, "TOYOTA": {"Sienna", "Previa"}, "HONDA": {"Odyssey"},
                  "NISSAN": {"Quest"}, "KIA": {"Sedona", "Carnival"}, "FORD": {"Windstar", "Freestar"},
                  "MERCURY": {"Villager"}, "CHEVROLET": {"Venture", "Uplander", "Lumina APV"}, "MAZDA": {"MPV"}}
# Two-wheelers and heavy vehicles, whose weight a light-vehicle model cannot be: Transport Canada's trims are
# cars, SUVs, vans and pickups, so a motorcycle-coded row read as a car model is a conflict, and so is a
# bus or tractor read as something under HEAVY_FLOOR_LB. Those rows are left unmatched and say so.
TWO_WHEEL_BODY = ("Motorcycle", "Motor Driven Cycle/Scooter", "Moped", "Police Motorcycle", "Motorized Bicycle")
HEAVY_BODY = ("Other Bus", "Public Transit Authority", "School Bus", "Tour Bus", "Truck or Truck Tractor",
              "Truck or Truck Tractor with Trailer", "Semi", "Two Axle Truck", "Three or More Axle Truck",
              "Two Axle Tank Truck", "Three Axle Tank Truck", "Fire Truck", "Truck Tractor", "Paratransit",
              "Motor Home", "Two Axle Tow Truck", "Three Axle Tow Truck")
TWO_WHEEL_MAX_LB = 1500
HEAVY_FLOOR_LB = 3000
def paren_body(raw):
    """"moped" or "scooter" when the officer put it in parentheses (MALAGA (MOPED)), which the parser drops."""
    m = re.search(r"\((MOPED|SCOOTER)\)", (raw or "").upper())
    return m.group(1).lower() if m else None


E_MOTO = {"TALARIA", "SURRON"}  # electric dirt bikes: a two-wheeler with a motorcycle's speed, whatever the body type
NON_MOTOR_PARTY = {"Pedestrian": "party is a pedestrian", "Bicyclist": "party is a bicyclist"}
NON_MOTOR_BODY = {"Pedestrian", "Bicycle", "Electric Bicycle", "Misc. Non-Motor Vehicle",
                  "Go-ped, ZIP Electric Scooter, Motorboard", "Electrically Motorized Board"}
# Probe years: a make with no Canadian trims in any of these is not asked year by year.
PROBE_YEARS = (1995, 2005, 2012, 2018, 2023)
LIGHT_TYPES = {"car", "truck", "multipurpose passenger vehicle (mpv)"}
THREADS = 1


# ---- reading DataSF ------------------------------------------------------------------------------------

def read_tables(update):
    """{fxf: (rows, content_sha, read_on)} for the three tables, from the held copy that ../crash_tables.py keeps.

    With --update the held copy is first brought up to date (crash_tables.refresh), unless CRASH_TABLES_HELD is set,
    which ../crash-augment.py sets after refreshing it once, so every lane builds on the same read."""
    import crash_tables  # ../, on the path below
    if update and not os.environ.get("CRASH_TABLES_HELD"):
        crash_tables.refresh(update=True)
    out = {}
    for name, fxf in (("parties", PARTIES), ("victims", VICTIMS), ("crashes", CRASHES)):
        rows = crash_tables.rows(name, columns=SELECT[fxf].split(","))
        meta = crash_tables.info(name)
        out[fxf] = (rows, meta["content_sha"], meta["read_on"])
        print("  %s: %d rows held, read %s (held copy %s, DataSF rowsUpdatedAt %s)" % (
            fxf, len(rows), meta["read_on"], meta["content_sha"], meta["rowsUpdatedAt"]))
    return out


# ---- the parts ------------------------------------------------------------------------------------------

def body_type(row):
    b = " ".join((row.get("stwd_vehicle_type") or "").split())
    return BODY_SPELLINGS.get(b, b)


def crash_year(row):
    try:
        return int((row.get("collision_datetime") or "")[:4])
    except ValueError:
        return None


def model_year(row):
    """The vehicle_year as a four-digit model year no later than the year after the crash, else None."""
    y = (row.get("vehicle_year") or "").strip()
    if len(y) != 4 or not y.isdigit():
        return None
    y, cy = int(y), crash_year(row)
    return y if 1900 <= y <= (cy + 1 if cy else 9999) else None


class Vpic(object):
    """The vPIC answers the build needs, fetched in parallel the first time and read from cache after."""

    def __init__(self, api=vehicle_vpic):
        self.api = api
        self._models, self._specs, self._heights, self._moto, self._fronts = {}, {}, {}, {}, {}
        self._makes = None

    def makes(self):
        if self._makes is None:
            self._makes = self.api.makes()
        return self._makes

    def prefetch_models(self, makes):
        todo = sorted(m for m in set(makes) if m not in self._models)
        with cf.ThreadPoolExecutor(THREADS) as ex:
            for m, res in zip(todo, ex.map(self.api.models, todo)):
                self._models[m] = res

    def models(self, make):
        if make not in self._models:
            self._models[make] = self.api.models(make)
        return self._models[make]

    def front_ends(self, make, year):
        """[(trim, front-end height in inches)]: OH less C less 6 cm, from the same vPIC answer as specs()."""
        if (make, year) not in self._fronts:
            self._fronts[(make, year)] = self.api.canadian_specs(make, year, "FE")
        return self._fronts[(make, year)]

    def moto_models(self, make):
        """vPIC's motorcycle model names for a make it lists as a motorcycle maker; empty for any other make."""
        if make not in self._moto:
            self._moto[make] = self.api.models_for_type(make, "motorcycle") if "motorcycle" in self.makes().get(make, ()) else set()
        return self._moto[make]

    def prefetch_specs(self, pairs):
        todo = sorted(p for p in set(pairs) if p not in self._specs)
        with cf.ThreadPoolExecutor(THREADS) as ex:
            for p, res in zip(todo, ex.map(lambda p: self.api.canadian_specs(*p), todo)):
                self._specs[p] = res

    def specs(self, make, year):
        if (make, year) not in self._specs:
            self._specs[(make, year)] = self.api.canadian_specs(make, year)
        return self._specs[(make, year)]

    def heights(self, make, year):
        """[(trim, overall height in inches)], read from the same vPIC answer as specs(), so no new request
        once prefetch_specs has asked for the make and year."""
        if (make, year) not in self._heights:
            self._heights[(make, year)] = self.api.canadian_specs(make, year, "OH")
        return self._heights[(make, year)]


# Chrysler sold the Ram pickups as Dodges to model year 2010 and as Rams from 2011, and vPIC and Transport Canada
# file them that way: a 2018 "DODGE/RAM1500" is a Ram 1500, and a 2005 "RAM/1500" a Dodge Ram 1500.
RAM_FIRST_YEAR = 2011
RAM_NUMBERS = ("1500", "2500", "3500", "4500", "5500")
RAM_MAKES = {"DODGE", "RAM"}


def era(make, model, year):
    """(make, model) as vPIC files the model in that model year; unchanged without a year or outside the Ram."""
    if year is None or not model:
        return make, model
    if make == "DODGE" and model.startswith("Ram ") and model[4:] in RAM_NUMBERS and year >= RAM_FIRST_YEAR:
        return "RAM", model[4:]
    if make == "RAM" and model in RAM_NUMBERS and year < RAM_FIRST_YEAR:
        return "DODGE", "Ram " + model
    return make, model


def ten_years(row, year):
    """The model years the ten-year average spans for this row, given its usable model year or None."""
    if year is not None:
        return range(year - 5, year + 5)
    cy = crash_year(row)
    return range(cy - 9, cy + 1) if cy else range(0)


def load_parents(path=vehicle_parse.MODEL_ALIASES):
    """{make: {model: parent}} from model-aliases.csv's parent column: a sub-model whose trims also count for its parent."""
    out = collections.defaultdict(dict)
    with open(path, encoding="utf-8", newline="") as fh:
        for r in csv.DictReader(fh):
            if (r.get("parent") or "").strip():
                out[r["make"].strip().upper()][r["model"].strip()] = r["parent"].strip()
    return dict(out)


# ---- the build ------------------------------------------------------------------------------------------

def build(tables, vpic=None, log=print):
    """Every output, as {name: text}. `tables` is {fxf: (rows, content_sha, read_on)}; `vpic` a Vpic."""
    vpic = vpic or Vpic()
    parties, victims, crashes = (tables[f][0] for f in (PARTIES, VICTIMS, CRASHES))
    rows_all = list(parties) + list(victims)

    # 1. Parse every distinct string once.
    raw_n = collections.Counter(r.get("vehicle_make") or "" for r in parties)
    raw_v = collections.Counter(r.get("vehicle_make") or "" for r in victims)
    keys = {s: vehicle_parse.lookup_key(s) for s in set(raw_n) | set(raw_v)}
    probe = vehicle_parse.Matcher(vpic.makes(), lambda m: set())
    exact = collections.Counter()
    for s, n in raw_n.items():
        k = keys[s]
        if k and "/" not in k and " " not in k:
            hit = probe.find_make([k])
            if hit and hit[2] != "fuzzy":
                exact[hit[0]] += n
    common = sorted(m for m, n in exact.items() if n >= vehicle_parse.COMMON_MAKE_ROWS)
    makes_hit = set()
    for k in set(keys.values()):
        segs = [seg.split(" ") for seg in k.split("/") if seg]
        while len(segs) > 1 and all(vehicle_parse.squash(w) in vehicle_parse.GENERIC for w in segs[0]):
            segs = segs[1:]
        if segs:
            hit = probe.find_make(segs[0]) or (probe.find_make(segs[0][:1]) if segs[0] else None)
            if hit:
                makes_hit.add(hit[0])
    for a in probe.aliases.values():
        makes_hit.add(a[0])
    vpic.prefetch_models(makes_hit)
    classes = vehicle_class.Classes()
    micro_brands = vehicle_class.load_brands()
    matcher = vehicle_parse.Matcher(vpic.makes(), vpic.models, common_makes=common,
                                    moto_models_for=vpic.moto_models, extra_models=classes.model_names)
    parsed = {k: matcher.parse_key(k) for k in sorted(set(keys.values()))}
    log("  parsed %d distinct strings (%d keys); %d makes asked of vPIC" % (len(keys), len(parsed), len(makes_hit)))

    # 2. Ask Transport Canada for each (make, model year) a row needs, makes with any trims only.
    def names_for(make):
        """{model: names it goes by}: its own, plus every alias model-aliases.csv gives it."""
        out = {m: {m} for m in set(matcher.index(make).values())}
        for (mk, alias), model in matcher.model_aliases.items():
            if mk == make and model in out:
                out[model].add(alias)
        return out
    parents = load_parents()
    weights = vehicle_weight.Weights(vpic.specs, names_for, parents.get)
    heights = vehicle_weight.Weights(vpic.heights, names_for, parents.get)
    fronts = vehicle_weight.Weights(vpic.front_ends, names_for, parents.get)
    # Transport Canada measures cars, trucks and MPVs; a make vPIC lists only for motorcycles, buses or low
    # speed vehicles is not asked.
    light = {m for m, types in vpic.makes().items() if types & LIGHT_TYPES}
    made = {p.make for p in parsed.values() if p.model and p.make in light}
    if made & RAM_MAKES:
        made |= RAM_MAKES & light  # a Ram is read under either make, by model year
    made = sorted(made)
    vpic.prefetch_specs([(m, y) for m in made for y in PROBE_YEARS])
    covered = {m for m in made if any(vpic.specs(m, y) for y in PROBE_YEARS)}
    if covered & RAM_MAKES:
        covered |= RAM_MAKES & set(made)
    need = set()
    for r in rows_all:
        p = parsed[keys[r.get("vehicle_make") or ""]]
        if p.model and p.make in covered:
            y = model_year(r)
            if y is not None:
                need.add((era(p.make, p.model, y)[0], y))
    vpic.prefetch_specs(need)
    need2 = set()
    for r in rows_all:
        p = parsed[keys[r.get("vehicle_make") or ""]]
        if p.model and p.make in covered:
            y = model_year(r)
            if y is None or any(m.model_year(*era(p.make, p.model, y), y) is None for m in (weights, heights, fronts)):
                need2 |= {(era(p.make, p.model, yy)[0], yy) for yy in ten_years(r, y)}
    vpic.prefetch_specs(need2)
    log("  %d makes have Transport Canada trims; %d make-years asked" % (len(covered), len(need | need2)))

    # 3. Each row's fields, before the body-type fallback. Weight and height are found by the same steps.
    def model_weight(r, p, measure=weights):
        if not p.model:
            return None, None, p.reason or "no model named"
        if p.make not in covered:
            return None, None, "no Transport Canada curb weights for make"
        y = model_year(r)
        if y is not None:
            w = measure.model_year(*era(p.make, p.model, y), y)
            if w is not None:
                return w, "exact_make_model_year", None
        # Each year of the window is read under the make that sold the model that year (a Ram is a Dodge to 2010).
        vals = [v for v in (measure.model_year(*era(p.make, p.model, yy), yy) for yy in sorted(set(ten_years(r, y))))
                if v is not None]
        w, n = (sum(vals) / len(vals), len(vals)) if vals else (None, 0)
        if w is not None:
            why = ("no usable model year" if y is None else "no Transport Canada trims for model year %d" % y)
            return w, "model_10yr_avg", "%s; mean of %d model years" % (why, n)
        return None, None, "no Transport Canada trims for this model in these model years"

    def first_pass(r):
        p = parsed[keys[r.get("vehicle_make") or ""]]
        y = model_year(r)
        make, model = era(p.make, p.model, y)
        out = {"vehicle_make_clean": make, "vehicle_model_clean": model, "vehicle_class": "", "vehicle_gvwr_class": "",
               "text_body": TEXT_BODY.get(p.body) or ("Minivan" if model in MINIVAN_MODELS.get(make or "", ()) else None)}
        pt, bt = r.get("party_type") or "", body_type(r)
        key = keys[r.get("vehicle_make") or ""]
        if pt not in NON_MOTOR_PARTY and bt in NON_MOTOR_BODY and make and (
                vpic.makes().get(make, set()) & {"car", "multipurpose passenger vehicle (mpv)", "truck"}):
            # A driver or parked car whose text names a car maker (DODGE, JEEP/LIMITED) on a Pedestrian or Bicycle body
            # type: the fields conflict, so the row is not weighed, but the make the officer wrote is kept.
            out.update(vehicle_make_clean=make, vehicle_model_clean=model, vehicle_class="", w=None, method="not_applicable",
                       reason="non-motor body type %s conflicts with %s" % (bt, make), h=None, hmethod="not_applicable",
                       fe=None, femethod="not_applicable")
            return out
        b2 = vehicle_class.brand_of(key, micro_brands, bt) if not make and bt in TWO_WHEEL_BODY else None
        ebike_text = bt in TWO_WHEEL_BODY and bt != "Motorcycle" and vehicle_class.says_ebike(key)
        fleet = bool(b2 and bt == "Motorized Bicycle" and b2[1] in ("shared", "bicycle"))
        if ebike_text or fleet or (b2 and b2[1] in ("e-bike", "e-scooter") and bt != "Motorcycle" and b2[0] not in E_MOTO):
            # An e-bike or e-scooter brand (AVENTON) coded as a moped or motor driven cycle is that e-bike or e-scooter;
            # so is a row whose text says e-bike (HMP/INNO-A PRO E-BIKE), and a fleet's vehicle on a Motorized Bicycle
            # row (a LIME or SKIP there is an e-scooter, a BAY WHEELS an e-bike).
            if ebike_text:
                mc, why = vehicle_class.EBIKE, "the text says e-bike"
            elif fleet:
                mc = vehicle_class.micro_class(bt, "Bicyclist", key, micro_brands)[0]
                why = "%s is a %s brand" % (b2[0], b2[1])
            else:
                mc = vehicle_class.EBIKE if b2[1] == "e-bike" else vehicle_class.MICRO
                why = "%s is an %s brand" % (b2[0], b2[1])
            out.update(vehicle_make_clean=b2[0] if b2 else make, vehicle_model_clean=None, vehicle_class=mc, w=None,
                       method="not_applicable", reason="%s body type; %s" % (bt, why), h=None,
                       hmethod="not_applicable", fe=None, femethod="not_applicable")
            return out
        if b2 and b2[1] == "bicycle":
            b2 = None  # a bicycle brand on a motorcycle or moped row is a conflict, not a make (a SCOOT or LIME is kept)
        mb = vehicle_class.brand_of(key, micro_brands, bt) if not make else None
        moped = bool(mb and mb[1] == "moped" and pt != "Pedestrian")  # a PUCH coded as a bicycle is a moped
        # A GenZe whose text says scooter or moped (GENZE/SCOOT/MP, Scoot's shared GenZe 2.0) is a seated electric
        # scooter, not one of GenZe's e-bikes.
        genze = (make == "GENZE" or (mb and mb[0] == "GENZE")) and pt != "Pedestrian" and bool(
            set(vehicle_class._words(key)) & {"SCOOT", "SCOOTER", "MP", "MOPED"})
        if genze:
            mb, moped = ("GENZE", "moped"), True
        if (pt in NON_MOTOR_PARTY or bt in NON_MOTOR_BODY) and not moped:
            # vPIC lists no bicycles, so a bicycle brand that matches a vPIC make (RIDLEY, a motorcycle
            # maker too) is a collision, not a reading. A non-motor row's model is left empty and its make is the brand.
            # Its class (bicycle, e-bike, e-scooter or board) and the brand the text names come from bicycle-brands.csv
            # and the body type (vehicle_class.micro_class), so a later step can give each a typical weight.
            mc, brand = vehicle_class.micro_class(bt, pt, key, micro_brands)
            out.update(vehicle_make_clean=brand, vehicle_model_clean=None, vehicle_class=mc, w=None, method="not_applicable",
                       reason=NON_MOTOR_PARTY.get(pt) or "non-motor body type: %s" % bt, h=None, hmethod="not_applicable",
                       fe=None, femethod="not_applicable")
            return out
        k = classes.classify(make, model, ("Motor Driven Cycle/Scooter" if genze else "Moped") if moped else bt, vpic.makes().get(make, set()) if make else set(),
                             vpic.moto_models(make) if make else set(), named=p.body or paren_body(r.get("vehicle_make")))
        if b2 or moped:
            out["vehicle_make_clean"] = (b2 or mb)[0]  # an electric dirt bike (TALARIA) or other two-wheel brand vPIC does not list
        if k.vehicle_class == vehicle_class.EQUIPMENT:
            out.update(vehicle_class=k.vehicle_class, w=None, method="unmatched", h=None, hmethod="unmatched",
                       fe=None, femethod="unmatched",
                       reason="construction or heavy equipment: no public source gives its weight")
            return out
        w, method, reason = model_weight(r, p)
        h, hmethod, _ = model_weight(r, p, heights)
        fe, femethod, _ = model_weight(r, p, fronts)
        two = bt in TWO_WHEEL_BODY or k.vehicle_class == vehicle_class.MOTO
        heavy = bt in HEAVY_BODY or k.vehicle_class in vehicle_class.TRUCKS
        conflict = ((w is not None and two and w > TWO_WHEEL_MAX_LB) or (w is not None and heavy and w < HEAVY_FLOOR_LB))
        if conflict and k.vehicle_class == vehicle_class.MOTO and k.how != "body type" and k.type:
            # vPIC itself says the model or make is a two-wheeler (a Honda Navi), so a light-vehicle trim that shares
            # its name (a FIT EX-L NAVI) is the wrong match: the row takes its type's weight below.
            reason = "%s %s is a vPIC motorcycle; Transport Canada's %d lb trim of that name is not it" % (make, model, w)
            w, method, h, hmethod, fe, femethod, conflict = None, None, None, "unmatched", None, "unmatched", False
        elif conflict:
            reason = "body type %s conflicts with %s %s (%d lb)" % (bt, make, model, w)
            w, method, h, hmethod, fe, femethod = None, "unmatched", None, "unmatched", None, "unmatched"
        elif w is None and (two or heavy):
            # Transport Canada's heights are all of light vehicles; with no weight to show the model fits the body
            # type, a two-wheeled or heavy row is left without one.
            h, hmethod, fe, femethod = None, "unmatched", None, "unmatched"
        if w is not None and not k.vehicle_class:
            k.vehicle_class = vehicle_class.LIGHT  # Transport Canada measured the model, so it is a light vehicle
        if not k.vehicle_class and out["text_body"]:
            k.vehicle_class = vehicle_class.LIGHT  # the text names a pickup, minivan or SUV (TOYT/PICKUP)
        tw, basis = classes.typical_weight(k.type) if k.type else (None, None)
        if w is None and not conflict and tw is not None:
            # A motorcycle, scooter, moped, truck or full-size van with no model weight: the typical weight of its type.
            w, method = tw, "type_typical"
            reason = "%s; %s" % (reason, basis)
            # Its height is not the light body type's average either.
            if h is None:
                hmethod = "unmatched"
            if fe is None:
                femethod = "unmatched"
        elif w is None and method is None and k.vehicle_class in (vehicle_class.MOTO,) + vehicle_class.TRUCKS:
            # A two-wheeler or truck with no typical weight does not take a light body type's average.
            method, hmethod, femethod = "unmatched", "unmatched", "unmatched"
            reason = "%s; %s with no typical weight (%s)" % (reason, k.vehicle_class, k.how)
        out.update(vehicle_class=k.vehicle_class, vehicle_gvwr_class=str(k.gvwr_class or ""),
                   w=w, method=method, reason=reason, h=h, hmethod=hmethod, fe=fe, femethod=femethod)
        return out

    first_p = [first_pass(r) for r in parties]
    first_v = [first_pass(r) for r in victims]

    # 4. Body-type averages, from the parties table's exact weights and exact heights only.
    acc, acc_h, acc_f = collections.defaultdict(list), collections.defaultdict(list), collections.defaultdict(list)
    for r, f in zip(parties, first_p):
        if f["femethod"] == "exact_make_model_year" and body_type(r) in LIGHT_BODY:
            acc_f[body_type(r)].append(f["fe"])
        if f["method"] == "exact_make_model_year" and body_type(r) in LIGHT_BODY:
            acc[body_type(r)].append(f["w"])
        if f["hmethod"] == "exact_make_model_year" and body_type(r) in LIGHT_BODY:
            acc_h[body_type(r)].append(f["h"])
    body_avg = {b: {"weight_lb": round(sum(v) / len(v)), "rows": len(v)}
                for b, v in sorted(acc.items()) if len(v) >= BODY_AVG_MIN_ROWS}
    for b, v in sorted(acc_h.items()):
        if len(v) >= BODY_AVG_MIN_ROWS:
            body_avg.setdefault(b, {}).update(height_in=round(sum(v) / len(v), 1), height_rows=len(v))
    for b, v in sorted(acc_f.items()):
        if len(v) >= BODY_AVG_MIN_ROWS:
            body_avg.setdefault(b, {}).update(front_end_height_in=round(sum(v) / len(v), 1), front_end_rows=len(v))

    def avg_body(r, f):
        """The body type whose average stands in: the text's own body word or minivan model where its body type has an
        average (CHEVROLET/PK on a Passenger Car row takes the pickup's), else the officer's."""
        tb = f.get("text_body")
        return tb if tb and tb in body_avg else (body_type(r) or "Not Stated")

    def finish(r, f):
        w, method, reason = f["w"], f["method"], f["reason"]
        if method is None:
            bt = avg_body(r, f)
            if bt in body_avg:
                w, method, reason = body_avg[bt]["weight_lb"], "body_type_avg", "%s; %s average" % (reason, bt)
            else:
                method = "unmatched"
                reason = "%s; no body-type average for %s" % (reason, bt)
        h, hmethod = f["h"], f["hmethod"]
        if hmethod is None:
            bt = avg_body(r, f)
            if "height_in" in body_avg.get(bt, {}):
                h, hmethod = body_avg[bt]["height_in"], "body_type_avg"
            else:
                hmethod = "unmatched"
        fe, femethod = f["fe"], f["femethod"]
        if femethod is None:
            bt = avg_body(r, f)
            # The body type's average only beside the body type's average height: a model whose height is its own
            # but whose side glass Transport Canada did not measure (an MX-5) gets no front end rather than an SUV's.
            if hmethod == "body_type_avg" and "front_end_height_in" in body_avg.get(bt, {}):
                fe, femethod = body_avg[bt]["front_end_height_in"], "body_type_avg"
            else:
                femethod = "unmatched"
        return {"vehicle_make_clean": f["vehicle_make_clean"] or "", "vehicle_model_clean": f["vehicle_model_clean"] or "",
                "estimated_vehicle_weight_lb": "" if w is None else str(int(round(w))),
                "vehicle_match_method": method, "vehicle_match_reason": reason or "",
                "vehicle_body_type_clean": body_type(r),
                "estimated_vehicle_height_in": "" if h is None else "%.1f" % h,
                "vehicle_height_match_method": hmethod,
                "vehicle_class": f["vehicle_class"], "vehicle_gvwr_class": f["vehicle_gvwr_class"],
                "estimated_front_end_height_in": "" if fe is None else "%.1f" % fe,
                "vehicle_front_end_match_method": femethod}

    out_p = []
    for r, f in zip(parties, first_p):
        o = {k: r.get(k) or "" for k in ("unique_id", "case_id_pkey", "party_number_ckey")}
        o.update(finish(r, f))
        out_p.append(o)
    out_v = []
    for r, f in zip(victims, first_v):
        o = {k: r.get(k) or "" for k in ("unique_id", "victim_id", "case_id_pkey", "party_number_ckey")}
        o.update(finish(r, f))
        out_v.append(o)
    assert len(out_p) == len(parties) and len(out_v) == len(victims), "a row was dropped or added"

    # 5. The crash rollup: one row per crash in ubvf-ztfx. A parked car is a motor vehicle party but did not strike
    # anyone under its own power, so the moving count and the heaviest vehicle leave it out and it is counted apart.
    by_case = collections.defaultdict(list)
    for r, o in zip(parties, out_p):
        by_case[o["case_id_pkey"]].append((r.get("party_type") == PARKED, o))
    out_c = []
    for c in crashes:
        cid = c.get("case_id_pkey") or ""
        motor = [(parked, o) for parked, o in by_case.get(cid, []) if o["vehicle_match_method"] != "not_applicable"]
        moving = [o for parked, o in motor if not parked]
        weighed = [o for o in moving if o["estimated_vehicle_weight_lb"]]
        top = max(weighed, key=lambda o: (int(o["estimated_vehicle_weight_lb"]), o["party_number_ckey"]), default=None)
        out_c.append({"case_id_pkey": cid, "motor_vehicle_parties": str(len(moving)),
                      "parked_vehicle_parties": str(len(motor) - len(moving)), "vehicles_with_weight": str(len(weighed)),
                      "heaviest_vehicle_weight_lb": top["estimated_vehicle_weight_lb"] if top else "",
                      "heaviest_vehicle_make_clean": top["vehicle_make_clean"] if top else "",
                      "heaviest_vehicle_model_clean": top["vehicle_model_clean"] if top else "",
                      "heaviest_vehicle_height_in": top["estimated_vehicle_height_in"] if top else "",
                      "heaviest_vehicle_front_end_height_in": top["estimated_front_end_height_in"] if top else ""})
    assert len(out_c) == len(crashes)

    # 6. The committed review files.
    n_p = collections.Counter(keys[r.get("vehicle_make") or ""] for r in parties)
    n_v = collections.Counter(keys[r.get("vehicle_make") or ""] for r in victims)
    lookup = [{"key": k, "vehicle_make_clean": p.make or "", "vehicle_model_clean": p.model or "",
               "make_how": p.make_how or "", "model_how": p.model_how or "", "reason": p.reason or "",
               "party_rows": n_p.get(k, 0), "victim_rows": n_v.get(k, 0)}
              for k, p in sorted(parsed.items())]
    summary = summarise(out_p, out_v, parties, lookup)

    inputs = {f: {"rows": len(tables[f][0]), "content_sha": tables[f][1]} for f in (PARTIES, VICTIMS, CRASHES)}
    return {
        "parties-vehicles.csv": to_csv(sorted(out_p, key=sort_key), PARTY_OUT),
        "victims-vehicles.csv": to_csv(sorted(out_v, key=sort_key), VICTIM_OUT),
        "crashes-vehicles.csv": to_csv(sorted(out_c, key=lambda o: num(o["case_id_pkey"])), CRASH_OUT),
        "inputs.json": json.dumps(inputs, indent=1, sort_keys=True) + "\n",
        "make-model-lookup.csv": to_csv(lookup, list(lookup[0].keys()) if lookup else ["key"]),
        "body-type-averages.json": json.dumps(body_avg, indent=1, sort_keys=True) + "\n",
        "match-summary.json": json.dumps(summary, indent=1, sort_keys=True) + "\n",
    }


def summarise(out_p, out_v, parties, lookup):
    """Match rates by method: share of party rows, of motor-vehicle party rows, and of distinct strings."""
    def rates(rows, col="vehicle_match_method"):
        c = collections.Counter(o[col] for o in rows)
        n = len(rows)
        motor = n - c["not_applicable"]
        return {m: {"rows": c[m], "share": round(c[m] / n, 4) if n else 0,
                    "share_of_motor_vehicles": round(c[m] / motor, 4) if motor and m != "not_applicable" else None}
                for m in METHODS}
    motor_p = [o for o in out_p if o["vehicle_match_method"] != "not_applicable"]
    with_text = [o for o, r in zip(out_p, parties) if vehicle_parse.lookup_key(r.get("vehicle_make")) and o["vehicle_match_method"] != "not_applicable"]
    keyed = [l for l in lookup if l["key"]]
    hows = collections.Counter((l["make_how"] or "none") + "/" + (l["model_how"] or "none") for l in keyed)
    return {
        "parties": rates(out_p),
        "victims": rates(out_v),
        "parties_height": rates(out_p, "vehicle_height_match_method"),
        "victims_height": rates(out_v, "vehicle_height_match_method"),
        "parties_front_end": rates(out_p, "vehicle_front_end_match_method"),
        "parties_class": dict(sorted(collections.Counter(o["vehicle_class"] or "none" for o in motor_p).items())),
        "parties_motor_vehicle_rows": len(motor_p),
        "parties_motor_vehicle_rows_with_text": len(with_text),
        "parties_motor_vehicle_make_clean": sum(1 for o in motor_p if o["vehicle_make_clean"]),
        "parties_motor_vehicle_model_clean": sum(1 for o in motor_p if o["vehicle_model_clean"]),
        "distinct_strings": len(keyed),
        "distinct_strings_by_make_and_model_how": dict(sorted(hows.items())),
        "distinct_strings_with_make": sum(1 for l in keyed if l["vehicle_make_clean"]),
        "distinct_strings_with_model": sum(1 for l in keyed if l["vehicle_model_clean"]),
    }


def num(s):
    try:
        return (0, int(s), "")
    except (TypeError, ValueError):
        return (1, 0, s or "")


def sort_key(o):
    return num(o["unique_id"])


def to_csv(rows, cols):
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=cols, lineterminator="\n", extrasaction="ignore")
    w.writeheader()
    for r in rows:
        w.writerow(r)
    return buf.getvalue()


# ---- writing, after the checks pass ----------------------------------------------------------------------

COMMITTED = {"make-model-lookup.csv": LOOKUP, "body-type-averages.json": BODY_AVG, "match-summary.json": SUMMARY}


def write(outputs, out_dir=OUT, committed=None, check_args=None):
    """Stage every output, run the checks against the live copy, and replace it only when they pass."""
    from lib import stable
    import vehicle_checks
    committed = COMMITTED if committed is None else committed
    os.makedirs(os.path.dirname(os.path.abspath(out_dir)), exist_ok=True)
    stage = tempfile.mkdtemp(prefix="vehicles-stage-", dir=os.path.dirname(os.path.abspath(out_dir)))
    try:
        for name, text in outputs.items():
            with open(os.path.join(stage, name), "w", encoding="utf-8") as fh:
                fh.write(text)
        results = vehicle_checks.run(stage, prev_root=out_dir if os.path.isdir(out_dir) else None, **(check_args or {}))
        failed = [r for r in results if not r.ok]
        for r in failed:
            print("   ", r)
        if failed:
            print("vehicle-fields: %d check(s) failed; the previous build is kept" % len(failed))
            return False
        changed = []
        for name, text in outputs.items():
            dest = committed.get(name) or os.path.join(out_dir, name)
            if stable.write_text(dest, text):
                changed.append(name)
        print("vehicle-fields: %d checks pass; %s" % (len(results), ("wrote " + ", ".join(changed)) if changed else "nothing changed"))
        return True
    finally:
        shutil.rmtree(stage, ignore_errors=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--update", action="store_true", help="re-read any DataSF table whose rowsUpdatedAt moved")
    args = ap.parse_args()
    tables = read_tables(args.update)
    before = dict(vehicle_vpic.STATS)
    outputs = build(tables)
    print("  vPIC: %d answers from cache, %d fetched" % (vehicle_vpic.STATS["cached"] - before["cached"],
                                                       vehicle_vpic.STATS["fetched"] - before["fetched"]))
    sys.exit(0 if write(outputs) else 1)


if __name__ == "__main__":
    main()
