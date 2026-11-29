#!/usr/bin/env python3
"""The quality checks every vehicle-fields build must pass before its files replace the last good build.

    python3 pipeline/crash-augment/vehicles/vehicle_checks.py           # check the built files; exit 1 on a failure
    python3 pipeline/crash-augment/vehicles/vehicle_checks.py <dir>     # check the files in another folder

vehicle-fields.py runs these on its staged output, with the previous build as `prev_root`, and keeps the
previous build when any fails (pipeline/README.md, rule 2). Each check is named "<file>.<check>":

  rows, unique, required   lib/quality.py's Table: a floor, no fall of more than 2% (or rise of more than
                           10%) against the previous build, keys unique, key fields never empty.
  rows_exact               each output has exactly the rows its DataSF input had (inputs.json).
  join                     every victim's party is a parties row, once; every party's crash is a crash row.
  victim_matches_party     a victim's vehicle columns equal its party's, since both read the same fields.
  each                     per row: a known method; a weight exactly when the method gives one; a reason
                           whenever the row fell back or has no weight; no model without a make; and the
                           weight within the bounds for its body type (WEIGHT_BOUNDS). The same for the height:
                           a known height method, a height exactly when that method gives one, not_applicable
                           exactly when the weight's is, and the height within HEIGHT_BOUNDS. The same for the
                           front-end height (FRONT_END_BOUNDS), which must also sit below the overall height. A known
                           vehicle_class; a GVWR class exactly on a truck, and in its class's range; type_typical only
                           on a motorcycle, scooter, truck or full-size van; and no weight on construction equipment. Weight bounds
                           are read from the class where the row has one, and from the body type otherwise.
  body_avg[...]            each body type's average curb weight (body-type-averages.json, the mean of every exact
                           match of that body type) within BODY_AVG_BOUNDS. WEIGHT_BOUNDS is wide enough to hold a
                           light vehicle's weight in kilograms, so this is the check that catches a unit error.
  body_avg_height[...]     the same for each body type's average height (HEIGHT_AVG_BOUNDS), which catches a
                           height in centimetres or feet. body_avg_front_end[...] does the same for the front end.
  rate[...]                match rates no lower than RATE_FLOORS, set a little under the first full build
                           (2026-11-25), so a parser or vPIC regression that loses matches fails loudly.
  golden                   every string in golden.csv, each read by hand, comes out of the lookup as the
                           make and model written beside it.
"""

import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import csv
import json
import os

from lib.quality import Each, Join, Result, Table, run as quality_run  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import vehicle_parse  # noqa: E402

GOLDEN = os.path.join(HERE, "golden.csv")
OUT = os.environ.get("CRASH_AUGMENT_VEHICLES_OUT") or os.path.join(paths.ROOT, ".cache", "crash-augment", "vehicles")
PARTIES, VICTIMS, CRASHES = "8gtc-pjc6", "nwes-mmgh", "ubvf-ztfx"
METHODS = ("exact_make_model_year", "model_10yr_avg", "type_typical", "body_type_avg", "unmatched", "not_applicable")
WEIGHED = METHODS[:4]
CLASSES = ("", "light vehicle", "full-size van", "motorcycle or scooter", "medium truck (3-6)", "heavy truck (7-8)", "bus",
           "construction or heavy equipment", "bicycle", "e-bike", "e-scooter or board")
# The class a weight's bounds are read from when the row has one; the body type otherwise.
CLASS_BOUNDS = {"motorcycle or scooter": "two_wheel", "medium truck (3-6)": "heavy", "heavy truck (7-8)": "heavy",
                "bus": "heavy", "light vehicle": "light", "full-size van": "light"}
GVWR = {"medium truck (3-6)": {"3", "4", "5", "6"}, "heavy truck (7-8)": {"7", "8"}}
TWO_WHEEL = {"Motorcycle", "Motor Driven Cycle/Scooter", "Moped", "Police Motorcycle", "Motorized Bicycle"}
HEAVY = {"Other Bus", "Public Transit Authority", "School Bus", "Tour Bus", "Truck or Truck Tractor",
         "Truck or Truck Tractor with Trailer", "Semi", "Two Axle Truck", "Three or More Axle Truck",
         "Two Axle Tank Truck", "Three Axle Tank Truck", "Fire Truck", "Truck Tractor", "Paratransit",
         "Motor Home", "Two Axle Tow Truck", "Three Axle Tow Truck"}
# Curb weight bounds in lb. Passenger vehicles and light trucks run from about 1,800 lb (a Smart Fortwo)
# to about 8,000 (a dual-rear-wheel pickup); 1,500 to 14,000 leaves room for both. It would also pass most light
# vehicles weighed in kilograms (about 1,500 to 2,700), so BODY_AVG_BOUNDS below is the unit check.
WEIGHT_BOUNDS = {"two_wheel": (150, 1500), "heavy": (3000, 80000), "light": (1500, 14000)}
# Overall height bounds in inches. Transport Canada's light vehicles run from about 44 in (a Ford GT) to about 110
# (a high-roof Sprinter); 40 to 120 holds them, and a car in centimetres (about 145) or feet (about 5) falls outside.
# Transport Canada measures no motorcycles or heavy vehicles, so a two-wheeled or heavy row carries a height only
# when a light-vehicle model was named and its weight passed; the bounds for those are wide.
HEIGHT_BOUNDS = {"two_wheel": (25, 70), "heavy": (40, 160), "light": (40, 120)}
# Front-end height bounds in inches (OH - C - 6 cm, after Tyndall 2024). Cars come out near 40 in and pickups near
# 53. On a high-roof van (Sprinter, Transit) the roof stands well above the side glass, so the formula reads up to
# about 84 in there; 20 to 90 holds every light vehicle, and a value in centimetres falls outside it.
FRONT_END_BOUNDS = {"two_wheel": (20, 90), "heavy": (20, 100), "light": (20, 90)}
# The average curb weight, in lb, each common body type's exact matches must land in. A Passenger Car averaged 3,296
# and a Sport Utility Vehicle 4,004 in the first full build (2026-11-25); in kilograms they would read about 1,500
# and 1,800, well under these floors. A body type not listed here is held to WEIGHT_BOUNDS alone.
BODY_AVG_BOUNDS = {"Passenger Car": (2800, 3800), "Sport Utility Vehicle": (3500, 4800),
                   "Pickup or Panel Truck": (4000, 5800), "Minivan": (3800, 4900)}
# The average overall height, in inches, of each common body type's exact matches. The first build with heights
# (2026-11-28) gave Passenger Car 58.4, Sport Utility Vehicle 67.4, Pickup or Panel Truck 73.2 and Minivan 70.8.
HEIGHT_AVG_BOUNDS = {"Passenger Car": (54, 62), "Sport Utility Vehicle": (63, 72),
                     "Pickup or Panel Truck": (68, 78), "Minivan": (66, 75)}
# The average front-end height, in inches, of each common body type's exact matches. The first build (2026-11-28)
# gave Passenger Car 41.8, Sport Utility Vehicle 49.3, Pickup or Panel Truck 53.4 and Minivan 50.0.
FRONT_END_AVG_BOUNDS = {"Passenger Car": (37, 46), "Sport Utility Vehicle": (44, 54),
                        "Pickup or Panel Truck": (48, 59), "Minivan": (45, 55)}
# Floors, as shares. "motor" is parties rows that are not pedestrians, bicyclists or non-motor body types;
# "motor_text" those that also have a vehicle_make string. Each floor sits a few points under the first
# full build (2026-11-25), whose figure is beside it.
RATE_FLOORS = {
    "make_of_motor_text": 0.95,        # 0.982
    "model_of_motor_text": 0.28,       # 0.310: before 2018 the field is mostly a make alone
    "weight_of_motor": 0.84,           # 0.873 (2026-11-28, with type_typical; 0.798 before)
    "exact_of_motor": 0.24,            # 0.261
    "exact_or_10yr_of_motor": 0.25,    # 0.274
    "model_weight_of_named": 0.90,     # 0.935: rows with a model whose weight is that model's
    "distinct_with_make": 0.58,        # 0.614
    "distinct_with_model": 0.32,       # 0.346
    "height_of_motor": 0.76,           # 0.798 (2026-11-28)
    "exact_height_of_motor": 0.24,     # 0.261
    "height_method_same_as_weight": 0.99,  # 0.9996: Transport Canada nearly always gives both figures for a trim
    "type_typical_of_motor": 0.06,     # 0.076 (2026-11-28): motorcycles, scooters, mopeds and trucks by type
    "class_of_motor": 0.85,            # 0.898: rows with a vehicle_class
    "front_end_of_motor": 0.76,        # 0.797
    "exact_front_end_of_motor": 0.24,  # 0.261
}
GOLDEN_MAX_MISSING = 0.10
# Fewest rows each output may hold. The tables held 140,843 parties, 84,943 victims and 66,991 crashes
# on 2026-11-25; the floors catch an empty or truncated read, and the 2% drop bound catches the rest.
ROW_FLOORS = {"parties-vehicles.csv": 100000, "victims-vehicles.csv": 50000, "crashes-vehicles.csv": 40000}


def read_csv(root, name):
    p = os.path.join(root, name)
    if not os.path.exists(p):
        return None
    with open(p, encoding="utf-8", newline="") as fh:
        return list(csv.DictReader(fh))


def loader(name):
    cache = {}

    def load(root):
        if root not in cache:
            cache[root] = read_csv(root, name)
        return cache[root]
    load.__name__ = name
    return load


def bounds_for(body, bounds=WEIGHT_BOUNDS, vehicle_class=""):
    if vehicle_class in CLASS_BOUNDS:
        return bounds[CLASS_BOUNDS[vehicle_class]]
    return bounds["two_wheel" if body in TWO_WHEEL else "heavy" if body in HEAVY else "light"]


def row_rule(o):
    """None when an output row is internally consistent, else what is wrong with it."""
    m, w, why = o.get("vehicle_match_method"), o.get("estimated_vehicle_weight_lb"), o.get("vehicle_match_reason")
    uid = o.get("unique_id")
    if m not in METHODS:
        return "%s: method %r" % (uid, m)
    if (m in WEIGHED) != bool(w):
        return "%s: method %s with weight %r" % (uid, m, w)
    if m != "exact_make_model_year" and not why:
        return "%s: %s with no reason" % (uid, m)
    if o.get("vehicle_model_clean") and not o.get("vehicle_make_clean"):
        return "%s: a model with no make" % uid
    vc, g = o.get("vehicle_class") or "", o.get("vehicle_gvwr_class") or ""
    if vc not in CLASSES:
        return "%s: class %r" % (uid, vc)
    if (m == "not_applicable") and vc and vc not in ("bicycle", "e-bike", "e-scooter or board"):
        return "%s: not_applicable with class %r" % (uid, vc)
    if g and g not in GVWR.get(vc, ()):
        return "%s: GVWR class %r on %r" % (uid, g, vc)
    if vc in GVWR and not g:
        return "%s: %s with no GVWR class" % (uid, vc)
    if m == "type_typical" and vc not in ("motorcycle or scooter", "medium truck (3-6)", "heavy truck (7-8)", "full-size van"):
        return "%s: type_typical on class %r" % (uid, vc)
    if vc == "construction or heavy equipment" and w:
        return "%s: construction equipment with a weight" % uid
    if w:
        try:
            lb = int(w)
        except ValueError:
            return "%s: weight %r is not a whole number" % (uid, w)
        lo, hi = bounds_for(o.get("vehicle_body_type_clean"), WEIGHT_BOUNDS, vc)
        if not lo <= lb <= hi:
            return "%s: %d lb outside %d-%d for %s" % (uid, lb, lo, hi, o.get("vehicle_body_type_clean"))
    hm, h = o.get("vehicle_height_match_method"), o.get("estimated_vehicle_height_in")
    if hm not in METHODS:
        return "%s: height method %r" % (uid, hm)
    if (hm in WEIGHED) != bool(h):
        return "%s: height method %s with height %r" % (uid, hm, h)
    if (hm == "not_applicable") != (m == "not_applicable"):
        return "%s: height method %s against weight method %s" % (uid, hm, m)
    if h:
        try:
            inch = float(h)
        except ValueError:
            return "%s: height %r is not a number" % (uid, h)
        lo, hi = bounds_for(o.get("vehicle_body_type_clean"), HEIGHT_BOUNDS, vc)
        if not lo <= inch <= hi:
            return "%s: %s in outside %d-%d for %s" % (uid, h, lo, hi, o.get("vehicle_body_type_clean"))
    fm, fe = o.get("vehicle_front_end_match_method"), o.get("estimated_front_end_height_in")
    if fm not in METHODS or fm == "type_typical":
        return "%s: front-end method %r" % (uid, fm)
    if (fm in WEIGHED) != bool(fe):
        return "%s: front-end method %s with front-end height %r" % (uid, fm, fe)
    if (fm == "not_applicable") != (m == "not_applicable"):
        return "%s: front-end method %s against weight method %s" % (uid, fm, m)
    if fe:
        try:
            inch = float(fe)
        except ValueError:
            return "%s: front-end height %r is not a number" % (uid, fe)
        lo, hi = bounds_for(o.get("vehicle_body_type_clean"), FRONT_END_BOUNDS, vc)
        if not lo <= inch <= hi:
            return "%s: front end %s in outside %d-%d for %s" % (uid, fe, lo, hi, o.get("vehicle_body_type_clean"))
        if h and inch >= float(h):
            return "%s: front end %s in not below the overall height %s" % (uid, fe, h)
    return None


def exact_rows(root):
    """Each output's row count against its input's, from inputs.json."""
    try:
        with open(os.path.join(root, "inputs.json"), encoding="utf-8") as fh:
            inputs = json.load(fh)
    except (OSError, ValueError) as exc:
        return [Result("inputs.read", False, str(exc))]
    out = []
    for name, fxf in (("parties-vehicles.csv", PARTIES), ("victims-vehicles.csv", VICTIMS), ("crashes-vehicles.csv", CRASHES)):
        rows = read_csv(root, name)
        n, want = (len(rows) if rows is not None else -1), inputs.get(fxf, {}).get("rows")
        out.append(Result("%s.rows_exact" % name, n == want, "%d rows out, %s in" % (n, want)))
    return out


def victim_consistency(root):
    parties, victims = read_csv(root, "parties-vehicles.csv"), read_csv(root, "victims-vehicles.csv")
    if parties is None or victims is None:
        return [Result("victims-vehicles.csv.victim_matches_party", False, "no data on disk")]
    cols = ("vehicle_make_clean", "vehicle_model_clean", "estimated_vehicle_weight_lb", "vehicle_match_method",
            "estimated_vehicle_height_in", "vehicle_height_match_method", "vehicle_class", "vehicle_gvwr_class",
            "estimated_front_end_height_in", "vehicle_front_end_match_method")
    by = {(p["case_id_pkey"], p["party_number_ckey"]): p for p in parties}
    differ = [v["unique_id"] for v in victims
              if (v["case_id_pkey"], v["party_number_ckey"]) in by
              and any(v[c] != by[(v["case_id_pkey"], v["party_number_ckey"])][c] for c in cols)]
    allowed = int(0.005 * len(victims))
    return [Result("victims-vehicles.csv.victim_matches_party", len(differ) <= allowed,
                   "%d of %d victims differ from their party, %d allowed%s" % (
                       len(differ), len(victims), allowed, (": " + ", ".join(differ[:4])) if differ else ""))]


def rates(root, floors=None):
    floors = floors or RATE_FLOORS
    parties = read_csv(root, "parties-vehicles.csv")
    lookup = read_csv(root, "make-model-lookup.csv")
    if parties is None or lookup is None:
        return [Result("rate.read", False, "no data on disk")]
    motor = [o for o in parties if o["vehicle_match_method"] != "not_applicable"]
    # A motor vehicle row with no string at all carries the reason "no make named" and no make.
    text_keys = {l["key"] for l in lookup if l["key"]}
    motor_text = [o for o in motor if not (o["vehicle_match_reason"].startswith("no make named") and not o["vehicle_make_clean"])]
    keyed = [l for l in lookup if l["key"]]
    light = [o for o in motor if o["vehicle_match_method"] != "type_typical"]

    def share(a, b):
        return (a / b) if b else 0.0
    got = {
        "make_of_motor_text": share(sum(1 for o in motor_text if o["vehicle_make_clean"]), len(motor_text)),
        "model_of_motor_text": share(sum(1 for o in motor_text if o["vehicle_model_clean"]), len(motor_text)),
        "weight_of_motor": share(sum(1 for o in motor if o["estimated_vehicle_weight_lb"]), len(motor)),
        "exact_of_motor": share(sum(1 for o in motor if o["vehicle_match_method"] == "exact_make_model_year"), len(motor)),
        "exact_or_10yr_of_motor": share(sum(1 for o in motor if o["vehicle_match_method"] in WEIGHED[:2]), len(motor)),
        "model_weight_of_named": share(sum(1 for o in motor if o["vehicle_model_clean"] and o["vehicle_match_method"] in WEIGHED[:2]),
                                       sum(1 for o in motor if o["vehicle_model_clean"])),
        "distinct_with_make": share(sum(1 for l in keyed if l["vehicle_make_clean"]), len(text_keys)),
        "distinct_with_model": share(sum(1 for l in keyed if l["vehicle_model_clean"]), len(text_keys)),
        "type_typical_of_motor": share(sum(1 for o in motor if o["vehicle_match_method"] == "type_typical"), len(motor)),
        "class_of_motor": share(sum(1 for o in motor if o.get("vehicle_class")), len(motor)),
        "front_end_of_motor": share(sum(1 for o in motor if o.get("estimated_front_end_height_in")), len(motor)),
        "exact_front_end_of_motor": share(sum(1 for o in motor if o.get("vehicle_front_end_match_method") == "exact_make_model_year"),
                                          len(motor)),
        "height_of_motor": share(sum(1 for o in motor if o["estimated_vehicle_height_in"]), len(motor)),
        "exact_height_of_motor": share(sum(1 for o in motor if o["vehicle_height_match_method"] == "exact_make_model_year"), len(motor)),
        # Over rows weighed from Transport Canada or a body type: a type_typical weight has no height by design.
        "height_method_same_as_weight": share(sum(1 for o in light if o["vehicle_height_match_method"] == o["vehicle_match_method"]),
                                              len(light)),
    }
    return [Result("rate[%s]" % k, got[k] >= floors[k], "%.3f, floor %.2f" % (got[k], floors[k]))
            for k in sorted(floors)]


def body_averages(root):
    """Each listed body type's average weight against BODY_AVG_BOUNDS, from body-type-averages.json."""
    p = os.path.join(root, "body-type-averages.json")
    if not os.path.exists(p):
        return [Result("body_avg.read", False, "no body-type-averages.json on disk")]
    with open(p, encoding="utf-8") as fh:
        avg = json.load(fh)
    out = []
    for body, (lo, hi) in sorted(BODY_AVG_BOUNDS.items()):
        if body not in avg:
            continue
        w = avg[body]["weight_lb"]
        out.append(Result("body_avg[%s]" % body, lo <= w <= hi, "%s lb over %s rows, bounds %d-%d" % (
            w, avg[body].get("rows"), lo, hi)))
    for body, (lo, hi) in sorted(HEIGHT_AVG_BOUNDS.items()):
        if body not in avg:
            continue
        h = avg[body].get("height_in")
        out.append(Result("body_avg_height[%s]" % body, h is not None and lo <= h <= hi, "%s in over %s rows, bounds %d-%d" % (
            h, avg[body].get("height_rows"), lo, hi)))
    for body, (lo, hi) in sorted(FRONT_END_AVG_BOUNDS.items()):
        if body not in avg:
            continue
        f = avg[body].get("front_end_height_in")
        out.append(Result("body_avg_front_end[%s]" % body, f is not None and lo <= f <= hi, "%s in over %s rows, bounds %d-%d" % (
            f, avg[body].get("front_end_rows"), lo, hi)))
    return out


def golden(root, path=GOLDEN):
    lookup = read_csv(root, "make-model-lookup.csv")
    if lookup is None:
        return [Result("golden", False, "no lookup on disk")]
    with open(path, encoding="utf-8", newline="") as fh:
        gold = list(csv.DictReader(fh))
    by = {l["key"]: l for l in lookup}
    wrong, missing = [], []
    for g in gold:
        k = vehicle_parse.lookup_key(g["raw"])
        l = by.get(k)
        if l is None:
            missing.append(g["raw"])
            continue
        got = (l["vehicle_make_clean"], l["vehicle_model_clean"])
        want = (g["expected_make"].strip(), g["expected_model"].strip())
        if got != want:
            wrong.append("%r -> %s/%s, expected %s/%s" % (g["raw"], got[0] or "-", got[1] or "-", want[0] or "-", want[1] or "-"))
    ok = not wrong and len(missing) <= GOLDEN_MAX_MISSING * len(gold)
    return [Result("golden", ok, "%d strings: %d wrong, %d no longer in the data%s" % (
        len(gold), len(wrong), len(missing), ("; " + "; ".join(wrong[:6])) if wrong else ""))]


def checks(row_floors=None):
    f = dict(ROW_FLOORS, **(row_floors or {}))
    P, V, C = loader("parties-vehicles.csv"), loader("victims-vehicles.csv"), loader("crashes-vehicles.csv")
    req = ["unique_id", "case_id_pkey", "party_number_ckey", "vehicle_match_method"]
    return [
        Table("parties-vehicles.csv", P, floor=f["parties-vehicles.csv"], max_drop=0.02, max_growth=0.10, key="unique_id", required=req),
        Table("victims-vehicles.csv", V, floor=f["victims-vehicles.csv"], max_drop=0.02, max_growth=0.10, key="unique_id",
              required=req + ["victim_id"]),
        Table("crashes-vehicles.csv", C, floor=f["crashes-vehicles.csv"], max_drop=0.02, max_growth=0.10, key="case_id_pkey",
              required=["case_id_pkey", "motor_vehicle_parties"]),
        Join("victims-vehicles.csv>parties", left=lambda r: [(v["case_id_pkey"], v["party_number_ckey"]) for v in V(r)] if V(r) is not None else None,
             right=lambda r: [(p["case_id_pkey"], p["party_number_ckey"]) for p in P(r)] if P(r) is not None else None, extra_ok=True),
        Join("parties-vehicles.csv>crashes", left=lambda r: [p["case_id_pkey"] for p in P(r)] if P(r) is not None else None,
             right=lambda r: [c["case_id_pkey"] for c in C(r)] if C(r) is not None else None, extra_ok=True),
        Each("parties-vehicles.csv", P, row_rule, "consistent method, weight, height, reason and bounds"),
        Each("victims-vehicles.csv", V, row_rule, "consistent method, weight, height, reason and bounds"),
    ]


def run(root, prev_root=None, golden_path=GOLDEN, row_floors=None, rate_floors=None):
    """Every Result for the build in `root`, against the previous build in `prev_root` when given.

    The tests pass small `row_floors` and `rate_floors` and their own golden file; the pipeline uses the
    defaults above."""
    out = quality_run(checks(row_floors), root=root, prev_root=prev_root)

    def rate_check(r):
        return rates(r, rate_floors)

    def golden_check(r):
        return golden(r, golden_path)
    for extra in (exact_rows, victim_consistency, body_averages, rate_check, golden_check):
        try:
            out += extra(root)
        except Exception as exc:  # noqa: BLE001 - a check that cannot read its data fails
            out.append(Result(getattr(extra, "__name__", "check") + ".read", False, "%s: %s" % (type(exc).__name__, exc)))
    return out


def main():
    root = sys.argv[1] if len(sys.argv) > 1 else OUT
    # The committed review files live beside this script; a check of the live build reads them from there.
    if root == OUT:
        import shutil
        import tempfile
        tmp = tempfile.mkdtemp(prefix="vehicle-checks-")
        try:
            for name in os.listdir(OUT):
                shutil.copy(os.path.join(OUT, name), tmp)
            for name in ("make-model-lookup.csv", "body-type-averages.json"):
                shutil.copy(os.path.join(HERE, name), tmp)
            results = run(tmp)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
    else:
        results = run(root)
    for r in results:
        print(r)
    bad = [r for r in results if not r.ok]
    print("vehicle_checks: %d of %d pass" % (len(results) - len(bad), len(results)))
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
