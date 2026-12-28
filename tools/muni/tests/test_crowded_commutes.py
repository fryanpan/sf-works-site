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
  - the daily refresh's step: it runs after muni-peak, keeps the last files without the routing, its quality checks
    fail on bad files, and a failure puts the last files back and stops nothing else;
  - the citywide figures are held to ranges and relations, not pinned, so a daily muni-peak refresh passes.

    python3 tools/muni/tests/test_crowded_commutes.py
"""
import contextlib
import copy
import csv
import importlib.util
import io
import json
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[3]


def load(name, rel):
    spec = importlib.util.spec_from_file_location(name, ROOT / rel)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


cc = load("cc", "tools/muni/crowded-commutes.py")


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


class TimedArrival(unittest.TestCase):
    """Bryan, 2026-12-14: "Okay, switch to timed arrival please for buses that are less frequent than 12 minutes." A
    boarding on a line-hour less frequent than every 12 minutes waits 2 minutes by the timetable, not half the
    headway; the excess wait is the measured one either way (lib/timed_wait.py)."""

    def test_an_infrequent_line_waits_2_minutes(self):
        E = cc.ewt_table()
        ewt, swt = E[("58", 8)]   # every 30 minutes at 8 am: half the headway would be 15
        self.assertEqual(swt, 2.0)
        raw = {(r["route"], r["hr"]): r for r in csv.DictReader(open(cc.EWT_FILE)) if r["per"] == "last12"}
        self.assertEqual(ewt, float(raw[("58", "8")]["ewt"]), "the excess wait is unchanged")

    def test_a_frequent_line_keeps_half_the_headway(self):
        E = cc.ewt_table()
        raw = {(r["route"], r["hr"]): r for r in csv.DictReader(open(cc.EWT_FILE)) if r["per"] == "last12"}
        self.assertEqual(E[("14R", 8)][1], float(raw[("14R", "8")]["swt"]))

    def test_a_trip_on_an_infrequent_line_counts_2_minutes_each_way(self):
        E = cc.ewt_table()
        m = cc.minutes([["BUS", "58", [], "08:10", 12.0]], lambda r, co, p: (None, 0.0), E, cc.PEAKS, 17)
        self.assertEqual(m[6], 4.0)   # the scheduled wait, there at 8 am and back at 5 pm, 2 minutes each
        self.assertAlmostEqual(m[2], E[("58", 8)][0] + E[("58", 17)][0])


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
        # trips route on BART and Caltrain too (the shared routing build, 2026-12-14), so nearly every rider has a trip;
        # under 1 still, since some home or work blocks have no street to route from
        self.assertTrue(cc.ROUTED_FLOOR <= self.d["city"]["routed"] < 0.99, self.d["city"]["routed"])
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
    """The daily refresh's step (PR #306 failed when only muni-peak moved): pipeline/transportation-update.py's
    muni-crowded-commutes, which runs crowded-commutes.py --update and then transportation-quality.py's checks."""

    FILES = ("muni-crowded-commutes.json", "muni-rider-flows.json", "muni-school-flows.json")

    def setUp(self):
        self.tmp = pathlib.Path(tempfile.mkdtemp())
        state = mock.patch.dict("os.environ", {"PIPELINE_STATE_DIR": str(self.tmp / "data" / "pipeline-state")})
        state.start()
        self.addCleanup(state.stop)
        self.tu = load("transportation_update_cc", "pipeline/transportation-update.py")
        self.tu.pipeline_state.PATH = str(self.tmp / "data" / "pipeline-state" / "sources.json")

    def test_pipeline_rebuilds_it_after_muni_peak(self):
        names = [s[0] for s in self.tu.STEPS]
        self.assertLess(names.index("muni-peak"), names.index("muni-crowded-commutes"))
        step = self.tu.STEPS[names.index("muni-crowded-commutes")]
        self.assertTrue(step[2][-2].endswith("crowded-commutes.py"))
        self.assertEqual(step[2][-1], "--update")
        self.assertEqual(step[3], ["site/data/" + f for f in self.FILES])
        # every file it writes is put back when a check fails
        self.assertEqual(self.tu.QUALITY.SPECS["muni-crowded-commutes"].paths, step[3])

    def update(self, legs):
        d, calls, opened = pathlib.Path(tempfile.mkdtemp()), [], []
        for k, f in zip(("OUT", "FLOWS", "SCHOOLS"), self.FILES):
            (d / f).write_text("old")
            p = mock.patch.object(cc, k, d / f)
            p.start()
            self.addCleanup(p.stop)
        real = cc.read
        with mock.patch.dict("os.environ", {"CC_LEGS": str(legs or d / "none")}), \
                mock.patch.object(cc, "read", lambda p: opened.append(p) or real(p)), \
                mock.patch.object(cc, "build", lambda *a: calls.append(a) or {"new": 1, "routing": {"id": "r"}}), \
                mock.patch.object(cc, "flows", lambda *a, **k: {"new": 2}), \
                mock.patch.object(cc, "schools_file", lambda *a: {"new": 3}), \
                mock.patch.multiple(cc, checks=lambda _: [], flow_checks=lambda *_: [], school_checks=lambda _: [],
                                    routing_check=lambda _: []), \
                mock.patch("sys.argv", ["cc", "--update"]), contextlib.redirect_stdout(io.StringIO()):
            cc.main()
        self.assertIn(cc.PEAK, opened)   # so the orchestrator reruns it when muni-peak moves, routing or not
        return [(d / f).read_text() for f in self.FILES], calls

    def test_without_the_kept_routing_the_last_files_stand(self):
        self.assertEqual(self.update(None), (["old"] * 3, []))

    def test_with_the_kept_routing_it_rebuilds(self):
        legs = pathlib.Path(tempfile.mkdtemp())
        for f in cc.ROUTING:
            (legs / f).write_text("{}")
        texts, calls = self.update(legs)
        self.assertEqual([json.loads(t) for t in texts], [{"new": 1, "routing": {"id": "r"}}, {"new": 2}, {"new": 3}])
        self.assertEqual([p.name for p in calls[0]], list(cc.ROUTING))

    def root(self):
        """A root holding the step's files, with nothing else of the repo."""
        for f in self.FILES + ("muni-peak.json",):
            dst = self.tmp / "site" / "data" / f
            dst.parent.mkdir(parents=True, exist_ok=True)
            dst.write_bytes((ROOT / "site" / "data" / f).read_bytes())
        return str(self.tmp)

    def broken(self, f, edit):
        root = pathlib.Path(self.root())
        p = root / "site" / "data" / f
        d = json.loads(p.read_text())
        edit(d)
        p.write_text(json.dumps(d))
        q = self.tu.QUALITY
        return [r.check for r in q.run(q.SPECS["muni-crowded-commutes"].checks(str(root)), str(root), str(ROOT)) if not r.ok]

    def test_quality_checks_fail_on_bad_files(self):
        self.assertEqual(self.broken(self.FILES[0], lambda d: None), [])
        for f, edit, check in (
                (self.FILES[0], lambda d: d.__setitem__("hoods", d["hoods"][:20]), "hoods.rows"),
                (self.FILES[0], lambda d: d["districts"].pop(), "districts.rows"),
                (self.FILES[0], lambda d: d["crowd"].__setitem__("last", "2099-01-01"), "window.each"),
                (self.FILES[1], lambda d: d["crowd"].__setitem__("last", "2026-01-01"), "one-build.each"),
                (self.FILES[1], lambda d: d.__setitem__("st", d["st"][:2000]), "flows.rows"),
                (self.FILES[2], lambda d: d.__setitem__("schools", []), "schools.rows")):
            with self.subTest(check):
                self.assertIn("muni-crowded-commutes/" + check, self.broken(f, edit))

    def test_a_failure_holds_back_nothing_else(self):
        # the whole orchestrator: the step writes a bad file, its last good file goes back, the build after it still
        # runs, and the run exits 2 (ships the rest), not 1 (stops)
        root, tu = pathlib.Path(self.root()), self.tu
        good = root / "site" / "data" / self.FILES[0]
        before, after = good.read_bytes(), root / "after.txt"
        bad = "import json; p = %r; d = json.load(open(p)); d['hoods'] = []; json.dump(d, open(p, 'w'))" % str(good)
        spec, guard = tu.QUALITY.SPECS["muni-crowded-commutes"], ["site/data/" + f for f in self.FILES]
        steps = [("muni-crowded-commutes", "build", [sys.executable, "-c", bad], guard, [], 0),
                 ("muni-map", "build", [sys.executable, "-c", "open(%r, 'w').write('built')" % str(after)], [], [], 0)]
        buf = io.StringIO()
        with mock.patch.multiple(tu, ROOT=str(root), STATE=str(root / "data" / "pipeline-state" / "steps.json"),
                                 SNAPSHOTS=str(root / "snaps"), STEPS=steps), \
                mock.patch.object(tu.QUALITY, "SPECS", {"muni-crowded-commutes": spec}), \
                mock.patch("sys.argv", ["tu", "--all"]), contextlib.redirect_stdout(buf), self.assertRaises(SystemExit) as e:
            (root / "data" / "pipeline-state").mkdir(parents=True, exist_ok=True)
            tu.main()
        out = buf.getvalue()
        self.assertEqual(e.exception.code, 2, out)
        self.assertEqual(good.read_bytes(), before)
        self.assertTrue(after.exists(), out)
        self.assertIn("muni-crowded-commutes/hoods.rows", out)
        self.assertRegex(out, r"REFRESH FAILED[^$]*muni-crowded-commutes +quality:muni-crowded-commutes")
        self.assertNotIn("STOPPED", out)
        self.assertEqual(tu.pipeline_state.load()["step:muni-crowded-commutes"]["status"], "failed")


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


class RailLegs(unittest.TestCase):
    """The convenience map routes on BART's and Caltrain's timetables beside Muni's (convenience-map.py --rail both). A
    commute whose trip is BART rides BART here: it is never put on a Muni line, BART adds no bus minutes, no crowding and
    no imputed Muni wait, and a feeder bus inside the same trip still counts (review of 2026-12-14: D11 riders who take
    BART were modelled on the 14R)."""

    def setUp(self):
        a, b = cc.xy(-122.45, 37.76), cc.xy(-122.434, 37.76)
        self.S = {"14R": [((a[0] + b[0]) / 2, a[1], 1.0, 0.0, {"bell_am": 0.6, "am_trip": 0.6, "pm": 0.6}, b[0] - a[0])]}
        self.bus = line(-122.45, -122.434)
        self.E = {("14R", 8): (1.0, 5.0), ("14R", 17): (1.0, 5.0)}
        self.it = {"legs": [["WALK", "", line(-122.46, -122.45), "08:00", 3.0, 0.0],
                            ["BUS", "14R", self.bus, "08:04", 8.0, 2.0],
                            ["SUBWAY", "BART:Yellow-N", line(-122.434, -122.40), "08:14", 12.0, 3.0],
                            ["RAIL", "CT:Local Weekday", line(-122.40, -122.39), "08:30", 5.0, 4.0]]}

    def mlm(self, r, co, p):
        return cc.leg_match(self.S, r, co, p, p in cc.BACK)

    def test_rail_legs_named_by_operator_never_a_muni_line(self):
        rides = cc.rides_of(self.it)
        self.assertEqual([lg[1] for lg in rides], ["14R", "BART", "Caltrain"])
        self.assertEqual(cc.rides_of({"legs": [["SUBWAY", "BART:Red-S", self.bus, "08:00", 9.0, 1.0]]})[0][1], "BART")
        self.assertEqual(cc.rides_of(None), [])

    def test_rail_adds_ride_minutes_not_bus_minutes_or_waits(self):
        m = cc.minutes(cc.rides_of(self.it), self.mlm, self.E, cc.TRIP, 17)
        self.assertEqual(m[1], 16.0)                  # bus minutes: the 14R feeder, out and back; BART and Caltrain none
        self.assertEqual(m[3], 50.0)                  # ride minutes: all three, out and back
        self.assertEqual((m[4], m[5]), (2, 2))        # boardings with a wait: the 14R's two only
        self.assertEqual(m[7], 1.0)                   # the trip boards Muni, so it counts in the wait average
        self.assertAlmostEqual(m[2], 2.0)
        self.assertAlmostEqual(m[6], 10.0)

    def test_bart_only_trip_has_no_muni_minutes(self):
        it = {"legs": [["WALK", "", self.bus, "08:00", 6.0, 0.0], ["SUBWAY", "BART:Yellow-N", self.bus, "08:07", 12.0, 3.0]]}
        m = cc.minutes(cc.rides_of(it), self.mlm, self.E, cc.TRIP, 17)
        self.assertEqual(m[:2] + m[4:], [0.0] * 6)    # no bus minutes, no Muni boardings, out of the wait average
        self.assertEqual(m[3], 24.0)


class RoutingBuild(unittest.TestCase):
    """One routing build for every routing-based report (Bryan, 2026-12-14): the file names the convenience map build
    its legs came from, and a file built on any other build fails."""

    def setUp(self):
        self.cur = json.loads(cc.CONVENIENCE.read_text())["params"]["muni_waits"]["adjust"]["legs"]

    def test_same_build_passes_and_id_is_stable(self):
        b = cc.routing_build(copy.deepcopy(self.cur))
        self.assertEqual(b["id"], cc.current_routing()["id"])
        self.assertEqual(cc.routing_check(b), [])
        self.assertEqual(b["rail"], "both")

    def test_muni_only_legs_fail(self):
        lp = copy.deepcopy(self.cur)
        lp.pop("rail")
        bad = cc.routing_check(cc.routing_build(lp))
        self.assertTrue(bad and "rail" in bad[0], bad)

    def test_other_pairs_or_gtfs_fail(self):
        lp = copy.deepcopy(self.cur)
        lp["keys"] = lp["keys"][:-1]
        self.assertTrue(cc.routing_check(cc.routing_build(lp)))
        lp = copy.deepcopy(self.cur)
        lp["gtfs_sha256"] = "0" * 16
        self.assertIn("gtfs_sha256", cc.routing_check(cc.routing_build(lp))[0])

    def test_other_files_read_under_the_same_labels_are_another_build(self):
        lp = copy.deepcopy(self.cur)
        lp["inputs_read"] = {"sf.osm.pbf": "0" * 16}
        self.assertTrue(cc.routing_check(cc.routing_build(lp)))

    def test_unnamed_build_fails(self):
        self.assertTrue(cc.routing_check(None))

    def test_file_on_disk_is_the_shipped_build(self):
        d = json.loads(cc.OUT.read_text())
        self.assertEqual(cc.routing_check(d.get("routing")), [])
        self.assertEqual(json.loads(cc.FLOWS.read_text()).get("routing"), d["routing"]["id"])


if __name__ == "__main__":
    unittest.main()
