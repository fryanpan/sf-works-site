#!/usr/bin/env python3
"""Tests for matching stop signs to the approaches they stop (analysis/crash-profiles/calm-inputs.py match_stops(),
same_street()), on real corners: Geary Blvd at 14th Ave and 3rd St at Clementina, where a side street's sign used to
stop the arterial too, Alemany Blvd at Rousseau, where one Alemany approach stops, Church St at 20th St and Madrid at
Amazon, all-way stops that must stay so, 15th St at Carolina, where 15th becomes 8th across the corner, and Harriet at
Bryant, a SoMa alley; and divided streets (Diamond Heights at Clipper, West Portal at 14th, Holloway at Font). (Church at 18th, the corner first named for this, has a signal in DataSF ybh5-27n2.)

    python3 lib/tests/test_stop_match.py

The approaches are the Street Roles blocks meeting each corner, with the bearing calm-inputs.py's network() reads off
the held 3psu-pn9h centerlines (queried 2026-11-20); the signs are the corner's rows of DataSF 4542-gpa3 (read
2026-12-01), with calm-inputs.json's outbound_only. No network. The last test reads the tracked streets.json and calm-inputs.json, so it fails until
calm-inputs.py has been rerun with the matching here.
"""
import collections
import importlib.util
import json
import os
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
_spec = importlib.util.spec_from_file_location("calm_inputs", os.path.join(ROOT, "analysis", "crash-profiles", "calm-inputs.py"))
CI = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(CI)
N, E, S, W = 0, 90, 180, 270

# corner: ([(block CNN, bearing toward the corner, street)], [(facing, street, cross street)], {outbound-only blocks})
CORNERS = {
    "geary-14th": ([("555000", 176.7, "14TH AVE"), ("556000", 356.8, "14TH AVE"), ("6070101", 308.1, "GEARY BLVD"),
                    ("6070201", 223.9, "GEARY BLVD"), ("6071101", 45.6, "GEARY BLVD"), ("6071201", 128.6, "GEARY BLVD")],
                   [(N, "14TH AVE", "GEARY"), (S, "14TH AVE", "GEARY")], {"6070101", "6071201"}),
    "3rd-clementina": ([("168000", 135.7, "03RD ST"), ("169000", 315.7, "03RD ST"), ("4197000", 225.0, "CLEMENTINA ST")],
                       [(W, "CLEMENTINA", "03RD ST")], {"168000"}),
    "alemany-rousseau": ([("2158101", 291.9, "ALEMANY BLVD"), ("2158201", 215.6, "ALEMANY BLVD"),
                          ("2159101", 46.9, "ALEMANY BLVD"), ("2159201", 94.6, "ALEMANY BLVD"),
                          ("11179000", 159.8, "ROUSSEAU ST")],
                         [(S, "ROUSSEAU", "ALEMANY"), (E, "ALEMANY", "ROUSSEAU")], {"2158101", "2159201", "11179000"}),
    "church-20th": ([("1061000", 265.6, "20TH ST"), ("1062000", 85.6, "20TH ST"), ("4019000", 175.7, "CHURCH ST"),
                     ("4020000", 355.4, "CHURCH ST")],
                    [(W, "20TH ST", "CHURCH"), (N, "CHURCH", "20TH ST"), (S, "CHURCH", "20TH ST"),
                     (E, "20TH ST", "CHURCH")], set()),
    # 15th St becomes 8th St across Carolina; the WB sign names 15TH ST
    "15th-carolina": ([("419000", 264.5, "08TH ST"), ("633000", 85.7, "15TH ST"), ("3705000", 175.7, "CAROLINA ST"),
                       ("3706000", 355.7, "CAROLINA ST")],
                      [(E, "15TH ST", "CAROLINA"), (W, "15TH ST", "CAROLINA"), (N, "CAROLINA", "15TH ST"),
                       (S, "CAROLINA", "15TH ST")], set()),
    # a SoMa alley 56 degrees off its sign's NB facing, Bryant 45 off
    "bryant-harriet": ([("3289000", 225.0, "BRYANT ST"), ("3290000", 45.0, "BRYANT ST"), ("6702000", 135.5, "HARRIET ST"),
                        ("6703000", 303.6, "HARRIET ST")],
                       [(N, "HARRIET", "BRYANT")], {"3289000", "6702000"}),
    # all four rows name MADRID: two are on poles along Madrid facing Amazon's traffic
    "madrid-amazon": ([("2246000", 114.8, "AMAZON AVE"), ("2247000", 295.1, "AMAZON AVE"), ("8611000", 210.9, "MADRID ST"),
                       ("8612000", 29.4, "MADRID ST")],
                      [(E, "MADRID", "AMAZON"), (N, "MADRID", "AMAZON"), (S, "MADRID", "AMAZON"),
                       (W, "MADRID", "AMAZON")], set()),
    # divided streets, whose signs used to land on the carriageway leading away and leave the arriving one free. At
    # Clipper the centerline names Clipper's last block (10610000) Diamond Heights
    "clipper-diamond-heights": ([("4774201", 4, "DIAMOND HEIGHTS BLVD"), ("10610000", 68, "DIAMOND HEIGHTS BLVD"),
                                 ("4219000", 221, "CLIPPER ST"), ("4774101", 286, "DIAMOND HEIGHTS BLVD")],
                                [(N, "DIAMOND HEIGHTS", "CLIPPER"), (E, "CLIPPER", "DIAMOND HEIGHTS"),
                                 (W, "CLIPPER", "DIAMOND HEIGHTS")], {"4774201"}),
    "west-portal-14th": ([("13579101", 5, "WEST PORTAL AVE"), ("13579201", 94, "WEST PORTAL AVE"),
                          ("576000", 138, "14TH AVE"), ("13578201", 196, "WEST PORTAL AVE"),
                          ("13578101", 244, "WEST PORTAL AVE"), ("577000", 313, "14TH AVE")],
                         [(N, "14TH AVE", "WEST PORTAL"), (E, "WEST PORTAL", "14TH AVE"),
                          (S, "14TH AVE", "WEST PORTAL"), (W, "WEST PORTAL", "14TH AVE")], {"13579201", "13578101"}),
    "font-holloway": ([("12376000", 38, "TAPIA DR"), ("5722101", 116, "FONT BLVD"), ("5722201", 158, "FONT BLVD"),
                       ("6998202", 185, "HOLLOWAY AVE"), ("6998101", 257, "HOLLOWAY AVE"), ("5721201", 301, "FONT BLVD"),
                       ("5721101", 336, "FONT BLVD")], [(W, "HOLLOWAY", "FONT")],
                      {"5722201", "6998101", "5721101"}),
    # a one-way alley whose sign faces the way out, and a street in two one-way pieces: no arriving carriageway to take
    "minna-shaw": ([("9039000", 45, "MINNA ST"), ("11797000", 135, "SHAW ALY"), ("9038000", 225, "MINNA ST")],
                   [(E, "MINNA", "SHAW")], {"9039000"}),
    "monterey-westgate": ([("13586000", 58, "WESTGATE DR"), ("9286102", 161, "MONTEREY BLVD"),
                           ("9286101", 343, "MONTEREY BLVD")], [(N, "MONTEREY", "WESTGATE")], {"9286101"}),
    # only Crescent and one College arm stop: Mission's divided carriageways never do
    "college-mission": ([("9147101", 27, "MISSION ST"), ("9147201", 47, "MISSION ST"), ("4263000", 60, "COLLEGE AVE"),
                         ("9146000", 195, "MISSION ST"), ("4484000", 276, "CRESCENT AVE"),
                         ("4264101", 287, "COLLEGE AVE"), ("4264201", 334, "COLLEGE AVE")],
                        [(N, "COLLEGE", "CRESCENT"), (W, "CRESCENT", "MISSION")], {"9147201", "4264201"}),
}


def stopped(corner):
    approaches, signs, outbound = CORNERS[corner]
    got, _ = CI.match_stops(approaches, signs, outbound, CI.carriageway_twins([(c, c) for c, _, _ in approaches], outbound))
    return got


class MatchStops(unittest.TestCase):
    def test_side_street_sign_does_not_stop_geary(self):
        self.assertEqual(stopped("geary-14th"), {"555000", "556000"})

    def test_alley_sign_does_not_stop_3rd_st(self):
        self.assertEqual(stopped("3rd-clementina"), {"4197000"})

    def test_one_alemany_approach(self):
        # the EB sign stops the arm arriving eastbound (2159101); the westbound arm 2158201 faces no sign
        self.assertEqual(stopped("alemany-rousseau"), {"11179000", "2159101"})

    def test_all_way_stays_all_way(self):
        self.assertEqual(stopped("church-20th"), {"1061000", "1062000", "4019000", "4020000"})
        self.assertEqual(stopped("madrid-amazon"), {"2246000", "2247000", "8611000", "8612000"})

    def test_renamed_street_keeps_its_stop(self):
        self.assertEqual(stopped("15th-carolina"), {"419000", "633000", "3705000", "3706000"})

    def test_alley_a_little_off_the_facing(self):
        self.assertEqual(stopped("bryant-harriet"), {"6703000"})

    def test_divided_street_stops_the_arriving_carriageway(self):
        self.assertEqual(stopped("clipper-diamond-heights"), {"10610000", "4219000", "4774101"})
        self.assertEqual(stopped("west-portal-14th"), {"576000", "577000", "13579101", "13578201"})
        self.assertEqual(stopped("font-holloway"), {"6998202"})

    def test_sign_with_no_arriving_carriageway_stops_nothing_else(self):
        self.assertEqual(stopped("minna-shaw"), {"9039000"})
        self.assertEqual(stopped("monterey-westgate"), {"9286101"})
        self.assertEqual(stopped("college-mission"), {"4263000", "4484000"})

    def test_sign_naming_no_street_here_stops_no_arterial(self):
        approaches, _, outbound = CORNERS["3rd-clementina"]
        # JESSIE isn't at this corner, so its cross street (3rd) can't be read as the pole's street
        self.assertNotIn("169000", CI.match_stops(approaches, [(W, "JESSIE ST", "03RD ST")], outbound)[0])
        self.assertEqual(CI.match_stops(approaches, [(W, "JESSIE ST", "MINNA")], outbound), (set(), 1))

    def test_sign_with_no_street_goes_by_facing(self):
        approaches, _, _ = CORNERS["church-20th"]
        self.assertEqual(CI.match_stops(approaches, [(N, "", "")])[0], {"4020000"})

    def test_same_street(self):
        for a, b in (("03RD ST", "3RD ST"), ("KIRKHAM", "KIRKHAM ST"), ("O'FARRELL", "OFARRELL ST"),
                     ("ST JOSEPHS", "SAINT JOSEPHS AVE"), ("MIDDLEPOINT", "MIDDLE POINT RD"),
                     ("MISSION BAY BLVD N", "MISSION BAY BLVD NORTH")):
            self.assertEqual(CI.same_street(a, b), 2, (a, b))
        for a, b in (("LOWER GREAT HWY", "GREAT HWY"), ("TENNEESSEE", "TENNESSEE ST"),
                     ("MARTIN L KING", "MARTIN LUTHER KING JR DR")):
            self.assertEqual(CI.same_street(a, b), 1, (a, b))
        for a, b in (("CLEMENTINA", "03RD ST"), ("13TH AVE", "14TH AVE"), ("8TH AVE", "48TH AVE"),
                     ("EASTWOOD", "WESTWOOD DR")):
            self.assertEqual(CI.same_street(a, b), 0, (a, b))


class Output(unittest.TestCase):
    """The tracked calm-inputs.json, written by calm-inputs.py, at the same corners."""

    def test_output_corners(self):
        B = json.load(open(os.path.join(ROOT, "site", "data", "street-roles", "streets.json"), encoding="utf-8"))["blocks"]
        D = json.load(open(os.path.join(ROOT, "data", "extract", "calm-inputs", "calm-inputs.json"), encoding="utf-8"))
        idx = {c: i for i, c in enumerate(B["cnn"])}
        done = {tuple(x) for x in D["stopped_approaches"]}
        for corner, (approaches, _, _) in CORNERS.items():
            ends = collections.Counter()
            for c, _, _ in approaches:
                ends.update({B["a"][idx[c]], B["b"][idx[c]]})
            p = ends.most_common(1)[0][0]
            got = {c for c, _, _ in approaches if (idx[c], p) in done}
            self.assertEqual(got, stopped(corner), corner)


if __name__ == "__main__":
    unittest.main()
