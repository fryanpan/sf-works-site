"""Every fix slug the Stacking Fixes explorer has ever published, kept for good.

A fix's slug is its address in the explorer: `#fix=<slug>` opens its knowledge base entry, and a shared stack is a
list of slugs (`st=<slug>,<slug>,...`). Bryan, 2026-12-04: "have each tool maintain a unique human readable slug that
links to its knowledge base". So the slugs are kept in data/fix-slugs.json, which is tracked and only ever grows:

  - a fix keeps the slug it was first given, its id when the slug was made (ids are already readable, such as
    `no-turn-on-red`);
  - a fix whose id changes, recorded in fix-map.json's aliases (old id -> new id), gets its new id as a slug, and its
    old slug becomes {"alias": <new slug>}, a redirect;
  - an old id in those aliases that never had a slug of its own is added as an alias too, so an old link to it opens
    the fix that took it over;
  - a fix that leaves the list with no successor keeps its slug, marked "listed": false; the explorer opens its
    menu with a note instead of a broken page.

`python3 lib/fix_slugs.py --check --base <git ref>` fails when a slug in the base commit's registry is missing,
when an alias leads nowhere, when a fix in fix-map.json has no live slug, or when a slug is not lower-case words
joined by hyphens. CI runs it against the pull request's base branch.
"""

import argparse
import json
import os
import pathlib
import re
import subprocess
import sys

sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402

ROOT = paths.ROOT
PATH = os.path.join(ROOT, "data", "fix-slugs.json")
FIX_MAP = os.path.join(ROOT, "out", "crash-augment", "profiles", "fix-map.json")
REL = "data/fix-slugs.json"
SLUG = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")


def load(path=PATH):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return {}


def resolve(reg, slug, seen=None):
    """The slug an alias chain ends on (a fix's own slug), or None when it leads nowhere or loops."""
    seen = seen or set()
    while slug in reg and "alias" in reg[slug]:
        if slug in seen:
            return None
        seen.add(slug)
        slug = reg[slug]["alias"]
    return slug if slug in reg else None


def assign(fixes, aliases=None, path=PATH):
    """The registry after placing each fix (dicts with id and name); sets f["slug"] on each and returns the registry."""
    reg = load(path)
    aliases = aliases or {}
    current = {f["id"] for f in fixes}
    by_fix = {e["fix"]: s for s, e in reg.items() if "fix" in e and "alias" not in e}

    def fresh(fid):
        base = fid.lower()
        base = re.sub(r"[^a-z0-9]+", "-", base).strip("-") or "fix"
        slug, n = base, 2
        while slug in reg:
            slug, n = "%s-%d" % (base, n), n + 1
        return slug

    for f in sorted(fixes, key=lambda f: f["id"]):
        slug = by_fix.get(f["id"])
        if slug is None:
            slug = fresh(f["id"])
            reg[slug] = {"fix": f["id"]}
            by_fix[f["id"]] = slug
        reg[slug].update({"name": f["name"], "listed": True})
        f["slug"] = slug
    # a fix that left the list: a redirect to its successor where fix-map.json names one, else kept unlisted
    for slug, e in sorted(reg.items()):
        if "fix" not in e or e["fix"] in current:
            continue
        heir = aliases.get(e["fix"])
        if heir in current:
            reg[slug] = {"alias": by_fix[heir], "fix": e["fix"]}
        else:
            e["listed"] = False
    for old, new in sorted(aliases.items()):
        if new in current and old not in current:
            s = re.sub(r"[^a-z0-9]+", "-", old.lower()).strip("-")
            if s and s not in reg:
                reg[s] = {"alias": by_fix[new], "fix": old}
    return reg


def save(reg, path=PATH):
    from lib import stable
    stable.write_json(path, {k: reg[k] for k in sorted(reg)}, indent=1, ensure_ascii=False)


def problems(reg, base=None, fix_ids=None):
    """What --check fails on, as sentences; empty when the registry is sound."""
    out = []
    for slug in sorted(set(base or ()) - set(reg)):
        out.append("slug %s was published and is gone; a slug may only become an alias, never disappear" % slug)
    for slug, e in sorted(reg.items()):
        if not SLUG.match(slug):
            out.append("slug %r is not lower-case words joined by hyphens" % slug)
        if "alias" in e and resolve(reg, slug) is None:
            out.append("alias %s -> %s leads to no fix" % (slug, e["alias"]))
        if "alias" not in e and "fix" not in e:
            out.append("slug %s names no fix" % slug)
    if fix_ids is not None:
        live = {}
        for slug, e in reg.items():
            if "alias" not in e and e.get("listed"):
                live.setdefault(e["fix"], []).append(slug)
        for fid in sorted(fix_ids):
            if len(live.get(fid, ())) != 1:
                out.append("fix %s has %d live slugs, not 1" % (fid, len(live.get(fid, ()))))
        for fid in sorted(set(live) - set(fix_ids)):
            out.append("slug %s is listed but fix %s is not in fix-map.json" % (live[fid][0], fid))
    return out


def base_registry(ref):
    try:
        text = subprocess.run(["git", "show", "%s:%s" % (ref, REL)], cwd=ROOT, check=True, capture_output=True, text=True).stdout
    except subprocess.CalledProcessError:
        return {}  # the base has no registry yet
    return json.loads(text)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--check", action="store_true", help="fail on a lost slug, a broken alias or a fix without a slug")
    ap.add_argument("--base", help="git ref whose registry every slug must still be in (e.g. origin/main)")
    a = ap.parse_args()
    if not a.check:
        ap.error("nothing to do: pass --check")
    reg = load()
    fix_ids = None
    try:
        with open(FIX_MAP, encoding="utf-8") as f:
            fix_ids = [x["id"] for x in json.load(f)["fixes"]]
    except (FileNotFoundError, ValueError):
        print("fix-slugs: fix-map.json not readable here (an LFS pointer?); checking the registry alone", file=sys.stderr)
    bad = problems(reg, base_registry(a.base) if a.base else None, fix_ids)
    for b in bad:
        print("fix-slugs: " + b, file=sys.stderr)
    if bad:
        return 1
    print("fix-slugs: %d slugs, %d live, every one kept%s" % (len(reg), sum(1 for e in reg.values() if "alias" not in e and e.get("listed")),
                                                            " since %s" % a.base if a.base else ""), file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
