"""Every project page address the site has ever published, kept for good.

A project page lives at /transportation/bike/projects/<slug>/ (at /transportation/projects/<slug>/ until 2026-09-29, which still redirects). The slug started as
a hash of the source's project id (Bryan, 2026-09-24: "is the project name slug
stable? If not, please consider using a short random hash instead"), and a
hash alone is stable only while the id is. Ids do move: an SFMTA project first
read from its page (`sfmta-page:<path>`) gains a layer id (`sfmta:<n>`) once
SFMTA maps it, and a feed row can be merged into another. So the addresses are
kept in data/project-ids.json, which is tracked and only ever grows:

  - a known id keeps its slug;
  - a new id that shares a department page with a project that has left the
    list takes that project's slug, and the old id goes in `formerIds`;
  - anything else gets a fresh hash, never one used before;
  - a slug whose project has left the list stays, with `listed: false`, and
    `redirect` naming the listed project that took over its page when there
    is one, or the row it was merged into (a feed row folded into an SFMTA
    project, `feedId`, or a feed job entered twice, `alsoIds`). The site
    builds a page for it either way, so no address breaks;
  - an address from before the hash scheme (the name slugs of 2026-09-22 to
    09-24) is an alias, `{"alias": <slug>}`, and redirects there for good.

A City program, such as Slow Streets or Quick-Build, is an entry too, with
`"type": "program"`, an id like `sfmta-program:slow-streets`, its own page and
the date that page was read. It has no project page on the site, so a project
run never lists it, retires it or hands its slug to a project. Add one with
add_program(), or

    python3 lib/project_ids.py --add-program sfmta-program:slow-streets "Slow Streets Program" https://www.sfmta.com/... 2026-12-18

`pipeline/transportation-audit.py` (check S1) fails when a slug published at
HEAD is missing from the file, or points at a different project without the
old id in `formerIds`.
"""

import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import hashlib
import json
import os
import re
import urllib.parse

ROOT = paths.ROOT
PATH = os.path.join(ROOT, "data", "project-ids.json")

# Links that are not a project's own page: the feed row is per id, and would
# tie a project to itself.
NOT_A_PAGE = ("data.sf.gov/resource/",)
# A "program" link (a department's programme page, or the Public Works paving
# map offered as the closest official source) is shared by many jobs, so it
# cannot say which one moved.
SHARED_KINDS = ("program",)


def load(path=PATH):
    try:
        return json.load(open(path, encoding="utf-8"))
    except FileNotFoundError:
        return {}


def is_program(entry):
    return entry.get("type") == "program"


def project_rows(reg):
    """The registry without its programs: the addresses the site answers for."""
    return {slug: e for slug, e in reg.items() if not is_program(e)}


def fresh_slug(pid, reg):
    digest = hashlib.sha1(pid.encode()).hexdigest()
    n = 6
    while digest[:n] in reg:
        n += 1
    return digest[:n]


def add_program(pid, name, page, checked, path=PATH):
    """Add a City program, or update its name and page; return its slug, which never changes."""
    if not re.fullmatch(r"[a-z]+-program:[a-z0-9]+(-[a-z0-9]+)*", pid):
        raise ValueError("a program id looks like sfmta-program:slow-streets, not %r" % pid)
    if not name or not page.startswith("https://") or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", checked):
        raise ValueError("a program needs a name, its own page and the date the page was read")
    reg = load(path)
    slug = next((s for s, e in reg.items() if e.get("id") == pid), None) or fresh_slug(pid, reg)
    entry = {"id": pid, "type": "program", "name": name, "pages": [page], "checked": checked}
    if reg.get(slug) != entry:
        reg[slug] = entry
        save(reg, path)
    return slug


def same_page(url):
    """A page address as compared, not as stored: one page under two spellings is one page.

    sfpublicworks.org linked its pages as /index%2Ephp/<slug> until September
    2026 and as /index.php/<slug> since (checked 2026-09-28), so a registry
    entry written before the change would otherwise share no page with the
    project that holds it now, and lose its heir and its redirect.
    """
    p = urllib.parse.urlsplit(urllib.parse.unquote(url.strip()))
    host = re.sub(r"^www\.", "", p.netloc.lower())
    return "%s%s%s" % (host, p.path.rstrip("/"), "?" + p.query if p.query else "")


def pages(project):
    return sorted({l["url"] for l in project.get("links") or ()
                   if l.get("url") and l.get("kind") not in SHARED_KINDS
                   and not any(s in l["url"] for s in NOT_A_PAGE)})


def assign(projects, path=PATH):
    """Set p["slug"] on each project dict (needs id, name, links); return the registry."""
    reg = load(path)
    by_id = {}
    for slug, e in reg.items():
        if "alias" in e:
            continue
        by_id[e["id"]] = slug
        for old in e.get("formerIds", ()):
            by_id.setdefault(old, slug)
    current = {p["id"] for p in projects}
    claimed = set()

    # Known ids first, so a new id can only take a slug nobody listed holds.
    new = []
    for p in sorted(projects, key=lambda p: p["id"]):
        slug = by_id.get(p["id"])
        if slug and slug not in claimed:
            p["slug"] = slug
            claimed.add(slug)
            if reg[slug]["id"] != p["id"]:
                reg[slug]["formerIds"] = sorted(set(reg[slug].get("formerIds", [])) | {reg[slug]["id"]})
                reg[slug]["id"] = p["id"]
        else:
            new.append(p)
    for p in new:
        mine = {same_page(u) for u in pages(p)}
        heir = None
        for slug, e in sorted(reg.items()):
            if slug in claimed or "alias" in e or is_program(e) or e["id"] in current:
                continue
            if mine & {same_page(u) for u in e.get("pages", ())}:
                heir = slug
                break
        if heir:
            e = reg[heir]
            e["formerIds"] = sorted(set(e.get("formerIds", [])) | {e["id"]})
            e["id"] = p["id"]
            p["slug"] = heir
        else:
            p["slug"] = fresh_slug(p["id"], reg)
            reg[p["slug"]] = {"id": p["id"]}
        claimed.add(p["slug"])

    listed_pages = {}
    merged = {}
    for p in projects:
        # A feed row merged into an SFMTA project carries its id as feedId.
        if p.get("feedId"):
            merged["dotmaps:%s" % p["feedId"]] = p["slug"]
        # A feed job entered twice keeps one row; the other's ids are alsoIds.
        for other in p.get("alsoIds") or ():
            merged[other] = p["slug"]
        e = reg[p["slug"]]
        e.update({"name": p["name"], "pages": pages(p), "listed": True})
        e.pop("redirect", None)
        for u in e["pages"]:
            listed_pages.setdefault(same_page(u), p["slug"])
    for slug, e in reg.items():
        if slug in claimed or "alias" in e or is_program(e):
            continue
        e["listed"] = False
        heirs = sorted({listed_pages[same_page(u)] for u in e.get("pages", ()) if same_page(u) in listed_pages})
        if e["id"] in merged:
            heirs = [merged[e["id"]]]
        if heirs:
            e["redirect"] = heirs[0]
        else:
            e.pop("redirect", None)
    return reg


def save(reg, path=PATH):
    from lib import stable
    stable.write_json(path, {k: reg[k] for k in sorted(reg)}, indent=1, ensure_ascii=False)


if __name__ == "__main__":
    if len(sys.argv) != 6 or sys.argv[1] != "--add-program":
        sys.exit("usage: project_ids.py --add-program <id> <name> <page> <date read>")
    print(add_program(*sys.argv[2:]))
