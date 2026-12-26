#!/usr/bin/env python3
"""R5 reads the street and timetable files it's given, not older ones of the same name (lib/r5_inputs.py), and a build
whose record says otherwise fails its check.

    python3 tools/travel/tests/test_r5_inputs.py

r5py runs only on the routing machine, so a stand-in is used here. Its cache folder and its rule for a file name it
already has are r5py 1.1.7's own (util/config.py, util/working_copy.py). No network.
"""
import functools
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

    def test_no_record_fails_after_the_last_build_without_one(self):
        self.assertTrue(CM.input_checks({"transit": {"gtfs_fetched": "2026-12-21"}}))
        self.assertEqual(CM.input_checks({"transit": {"gtfs_fetched": "2026-12-20"}}), [])

    def test_only_r5_inputs_builds_a_network(self):
        for f in sorted([*ROOT.glob("lib/**/*.py"), *ROOT.glob("tools/**/*.py")]):
            if f.name not in ("r5_inputs.py", "test_r5_inputs.py"):
                self.assertIsNone(re.search(r"\br5py\.TransportNetwork\(|\bTransportNetwork\(", re.sub(r"\w+ToTransportNetwork\(", "", f.read_text())), f)


if __name__ == "__main__":
    unittest.main()
