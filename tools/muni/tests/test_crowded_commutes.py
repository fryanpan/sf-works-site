#!/usr/bin/env python3
"""tools/muni/crowded-commutes.py: the crowded minutes, excess wait and average wait a day it adds to each neighborhood and district
(Bryan, 2026-12-07: "the average number of minutes that they're on a crowded ride" and "the average excess wait per
day"), and the checks that stop a bad build.

  - a bus leg's minutes split over the stretches it matched by their length, each piece times its stretch's share;
  - a trip's minutes count the morning legs and the same legs home, rail as uncrowded, each boarding's excess wait at
    its line's hour (an hour either side when that hour has none), untracked lines with none;
  - checks() passes the file on disk and fails a file whose crowded minutes exceed its bus minutes, whose excess wait
    is out of range, whose share is over 1, whose districts' destinations don't sum to their riders, whose areas
    have riders but no minutes, whose routed share is missing, out of range or under the floor citywide, or whose
    cover passes its non-rail share;
  - the commute's way there reads the morning bell window, as the routed 8 AM departure does; the routed cuts are the
    convenience map's; a line's busier direction is picked as the dashboard picks it;
  - the citywide figures are held to ranges and relations, not pinned, so a daily muni-peak refresh passes.

    python3 tools/muni/tests/test_crowded_commutes.py
"""
import copy
import importlib.util
import json
import pathlib
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[3]
spec = importlib.util.spec_from_file_location("cc", ROOT / "tools" / "muni" / "crowded-commutes.py")
cc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cc)


def line(x0, x1, y=37.76):
    """A leg's flat coordinates running east along y from x0 to x1."""
    return [x0, y, x1, y]


class LegMatch(unittest.TestCase):
    def setUp(self):
        # one route, two eastbound stretches: 1,000 ft at 50% and 3,000 ft at 10%, middles on the leg's path
        a, b, c = cc.xy(-122.45, 37.76), cc.xy(-122.446, 37.76), cc.xy(-122.434, 37.76)
        mid = lambda p, q: ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)  # noqa: E731
        self.S = {"9": [(*mid(a, b), 1.0, 0.0, {"am": 0.5, "pm": 0.5}, b[0] - a[0]),
                        (*mid(b, c), 1.0, 0.0, {"am": 0.1, "pm": None}, c[0] - b[0])]}
        self.coords = line(-122.45, -122.434)

    def test_worst_and_length_split(self):
        worst, frac = cc.leg_match(self.S, "9", self.coords, "am", False)
        L1, L2 = self.S["9"][0][5], self.S["9"][1][5]
        self.assertEqual(worst, 0.5)
        self.assertAlmostEqual(frac, (0.5 * L1 + 0.1 * L2) / (L1 + L2), places=6)

    def test_no_share_counts_uncrowded(self):
        worst, frac = cc.leg_match(self.S, "9", self.coords, "pm", True)   # evening: the path ridden west, no match east
        self.assertIsNone(worst)
        self.assertEqual(frac, 0.0)

    def test_unknown_route(self):
        self.assertEqual(cc.leg_match(self.S, "99", self.coords, "am", False), (None, 0.0))

    def test_minutes(self):
        E = {("9", 8): (1.0, 5.0), ("9", 17): (2.0, 4.0), ("F", 9): (0.5, 3.0)}
        rides = [["BUS", "9", self.coords, "08:10", 10.0, 2.0], ["TRAM", "F", line(-122.43, -122.42), "08:30", 6.0, 1.0]]
        m = cc.minutes(rides, lambda r, co, p: cc.leg_match(self.S, r, co, p, p in cc.BACK), E, cc.PEAKS, 17)
        frac = cc.leg_match(self.S, "9", self.coords, "am", False)[1]
        # crowded: only the morning bus leg has a figure (the evening's runs the other way); the F counts uncrowded
        self.assertAlmostEqual(m[0], 10.0 * frac, places=6)
        self.assertEqual(m[1], 20.0)            # bus minutes, out and back
        self.assertEqual(m[3], 32.0)            # all ride minutes, out and back
        # excess wait: 9 at 8 am 1.0, F at 8 am none so 9 am's 0.5, 9 at 5 pm 2.0, F at 5 pm none within an hour
        self.assertAlmostEqual(m[2], 3.5)
        self.assertEqual((m[4], m[5]), (4, 3))
        # scheduled wait on the same three boardings, from the same hours: 5.0 + 3.0 + 4.0
        self.assertAlmostEqual(m[6], 12.0)

    def test_metro_legs_count(self):
        """Muni Metro sends occupancy readings, so a J to T leg is scored on its line's stretches like a bus leg (Bryan,
        2026-12-09: "Does nobody take BART? or Muni train lines?"); the F, cable cars and BART
        send none and stay uncrowded."""
        self.assertTrue(all(cc.counted("TRAM", r) for r in ("J", "K", "L", "M", "N", "T")))
        self.assertTrue(cc.counted("SUBWAY", "N") and cc.counted("BUS", "14R"))
        for mode, r in (("TRAM", "F"), ("CABLE_CAR", "PH"), ("SUBWAY", "BART-Red"), ("RAIL", "Caltrain")):
            self.assertFalse(cc.counted(mode, r), r)
            self.assertTrue(cc.unread(mode, r), r)
        self.assertFalse(cc.unread("TRAM", "N"))
        S = {"N": self.S["9"]}
        rides = [["TRAM", "N", self.coords, "08:10", 10.0, 2.0], ["TRAM", "F", line(-122.43, -122.42), "08:30", 6.0, 1.0]]
        m = cc.minutes(rides, lambda r, co, p: cc.leg_match(S, r, co, p, p in cc.BACK), {}, cc.PEAKS, 17)
        frac = cc.leg_match(S, "N", self.coords, "am", False)[1]
        self.assertGreater(frac, 0)
        self.assertAlmostEqual(m[0], 10.0 * frac, places=6)   # the N's morning minutes count crowded by its stretches
        self.assertEqual(m[1], 20.0)                           # minutes with readings: the N, out and back, not the F

    def test_ewt_at(self):
        E = {("14R", 8): (0.99, 3.1)}
        self.assertEqual(cc.ewt_at(E, "14R", 8), (0.99, 3.1))
        self.assertEqual(cc.ewt_at(E, "14R", 9), (0.99, 3.1))
        self.assertIsNone(cc.ewt_at(E, "14R", 11))

    def test_untracked_lines_have_no_excess_wait(self):
        E = cc.ewt_table()
        for r in json.loads(cc.PEAK.read_text())["ewt"]["untracked"]:
            self.assertFalse([k for k in E if k[0] == r], r)
        self.assertIn(("14R", 8), E)
        ewt, swt = E[("14R", 8)]
        self.assertTrue(0 < swt < 20 and ewt < swt, E[("14R", 8)])


class Busier(unittest.TestCase):
    def test_picks_the_busier_direction_with_enough_readings(self):
        import tempfile
        head = "line,direction,day_type,hour,days,reads,empty,many_seats,few_seats,standing_room,crushed,full,not_accepting\n"
        rows = ["9,0,weekday,8,19,100,50,20,10,20,0,0,0", "9,1,weekday,8,19,100,80,10,0,10,0,0,0",
                "9,1,weekday,9,19,100,80,10,0,5,5,0,0", "9,0,weekday,7,19,100,0,0,0,100,0,0,0",   # hour 7: outside
                "9,2,weekday,8,19,10,0,0,0,10,0,0,0",                                           # too few readings
                "9,0,weekend,8,19,100,0,0,0,100,0,0,0"]
        with tempfile.NamedTemporaryFile("w", suffix=".csv", delete=False) as f:
            f.write(head + "\n".join(rows) + "\n")
        self.assertEqual(cc.busier(["9"], pathlib.Path(f.name)), {"9": 0.2})


class Checks(unittest.TestCase):
    def setUp(self):
        self.d = json.loads(cc.OUT.read_text())

    def test_file_on_disk_passes(self):
        self.assertEqual(cc.checks(self.d), [])

    def test_fields(self):
        for x in self.d["hoods"] + self.d["districts"] + [self.d["city"]]:
            if x["riders"]:
                self.assertEqual(len(x["min"]), 7)
                self.assertLessEqual(x["min"][0], x["min"][1])
        for x in self.d["districts"]:
            self.assertTrue(x["dest"] and x["lines"])
        # citywide figures in a plausible range and in order, not pinned, so a daily muni-peak refresh passes
        c = self.d["city"]
        self.assertTrue(0 < c["min"][0] < c["min"][1] < c["min"][3], c["min"])
        self.assertTrue(2 <= c["min"][0] <= 20 and 10 <= c["min"][1] <= 40, c["min"])
        self.assertTrue(0 < c["smin"][0] < c["smin"][1] < c["smin"][3], c["smin"])
        # school trips at the bell are more crowded than commutes, as the story says
        self.assertGreater(c["bell_am"][1] + c["bell_pm"][1], c["am_trip"][1] + c["pm"][1])

    def test_routed_share(self):
        """Every area says what share of its riders and students have a routed trip of their own (finding 1)."""
        for x in self.d["hoods"] + self.d["districts"] + [self.d["city"]]:
            if x["riders"]:
                self.assertTrue(0 <= x["routed"] <= 1, (x.get("name"), x.get("routed")))
            if x.get("students"):
                self.assertTrue(0 < x["srouted"] <= 1, (x.get("name"), x.get("srouted")))
        self.assertTrue(cc.ROUTED_FLOOR <= self.d["city"]["routed"] <= 0.95, self.d["city"]["routed"])
        self.assertEqual(self.d["routed_floor"], cc.ROUTED_FLOOR)
        self.assertEqual(self.d["cuts"], {"commute": cc.WORK_CUT, "school": cc.SCHOOL_CUT})

    def test_routed_check_fails(self):
        self.assertTrue(self.bad(lambda d: d["city"].__setitem__("routed", 0.1)))
        self.assertTrue(self.bad(lambda d: d["hoods"][0].__setitem__("routed", None)))
        self.assertTrue(self.bad(lambda d: d["hoods"][0].__setitem__("routed", 1.4)))

    def test_cover_counts_every_ride_minute(self):
        """Cover is the share of ALL ride minutes with a reading, so it can't pass the non-rail share (finding 5)."""
        for x in self.d["hoods"] + self.d["districts"] + [self.d["city"]]:
            if x["riders"] and x["cover"] is not None:
                self.assertLessEqual(x["cover"], 1 - x["rail"] + 0.02, x.get("name"))
        self.assertTrue(self.bad(lambda d: d["city"].update(cover=0.9, rail=0.5)))

    def test_trip_window_matches_departure(self):
        """A commute's way there reads the window its 8 AM departure rides in, the school trips' morning bell window,
        and the way home the PM peak (finding 4)."""
        self.assertEqual(cc.TRIP["am_trip"], cc.BELLS["bell_am"])
        self.assertEqual(cc.TRIP["pm"], cc.PEAKS["pm"])
        self.assertEqual(self.d["windows"]["commute"], {"there": "bell_am", "back": "pm"})
        for x in self.d["hoods"] + [self.d["city"]]:
            self.assertEqual(len(x["am_trip"]), 2)

    def test_cuts_are_the_convenience_maps(self):
        import re
        src = (ROOT / "tools" / "travel" / "convenience-map.py").read_text()
        self.assertEqual(float(re.search(r"^COMPETITIVE = ([\d.]+)", src, re.M).group(1)), cc.WORK_CUT)
        self.assertEqual(float(re.search(r"^ALT_CUT = ([\d.]+)", src, re.M).group(1)), cc.SCHOOL_CUT)

    def test_busier_direction(self):
        self.assertIn("14R", self.d["busier"])
        self.assertTrue(0 < self.d["busier"]["14R"] < 1)

    def bad(self, edit):
        d = copy.deepcopy(self.d)
        edit(d)
        return cc.checks(d)

    def test_crowded_over_bus_fails(self):
        self.assertTrue(self.bad(lambda d: d["hoods"][0]["min"].__setitem__(0, d["hoods"][0]["min"][1] + 5)))

    def test_excess_wait_out_of_range_fails(self):
        self.assertTrue(self.bad(lambda d: d["city"]["min"].__setitem__(2, 99)))
        self.assertTrue(self.bad(lambda d: d["city"]["smin"].__setitem__(2, -1)))

    def test_average_wait_is_scheduled_plus_excess(self):
        """Average wait per rider (Bryan, 2026-12-09: "expected wait plus excess wait"): min[5] is min[4], the
        timetable's wait, plus min[2], the excess wait, in every area for both groups, never under the excess wait, and
        the city's commute figure is in a sane range."""
        n = 0
        for x in self.d["hoods"] + self.d["districts"] + [self.d["city"]]:
            for k in ("min", "smin"):
                m = x.get(k)
                if not m:
                    continue
                n += 1
                self.assertLessEqual(abs(m[5] - (m[4] + m[6])), 0.11, (x.get("name") or x.get("id"), k, m))
                self.assertGreaterEqual(m[5], m[6], (x.get("name") or x.get("id"), k, m))
                # a boarding with no figure counts at the average, so scaling never lowers the excess wait
                self.assertGreaterEqual(m[6], m[2] - 0.1, (x.get("name") or x.get("id"), k, m))
                self.assertGreaterEqual(m[4], 0)
        self.assertGreater(n, 80)
        self.assertTrue(cc.CITY_WAIT[0] <= self.d["city"]["min"][5] <= cc.CITY_WAIT[1], self.d["city"]["min"])

    def test_average_wait_check_fails(self):
        self.assertTrue(self.bad(lambda d: d["city"]["min"].__setitem__(5, d["city"]["min"][5] + 2)))      # not the sum
        self.assertTrue(self.bad(lambda d: d["hoods"][0]["min"].__setitem__(4, -3)))                         # negative
        self.assertTrue(self.bad(lambda d: d["city"].__setitem__("min", d["city"]["min"][:4])))              # missing
        self.assertTrue(self.bad(lambda d: d["city"]["min"].__setitem__(6, d["city"]["min"][2] - 1)))        # scaled under raw
        self.assertTrue(self.bad(lambda d: d["city"]["min"].__setitem__(5, 99) or d["city"]["min"].__setitem__(4, 99 - d["city"]["min"][6])))

    def test_share_over_one_fails(self):
        self.assertTrue(self.bad(lambda d: d["hoods"][0]["am"].__setitem__(1, 1.2)))

    def test_cover_out_of_range_fails(self):
        self.assertTrue(self.bad(lambda d: d["city"].__setitem__("ecover", 1.5)))

    def test_riders_sum_fails(self):
        self.assertTrue(self.bad(lambda d: d["hoods"][0].__setitem__("riders", d["hoods"][0]["riders"] + 500)))

    def test_destinations_sum_fails(self):
        self.assertTrue(self.bad(lambda d: d["districts"][0]["dest"][0].__setitem__(1, d["districts"][0]["dest"][0][1] + 500)))

    def test_missing_minutes_fails(self):
        self.assertTrue(self.bad(lambda d: d["districts"][0].__setitem__("min", None)))


class Refresh(unittest.TestCase):
    """The daily refresh rebuilds this file with muni-peak.json (PR #306 failed when only muni-peak moved)."""

    def test_pipeline_rebuilds_it_after_muni_peak(self):
        src = (ROOT / "pipeline" / "transportation-update.py").read_text(encoding="utf-8")
        self.assertIn('("muni-crowded-commutes", "build", py("crowded-commutes.py", "--update")', src)
        self.assertLess(src.index('("muni-peak", "build"'), src.index('("muni-crowded-commutes", "build"'))

    def update(self, legs):
        d = pathlib.Path(tempfile.mkdtemp())
        out, calls = d / "out.json", []
        out.write_text("old")
        with mock.patch.dict("os.environ", {"CC_LEGS": str(legs or d / "none")}), mock.patch.object(cc, "OUT", out), \
                mock.patch.object(cc, "build", lambda *a: calls.append(a) or {"new": 1}), \
                mock.patch.object(cc, "checks", lambda _: []), mock.patch("sys.argv", ["cc", "--update"]):
            cc.main()
        return out.read_text(), calls

    def test_without_the_kept_routing_the_last_file_stands(self):
        self.assertEqual(self.update(None), ("old", []))

    def test_with_the_kept_routing_it_rebuilds(self):
        legs = pathlib.Path(tempfile.mkdtemp())
        for f in cc.ROUTING:
            (legs / f).write_text("{}")
        text, calls = self.update(legs)
        self.assertEqual(json.loads(text), {"new": 1})
        self.assertEqual([p.name for p in calls[0]], list(cc.ROUTING))


class Flows(unittest.TestCase):
    """The riders' flow file (flows(), flow_checks()) and its branch labels (branches(), partings())."""

    def test_two_lines_parting_get_labels(self):
        # two lines run east together along one street for 2,000 ft, then one turns north: a parting there, labelled
        # with each way's riders and its share of the two
        lat, step = 37.76, 1 / cc.FT_LON
        together = [(-122.45 + i * 200 * step, lat) for i in range(11)]
        east = together + [(-122.45 + (10 + i) * 200 * step, lat) for i in range(1, 8)]
        north = together[:] + [(together[-1][0], lat + i * 200 / cc.FT_LAT) for i in range(1, 8)]
        side = [("14R", [(east, 900)]), ("49", [(north, 300)])]
        found = cc.partings(side, 30)
        self.assertTrue(found)
        labels = sorted(found[0][2], key=lambda x: -x[2])
        self.assertEqual([l[2] for l in labels], [900, 300])
        self.assertEqual([l[3] for l in labels], [75, 25])

    def test_side_by_side_without_parting_has_none(self):
        lat, step = 37.76, 1 / cc.FT_LON
        street = [(-122.45 + i * 200 * step, lat) for i in range(15)]
        self.assertEqual(cc.partings([("14R", [(street, 900)]), ("14", [(street, 300)])], 30), [])

    def test_riders_splitting_at_a_transfer(self):
        # 400 riders arrive at a point; 300 go on east, 100 north: one branch, two labels
        lat, step = 37.76, 1 / cc.FT_LON
        arrive = [(-122.45, lat), (-122.45 + 1000 * step, lat)]
        p = arrive[-1]
        east = [p, (p[0] + 1500 * step, lat)]
        north = [p, (p[0], lat + 1500 / cc.FT_LAT)]
        br = cc.branches([[(arrive, east, 300), (arrive, north, 100)]], 1000)
        self.assertEqual(sorted(b[2:4] for b in br), [[100, 25], [300, 75]])

    def test_two_streams_crossing_get_no_label(self):
        # one stream arrives going east and goes on east, another arrives going north and goes on north, their
        # stretches ending at the same corner: two streams crossing, not one splitting, so no branch label
        lat, step = 37.76, 1 / cc.FT_LON
        p = (-122.45, lat)
        from_west, east = [(p[0] - 1500 * step, lat), p], [p, (p[0] + 1500 * step, lat)]
        from_south, north = [(p[0], lat - 1500 / cc.FT_LAT), p], [p, (p[0], lat + 1500 / cc.FT_LAT)]
        self.assertEqual(cc.branches([[(from_west, east, 149), (from_south, north, 144)]], 2348), [])

    def test_a_split_labels_sum_to_100(self):
        # 420 riders arrive going east; 300 go on east, 100 north, 20 south (under the floor, so no label): the two
        # labels are shares of the 400 on the labelled ways and sum to 100
        lat, step = 37.76, 1 / cc.FT_LON
        arrive = [(-122.45, lat), (-122.45 + 1000 * step, lat)]
        p = arrive[-1]
        east = [p, (p[0] + 1500 * step, lat)]
        north = [p, (p[0], lat + 1500 / cc.FT_LAT)]
        south = [p, (p[0], lat - 1500 / cc.FT_LAT)]
        br = cc.branches([[(arrive, east, 300), (arrive, north, 100), (arrive, south, 20)]], 1000)
        self.assertEqual(sorted(b[2:4] for b in br), [[100, 25], [300, 75]])
        self.assertEqual(sum(b[3] for b in br), 100)
        # three even ways round to 34, 33 and 33, not 33 three times
        br = cc.branches([[(arrive, east, 101), (arrive, north, 101), (arrive, south, 101)]], 1000)
        self.assertEqual(sum(b[3] for b in br), 100)

    def test_a_parting_counts_every_line_on_the_street(self):
        # the 14R (900) and the 14 (200) run east together, the 49 (300) with them until it turns north: the stream
        # splits 1,100 going on east, 300 north, and the labels sum to 100
        lat, step = 37.76, 1 / cc.FT_LON
        together = [(-122.45 + i * 200 * step, lat) for i in range(11)]
        east = together + [(-122.45 + (10 + i) * 200 * step, lat) for i in range(1, 8)]
        north = together[:] + [(together[-1][0], lat + i * 200 / cc.FT_LAT) for i in range(1, 8)]
        side = [("14R", [(east, 900)]), ("49", [(north, 300)]), ("14", [(east, 200)])]
        found = cc.partings(side, 30)
        self.assertTrue(found)
        for _, _, labels in found:
            self.assertEqual(sorted((l[2], l[3]) for l in labels), [(300, 21), (1100, 79)])

    def test_repeated_stretches_read_once(self):
        # muni-peak.json's 15 repeats its Hunters Point loop under two "toward" names: one stretch for the flow
        seg = [[4, 194, 210, 0, 0, [1, 2, 3, 4]], [4, 195, 210, 0, 0, [1, 2, 3, 4]], [4, 194, 211, 0, 0, [1, 2, 3, 5]]]
        self.assertEqual(cc.stretch_twins(seg), {0: 0, 1: 0, 2: 2})

    def test_repeated_stretch_in_the_flow_fails(self):
        F = json.loads(cc.FLOWS.read_text())
        F["st"].append(copy.deepcopy(F["st"][0]))
        self.assertTrue(any("draw twice" in b for b in cc.flow_checks(F, json.loads(cc.OUT.read_text()))))

    def test_branch_labels_not_summing_to_100_fail(self):
        F = json.loads(cc.FLOWS.read_text())
        a = F["areas"]["district"]["11"]["commute"]
        a["br"] = [[-122.45, 37.75, 149, 51, 0], [-122.44, 37.75, 70, 24, 0]]
        self.assertTrue(any("one stream" in b for b in cc.flow_checks(F, json.loads(cc.OUT.read_text()))))

    def test_flow_file_on_disk_passes(self):
        self.assertEqual(cc.flow_checks(json.loads(cc.FLOWS.read_text()), json.loads(cc.OUT.read_text())), [])

    def test_stretch_over_its_riders_fails(self):
        F = json.loads(cc.FLOWS.read_text())
        a = F["areas"]["district"]["11"]["commute"]
        a["f"][0][1] = a["n"] + 50
        self.assertTrue(cc.flow_checks(F, json.loads(cc.OUT.read_text())))


if __name__ == "__main__":
    unittest.main()
