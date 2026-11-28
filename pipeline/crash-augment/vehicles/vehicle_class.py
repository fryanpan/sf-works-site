"""Sort a crash party's vehicle into a class, and give the classes Transport Canada does not measure a typical weight.

    import vehicle_class as vc
    t = vc.Classes()                                   # reads vehicle-classes.csv and type-typical-weights.csv
    t.classify("HINO", "268", "Two Axle Truck", {"truck"}, set())
    # Klass(vehicle_class="medium truck (3-6)", type="gvwr_6", gvwr_class=6, how="model")
    t.typical_weight("gvwr_6")                         # (lb, what it is)

THE CLASSES (vehicle_class):

  light vehicle                       a car, SUV, van or pickup: the vehicles Transport Canada measures
  motorcycle or scooter               motorcycles, scooters and mopeds, by `type` motorcycle, scooter or moped
  medium truck (3-6)                  GVWR class 3 to 6, 10,001 to 26,000 lb
  heavy truck (7-8)                   GVWR class 7 and 8, over 26,000 lb
  bus                                 a row stwd_vehicle_type codes as a bus
  construction or heavy equipment     telehandlers, loaders, lifts and the like: no weight is given

HOW A ROW IS CLASSED, first rule that applies:

  1. vehicle-classes.csv names the make and model (ISUZU NPR, HINO 268, HONDA Ruckus, LANCE Cabo).
  2. vehicle-classes.csv names the make alone: construction makes (SKYTRAK, JLG, BOBCAT), scooter makes
     (LANCE, VESPA, KYMCO), and truck makers whose whole US range sits in one class (PETERBILT).
  3. The model is one of vPIC's motorcycle models for the make (GetModelsForMakeYear, vehicle type
     motorcycle), or vPIC lists the make as a motorcycle maker and nothing else: motorcycle.
  4. stwd_vehicle_type says so: a two-wheeled body type is a motorcycle (a Moped is a moped, a Motor Driven
     Cycle/Scooter a scooter); a bus body type is a bus; a light body type is a light vehicle.
  5. Otherwise empty: nothing in the row says which.

GVWR CLASS. vPIC gives a gross vehicle weight rating only when it decodes a VIN, and the crash tables carry no
VIN, so vPIC cannot class a model. Each truck model's class is in vehicle-classes.csv with the maker's page
or spec sheet it was read from.

TYPICAL WEIGHT (type-typical-weights.csv). A motorcycle, scooter or moped gets the mean curb weight of the
common models listed for its type, from the makers' spec sheets; a truck gets the typical curb weight of
its GVWR class. Both are method `type_typical` in vehicle-fields.py, and both are used only when Transport
Canada has no weight for the model itself.
"""

import collections
import csv
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
CLASSES = os.path.join(HERE, "vehicle-classes.csv")
TYPICAL = os.path.join(HERE, "type-typical-weights.csv")

LIGHT = "light vehicle"
MOTO = "motorcycle or scooter"
MEDIUM = "medium truck (3-6)"
HEAVY = "heavy truck (7-8)"
BUS = "bus"
EQUIPMENT = "construction or heavy equipment"
ALL = (LIGHT, MOTO, MEDIUM, HEAVY, BUS, EQUIPMENT)
TRUCKS = (MEDIUM, HEAVY)

TWO_WHEEL_BODY = {"Motorcycle": "motorcycle", "Police Motorcycle": "motorcycle", "Moped": "moped",
                  "Motor Driven Cycle/Scooter": "scooter"}
BUS_BODY = {"Other Bus", "Public Transit Authority", "School Bus", "Tour Bus", "Paratransit"}
LIGHT_BODY = {"Passenger Car", "Sport Utility Vehicle", "Pickup or Panel Truck", "Minivan", "Police Car",
              "Passenger Car with Trailer", "Pickup or Panel Truck with Trailer"}


def squash(s):
    return re.sub(r"[^A-Z0-9]", "", (s or "").upper())


def class_of_gvwr(n):
    return MEDIUM if 3 <= n <= 6 else HEAVY if 7 <= n <= 8 else None


class Klass(object):
    __slots__ = ("vehicle_class", "type", "gvwr_class", "how")

    def __init__(self, vehicle_class="", type="", gvwr_class=None, how=""):
        self.vehicle_class, self.type, self.gvwr_class, self.how = vehicle_class, type, gvwr_class, how

    def __repr__(self):
        return "Klass(%r, %r, %r, %r)" % (self.vehicle_class, self.type, self.gvwr_class, self.how)


def load_classes(path=CLASSES):
    """{(MAKE, squashed model or ""): row} and {MAKE: {squashed name: model}} for the parser."""
    table, names = {}, collections.defaultdict(dict)
    with open(path, encoding="utf-8", newline="") as fh:
        for r in csv.DictReader(fh):
            make, model = r["make"].strip().upper(), r["model"].strip()
            vc, t, g = r["vehicle_class"].strip(), r["type"].strip(), r["gvwr_class"].strip()
            if vc not in ALL:
                raise ValueError("vehicle-classes.csv: unknown class %r for %s %s" % (vc, make, model))
            if g and class_of_gvwr(int(g)) != vc:
                raise ValueError("vehicle-classes.csv: GVWR class %s is not %r (%s %s)" % (g, vc, make, model))
            row = {"vehicle_class": vc, "type": t or ("gvwr_%s" % g if g else ""), "gvwr_class": int(g) if g else None}
            table[(make, squash(model))] = row
            if model:
                for n in [model] + [a for a in (r.get("aliases") or "").split(";") if a.strip()]:
                    names[make].setdefault(squash(n), model)
                    table.setdefault((make, squash(n)), row)  # vPIC may spell the model as the alias (CHEVROLET 4500)
    return table, dict(names)


def load_typical(path=TYPICAL):
    """{type: (curb weight lb, what it is)}."""
    out = {}
    with open(path, encoding="utf-8", newline="") as fh:
        for r in csv.DictReader(fh):
            out[r["type"].strip()] = (float(r["curb_weight_lb"]), r["basis"].strip())
    return out


class Classes(object):
    def __init__(self, classes_path=CLASSES, typical_path=TYPICAL):
        self.table, self.model_names = load_classes(classes_path)
        self.typical = load_typical(typical_path)

    def classify(self, make, model, body, make_types, moto_models):
        """The Klass of one row. `make_types` is vPIC's set of vehicle types for the make, `moto_models` its
        motorcycle model names; `body` is the folded stwd_vehicle_type."""
        make = (make or "").upper()
        hit = self.table.get((make, squash(model))) if model else None
        how = "model"
        if hit is None and make:
            hit, how = self.table.get((make, "")), "make"
        if hit is not None and how == "make" and hit["vehicle_class"] in TRUCKS and (
                body in LIGHT_BODY or body in TWO_WHEEL_BODY or body in BUS_BODY):
            hit = None  # a truck maker's name alone does not outweigh a car, two-wheeler or bus body type
        if hit is not None:
            t = hit["type"]
            if hit["vehicle_class"] == MOTO and how == "make" and body in TWO_WHEEL_BODY and TWO_WHEEL_BODY[body] == "moped":
                t = "moped"  # a scooter maker's row the officer coded as a moped
            return Klass(hit["vehicle_class"], t, hit["gvwr_class"], how)
        if make and model and squash(model) in {squash(m) for m in moto_models}:
            return Klass(MOTO, TWO_WHEEL_BODY.get(body, "motorcycle"), None, "vpic motorcycle model")
        if make and make_types and set(make_types) <= {"motorcycle", "low speed vehicle (lsv)"} and "motorcycle" in make_types:
            return Klass(MOTO, TWO_WHEEL_BODY.get(body, "motorcycle"), None, "vpic motorcycle make")
        if body in TWO_WHEEL_BODY:
            # A two-wheeled body type with a make that builds no motorcycles (TOYOTA on a Motorcycle row) is a
            # conflict between the fields: classed by the body, but given no typical weight.
            if make and make_types and "motorcycle" not in make_types:
                return Klass(MOTO, "", None, "body type; make builds no motorcycles")
            return Klass(MOTO, TWO_WHEEL_BODY[body], None, "body type")
        if body in BUS_BODY:
            return Klass(BUS, "", None, "body type")
        if body in LIGHT_BODY:
            return Klass(LIGHT, "", None, "body type")
        return Klass()

    def typical_weight(self, t):
        """(curb weight lb, basis) for a type, or (None, None)."""
        return self.typical.get(t, (None, None))
