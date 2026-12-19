#!/usr/bin/env python3
"""lib/r5_java/FastMcRaptor.java lists the same trips as R5's own McRaptor, state by state, and its jar is built from that source.

The routing test is heavy: run it on a VM, never the Mac or CI. It skips without R5_OSM and MUNI_GTFS.

    R5_OSM=sf.osm.pbf MUNI_GTFS=muni.zip [RAIL_DIR=.cache/rail-gtfs] [PAIRS=40] \\
      ~/.venvs/r5/bin/python tools/travel/tests/test_fast_mcraptor.py --max-memory 3G

For PAIRS random pairs of block frontage points at each period's hour (8 am, noon, 5 pm, 8 pm), both routers search the
same request, and every departure minute's final states, in order, with every state behind them (times, stops, patterns,
trips and stop positions) must be equal. Each pair is also searched with the fast router's first guess made too early
on purpose, which its own check has to catch and search again, and one in five over a 10-minute window.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import argparse  # noqa: E402
import copy  # noqa: E402
import datetime as dt  # noqa: E402
import hashlib  # noqa: E402
import os  # noqa: E402
import random  # noqa: E402
import time  # noqa: E402
import unittest  # noqa: E402
import zipfile  # noqa: E402

from lib import paths, r5_fast  # noqa: E402

SOURCE = ROOT / "lib" / "r5_java" / "FastMcRaptor.java"


class Jar(unittest.TestCase):
    def test_jar_is_built_from_the_source_beside_it(self):
        """lib/r5_java/build.sh writes the source's SHA-256 into the jar; an edit without a rebuild fails here."""
        with zipfile.ZipFile(r5_fast.FAST_JAR) as z:
            self.assertEqual(z.read("sfworks/SOURCE_SHA256").decode().strip(), hashlib.sha256(SOURCE.read_bytes()).hexdigest())


def r5_states(router):
    """R5's finalStatesByDepartureTime as [(departure, chain)], a chain being each state's numbers back to the start."""
    out = []
    for d, states in zip(router.finalStatesByDepartureTime.keys(), router.finalStatesByDepartureTime.values()):
        for s in list(states):
            out.append((int(d), chain(s)))
    return out


def chain(s):
    out = []
    while s is not None:
        out.append(tuple(int(getattr(s, f)) for f in r5_fast.State.__slots__[1:]))
        s = s.back
    return out


@unittest.skipUnless(os.environ.get("R5_OSM") and os.environ.get("MUNI_GTFS"), "R5 run: set R5_OSM and MUNI_GTFS (VM only)")
class SameStates(unittest.TestCase):
    def test_every_final_state(self):
        CM = paths.load("convenience-map.py")
        a = argparse.Namespace(gtfs=os.environ["MUNI_GTFS"], rail="both",
                               rail_dir=os.environ.get("RAIL_DIR") or str(ROOT / ".cache/rail-gtfs"))
        pts = [tuple(p) for _g, ps in CM.read(CM.ORIGINS)["blocks"] for p in ps]
        day = dt.date.fromisoformat(CM.read(CM.STOPS)["feed"]["serviceDate"])
        CM._init(os.environ["R5_OSM"], CM.feeds(a), pts[:1], dt.datetime.combine(day, dt.time(8)), pts[:1])
        import com.conveyal.r5
        import r5py
        from r5py.r5 import trip_planner as tp
        rnd, n = random.Random(int(os.environ.get("SEED", "20261218"))), int(os.environ.get("PAIRS", "40"))
        Fast, net = r5_fast.fast_router(), CM.W["net"]
        for hour in (8, 12, 17, 20):
            t_own = t_fast = states = again = minutes = none = 0
            for i in range(n):
                o, d = rnd.sample(pts, 2)
                req = r5py.RegionalTask(
                    net, departure=dt.datetime.combine(day, dt.time(hour)), departure_time_window=dt.timedelta(minutes=60),
                    transport_modes=[r5py.TransportMode.TRANSIT, r5py.TransportMode.WALK], speed_walking=CM.R5_WALK_KMH,
                    max_time=dt.timedelta(minutes=CM.LIMIT_MIN))
                rt = req._regional_task
                (rt.fromLon, rt.fromLat), (rt.toLon, rt.toLat) = o, d
                pl = tp.TripPlanner(net, req)
                times = (pl._transit_access_times, pl._transit_egress_times)
                sub = max(rt.suboptimalMinutes, 0)
                windows = [(int(rt.fromTime), int(rt.toTime))]
                if i % 5 == 0:
                    windows.append((windows[0][0] + 1200, windows[0][0] + 1800))
                for w0, w1 in windows:
                    r = copy.copy(req)
                    r._regional_task.fromTime, r._regional_task.toTime = w0, w1
                    t0 = time.time()
                    own = com.conveyal.r5.profile.McRaptorSuboptimalPathProfileRouter(
                        net, r, *times, r5_fast.java_list_supplier(sub), None, True)
                    own.route()
                    t1 = time.time()
                    fast = Fast(net, r, *times, sub)
                    fast.route()
                    t2 = time.time()
                    want = r5_states(own)
                    got = [(m, chain(s)) for m, s in r5_fast.flat_states(fast.flat())]
                    self.assertEqual(got, want, (hour, o, d, w0))
                    self.assertEqual(list(fast.finalStatesByDepartureTime.keys()), list(own.finalStatesByDepartureTime.keys()))
                    wrong = Fast(net, r, *times, sub)
                    wrong.guessEarly = 900
                    wrong.route()
                    self.assertEqual([(m, chain(s)) for m, s in r5_fast.flat_states(wrong.flat())], want, (hour, o, d, w0, "early guess"))
                    t_own, t_fast, states = t_own + t1 - t0, t_fast + t2 - t1, states + len(want)
                    again, minutes, none = again + int(wrong.again), minutes + int(fast.again), none + (not want)
            print("%02d:00  %d pairs, %d final states equal (%d searches list none); R5's router %.1fs, the fast one %.1fs; "
                  "minutes searched again: %d, and %d from the early guess" % (hour, n, states, none, t_own, t_fast, minutes, again),
                  file=sys.stderr, flush=True)
            if states:
                self.assertGreater(again, 0)


if __name__ == "__main__":
    unittest.main(argv=sys.argv[:1])
