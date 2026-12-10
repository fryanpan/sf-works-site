#!/usr/bin/env python3
"""pipeline/check-google-results.py fails on tracked Google route results and passes what may stay public.

    python3 pipeline/check-google-results-test.py

It also runs felt-minutes-chart.py, which reads those results, without them: it must stop with a message saying where
to get them, not a traceback.
"""
import importlib.util
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
spec = importlib.util.spec_from_file_location("check_google_results", os.path.join(HERE, "check-google-results.py"))
CHECK = importlib.util.module_from_spec(spec)
spec.loader.exec_module(CHECK)

ROW = '{"row": 1, "school": "A School", "gMin": 2.75, "gStaticMin": 2.63, "gMeters": 949}\n'


def found(files, track=True):
    """The check's findings in a new git repo holding `files` (path -> text)."""
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(["git", "init", "-q", d], check=True)
        for p, text in files.items():
            os.makedirs(os.path.dirname(os.path.join(d, p)) or d, exist_ok=True)
            with open(os.path.join(d, p), "w") as f:
                f.write(text)
            if track:
                subprocess.run(["git", "-C", d, "add", p], check=True)
        return [x.split(": ")[0] for x in CHECK.find(d)]


class GoogleResults(unittest.TestCase):
    def test_paths(self):
        for p in ("research/school-trips-2026-10/google-check/results-drive-pickup.jsonl", "a/a8-google-check/google/walk-1.json",
                  "x/results-bike-dropoff.jsonl", "x/google-spot.json", "data/school-case/route-spot-check.json"):
            self.assertEqual(found({p: "{}"}), [p])

    def test_fields_under_another_name(self):
        for text in (ROW, '{"routes": [{"duration": "754s", "distanceMeters": 4000}]}', '{"pair": 3, "ours": 12.1, "google": 14.0}',
                     '{\n "google": {\n  "walkMin": 17}}', '[{"name": "x", "google_drive": 31}]'):
            self.assertEqual(found({"data/x.json": text}), ["data/x.json"], text)
        self.assertEqual(found({"data/x.csv": "row,gMin,gMeters\n1,2,3\n"}), ["data/x.csv"])

    def test_what_stays(self):
        self.assertEqual(found({"data/fit.json": '{"car_a": 1.68, "note": "fit to Google\'s drive times", "duration": 12}',
                                "tools/x.py": 'row["gMin"], "google": 1'}), [])

    def test_untracked_is_fine(self):
        self.assertEqual(found({"google-check/results-drive-pickup.jsonl": ROW}, track=False), [])

    def test_felt_minutes_says_what_is_missing(self):
        if os.path.exists(os.path.join(ROOT, "research/school-trips-2026-10/google-check")):
            self.skipTest("this checkout has Google's results")
        r = subprocess.run([sys.executable, "-I", os.path.join(ROOT, "tools/travel/felt-minutes-chart.py")], capture_output=True, text=True)
        self.assertEqual(r.returncode, 1)
        self.assertIn("tools/school-trips/google-routes/README.md", r.stderr)
        self.assertNotIn("Traceback", r.stderr)


if __name__ == "__main__":
    unittest.main()
