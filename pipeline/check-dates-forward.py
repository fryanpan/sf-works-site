#!/usr/bin/env python3
"""Fail when a change moves a published page's "Data updated" date backwards against the branch it merges into.

    python3 pipeline/check-dates-forward.py --base origin/main

The scheduled refresh ships each day's data to main. A change built on an older copy of the same files, such as a
release from a staging branch, can carry the older data back onto main and undo the day's refresh with no check
failing: on 2026-12-15 a release put the Muni crowding map's and the crowded-commutes figures' readings back from
2026-12-15 to 2026-12-07 an hour after the refresh had shipped them. So for every file whose date
pipeline/refresh-freshness.py checks (PUBLISHED), this reads the date at --base and in the working tree, and exits 1
naming each file whose date went back. A file new or missing on either side is skipped. Git LFS pointers are read
through `git lfs smudge`.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import json
import os
import subprocess

F = paths.load("refresh-freshness.py")
LFS = b"version https://git-lfs.github.com/spec/"


def at_base(base, rel):
    """The file's bytes at base, through Git LFS where it is a pointer, or None when base has no such file."""
    p = subprocess.run(["git", "-C", paths.ROOT, "show", "%s:%s" % (base, rel)], capture_output=True)
    if p.returncode:
        return None
    if p.stdout.startswith(LFS):
        p = subprocess.run(["git", "-C", paths.ROOT, "lfs", "smudge", rel], input=p.stdout, capture_output=True)
        if p.returncode or p.stdout.startswith(LFS):
            return None
    return p.stdout


def went_back(rows, base, root=None, read_base=at_base):
    """[(file, base date, new date)] for each row whose date is older now than at base."""
    root = root or paths.ROOT
    out = []
    for rel, _days, read_of, *_ in rows:
        if rel.endswith("/"):   # a folder of monthly files: each month's own file only ever moves forward on its own
            continue
        try:
            now = read_of(json.load(open(os.path.join(root, rel))))
        except (OSError, ValueError, KeyError, TypeError):
            continue
        blob = read_base(base, rel)
        if blob is None:
            continue
        try:
            was = read_of(json.loads(blob))
        except (ValueError, KeyError, TypeError):
            continue
        if was and now and str(now)[:10] < str(was)[:10]:
            out.append((rel, str(was)[:10], str(now)[:10]))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--base", required=True, help="the branch this change merges into, such as origin/main")
    a = ap.parse_args()
    bad = went_back(F.PUBLISHED, a.base)
    if not bad:
        print("dates forward: no published page's data date goes back against %s" % a.base)
        return 0
    print("dates FAILED: %d published file(s) carry older data than %s:" % (len(bad), a.base))
    for rel, was, now in bad:
        print("  %-45s %s on %s, %s here" % (rel, was, a.base, now))
    print("Take %s's copy of these files (git checkout %s -- <file>) unless the older data is meant." % (a.base, a.base))
    return 1


if __name__ == "__main__":
    sys.exit(main())
