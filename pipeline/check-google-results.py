#!/usr/bin/env python3
"""Fails when stored Google route results are tracked in this public repo.

    python3 pipeline/check-google-results.py

Google's times for particular trips stay out; the numbers we fit from them, and saying our times are matched to
Google's, are fine. A tracked file fails on its path (the places our scripts save Google's answers) or, for a data
file, on a field only such an answer has. tools/school-trips/google-routes/README.md says how to fetch your own.
Data files are read as they are on disk, so run it after `git lfs pull`.
"""
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATHS = re.compile(r"(^|/)(a8-)?google-check/|(^|/)results-(drive|bike|walk|transit)-(dropoff|pickup)\.jsonl$|"
                   r"(^|/)(google-spot|route-spot-check|school-case-checks)\.json$")
DATA = ["*.json", "*.jsonl", "*.ndjson", "*.geojson", "*.csv", "*.tsv", "*.txt"]
# Our own rows (gMin, gStaticMin, google_drive, google_transit, "google": 12 or {...}) and the Routes API's
# (staticDuration, "duration": "123s").
FIELDS = (r'(^|[^A-Za-z0-9_])(gMin|gStaticMin|staticDuration|google_drive|google_drive_range|google_transit)"?[[:space:]]*[:,]|'
          r'"google"[[:space:]]*:[[:space:]]*[{0-9]|"duration"[[:space:]]*:[[:space:]]*"[0-9.]+s"')


def git(root, *args):
    r = subprocess.run(["git", "-C", root, *args], capture_output=True, text=True)
    if r.returncode not in ((0, 1) if args[0] == "grep" else (0,)):
        sys.exit("check-google-results: git %s: %s" % (args[0], r.stderr.strip()))
    return [f for f in r.stdout.split("\0") if f]


def find(root):
    """Tracked files that hold Google route results, as sorted 'path: why' lines."""
    bad = {f: "a place our scripts save Google's answers" for f in git(root, "ls-files", "-z") if PATHS.search(f)}
    for f in git(root, "grep", "-zlIE", FIELDS, "--", *DATA):
        bad.setdefault(f, "a field only a stored Google route answer has")
    return ["%s: %s" % kv for kv in sorted(bad.items())]


if __name__ == "__main__":
    found = find(ROOT)
    if found:
        sys.exit("check-google-results: Google's route results don't belong in this public repo:\n  " + "\n  ".join(found)
                 + "\nSee tools/school-trips/google-routes/README.md.")
    print("check-google-results: none tracked")
