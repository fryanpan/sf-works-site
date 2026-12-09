#!/usr/bin/env python3
"""Runs a street scenario through the convenience map for one or more time-of-day periods, rerunning only the steps that read walk or bike comfort, and prints each trip type's headline against the period's own run.

    # on a VM, from the repo root, after the period's own run (convenience-map-rerun.py) has its files in place
    python tools/travel/convenience-map-scenario.py scenario.json --osm ~/sf.osm.pbf --gtfs ~/muni.zip [--periods am]
    # the full rerun of the same scenario, every step, to check the fast run against (needs the R5 arguments)
    ... scenario.json --full --osm ... --gtfs ... --gtfs-sha ... --gtfs-fetched ... --osm-timestamp ...

A scenario is a JSON file of blocks to change (convenience-map.py scenario_setup()):
    {"name": "valencia-posts", "separated": ["<cnn>", ...], "slow_on": [], "slow_off": [], "slow_cut_mph": 0}

THE FAST RUN, per period, into out/convenience-map-scenarios/<name>/<period>/:
    routes, high, nth, assigned (AM peak only), muniwalk   side by side, each on the changed network, the cores split
                                                         between them; the car's minutes are the period's own run's
    build                                                map.json, then the headline per trip type against the period's
A scenario changes walk and bike comfort only (lib/comfort.py with_changes()), so the steps that read none are the
period's own run's, linked (convenience-map.py SCENARIO_SHARED): R5's Muni minutes and itineraries (transit-only.json),
the Muni legs and the pairs they were picked for, the measured waits and crowding, and the car in every step. The pairs
were picked against the fastest walk on any street, so the build exits if the scenario moves that walk.

THE FULL RUN (--full): every step of the period's chain (convenience-map-rerun.py's, less factors, extra-places and
paths, which read no comfort or only draw the page's routes), each routing its own car, into the same folder after
it is cleared, with the R5 caches copied in from the period's run so Muni isn't routed again from scratch (R5 reads
only the OSM and GTFS files, which a scenario doesn't touch, so --full checks which pairs are picked, not R5). Run the
fast run, keep its map.json, run --full, and compare the two files: they must be the same bytes.

Bryan, 2026-12-06: "Keep exact routes. Any other ways to make this faster? ... so that we can run future scenarios
with street changes and get an answer back quickly".
"""
import argparse
import concurrent.futures
import json
import os
import pathlib
import shutil
import subprocess
import sys
import time

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
C = "tools/travel/convenience-map.py"
W = "tools/travel/muni-actual-waits.py"
FAST = ["routes", "high", "nth", "assigned", "muniwalk"]   # side by side, then build
FULL = ["routes", "high", "nth", "assigned", "transit", "keys", "legs", "muniwalk", "adjust"]   # in order, then build
R5_CACHES = ["transit-only-matrix.pkl", "transit-only-itins.jsonl", "transit-only-walk.pkl", "muni-legs-itins.jsonl", "assigned-matrix.pkl"]
JVM_GB = 3


def base_dir(p):
    return ROOT / ("out/convenience-map" + ("" if p == "am" else "-periods/" + p))


def scen_dir(name, p):
    return ROOT / "out/convenience-map-scenarios" / name / p


def step_cmd(step, p, a, workers):
    py = [sys.executable, "-W", "ignore"]
    pr = [a.r5_python, "-W", "ignore"]
    per = [] if p == "am" else ["--period", p]
    sc = ["--scenario", a.scenario] + (["--scenario-full"] if a.full else [])
    r5 = ["--osm", a.osm, "--gtfs", a.gtfs, "--gtfs-sha", a.gtfs_sha or "", "--osm-timestamp", a.osm_timestamp or ""]
    out = os.path.relpath(scen_dir(a.name, p), ROOT)
    return {
        "routes": py + [C] + per + sc + ["--routes", "--workers", str(workers)],
        "high": py + [C] + per + sc + ["--high", "--workers", str(workers)],
        "nth": py + [C] + per + sc + ["--nth", "--workers", str(workers)],
        # the R5 matrix --assigned reads back is keyed by the OSM and GTFS bytes
        "assigned": (py + [C] + sc + ["--assigned", "--osm", a.osm, "--gtfs", a.gtfs, "--workers", str(workers),
                                      "--max-memory", "%dG" % JVM_GB]) if p == "am" else None,
        "transit": pr + [C] + per + sc + ["--transit-only"] + r5 + ["--gtfs-fetched", a.gtfs_fetched or "",
                                                                  "--workers", str(a.r5_workers), "--max-memory", "%dG" % JVM_GB],
        "keys": py + [W] + per + ["--scenario", a.scenario, "--keys"],
        "legs": pr + [C] + per + sc + ["--muni-legs", "--legs-keys", out + "/muni-legs-keys.json"] + r5 +
                ["--workers", str(a.r5_workers), "--max-memory", "%dG" % JVM_GB],
        "muniwalk": py + [C] + per + sc + ["--muni-walk", "--workers", str(workers)],
        "adjust": py + [W] + per + ["--scenario", a.scenario, "--gtfs", a.gtfs],
        "build": py + [C] + per + sc,
    }[step]


def run(p, step, cmd, log_dir):
    t = time.time()
    with open(log_dir / ("%s-%s.log" % (p, step)), "w") as f:
        f.write("$ %s\n" % " ".join(cmd))
        f.flush()
        ok = subprocess.run(cmd, cwd=ROOT, stdout=f, stderr=subprocess.STDOUT).returncode == 0
    s = time.time() - t
    print("%s %s %s %ds" % (p, step, "OK" if ok else "FAILED", s), flush=True)
    return ok


def period(p, a, log_dir):
    """One period's run; True when every step passed."""
    t0 = time.time()
    if a.full:
        d = scen_dir(a.name, p)
        shutil.rmtree(d, ignore_errors=True)
        d.mkdir(parents=True)
        for f in R5_CACHES:   # Muni's caches, keyed by their inputs, so the R5 steps reroute only what changed
            if (base_dir(p) / f).exists():
                shutil.copy2(base_dir(p) / f, d / f)
        for step in FULL:
            cmd = step_cmd(step, p, a, a.cores)
            if cmd is not None and not run(p, step, cmd, log_dir):
                return False
    else:
        shutil.rmtree(scen_dir(a.name, p), ignore_errors=True)   # nothing from an earlier run stands in for a link
        steps = [s for s in FAST if step_cmd(s, p, a, 1) is not None]
        w = max(1, a.cores // 2)   # the steps are mostly one-core loading, then a pool each
        with concurrent.futures.ThreadPoolExecutor(len(steps)) as pool:
            oks = list(pool.map(lambda s: run(p, s, step_cmd(s, p, a, w), log_dir), steps))
        if not all(oks):
            return False
    ok = run(p, "build", step_cmd("build", p, a, a.cores), log_dir)
    print("%s scenario %s in %ds" % (p, "OK" if ok else "FAILED", time.time() - t0), flush=True)
    if ok:
        subprocess.run([sys.executable, W, "--compare", str(base_dir(p) / "map.json"),
                        str(scen_dir(a.name, p) / "map.json")], cwd=ROOT)
    return ok


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("scenario", help="the scenario's JSON file")
    ap.add_argument("--periods", default="am")
    ap.add_argument("--cores", type=int, default=os.cpu_count())
    ap.add_argument("--full", action="store_true", help="every step, each routing its own car (the check run)")
    ap.add_argument("--osm", required=True)
    ap.add_argument("--gtfs", required=True)
    ap.add_argument("--gtfs-sha")
    ap.add_argument("--gtfs-fetched")
    ap.add_argument("--osm-timestamp")
    ap.add_argument("--r5-python", default=sys.executable)
    ap.add_argument("--r5-workers", type=int, default=6)
    ap.add_argument("--logs", default="scratch/runs/convenience-map-scenario")
    a = ap.parse_args()
    if a.full and not (a.gtfs_sha and a.gtfs_fetched and a.osm_timestamp):
        ap.error("--full routes Muni again: give --gtfs-sha, --gtfs-fetched and --osm-timestamp")
    a.scenario = os.path.abspath(a.scenario)
    a.name = json.load(open(a.scenario, encoding="utf-8"))["name"]
    a.osm, a.gtfs = os.path.abspath(os.path.expanduser(a.osm)), os.path.abspath(os.path.expanduser(a.gtfs))
    os.environ["PYTHONHASHSEED"] = "0"
    periods = [p for p in a.periods.split(",") if p]
    log_dir = (ROOT / a.logs) if not os.path.isabs(a.logs) else pathlib.Path(a.logs)
    log_dir.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    a.cores = max(1, a.cores // len(periods))
    with concurrent.futures.ThreadPoolExecutor(len(periods)) as pool:
        oks = list(pool.map(lambda p: period(p, a, log_dir), periods))
    print("all periods %s in %ds" % ("OK" if all(oks) else "FAILED", time.time() - t0), flush=True)
    sys.exit(0 if all(oks) else 1)


if __name__ == "__main__":
    main()
