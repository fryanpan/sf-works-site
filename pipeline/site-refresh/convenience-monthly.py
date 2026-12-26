#!/usr/bin/env python3
"""The Convenience Map's monthly rerun on the VM (--run, its own timer) and the daily refresh's step that ships a finished rerun (--collect, the convenience-map step).

Bryan, 2026-12-10: "That one probably needs to refresh only once a month or when we change methods." So the map's
interval is INTERVAL_DAYS (30), and pipeline/refresh-freshness.py fails once its "Data updated" date (the day Muni's
timetable was read, data.json updated.transit_read) is more than INTERVAL_DAYS + SLACK_DAYS old.

    # on the VM, what sf-works-convenience.service runs every day at 03:00 UTC; it starts the rerun only when due
    python3 pipeline/site-refresh/convenience-monthly.py --run
    python3 pipeline/site-refresh/convenience-monthly.py --run --force      # rerun now, due or not
    python3 pipeline/site-refresh/convenience-monthly.py --status           # due or not, and why
    # in the daily refresh (pipeline/transportation-update.py, the convenience-map step)
    python3 pipeline/site-refresh/convenience-monthly.py --collect

--run  Starts only when the shown data is at least DUE_AFTER_DAYS old (a week before the freshness check fails, so a
  run that fails can be retried on the next days), no build from an earlier run is still waiting to ship, and no other
  convenience map run is going on the VM (a scenario run, say): the routing takes most of the VM, so two at once
  would slow both and could run it out of memory (one heavy job at a time). It works in its own clone (CLONE, cloned
  from this one's origin when missing and reset to origin/main each run, so its untracked R5 caches stay), never in
  the daily refresh's clone, and follows docs/rerun.md's convenience map recipe:
    1. inputs: Muni's, BART's and Caltrain's timetables and OpenStreetMap's walking and driving networks, which the
       clone does not track (transportation-update.py --only INPUT_STEPS, each with its quality checks), and OpenStreetMap's Northern California extract from Geofabrik, cut to the city with osmium;
    2. convenience-map.py --high-schools and --assigned-schools;
    3. tools/travel/convenience-map-rerun.py, every period, Muni's timetable read today;
    4. convenience-map.py --check and against_live() (the new map against the one main shows: same method, same people
       counted, no headline far off), then --html --site, then tools/travel/convenience-routes-pack.py --publish (the
       route files' release asset and site/data/convenience-map/routes.json);
    5. the changed tracked files under OUTPUTS copied to READY with a manifest, and the build's Muni legs, routes and
       high schools to the crowded-commutes routing folder's staging copy (ROUTING_FILES), which --collect installs.
  A failed step stops the run and exits 1 with nothing in READY: the site keeps the last good map, and the freshness
  check names it once the slack runs out. Each run's log is STATE/logs/<stamp>.log.

--collect  Light; nothing fetched. When READY holds a finished build that main lacks, copies its files into this
  tree and its routing files into the crowded-commutes folder (tools/muni/crowded-commutes.py routing_dir()), so the
  crowded-commutes step after it rebuilds on the same build (Bryan, 2026-12-14: "we should be using a common routing
  model for all routing-based reports so that they're all up to date"). The convenience-map quality checks then run
  (pipeline/transportation-quality.py), and the daily refresh ships the change through its pull request. With nothing
  ready it changes nothing. READY is cleared by the next --run once main holds its files.

WHERE THE TIME GOES (the 2026-12-15 rerun on continuous-1204, 16 cores, all four periods, before lib/r5_java's
  faster search, which takes a tenth or less of the CPU time per school pair; logs in its
  scratch/runs/timed-rerun*): R5's routing is nearly all of it. transit (the Muni matrix and itineraries, 3 JVMs a
  period) took 56 min for the AM peak's 62,413 new itineraries and 99 min for the PM's 102,048; legs (153,728 school
  and commute itineraries a period, over a 60-minute window) took about 4 h 10 min per quarter of a period when
  sharded (14,941 s for 39,144), so on the order of 16 core-hours of JVM time a period. Everything after the legs
  (muniwalk, adjust, the four builds side by side, paths, page) took 34 minutes; the page step writes the route
  files to scratch/embeds/convenience-map/routes/, which the pack publishes. Both R5 steps key their caches on the
  OSM and GTFS files' bytes (convenience-map.py itin_key(), matrix_key()), and a fresh OSM extract differs every
  day, so a monthly rerun always reroutes everything. The cheapest speed-up that leaves the output the same: key the
  R5 caches on the network R5 builds (the transit network's own checksum, or the OSM ways and nodes it keeps after
  its filters) rather than the file's bytes, so a month whose OSM edits don't touch the routable network reuses the
  itineraries; next, have --muni-legs take the pairs transit-only already routed with the same departure and window
  from its itinerary log instead of routing them again. [inference — mine] Neither is built here; the rerun keeps
  its outputs as they are.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import datetime as dt
import fnmatch
import hashlib
import json
import os
import shutil
import subprocess

ROOT = pathlib.Path(paths.ROOT)
INTERVAL_DAYS = 30       # Bryan, 2026-12-10: "once a month"
SLACK_DAYS = 5           # refresh-freshness.py fails past INTERVAL_DAYS + SLACK_DAYS
DUE_AFTER_DAYS = 28      # --run starts once the shown data is this old
DATA = "site/data/convenience-map/data.json"
# What the rerun may write that main tracks, and so what the convenience-map step declares (transportation-update.py)
OUTPUTS = ["out/convenience-map/*", "out/convenience-map-periods/*/*", "site/data/convenience-map/*"]
ROUTING_FILES = ("muni-legs.json", "routes.json", "high-schools.json")   # crowded-commutes.py ROUTING
STATE = pathlib.Path(os.environ.get("CONV_STATE") or "~/.local/state/sf-works-convenience").expanduser()
READY = STATE / "ready"
CLONE = pathlib.Path(os.environ.get("CONV_CLONE") or "~/sf-works-convenience").expanduser()
R5_PYTHON = os.environ.get("CONV_R5_PYTHON") or os.path.expanduser("~/.venvs/r5/bin/python")
GEOFABRIK = "https://download.geofabrik.de/north-america/us/california/norcal-latest.osm.pbf"
# The untracked inputs the rerun reads. The clone starts without them, so each one's step runs first.
OSM_COPIES = ("data/osm-cache/sf-walk.json", "data/osm-cache/sf-drive.json")
INPUT_STEPS = ("osm-walk-network", "osm-drive-network", "muni-gtfs", "rail-gtfs")
# against_live(): how far a month may move each figure from the live map's
MAP = "out/convenience-map/map.json"
COUNTS = ("residents", "commuters", "commuters_sf", "commuters_regional", "high_enrolled", "high_students")
COUNT_DRIFT, JOB_DRIFT, HEADLINE_DRIFT = 0.02, 0.05, 0.10
SF_BBOX = "-122.53,37.69,-122.34,37.84"   # docs/rerun.md's osmium cut


def transit_read(path):
    """The page's "Data updated" date (data.json updated.transit_read), or None when the file can't say."""
    try:
        return dt.date.fromisoformat(json.load(open(path))["updated"]["transit_read"])
    except (OSError, ValueError, KeyError, TypeError):
        return None


def due(today, read, waiting=False, busy=False):
    """(start the rerun?, why). read: the shown data's transit_read date, or None."""
    if waiting:
        return False, "a finished rerun is still waiting to ship (%s)" % READY
    if busy:
        return False, "another convenience map run is going on this VM"
    if read is None:
        return True, "forced, or the page data has no readable transit_read date"
    age = (today - read).days
    if age < DUE_AFTER_DAYS:
        return False, "data read %s, %d days ago; due at %d" % (read, age, DUE_AFTER_DAYS)
    return True, "data read %s, %d days ago (due at %d, stale past %d)" % (read, age, DUE_AFTER_DAYS,
                                                                          INTERVAL_DAYS + SLACK_DAYS)


def is_output(rel):
    return any(fnmatch.fnmatchcase(rel, g) for g in OUTPUTS)


def other_runs():
    """Process ids of convenience map runs on this machine other than this one and its children."""
    p = subprocess.run(["pgrep", "-f", "tools/travel/convenience-map"], capture_output=True, text=True)
    mine = {os.getpid(), os.getppid()}
    return [int(x) for x in p.stdout.split() if int(x) not in mine]


def manifest():
    try:
        return json.load(open(READY / "manifest.json"))
    except (OSError, ValueError):
        return None


def _sha(path):
    return hashlib.sha256(open(path, "rb").read()).hexdigest() if os.path.isfile(path) else None


def shipped(m, root):
    """Whether root's tree already holds every file of READY's manifest m."""
    return all(_sha(os.path.join(root, f)) == h for f, h in m["files"].items())


def collect(root=ROOT, routing_dir=None):
    """Install READY's build into root (and its routing files into routing_dir); the files it changed."""
    from lib import pipeline_state
    m = manifest()
    if not m:
        print("convenience-map: no finished monthly rerun waiting")
        pipeline_state.record("convenience-map:rerun", "unchanged", detail="nothing in %s" % READY)
        return []
    changed = []
    for rel, h in sorted(m["files"].items()):
        src, dst = READY / "files" / rel, os.path.join(root, rel)
        if _sha(src) != h:
            raise SystemExit("CHECK FAILED: %s in %s does not match its manifest" % (rel, READY))
        if _sha(dst) != h:
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copyfile(src, dst)
            changed.append(rel)
    rd = pathlib.Path(routing_dir or os.environ.get("CC_LEGS") or "~/.local/share/sf-works/crowded-commutes").expanduser()
    if changed and (READY / "routing").is_dir():
        rd.mkdir(parents=True, exist_ok=True)
        for f in ROUTING_FILES:
            if (READY / "routing" / f).is_file():
                shutil.copyfile(READY / "routing" / f, rd / f)
    print("convenience-map: the rerun of %s (Muni read %s): %d file(s) installed" % (
        m["finished"], m["transit_read"], len(changed)))
    pipeline_state.record("convenience-map:rerun", "changed" if changed else "unchanged", version=m["transit_read"])
    return changed


def _lost(old, new, at=""):
    """The settings in old that new lacks, as paths."""
    if not isinstance(old, dict):
        return []
    if not isinstance(new, dict):
        return [at]
    return [p for k in sorted(old) for p in ([at + "/" + k] if k not in new else _lost(old[k], new[k], at + "/" + k))]


def against_live(old, new):
    """What stops the rerun's map.json (new) from replacing the one main holds (old): [] when nothing does.

    The 2026-12-19 rerun finished with every check passed and would have shipped a worse map. Its clone had no
    regional-work.json, so the build left out all 149,678 commuters who work outside the city, and main lacked the
    timed arrival and route-every-pair code the live map was built with. A month of new timetables and streets moves
    these numbers by a few percent. A change of method ships by its own pull request, never through this rerun."""
    bad = []
    for k in COUNTS:
        a, b = old.get(k) or 0, new.get(k) or 0
        if abs(b - a) > COUNT_DRIFT * a:
            bad.append("%s is %s, live %s" % (k, format(b, ","), format(a, ",")))
    ma, mb = old["params"]["muni_waits"]["adjust"], new["params"]["muni_waits"]["adjust"]
    lost = _lost(old["params"]["transit"]["muni_adjust"], new["params"]["transit"]["muni_adjust"])
    if lost:
        bad.append("Muni timing settings missing: %s" % ", ".join(lost))
    va, vb = (p["params"]["transit"]["muni_adjust"]["params"].get("version", 0) for p in (old, new))
    if vb < va:
        bad.append("Muni timing method version %s, live %s" % (vb, va))
    ja, jb = ma["legs"]["jobs"], mb["legs"]["jobs"]
    if abs(jb - ja) > JOB_DRIFT * ja:
        bad.append("%s school and commute pairs routed, live %s" % (format(jb, ","), format(ja, ",")))
    for k, a in sorted(old["headline"].items()):
        b = new["headline"].get(k)
        if b is None or abs(b - a) > HEADLINE_DRIFT * a:
            bad.append("%s headline is %s, live %s" % (k, "missing" if b is None else format(b, ","), format(a, ",")))
    return bad


class Log:
    def __init__(self):
        (STATE / "logs").mkdir(parents=True, exist_ok=True)
        self.f = open(STATE / "logs" / ("%s.log" % dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H%MZ")), "a")

    def say(self, msg):
        print(msg, flush=True)
        self.f.write(msg + "\n")
        self.f.flush()

    def sh(self, *cmd, cwd=None, env=None):
        self.say("$ " + " ".join(str(c) for c in cmd))
        p = subprocess.run([str(c) for c in cmd], cwd=cwd, env=env, stdout=self.f, stderr=subprocess.STDOUT)
        if p.returncode:
            self.say("FAILED (exit %d): %s" % (p.returncode, " ".join(str(c) for c in cmd)))
            raise SystemExit(1)

    def out(self, *cmd, cwd=None):
        return subprocess.run([str(c) for c in cmd], cwd=cwd, capture_output=True, text=True, check=True).stdout.strip()


def seed_osm(src, dst):
    """Copy the street files the clone at `dst` lacks from the refresh clone at `src`, which holds the last good read.
    Their steps then have a copy to fall back on when Overpass is busy: with none, a 504 stopped the 2026-12-18 rerun."""
    seeded = []
    for name in OSM_COPIES:
        a, b = pathlib.Path(src) / name, pathlib.Path(dst) / name
        if a.is_file() and not b.exists():
            b.parent.mkdir(parents=True, exist_ok=True)
            part = b.with_name(b.name + ".part")
            shutil.copy2(a, part)
            os.replace(part, b)
            seeded.append(name)
    return seeded


def rerun(log):
    """Steps 1 to 5 of --run, in CLONE."""
    origin = log.out("git", "remote", "get-url", "origin", cwd=ROOT)
    if not (CLONE / ".git").is_dir():
        log.sh("git", "clone", "-q", origin, CLONE)
    log.sh("git", "fetch", "-q", "origin", cwd=CLONE)
    log.sh("git", "checkout", "-q", "-f", "-B", "main", "origin/main", cwd=CLONE)
    log.sh("git", "lfs", "pull", cwd=CLONE)
    head = log.out("git", "rev-parse", "--short", "HEAD", cwd=CLONE)
    log.say("convenience rerun on %s" % head)
    py = sys.executable
    env = dict(os.environ, PYTHONHASHSEED="0")
    # 1. inputs
    for name in seed_osm(ROOT, CLONE):
        log.say("copied %s from the refresh clone" % name)
    log.sh(py, "pipeline/transportation-update.py", "--only", ",".join(INPUT_STEPS), cwd=CLONE, env=env)
    # the step above downloads the timetable only when SFMTA's markers moved; the page's date is the day it was downloaded
    log.sh(py, "tools/muni/muni-gtfs.py", "--refresh", cwd=CLONE, env=env)
    inp = STATE / "inputs"
    inp.mkdir(parents=True, exist_ok=True)
    log.sh("curl", "-fsSL", "-o", inp / "norcal.osm.pbf.part", GEOFABRIK)
    os.replace(inp / "norcal.osm.pbf.part", inp / "norcal.osm.pbf")
    log.sh("osmium", "extract", "--overwrite", "-b", SF_BBOX, inp / "norcal.osm.pbf", "-o", inp / "sf.osm.pbf")
    osm_ts = log.out("osmium", "fileinfo", "-g", "header.option.osmosis_replication_timestamp", inp / "norcal.osm.pbf")
    muni = CLONE / ".cache" / "muni-gtfs" / "muni_gtfs-current.zip"
    gtfs_sha = _sha(muni)[:16]
    read = json.load(open(muni.with_name("meta.json")))["fetched_on"]
    # 2. and 3.
    live = json.load(open(CLONE / MAP))   # what main shows, before the build writes over it
    m = "tools/travel/convenience-map.py"
    log.sh(py, m, "--high-schools", cwd=CLONE, env=env)
    log.sh(py, m, "--assigned-schools", cwd=CLONE, env=env)
    log.sh(py, "tools/travel/convenience-map-rerun.py", "--periods", "am,pm,md,ev", "--from", "routes",
           "--caches", "none", "--r5-python", R5_PYTHON, "--osm", inp / "sf.osm.pbf", "--gtfs", muni,
           "--gtfs-sha", gtfs_sha, "--osm-timestamp", osm_ts,
           "--logs", STATE / "logs" / ("rerun-" + read), cwd=CLONE, env=env)
    # 4.
    log.sh(py, m, "--check", cwd=CLONE, env=env)
    bad = against_live(live, json.load(open(CLONE / MAP)))
    if bad:
        log.say("CHECK FAILED: the new map does not match the live one's method or people: " + "; ".join(bad))
        raise SystemExit(1)
    log.sh(py, m, "--html", "--site", cwd=CLONE, env=env)
    log.sh(py, "tools/travel/convenience-routes-pack.py", "--routes", CLONE / "scratch" / "embeds" / "convenience-map" / "routes",
           "--publish", cwd=CLONE, env=env)
    if transit_read(CLONE / DATA) != dt.date.fromisoformat(read):
        log.say("CHECK FAILED: %s says transit_read %s, the run read Muni's timetable %s"
                % (DATA, transit_read(CLONE / DATA), read))
        raise SystemExit(1)
    # 5.
    changed = [l[3:] for l in log.out("git", "status", "--porcelain", "--untracked-files=no", cwd=CLONE).splitlines()]
    files = sorted(f for f in changed if is_output(f))
    tmp = STATE / "ready.part"
    shutil.rmtree(tmp, ignore_errors=True)
    for f in files:
        (tmp / "files" / f).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(CLONE / f, tmp / "files" / f)
    (tmp / "routing").mkdir(parents=True, exist_ok=True)
    for f in ROUTING_FILES:
        shutil.copyfile(CLONE / "out" / "convenience-map" / f, tmp / "routing" / f)
    json.dump({"finished": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "commit": head,
               "transit_read": read, "gtfs_sha": gtfs_sha, "osm_timestamp": osm_ts,
               "files": {f: _sha(CLONE / f) for f in files}}, open(tmp / "manifest.json", "w"), indent=1, sort_keys=True)
    shutil.rmtree(READY, ignore_errors=True)
    os.replace(tmp, READY)
    log.say("ready: %d file(s) for the next daily refresh to ship: %s" % (len(files), ", ".join(files)))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--run", action="store_true")
    g.add_argument("--collect", action="store_true")
    g.add_argument("--status", action="store_true")
    ap.add_argument("--force", action="store_true", help="--run: rerun now even when not due")
    a = ap.parse_args()
    if a.collect:
        collect()
        return 0
    m = manifest()
    if m and shipped(m, ROOT):
        shutil.rmtree(READY, ignore_errors=True)   # main holds it: done
        m = None
    # --force skips only the age test: a waiting build or another run still holds it back
    read = None if a.force else transit_read(ROOT / DATA)
    ok, why = due(dt.date.today(), read, waiting=bool(m), busy=bool(other_runs()))
    print("convenience rerun %s: %s" % ("due" if ok else "not due", why))
    if a.status or not ok:
        return 0
    rerun(Log())
    return 0


if __name__ == "__main__":
    sys.exit(main())
