#!/usr/bin/env python3
"""The convenience map's in-city transit trips with BART and Caltrain beside Muni, routed by R5 the way --transit-only
routes them (convenience-map.py _init() and _itins(), measured waits on). Heavy: run on a VM, never the Mac or CI.

    R5_OSM=sf.osm.pbf MUNI_GTFS=muni.zip [RAIL_DIR=.cache/rail-gtfs] \\
      ~/.venvs/sf-works-geo/bin/python tools/travel/tests/test_rail_routing_r5.py

Skips without R5_OSM and MUNI_GTFS. Checks, on the map's service date at 8 am:
  * a block by Balboa Park to Montgomery St rides BART with rail on, and not with Muni only;
  * an Outer Richmond trip, where no rail runs, comes out the same minutes and legs either way;
  * no trip along or across BART's line is slower with rail on (lib/r5_fast.py fastest_trip()).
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
# trips along and across BART's line, for the check that adding a feed never makes a trip slower (fastest_trip())
MONO = [("mission24", -122.41860, 37.75220, -122.41940, 37.76500),   # 24th & Mission to 16th & Mission
        ("glenpark", -122.43380, 37.73330, -122.41350, 37.77930),    # Glen Park to Civic Center
        ("excelsior", -122.42780, 37.72400, -122.39900, 37.78850),   # Mission & Persia to 2nd & Market
        ("bernal", -122.41510, 37.74100, -122.40760, 37.78480),      # Cortland Ave to Powell & Market
        ("soma", -122.39880, 37.77700, -122.42190, 37.76460),        # 4th & King to 16th & Valencia
        ("visitacion", -122.40450, 37.71280, -122.41940, 37.75220)]  # Bayshore & Leland to 24th & Mission
PAIRS = [BALBOA, RICHMOND] + MONO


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
        "from lib import r5_fast\n"
        "out = {}\n"
        "for p in pairs:\n"
        "    out.update(CM._itins([p]))\n"
        "    m = r5_fast.META.get((p[0], p[0])) or {}\n"
        "    if out.get(p[0]): out[p[0]]['listed'] = m.get('listed')\n"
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

    def test_adding_rail_never_makes_a_trip_slower(self):
        """Bryan, 2026-12-08: "the fastest total trip ... using whatever mode works": with BART and Caltrain beside
        Muni each trip, by the minutes it is picked on (schedule, excess wait and crowding), is no slower."""
        def eff(x):
            return None if x is None else x["min"] + sum((x.get("adj") or [0, 0])[:2])
        for k, *_ in [BALBOA, RICHMOND] + MONO:
            a, b = eff(self.runs["muni"][k]), eff(self.runs["both"][k])
            if a is not None:
                self.assertIsNotNone(b, k)
                self.assertLessEqual(b, a + 0.05, k)

    def test_trips_listed_across_the_hour(self):
        """The Fable review, 2026-12-08: one McRaptor search over the hour listed trips only to about 8:10. Searched in
        lib/r5_fast.py SPLIT_S windows, every trip's listed departures reach the hour's last ten minutes."""
        for rail, r in self.runs.items():
            for k, x in r.items():
                if x is None:
                    continue
                n, _first, last = x["listed"]
                self.assertGreaterEqual(last - (8 * 3600), 50 * 60, (rail, k, x["listed"]))
                self.assertGreater(n, 30, (rail, k, x["listed"]))

    def test_outer_richmond_does_not_change(self):
        a, b = self.runs["muni"]["richmond"], self.runs["both"]["richmond"]
        self.assertIsNotNone(a)
        self.assertEqual((a["min"], rides(a), a.get("adj")), (b["min"], rides(b), b.get("adj")))


if __name__ == "__main__":
    unittest.main()
