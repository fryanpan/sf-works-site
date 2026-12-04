#!/usr/bin/env python3
"""Fail when a file of 1 MB or more is not stored in Git LFS (ADR 0002, "Big data files go in Git LFS").

    python3 pipeline/check-large-files.py            # check every tracked file, and untracked ones git doesn't ignore
    python3 pipeline/check-large-files.py --write    # add a line to .gitattributes for each big file it lacks
    python3 pipeline/check-large-files.py --write --only 'data/muni-ewt/daily/hourly-*.csv'   # those files only

1 MB here is 1,048,576 bytes. A file is covered when `git check-attr filter` reports `lfs` for it, which reads
.gitattributes and needs no git-lfs install. Each big file is named on its own line in .gitattributes, so a new
big file fails until someone adds it there on purpose (--write does that). Exits 1 on any uncovered file.
--only GLOB (repeatable, fnmatch on the repo path) limits both the writing and the verdict to the matching files: a
pipeline step that makes a new big file each month (tools/muni/muni-ewt/vm_local.sh, the newest month's
data/muni-ewt/daily/hourly-<month>.csv) names its own file with it, still one line per file, and never adds a line
for a big file some other change left uncovered.
"""
import fnmatch
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIMIT = 1 << 20
ATTRS = os.path.join(ROOT, ".gitattributes")
LINE = "%s filter=lfs diff=lfs merge=lfs -text\n"


def git(*args, stdin=None):
    return subprocess.run(["git", *args], cwd=ROOT, input=stdin, capture_output=True, text=True, check=True).stdout


def big_files():
    names = git("ls-files", "-z", "--cached", "--others", "--exclude-standard").split("\0")
    out = []
    for n in sorted(set(filter(None, names))):
        p = os.path.join(ROOT, n)
        if os.path.isfile(p) and not os.path.islink(p) and os.path.getsize(p) >= LIMIT:
            out.append(n)
    return out


def uncovered(files):
    if not files:
        return []
    res = git("check-attr", "-z", "--stdin", "filter", stdin="\0".join(files) + "\0").split("\0")
    triples = [res[i:i + 3] for i in range(0, len(res) - 2, 3)]
    return [path for path, _attr, value in triples if value != "lfs"]


def only_patterns(argv):
    """The --only globs in argv, or None when there are none."""
    pats = []
    for i, a in enumerate(argv):
        if a == "--only":
            if i + 1 >= len(argv) or argv[i + 1].startswith("--"):
                sys.exit("check-large-files: --only needs a glob")
            pats.append(argv[i + 1])
        elif a.startswith("--only="):
            pats.append(a[len("--only="):])
    return pats or None


def main():
    big = big_files()
    pats = only_patterns(sys.argv)
    if pats:
        big = [n for n in big if any(fnmatch.fnmatchcase(n, p) for p in pats)]
    bad = uncovered(big)
    if "--write" in sys.argv and bad:
        if os.path.getsize(ATTRS) and not open(ATTRS, "rb").read().endswith(b"\n"):
            with open(ATTRS, "a") as fh:
                fh.write("\n")  # a new line glued onto the last rule would break both
        with open(ATTRS, "a") as fh:
            for n in bad:
                fh.write(LINE % n.replace(" ", "[[:space:]]"))
        print("check-large-files: added %d file(s) to .gitattributes" % len(bad))
        bad = uncovered(big)
    if bad:
        print("check-large-files: %d file(s) of 1 MB or more are not in Git LFS:" % len(bad))
        for n in bad:
            print("  %s (%.1f MB)" % (n, os.path.getsize(os.path.join(ROOT, n)) / LIMIT))
        print("Add each to .gitattributes (python3 pipeline/check-large-files.py --write), or make it smaller.")
        sys.exit(1)
    print("check-large-files: %d file(s) of 1 MB or more, all in Git LFS" % len(big))


if __name__ == "__main__":
    main()
