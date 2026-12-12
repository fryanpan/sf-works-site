#!/usr/bin/env python3
"""Reruns the convenience map's VM steps for every time-of-day period at once, each period in its own chain, with Muni rerouted only where its inputs changed.

    # on a VM, from the repo root (never the Mac): every period, every step
    python tools/travel/convenience-map-rerun.py --osm ~/sf.osm.pbf --gtfs ~/muni.zip --gtfs-sha 83902acaa5964eb0 \
        --gtfs-fetched 2026-11-15 --osm-timestamp 2026-12-03T23:00:51Z --cores 16
    # a comfort change (lib/comfort.py, the period factors): the same command; or skip to a step
    ... --from muniwalk          # walk legs' comfort, the waits and crowding, and the build
    ... --from build --periods pm,md,ev

The steps, per period, in order (tod-periods.sh's chain, which this replaces):
    factors    comfort-map.py --factors, once, before any period (each period's traffic factors)
    routes     convenience-map.py --routes      walk, bike and car to work on the period's comfort
    high       convenience-map.py --high        every block to every high school
    nth        convenience-map.py --nth         the third-nearest major grocery and clinic
    extra-places, assigned   convenience-map.py --extra-places --osm, then --assigned (AM peak only, before the
               chains start, since every period reads extra-places.json and assigned.json; --assigned's R5 matrix is
               kept like transit-only's)
    transit    convenience-map.py --transit-only   R5: the Muni matrix and itineraries
    keys       muni-actual-waits.py --keys      the high school and commute pairs Muni could decide
    legs       convenience-map.py --muni-legs   R5: those pairs' legs
    muniwalk   convenience-map.py --muni-walk   the comfort of each Muni trip's walk legs
    adjust     muni-actual-waits.py --gtfs      each line's measured excess wait and crowding (muni-adjust.json)
    build      convenience-map.py               map.json (with --compare, map-schedule.json, map-ewt.json and
                                                map-ewt-ukdft.json first)
    paths      convenience-map.py --paths       the walk and bike routes the page draws, after the build,
                                                whose map.json says which rides count (AM peak only)
    page       convenience-map.py --html        the page and its route files, from those paths (AM peak only)
The AM peak's build runs after every other period's chain, since it also writes the page data from each period's
map.json. The AM build's `--html --site` (the draft page's files) is the Mac step after this, as before.

What makes a rerun fast, with the same answer:
  - The periods run side by side, the cores split between them: four chains of mostly one-core steps finish in about
    the time of the slowest one, where tod-periods.sh ran them one after another.
  - The two R5 steps reroute only what changed. transit-only keeps its matrix (transit-only-matrix.pkl) and both keep
    their itineraries (*-itins.jsonl) keyed by the OSM and GTFS files' bytes, the departure, the window and the points;
    the same inputs reuse them (a comfort change moves which high school and commute pairs are routed, and only the
    new ones are), and any other input starts the step over. --muni-legs takes its school matrix from transit-only's.
  - lib/r5_fast.py: R5's itineraries without r5py's per-stop walk legs and without the legs of options that aren't
    picked, and the JVM without -Xcheck:jni; tools/travel/r5-fast-check.py tests it pair by pair against r5py.
A failing step stops its period's chain (the others go on) and exits 1 at the end; each step's log is
<logs>/<period>-<step>.log, and the summary line per step gives its seconds.

The caches outlive the VM (--caches, default continuous-1204:caches/convenience-map). Before the chains start, each
period's out directory takes any file it lacks from that copy; when the run ends, pass or fail, each period's out
directory (the R5 matrices and itinerary logs with every output, less the *.old backups) is copied there. On
continuous-1204 itself the copy is a local directory; from another VM it is rsync over ssh, and a copy that fails
exits 1, since a deleted VM would take the only caches with it (the AM and PM legs, and MD and EV, were lost that
way on 2026-12-05). --caches none turns it off.
"""
import argparse
import concurrent.futures
import os
import pathlib
import socket
import subprocess
import sys
import time

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
C = "tools/travel/convenience-map.py"
W = "tools/travel/muni-actual-waits.py"
STEPS = ["routes", "high", "nth", "assigned", "transit", "keys", "legs", "muniwalk", "adjust", "build", "paths", "page"]
JVM_GB = 3   # each R5 worker's heap (--max-memory), as tod-periods.sh
MAX_JVMS = 12   # R5 workers at once across the periods (about 3.6 GB each resident; tod-periods.sh ran 12 on 62 GB)


CACHES = "continuous-1204:caches/convenience-map"


def out_dir(p):
    """Period p's out directory, relative to the repo root."""
    return "out/convenience-map" + ("" if p == "am" else "-periods/" + p)


def cache_dest(spec):
    """--caches as an rsync target: host:path, or a local path when host is this machine (or there is no host)."""
    host, sep, path = spec.partition(":")
    if not sep:
        return os.path.expanduser(spec)
    if host == socket.gethostname().split(".")[0]:
        return os.path.expanduser(path if os.path.isabs(path) else "~/" + path)
    return spec


def sync_caches(periods, spec, keep):
    """keep: copy each period's out directory to the durable copy; else take from it only the files missing here.
    True when every copy worked."""
    dest = cache_dest(spec)
    local = ":" not in dest
    ok = True
    for p in periods:
        d = out_dir(p)
        if local:
            os.makedirs(os.path.join(dest, d), exist_ok=True)
        src, dst = ((str(ROOT / d) + "/", dest.rstrip("/") + "/" + d + "/") if keep else
                    (dest.rstrip("/") + "/" + d + "/", str(ROOT / d) + "/"))
        if not keep and local and not os.path.isdir(src):
            continue
        cmd = ["rsync", "-a", "--exclude", "*.old"] + ([] if keep else ["--ignore-existing"])
        if not local and keep:
            cmd += ["--rsync-path", "mkdir -p %s && rsync" % (dest.split(":", 1)[1].rstrip("/") + "/" + d)]
        r = subprocess.run(cmd + [src, dst], capture_output=True, text=True)
        if r.returncode and (keep or "No such file" not in r.stderr):
            print("caches %s %s FAILED: %s" % ("keep" if keep else "restore", p, r.stderr.strip()[-300:]), flush=True)
            ok = False
        else:
            print("caches %s %s OK" % ("kept" if keep else "restored", p), flush=True)
    return ok


def run(name, cmd, log_dir):
    """One step; True when it exits 0. Its output goes to <logs>/<name>.log."""
    t = time.time()
    with open(log_dir / ("%s.log" % name), "w") as f:
        f.write("$ %s\n" % " ".join(cmd))
        f.flush()
        ok = subprocess.run(cmd, cwd=ROOT, stdout=f, stderr=subprocess.STDOUT).returncode == 0
    print("%s %s %ds" % (name.replace("-", " ", 1), "OK" if ok else "FAILED", time.time() - t), flush=True)
    return ok


def rail_args(a):
    """convenience-map.py's --rail and --rail-dir for the R5 steps (BART and Caltrain beside Muni by default)."""
    return ["--rail", a.rail] + (["--rail-dir", a.rail_dir] if a.rail_dir else [])


def chain(p, a, start, log_dir, stop=None):
    """Run period p's steps from start, up to but not including stop; [(step, seconds or None for failed)]."""
    py = [sys.executable, "-W", "ignore"]
    pr = [a.r5_python, "-W", "ignore"]
    per = [] if p == "am" else ["--period", p]
    out = out_dir(p)
    r5 = ["--osm", a.osm, "--gtfs", a.gtfs, "--gtfs-sha", a.gtfs_sha, "--osm-timestamp", a.osm_timestamp] + rail_args(a)
    w = max(1, a.cores // len(a.periods))
    jw = a.r5_workers or max(1, MAX_JVMS // len(a.periods))
    cmds = {
        "routes": py + [C] + per + ["--routes", "--workers", str(w)],
        "high": py + [C] + per + ["--high", "--workers", str(w)],
        "nth": py + [C] + per + ["--nth", "--workers", str(w)],
        "assigned": None,   # main() runs it first: every period's build reads the AM peak's assigned.json
        "transit": pr + [C] + per + ["--transit-only", "--muni-timing", a.muni_timing] + r5 + ["--gtfs-fetched", a.gtfs_fetched, "--workers", str(jw),
                                                             "--max-memory", "%dG" % JVM_GB],
        "keys": py + [W] + per + ["--keys"],
        "legs": pr + [C] + per + ["--muni-legs", "--legs-keys", out + "/muni-legs-keys.json", "--muni-timing", a.muni_timing] + r5 +
                ["--workers", str(jw), "--max-memory", "%dG" % JVM_GB],
        "muniwalk": py + [C] + per + ["--muni-walk", "--workers", str(w)],
        "adjust": py + [W] + per + ["--gtfs", a.gtfs],
        "build": py + [C] + per,
        "paths": py + [C, "--paths"] if p == "am" else None,   # after the build: it reads map.json and spread.json
        "page": py + [C, "--html"] if p == "am" else None,
    }
    done = []
    for step in STEPS[STEPS.index(start):STEPS.index(stop) if stop else None]:
        if cmds[step] is None:
            continue
        runs = [cmds[step]]
        if step == "build" and a.compare:
            runs = [py + [C] + per + ["--muni-waits", w] for w in ("schedule", "ewt", "ewt-ukdft")] + runs
        t = time.time()
        ok = True
        with open(log_dir / ("%s-%s.log" % (p, step)), "w") as f:
            for cmd in runs:
                f.write("$ %s\n" % " ".join(cmd))
                f.flush()
                if subprocess.run(cmd, cwd=ROOT, stdout=f, stderr=subprocess.STDOUT).returncode:
                    ok = False
                    break
        done.append((step, round(time.time() - t) if ok else None))
        print("%s %s %s %ds" % (p, step, "OK" if ok else "FAILED", time.time() - t), flush=True)
        if not ok:
            break
    return done


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--periods", default="am,pm,md,ev")
    ap.add_argument("--keep-places", action="store_true",
                    help="keep extra-places.json as it is: a rebuilt place list renumbers the places, so every R5 "
                         "matrix and itinerary cache keyed on them starts over")
    ap.add_argument("--muni-timing", choices=["itinerary", "matrix"], default="matrix",
                    help="convenience-map.py --transit-only's --muni-timing")
    ap.add_argument("--from", dest="start", choices=["factors"] + STEPS, default="factors")
    ap.add_argument("--cores", type=int, default=os.cpu_count())
    ap.add_argument("--r5-workers", type=int,
                    help="R5 workers per period (default %d shared between the periods; each is a JVM with a %d GB "
                         "heap, so mind the memory)" % (MAX_JVMS, JVM_GB))
    ap.add_argument("--compare", action="store_true", help="also map-schedule.json, map-ewt.json and map-ewt-ukdft.json, for comparison")
    ap.add_argument("--osm", required=True)
    ap.add_argument("--gtfs", required=True)
    ap.add_argument("--rail", choices=["both", "bart", "muni"], default="both",
                    help="convenience-map.py --rail: the feeds R5 routes on besides Muni's (tools/travel/rail-gtfs.py)")
    ap.add_argument("--rail-dir", help="convenience-map.py --rail-dir: the cleaned BART and Caltrain zips")
    ap.add_argument("--gtfs-sha", required=True)
    ap.add_argument("--gtfs-fetched", required=True)
    ap.add_argument("--osm-timestamp", required=True)
    ap.add_argument("--logs", default="scratch/runs/convenience-map-rerun")
    ap.add_argument("--r5-python", default=sys.executable, help="the Python with r5py, for the R5 steps")
    ap.add_argument("--caches", default=CACHES,
                    help="the durable copy of each period's out directory, host:path or a path (default %(default)s; "
                         "none turns it off)")
    a = ap.parse_args()
    a.periods = [p for p in a.periods.split(",") if p]
    a.osm, a.gtfs = os.path.abspath(os.path.expanduser(a.osm)), os.path.abspath(os.path.expanduser(a.gtfs))
    os.environ["PYTHONHASHSEED"] = "0"
    log_dir = (ROOT / a.logs) if not os.path.isabs(a.logs) else pathlib.Path(a.logs)
    log_dir.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    keep = a.caches != "none"
    if keep:
        sync_caches(a.periods, a.caches, keep=False)
    start = a.start
    S = STEPS.index
    am = "am" in a.periods
    if start == "factors":
        if not run("factors", [sys.executable, "tools/travel/comfort-map.py", "--factors"], log_dir):
            sys.exit(1)
        start = STEPS[0]
    # the AM peak's shared files first: every period reads extra-places.json and assigned.json (PERIOD_SHARED)
    if am and S(start) <= S("assigned"):
        pr = [a.r5_python, "-W", "ignore", C]
        if not (a.keep_places or run("am-extra-places", pr + ["--extra-places", "--osm", a.osm], log_dir)) or not run(
                "am-assigned", pr + ["--assigned", "--osm", a.osm, "--gtfs", a.gtfs] + rail_args(a) + ["--workers",
                                     str(a.r5_workers or MAX_JVMS), "--max-memory", "%dG" % JVM_GB], log_dir):
            sys.exit(1)
    # the AM build last: it also writes the page data, which reads every period's map.json
    with concurrent.futures.ThreadPoolExecutor(len(a.periods)) as pool:
        res = dict(zip(a.periods, pool.map(lambda p: chain(p, a, start, log_dir, "build" if p == "am" else None),
                                           a.periods)))
    failed = [p for p, d in res.items() if d and d[-1][1] is None]
    if am and "am" not in failed:
        res["am"] += chain("am", a, max(start, "build", key=S), log_dir)
        failed = [p for p, d in res.items() if d and d[-1][1] is None]
    print("all periods %s in %ds" % ("FAILED (%s)" % ", ".join(failed) if failed else "OK", time.time() - t0))
    kept = sync_caches(a.periods, a.caches, keep=True) if keep else True
    sys.exit(1 if failed or not kept else 0)


if __name__ == "__main__":
    main()
