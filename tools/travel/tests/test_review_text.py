#!/usr/bin/env python3
"""The convenience map's written rules match its code (fixes 4 and 5 of the Fable review, 2026-12-08, t-dCAnEtrfMv8k).

    python3 tools/travel/tests/test_review_text.py

  * The stop sign's 300 vehicles an hour is our own threshold, said so in lib/corner_waits.py and the About text, not
    read as a published figure (it was the repo's CPBS_MINOR_VPH stand-in).
  * Requirement R9 says walks and Muni's walk legs count by time, as residents-travel.py WALK_BY_TIME has it.
  * The About text says transit is timed for each minute of the hour (R5's matrix), with waits and crowding from one
    itinerary search, as --muni-timing matrix (the default) does.
"""
import pathlib
import re
import unittest

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
CW = (ROOT / "lib/corner_waits.py").read_text()
CM = (ROOT / "tools/travel/convenience-map.py").read_text()
REQ = (ROOT / "tools/travel/convenience-map-requirements.md").read_text()
R5 = (ROOT / "lib/r5_fast.py").read_text()


class ReviewText(unittest.TestCase):
    def test_stop_threshold_is_our_assumption(self):
        self.assertNotIn("the Contra Costa\n  bicycle stress tables use", CW)
        self.assertRegex(CW, r"STOP_MIN_VPH = 300\.0 +# our threshold .*\[assumption — ours\]")
        self.assertIn("our own threshold [assumption — ours]", CW)
        self.assertIn("That traffic \"\n        \"threshold and the stop sign's seconds are our own assumptions", CM)

    def test_r9_counts_walks_by_time(self):
        r9 = re.search(r"\*\*R9\..*", REQ).group(0)
        self.assertNotIn("scored the same way", r9)
        self.assertIn("count by their minutes alone", r9)

    def test_about_minutes_match_the_search(self):
        """Option C (2026-12-08): the minutes are R5's matrix's, every minute of the hour; the waits and crowding come
        from one itinerary search, whose route can differ, and the About text says both."""
        self.assertIn("\"minute of the hour from %s on a weekday", CM)
        self.assertIn("The minutes are R5's travel time matrix \"", CM)
        self.assertIn("come from one itinerary search over the hour.", CM)
        self.assertIn("rode other lines than the full search's fastest trip", CM)
        self.assertIn('ap.add_argument("--muni-timing", choices=["itinerary", "matrix"], default="matrix",', CM)
        self.assertIn("for w0, w1 in ([(t_from, t_to)] if single else search_windows(t_from, t_to)):", R5)

    def test_walker_rule_in_the_about_text(self):
        self.assertIn("a walker only in the walk signal plus the manual's 4 seconds", CM)
        self.assertNotIn("with walkers and riders going on the green of the street they travel along", CM)


if __name__ == "__main__":
    unittest.main()
