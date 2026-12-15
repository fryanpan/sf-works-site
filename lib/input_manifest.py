"""Downloads that are too big to track, pinned by a tracked manifest: each file's URL, the day it was read, its size
and its SHA-256, so a fresh clone can fetch the same bytes and prove they are the same.

    from lib import input_manifest as IM
    m = IM.Manifest(path, "mtc-tm16-2023")              # one section of a manifest file
    m.fetch_file("tazData.csv", url, dest_dir)           # download if missing, then check against the manifest
    m.check_files(dest_dir)                              # offline: every listed file present and unchanged
    m.fetch_rows("links.json", url_pages, dest_dir)      # a paged JSON API, pinned by its rows' hash

A file the manifest lists is downloaded to a .part file first and only replaces the local copy when its hash is the
one the manifest records. A different hash means the source changed: the old copy stays, and the run stops unless the
caller passes accept=True, which records the new hash and date. A file the manifest doesn't list yet is recorded on
its first download. The manifest is rewritten only when an entry changes, so a rerun with the same bytes leaves git
clean.
"""

import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402,F401
import datetime as dt
import hashlib
import json
import os
import urllib.request

UA = {"User-Agent": "sf-works-site input fetch (https://github.com/fryanpan/sf-works-site)"}


class Mismatch(Exception):
    """A file or table whose hash isn't the one the manifest records."""


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def sha256_rows(rows):
    """The hash of a JSON table's rows, whatever spacing or row order the file was written with: each row as JSON with
    sorted keys and no spaces, the rows sorted, one per line. (SF-CHAMP's API has served the same weekday rows in two
    orders.)"""
    lines = sorted(json.dumps(r, sort_keys=True, separators=(",", ":")) for r in rows)
    return hashlib.sha256("\n".join(lines).encode()).hexdigest()


def download(url, dest, timeout=600):
    """Stream url to dest (a .part beside it is renamed only when the read completes). Returns (bytes, sha256)."""
    dest = pathlib.Path(dest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_name(dest.name + ".part")
    h, n = hashlib.sha256(), 0
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r, open(part, "wb") as f:
        for b in iter(lambda: r.read(1 << 20), b""):
            f.write(b)
            h.update(b)
            n += len(b)
    return part, n, h.hexdigest()


class Manifest:
    def __init__(self, path, source, about=None):
        self.path, self.source = pathlib.Path(path), source
        self.doc = json.loads(self.path.read_text()) if self.path.exists() else {
            "note": "Inputs too big to track, pinned by URL, read date, size and SHA-256. Written by lib/input_manifest.py.",
            "sources": {}}
        sec = self.doc["sources"].setdefault(source, {"files": []})
        if about:
            sec["about"] = about
        self.sec = sec

    def entry(self, name):
        return next((e for e in self.sec["files"] if e["path"] == name), None)

    def _put(self, new):
        old = self.entry(new["path"])
        if old == new:
            return False
        self.sec["files"] = sorted([e for e in self.sec["files"] if e["path"] != new["path"]] + [new], key=lambda e: e["path"])
        return True

    def save(self):
        text = json.dumps(self.doc, indent=1, sort_keys=True) + "\n"
        if not self.path.exists() or self.path.read_text() != text:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.path.write_text(text)

    def fetch_file(self, name, url, dest_dir, refresh=False, accept=False, today=None):
        """Make dest_dir/name the file the manifest pins, downloading it if it is missing (or refresh). Returns a
        short status: "kept", "fetched", "recorded" or "changed (accepted)". Raises Mismatch when the bytes differ
        from the manifest's and accept is False; the local copy is then left as it was."""
        dest, e = pathlib.Path(dest_dir) / name, self.entry(name)
        if dest.exists() and not refresh:
            sha = sha256_file(dest)
            if e and e["sha256"] != sha:
                raise Mismatch("%s: local copy's SHA-256 %s isn't the manifest's %s" % (dest, sha, e["sha256"]))
            if e:
                return "kept"
            self._put({"path": name, "url": url, "bytes": dest.stat().st_size, "sha256": sha,
                       "fetched_on": today or dt.date.today().isoformat()})
            self.save()
            return "recorded"
        part, n, sha = download(url, dest)
        if e and e["sha256"] != sha and not accept:
            part.unlink()
            raise Mismatch("%s: %s now serves SHA-256 %s (%d bytes), the manifest pins %s (%d bytes); the old copy "
                           "stays. Pass --accept to take the new one." % (name, url, sha, n, e["sha256"], e["bytes"]))
        os.replace(part, dest)
        if e and e["sha256"] == sha:
            return "fetched"
        self._put({"path": name, "url": url, "bytes": n, "sha256": sha, "fetched_on": today or dt.date.today().isoformat()})
        self.save()
        return "changed (accepted)" if e else "recorded"

    def fetch_rows(self, name, url, read_rows, dest_dir, refresh=False, accept=False, today=None):
        """The same for a JSON table: read_rows() returns its rows; the file holds json.dumps(rows) and the manifest
        pins the rows' hash (sha256_rows) and count."""
        dest, e = pathlib.Path(dest_dir) / name, self.entry(name)
        if dest.exists() and not refresh:
            rows = json.loads(dest.read_text())
            sha = sha256_rows(rows)
            if e and e["sha256_rows"] != sha:
                raise Mismatch("%s: local rows' SHA-256 %s isn't the manifest's %s" % (dest, sha, e["sha256_rows"]))
            if e:
                return "kept"
            status = "recorded"
        else:
            rows = read_rows()
            sha = sha256_rows(rows)
            if e and e["sha256_rows"] != sha and not accept:
                raise Mismatch("%s: %s now gives %d rows with SHA-256 %s, the manifest pins %d rows with %s; the old "
                               "copy stays. Pass --accept to take the new one." % (name, url, len(rows), sha, e["rows"], e["sha256_rows"]))
            dest.parent.mkdir(parents=True, exist_ok=True)
            part = dest.with_name(dest.name + ".part")
            part.write_text(json.dumps(rows))
            os.replace(part, dest)
            if e and e["sha256_rows"] == sha:
                return "fetched"
            status = "changed (accepted)" if e else "recorded"
        self._put({"path": name, "url": url, "rows": len(rows), "sha256_rows": sha,
                   "fetched_on": today or dt.date.today().isoformat()})
        self.save()
        return status

    def check_files(self, dest_dir, only=None):
        """Offline: every file this section lists (or only the one named) is in dest_dir with the pinned hash.
        Returns a list of problems."""
        bad = []
        for e in self.sec["files"]:
            if only is not None and e["path"] != only:
                continue
            p = pathlib.Path(dest_dir) / e["path"]
            if not p.exists():
                bad.append("%s is missing (fetch it from %s)" % (p, e["url"]))
            elif "sha256" in e and sha256_file(p) != e["sha256"]:
                bad.append("%s differs from the manifest's SHA-256" % p)
            elif "sha256_rows" in e and sha256_rows(json.loads(p.read_text())) != e["sha256_rows"]:
                bad.append("%s's rows differ from the manifest's SHA-256" % p)
        return bad
