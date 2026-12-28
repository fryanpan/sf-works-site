#!/usr/bin/env python3
"""Tests that the Comfort Map, the Convenience Map and the crowded-commutes figures are held to an update interval.

    python3 pipeline/scheduled-maps-test.py

The rule (pipeline/README.md, update intervals): a page whose data updates names its interval in its pipeline step,
the scheduled run on the VM runs that step, and pipeline/refresh-freshness.py fails when the page's "Data updated" date
is older than the interval allows. The Comfort Map was rebuilt by hand and its page said so; the Convenience Map's date
was checked by nothing. These cases fail without the comfort-map step and the two PUBLISHED rows.

The Convenience Map reruns monthly (Bryan, 2026-12-10: "That one probably needs to refresh only once a month or when we
change methods"), so its page is held to 30 days plus 5 of slack, not a week: on 2026-12-16 its data read 2026-11-15
(31 days) failed the weekly check, and passes this one. The Monthly cases fail against the weekly row.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import datetime as dt
import json
import os
import pathlib
import subprocess
import tempfile
import unittest

TU = paths.load("transportation-update.py")
F = paths.load("refresh-freshness.py")
CONV = paths.load("convenience-monthly.py")
WEEK = 7


class Steps(unittest.TestCase):
    def test_comfort_map_is_a_scheduled_step(self):
        names = [s[0] for s in TU.STEPS]
        self.assertIn("comfort-map", names)
        step = TU.STEPS[names.index("comfort-map")]
        self.assertIn("--site", step[2], "the step writes the site's copy, site/data/comfort-map/")
        days = TU.interval_days("comfort-map")
        self.assertIsNotNone(days, "comfort-map is MANUAL, so the scheduled run leaves it out")
        self.assertLessEqual(days, WEEK)
        self.assertIn("comfort-map", TU.QUALITY.SPECS, "the step has quality checks")
        self.assertIn("comfort-map", TU.LEAF, "a failed rebuild keeps the last map and stops nothing else")

    def test_comfort_map_runs_after_what_it_reads(self):
        names = [s[0] for s in TU.STEPS]
        for up in TU.AFTER["comfort-map"]:
            self.assertLess(names.index(up), names.index("comfort-map"), "%s runs before comfort-map" % up)

    def test_crowded_commutes_is_daily(self):
        self.assertEqual(TU.interval_days("muni-crowded-commutes"), 1)


def published(rel):
    rows = [p for p in F.PUBLISHED if p[0] == rel]
    return rows[0] if rows else None


class Freshness(unittest.TestCase):
    PAGES = {
        "site/data/comfort-map/meta.json": "comfort-map",
        "site/data/muni-crowded-commutes.json": "muni-crowded-commutes",
    }

    def test_each_map_is_held_to_a_week_at_most(self):
        for rel, step in self.PAGES.items():
            row = published(rel)
            self.assertIsNotNone(row, "%s is not in refresh-freshness.py PUBLISHED" % rel)
            self.assertIsNotNone(row[1], rel)
            self.assertLessEqual(row[1], WEEK, rel)
            if step:
                self.assertEqual(row[5], step, rel)

    def fixture(self, comfort_updated, telraam_last, transit_read):
        root = tempfile.mkdtemp()
        files = {
            "site/data/comfort-map/meta.json": {"data_updated": comfort_updated, "tod": {"telraam_last": telraam_last}},
            "site/data/convenience-map/data.json": {"updated": {"transit_read": transit_read, "service": "2027-01-13"}},
        }
        for rel, d in files.items():
            os.makedirs(os.path.dirname(os.path.join(root, rel)), exist_ok=True)
            json.dump(d, open(os.path.join(root, rel), "w"))
        return root

    def stale_of(self, root, now):
        rows = [p for p in F.PUBLISHED if p[0] in ("site/data/comfort-map/meta.json", "site/data/convenience-map/data.json")]
        return F.published_stale(now, root=root, rows=rows)

    def test_current_maps_pass(self):
        now = dt.datetime(2026, 12, 16, 15)
        self.assertEqual(self.stale_of(self.fixture("2026-12-14", "2026-12-07", "2026-12-15"), now), [])

    def test_old_maps_fail(self):
        now = dt.datetime(2026, 12, 16, 15)
        bad = self.stale_of(self.fixture("2026-11-27", "2026-11-17", "2026-11-10"), now)
        self.assertEqual(sorted({b[0] for b in bad}), ["site/data/comfort-map/meta.json", "site/data/convenience-map/data.json"])

    def test_a_missing_file_fails(self):
        bad = F.published_stale(dt.datetime(2026, 12, 16), root=tempfile.mkdtemp(), rows=[published("site/data/comfort-map/meta.json")])
        self.assertEqual(len(bad), 1)
        self.assertIn("unreadable", bad[0][1])


class Monthly(unittest.TestCase):
    """The Convenience Map: rerun monthly by pipeline/site-refresh/convenience-monthly.py, shipped by its step."""
    REL = "site/data/convenience-map/data.json"

    def test_the_step_is_registered_monthly(self):
        names = [s[0] for s in TU.STEPS]
        self.assertIn("convenience-map", names)
        step = TU.STEPS[names.index("convenience-map")]
        self.assertEqual(step[1], "source")
        self.assertIn("--collect", step[2])
        self.assertEqual(TU.interval_days("convenience-map"), 30)
        self.assertEqual(CONV.INTERVAL_DAYS, 30)
        self.assertIn("convenience-map", TU.QUALITY.SPECS, "the step has quality checks")
        self.assertLess(names.index("convenience-map"), names.index("muni-crowded-commutes"),
                        "crowded commutes rebuilds on the routing the step installs")
        for g in CONV.OUTPUTS:
            self.assertIn(g, step[3], "the step declares %s, so the refresh ships it" % g)

    def test_the_page_is_held_to_a_month_and_five_days(self):
        row = published(self.REL)
        self.assertEqual(row[1], 30)
        self.assertEqual(row[4], 35, "the lag bound, interval plus slack, is the one that fires")
        self.assertEqual(row[5], "convenience-map")

    def stale(self, read, now):
        root = tempfile.mkdtemp()
        path = os.path.join(root, self.REL)
        os.makedirs(os.path.dirname(path))
        json.dump({"updated": {"transit_read": read, "service": "2027-01-13"}}, open(path, "w"))
        return F.published_stale(now, root=root, rows=[published(self.REL)])

    def test_a_month_old_passes_and_past_the_slack_fails(self):
        now = dt.datetime(2026, 12, 16, 15)
        self.assertEqual(self.stale("2026-11-15", now), [], "31 days old, the 2026-12-16 QA case")
        self.assertEqual(self.stale("2026-11-11", now), [], "35 days old: the last day of the slack")
        bad = self.stale("2026-11-10", now)
        self.assertEqual([(b[0], b[2], b[3]) for b in bad], [(self.REL, 35, 36)])

    def test_the_rerun_starts_at_four_weeks(self):
        today = dt.date(2026, 12, 16)
        self.assertFalse(CONV.due(today, dt.date(2026, 11, 19))[0], "27 days")
        self.assertTrue(CONV.due(today, dt.date(2026, 11, 18))[0], "28 days")
        self.assertTrue(CONV.due(today, None)[0], "no date to read, or --force")
        self.assertFalse(CONV.due(today, dt.date(2026, 11, 1), waiting=True)[0], "a build still waits to ship")
        self.assertFalse(CONV.due(today, dt.date(2026, 11, 1), busy=True)[0], "another run is going")
        self.assertLess(CONV.DUE_AFTER_DAYS, CONV.INTERVAL_DAYS + CONV.SLACK_DAYS)

    def test_the_rerun_fetches_every_untracked_input(self):
        """Its own clone has no data/osm-cache: both December 2026 runs stopped on a missing sf-drive.json."""
        steps = {s[0]: s for s in TU.STEPS}
        fetched = [g for n in CONV.INPUT_STEPS for g in steps[n][3]]
        for rel in ("data/osm-cache/sf-walk.json", "data/osm-cache/sf-drive.json"):
            self.assertIn(rel, fetched)
        calls = []

        class Stop(Exception):
            pass

        class Log:
            def out(self, *cmd, cwd=None):
                return "x"

            def say(self, msg):
                pass

            def sh(self, *cmd, cwd=None, env=None):
                calls.append([str(c) for c in cmd])
                if "curl" in cmd:
                    raise Stop
        with self.assertRaises(Stop):
            CONV.rerun(Log())
        only = next(c[c.index("--only") + 1] for c in calls if "--only" in c)
        self.assertEqual(only.split(","), list(CONV.INPUT_STEPS))

    def test_the_rerun_starts_with_the_last_good_streets(self):
        held, clone = pathlib.Path(tempfile.mkdtemp()), pathlib.Path(tempfile.mkdtemp())
        for name in CONV.OSM_COPIES:
            (held / name).parent.mkdir(parents=True, exist_ok=True)
            (held / name).write_text("held")
        (clone / CONV.OSM_COPIES[1]).parent.mkdir(parents=True, exist_ok=True)
        (clone / CONV.OSM_COPIES[1]).write_text("its own")
        self.assertEqual(CONV.seed_osm(held, clone), [CONV.OSM_COPIES[0]])
        self.assertEqual((clone / CONV.OSM_COPIES[0]).read_text(), "held")
        self.assertEqual((clone / CONV.OSM_COPIES[1]).read_text(), "its own")
        self.assertEqual(CONV.seed_osm(held, clone), [])
        src = pathlib.Path(CONV.__file__).read_text()
        self.assertLess(src.index("in seed_osm(ROOT, CLONE)"), src.index('",".join(INPUT_STEPS)'))

    @staticmethod
    def map_like(**over):
        """The fields against_live() reads, with the live map's figures of 2026-12-15."""
        timing = {"key": "a", "params": {"version": 2, "crowd_mult": 1.4, "timed": {"wait_min": 2}}}
        d = {"residents": 873965, "commuters": 401338, "commuters_sf": 251660, "commuters_regional": 149678,
             "high_enrolled": 15125, "high_students": 14605, "headline": {"work": 220985, "grocery": 705724},
             "params": {"transit": {"muni_adjust": timing}, "muni_waits": {"adjust": {"legs": {"jobs": 153728}}}}}
        d = json.loads(json.dumps(d))
        for path, v in over.items():
            at = d
            *up, last = path.split("__")
            for k in up:
                at = at[k]
            if v is None:
                del at[last]
            else:
                at[last] = v
        return d

    def test_a_rerun_that_lost_people_or_method_does_not_ship(self):
        live = self.map_like()
        self.assertEqual(CONV.against_live(live, self.map_like()), [])
        self.assertEqual(CONV.against_live(live, self.map_like(headline__grocery=699321, commuters=400900)), [],
                         "a month's change of a percent or so")
        m = "params__transit__muni_adjust__params__"
        for name, over in {
                "no regional commuters": dict(commuters=251660, commuters_regional=0),
                "timed arrival gone": {m + "timed": None},
                "an older method": {m + "version": 1},
                "pairs left out": dict(params__muni_waits__adjust__legs__jobs=95332),
                "a headline a third lower": dict(headline__work=148619),
                "a trip type gone": dict(headline__grocery=None)}.items():
            self.assertTrue(CONV.against_live(live, self.map_like(**over)), name)

    def test_the_rerun_compares_with_the_live_map_before_it_publishes(self):
        src = pathlib.Path(CONV.__file__).read_text()
        src = src[src.index("def rerun("):]
        order = [src.index(s) for s in ("live = json.load", "convenience-map-rerun.py", "bad = against_live(live",
                                        '"--html", "--site"', '"--publish"', "os.replace(tmp, READY)")]
        self.assertEqual(order, sorted(order))

    def test_the_page_s_date_is_the_day_the_timetable_was_downloaded(self):
        src = pathlib.Path(CONV.__file__).read_text()
        src = src[src.index("def rerun("):]
        self.assertIn('meta.json")))["fetched_on"]', src)
        self.assertNotIn("today()", src[:src.index("against_live(live")])
        self.assertLess(src.index('"tools/muni/muni-gtfs.py", "--refresh"'), src.index("fetched_on"))

    def test_the_regional_commutes_are_tracked(self):
        """The rerun's clone holds only what git tracks, and the build skips a missing regional-work.json in silence."""
        p = subprocess.run(["git", "ls-files", "--error-unmatch", "out/convenience-map/regional-work.json"],
                           cwd=paths.ROOT, capture_output=True)
        self.assertEqual(p.returncode, 0)

    def test_collect_installs_a_ready_build_once(self):
        from lib import pipeline_state
        tmp = pathlib.Path(tempfile.mkdtemp())
        ready, root, rd = tmp / "ready", tmp / "root", tmp / "routing"
        data = json.dumps({"updated": {"transit_read": "2026-12-20"}}).encode()
        (ready / "files" / os.path.dirname(self.REL)).mkdir(parents=True)
        (ready / "files" / self.REL).write_bytes(data)
        (ready / "routing").mkdir()
        (ready / "routing" / "muni-legs.json").write_text("{}")
        import hashlib
        json.dump({"finished": "2026-12-20T09:00Z", "transit_read": "2026-12-20",
                   "files": {self.REL: hashlib.sha256(data).hexdigest()}}, open(ready / "manifest.json", "w"))
        saved = CONV.READY, pipeline_state.PATH
        CONV.READY, pipeline_state.PATH = ready, str(tmp / "sources.json")
        try:
            self.assertEqual(CONV.collect(root=root, routing_dir=rd), [self.REL])
            self.assertEqual((root / self.REL).read_bytes(), data)
            self.assertTrue((rd / "muni-legs.json").is_file())
            self.assertEqual(CONV.collect(root=root, routing_dir=rd), [], "a second run changes nothing")
            self.assertTrue(CONV.shipped(CONV.manifest(), root))
            (ready / "files" / self.REL).write_bytes(b"{}")
            with self.assertRaises(SystemExit):
                CONV.collect(root=root, routing_dir=rd)
            CONV.READY = tmp / "none"
            self.assertEqual(CONV.collect(root=root, routing_dir=rd), [], "nothing waiting")
        finally:
            CONV.READY, pipeline_state.PATH = saved

    def test_the_quality_check_fails_on_another_runs_routes(self):
        root = tempfile.mkdtemp()
        step = {"inputs": {"sf.osm.pbf": "aaaa"}, "inputs_read": {"sf.osm.pbf": "aaaa"}}
        d = {"updated": {"transit_read": "2026-12-01"}, "geoid": ["06075%010d" % i for i in range(5100)],
             "rows": [[]] * 5100, "kinds": [], "modes": [], "tshare": {},
             "params": {"transit": dict(step, gtfs_fetched="2026-12-01"), "router_inputs": {"legs": step, "assigned": step}}}
        from lib.convenience_run import run_stamp
        os.makedirs(os.path.join(root, "site/data/convenience-map"))
        json.dump(d, open(os.path.join(root, self.REL), "w"))
        ptr = os.path.join(root, "site/data/convenience-map/routes.json")
        json.dump({"run": run_stamp(d)}, open(ptr, "w"))
        self.assertTrue(all(r.ok for r in TU.QUALITY.check("convenience-map", root=root)))
        json.dump({"run": "0000000000000000"}, open(ptr, "w"))
        self.assertFalse(all(r.ok for r in TU.QUALITY.check("convenience-map", root=root)))

    def test_the_quality_check_fails_when_r5_read_other_files_than_the_label(self):
        """r5py kept an older street file of the same name, and the page was labelled with the new one (lib/r5_inputs.py)."""
        root = tempfile.mkdtemp()
        os.makedirs(os.path.join(root, "site/data/convenience-map"))
        for read, ok in (("aaaa", True), ("bbbb", False), (None, False)):
            step = {"inputs": {"sf.osm.pbf": "aaaa"}, "inputs_read": {"sf.osm.pbf": read} if read else None}
            d = {"updated": {"transit_read": "2026-12-22"}, "geoid": ["06075%010d" % i for i in range(5100)],
                 "rows": [[]] * 5100, "kinds": [], "modes": [], "tshare": {},
                 "params": {"transit": dict(step, gtfs_fetched="2026-12-22"), "router_inputs": {"legs": step, "assigned": step}}}
            json.dump(d, open(os.path.join(root, self.REL), "w"))
            self.assertEqual(all(r.ok for r in TU.QUALITY.check("convenience-map", root=root)), ok, read)

    def test_a_timetable_cut_from_a_longer_one_names_the_one_it_was_cut_from(self):
        """The Muni planner's libraries are routed on the morning's trips alone, and were labelled with a timetable R5 "didn't read"."""
        from lib import r5_inputs
        slim = {"muni-slim-aaaa.zip": "cccc"}
        p = {"gtfs_sha256": "aaaa", "inputs": slim, "inputs_read": slim}
        self.assertTrue(r5_inputs.problems(p))
        self.assertEqual(r5_inputs.problems(dict(p, cut_from={"muni-slim-aaaa.zip": "aaaa"})), [])
        self.assertTrue(r5_inputs.problems(dict(p, cut_from={"muni-slim-aaaa.zip": "bbbb"})), "cut from another timetable")
        self.assertTrue(r5_inputs.problems(dict(p, cut_from={"other.zip": "aaaa"})), "a file R5 didn't read")


D = paths.load("check-dates-forward.py")


class DatesForward(unittest.TestCase):
    """A change that carries a map's older data back onto main fails (pipeline/check-dates-forward.py)."""
    ROW = "site/data/muni-crowded-commutes.json"

    def run_with(self, base_read, head_read):
        root = tempfile.mkdtemp()
        os.makedirs(os.path.join(root, "site/data"))
        json.dump({"read": head_read}, open(os.path.join(root, self.ROW), "w"))
        rows = [published(self.ROW)]
        return D.went_back(rows, "main", root=root, read_base=lambda base, rel: json.dumps({"read": base_read}).encode())

    def test_older_data_fails(self):
        self.assertEqual(self.run_with("2026-12-15", "2026-12-07"), [(self.ROW, "2026-12-15", "2026-12-07")])

    def test_same_or_newer_passes(self):
        self.assertEqual(self.run_with("2026-12-15", "2026-12-15"), [])
        self.assertEqual(self.run_with("2026-12-15", "2026-12-16"), [])


if __name__ == "__main__":
    unittest.main()
