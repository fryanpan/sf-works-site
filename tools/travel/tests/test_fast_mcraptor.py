#!/usr/bin/env python3
"""lib/r5_java/FastMcRaptor.java lists the same trips as R5's own McRaptor, state by state, and its jar is built from that source.

The routing test is heavy: run it on a VM, never the Mac or CI. It skips without R5_OSM and MUNI_GTFS.

    R5_OSM=sf.osm.pbf MUNI_GTFS=muni.zip [RAIL_DIR=.cache/rail-gtfs] [PAIRS=40] \\
      ~/.venvs/r5/bin/python tools/travel/tests/test_fast_mcraptor.py --max-memory 3G

For PAIRS random pairs of block frontage points at each period's hour (8 am, noon, 5 pm, 8 pm), both routers search the
same request, and every departure minute's final states, in order, with every state behind them (times, stops, patterns,
trips and stop positions) must be equal. Each pair is also searched with the fast router's first guess made too early
on purpose, which its own check has to catch and search again, and one in five over a 10-minute window.

A second test does the same for trips that board a line where it calls at one stop twice (the 36 on Clarendon Ave),
which R5 lists twice. The jar's own check also runs in CI, from test_convenience_map.py.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import argparse  # noqa: E402
import collections  # noqa: E402
import copy  # noqa: E402
import datetime as dt  # noqa: E402
import hashlib  # noqa: E402
import os  # noqa: E402
import random  # noqa: E402
import time  # noqa: E402
import unittest  # noqa: E402
import zipfile  # noqa: E402
from unittest import mock  # noqa: E402

from lib import paths, r5_fast  # noqa: E402

SOURCE = ROOT / "lib" / "r5_java" / "FastMcRaptor.java"


class Jar(unittest.TestCase):
    def test_jar_is_built_from_the_source_beside_it(self):
        """lib/r5_java/build.sh writes the source's SHA-256 into the jar; an edit without a rebuild fails here."""
        with zipfile.ZipFile(r5_fast.FAST_JAR) as z:
            built, source = z.read("sfworks/SOURCE_SHA256").decode().strip(), hashlib.sha256(SOURCE.read_bytes()).hexdigest()
        self.assertEqual(built, source, "run lib/r5_java/build.sh")
        print("fast-mcraptor.jar is built from FastMcRaptor.java (SHA-256 %s)" % source[:12], file=sys.stderr, flush=True)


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
    @classmethod
    def setUpClass(cls):
        cls.CM = CM = paths.load("convenience-map.py")
        a = argparse.Namespace(gtfs=os.environ["MUNI_GTFS"], rail="both",
                               rail_dir=os.environ.get("RAIL_DIR") or str(ROOT / ".cache/rail-gtfs"))
        cls.pts = [tuple(p) for _g, ps in CM.read(CM.ORIGINS)["blocks"] for p in ps]
        cls.day = dt.date.fromisoformat(CM.read(CM.STOPS)["feed"]["serviceDate"])
        CM._init(os.environ["R5_OSM"], CM.feeds(a), cls.pts[:1], dt.datetime.combine(cls.day, dt.time(8)), cls.pts[:1])
        cls.net = CM.W["net"]

    def compare(self, hour, o, d, short=False):
        """Both routers on one pair from hour, over the hour and, with short, over 10 minutes of it: R5's final states,
        after checking the fast router's equal them. Adds to self.n what the summary line prints."""
        import com.conveyal.r5
        import r5py
        from r5py.r5 import trip_planner as tp
        Fast, net, n = r5_fast.fast_router(), self.net, self.n
        req = r5py.RegionalTask(
            net, departure=dt.datetime.combine(self.day, dt.time(hour)), departure_time_window=dt.timedelta(minutes=60),
            transport_modes=[r5py.TransportMode.TRANSIT, r5py.TransportMode.WALK], speed_walking=self.CM.R5_WALK_KMH,
            max_time=dt.timedelta(minutes=self.CM.LIMIT_MIN))
        rt = req._regional_task
        (rt.fromLon, rt.fromLat), (rt.toLon, rt.toLat) = o, d
        pl = tp.TripPlanner(net, req)
        times = (pl._transit_access_times, pl._transit_egress_times)
        sub = max(rt.suboptimalMinutes, 0)
        windows = [(int(rt.fromTime), int(rt.toTime))]
        if short:
            windows.append((windows[0][0] + 1200, windows[0][0] + 1800))
        listed = []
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
            n["own"] += t1 - t0
            n["fast"] += t2 - t1
            n["states"] += len(want)
            n["again"] += int(wrong.again)
            n["minutes"] += int(fast.again)
            n["none"] += not want
            listed += want
        return listed

    def report(self, what):
        n = self.n
        print("%s, %d final states equal (%d searches list none); R5's router %.1fs, the fast one %.1fs; minutes searched "
              "again: %d, and %d from the early guess" % (what, n["states"], n["none"], n["own"], n["fast"], n["minutes"],
                                                          n["again"]), file=sys.stderr, flush=True)

    def test_every_final_state(self):
        rnd, count = random.Random(int(os.environ.get("SEED", "20261218"))), int(os.environ.get("PAIRS", "40"))
        for hour in (8, 12, 17, 20):
            self.n = collections.Counter()
            for i in range(count):
                o, d = rnd.sample(self.pts, 2)
                self.compare(hour, o, d, short=i % 5 == 0)
            self.report("%02d:00  %d pairs" % (hour, count))
            if self.n["states"]:
                self.assertGreater(self.n["again"], 0)

    def test_lines_that_call_at_a_stop_twice(self):
        """From beside each such stop in the city to stops the line reaches after its second call there."""
        import com.conveyal.r5
        tl = self.net.transit_layer._transit_layer
        fixed = com.conveyal.r5.streets.VertexStore.FIXED_FACTOR

        def at(stop):
            c = tl.getCoordinateForStopFixed(stop)
            return (float(c.getX() / fixed), float(c.getY() / fixed)) if c is not None else None
        pairs, twice = {}, set()
        for p, pat in enumerate(tl.tripPatterns):
            stops = [int(s) for s in pat.stops]
            again = [s for s in dict.fromkeys(stops) if stops.count(s) > 1]
            if not again:
                continue
            twice.add(p)
            after = stops[len(stops) - stops[::-1].index(again[-1]):]   # past the last second call
            for s in again:
                for d in after[1::max(1, len(after) // 4)]:
                    if at(s) and at(d) and int(tl.streetVertexForStop.get(s)) >= 0:
                        pairs[(s, d)] = (at(s), at(d))
        self.assertTrue(pairs, "no pattern calls at a stop twice in the city: this test needs another feed")
        doubled = 0
        self.n = collections.Counter()
        for hour in (8, 12, 17, 20):
            for o, d in pairs.values():
                seen = collections.Counter((m, tuple(c)) for m, c in self.compare(hour, o, d, short=True)
                                           if any(x[2] in twice for x in c))   # x[2]: the pattern
                doubled += sum(v - 1 for v in seen.values())
        self.report("a stop called at twice: %d patterns, %d pairs at each of 4 hours, %d states R5 lists twice" % (
            len(twice), len(pairs), doubled))
        self.assertGreater(doubled, 0, "no trip was boarded at a stop's two calls, so nothing was tested")

    def test_a_negative_margin_goes_to_r5s_router(self):
        import r5py
        from r5py.r5 import trip_planner as tp
        req = r5py.RegionalTask(self.net, departure=dt.datetime.combine(self.day, dt.time(8)),
                                transport_modes=[r5py.TransportMode.TRANSIT, r5py.TransportMode.WALK])
        rt = req._regional_task
        (rt.fromLon, rt.fromLat), (rt.toLon, rt.toLat) = self.pts[0], self.pts[-1]
        pl = tp.TripPlanner(self.net, req)
        args = (self.net, req, pl._transit_access_times, pl._transit_egress_times)
        Fast = r5_fast.fast_router()
        self.assertTrue(Fast.supports(*args, 5))
        self.assertTrue(Fast.supports(*args, 0))
        self.assertFalse(Fast.supports(*args, -3))
        rt.suboptimalMinutes = -3
        self.assertFalse(Fast.supports(*args, 0))

    def test_a_point_off_the_streets_leaves_the_other_pairs_alone(self):
        """One pair's end in the ocean: its answer is None, and the other pairs' are what they are without it."""
        p, sea = self.pts, (-122.70, 37.60)   # 10 miles offshore: nothing to snap to
        good = [("a", *p[100], *p[9000]), ("b", *p[4000], *p[700])]
        want = self.CM._itins(good)
        self.assertTrue(all(want.values()))
        for bad in ([("x", *sea, *p[5])], [("x", *p[5], *sea)], [("x", *sea, *p[5]), ("y", *p[6], *sea)]):
            raised = []

            class Unpaired(r5_fast.Unpaired):
                def __init__(self, *a):
                    raised.append(a)
                    super().__init__(*a)

            with mock.patch.object(r5_fast, "Unpaired", Unpaired):
                got = self.CM._itins(good[:1] + bad + good[1:])
            self.assertEqual(got, dict(want, **{b[0]: None for b in bad}))
            self.assertEqual(len(raised), 1, "the chunk has to be split")
        self.assertEqual(self.CM._itins([("x", *sea, *p[5])]), {"x": None})


if __name__ == "__main__":
    unittest.main(argv=sys.argv[:1])
