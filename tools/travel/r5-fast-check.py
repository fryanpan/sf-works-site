#!/usr/bin/env python3
"""Times convenience-map.py's Muni itineraries with and without lib/r5_fast.py on a sample of real pairs, and checks the answers match pair by pair.

    # the pairs: convenience-map.py --transit-only ... --jobs-out pm-jobs.json (the period's pairs; routes the matrix
    # if it isn't cached, then stops)
    python tools/travel/r5-fast-check.py run --jobs pm-jobs.json --osm sf.osm.pbf --gtfs muni.zip --sample 600 \
        --workers 8 --mode orig --out orig.json
    python tools/travel/r5-fast-check.py run ... --mode fast --out fast.json
    python tools/travel/r5-fast-check.py compare orig.json fast.json
    python tools/travel/r5-fast-check.py window --jobs ... --sample 300 --windows 60,30,20,10   # coarser windows' error

run writes {key: _itins() result} and the wall time; compare exits 1 unless every pair's minutes and legs are equal.
window reruns the fast itineraries with shorter departure windows from the same start and reports each one's minutes
and time against the full window's. On 800 PM-peak pairs (2026-12-05, 16 workers), a 10-minute window took 238 s
against the hour's 75 s and moved 96% of the medians (p95 4 minutes): R5's McRaptor costs more per pair on a short
window, so fewer departures is no way to save time.
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
import argparse  # noqa: E402
import concurrent.futures  # noqa: E402
import datetime as dt  # noqa: E402
import importlib.util  # noqa: E402
import json  # noqa: E402
import multiprocessing  # noqa: E402
import statistics  # noqa: E402
import time  # noqa: E402

CM = None


def _cm():
    global CM
    if CM is None:
        spec = importlib.util.spec_from_file_location("convenience_map", pathlib.Path(__file__).with_name("convenience-map.py"))
        CM = importlib.util.module_from_spec(spec)
        argv, sys.argv = sys.argv, ["convenience-map.py"]
        spec.loader.exec_module(CM)
        sys.argv = argv
    return CM


def _init(osm, gtfs, depart, mode, window, threads):
    from lib import r5_fast, r5_inputs
    if mode == "nojni":
        r5_fast.no_jni_check()
    import r5py
    if threads:
        from r5py.r5.detailed_itineraries import DetailedItineraries
        DetailedItineraries.NUM_THREADS = r5_fast.THREADS = threads   # r5py's own itineraries, and the fast ones
    cm = _cm()
    if mode in ("fast", "nojni"):
        r5_fast.patch()
        r5_fast.fast_router()
        r5_fast.STAY_ON = False   # the check is that the speed-up gives r5py's own answers; stay_on() changes them
    cm.W["r5_orig"] = mode == "orig"
    cm.W.update(net=r5_inputs.network(osm, [gtfs]), depart=dt.datetime.fromisoformat(depart),
                **({"legs_window": window} if window else {}))


def _job(chunk):
    return _cm()._itins(chunk)


def sample(jobs, n):
    return jobs[::max(1, len(jobs) // n)][:n] if n else jobs


def route(a, jobs, mode, window):
    t0 = time.time()
    pool = concurrent.futures.ProcessPoolExecutor(a.workers, mp_context=multiprocessing.get_context("spawn"),
                                                  initializer=_init, initargs=(a.osm, a.gtfs, a.depart, mode, window, a.threads))
    list(pool.map(_job, [jobs[:1] for _ in range(a.workers)]))   # every worker's network built before the clock starts
    t1 = time.time()
    got = {}
    for r in pool.map(_job, [jobs[s:s + a.step] for s in range(0, len(jobs), a.step)]):
        got.update(r)
    pool.shutdown()
    return got, time.time() - t1, t1 - t0


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("what", choices=["run", "compare", "window"])
    ap.add_argument("files", nargs="*")
    ap.add_argument("--jobs")
    ap.add_argument("--osm")
    ap.add_argument("--gtfs")
    ap.add_argument("--sample", type=int, default=600)
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--step", type=int, default=25)
    ap.add_argument("--threads", type=int, help="pairs routed at once per worker (default: half the cores for --mode orig, "
                                                  "lib/r5_fast.py THREADS for the others)")
    ap.add_argument("--mode", choices=["orig", "fast", "nojni"], default="fast")
    ap.add_argument("--windows", default="60,30,20,10")
    ap.add_argument("--out")
    a = ap.parse_args()
    if a.what == "compare":
        x, y = (json.load(open(f)) for f in a.files)
        bad = [k for k in x["got"] if x["got"][k] != y["got"].get(k)]
        print("%d pairs, %d differ; %s %.0fs (%.1f a second), %s %.0fs (%.1f a second)" % (
            len(x["got"]), len(bad), x["mode"], x["seconds"], len(x["got"]) / x["seconds"],
            y["mode"], y["seconds"], len(y["got"]) / y["seconds"]))
        for k in bad[:5]:
            print(" ", k, json.dumps(x["got"][k])[:300], "|", json.dumps(y["got"].get(k))[:300])
        sys.exit(1 if bad or set(x["got"]) != set(y["got"]) else 0)
    J = json.load(open(a.jobs))
    a.depart = J["depart"]
    jobs = [tuple(j) for j in sample(J["jobs"], a.sample)]
    if a.what == "run":
        got, secs, setup = route(a, jobs, a.mode, None)
        print("%s: %d pairs in %.0fs (%.1f a second, %d workers, %s threads; network setup %.0fs)" % (
            a.mode, len(got), secs, len(got) / secs, a.workers, a.threads, setup))
        json.dump({"mode": a.mode, "seconds": secs, "workers": a.workers, "got": got}, open(a.out, "w"))
        return
    full = None
    rows = []
    for w in [int(x) for x in a.windows.split(",")]:
        got, secs, _s = route(a, jobs, "fast", w)
        if full is None:
            full = got
        d = [got[k]["min"] - full[k]["min"] for k in full if full[k] and got.get(k)]
        lost = sum(1 for k in full if full[k] and not got.get(k))
        d_abs = sorted(abs(x) for x in d)
        rows.append({"window": w, "seconds": secs, "pairs": len(d), "lost": lost,
                     "moved": sum(1 for x in d if x) / max(1, len(d)),
                     "mean": statistics.fmean(d) if d else 0, "median_abs": statistics.median(d_abs) if d else 0,
                     "p95_abs": d_abs[int(0.95 * (len(d_abs) - 1))] if d else 0, "max_abs": d_abs[-1] if d else 0,
                     "got": got})
        print("window %3d min: %.0fs, %d pairs, %d lost, %.0f%% moved, mean %+.2f, median |d| %.1f, p95 |d| %.1f, max %.1f" % (
            w, secs, len(d), lost, 100 * rows[-1]["moved"], rows[-1]["mean"], rows[-1]["median_abs"], rows[-1]["p95_abs"],
            rows[-1]["max_abs"]), flush=True)
    if a.out:
        json.dump(rows, open(a.out, "w"))


if __name__ == "__main__":
    main()
