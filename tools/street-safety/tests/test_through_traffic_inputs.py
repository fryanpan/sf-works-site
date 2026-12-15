#!/usr/bin/env python3
"""The through-traffic view's raw inputs are fetchable and pinned (lib/through_traffic_inputs.py, lib/input_manifest.py,
tools/street-safety/through-traffic-fetch-{mtc,lodes,champ}.py). They were once downloaded by hand with no record of
where from. Checks:

  (a) every raw file tools/street-safety/through-traffic.py reads, and every SF-CHAMP table it caches, has a fetch
      source and a pin in data/extract/through-traffic/inputs-manifest.json, with an https URL on the source's host;
  (b) the manifest logic on a local file:// source: a first download is recorded, the same bytes again change nothing,
      changed bytes stop the fetch and keep the old copy, --accept takes them, and the offline check catches a changed
      or missing file; a JSON table's pin ignores its row order;
  (c) the tracked LODES table, data/extract/through-traffic/lodes-sf-blocks-2024.csv, holds San Francisco blocks only,
      each once, with LODES's 2024 totals.

Offline, standard library only.

    python3 tools/street-safety/tests/test_through_traffic_inputs.py
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import csv  # noqa: E402
import json  # noqa: E402
import re  # noqa: E402
import tempfile  # noqa: E402
import unittest  # noqa: E402

from lib import input_manifest as IM  # noqa: E402
from lib import through_traffic_inputs as TI  # noqa: E402

SRC = (ROOT / "tools/street-safety/through-traffic.py").read_text()
HOSTS = {"mtc-tm16-2023": ("https://mtcdrive.app.box.com/", "https://services3.arcgis.com/"),
         "lodes8-ca-2024": ("https://lehd.ces.census.gov/data/lodes/LODES8/",),
         "sfcta-champ": ("https://api.sfcta.org/api/",)}


class Pinned(unittest.TestCase):
    def setUp(self):
        self.m = json.loads(TI.MANIFEST.read_text())["sources"]

    def test_a_every_file_the_script_reads_is_pinned(self):
        reads = {"mtc-tm16-2023": set(re.findall(r'MTC / "([^"]+)"', SRC)) | {n + ".zip" for n in re.findall(r'"(\w+TripData)"\)', SRC)},
                 "lodes8-ca-2024": set(re.findall(r'LODES / "([^"]+)"', SRC)),
                 "sfcta-champ": set(re.findall(r'fetch\("\w+", "[^"]+", "[^"]+", "([\w.]+)"\)', SRC))}
        self.assertEqual(reads["mtc-tm16-2023"], {"indivTripData.zip", "jointTripData.zip", "taz1454.geojson", "tazData.csv"})
        self.assertEqual(reads["sfcta-champ"], {"links.json", "weekday.json", "taz.json"})
        for src, names in reads.items():
            self.assertTrue(names, src)
            pinned = {e["path"]: e for e in self.m[src]["files"]}
            for n in names:
                self.assertIn(n, TI.SOURCES[src][1], "%s: %s has no fetch source" % (src, n))
                self.assertIn(n, pinned, "%s: %s isn't in the manifest" % (src, n))
            for n, e in pinned.items():
                self.assertTrue(e["url"].startswith(HOSTS[src]), e["url"])
                self.assertEqual(e["url"], TI.SOURCES[src][1][n])
                self.assertRegex(e["fetched_on"], r"^\d{4}-\d{2}-\d{2}$")
                self.assertRegex(e.get("sha256") or e.get("sha256_rows"), r"^[0-9a-f]{64}$")
                self.assertGreater(e.get("bytes") or e.get("rows"), 0)

    def test_a_champ_queries_are_the_scripts(self):
        for name, (table, select, order) in TI.CHAMP_TABLES.items():
            self.assertIn('fetch("%s", "%s", "%s", "%s")' % (table, select, order, name), SRC)


class Logic(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.d = pathlib.Path(self.tmp.name)
        (self.d / "src").mkdir()
        (self.d / "out").mkdir()
        self.src = self.d / "src" / "f.csv"
        self.src.write_text("a,b\n1,2\n")
        self.url = self.src.as_uri()
        self.mpath = self.d / "manifest.json"

    def tearDown(self):
        self.tmp.cleanup()

    def test_b_record_keep_refuse_accept(self):
        m = IM.Manifest(self.mpath, "s")
        self.assertEqual(m.fetch_file("f.csv", self.url, self.d / "out", today="2026-01-01"), "recorded")
        pinned = json.loads(self.mpath.read_text())
        self.assertEqual(IM.Manifest(self.mpath, "s").fetch_file("f.csv", self.url, self.d / "out", refresh=True), "fetched")
        self.assertEqual(json.loads(self.mpath.read_text()), pinned, "the same bytes again leave the manifest alone")
        self.src.write_text("a,b\n1,3\n")
        with self.assertRaises(IM.Mismatch):
            IM.Manifest(self.mpath, "s").fetch_file("f.csv", self.url, self.d / "out", refresh=True)
        self.assertEqual((self.d / "out" / "f.csv").read_text(), "a,b\n1,2\n", "a changed source keeps the old copy")
        self.assertFalse((self.d / "out" / "f.csv.part").exists())
        self.assertEqual(IM.Manifest(self.mpath, "s").fetch_file("f.csv", self.url, self.d / "out", refresh=True, accept=True),
                         "changed (accepted)")
        self.assertEqual((self.d / "out" / "f.csv").read_text(), "a,b\n1,3\n")
        self.assertNotEqual(json.loads(self.mpath.read_text()), pinned)

    def test_b_offline_check_catches_a_changed_or_missing_file(self):
        m = IM.Manifest(self.mpath, "s")
        m.fetch_file("f.csv", self.url, self.d / "out")
        self.assertEqual(m.check_files(self.d / "out"), [])
        (self.d / "out" / "f.csv").write_text("changed\n")
        self.assertEqual(len(m.check_files(self.d / "out")), 1)
        (self.d / "out" / "f.csv").unlink()
        self.assertIn("missing", m.check_files(self.d / "out")[0])

    def test_b_a_table_pin_ignores_row_order(self):
        rows = [{"a": 1, "b": 2}, {"a": 0, "b": 5}]
        self.assertEqual(IM.sha256_rows(rows), IM.sha256_rows(rows[::-1]))
        self.assertNotEqual(IM.sha256_rows(rows), IM.sha256_rows([{"a": 1, "b": 2}, {"a": 0, "b": 6}]))
        m = IM.Manifest(self.mpath, "t")
        self.assertEqual(m.fetch_rows("t.json", "https://example.invalid/t", lambda: rows, self.d / "out"), "recorded")
        self.assertEqual(IM.Manifest(self.mpath, "t").fetch_rows("t.json", "https://example.invalid/t", lambda: rows[::-1],
                                                                 self.d / "out", refresh=True), "fetched")
        with self.assertRaises(IM.Mismatch):
            IM.Manifest(self.mpath, "t").fetch_rows("t.json", "https://example.invalid/t", lambda: rows[:1], self.d / "out",
                                                     refresh=True)


class LodesTable(unittest.TestCase):
    def test_c_sf_blocks_and_totals(self):
        rows = list(csv.DictReader(open(ROOT / "data/extract/through-traffic/lodes-sf-blocks-2024.csv")))
        self.assertEqual(list(rows[0]), ["block", "lat", "lon", "homes", "jobs"])
        self.assertTrue(all(r["block"].startswith("06075") and len(r["block"]) == 15 for r in rows))
        self.assertEqual(len({r["block"] for r in rows}), len(rows))
        self.assertEqual(sum(int(r["homes"]) for r in rows), 395104)
        self.assertEqual(sum(int(r["jobs"]) for r in rows), 657662)
        self.assertTrue(all(37.6 < float(r["lat"]) < 37.9 and -123.2 < float(r["lon"]) < -122.3 for r in rows))  # the Farallones are in SF


if __name__ == "__main__":
    unittest.main(verbosity=2)
