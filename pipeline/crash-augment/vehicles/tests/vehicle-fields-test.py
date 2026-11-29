#!/usr/bin/env python3
"""Tests for the vehicle-fields build: a small made-up crash table and a stub vPIC, no network.

    python3 pipeline/crash-augment/vehicles/tests/vehicle-fields-test.py

They show the build gives the weights and heights it should (exact, ten-year, body-type, unmatched, not applicable),
that a rerun changes nothing, that the vPIC cache answers without the network, and that each quality
check fails on the bad input it exists to catch, leaving the previous build in place.
"""

import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402,F401
import csv
import importlib.util
import io
import json
import os
import shutil
import tempfile
import unittest

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
_spec = importlib.util.spec_from_file_location("vehicle_fields", os.path.join(HERE, "vehicle-fields.py"))
VF = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(VF)
import vehicle_checks  # noqa: E402
import vehicle_class  # noqa: E402
import vehicle_parse  # noqa: E402
import vehicle_vpic  # noqa: E402


class StubVpic(object):
    """The three vPIC calls the build makes, answered from a dict."""

    MAKES = {"TOYOTA": {"car"}, "HONDA": {"car", "motorcycle"}, "FORD": {"truck"}, "YAMAHA": {"motorcycle"},
             "NEW FLYER": {"bus"}, "ROVER": {"low speed vehicle (lsv)"}, "ACURA": {"car"}, "KAWASAKI": {"motorcycle"},
             "LANCE": {"motorcycle"}, "HINO": {"truck", "bus"}, "MERCEDES-BENZ": {"car"}, "DODGE": {"car", "truck"},
             "RAM": {"truck"}, "VOLVO": {"car"}, "LAND ROVER": {"car"}, "JAGUAR": {"car"}, "NISSAN": {"car", "truck"},
             "MINI": {"car"}, "CHEVROLET": {"car", "truck"}, "ISUZU": {"truck"},
             "CHRYSLER": {"car", "multipurpose passenger vehicle (mpv)"}, "GENZE": {"motorcycle"}}
    MODELS = {"TOYOTA": {"Camry", "Prius", "Prius C", "RAV4", "Van", "Corolla", "Corona"}, "HONDA": {"Civic", "PCX", "CR-V"},
              "ISUZU": {"NPR"}, "CHRYSLER": {"Caravan", "300"},
              "FORD": {"F-150"}, "YAMAHA": {"Zuma 125"}, "NEW FLYER": {"Xcelsior"}, "ACURA": {"CL", "TL"},
              "KAWASAKI": {"Ninja 400", "Ninja 650", "Ninja 7", "Vulcan 900"}, "LANCE": {"Havana"},
              "HINO": {"L6", "Conventional Type Truck"}, "MERCEDES-BENZ": {"M-Class", "C-Class"},
              "DODGE": {"Ram", "Charger"}, "RAM": {"1500", "2500"}, "VOLVO": {"XC90", "XC60"},
              "LAND ROVER": {"Defender"}, "JAGUAR": {"XK"}, "NISSAN": {"NV", "Quest"}, "MINI": {"Cooper"},
              "CHEVROLET": {"Silverado"}}
    MOTO = {"HONDA": {"PCX"}, "YAMAHA": {"Zuma 125"}, "KAWASAKI": {"Ninja 400", "Ninja 650", "Vulcan 900"}}

    def models_for_type(self, make, vehicle_type):
        return set(self.MOTO.get(make, ())) if vehicle_type == "motorcycle" else set()

    def makes(self):
        return {k: set(v) for k, v in self.MAKES.items()}

    def models(self, make):
        return set(self.MODELS.get(make, ()))

    # (trim, curb weight lb, overall height in, side glass height C in). The RAV4 has no height in 2015, so its row
    # falls back by height alone.
    TRIMS = {"TOYOTA": [("CAMRY 4DR SEDAN LE", 3300.0, 57.0, 15.0), ("CAMRY 4DR SEDAN XSE", 3500.0, 57.6, 15.0),
                        ("PRIUS 5DR", 3050.0, 58.7, 16.0), ("PRIUS C 5DR HATCH", 2500.0, 56.9, 15.0),
                        ("RAV4 AWD 4DR SUV", 3600.0, 67.0, 17.0)],
             "HONDA": [("CIVIC 4DR SEDAN", 2800.0, 55.7, 15.0)],
             "FORD": [("F-150 P/U REG CAB 2WD", 4500.0, 75.5, 18.0)],
             # Transport Canada's 1990s Acura trims lead with the engine size, and its early M-Class trims say ML320.
             "ACURA": [("3.0 CL 2DR COUPE", 3200.0, 54.7, 14.0)],
             "MERCEDES-BENZ": [("ML320 4DR SUV 4WD", 4800.0, 69.8, 17.0),
                               ("SPRINTER 2500 CARGO VAN 144-IN WB HIGH ROOF", 5800.0, 108.0, 20.0)],
             "VOLVO": [("XC90 AWD 4DR SUV", 4600.0, 69.9, 17.0)],
             "JAGUAR": [("XK 2DR COUPE", 3700.0, 52.0, 13.0), ("XKR 2DR COUPE", 3900.0, 52.0, 13.0)],
             "LAND ROVER": [("DEFENDER 110 4DR SUV", 5000.0, 77.0, 18.0)],
             "RAM": [("RAM 1500 QUAD CAB 2WD", 4900.0, 76.0, 18.0), ("RAM 2500 CREW CAB 4WD", 6500.0, 78.0, 18.0)]}
    # A Ram is a Dodge to model year 2010 (the stub's years run 2010 to 2020): its trims are filed under DODGE.
    DODGE_2010 = [("RAM 1500 QUAD CAB 2WD", 4700.0, 75.0, 18.0), ("RAM 2500 QUAD CAB 4WD", 6100.0, 77.0, 18.0)]

    def canadian_specs(self, make, year, field="CW"):
        if not 2010 <= year <= 2020:
            return []
        trims = self.TRIMS.get(make, [])
        if make == "RAM" and year < 2011:
            trims = []
        if make == "DODGE":
            trims = self.DODGE_2010 if year == 2010 else []
        out = []
        for t in trims:
            if field in ("OH", "FE") and year == 2015 and t[0].startswith("RAV4"):
                continue
            v = {"CW": t[1], "OH": t[2], "FE": t[2] - t[3] - vehicle_vpic.FRONT_END_GAP_IN}[field]
            out.append((t[0], v))
        return sorted(out)


def party(uid, case, num, make, year="2015", body="Passenger Car", ptype="Driver", when="2018-06-01T08:00:00.000"):
    return {"unique_id": str(uid), "case_id_pkey": str(case), "party_number_ckey": str(num), "party_type": ptype,
            "collision_datetime": when, "vehicle_year": year, "vehicle_make": make, "stwd_vehicle_type": body}


def fixture():
    """(tables, special rows by name). 120 plain Camry drivers so the Passenger Car average exists."""
    P = [party(i, 1000 + i, 1, "Toyota/Camry/Silver") for i in range(1, 121)]
    special = {
        "camry_2015": party(201, 2001, 1, "TOYT/CAMRY/WHI"),
        "prius_c": party(202, 2002, 1, "Toyota/Prius C/Blue"),
        "prius": party(203, 2003, 1, "TOYOTA PRIUS BLACK"),
        "no_year": party(204, 2004, 1, "Toyota/Camry/Gray", year=""),
        "year_1985": party(205, 2005, 1, "Toyota/Camry/Gray", year="1985"),
        "make_only": party(206, 2006, 1, "TOYOTA"),
        "motorcycle": party(207, 2007, 1, "Yamaha/Zuma 125/BLK", body="Motorcycle"),
        "pedestrian": party(208, 2008, 1, "", year="", body="Pedestrian", ptype="Pedestrian"),
        "bicycle": party(209, 2009, 2, "ROVER", year="", body="Bicycle", ptype="Bicyclist"),
        "bus": party(210, 2010, 1, "NFLY/Bus/Gray", year="", body="Other Bus"),
        "rav4_as_mc": party(211, 2011, 1, "TOYOTA/RAV4/WHITE", body="Motorcycle"),
        "unknown": party(212, 2012, 1, "UNKNOWN/BLACK", body="Not Stated"),
        "pickup": party(213, 2013, 1, "FORD/F150/WHITE", body="Pickup or Panel Truck"),
        "two_digit_year": party(214, 2014, 1, "Honda/Civic/Gray", year="15"),
        # A parked pickup heavier than the moving Camry in the same crash: the rollup must not credit it.
        "parked": party(215, 2001, 2, "FORD/F150/WHITE", body="Pickup or Panel Truck", ptype="Parked Vehicle"),
        # The stub has a 2015 RAV4 weight and no 2015 RAV4 height: the height alone takes the ten-year window.
        "rav4_2015": party(216, 2016, 1, "TOYOTA/RAV4/WHITE", body="Sport Utility Vehicle"),
        # The seven rows Bryan flagged in the 2026-11-28 sample, each read by hand.
        "acura_cl": party(217, 2017, 1, "ACURA/3.0CL/WHITE", year="2015"),
        "skytrak": party(218, 2018, 1, "SKYTRAK/10054/ORJ", body="Other Commercial"),
        "ninja": party(219, 2019, 1, "KAWASAKI/NINJA/GRN", body="Motorcycle"),
        "ninja_as_car": party(220, 2020, 1, "Kawasaki/Ninja/Black"),       # coded as a car; the make says motorcycle
        "lance_cabo": party(221, 2021, 1, "LANCE/CABO/BLACK", body="Motor Driven Cycle/Scooter"),
        "hino_268": party(222, 2022, 1, "Hino 268 White", body="Two Axle Truck"),
        "ml320": party(223, 2023, 1, "MERZ/ML320/SLV", body="Sport Utility Vehicle"),
        "ram_2018": party(224, 2024, 1, "DODGE/RAM1500/BLK", year="2018", body="Pickup or Panel Truck"),
        "ram_2010": party(225, 2025, 1, "RAM/1500/BLK", year="2010", body="Pickup or Panel Truck"),
        "dodge_ram_2010": party(226, 2026, 1, "DODGE/RAM/WHITE", year="2010", body="Pickup or Panel Truck"),
        "pcx": party(227, 2027, 1, "Honda/PCX 150/Black", body="Motor Driven Cycle/Scooter"),
        "honda_mc": party(228, 2028, 1, "HONDA BLACK", body="Moped"),
        # The five rows Bryan flagged in the v3 sample (2026-11-28), and two more of the same kinds.
        "mb_sprinter": party(229, 2029, 1, "MB/SPRINTER/WH", body="Minivan"),
        "ford_van": party(230, 2030, 1, "FORD / VAN / WHITE", body="Minivan"),
        "jaguar_xkr": party(231, 2031, 1, "Jaguar/ XKR/ Green"),
        "volvo_xc90": party(232, 2032, 1, "VOLVO/XC90BLACK", body="Sport Utility Vehicle"),
        "defender": party(233, 2033, 1, "LNDR/DEFN/BLK", body="Sport Utility Vehicle"),
        "nissan_van_minivan": party(234, 2034, 1, "NISSAN/VAN", body="Minivan"),
        "toyota_van": party(235, 2035, 1, "TOYOTA/VAN", body="Minivan"),
        # Two-wheelers and micromobility, from the v5 500-row samples (2026-11-29).
        "puch_bicycle": party(236, 2036, 1, "PUCH MAXI S", year="", body="Motorized Bicycle", ptype="Bicyclist"),
        "aventon_moped": party(237, 2037, 1, "Aventon/ blue", year="", body="Motor Driven Cycle/Scooter"),
        "dodge_on_pedestrian": party(238, 2038, 1, "DODGE", body="Pedestrian", ptype="Parked Vehicle"),
        "trek_bike": party(239, 2039, 2, "TREK/FX/BLK", year="", body="Bicycle", ptype="Bicyclist"),
        "talaria_mc": party(240, 2040, 1, "TALARIA/XXX/BLACK", year="", body="Motorcycle"),
        "ebike_text_moped": party(241, 2041, 1, "HONDA/ELECTRIC BIKE/BLK", year="", body="Motor Driven Cycle/Scooter"),
        "lime_motorized": party(242, 2042, 1, "LIME / GRN & WHITE", year="", body="Motorized Bicycle"),
        "genze_scoot": party(243, 2043, 1, "GENZE/ SCOOT/ MP/ RED", year="", body="Go-ped, ZIP Electric Scooter, Motorboard",
                             ptype="Other"),
        "moped_in_parens": party(244, 2044, 1, "MALAGA (MOPED)", year="", body="Motorcycle"),
        # The fifteen fixes from the Fable grade of v6 (2026-11-29), one row each.
        "corola": party(245, 2045, 1, "TOYT/COROLA"),
        "honda_cry": party(246, 2046, 1, "HONDA/CRY", body="Sport Utility Vehicle"),
        "chrysler_caravan": party(247, 2047, 1, "CHRYSLER/CARAVAN"),
        "isusu": party(248, 2048, 1, "ISUSU/PANEL VAN", body="Two Axle Truck"),
        "gense_scoot": party(249, 2049, 1, "GENSE/SCOOT", year="", body="Motor Driven Cycle/Scooter"),
        "civic_on_bike": party(250, 2050, 2, "CIVIC", year="", body="Bicycle", ptype="Bicyclist"),
    }
    P += list(special.values())
    V = []
    for i, p in enumerate(P[:5] + [special["pedestrian"], special["prius_c"]]):
        v = dict(p)
        v["unique_id"] = str(9000 + i)
        v["victim_id"] = "%s-%s-%d" % (p["case_id_pkey"], p["party_number_ckey"], i)
        V.append(v)
    C = [{"case_id_pkey": p["case_id_pkey"], "collision_datetime": p["collision_datetime"]}
         for p in sorted({p["case_id_pkey"]: p for p in P}.values(), key=lambda p: int(p["case_id_pkey"]))]
    C.append({"case_id_pkey": "3999", "collision_datetime": "2019-01-01T00:00:00.000"})  # a crash with no parties
    tables = {VF.PARTIES: (P, "1", "2026-11-25"), VF.VICTIMS: (V, "1", "2026-11-25"), VF.CRASHES: (C, "1", "2026-11-25")}
    return tables, special


GOLDEN_TEST = "raw,expected_make,expected_model,note\nTOYT/CAMRY/WHI,TOYOTA,Camry,\nUNKNOWN/BLACK,,,\n"
SMALL = {"row_floors": {"parties-vehicles.csv": 10, "victims-vehicles.csv": 5, "crashes-vehicles.csv": 10},
         "rate_floors": {k: 0.0 for k in vehicle_checks.RATE_FLOORS}}


def rows_of(text):
    return list(csv.DictReader(io.StringIO(text)))


class Fixes(unittest.TestCase):
    """The 2026-11-28 parser fixes, one hand-read row each."""

    def setUp(self):
        tables, self.special = fixture()
        out = VF.build(tables, VF.Vpic(StubVpic()), log=lambda *a: None)
        rows = {r["unique_id"]: r for r in rows_of(out["parties-vehicles.csv"])}
        self.s = {k: rows[v["unique_id"]] for k, v in self.special.items()}
        self.crashes = {r["case_id_pkey"]: r for r in rows_of(out["crashes-vehicles.csv"])}

    def got(self, k, *cols):
        return tuple(self.s[k][c] for c in cols)

    def test_engine_size_before_the_model(self):
        self.assertEqual(self.got("acura_cl", "vehicle_make_clean", "vehicle_model_clean", "estimated_vehicle_weight_lb",
                                  "vehicle_match_method"), ("ACURA", "CL", "3200", "exact_make_model_year"))

    def test_construction_equipment_has_a_class_and_no_weight(self):
        self.assertEqual(self.got("skytrak", "vehicle_make_clean", "vehicle_class", "estimated_vehicle_weight_lb",
                                  "vehicle_match_method"), ("SKYTRAK", "construction or heavy equipment", "", "unmatched"))

    def test_motorcycle_family_and_typical_weight(self):
        typical = str(int(round(vehicle_class.Classes().typical_weight("motorcycle")[0])))
        for k in ("ninja", "ninja_as_car"):
            self.assertEqual(self.got(k, "vehicle_model_clean", "vehicle_class", "estimated_vehicle_weight_lb",
                                      "vehicle_match_method", "estimated_vehicle_height_in"),
                             ("Ninja", "motorcycle or scooter", typical, "type_typical", ""))

    def test_scooters_and_mopeds_by_type(self):
        t = vehicle_class.Classes()
        scooter, moped = (str(int(round(t.typical_weight(x)[0]))) for x in ("scooter", "moped"))
        self.assertEqual(self.got("lance_cabo", "vehicle_model_clean", "estimated_vehicle_weight_lb"), ("Cabo", scooter))
        self.assertEqual(self.got("pcx", "vehicle_class", "estimated_vehicle_weight_lb"), ("motorcycle or scooter", scooter))
        self.assertEqual(self.got("honda_mc", "vehicle_class", "estimated_vehicle_weight_lb"), ("motorcycle or scooter", moped))

    def test_medium_truck_by_gvwr_class(self):
        lb = str(int(round(vehicle_class.Classes().typical_weight("gvwr_6")[0])))
        self.assertEqual(self.got("hino_268", "vehicle_model_clean", "vehicle_class", "vehicle_gvwr_class",
                                  "estimated_vehicle_weight_lb", "vehicle_match_method"),
                         ("268", "medium truck (3-6)", "6", lb, "type_typical"))
        # The Hino is the heaviest vehicle in its crash, with no height.
        self.assertEqual(self.crashes["2022"]["heaviest_vehicle_weight_lb"], lb)

    def test_ml320_is_an_m_class_with_its_own_weight(self):
        self.assertEqual(self.got("ml320", "vehicle_model_clean", "estimated_vehicle_weight_lb", "vehicle_match_method"),
                         ("M-Class", "4800", "exact_make_model_year"))

    def test_ram_1500_by_model_year(self):
        self.assertEqual(self.got("ram_2018", "vehicle_make_clean", "vehicle_model_clean", "estimated_vehicle_weight_lb"),
                         ("RAM", "1500", "4900"))
        self.assertEqual(self.got("ram_2010", "vehicle_make_clean", "vehicle_model_clean", "estimated_vehicle_weight_lb"),
                         ("DODGE", "Ram 1500", "4700"))
        # Splitting the Ram 1500 out leaves the plain Dodge Ram every Ram trim: the mean of 4,700 and 6,100.
        self.assertEqual(self.got("dodge_ram_2010", "vehicle_model_clean", "estimated_vehicle_weight_lb"), ("Ram", "5400"))

    def test_front_end_height_is_overall_less_glass_less_6_cm(self):
        fe = (57.0 + 57.6) / 2 - 15.0 - 6 / 2.54
        self.assertEqual(self.got("camry_2015", "estimated_front_end_height_in", "vehicle_front_end_match_method"),
                         ("%.1f" % fe, "exact_make_model_year"))
        self.assertEqual(self.crashes["2001"]["heaviest_vehicle_front_end_height_in"], "%.1f" % fe)
        self.assertEqual(self.got("ninja", "estimated_front_end_height_in", "vehicle_front_end_match_method"), ("", "unmatched"))


    def test_mb_is_mercedes_and_a_sprinter_is_a_full_size_van(self):
        self.assertEqual(self.got("mb_sprinter", "vehicle_make_clean", "vehicle_model_clean", "vehicle_class",
                                  "estimated_vehicle_weight_lb", "vehicle_match_method"),
                         ("MERCEDES-BENZ", "Sprinter", "full-size van", "5800", "exact_make_model_year"))

    def test_a_van_with_no_model_is_a_full_size_van(self):
        lb = str(int(round(vehicle_class.Classes().typical_weight("van")[0])))
        self.assertEqual(self.got("ford_van", "vehicle_make_clean", "vehicle_model_clean", "vehicle_class",
                                  "estimated_vehicle_weight_lb", "vehicle_match_method"),
                         ("FORD", "", "full-size van", lb, "type_typical"))
        # Nissan sold the Quest, so a Nissan van coded as a minivan stays one; Toyota sells only minivans.
        for k in ("nissan_van_minivan", "toyota_van"):
            self.assertEqual(self.got(k, "vehicle_class", "vehicle_match_method"), ("light vehicle", "unmatched"))  # the stub has no Minivan average

    def test_xkr_xc90_and_defender(self):
        self.assertEqual(self.got("jaguar_xkr", "vehicle_model_clean", "estimated_vehicle_weight_lb"), ("XKR", "3900"))
        self.assertEqual(self.got("volvo_xc90", "vehicle_model_clean", "estimated_vehicle_weight_lb"), ("XC90", "4600"))
        self.assertEqual(self.got("defender", "vehicle_make_clean", "vehicle_model_clean", "estimated_vehicle_weight_lb"),
                         ("LAND ROVER", "Defender", "5000"))


class Build(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="vehicle-fields-test-")
        self.golden = os.path.join(self.tmp, "golden.csv")
        with open(self.golden, "w") as fh:
            fh.write(GOLDEN_TEST)
        self.out = os.path.join(self.tmp, "out")
        self.committed = {n: os.path.join(self.tmp, "committed", n) for n in VF.COMMITTED}
        self.args = dict(SMALL, golden_path=self.golden)
        self.tables, self.special = fixture()

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def build(self, tables=None):
        return VF.build(tables or self.tables, VF.Vpic(StubVpic()), log=lambda *a: None)

    def write(self, outputs):
        return VF.write(outputs, out_dir=self.out, committed=self.committed, check_args=self.args)

    def by_uid(self, outputs):
        return {r["unique_id"]: r for r in rows_of(outputs["parties-vehicles.csv"])}

    def test_weights_and_methods(self):
        out = self.build()
        got = self.by_uid(out)
        body = json.loads(out["body-type-averages.json"])
        s = {k: got[v["unique_id"]] for k, v in self.special.items()}
        self.assertEqual((s["camry_2015"]["vehicle_make_clean"], s["camry_2015"]["vehicle_model_clean"]), ("TOYOTA", "Camry"))
        self.assertEqual(s["camry_2015"]["estimated_vehicle_weight_lb"], "3400")   # mean of the two Camry trims
        self.assertEqual(s["camry_2015"]["vehicle_match_method"], "exact_make_model_year")
        self.assertEqual(s["prius_c"]["estimated_vehicle_weight_lb"], "2500")      # its own trim, not the Prius
        self.assertEqual(s["prius"]["estimated_vehicle_weight_lb"], "3050")
        self.assertEqual(s["no_year"]["vehicle_match_method"], "model_10yr_avg")
        self.assertEqual(s["no_year"]["estimated_vehicle_weight_lb"], "3400")
        self.assertEqual(s["year_1985"]["vehicle_match_method"], "body_type_avg")  # no trims within five years
        self.assertIn("no Transport Canada trims", s["year_1985"]["vehicle_match_reason"])
        self.assertEqual(s["make_only"]["vehicle_match_method"], "body_type_avg")
        # The Passenger Car average is over every exact weight of that body type: 120 Camrys and the rest.
        self.assertEqual(s["make_only"]["estimated_vehicle_weight_lb"], str(body["Passenger Car"]["weight_lb"]))
        self.assertTrue(3300 < body["Passenger Car"]["weight_lb"] < 3400, body)
        # A Zuma 125 is a scooter: vPIC weighs no two-wheelers, so it takes the scooter's typical weight.
        self.assertEqual((s["motorcycle"]["vehicle_match_method"], s["motorcycle"]["vehicle_class"]),
                         ("type_typical", "motorcycle or scooter"))
        self.assertEqual(s["pedestrian"]["vehicle_match_method"], "not_applicable")
        self.assertEqual((s["bicycle"]["vehicle_match_method"], s["bicycle"]["vehicle_make_clean"]), ("not_applicable", ""))
        self.assertEqual((s["bus"]["vehicle_make_clean"], s["bus"]["vehicle_match_method"]), ("NEW FLYER", "unmatched"))
        self.assertIn("conflicts", s["rav4_as_mc"]["vehicle_match_reason"])
        self.assertEqual(s["unknown"]["vehicle_make_clean"], "")
        self.assertEqual(s["pickup"]["estimated_vehicle_weight_lb"], "4500")
        self.assertEqual(s["two_digit_year"]["vehicle_match_method"], "model_10yr_avg")  # "15" is not a model year

    def test_two_wheelers_and_micromobility(self):
        got = self.by_uid(self.build())
        s = {k: got[v["unique_id"]] for k, v in self.special.items()}
        row = lambda k: (s[k]["vehicle_make_clean"], s[k]["vehicle_class"], s[k]["vehicle_match_method"])  # noqa: E731
        self.assertEqual(row("puch_bicycle"), ("PUCH", "motorcycle or scooter", "type_typical"))  # a moped brand
        self.assertEqual(row("aventon_moped"), ("AVENTON", "e-bike", "not_applicable"))  # an e-bike brand on a moped row
        self.assertEqual(row("dodge_on_pedestrian"), ("DODGE", "", "not_applicable"))  # the make kept, not weighed
        self.assertEqual(row("trek_bike"), ("TREK", "bicycle", "not_applicable"))
        self.assertEqual(row("talaria_mc"), ("TALARIA", "motorcycle or scooter", "type_typical"))  # an electric dirt bike
        self.assertEqual(row("ebike_text_moped")[1:], ("e-bike", "not_applicable"))  # the text says electric bike
        self.assertEqual(row("lime_motorized"), ("LIME", "e-scooter or board", "not_applicable"))  # a fleet's e-scooter
        mm = lambda k: (s[k]["vehicle_make_clean"], s[k]["vehicle_model_clean"])  # noqa: E731
        self.assertEqual(mm("corola"), ("TOYOTA", "Corolla"))            # one edit from Corona too: Corolla
        self.assertEqual(mm("honda_cry"), ("HONDA", "CR-V"))
        self.assertEqual(mm("chrysler_caravan"), ("CHRYSLER", "Caravan"))
        self.assertIn("Caravan", VF.MINIVAN_MODELS["CHRYSLER"])  # a Chrysler Caravan takes the Minivan average
        self.assertEqual(mm("isusu")[0], "ISUZU")
        self.assertEqual(row("gense_scoot")[:2], ("GENZE", "motorcycle or scooter"))  # GENSE is GenZe
        self.assertEqual(row("civic_on_bike")[0], "")                     # CIVIC is no bicycle brand
        self.assertEqual(row("genze_scoot")[1:], ("motorcycle or scooter", "type_typical"))  # Scoot's seated GenZe
        self.assertEqual((s["moped_in_parens"]["estimated_vehicle_weight_lb"], s["moped_in_parens"]["vehicle_match_method"]),
                         ("%d" % vehicle_class.Classes().typical_weight("moped")[0], "type_typical"))  # (MOPED) is a moped

    def test_heights_and_methods(self):
        out = self.build()
        got = self.by_uid(out)
        body = json.loads(out["body-type-averages.json"])
        s = {k: got[v["unique_id"]] for k, v in self.special.items()}

        def hm(k):
            return (s[k]["estimated_vehicle_height_in"], s[k]["vehicle_height_match_method"])
        self.assertEqual(hm("camry_2015"), ("57.3", "exact_make_model_year"))     # mean of the two Camry trims
        self.assertEqual(hm("prius_c"), ("56.9", "exact_make_model_year"))        # its own trim, as for weight
        self.assertEqual(hm("no_year"), ("57.3", "model_10yr_avg"))
        self.assertEqual(hm("pickup"), ("75.5", "exact_make_model_year"))
        # Weight exact, height from the window: each figure takes its own method.
        self.assertEqual(s["rav4_2015"]["vehicle_match_method"], "exact_make_model_year")
        self.assertEqual(hm("rav4_2015"), ("67.0", "model_10yr_avg"))
        self.assertEqual(hm("make_only"), ("%.1f" % body["Passenger Car"]["height_in"], "body_type_avg"))
        self.assertTrue(57.0 < body["Passenger Car"]["height_in"] < 58.0, body)
        self.assertEqual(hm("year_1985")[1], "body_type_avg")
        self.assertEqual(hm("motorcycle"), ("", "unmatched"))                     # a typical weight, no height
        self.assertEqual(hm("rav4_as_mc"), ("", "unmatched"))                     # the weight conflict drops it too
        self.assertEqual(hm("bus"), ("", "unmatched"))
        self.assertEqual(hm("pedestrian"), ("", "not_applicable"))
        self.assertEqual(hm("bicycle"), ("", "not_applicable"))
        # A victim carries its party's height.
        victims = rows_of(out["victims-vehicles.csv"])
        v = next(v for v in victims if v["party_number_ckey"] == "1" and v["case_id_pkey"] == "2002")
        self.assertEqual(v["estimated_vehicle_height_in"], "56.9")

    def test_rows_kept_and_crash_rollup(self):
        out = self.build()
        self.assertEqual(len(rows_of(out["parties-vehicles.csv"])), len(self.tables[VF.PARTIES][0]))
        self.assertEqual(len(rows_of(out["victims-vehicles.csv"])), len(self.tables[VF.VICTIMS][0]))
        crashes = {r["case_id_pkey"]: r for r in rows_of(out["crashes-vehicles.csv"])}
        self.assertEqual(len(crashes), len(self.tables[VF.CRASHES][0]))
        self.assertEqual(crashes["3999"]["motor_vehicle_parties"], "0")
        self.assertEqual(crashes["2013"]["heaviest_vehicle_weight_lb"], "4500")
        # Crash 2001: a moving Camry and a parked F-150. The parked car is counted apart and is not the heaviest.
        self.assertEqual((crashes["2001"]["motor_vehicle_parties"], crashes["2001"]["parked_vehicle_parties"]), ("1", "1"))
        self.assertEqual(crashes["2001"]["heaviest_vehicle_weight_lb"], "3400")
        # The height is the heaviest vehicle's, not the tallest: the parked F-150 is taller and is left out.
        self.assertEqual(crashes["2001"]["heaviest_vehicle_height_in"], "57.3")
        self.assertEqual(crashes["2013"]["heaviest_vehicle_height_in"], "75.5")
        self.assertEqual(crashes["3999"]["heaviest_vehicle_height_in"], "")

    def test_good_build_passes_and_rerun_changes_nothing(self):
        out = self.build()
        self.assertTrue(self.write(out))
        snap = self.snapshot()
        again = self.build()
        self.assertEqual(out, again, "a second build from the same inputs differs")
        self.assertTrue(self.write(again))
        self.assertEqual(snap, self.snapshot())

    def snapshot(self):
        out = {}
        for n in sorted(os.listdir(self.out)):
            with open(os.path.join(self.out, n)) as fh:
                out[n] = fh.read()
        return out

    def results(self, outputs, prev=None):
        stage = os.path.join(self.tmp, "stage")
        shutil.rmtree(stage, ignore_errors=True)
        os.makedirs(stage)
        for n, t in outputs.items():
            with open(os.path.join(stage, n), "w") as fh:
                fh.write(t)
        return {r.check: r for r in vehicle_checks.run(stage, prev_root=prev, **self.args)}

    def assertFails(self, results, check):
        self.assertIn(check, results, sorted(results))
        self.assertFalse(results[check].ok, "%s should fail: %s" % (check, results[check]))

    def test_body_average_in_kilograms_fails(self):
        out = self.build()
        body = json.loads(out["body-type-averages.json"])
        self.assertTrue(self.results(out)["body_avg[Passenger Car]"].ok)
        body["Passenger Car"]["weight_lb"] = round(body["Passenger Car"]["weight_lb"] / 2.2046)
        bad = dict(out, **{"body-type-averages.json": json.dumps(body)})
        self.assertFails(self.results(bad), "body_avg[Passenger Car]")

    def test_body_average_height_in_centimetres_fails(self):
        out = self.build()
        body = json.loads(out["body-type-averages.json"])
        self.assertTrue(self.results(out)["body_avg_height[Passenger Car]"].ok)
        body["Passenger Car"]["height_in"] = round(body["Passenger Car"]["height_in"] * 2.54, 1)
        bad = dict(out, **{"body-type-averages.json": json.dumps(body)})
        self.assertFails(self.results(bad), "body_avg_height[Passenger Car]")

    def test_height_out_of_bounds_fails(self):
        out = self.build()
        rows = rows_of(out["parties-vehicles.csv"])
        r = next(r for r in rows if r["vehicle_height_match_method"] == "exact_make_model_year")
        r["estimated_vehicle_height_in"] = "145.5"   # a car's height in centimetres
        out["parties-vehicles.csv"] = VF.to_csv(rows, VF.PARTY_OUT)
        self.assertFails(self.results(out), "parties-vehicles.csv.each")

    def mutate(self, pick, **cols):
        out = self.build()
        rows = rows_of(out["parties-vehicles.csv"])
        r = next(r for r in rows if pick(r))
        r.update(cols)
        out["parties-vehicles.csv"] = VF.to_csv(rows, VF.PARTY_OUT)
        return self.results(out)

    def test_type_typical_on_a_car_fails(self):
        self.assertFails(self.mutate(lambda r: r["vehicle_match_method"] == "body_type_avg", vehicle_match_method="type_typical"),
                         "parties-vehicles.csv.each")

    def test_gvwr_class_off_its_range_fails(self):
        self.assertFails(self.mutate(lambda r: r["vehicle_class"] == "medium truck (3-6)", vehicle_gvwr_class="8"),
                         "parties-vehicles.csv.each")

    def test_front_end_above_the_roof_fails(self):
        self.assertFails(self.mutate(lambda r: r["vehicle_front_end_match_method"] == "exact_make_model_year",
                                     estimated_front_end_height_in="70.0"), "parties-vehicles.csv.each")

    def test_truck_weight_on_a_motorcycle_fails(self):
        self.assertFails(self.mutate(lambda r: r["vehicle_class"] == "motorcycle or scooter",
                                     estimated_vehicle_weight_lb="13000"), "parties-vehicles.csv.each")

    def test_body_average_front_end_in_centimetres_fails(self):
        out = self.build()
        body = json.loads(out["body-type-averages.json"])
        self.assertTrue(self.results(out)["body_avg_front_end[Passenger Car]"].ok)
        body["Passenger Car"]["front_end_height_in"] = round(body["Passenger Car"]["front_end_height_in"] * 2.54, 1)
        bad = dict(out, **{"body-type-averages.json": json.dumps(body)})
        self.assertFails(self.results(bad), "body_avg_front_end[Passenger Car]")

    def test_height_without_method_fails(self):
        out = self.build()
        rows = rows_of(out["parties-vehicles.csv"])
        r = next(r for r in rows if r["vehicle_height_match_method"] == "unmatched")
        r["estimated_vehicle_height_in"] = "60.0"
        out["parties-vehicles.csv"] = VF.to_csv(rows, VF.PARTY_OUT)
        self.assertFails(self.results(out), "parties-vehicles.csv.each")

    def test_victim_height_differs_from_party_fails(self):
        out = self.build()
        rows = rows_of(out["victims-vehicles.csv"])
        for r in rows:
            if r["estimated_vehicle_height_in"]:
                r["estimated_vehicle_height_in"] = "99.0"
        out["victims-vehicles.csv"] = VF.to_csv(rows, VF.VICTIM_OUT)
        self.assertFails(self.results(out), "victims-vehicles.csv.victim_matches_party")

    def test_height_rate_floor_fails(self):
        self.args["rate_floors"] = dict(self.args["rate_floors"], exact_height_of_motor=0.99)
        self.assertFails(self.results(self.build()), "rate[exact_height_of_motor]")

    def test_duplicate_input_row_fails_and_keeps_previous_build(self):
        self.assertTrue(self.write(self.build()))
        before = self.snapshot()["parties-vehicles.csv"]
        P, m, d = self.tables[VF.PARTIES]
        bad = dict(self.tables)
        bad[VF.PARTIES] = (P + [dict(P[0])], m, d)
        out = self.build(bad)
        self.assertFails(self.results(out), "parties-vehicles.csv.unique[unique_id]")
        self.assertFalse(self.write(out))
        self.assertEqual(before, self.snapshot()["parties-vehicles.csv"])

    def test_dropped_output_row_fails(self):
        out = self.build()
        lines = out["parties-vehicles.csv"].splitlines(True)
        out["parties-vehicles.csv"] = "".join(lines[:-1])
        self.assertFails(self.results(out), "parties-vehicles.csv.rows_exact")

    def test_short_read_against_previous_build_fails(self):
        self.assertTrue(self.write(self.build()))
        P, m, d = self.tables[VF.PARTIES]
        bad = dict(self.tables)
        bad[VF.PARTIES] = (P[: len(P) // 2], m, d)
        self.assertFails(self.results(self.build(bad), prev=self.out), "parties-vehicles.csv.rows")

    def test_weight_out_of_bounds_fails(self):
        out = self.build()
        rows = rows_of(out["parties-vehicles.csv"])
        rows[0]["estimated_vehicle_weight_lb"] = "50000"
        out["parties-vehicles.csv"] = VF.to_csv(rows, VF.PARTY_OUT)
        self.assertFails(self.results(out), "parties-vehicles.csv.each")

    def test_weight_without_method_fails(self):
        out = self.build()
        rows = rows_of(out["parties-vehicles.csv"])
        r = next(r for r in rows if r["vehicle_match_method"] == "unmatched")
        r["estimated_vehicle_weight_lb"] = "3000"
        out["parties-vehicles.csv"] = VF.to_csv(rows, VF.PARTY_OUT)
        self.assertFails(self.results(out), "parties-vehicles.csv.each")

    def test_victim_with_no_party_fails(self):
        out = self.build()
        rows = rows_of(out["victims-vehicles.csv"])
        rows[0]["party_number_ckey"] = "9"
        out["victims-vehicles.csv"] = VF.to_csv(rows, VF.VICTIM_OUT)
        self.assertFails(self.results(out), "victims-vehicles.csv>parties.join")

    def test_golden_mismatch_fails(self):
        with open(self.golden, "w") as fh:
            fh.write("raw,expected_make,expected_model,note\nTOYT/CAMRY/WHI,TOYOTA,Corolla,deliberately wrong\n")
        self.assertFails(self.results(self.build()), "golden")

    def test_rate_floor_fails(self):
        self.args["rate_floors"] = dict(self.args["rate_floors"], exact_of_motor=0.99)
        self.assertFails(self.results(self.build()), "rate[exact_of_motor]")


class Parser(unittest.TestCase):
    def setUp(self):
        s = StubVpic()
        self.m = vehicle_parse.Matcher(s.makes(), s.models, common_makes=["TOYOTA", "HONDA", "DODGE"])

    def test_cases(self):
        def mm(raw):
            p = self.m.parse(raw)
            return (p.make, p.model)
        self.assertEqual(mm("TOYOTA/CAMERY/SILVER"), ("TOYOTA", "Camry"))      # misspelling
        self.assertEqual(mm("TOYOYTA/PRIUS"), ("TOYOTA", "Prius"))             # misspelt common make
        self.assertEqual(mm("Toyota/Van/White"), ("TOYOTA", None))             # a body word is not a model
        self.assertEqual(mm("ROVER"), (None, None))                            # low speed vehicle maker needs an alias
        self.assertEqual(mm("WHITE/TOYOTA/RAV 4"), ("TOYOTA", "RAV4"))
        self.assertEqual(self.m.parse("TOYOTA/PRI").model, "Prius")            # Prius C only extends Prius
        self.assertEqual(mm("VOLVO/XC90BLACK"), ("VOLVO", "XC90"))             # a colour run onto the model
        self.assertEqual(mm("VOLVO/XC90BLK"), ("VOLVO", "XC90"))
        self.assertEqual(mm("VOLVO/XC70BLACK"), ("VOLVO", None))               # peeled only onto a known model
        self.assertEqual(mm("MINI VAN"), (None, None))                         # a minivan, not a MINI
        self.assertEqual(mm("NISSAN/VAN/NV1500"), ("NISSAN", "NV"))            # a body word before the model
        self.assertEqual(self.m.parse("FORD/VAN/WHITE").body, "van")
        self.assertEqual(self.m.parse("FORD/MINI VAN").body, "minivan")
        self.assertEqual(self.m.parse("CHEVROLET/PK/BROWN").body, "pickup")    # a body word in the text
        self.assertEqual(self.m.parse("HONDA SCOOTER BLK").body, "scooter")
        self.assertEqual(mm("TOYOTA OR HONDA/GREEN"), (None, None))            # two makes named: no make
        self.assertEqual(mm("HONDA/TOYOTA"), (None, None))
        self.assertEqual(mm("DODGE/RAM"), ("DODGE", "Ram"))                    # a model of the make, not a second make
        self.assertEqual(mm("TOYOTA/CAMRY/OR"), ("TOYOTA", "Camry"))           # OR is orange here

    def test_trim_model_first_and_wrong_make(self):
        makes = {"CHEVROLET": {"car", "truck"}, "BUICK": {"car"}, "MERCURY": {"car", "truck"}, "TOYOTA": {"car"},
                 "HONDA": {"car", "motorcycle"}, "GIANT": {"motorcycle"}, "HARLEY-DAVIDSON": {"motorcycle"},
                 "HYUNDAI": {"car"}}
        models = {"CHEVROLET": {"Equinox", "Silverado"}, "BUICK": {"Enclave"}, "MERCURY": {"Mariner"},
                  "TOYOTA": {"Camry", "Prius"}, "HONDA": {"Civic", "Interceptor"}, "HYUNDAI": {"Kona"},
                  "HARLEY-DAVIDSON": {"FXDLS / Low Rider S", "FXD"}}
        m = vehicle_parse.Matcher(makes, lambda k: set(models.get(k, ())), aliases={"CHEVY": ("CHEVROLET", None)},
                                  model_aliases={}, common_makes=["CHEVROLET", "BUICK", "MERCURY", "TOYOTA", "HONDA", "HYUNDAI"])
        mm = lambda raw: (lambda p: (p.make, p.model))(m.parse(raw))
        self.assertEqual(mm("Chevy/EquinoxLTZ/SLR"), ("CHEVROLET", "Equinox"))   # a trim run onto the model
        self.assertEqual(mm("TOYOTA/CAMRYXLE"), ("TOYOTA", "Camry"))
        self.assertEqual(mm("HARLEY/FXDLS"), (None, None))                      # no alias for HARLEY in this stub
        self.assertEqual(mm("HARLEY-DAVIDSON/FXDLS"), ("HARLEY-DAVIDSON", "FXDLS / Low Rider S"))  # not FXD + LS
        self.assertEqual(mm("BUICK MARINER/GRN"), ("MERCURY", "Mariner"))       # the model's make, not the one named
        self.assertEqual(mm("HONDA/PRIUS"), ("TOYOTA", "Prius"))
        self.assertEqual(mm("EQUINOX/CHEVY"), ("CHEVROLET", "Equinox"))         # the model first
        self.assertEqual(mm("CAMRY/4D"), ("TOYOTA", "Camry"))
        self.assertEqual(mm("CAMRY/SCHWINN"), (None, None))                     # a word that is no make: not sure
        self.assertEqual(mm("KONA"), (None, None))                              # a bicycle brand too
        self.assertEqual(mm("GIANT/CAMRY"), ("GIANT", None))                    # named make not a car maker

    def test_shared_first_word_badge_and_brands(self):
        makes = {"ROYAL ENFIELD": {"motorcycle"}, "ROYAL ALLOY": {"motorcycle"}, "BMW": {"car", "motorcycle"},
                 "MINI": {"car"}}
        models = {"ROYAL ENFIELD": {"Continental GT", "Bullet"}, "ROYAL ALLOY": {"GT150"}, "MINI": {"Cooper"},
                  "BMW": {"X5"}}
        m = vehicle_parse.Matcher(makes, lambda k: set(models.get(k, ())), aliases={},
                                  model_aliases={("ROYAL ENFIELD", "CONTGT"): "Continental GT"}, common_makes=["BMW", "MINI"])
        mm = lambda raw: (lambda p: (p.make, p.model))(m.parse(raw))  # noqa: E731
        self.assertEqual(mm("ROYAL/CONT GT"), ("ROYAL ENFIELD", "Continental GT"))  # the model says which ROYAL
        self.assertEqual(mm("ROYAL/150"), (None, None))                              # neither's model: no make
        self.assertEqual(mm("BMW/MINI COOPER"), ("MINI", "Cooper"))                  # the badge under its parent
        self.assertEqual(m.parse("OTHER/MOPED").body, "moped")                       # a body word with no make
        b = vehicle_class.load_brands()
        bo = lambda k, body="x": (vehicle_class.brand_of(k, b, body) or (None,))[0]  # noqa: E731
        self.assertEqual(bo("DURLTRON SCOOTER"), "DUALTRON")                         # one edit from a brand
        self.assertEqual(bo("HIBAY/S2"), "HIBOY")
        self.assertEqual(bo("BAY WHEEL BYCICLE"), "BAY WHEELS")
        self.assertIsNone(bo("BLACK"))                                               # a colour is never a brand
        self.assertIsNone(bo("JENSON BIKES"))
        self.assertIsNone(bo("METEOR GT/M8"))                                        # GT only on a Bicycle body
        self.assertEqual(bo("GT ZR 1000", "Bicycle"), "GT")
        self.assertEqual(bo("DIAMOND/BIKE", "Bicycle"), "DIAMONDBACK")
        self.assertEqual(bo("HOVERFLY"), "HOVERFLY")                                 # not HOVER-1
        self.assertEqual(bo("HOVER/ELI"), "HOVER-1")
        self.assertEqual(bo("CIRCOOTER/MATE"), "CIRCOOTER")
        self.assertEqual(b[vehicle_class._words("CIRCOOTER")[0]][1], "e-scooter")
        self.assertEqual(bo("ENGWE/EP-2 PRO"), "ENGWE")
        self.assertEqual(bo("VIVI SPORT E BIKE"), "VIVI")
        self.assertEqual(bo("MIKE BUFF/BIG RIPPER"), "SE BIKES")                   # an SE model names SE
        for raw, brand in (("MISSION BICYCLE", "MISSION"), ("FAIRDALE/WEEKENDER", "FAIRDALE"), ("SWOBO", "SWOBO"),
                           ("DACCORDI", "DACCORDI"), ("CNNONDLE", "CANNONDALE"), ("FARRADAY E-BIKE", "FARADAY"),
                           ("JOYOR SCOOTER", "JOYOR"), ("SPLACH/E-SCOTER", "SPLACH"), ("GENSE", "GENZE")):
            self.assertEqual(bo(raw), brand)
        self.assertEqual(bo("RAD POWER/MISSION"), "RAD POWER BIKES")              # the Rad Mission stays Rad
        self.assertIsNone(bo("TRUCK"))                                            # one edit from a brand, not one
        self.assertIsNone(bo("CIVIC"))

    def test_text_body_word_sets_the_two_wheeler_type(self):
        t = vehicle_class.Classes()
        self.assertEqual(t.classify("HONDA", None, "Motorcycle", {"car", "motorcycle"}, set(), named="scooter").type, "scooter")
        self.assertEqual(t.classify("YAMAHA", None, "Motor Driven Cycle/Scooter", {"motorcycle"}, set(), named="moped").type,
                         "moped")
        van = t.classify("FORD", None, "Minivan", {"truck"}, set(), named="van")
        self.assertEqual((van.vehicle_class, van.type), ("full-size van", "van"))
        # A Transit coded as a bus is a cutaway shuttle bus.
        self.assertEqual(t.classify("FORD", "Transit", "Paratransit", {"truck"}, set()).vehicle_class, "bus")


class VpicCache(unittest.TestCase):
    def test_cached_answer_needs_no_network(self):
        tmp = tempfile.mkdtemp(prefix="vpic-cache-test-")
        old = vehicle_vpic.CACHE
        try:
            vehicle_vpic.CACHE = tmp
            url = vehicle_vpic.BASE + "GetModelsForMake/TOYOTA?format=json"
            with open(vehicle_vpic._path(url), "w") as fh:
                json.dump({"url": url, "results": [{"Model_Name": "Camry"}]}, fh)
            vehicle_vpic.set_offline(True)
            self.assertEqual(vehicle_vpic.models("TOYOTA"), {"Camry"})
            with self.assertRaises(vehicle_vpic.Offline):
                vehicle_vpic.models("HONDA")
        finally:
            vehicle_vpic.set_offline(False)
            vehicle_vpic.CACHE = old
            shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    unittest.main(verbosity=1)
