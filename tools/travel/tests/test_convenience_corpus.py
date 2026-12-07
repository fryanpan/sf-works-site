#!/usr/bin/env python3
"""The convenience map's trip corpus: about 150 home-to-place trips checked against the published map
(site/data/convenience-map/data.json and the route files its routes.json points at).

The trips are in convenience-corpus.json beside this file: every trip type, every supervisor district, short and long
trips, homes on hills and on the flat, and the trips Bryan reported on 2026-12-06 ("Can you create a corpus of trips
and sanity check? ... add these trips to automated testing"). Each trip runs the generic checks below, plus the
expectations its own "expect" lists.

    python3 tools/travel/tests/test_convenience_corpus.py
    CM_ROUTES=<unpacked routes/ folder> python3 tools/travel/tests/test_convenience_corpus.py
    python3 tools/travel/tests/test_convenience_corpus.py --report     # every failing check, open or not

The route checks need the route files. Without CM_ROUTES the test downloads the release archive routes.json names
into site/.cache/convenience-routes/ (the cache the site build uses), checks its SHA-256 and reads the corpus's
blocks out of it. With no network and no cache, the route checks are skipped and say so.

KNOWN GAPS. A check that fails on today's data and is listed in the fixture's "open" table, under the trip's id, is a
known gap: it is reported and doesn't fail the run. When a fix makes it pass, the run fails until the entry is taken
out of "open", so a fixed gap can't quietly come back. Any failure not in "open" fails the run.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import hashlib  # noqa: E402
import json  # noqa: E402
import math  # noqa: E402
import os  # noqa: E402
import tarfile  # noqa: E402
import urllib.request  # noqa: E402

from lib import paths  # noqa: E402

FIX = json.loads((pathlib.Path(__file__).with_name("convenience-corpus.json")).read_text())
D = json.loads((ROOT / "site/data/convenience-map/data.json").read_text())
PTR = ROOT / "site/data/convenience-map/routes.json"
KINDS = [k for k, _l in D["kinds"]]
MI = {m: i for i, m in enumerate(D["modes"])}
GIX = {g: i for i, g in enumerate(D["geoid"])}
LIMIT = D["params"]["limit_min"]
WALK_FPM = D["params"]["walk_fpm"]
SPREAD = ("work", "high")
# Stanyan St's centerline (site/data/street-roles/streets.json), south to north: the east edge of Golden Gate Park
# proper, east of it the Panhandle. It runs from -122.4526 at Parnassus to -122.4549 at McAllister, so one longitude
# would put Kezar Stadium's corner of the park east of it.
STANYAN = [(-122.45257, 37.76451), (-122.45295, 37.76637), (-122.45335, 37.76825), (-122.45373, 37.7701),
           (-122.45408, 37.77193), (-122.45429, 37.7729), (-122.45464, 37.77465), (-122.45485, 37.77568)]


def east_of_stanyan(lon, lat):
    """True when (lon, lat) is east of Stanyan St at that latitude (the line's end longitudes past its ends)."""
    if lat <= STANYAN[0][1]:
        return lon > STANYAN[0][0]
    for (x0, y0), (x1, y1) in zip(STANYAN, STANYAN[1:]):
        if lat <= y1:
            return lon > x0 + (x1 - x0) * (lat - y0) / (y1 - y0)
    return lon > STANYAN[-1][0]
FT_PER_DEG_LAT, FT_PER_DEG_LON = 364000.0, 288200.0   # at SF's latitude


def ft(a, b):
    return math.hypot((a[0] - b[0]) * FT_PER_DEG_LON, (a[1] - b[1]) * FT_PER_DEG_LAT)


def routes():
    """{block index: unpacked route file} for the corpus's blocks, or None with the reason."""
    want = sorted({GIX[t["geoid"]] for t in FIX["trips"] if t["geoid"] in GIX})
    PK = paths.load("convenience-routes-pack.py", "convenience_routes_pack")
    if os.environ.get("CM_ROUTES"):
        d = pathlib.Path(os.environ["CM_ROUTES"])
        return {i: PK.unpack(json.loads((d / ("%d.json" % i)).read_text())) for i in want}, None
    if not PTR.exists():
        return None, "no routes.json"
    P = json.loads(PTR.read_text())
    cache = ROOT / "site/.cache/convenience-routes"
    f = cache / pathlib.Path(P["url"]).name
    blob = f.read_bytes() if f.exists() else None
    if blob is None or hashlib.sha256(blob).hexdigest() != P["sha256"]:
        try:
            with urllib.request.urlopen(P["url"], timeout=120) as r:
                blob = r.read()
        except Exception as e:   # no network: the data checks still run
            return None, "couldn't download %s (%s)" % (P["url"], e)
        if hashlib.sha256(blob).hexdigest() != P["sha256"]:
            raise SystemExit("CHECK FAILED: %s doesn't match routes.json's SHA-256" % P["url"])
        cache.mkdir(parents=True, exist_ok=True)
        f.write_bytes(blob)
    out = {}
    with tarfile.open(f, "r:gz") as tf:
        for i in want:
            out[i] = PK.unpack(json.loads(tf.extractfile("routes/%d.json" % i).read()))
    return out, None


def drawn(rec, m):
    """The route the page draws for walk_c or bike_c: for bike_c the most comfortable ride within 1.25x the shortest
    (bike_m, a route or the name of one) when the file has it, else the mode's own route, or the any-street route
    when the file has none (the page's noTier case)."""
    if m == "bike_c" and rec.get("bike_m"):
        bm = rec["bike_m"]
        return rec.get(bm) if isinstance(bm, str) else bm
    return rec.get(m) or rec.get(m[:-2])


def line_pts(r):
    out = []
    for seg in (r or {}).get("l", []):
        out += [(seg[j], seg[j + 1]) for j in range(1, len(seg) - 1, 2)]
    return out


def near_any(pl, targets, within):
    return any(ft(p, t[:2]) <= within for p in pl for t in targets)


def check_trip(t, R):
    """[(check name, passed, detail)] for one trip; a check that can't run (no route files) isn't listed."""
    out = []
    bi = GIX.get(t["geoid"])
    if bi is None:
        return [("block_published", False, "geoid not in data.json")]
    x = D["rows"][bi][KINDS.index(t["kind"])]
    out.append(("row", x is not None and (t["kind"] in SPREAD or x[MI["car"]] is not None), str(x and x[:6])))
    if x is None:
        return out
    v = {m: x[MI[m]] for m in MI}
    lim = LIMIT if t["kind"] != "work" else 1e9
    bad = [m for m, a in v.items() if a is not None and not (0 <= a <= lim + 20)]
    out.append(("times_in_range", not bad, str(bad)))
    out.append(("comfortable_not_faster",
                all(v[m + "_c"] is None or v[m] is None or v[m + "_c"] >= v[m] - 0.15 for m in ("walk", "bike")), str(v)))
    if t["kind"] in SPREAD:
        return out
    out.append(("bike_timed", v["bike"] is not None and v["bike_c"] is not None, str(v)))
    rec = R.get(bi, {}).get(t["kind"]) if R is not None else None
    if R is not None:
        P = {p[0]: p for p in R[bi].get("_p", {}).get(t["kind"], [])}
        # a walk is blank only when even a straight line to the place it routes to is near the hour
        w = rec.get("walk") or rec.get("bike")
        if w and w.get("d") in P and v["walk"] is None:
            crow = ft(t["home"], P[w["d"]][1:3])
            out.append(("walk_timed", crow / WALK_FPM > 0.8 * LIMIT, "walk blank, %.0f min straight-line walk" % (crow / WALK_FPM)))
        # a Muni trip with a route on file has a time (the 70%-tier walk legs blank it otherwise)
        out.append(("transit_timed", rec.get("transit") is None or v["transit"] is not None,
                    "Muni route on file, transit %s" % v["transit"]))
        # a comfortable ride has a route to draw: bike_m (the most comfortable ride within 1.25x the shortest), or
        # in a file from before bike_m, the comfort band's own route
        out.append(("bike_route_is_timed_ride", v["bike_c"] is None or v["bike_c"] == v["bike"] or "bike_c" in rec
                    or bool(rec.get("bike_m")),
                    "bike %s, bike_c %s, route file has %s" % (v["bike"], v["bike_c"], sorted(k for k in rec if k != "_p"))))
        if t["kind"] == "ggp":
            east = [m for m in ("walk", "walk_c", "bike", "bike_c", "car", "transit")
                    if rec.get(m) and rec[m].get("d") in P and east_of_stanyan(*P[rec[m]["d"]][1:3])]
            out.append(("ggp_west_of_stanyan", not east, "ends in the Panhandle: %s" % east))
    e = t.get("expect", {})
    if "muni_shown" in e:
        out.append(("muni_shown", v["transit"] is not None and (v["walk"] is None or v["transit"] <= v["walk"]),
                    "transit %s, walk %s" % (v["transit"], v["walk"])))
    if R is not None:
        bl = line_pts(drawn(rec, "bike_c"))
        for key in sorted(e):
            if key.startswith("bike_via_any"):
                out.append((key, near_any(bl, e[key], 150), "via one of " + "; ".join(p[2] for p in e[key])))
            if key == "bike_avoid":
                out.append((key, not near_any(bl, e[key], 100), "avoids " + "; ".join(p[2] for p in e[key])))
    return out


def main():
    R, why = routes()
    if R is None:
        print("route checks skipped: %s" % why)
    report = "--report" in sys.argv
    opened = FIX.get("open", {})
    failures, known, fixed, n = [], 0, [], 0
    for t in FIX["trips"]:
        op = opened.get(t["id"], {})
        for name, ok, detail in check_trip(t, R):
            n += 1
            if not ok and name in op:
                known += 1
                if report:
                    print("open  %-34s %-26s %s [%s]" % (t["id"], name, detail, op[name]))
            elif not ok:
                failures.append("%s %s: %s" % (t["id"], name, detail))
            elif name in op and R is not None:
                fixed.append("%s %s (gap %s)" % (t["id"], name, op[name]))
    print("%d trips, %d checks: %d known gaps open, %d new failures, %d gaps fixed" % (
        len(FIX["trips"]), n, known, len(failures), len(fixed)))
    for f in failures:
        print("FAIL  " + f)
    for f in fixed:
        print("FIXED " + f + ": take it out of convenience-corpus.json's open table")
    sys.exit(1 if failures or fixed else 0)


if __name__ == "__main__":
    main()
