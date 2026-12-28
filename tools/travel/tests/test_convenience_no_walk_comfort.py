#!/usr/bin/env python3
"""The convenience map never reads a walking or corner comfort score.

    python3 tools/travel/tests/test_convenience_no_walk_comfort.py

Bryan, 2026-12-08: bring back the walking comfort grade at intersections on the Comfort Map, but don't use it in the
convenience framework. So the convenience map counts walking by time only, and no comfort filter drops a walk.
The walking grade lives in lib/walk_comfort.py, with the signal model it calls (lib/signal_comfort.py), the crosswalk
markings it reads (tools/travel/crossing-markings.py) and the corners file the Comfort Map writes; none of them may be
named by the convenience map or any script it loads. And How Residents Travel, whose network the convenience map
routes on, turns every walkable block's share into 1.0 (WALK_BY_TIME).
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import re  # noqa: E402
import unittest  # noqa: E402

from lib import paths  # noqa: E402

# the convenience map and every script and module it loads (paths.load() and imports), as of 2026-12-08
SOURCES = ["tools/travel/convenience-map.py", "tools/travel/residents-travel.py", "tools/travel/full-map.py",
           "tools/school-trips/school-sim.py", "tools/travel/muni-actual-waits.py", "tools/travel/rail-gtfs.py",
           "lib/corner_waits.py", "lib/comfort.py", "lib/calm.py"]
# what names the walking grade or its inputs
WALK_COMFORT = re.compile(r"walk_comfort|signal_comfort|WalkCorners|corner_grades|crossing[-_]markings|crossing[-_]lanes|corners\.json|"
                          r"data/comfort-map/")


class NoWalkComfort(unittest.TestCase):
    def test_no_source_names_it(self):
        hits = []
        for rel in SOURCES:
            for n, line in enumerate((ROOT / rel).read_text(encoding="utf-8").splitlines(), 1):
                if WALK_COMFORT.search(line):
                    hits.append("%s:%d: %s" % (rel, n, line.strip()[:120]))
        self.assertEqual(hits, [], "the convenience map reads walking comfort:\n" + "\n".join(hits))

    def test_sources_listed_are_the_ones_loaded(self):
        # a new paths.load() or lib import in the convenience map must be added to SOURCES, so it is checked too
        src = (ROOT / "tools/travel/convenience-map.py").read_text(encoding="utf-8")
        loaded = set(re.findall(r'paths\.load\("([^"]+)"', src))
        listed = {pathlib.Path(s).name for s in SOURCES}
        self.assertLessEqual(loaded, listed, "convenience-map.py loads scripts this test doesn't check")
        libs = set(re.findall(r"^\s*(?:from lib import|import) (corner_waits|comfort|calm|walk_comfort|signal_comfort)\b",
                              src, re.M))
        self.assertLessEqual(libs, {"corner_waits", "comfort", "calm"})

    def test_loading_it_imports_no_walk_comfort(self):
        sys.modules.pop("walk_comfort", None)
        sys.modules.pop("signal_comfort", None)
        sys.modules.pop("lib.walk_comfort", None)
        sys.modules.pop("lib.signal_comfort", None)
        paths.load("convenience-map.py")
        paths.load("residents-travel.py", "residents_travel")
        loaded = [m for m in sys.modules if m.split(".")[-1] in ("walk_comfort", "signal_comfort")]
        self.assertEqual(loaded, [])

    def test_walking_counts_by_time(self):
        RT = paths.load("residents-travel.py", "residents_travel")
        self.assertIs(RT.WALK_BY_TIME, True)


if __name__ == "__main__":
    unittest.main()
