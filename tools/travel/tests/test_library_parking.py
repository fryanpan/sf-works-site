#!/usr/bin/env python3
"""The convenience map's library lots (tools/travel/convenience-map.py library_lot_offsets(),
data/convenience-map/library-parking.csv). The file was once left out of the repo and the code skipped it without a
word, so Eureka Valley's own lot never counted. Checks:

  (a) a missing file stops the run, and so do a lot value it doesn't know and a branch name that doesn't match the
      library destinations (the join is by name);
  (b) with the tracked file, Eureka Valley parks at SF's lowest zone time and every other branch keeps its zone's;
  (c) the file has one row per library in data/full-map/destinations.json, and each row's taz is the MTC zone the
      branch's point falls in, with that zone's area type and TERMINAL minutes from the land-use file.

Light: no routing, standard library only.

    python3 tools/travel/tests/test_library_parking.py
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import csv  # noqa: E402
import json  # noqa: E402
import shutil  # noqa: E402
import tempfile  # noqa: E402
import unittest  # noqa: E402

from lib import paths  # noqa: E402

CM = paths.load("convenience-map.py")
EUREKA = "Eureka Valley/Harvey Milk Memorial Library"


def libraries():
    t = json.loads((ROOT / "data/full-map/destinations.json").read_text())["types"]["library"]
    return [(t["features"][f]["name"], x, y) for x, y, f in t["points"]]


def inside(x, y, ring):
    """Ray casting: is (x, y) inside the polygon ring [[x, y], ...]."""
    hit = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            hit = not hit
    return hit


class LibraryLots(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.saved = CM.LIBRARY_PARKING
        self.names = [n for n, _x, _y in libraries()]
        self.offs = [3.0] * len(self.names)

    def tearDown(self):
        CM.LIBRARY_PARKING = self.saved
        self.tmp.cleanup()

    def copy_with(self, edit):
        rows = list(csv.DictReader(open(self.saved)))
        edit(rows)
        p = pathlib.Path(self.tmp.name) / "library-parking.csv"
        with open(p, "w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0]))
            w.writeheader()
            w.writerows(rows)
        return p

    def test_a_missing_file_stops_the_run(self):
        CM.LIBRARY_PARKING = pathlib.Path(self.tmp.name) / "library-parking.csv"
        with self.assertRaises(SystemExit) as e:
            CM.library_lot_offsets(self.names, self.offs)
        self.assertIn("CHECK FAILED", str(e.exception))
        self.assertIn("missing", str(e.exception))

    def test_a_unknown_lot_value_stops_the_run(self):
        CM.LIBRARY_PARKING = self.copy_with(lambda rows: rows[0].update(lot="yes"))
        with self.assertRaises(SystemExit) as e:
            CM.library_lot_offsets(self.names, self.offs)
        self.assertIn("lot values", str(e.exception))

    def test_a_renamed_branch_stops_the_run(self):
        def rename(rows):
            for r in rows:
                if r["branch"] == EUREKA:
                    r["branch"] = "Eureka Valley Branch Library"
        CM.LIBRARY_PARKING = self.copy_with(rename)
        with self.assertRaises(SystemExit) as e:
            CM.library_lot_offsets(self.names, self.offs)
        self.assertIn("different branches", str(e.exception))

    def test_b_eureka_valley_parks_at_the_lowest_zone_time(self):
        out = CM.library_lot_offsets(self.names, self.offs)
        low = min(CM.terminal()["t"].values())
        self.assertAlmostEqual(low, 0.97224, places=4)
        for n, o in zip(self.names, out):
            self.assertEqual(o, low if n == EUREKA else 3.0, n)

    def test_c_rows_match_the_destinations_and_land_use(self):
        rows = {r["branch"]: r for r in csv.DictReader(open(self.saved))}
        libs = libraries()
        self.assertEqual(sorted(rows), sorted(n for n, _x, _y in libs))
        self.assertEqual([n for n, r in rows.items() if r["lot"] == "confirmed"], [EUREKA])
        land = {int(r["TAZ"]): r for r in csv.DictReader(open(CM.LAND_USE))}
        zones = json.loads(CM.TAZ_SHAPES.read_text())["records"]
        for n, x, y in libs:
            r = rows[n]
            taz = [z["taz"] for z in zones if any(inside(x, y, ring) for ring in z["rings"])]
            self.assertEqual(taz, [int(r["taz"])], n)
            lu = land[int(r["taz"])]
            self.assertEqual(int(r["mtc_area_type"]), int(lu["area_type"]), n)
            self.assertAlmostEqual(float(r["mtc_terminal_min"]), float(lu["TERMINAL"]), places=2, msg=n)
            self.assertTrue(r["source_url"].startswith("https://sfpl.org/locations/"), n)


if __name__ == "__main__":
    unittest.main(verbosity=2)
