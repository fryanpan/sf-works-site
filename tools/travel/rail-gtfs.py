#!/usr/bin/env python3
"""BART's and Caltrain's published timetables (GTFS), cleaned for R5, for the convenience map's in-city transit routing alongside Muni.

    tools/travel/rail-gtfs.py --update            # ask each source whether its feed changed; re-read only one that did
    tools/travel/rail-gtfs.py --refresh           # re-read both whatever their markers say
    tools/travel/rail-gtfs.py --check             # the checks on the held copies
    tools/travel/rail-gtfs.py --update --carry-forward   # also carry a feed's last weekday timetable to the service date

Bryan's do-next list, 2026-12-08: "Agents to add BART/Caltrain schedules to simulation". The scope note is
sf-works research/notes/muni-dashboard-2026-12/2026-12-08-bart-in-convenience-map-scope.mdx.

THE SOURCES. BART's developer page (https://www.bart.gov/schedules/developers/gtfs) links one zip, FEEDS["bart"]["url"],
which redirects to the current dated file; Caltrain's developer resources page
(https://www.caltrain.com/developer-resources) links Trillium's hosted zip. Both are free, with no API key.

INCREMENTAL. One HEAD request per feed (redirects followed): its final address, Last-Modified and ETag against the
held copy's. A feed is re-read only when one moved, and a re-read whose bytes hash the same as the held raw copy is
recorded as unchanged. A failed re-read, or a new copy that fails its checks, keeps the held copy and records the
failure under the feed's marker (gtfs:bart, gtfs:caltrain) in data/pipeline-state/sources.json.

CLEANING, so R5 reads the feed and no route id collides with Muni's. Only the files R5 routes on are kept (KEEP);
Caltrain's GTFS-Flex files and its header-only frequencies.txt are dropped. Every route id gets its operator's prefix
and becomes PREFIX:short name ("BART:Yellow-S", "CT:Local Weekday"), or PREFIX:route id where short names repeat.
BART's own route ids are "1" to "20", the same strings as Muni's 1 California to 19 Polk, so unprefixed a BART ride
would take a Muni line's measured excess wait and crowding (tools/travel/muni-actual-waits.py Adjuster). The cleaned
zip is written with fixed timestamps and sorted members, so the same raw feed gives the same bytes.

SERVICE DATE. The convenience map routes on Muni's service date (out/full-map/muni-stops.json feed.serviceDate,
13 January 2027 as of 2026-12-08). R5 routes every feed on that one date, so a feed with no trips on it would add
nothing and say nothing; the coverage check fails instead. --carry-forward is the explicit way past a feed that ends
early: each calendar.txt service still running in the feed's last week is extended to the service date, which assumes
the operator runs its current weekday timetable that day [inference — mine]. The held copy's meta.json records the
carry (from, to) and convenience-map.py prints it into the map's params. A carry is dropped as soon as a re-read
covers the date by itself. As of 2026-12-08 BART's feed (google_transit_20260810-20270108_v04.zip) and 511's copy
of it both end on 8 January 2027 for weekdays; Caltrain's runs to 31 January 2027.

CHECKS (pipeline/README.md, rule 2), on every new copy before it replaces the held one, and by --check: row floors and
keys for stops, routes, trips and stop times; required fields; every stop inside the Bay Area's bounding box; joins
(every stop time's trip and stop exist, every trip's route and service exist, every trip has stop times); every route
id prefixed; and trips running on the service date at or above the feed's floor.

Writes .cache/rail-gtfs/<feed>.zip (cleaned, what R5 reads), <feed>-raw.zip (as published) and meta.json. Exit 0 done
or current, including a failed re-read whose held copy was kept; 1 a held copy fails its checks.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import csv
import datetime as dt
import hashlib
import io
import json
import os
import urllib.error
import urllib.request
import zipfile

from lib.quality import Each, Join, Table, run  # noqa: E402

ROOT = pathlib.Path(paths.ROOT)
CACHE_REL = ".cache/rail-gtfs"
STOPS = "out/full-map/muni-stops.json"   # the convenience map's service date, feed.serviceDate
UA = "sf-works-research/1.0 (https://github.com/fryanpan/sf-works-site)"
FEEDS = {
    "bart": {"url": "https://www.bart.gov/dev/schedules/google_transit.zip",
             "page": "https://www.bart.gov/schedules/developers/gtfs", "prefix": "BART", "marker": "gtfs:bart",
             # floors well under the 2026-08-10 signup's counts (50 stations, 12 routes, 1,012 weekday trips)
             "floors": {"stops.txt": 40, "routes.txt": 8, "trips.txt": 500, "stop_times.txt": 10000, "day_trips": 400}},
    "caltrain": {"url": "https://data.trilliumtransit.com/gtfs/caltrain-ca-us/caltrain-ca-us.zip",
                 "page": "https://www.caltrain.com/developer-resources", "prefix": "CT", "marker": "gtfs:caltrain",
                 # the 2026-11-13 copy: 31 stations' platforms, 104 weekday trips
                 "floors": {"stops.txt": 25, "routes.txt": 2, "trips.txt": 60, "stop_times.txt": 1000, "day_trips": 60}},
}
KEEP = ["agency.txt", "stops.txt", "routes.txt", "trips.txt", "stop_times.txt", "calendar.txt", "calendar_dates.txt",
        "shapes.txt", "transfers.txt", "feed_info.txt"]
BBOX = (-122.6, 37.0, -121.5, 38.1)   # the BART and Caltrain service areas, San Jose to Antioch
CARRY_WEEK = 6   # days before a feed's last calendar end date that a service must still run to be carried forward
FIXED_TIME = (2020, 1, 1, 0, 0, 0)


def cache(root=ROOT):
    return pathlib.Path(root) / CACHE_REL


def zip_path(name, root=ROOT):
    return cache(root) / ("%s.zip" % name)


def raw_path(name, root=ROOT):
    return cache(root) / ("%s-raw.zip" % name)


def read_meta(root=ROOT):
    try:
        return json.loads((cache(root) / "meta.json").read_text(encoding="utf-8"))
    except (FileNotFoundError, ValueError):
        return {}


def write_meta(meta, root=ROOT):
    cache(root).mkdir(parents=True, exist_ok=True)
    (cache(root) / "meta.json").write_text(json.dumps(meta, indent=1, sort_keys=True) + "\n", encoding="utf-8")


def service_date(root=ROOT):
    """The convenience map's service date (Muni's), as a date."""
    return dt.date.fromisoformat(json.loads((pathlib.Path(root) / STOPS).read_text())["feed"]["serviceDate"])


# -- reading a feed -----------------------------------------------------------------------

def rows(zf, name):
    if name not in zf.namelist():
        return []
    with zf.open(name) as fh:
        return list(csv.DictReader(io.TextIOWrapper(fh, "utf-8-sig")))


def services_on(zf, day):
    """The service ids running on day: calendar.txt, then calendar_dates.txt's additions and removals."""
    wd, ymd = day.strftime("%A").lower(), day.strftime("%Y%m%d")
    on = {r["service_id"] for r in rows(zf, "calendar.txt") if r.get(wd) == "1" and r["start_date"] <= ymd <= r["end_date"]}
    for r in rows(zf, "calendar_dates.txt"):
        if r["date"] == ymd:
            (on.add if r["exception_type"] == "1" else on.discard)(r["service_id"])
    return on


def trips_on(path, day):
    """Trips running on day in the feed at path."""
    with zipfile.ZipFile(path) as zf:
        on = services_on(zf, day)
        return sum(1 for t in rows(zf, "trips.txt") if t["service_id"] in on)


def calendar_end(zf):
    ends = [r["end_date"] for r in rows(zf, "calendar.txt")] + [r["date"] for r in rows(zf, "calendar_dates.txt")
                                                                  if r.get("exception_type") == "1"]
    return max(ends) if ends else None


# -- cleaning -----------------------------------------------------------------------------

def _csv(fields, recs):
    b = io.StringIO()
    w = csv.DictWriter(b, fieldnames=fields, lineterminator="\n", extrasaction="ignore")
    w.writeheader()
    w.writerows(recs)
    return b.getvalue().encode("utf-8")


def route_names(routes, prefix):
    """{route id: PREFIX:short name}, or PREFIX:route id for every route when short names repeat or are missing."""
    short = [r.get("route_short_name") or "" for r in routes]
    use_short = all(short) and len(set(short)) == len(short)
    return {r["route_id"]: "%s:%s" % (prefix, s if use_short else r["route_id"]) for r, s in zip(routes, short)}


def clean(raw, out, prefix, carry_to=None):
    """Write the cleaned feed to out from the raw zip at raw; returns {"files": [...], "carried": None or [from, to]}.
    carry_to (a date): when no trip runs then, each calendar.txt service still running in the feed's last CARRY_WEEK
    days is extended to it."""
    with zipfile.ZipFile(raw) as zf:
        names = set(zf.namelist())
        files = {}
        for n in KEEP:
            if n not in names:
                continue
            with zf.open(n) as fh:
                rd = csv.DictReader(io.TextIOWrapper(fh, "utf-8-sig"))
                files[n] = (list(rd.fieldnames or []), list(rd))
        carried = None
        if carry_to is not None and "calendar.txt" in files and not trips_on(raw, carry_to):
            fields, cal = files["calendar.txt"]
            last = max(r["end_date"] for r in cal)
            cut = (dt.datetime.strptime(last, "%Y%m%d").date() - dt.timedelta(days=CARRY_WEEK)).strftime("%Y%m%d")
            to = carry_to.strftime("%Y%m%d")
            for r in cal:
                if r["end_date"] >= cut and r["end_date"] < to:
                    r["end_date"] = to
            carried = [last, to]
    rn = route_names(files["routes.txt"][1], prefix)
    for n, (fields, recs) in files.items():
        for f in fields:
            if f.endswith("route_id"):
                for r in recs:
                    if r.get(f):
                        r[f] = rn.get(r[f], "%s:%s" % (prefix, r[f]))
    out = pathlib.Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".tmp")
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
        for n in sorted(files):
            z.writestr(zipfile.ZipInfo(n, FIXED_TIME), _csv(*files[n]), zipfile.ZIP_DEFLATED)
    os.replace(tmp, out)
    return {"files": sorted(files), "carried": carried}


# -- checks -------------------------------------------------------------------------------

class Feed:
    """A cleaned zip read once per check run."""
    _cache = {}

    @classmethod
    def get(cls, path):
        path = str(path)
        if not os.path.exists(path):
            return None
        k = (path, os.path.getmtime(path), os.path.getsize(path))
        if k not in cls._cache:
            with zipfile.ZipFile(path) as zf:
                cls._cache[k] = {n: rows(zf, n) for n in KEEP}
        return cls._cache[k]


def feed_checks(name, root=ROOT, path_of=None, day=None):
    """The checks on one cleaned feed. path_of(root) gives the zip (default the held copy); day the service date."""
    path_of = path_of or (lambda r: zip_path(name, r))
    F, fl, pre = FEEDS[name], FEEDS[name]["floors"], FEEDS[name]["prefix"] + ":"
    tag = "rail-gtfs/" + name

    def load(fname):
        return lambda r: None if Feed.get(path_of(r)) is None else Feed.get(path_of(r))[fname]

    def col(fname, c):
        return lambda r: None if Feed.get(path_of(r)) is None else [x[c] for x in Feed.get(path_of(r))[fname]]

    def keys(fname, c):   # a join's left side: each key once
        return lambda r: None if Feed.get(path_of(r)) is None else sorted({x[c] for x in Feed.get(path_of(r))[fname]})

    def services(r):
        f = Feed.get(path_of(r))
        return None if f is None else sorted({x["service_id"] for x in f["calendar.txt"] + f["calendar_dates.txt"]})

    def in_box(s):
        try:
            x, y = float(s["stop_lon"]), float(s["stop_lat"])
        except (TypeError, ValueError):
            return "%s: no position" % s.get("stop_id")
        return None if BBOX[0] <= x <= BBOX[2] and BBOX[1] <= y <= BBOX[3] else "%s at %s, %s" % (s["stop_id"], x, y)

    def coverage(r):
        """[{trips on the service date, the date, the calendar's end}], one row, for the service-date check."""
        p = path_of(r)
        if not os.path.exists(p):
            return None
        d = day or service_date(r)
        with zipfile.ZipFile(p) as zf:
            end = calendar_end(zf)
        return [{"trips": trips_on(p, d), "day": d.isoformat(), "end": end}]

    return [
        Table(tag + "/stops", load("stops.txt"), floor=fl["stops.txt"], max_drop=None, key="stop_id",
              required=["stop_id", "stop_lat", "stop_lon"]),
        Table(tag + "/routes", load("routes.txt"), floor=fl["routes.txt"], max_drop=None, key="route_id",
              required=["route_id", "route_type"]),
        Table(tag + "/trips", load("trips.txt"), floor=fl["trips.txt"], max_drop=None, key="trip_id",
              required=["trip_id", "route_id", "service_id"]),
        Table(tag + "/stop_times", load("stop_times.txt"), floor=fl["stop_times.txt"], max_drop=None,
              key=("trip_id", "stop_sequence"), required=["trip_id", "stop_id", "stop_sequence", "departure_time"]),
        Each(tag + "/stops-in-area", load("stops.txt"), in_box, "every stop inside the Bay Area's bounding box"),
        Each(tag + "/route-prefix", load("routes.txt"),
             lambda x: None if x["route_id"].startswith(pre) else x["route_id"], "every route id starts %s" % pre),
        Join(tag + " stop_times.trip_id~trips", left=keys("stop_times.txt", "trip_id"), right=col("trips.txt", "trip_id")),
        Join(tag + " stop_times.stop_id~stops", left=keys("stop_times.txt", "stop_id"), right=col("stops.txt", "stop_id"),
             extra_ok=True),
        Join(tag + " trips.route_id~routes", left=keys("trips.txt", "route_id"), right=col("routes.txt", "route_id"),
             extra_ok=True),
        Join(tag + " trips.service_id~calendar", left=keys("trips.txt", "service_id"), right=services, extra_ok=True),
        Each(tag + "/service-date", coverage,
             lambda x: None if x["trips"] >= fl["day_trips"] else "%d trips on %s, floor %d (calendar ends %s)" % (
                 x["trips"], x["day"], fl["day_trips"], x["end"]),
             "trips running on the map's service date, at or above the feed's floor"),
    ]


def checks(root=ROOT, day=None, names=None):
    out = []
    for n in names or FEEDS:
        out += feed_checks(n, root, day=day)
    return out


def run_checks(cs, root=ROOT):
    return run(cs, root)


def failures(results):
    return [r for r in results if not r.ok]


# -- fetch --------------------------------------------------------------------------------

def head(url):
    req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=60) as r:
        return {"final_url": r.geturl(), "etag": r.headers.get("ETag"), "lastModified": r.headers.get("Last-Modified")}


def download(url, dest):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    h, n = hashlib.sha256(), 0
    with urllib.request.urlopen(req, timeout=300) as r, open(dest, "wb") as fh:
        hdr = {"final_url": r.geturl(), "etag": r.headers.get("ETag"), "lastModified": r.headers.get("Last-Modified")}
        want = int(r.headers.get("Content-Length") or 0)
        for b in iter(lambda: r.read(1 << 20), b""):
            h.update(b)
            fh.write(b)
            n += len(b)
    if want and n != want:
        raise IOError("short read: %d of %d bytes" % (n, want))
    return dict(hdr, sha256=h.hexdigest(), bytes=n)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for b in iter(lambda: fh.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def adopt(name, raw_tmp, hdr, carry, root=ROOT, day=None):
    """Clean raw_tmp, check the cleaned copy, and move both into place only if every check passes. Returns the failing
    results (empty when adopted)."""
    day = day or service_date(root)
    c = cache(root)
    c.mkdir(parents=True, exist_ok=True)
    clean_tmp = c / ("%s-incoming.zip" % name)
    try:
        info = clean(raw_tmp, clean_tmp, FEEDS[name]["prefix"], carry_to=day if carry else None)
        cs = feed_checks(name, root, path_of=lambda r: clean_tmp, day=day)
        bad = failures(run_checks(cs, root))
        if bad:
            return bad
        os.replace(clean_tmp, zip_path(name, root))
        if str(raw_tmp) != str(raw_path(name, root)):
            os.replace(raw_tmp, raw_path(name, root))
    finally:
        if clean_tmp.exists():
            clean_tmp.unlink()
    meta = read_meta(root)
    with zipfile.ZipFile(zip_path(name, root)) as zf:
        end = calendar_end(zf)
    meta[name] = dict(hdr, url=FEEDS[name]["url"], fetched_on=dt.date.today().isoformat(), files=info["files"],
                      carried=info["carried"], carry_forward=bool(carry), calendar_end=end,
                      clean_sha256=sha256(zip_path(name, root)))
    write_meta(meta, root)
    return []


def refresh(name, force, carry, root=ROOT, day=None):
    """Ask the source; re-read only what moved. Returns ('unchanged' or 'changed', meta) or raises."""
    have = read_meta(root).get(name)
    held = zip_path(name, root).exists() and raw_path(name, root).exists()
    url = FEEDS[name]["url"]
    re_clean = held and have and bool(have.get("carry_forward")) != bool(carry)
    if held and have and not force and not re_clean:
        h = head(url)
        if all(h[k] == have.get(k) for k in ("final_url", "etag", "lastModified")):
            print("  %s unchanged (%s, Last-Modified %s)" % (name, h["final_url"], h["lastModified"]))
            return "unchanged", have
    if re_clean:   # --carry-forward turned on or off: re-clean the held raw copy, no fetch
        keep = {k: have.get(k) for k in ("final_url", "etag", "lastModified", "sha256", "bytes")}
        bad = adopt(name, raw_path(name, root), keep, carry, root, day)
        if bad:
            raise ValueError("re-cleaned copy fails %d checks: %s" % (len(bad), "; ".join(map(repr, bad[:3]))))
        return "changed", read_meta(root)[name]
    cache(root).mkdir(parents=True, exist_ok=True)
    tmp = cache(root) / ("%s-raw-incoming.zip" % name)
    try:
        hdr = download(url, tmp)
        if held and have and hdr["sha256"] == have.get("sha256"):
            meta = read_meta(root)
            meta[name] = dict(have, **{k: hdr[k] for k in ("final_url", "etag", "lastModified")})
            write_meta(meta, root)
            print("  %s markers moved but the bytes are the same; held copy kept" % name)
            return "unchanged", meta[name]
        bad = adopt(name, tmp, hdr, carry, root, day)
        if bad:
            raise ValueError("new copy fails %d checks: %s" % (len(bad), "; ".join(map(repr, bad[:3]))))
    finally:
        if tmp.exists():
            tmp.unlink()
    m = read_meta(root)[name]
    print("  %s re-read: %d bytes from %s; calendar ends %s%s" % (
        name, m["bytes"], m["final_url"], m["calendar_end"],
        "; carried forward %s to %s" % tuple(m["carried"]) if m.get("carried") else ""))
    return "changed", m


def main():
    from lib import pipeline_state
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--update", action="store_true")
    ap.add_argument("--refresh", action="store_true")
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--carry-forward", action="store_true",
                    help="carry a feed's last week of calendar.txt services to the service date when it ends before it "
                         "(module docstring, SERVICE DATE); kept in meta.json, so later --update runs keep it")
    ap.add_argument("--no-carry-forward", action="store_true", help="drop a carry kept in meta.json")
    ap.add_argument("--feeds", default=",".join(FEEDS), help="comma-separated, of %s" % ", ".join(FEEDS))
    a = ap.parse_args()
    names = [n for n in a.feeds.split(",") if n]
    if a.check:
        res = run_checks(checks(names=names))
        for r in res:
            print("  %r" % r)
        sys.exit(1 if failures(res) else 0)
    for name in names:
        have = read_meta().get(name) or {}
        carry = (a.carry_forward or have.get("carry_forward", False)) and not a.no_carry_forward
        held = zip_path(name).exists()
        try:
            status, meta = refresh(name, force=a.refresh or not held, carry=carry)
            pipeline_state.record(FEEDS[name]["marker"], status, version=meta.get("lastModified"),
                                  detail="%s, sha256 %s, calendar ends %s%s" % (
                                      meta.get("final_url"), (meta.get("sha256") or "")[:12], meta.get("calendar_end"),
                                      ", carried to %s" % meta["carried"][1] if meta.get("carried") else ""))
        except (urllib.error.URLError, IOError, ValueError, OSError) as exc:
            pipeline_state.record(FEEDS[name]["marker"], "failed", version=have.get("lastModified"),
                                  detail="re-read failed, held copy of %s kept: %s" % (have.get("fetched_on"), exc))
            print("  %s re-read failed (%s); %s" % (name, exc, "keeping the held copy" if held else "nothing held"))
    res = run_checks(checks(names=names))
    bad = failures(res)
    for r in bad:
        print("  %r" % r)
    if bad:
        sys.exit(1)
    print("  rail-gtfs: %s pass their checks" % ", ".join(names))


if __name__ == "__main__":
    main()
