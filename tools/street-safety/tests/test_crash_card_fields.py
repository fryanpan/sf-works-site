#!/usr/bin/env python3
"""Tests that a crash card shows what the report records about where each party was and what it was doing (Bryan,
2026-12-10, on the crash details: "we're missing the location or direction of key players"), and the recorded factors
the card left out: view blocked, inattention, thrown from the vehicle. Rows below are made up, in DataSF's own words.

    python3 tools/street-safety/tests/test_crash_card_fields.py
Standard library only."""
import collections
import importlib.util
import pathlib
import sys
import unittest

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
_spec = importlib.util.spec_from_file_location("hin_crash_cards", ROOT / "tools/street-safety/hin_crash_cards.py")
H = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(H)


def street_names():
    """hin-people-map.py's name functions alone: the whole script needs numpy and its data."""
    import ast
    import re
    tree = ast.parse((ROOT / "tools/street-safety/hin-people-map.py").read_text())
    ns = {"re": re}
    for f in tree.body:
        if isinstance(f, ast.FunctionDef) and f.name in ("street_name", "block_name"):
            exec(compile(ast.Module([f], []), "hin-people-map.py", "exec"), ns)
    return ns

CRASH = {"case_id_pkey": "1", "collision_datetime": "2023-05-01T09:00:00.000", "collision_time": "09:00:00", "primary_rd": "GRANT AVE",
         "secondary_rd": "BROADWAY", "distance": "0", "direction": "Not Stated", "intersection": "Intersection <= 20ft",
         "ped_action": "Crossing in Crosswalk at Intersection"}
CAR = {"party_number_ckey": "1", "party_type": "Driver", "at_fault": "Yes", "dir_of_travel": "North", "move_pre_acc": "Proceeding Straight",
       "stwd_vehicle_type": "Passenger Car", "street_of_travel": "GRANT AVE"}
WALKER = {"party_number_ckey": "2", "party_type": "Pedestrian", "at_fault": "No", "dir_of_travel": "West", "move_pre_acc": "Proceeding Straight",
          "stwd_vehicle_type": "Pedestrian", "street_of_travel": "BROADWAY"}
# Two streets crossing at the point: legs [x, y, bearing, name].
LEGS = [[0, 0, 0, "Guerrero St"], [0, 0, 180, "Guerrero St"], [0, 0, 90, "Ofarrell St"], [0, 0, 270, "Ofarrell St"]]


def card(crash={}, parties=((CAR, {}), (WALKER, {})), victims=()):
    return H.card(dict(CRASH, **crash), [dict(p, **kw) for p, kw in parties], [dict(v) for v in victims], [])


def row(cd, label):
    return dict(cd["dl"]).get(label)


class Place(unittest.TestCase):
    def test_a_walker_has_the_recorded_street(self):
        self.assertEqual(card()["pr"][1], "Person walking west, crossing in the crosswalk at the intersection, recorded on Broadway")

    def test_a_walker_entering_traffic_or_stopped_says_so(self):
        self.assertIn(", entering traffic, recorded on Broadway", card(parties=[(CAR, {}), (WALKER, {"move_pre_acc": "Entering Traffic"})])["pr"][1])
        self.assertIn(", stopped, ", card(parties=[(CAR, {}), (WALKER, {"move_pre_acc": "Stopped"})])["pr"][1])

    def test_a_driver_with_no_direction_says_it_was_going_straight(self):
        self.assertEqual(card(parties=[(CAR, {"dir_of_travel": "Not Stated"})])["pr"][0], "Driver in a car, going straight on Grant Ave · marked most at fault")
        self.assertEqual(card(parties=[(CAR, {})])["pr"][0], "Driver in a car, going north on Grant Ave · marked most at fault")

    def test_a_parked_vehicle_has_its_street_and_direction(self):
        parked = dict(CAR, party_type="Parked Vehicle", at_fault="No", move_pre_acc="Parked")
        self.assertEqual(card(parties=[(parked, {})])["pr"][0], "Parked car, facing north on Grant Ave")
        self.assertEqual(card(parties=[(parked, {"dir_of_travel": "Not Stated"})])["pr"][0], "Parked car, on Grant Ave")
        self.assertEqual(card(parties=[(parked, {"dir_of_travel": "Not Stated", "street_of_travel": None})])["pr"][0], "Parked car")

    def test_a_pedestrian_action_with_no_walker_and_a_distance_with_no_direction(self):
        cd = card({"ped_action": "Crossing Not in Crosswalk", "distance": "51", "intersection": "Midblock > 20ft"}, [(CAR, {})])
        self.assertEqual(row(cd, "Pedestrian action"), "Crossing outside a crosswalk; no party is listed as walking")
        self.assertEqual(row(cd, "Where"), "Midblock on Grant Ave, 51 ft from Broadway")
        self.assertIsNone(row(card(), "Pedestrian action"))


class Streets(unittest.TestCase):
    def placed(self, name, d="N"):
        q = {"n": 1, "v": "car", "d": d, "m": "s"}
        H.place_party(q, {"street_of_travel": name}, {"l": LEGS}, collections.Counter())
        return "a" in q

    def test_the_reports_spelling_of_a_street_finds_its_leg(self):
        for name, d in (("GUERRERO ST", "N"), ("GUERERRO ST", "N"), ("O'FARRELL ST", "E"), ("O FARRELL STREET", "W")):
            self.assertTrue(self.placed(name, d), name)

    def test_a_street_that_is_not_here_still_finds_none(self):
        for name in ("VALENCIA ST", "14TH ST", "PARKING LOT"):
            self.assertFalse(self.placed(name), name)
        self.assertEqual(H._spelled("10th St", [[0, 0, 0, "11th St"]]), "")   # two streets, not a misspelling

    def test_one_street_however_it_is_written(self):
        for a, b in (("S Van Ness", "South Van Ness Ave"), ("Vanness Ave", "Van Ness Ave"), ("Embarcadero North", "The Embarcadero"),
                     ("Junipero Serra Blv", "Junipero Serra Blvd"), ("Lincoln Wy", "Lincoln Way"), ("Mlk Dr", "Martin Luther King Jr Dr"),
                     ("California St 3100 Bloc", "California St"), ("Fillmore Steet", "Fillmore St"), ("St Charles Ave", "Saint Charles Ave"), ("Northpoint St", "North Point St")):
            self.assertEqual(H._key(a), H._key(b), (a, b))
        self.assertNotEqual(H._key("South Van Ness Ave"), H._key("Van Ness Ave"))


class Factors(unittest.TestCase):
    def test_other_factors_name_the_party_once(self):
        cd = card(parties=[(CAR, {"oaf_1": "Vision Obscurements", "oaf_2": "Unfamiliar With Road"}), (WALKER, {"oaf_1": "Violation", "oaf_2": "None Apparent"})])
        self.assertEqual(row(cd, "Other factors"), "Driver in a car: view blocked; unfamiliar with the road")

    def test_inattention_joins_the_alcohol_and_phone_row_and_nothing_repeats(self):
        label = "Alcohol, drugs, phone, attention"
        one = lambda **kw: row(card(parties=[(CAR, kw)]), label)
        self.assertEqual(one(oaf_1="Inattention"), "Driver in a car: inattentive")
        self.assertEqual(one(oaf_1="Inattention", oaf_2="Inattention", inattention="Eating"), "Driver in a car: inattentive, eating")
        self.assertEqual(one(oaf_1="Inattention", inattention="Cellphone Handheld", sp_info_1="Cell Phone Handheld In Use"), "Driver in a car: using a phone, handheld")
        self.assertIsNone(one(inattention="Cell Phone Not In Use", sp_info_1="Cell Phone Not In Use", oaf_1="None Apparent"))

    def test_people_thrown_from_a_bike_motorcycle_or_car(self):
        moto = dict(CAR, stwd_vehicle_type="Motorcycle")
        bike = dict(CAR, party_number_ckey="2", party_type="Bicyclist", stwd_vehicle_type="Bicycle", at_fault="No")
        v = lambda n, role, how, i="1": {"victim_id": i, "party_number_ckey": n, "victim_role": role, "victim_degree_of_injury": "Severe Injury", "victim_ejected": how}
        cd = card(parties=[(moto, {}), (bike, {})], victims=[v("1", "Driver", "Fully Ejected"), v("1", "Passenger", "Fully Ejected", "2"), v("2", "Bicyclist", "Partially Ejected", "3")])
        self.assertEqual(row(cd, "Ejected"), "Motorcyclist: thrown from the motorcycle · Passenger (motorcyclist): thrown from the motorcycle"
                         " · Person on a bike: thrown from the bike")
        self.assertEqual(row(card(victims=[v("1", "Driver", "Partially Ejected")]), "Ejected"), "Driver in a car: partly thrown from the vehicle")
        for who, how in (("Pedestrian", "Fully Ejected"), ("Driver", "Not Ejected"), ("Driver", None)):
            self.assertIsNone(row(card(victims=[v("2" if who == "Pedestrian" else "1", who, how)]), "Ejected"))

    def test_the_fields_are_read(self):
        for f in ("inattention", "oaf_1", "oaf_2"):
            self.assertIn(f, H.PARTY_FIELDS.split(","))
        self.assertIn("victim_ejected", H.VICTIM_FIELDS.split(","))


class Vehicles(unittest.TestCase):
    """Bryan, 2026-12-10, on the crash card: "Please add in car make and our estimated vehicle weight."."""
    HEAD = "case_id_pkey,party_number_ckey,vehicle_make_clean,vehicle_model_clean,estimated_vehicle_weight_lb,vehicle_match_method"

    def load(self, *rows):
        import os, tempfile  # noqa: E401
        with tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False) as fh:
            fh.write("\n".join((self.HEAD,) + rows) + "\n")
        try:
            return H.load_vehicles(fh.name)
        finally:
            os.unlink(fh.name)

    def test_make_model_and_weight_each_left_out_when_unknown(self):
        V = self.load("1,1,TOYOTA,Prius,3064,exact_make_model_year", "1,2,MERCEDES-BENZ,,3298,body_type_avg", "1,3,,,483,type_typical",
                      "1,4,NEW FLYER,,,unmatched", "1,5,,,,unmatched", "1,6,TREK,,,not_applicable", "1,7,BMW,328i,3351,model_10yr_avg")
        self.assertEqual(V, {("1", "1"): "Toyota Prius, about 3,100 lb (our estimate)",
                             ("1", "2"): "Mercedes-Benz, about 3,300 lb (our estimate, typical for its type)",
                             ("1", "3"): "About 500 lb (our estimate, typical for its type)", ("1", "4"): "New Flyer",
                             ("1", "7"): "BMW 328i, about 3,400 lb (our estimate)"})

    def test_it_ends_a_vehicles_own_line_and_never_a_walkers(self):
        V = {("1", "1"): "Toyota Prius, about 3,100 lb (our estimate)", ("1", "2"): "Toyota"}
        pr = H.card(CRASH, [CAR, WALKER], [], [], vehicles=V)["pr"]
        self.assertEqual(pr[0], "Driver in a car, going north on Grant Ave · marked most at fault · Toyota Prius, about 3,100 lb (our estimate)")
        self.assertNotIn("Toyota", pr[1])


class Crosswalks(unittest.TestCase):
    """Bryan, 2026-12-10, on crash 250442101: "the pedestrian is not walking in the crosswalk"."""
    LON, LAT = -122.4072, 37.77977

    def test_only_marked_crosswalks_on_a_drawn_street_reach_the_card(self):
        at = lambda x, y: (self.LON + x / H.FT_LON, self.LAT - y / H.FT_LAT)   # noqa: E731
        net = ([("A St", [at(-300, 0), at(300, 0)], False)], {(int(self.LON // H.CELL), int(self.LAT // H.CELL)): [0]})
        marks = {(int(self.LON // H.CELL), int(self.LAT // H.CELL)): [at(40, 3), at(40, 60), at(400, 0)]}   # on A St, off it, past the drawing
        geo, _ = H.geometry(self.LON, self.LAT, net, marks)
        self.assertEqual(geo["c"], [[40, 3]])
        self.assertNotIn("c", H.geometry(self.LON, self.LAT, net)[0])

    def test_unmarked_and_unknown_crossings_are_not_crosswalks(self):
        from lib.crossing_marks import classify
        self.assertEqual([classify("marked", "zebra"), classify("uncontrolled", None), classify("unmarked", "no"), classify("traffic_signals", None)], [1, 1, 0, None])

    def test_block_names_write_ordinals_as_people_do(self):
        name = street_names()["block_name"]
        for row, want in [(("18TH ST", "TREAT AVE", "FOLSOM ST"), "18th St, Treat Ave to Folsom St"), (("LAKE ST", "02ND AVE", "03RD AVE"), "Lake St, 2nd Ave to 3rd Ave"),
                          (("21ST ST", "MCALLISTER ST", "BAY SHORE BLVD"), "21st St, McAllister St to Bayshore Blvd"), (("O'FARRELL ST", "STANYAN ST", "STATES ST"), "O'Farrell St, Stanyan St to States St")]:
            self.assertEqual(name(dict(zip(("street", "from", "to"), row))), want)


if __name__ == "__main__":
    unittest.main()
