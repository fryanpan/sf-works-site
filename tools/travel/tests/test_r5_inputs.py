#!/usr/bin/env python3
"""R5 reads the street and timetable files it's given, not older ones of the same name (lib/r5_inputs.py), and a build
whose record says otherwise fails its check.

    python3 tools/travel/tests/test_r5_inputs.py

r5py runs only on the routing machine, so a stand-in is used here. Its cache folder and its rule for a file name it
already has are r5py 1.1.7's own (util/config.py, util/working_copy.py). No network.
"""
import functools
import hashlib
import json
import os
import pathlib
import re
import sys
import tempfile
import types
import unittest
from unittest import mock

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import paths, r5_fast  # noqa: E402

CM = paths.load("convenience-map.py")


def stand_in(cache_dir):
    """An r5py that builds a "network" holding the bytes of the files it opened."""
    class Config:
        one = None

        def __new__(cls):
            cls.one = cls.one or super().__new__(cls)
            return cls.one

        @functools.cached_property
        def CACHE_DIR(self):
            cache_dir.mkdir(parents=True, exist_ok=True)
            return cache_dir

    def working_copy(path):
        path = pathlib.Path(path).absolute()
        there = Config().CACHE_DIR / path.name
        if not there.exists():
            there.symlink_to(path)
        return there

    def network(osm, gtfs=()):
        fs = [working_copy(p) for p in [osm] + list(gtfs)]
        return types.SimpleNamespace(read={f.name: f.read_text() for f in fs})
    r5py, util = types.ModuleType("r5py"), types.ModuleType("r5py.util")
    util.Config, util.WorkingCopy = Config, working_copy
    r5py.util, r5py.TransportNetwork = util, network
    return {"r5py": r5py, "r5py.util": util, "geopandas": mock.MagicMock(), "shapely": mock.MagicMock()}


class Inputs(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.d = pathlib.Path(t.name)
        for p in (mock.patch.dict(sys.modules, stand_in(self.d / "home-cache" / "r5py")),
                  mock.patch.dict(os.environ, {"SFW_R5_CACHE": str(self.d / "runs")}), mock.patch.dict(CM.W, {}, clear=True),
                  mock.patch.object(r5_fast, "no_jni_check"), mock.patch.object(r5_fast, "patch"),
                  mock.patch.object(r5_fast, "fast_router"), mock.patch.object(CM, "same_points", return_value=([0], None))):
            p.start()
            self.addCleanup(p.stop)

    def files(self, day):
        """That day's street, Muni, BART and Caltrain files, in a folder of their own under the usual names."""
        (self.d / day).mkdir(exist_ok=True)
        fs = [self.d / day / n for n in ("sf.osm.pbf", "muni_gtfs-current.zip", "bart.zip", "caltrain.zip")]
        for f in fs:
            f.write_text("%s of %s" % (f.name, day))
        return str(fs[0]), [str(f) for f in fs[1:]]

    def worker(self, osm, gtfs):
        """What a routing worker's network read, starting as convenience-map.py starts one."""
        CM._init(osm, gtfs, [(1.0, 2.0)], None, [(3.0, 4.0)])
        return CM.W["net"].read

    def test_a_new_file_under_an_old_name_is_the_one_read(self):
        for day in ("december-3", "december-20", "december-3"):
            for n, text in self.worker(*self.files(day)).items():
                self.assertEqual(text, "%s of %s" % (n, day))

    def test_a_file_that_changes_in_place_is_read_again(self):
        osm, gtfs = self.files("today")
        self.worker(osm, gtfs)
        pathlib.Path(osm).write_text("new streets")
        self.assertEqual(self.worker(osm, gtfs)["sf.osm.pbf"], "new streets")
        self.assertEqual(self.worker(osm, gtfs)["bart.zip"], "bart.zip of today")

    def test_r5py_s_own_cache_folder_is_put_back(self):
        self.worker(*self.files("today"))
        self.assertEqual(sys.modules["r5py.util"].Config().CACHE_DIR, self.d / "home-cache" / "r5py")

    def test_a_network_read_from_another_folder_stops_the_worker(self):
        from lib import r5_inputs
        osm, gtfs = self.files("today")
        with mock.patch.object(sys.modules["r5py.util"], "WorkingCopy", lambda p: pathlib.Path(p)):
            with self.assertRaisesRegex(RuntimeError, "doesn't read its inputs from the folder"):
                r5_inputs.network(osm, gtfs)

    def test_the_record_names_the_files_given_and_read(self):
        from lib import r5_inputs
        osm, gtfs = self.files("today")
        self.worker(osm, gtfs)
        self.assertEqual(r5_inputs.READ, r5_inputs.labels(osm, gtfs))
        self.assertEqual(sorted(r5_inputs.READ), ["bart.zip", "caltrain.zip", "muni_gtfs-current.zip", "sf.osm.pbf"])


class Check(unittest.TestCase):
    NEW = {"sf.osm.pbf": "new streets", "muni.zip": "muni", "bart.zip": "new bart"}

    def params(self, read=None, fetched="2027-01-17", **transit):
        rec = {"inputs": self.NEW, "inputs_read": read or self.NEW}
        return {"transit": {**rec, "gtfs_fetched": fetched, "gtfs_sha256": "muni",
                            "rail": {"feeds": {"bart": {"sha256": "new bart"}}}, **transit},
                "router_inputs": {"legs": rec, "assigned": rec}}

    def test_the_same_files_pass(self):
        self.assertEqual(CM.input_checks(self.params()), [])

    def test_older_files_than_the_label_fail(self):
        bad = CM.input_checks(self.params(dict(self.NEW, **{"sf.osm.pbf": "december 3 streets"})))
        self.assertTrue(any("sf.osm.pbf is labelled new streets, read december 3 streets" in b for b in bad), bad)

    def test_a_timetable_label_no_file_read_has_fails(self):
        bad = CM.input_checks(self.params(rail={"feeds": {"bart": {"sha256": "newer bart"}}}))
        self.assertEqual(bad, ["transit: bart is labelled newer bart, which R5 didn't read"])

    def test_steps_on_different_files_fail(self):
        p = self.params()
        other = dict(self.NEW, **{"bart.zip": "other"})
        p["router_inputs"]["legs"] = {"inputs": other, "inputs_read": other}
        self.assertTrue(any("different files" in b for b in CM.input_checks(p)))

    def test_a_build_with_no_record_fails_whatever_its_date(self):
        for day in ("2026-12-20", "2026-12-21"):
            bad = CM.input_checks({"transit": {"gtfs_fetched": day}})
            for step in ("transit", "legs", "assigned"):
                self.assertIn("%s has no record of the files R5 read" % step, bad)

    def test_a_step_that_kept_no_record_fails(self):
        p = self.params()
        del p["router_inputs"]["legs"]
        self.assertIn("legs has no record of the files R5 read", CM.input_checks(p))

    def test_an_output_from_before_records_passes_only_as_it_was(self):
        from lib import r5_inputs
        rel = "out/convenience-map/regional-work.json"
        with tempfile.TemporaryDirectory() as t:
            f = pathlib.Path(t) / "regional-work.json"
            f.write_bytes((ROOT / rel).read_bytes())
            p = {"gtfs_sha256": "muni"}
            if r5_inputs.unrecorded(f):
                self.assertEqual(r5_inputs.file_problems(f, p), [])
            f.write_bytes(f.read_bytes() + b"\n")
            self.assertEqual(r5_inputs.file_problems(f, p), ["regional-work.json has no record of the files R5 read"])
            self.assertEqual(r5_inputs.file_problems(f, {"inputs": self.NEW, "inputs_read": self.NEW, **p}), [])
            self.assertTrue(r5_inputs.file_problems(f, {"inputs": self.NEW, "inputs_read": dict(self.NEW, **{"muni.zip": "old"})}))

    def test_every_step_that_routes_keeps_the_record(self):
        for name in ("convenience-map.py", "convenience-map-regional.py", "full-map-transit.py", "area-scenario-library.py"):
            src = pathlib.Path(paths.script(name)).read_text()
            self.assertIn("inputs_read" if name == "convenience-map.py" else "r5_inputs.record(", src, name)

    def test_only_r5_inputs_builds_a_network(self):
        for f in sorted([*ROOT.glob("lib/**/*.py"), *ROOT.glob("tools/**/*.py")]):
            if f.name not in ("r5_inputs.py", "test_r5_inputs.py"):
                self.assertIsNone(re.search(r"\br5py\.TransportNetwork\(|\bTransportNetwork\(", re.sub(r"\w+ToTransportNetwork\(", "", f.read_text())), f)


class ReadOn(unittest.TestCase):
    """The page's "Data updated" is the day Muni's file was downloaded, from the record beside it."""

    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.zip = pathlib.Path(t.name) / "muni_gtfs-current.zip"
        self.zip.write_text("timetable")

    def on(self, typed=None):
        return CM.gtfs_read_on(types.SimpleNamespace(gtfs=str(self.zip), gtfs_fetched=typed))

    def meta(self, sha=None, **more):
        sha = sha or hashlib.sha256(self.zip.read_bytes()).hexdigest()
        self.zip.with_name("meta.json").write_text(json.dumps({"fetched_on": "2026-12-17", "sha256": sha, **more}))

    def test_the_date_is_the_record_s(self):
        self.meta()
        self.assertEqual(self.on(), {"gtfs_fetched": "2026-12-17"})
        self.assertEqual(self.on("2026-12-17"), {"gtfs_fetched": "2026-12-17"})

    def test_a_new_read_of_the_same_file_keeps_both_dates(self):
        self.meta(fetched_on="2026-12-26", first_fetched_on="2026-12-17")
        self.assertEqual(self.on(), {"gtfs_fetched": "2026-12-26", "gtfs_first_fetched": "2026-12-17"})

    def test_the_download_record_keeps_the_first_day_of_an_unchanged_file(self):
        G, root = paths.load("muni-gtfs.py"), self.zip.parent
        rec = pathlib.Path(G.meta_path(str(root)))
        rec.parent.mkdir(parents=True, exist_ok=True)
        pathlib.Path(G.zip_path(str(root))).write_bytes(b"timetable")
        rec.write_text(json.dumps({"fetched_on": "2026-12-17", "sha256": "same", "etag": "e", "lastModified": "l"}))
        def download(to):
            pathlib.Path(to).write_bytes(b"timetable")
            return {"sha256": "same", "etag": "e", "lastModified": "l"}
        for _again in range(2):
            with mock.patch.object(G, "download", download):
                G.refresh(True, str(root))
            m = json.loads(rec.read_text())
            self.assertEqual((m["first_fetched_on"], m["fetched_on"]), ("2026-12-17", G.dt.date.today().isoformat()))

    def test_the_page_gives_each_source_its_own_date(self):
        text = CM.source_dates({"gtfs_fetched": "2026-12-26", "gtfs_first_fetched": "2026-12-17", "osm_timestamp": "2026-12-19T21:20:56Z",
                                "rail": {"feeds": {"bart": {"fetched": "2026-12-18"}, "caltrain": {"fetched": "2026-12-17"}}}})
        self.assertEqual(text, "SFMTA's timetable, read December 26, 2026 and unchanged since we first read it on December 17, 2026; "
                               "BART's timetable, read December 18, 2026; Caltrain's timetable, read December 17, 2026; "
                               "OpenStreetMap's streets, paths and places, as they stood on December 19, 2026")

    def test_another_typed_date_stops_the_step(self):
        self.meta()
        with self.assertRaisesRegex(SystemExit, "says 2026-12-20, and .* was downloaded 2026-12-17"):
            self.on("2026-12-20")

    def test_a_record_of_another_file_is_not_used(self):
        self.meta("0" * 64)
        with self.assertRaisesRegex(SystemExit, "no record"):
            self.on()
        self.assertEqual(self.on("2026-12-21"), {"gtfs_fetched": "2026-12-21"})


if __name__ == "__main__":
    unittest.main()
