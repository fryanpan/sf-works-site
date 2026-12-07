#!/usr/bin/env python3
"""lib/r5_fast.py stay_on(): a Muni option's last ride stays on to the stop where the same bus gets the rider there
soonest, so the convenience map never times a trip that gets off early and walks.

The case is Bryan's (2026-12-06): block 060750258001001 took 45 minutes to Balboa Park BART and the block two to the
east 28, because the median of R5's options for the first got off the 29 at Ocean Ave & Cayuga Ave and walked 0.68
miles, though every 29 trip there goes on to Ocean Ave & I-280 On Ramp, 0.12 miles from the station. The fixture
(muni-stay-on-fixture.json, its "about" says how it was made) is R5's own options for that pair, so the test needs no
R5.

    python3 tools/travel/tests/test_muni_stay_on.py
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import json  # noqa: E402
import types  # noqa: E402
import unittest  # noqa: E402

from lib import r5_fast  # noqa: E402

FX = json.loads((pathlib.Path(__file__).with_name("muni-stay-on-fixture.json")).read_text())
CAYUGA, I280 = 5782, 7804   # Ocean Ave & Cayuga Ave, Ocean Ave & I-280 On Ramp (westbound 29)


def patterns(dropoff_none=()):
    """R5's trip patterns as the fields stay_on() reads (stops, dropoffs, hasFrequencies, tripSchedules[i].arrivals)."""
    out = {}
    for k, p in FX["patterns"].items():
        drop = ["NONE" if s in dropoff_none else d for s, d in zip(p["stops"], p["dropoffs"])]
        out[int(k)] = types.SimpleNamespace(
            stops=p["stops"], dropoffs=drop, hasFrequencies=p["hasFrequencies"],
            tripSchedules={int(t): types.SimpleNamespace(arrivals=a) for t, a in p["trips"].items()})
    return out


def states():
    """Each departure minute's final state, linked through .back as McRaptor links them."""
    out = []
    for chain in FX["states"]:
        back = None
        for c in reversed(chain):
            back = types.SimpleNamespace(back=back, **c)
        out.append(back)
    return out


EGRESS = {"WALK": {int(s): v for s, v in FX["egress"].items()}}
ACCESS = {int(s): v for s, v in FX["access"].items()}


def legs(state):
    """(board stop, alight stop, door-to-door minutes) of an access, ride, egress option, as median_trip() adds it up:
    the walk to the stop, the wait, the ride and the walk from the stop."""
    ride, access = state.back, state.back.back
    assert access.back is None and ride.pattern >= 0, "the fixture's options are one ride each"
    secs = ACCESS[access.stop] + (ride.time - access.time) + EGRESS["WALK"][ride.stop]
    return access.stop, ride.stop, secs / 60.0


def median(opts):
    """median_trip()'s pick: the options sorted by minutes, the middle one (the upper middle of an even count)."""
    return sorted(opts, key=lambda o: o[2])[len(opts) // 2]


class StayOn(unittest.TestCase):
    def test_r5_alone_gets_off_early(self):
        """The bug, as R5 hands the options over: the median gets off at Cayuga."""
        opts = [legs(s) for s in states()]
        self.assertEqual(sum(o[1] == CAYUGA for o in opts), 8)
        self.assertEqual(median(opts)[1], CAYUGA)
        self.assertGreater(median(opts)[2], 37)

    def test_block_060750258001001_to_bart_stays_on_the_29(self):
        """With stay_on(), every option rides the 29 to the I-280 ramp stop, and the median trip drops from 37 minutes
        on the schedule to 29, within two minutes of the block next door's."""
        pats, opts = patterns(), []
        for s in states():
            s2, moved = r5_fast.stay_on(s, pats, EGRESS)
            if legs(s)[1] == CAYUGA:
                self.assertEqual(moved, (32, 35))
            opts.append(legs(s2))
        self.assertTrue(all(o[1] == I280 for o in opts), opts)
        self.assertEqual(median(opts)[1], I280)
        self.assertLess(median(opts)[2], 30)

    def test_moved_option_is_the_same_bus(self):
        """The ride keeps its bus, boarding stop and boarding time; only where it gets off changes, and the state
        R5 built is left as it was."""
        s = states()[-1]
        before = (s.back.trip, s.back.boardTime, s.back.boardStopPosition, s.back.stop, s.back.time)
        s2, moved = r5_fast.stay_on(s, patterns(), EGRESS)
        self.assertIsNotNone(moved)
        self.assertEqual((s2.back.trip, s2.back.boardTime, s2.back.boardStopPosition),
                         (s.back.trip, s.back.boardTime, s.back.boardStopPosition))
        self.assertEqual((s.back.stop, s.back.time), before[3:])
        trip = FX["patterns"]["95"]["trips"][str(s.back.trip)]
        self.assertEqual(s2.back.time, trip[35])
        self.assertEqual(s2.time, trip[35] + EGRESS["WALK"][I280])

    def test_best_option_is_left_alone(self):
        s = states()[0]
        self.assertEqual(legs(s)[1], I280)
        s2, moved = r5_fast.stay_on(s, patterns(), EGRESS)
        self.assertIs(s2, s)
        self.assertIsNone(moved)

    def test_no_drop_off_stop_is_skipped(self):
        """A stop where the trip lets nobody off isn't a choice: without I-280, the next best stop on the trip."""
        s2, moved = r5_fast.stay_on(states()[-1], patterns(dropoff_none={I280}), EGRESS)
        self.assertIsNotNone(moved)
        self.assertNotEqual(s2.back.stop, I280)
        self.assertGreater(moved[1], 32)

    def test_state_off_its_schedule_is_left_alone(self):
        """A ride whose alighting time isn't its trip's arrival there isn't read as that trip."""
        s = states()[-1]
        s.back.time += 60
        s2, moved = r5_fast.stay_on(s, patterns(), EGRESS)
        self.assertIs(s2, s)
        self.assertIsNone(moved)


if __name__ == "__main__":
    unittest.main()
