#!/usr/bin/env python3
"""The convenience map's in-city transit trips with BART and Caltrain beside Muni, routed by R5 the way --transit-only
routes them (convenience-map.py _init() and _itins(), measured waits on). Heavy: run on a VM, never the Mac or CI.

    R5_OSM=sf.osm.pbf MUNI_GTFS=muni.zip [RAIL_DIR=.cache/rail-gtfs] \\
      ~/.venvs/sf-works-geo/bin/python tools/travel/tests/test_rail_routing_r5.py

Skips without R5_OSM and MUNI_GTFS. Checks, on the map's service date at 8 am:
  * a block by Balboa Park to Montgomery St rides BART with rail on, and not with Muni only;
  * an Outer Richmond trip, where no rail runs, comes out the same minutes and legs either way.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import argparse  # noqa: E402
import datetime as dt  # noqa: E402
import json  # noqa: E402
import os  # noqa: E402
import unittest  # noqa: E402

from lib import paths  # noqa: E402

# (key, origin lon, lat, destination lon, lat)
BALBOA = ("balboa", -122.44330, 37.72290, -122.40160, 37.78930)   # Ocean Ave by Balboa Park station to Montgomery & Post
RICHMOND = ("richmond", -122.50480, 37.77570, -122.48460, 37.78220)   # 44th Ave & Balboa St to Clement St & 26th Ave
PAIRS = [BALBOA, RICHMOND]


def route(rail):
    """{key: _itins() result} for PAIRS on Muni plus --rail's feeds, in a fresh process (one R5 network per JVM)."""
    import subprocess
    code = (
        "import sys, json, datetime as dt, argparse; sys.path.insert(0, %r)\n"
        "from lib import paths\n"
        "CM = paths.load('convenience-map.py')\n"
        "a = argparse.Namespace(gtfs=%r, rail=%r, rail_dir=%r)\n"
        "day = dt.date.fromisoformat(CM.read(CM.STOPS)['feed']['serviceDate'])\n"
        "dep = dt.datetime.combine(day, dt.time(*CM.DEPART_HHMM))\n"
        "pairs = %r\n"
        "CM._init(%r, CM.feeds(a), [p[3:5] for p in pairs], dep, [p[1:3] for p in pairs], 1.4)\n"
        "out = {}\n"
        "for p in pairs:\n"
        "    out.update(CM._itins([p]))\n"
        "print('RESULT ' + json.dumps(out))\n"
    ) % (str(ROOT), os.environ["MUNI_GTFS"], rail, os.environ.get("RAIL_DIR") or str(ROOT / ".cache/rail-gtfs"),
         [list(p) for p in PAIRS], os.environ["R5_OSM"])
    r = subprocess.run([sys.executable, "-W", "ignore", "-c", code, "--max-memory", "8G"], capture_output=True, text=True)
    line = [x for x in r.stdout.splitlines() if x.startswith("RESULT ")]
    if not line:
        raise RuntimeError("routing failed (%s):\n%s" % (rail, r.stderr[-3000:]))
    return json.loads(line[-1][7:])


def rides(x):
    return [g[1] for g in (x or {}).get("legs", []) if g[0] != "WALK"]


@unittest.skipUnless(os.environ.get("R5_OSM") and os.environ.get("MUNI_GTFS"), "R5 run: set R5_OSM and MUNI_GTFS (VM only)")
class RailRouting(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.runs = {rail: route(rail) for rail in ("muni", "both")}
        print(json.dumps({rail: {k: {"min": (v or {}).get("min"), "rides": rides(v)} for k, v in r.items()}
                          for rail, r in cls.runs.items()}, indent=1), file=sys.stderr)

    def test_balboa_park_to_montgomery_rides_bart(self):
        self.assertTrue(any(r.startswith("BART:") for r in rides(self.runs["both"]["balboa"])),
                        rides(self.runs["both"]["balboa"]))
        self.assertFalse(any(r.startswith("BART:") for r in rides(self.runs["muni"]["balboa"])))

    def test_balboa_park_gets_quicker(self):
        self.assertLess(self.runs["both"]["balboa"]["min"], self.runs["muni"]["balboa"]["min"])

    def test_outer_richmond_does_not_change(self):
        a, b = self.runs["muni"]["richmond"], self.runs["both"]["richmond"]
        self.assertIsNotNone(a)
        self.assertEqual((a["min"], rides(a), a.get("adj")), (b["min"], rides(b), b.get("adj")))


if __name__ == "__main__":
    unittest.main()
