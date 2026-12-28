"""R5's network, built from exactly the street and timetable files it's given, with a record of each file it read.

r5py links every input into one cache folder by file name and keeps a link that's already there (r5py 1.1.7,
util/working_copy.py). So a new sf.osm.pbf or bart.zip in another folder, under the same name, was ignored: the convenience map's
2026-12-20 build was handed that day's street file and routed on one from 2026-12-03, and nothing said so.

network(osm, gtfs) gives each set of inputs its own cache folder, named by the files' contents, and copies the files into
it, so a file that changes later can't change a folder already in use. It builds the network under a lock, since workers
that start at once on an empty folder write the same files and break them. Then it hashes the files r5py opened and
raises when one differs from the file it was given.

A build keeps both sides in its params: "inputs", the hashes of the files it was given (labels()), and "inputs_read",
those of the files R5 opened (READ); record() is both. problems(params) is the check that they agree, along with the
timetable hashes the params already name. The outputs routed before any record was kept are listed by their contents in
r5_unrecorded.json, so an old file is told from a new one: unrecorded() is what a check asks, and a rerun that keeps no
record fails it.
"""
import fcntl
import hashlib
import json
import os
import pathlib
import shutil
import sys
import time

VERSION = b"r5-inputs-1"   # in the key of every cache of R5's answers (convenience-map.py matrix_key(), itin_key())
READ = None                # {file name: hash} of the files this process's network() read
ROOT = "SFW_R5_CACHE"      # the folder that holds the cache folders; default ~/.cache/sf-works-r5
KEEP_DAYS = 14             # a cache folder nothing has used for this long is deleted (r5py's own rule for its cache)
CHUNK = 1 << 20


def sha(path):
    """The first 16 characters of a file's sha256, as gtfs_sha256 and rail_params() write them."""
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while b := f.read(CHUNK):
            h.update(b)
    return h.hexdigest()[:16]


def _files(osm, gtfs):
    fs = [pathlib.Path(p) for p in [osm] + (list(gtfs) if isinstance(gtfs, (list, tuple)) else [gtfs])]
    if len({f.name for f in fs}) != len(fs):
        raise ValueError("two inputs share a file name, and r5py keeps one file per name: %s" % ", ".join(map(str, fs)))
    return fs


def labels(osm, gtfs):
    """{file name: hash} of the files a build is given."""
    return {f.name: sha(f) for f in _files(osm, gtfs)}


def root():
    return pathlib.Path(os.environ.get(ROOT) or "~/.cache/sf-works-r5").expanduser()


def folder(want):
    """The cache folder for these inputs, {file name: hash}."""
    return root() / hashlib.sha256(json.dumps(sorted(want.items())).encode()).hexdigest()[:16]


def _prune(keep):
    for d in root().iterdir():
        used = d / "used"
        if d != keep and used.exists() and time.time() - used.stat().st_mtime > KEEP_DAYS * 86400:
            shutil.rmtree(d, ignore_errors=True)


def _place(src, dst):
    part = dst.with_name(dst.name + ".part")
    shutil.copyfile(src, part)
    os.replace(part, dst)


def network(osm, gtfs):
    """r5py.TransportNetwork on exactly these files, whose hashes it leaves in READ."""
    global READ
    import r5py
    from r5py.util import Config
    files, want = _files(osm, gtfs), labels(osm, gtfs)
    d = folder(want)
    cache = d / "r5py"
    cache.mkdir(parents=True, exist_ok=True)
    config = Config()   # one object for all of r5py; CACHE_DIR is a cached property, so its value is set in its place
    before = config.__dict__.get("CACHE_DIR")
    with open(d / "lock", "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        (d / "used").touch()
        _prune(d)
        for f in files:
            if not (cache / f.name).is_file() or sha(cache / f.name) != want[f.name]:
                _place(f, cache / f.name)
        config.__dict__["CACHE_DIR"] = cache
        try:
            if pathlib.Path(r5py.util.WorkingCopy(files[0])) != cache / files[0].name:
                raise RuntimeError("r5py doesn't read its inputs from the folder it was given, %s" % cache)
            net = r5py.TransportNetwork(str(files[0]), [str(f) for f in files[1:]])
        finally:
            config.__dict__.pop("CACHE_DIR")
            if before is not None:
                config.__dict__["CACHE_DIR"] = before
    got = {f.name: sha(cache / f.name) for f in files}
    if got != want:
        raise RuntimeError("R5 read other files than it was given: %s" % differ(want, got))
    READ = got
    return net


def record(osm, gtfs, cut_from=None):
    """What an output's params keep of this process's network(): the files it was given and the files R5 opened, and for
    a timetable cut from a longer one, {its file name: the hash of the one it was cut from}."""
    return {"inputs": labels(osm, gtfs), "inputs_read": READ, **({"cut_from": cut_from} if cut_from else {})}


def unrecorded(path):
    """Whether the file at path is, byte for byte, one routed before records were kept (r5_unrecorded.json)."""
    return sha(path) in set(json.loads(pathlib.Path(__file__).with_name("r5_unrecorded.json").read_text()).values())


def file_problems(path, p):
    """problems() of the output at path, whose params are p, but for a file listed in r5_unrecorded.json."""
    return [] if not p.get("inputs") and unrecorded(path) else problems(p, pathlib.Path(path).name)


def differ(want, got):
    return "; ".join("%s is labelled %s, read %s" % (n, want.get(n), got.get(n))
                     for n in sorted(set(want) | set(got)) if want.get(n) != got.get(n))


def problems(p, where="the build"):
    """What's wrong with a build's record of its inputs, as a list: no record, a file read that isn't the file it's
    labelled with, or a timetable hash in the same params that no file read has."""
    want, got = p.get("inputs"), p.get("inputs_read")
    if not want or not got:
        return ["%s has no record of the files R5 read" % where]
    bad = ["%s: %s" % (where, differ(want, got))] if want != got else []
    named = {"Muni's timetable": p.get("gtfs_sha256")}
    named.update({n: f.get("sha256") for n, f in ((p.get("rail") or {}).get("feeds") or {}).items()})
    read = set(got.values()) | {h for f, h in (p.get("cut_from") or {}).items() if f in got}
    return bad + ["%s: %s is labelled %s, which R5 didn't read" % (where, n, h)
                  for n, h in named.items() if h and h not in read]


if __name__ == "__main__":      # python3 lib/r5_inputs.py map.json ...: check each file's params
    bad = []
    for f in sys.argv[1:]:
        p = json.load(open(f))["params"]
        bad += problems(p.get("transit") or p, f)
    print("\n".join(bad) or "%d file(s): R5 read the files they are labelled with" % len(sys.argv[1:]))
    sys.exit(1 if bad else 0)
