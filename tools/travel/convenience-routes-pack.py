#!/usr/bin/env python3
"""Packs the convenience map's per-block route files (convenience-map.py write_routes()) for the public site: each block's file made compact and lossless, with the places its routes end at, in one archive published as a GitHub release asset, and site/data/convenience-map/routes.json pointing at it.

Bryan, 2026-12-05: "Tap to route us important. Please find a way to handle routes so they're available without
having to ever download 400MB of data. Every page on site must work quickly on mobile and every interaction needs to
feel smooth. Always. Site rules."

The route files are too large for the repository (about 700 MB raw for 5,133 blocks), but a tap only ever needs one
block's file. So the files live outside git, in a release asset, and the site build unpacks them into dist/ beside
the page (site/scripts/convenience-routes.mjs); a tap fetches its block's file and nothing else.

THE FORMAT  Every number array of six or more values that are all multiples of 0.00001 (a route line, a Muni leg,
  each [type, lon, lat, lon, lat, ...] list) becomes a string: "~" and then the values in Google's encoded polyline
  form at 5 decimals, each value as the difference from the one two places before it (so longitudes difference
  against longitudes and latitudes against latitudes). It is exact: the pack decodes every file and stops unless it
  equals the original. "_p" holds the places the block's routes end at, by trip type ([point index, lon, lat, name]),
  so a tap needs no separate places.json. "f": 1 marks the format; the page reads files with and without it
  (tools/travel/convenience-map.html, unpack()).

    python3 tools/travel/convenience-routes-pack.py --routes <write_routes' routes/ folder>
        # packs into scratch/convenience-routes/ and prints the sizes; changes nothing tracked
    python3 tools/travel/convenience-routes-pack.py --routes <folder> --publish
        # also uploads the archive as release convenience-routes-<stamp> and writes site/data/convenience-map/routes.json
    python3 tools/travel/convenience-routes-pack.py --routes <folder> --pointer
        # writes routes.json and uploads nothing: the archive must be uploaded before the site is next published

Checks (a failure exits 1 and writes nothing tracked): the route files are of the same run as the page's data.json (the
run stamp, lib/convenience_run.py); one file per block in the site page's data.json, in its
order; every file decodes back to the original; no block file over MAX_GZ bytes gzipped (the per-tap budget in
the sf-works repo's docs/product/tool-ux-guidelines.md). Idempotent: the same route files give the same archive,
byte for byte (sorted names, zero times), and the same stamp, so a rerun publishes nothing and changes no file.
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
from lib.convenience_run import run_stamp  # noqa: E402
import argparse
import gzip
import hashlib
import io
import json
import os
import subprocess
import tarfile

ROOT = pathlib.Path(paths.ROOT)
SITE_DATA = ROOT / "site" / "data" / "convenience-map"
POINTER = SITE_DATA / "routes.json"
SCR = pathlib.Path(os.environ.get("SF_WORKS_SCRATCH") or ROOT / "scratch") / "convenience-routes"
REPO = "fryanpan/sf-works-site"
MAX_GZ = 50 * 1024   # a tap's fetch, compressed: the per-tap budget
MARK = "~"


def _enc_num(v, out):
    v = ~(v << 1) if v < 0 else (v << 1)
    while v >= 0x20:
        out.append(chr((0x20 | (v & 0x1f)) + 63))
        v >>= 5
    out.append(chr(v + 63))


def _quantized(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool) and abs(round(x * 1e5)) < 2 ** 31 and round(x * 1e5) / 1e5 == x


def encode_list(a):
    q = [round(x * 1e5) for x in a]
    out = [MARK]
    for i, v in enumerate(q):
        _enc_num(v - (q[i - 2] if i >= 2 else 0), out)
    return "".join(out)


def decode_str(s):
    vals, i, n = [], 1, len(s)
    while i < n:
        res, shift = 0, 0
        while True:
            b = ord(s[i]) - 63
            i += 1
            res |= (b & 0x1f) << shift
            shift += 5
            if b < 0x20:
                break
        d = ~(res >> 1) if res & 1 else res >> 1
        vals.append(d + (vals[-2] if len(vals) >= 2 else 0))
    return [v / 1e5 for v in vals]


def pack(o):
    if isinstance(o, list):
        if len(o) >= 6 and any(isinstance(x, float) for x in o) and all(_quantized(x) for x in o):
            return encode_list(o)
        return [pack(x) for x in o]
    if isinstance(o, dict):
        return {k: pack(v) for k, v in o.items()}
    if isinstance(o, str) and o.startswith(MARK):
        sys.exit("CHECK FAILED: a string in the route files starts with %r, the format's marker: %r" % (MARK, o[:40]))
    return o


def unpack(o):
    if isinstance(o, list):
        return [unpack(x) for x in o]
    if isinstance(o, dict):
        return {k: unpack(v) for k, v in o.items()}
    if isinstance(o, str) and o.startswith(MARK):
        return decode_str(o)
    return o


def place_refs(o, acc):
    """every place index ("d") a trip type's routes end at"""
    if isinstance(o, dict):
        for k, v in o.items():
            if k == "d" and isinstance(v, int) and not isinstance(v, bool):
                acc.add(v)
            else:
                place_refs(v, acc)
    elif isinstance(o, list):
        for x in o:
            place_refs(x, acc)


def geoid_hash(geoid):
    return hashlib.sha256(json.dumps(geoid, separators=(",", ":")).encode()).hexdigest()[:16]


def build(routes, page_data):
    page = json.loads(page_data.read_text())
    geoid, run = page["geoid"], run_stamp(page)
    ver = json.loads((routes / "version.json").read_text())
    v = ver["v"]
    if ver.get("run") != run:
        sys.exit("CHECK FAILED: the route files are of run %s and the page's data.json of run %s: re-export them from "
                 "the page's run (convenience-map.py --html)" % (ver.get("run"), run))
    places = json.loads((routes / "places.json").read_text())
    pl = {k: {r[0]: r for r in rows} for k, rows in places.items()}
    n = len(geoid)
    have = sorted(int(p.stem) for p in routes.glob("*.json") if p.stem.isdigit())
    if have != list(range(n)):
        sys.exit("CHECK FAILED: %s holds %d block files, the page lists %d blocks" % (routes, len(have), n))
    files, raw_total, gz = {}, 0, []
    for i in range(n):
        raw = (routes / ("%d.json" % i)).read_bytes()
        rec = json.loads(raw)
        out = pack(rec)
        refs = {}
        for k, r in rec.items():
            if k in pl:
                acc = set()
                place_refs(r, acc)
                rows = [pl[k][j] for j in sorted(acc) if j in pl[k]]
                if rows:
                    refs[k] = rows
        out["_p"] = refs
        out["f"] = 1
        if unpack({k: x for k, x in out.items() if k not in ("_p", "f")}) != rec:
            sys.exit("CHECK FAILED: block %d does not decode back to its route file" % i)
        txt = json.dumps(out, separators=(",", ":"), sort_keys=True, ensure_ascii=False).encode()
        g = len(gzip.compress(txt, 6))
        if g > MAX_GZ:
            sys.exit("CHECK FAILED: block %d is %d bytes gzipped, over the %d-byte per-tap budget" % (i, g, MAX_GZ))
        files["routes/%d.json" % i] = txt
        raw_total += len(raw)
        gz.append(g)
    files["routes/version.json"] = json.dumps({"v": v}).encode()
    gz.sort()
    stats = {"blocks": n, "raw_mb": round(raw_total / 1e6, 1), "packed_mb": round(sum(len(b) for b in files.values()) / 1e6, 1),
             "gz_median_kb": round(gz[n // 2] / 1024, 1), "gz_p95_kb": round(gz[int(n * 0.95)] / 1024, 1),
             "gz_max_kb": round(gz[-1] / 1024, 1)}
    return v, geoid_hash(geoid), run, files, stats


def archive(files):
    """the files as a .tar.gz with sorted names and zero times, so the same files give the same bytes"""
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode="wb", mtime=0, compresslevel=9) as gzf:
        with tarfile.open(fileobj=gzf, mode="w", format=tarfile.USTAR_FORMAT) as tf:
            for name in sorted(files):
                ti = tarfile.TarInfo(name)
                ti.size, ti.mtime, ti.mode = len(files[name]), 0, 0o644
                tf.addfile(ti, io.BytesIO(files[name]))
    return buf.getvalue()


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--routes", required=True, type=pathlib.Path, help="write_routes()' routes/ folder")
    ap.add_argument("--page-data", type=pathlib.Path, default=SITE_DATA / "data.json", help="the site page's data.json")
    ap.add_argument("--publish", action="store_true", help="upload the archive as a release and write routes.json")
    ap.add_argument("--pointer", action="store_true", help="write routes.json without uploading the archive")
    a = ap.parse_args()
    v, gh, run, files, stats = build(a.routes, a.page_data)
    blob = archive(files)
    sha = hashlib.sha256(blob).hexdigest()
    name = "convenience-routes-%s.tar.gz" % v
    SCR.mkdir(parents=True, exist_ok=True)
    (SCR / name).write_bytes(blob)
    stats["archive_mb"] = round(len(blob) / 1e6, 1)
    print(json.dumps(dict(stats, v=v, archive=str(SCR / name)), indent=1))
    if not (a.publish or a.pointer):
        return
    tag = "convenience-routes-" + v
    url = "https://github.com/%s/releases/download/%s/%s" % (REPO, tag, name)
    if not a.publish:
        print("not uploaded: the site can't be published until release %s holds the archive" % tag)
    elif subprocess.run(["gh", "release", "view", tag, "-R", REPO], capture_output=True).returncode != 0:
        subprocess.run(["gh", "release", "create", tag, str(SCR / name), "-R", REPO, "--latest=false",
                        "--title", "Convenience map routes " + v,
                        "--notes", "The convenience map's per-block route files, build %s. Written by "
                        "tools/travel/convenience-routes-pack.py; the site build unpacks them "
                        "(site/scripts/convenience-routes.mjs)." % v], check=True)
    else:
        print("release %s already exists: not uploaded again" % tag)
    pointer = {"v": v, "url": url, "sha256": sha, "bytes": len(blob), "geoid": gh, "run": run, "blocks": stats["blocks"]}
    txt = json.dumps(pointer, indent=1, sort_keys=True) + "\n"
    if not POINTER.exists() or POINTER.read_text() != txt:
        POINTER.write_text(txt)
        print("wrote", POINTER)


if __name__ == "__main__":
    main()
