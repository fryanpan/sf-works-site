"""The Muni planner's runs with BART and Caltrain (tools/muni/area-scenarios/area-scenario-rail.py): a rail timetable the
convenience map didn't read is refused, a library moves onto today's minutes with rail, and a student starts at the block's
fastest street point."""
import pathlib
import sys
import tempfile
import unittest
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib import paths  # noqa: E402

RAIL = paths.load("area-scenario-rail.py", "area_scenario_rail")


def library():
    return {"area": "Toy", "base": {"work": {"1|2": 40, "1|3": None}, "high": {"5|0": 20}}, "params": {"inputs": {"muni.zip": "m"}, "inputs_read": {"muni.zip": "m"}},
            "variants": {"9:sa30": {"work": {"1|2": 34.5, "1|3": 80.0}, "high": {"5|0": 26.0}}}}


KEYS = ["w|1|2", "w|1|3", "h|5|0"]


class Rail(unittest.TestCase):
    def test_a_timetable_the_map_did_not_read_is_refused(self):
        with tempfile.TemporaryDirectory() as d:
            f = pathlib.Path(d) / "bart.zip"
            f.write_bytes(b"a timetable")
            RAIL.check_map([f], '{"bart.zip": "%s"}' % RAIL.N.sha(f))
            with self.assertRaises(SystemExit):
                RAIL.check_map([f], '{"bart.zip": "0123"}')

    def test_a_change_keeps_its_minutes_saved_on_the_new_base(self):
        L = RAIL.rebase(library(), {"keys": KEYS, "today": [30, 85, 20]}, {"bart.zip": "b"})
        self.assertEqual(L["base"], {"work": {"1|2": 30, "1|3": 85}, "high": {"5|0": 20}})
        self.assertEqual(L["variants"]["9:sa30"], {"work": {"1|2": 24.5, "1|3": 75.0}, "high": {"5|0": 26.0}})
        self.assertEqual(L["params"]["inputs_read"], {"bart.zip": "b", "muni.zip": "m"})

    def test_rail_never_makes_a_trip_slower_or_changes_the_trips(self):
        with self.assertRaises(SystemExit):
            RAIL.rebase(library(), {"keys": KEYS, "today": [41, -1, 20]}, {})
        with self.assertRaises(SystemExit):
            RAIL.rebase(library(), {"keys": KEYS[:2], "today": [30, 85]}, {})

    def test_a_student_starts_at_the_blocks_fastest_street_point(self):
        import numpy as np
        far = RAIL.P.NONE
        minutes = {("p0", 5): 12, ("p1", 5): 9, ("p0", 6): 7, ("p1", 6): far, ("p2", 5): far}   # a street point and a school

        class Real:
            def __init__(self, net, origins, dests, wanted, *rest):
                self.asked = [(o, d) for o, w in zip(origins, wanted) for d in w]

            def minutes(self, net):
                return np.array([minutes[k] + net if minutes[k] != far else far for k in self.asked])

        def plans(real, wanted):   # stands in for area-scenario-plans.py's class, called from the library
            return real(0, ["mid0", "mid1"], [], wanted)

        def library_main():
            okey, nw, I = [("g", 0), ("b", 0), ("b", 1)], 5, {"blocks": [[None, None, ["p0", "p1"]], [None, None, ["p2"]]]}
            assert okey and nw and I
            return plans(RAIL.fastest_start(Real), [[5, 6], [5]])
        p = library_main()
        self.assertEqual(p.minutes(0).tolist(), [9, 7, far])          # each school from its own fastest point, in the asked order
        self.assertEqual(p.minutes(3).tolist(), [12, 10, far])        # the same points after a change


if __name__ == "__main__":
    unittest.main()
