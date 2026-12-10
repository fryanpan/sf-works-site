#!/usr/bin/env python3
"""Asks Google Routes for drive and bike times on a sample of SF home-to-school trips, to check the school sim's.

    GOOGLE_ROUTES_KEY=... python3 -I tools/school-trips/google-routes/google-routes-school-check.py N MODE BELL DAY

  N     trips to ask for
  MODE  drive (with traffic) or bike (Google gives no traffic for bikes)
  BELL  dropoff or pickup. Each trip leaves so the sim's version of it arrives 5 minutes before that bell.
  DAY   the school day the trips leave on, YYYY-MM-DD, in the future: Google gives no traffic for past departures

Reads out/school-sim/blocks.json (gitignored; tools/school-trips/school-sim.py writes it), out/school-sim/schools.json
and the census block points. Appends to research/school-trips-2026-10/google-check/results-<MODE>-<BELL>.jsonl, which
is gitignored: Google's answers stay out of this repo. A rerun asks only for the trips the file lacks. The sample is
drawn by students with a fixed seed, so the same blocks.json gives the same trips. See README.md beside this file.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import ast, datetime as dt, json, os, random, time, urllib.error, urllib.request, zoneinfo  # noqa: E401,E402

OUT_DIR = os.path.join(paths.ROOT, "research", "school-trips-2026-10", "google-check")
BLOCKS = os.path.join(paths.ROOT, "out", "school-sim", "blocks.json")
SCHOOLS = os.path.join(paths.ROOT, "out", "school-sim", "schools.json")
POINTS = os.path.join(paths.ROOT, "data", "extract", "census-blocks", "2020.json")
URL = "https://routes.googleapis.com/directions/v2:computeRoutes"
SEED = 20261008
CAR_FIXED_MIN, CAR_MPH = 3.0, 13.4
BIKE_FIXED_MIN, BIKE_MPH = 1.0, 10.0
PACIFIC = zoneinfo.ZoneInfo("America/Los_Angeles")


def read(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def bell_of(school, band, bell):
    r = school["ranges"]
    r = (ast.literal_eval(r) if isinstance(r, str) else r) or {}
    g = r.get(band) or (list(r.values())[0] if r else None)
    return g.get(bell) if g else None


def main():
    if len(sys.argv) != 5 or sys.argv[2] not in ("drive", "bike") or sys.argv[3] not in ("dropoff", "pickup"):
        sys.exit(__doc__)
    n, mode, bell, day = int(sys.argv[1]), sys.argv[2], sys.argv[3], dt.date.fromisoformat(sys.argv[4])
    if day <= dt.datetime.now(PACIFIC).date():
        sys.exit("google-routes-school-check: %s isn't in the future, and Google gives no traffic for past departures" % day)
    key = os.environ.get("GOOGLE_ROUTES_KEY")
    if not key:
        sys.exit("google-routes-school-check: set GOOGLE_ROUTES_KEY in the environment (README.md beside this script says how)")
    if not os.path.exists(BLOCKS):
        sys.exit("google-routes-school-check: no out/school-sim/blocks.json; run tools/school-trips/school-sim.py first")

    b = read(BLOCKS)
    c = b["columns"]
    schools = {s["cds"]: s for s in read(SCHOOLS)["schools"]}
    points = {r["geoid"]: (r["lon"], r["lat"]) for r in read(POINTS)["records"]}

    def row(i):
        """(school, grade band, bell time, home point) of row i, or None when one of them isn't known."""
        s = schools.get(b["schools"][c["school"][i]])
        band = c["band"][i] if isinstance(c["band"][i], str) else None
        o = points.get(b["geoids"][c["block"][i]])
        t = bell_of(s, band, bell) if s else None
        return (s, band, t, o) if t and o else None

    idx = [i for i in range(len(c["block"])) if c["students"][i] > 0]
    weights = [c["students"][i] for i in idx]
    usable = sum(1 for i in idx if row(i))
    if n > usable:
        sys.exit("google-routes-school-check: %d trips asked for, %d to draw from" % (n, usable))
    rng = random.Random(SEED)
    picked = []
    while len(picked) < n:
        i = rng.choices(idx, weights)[0]
        if i not in picked and row(i):
            picked.append(i)

    os.makedirs(OUT_DIR, exist_ok=True)
    out = os.path.join(OUT_DIR, "results-%s-%s.jsonl" % (mode, bell))
    done = set()
    if os.path.exists(out):
        with open(out, encoding="utf-8") as f:
            done = {json.loads(line)["row"] for line in f if line.strip()}
    asked = 0
    with open(out, "a", encoding="utf-8") as f:
        for i in picked:
            if i in done:
                continue
            s, band, t, o = row(i)
            moving = max(c["carMin"][i] - CAR_FIXED_MIN, 0) if mode == "drive" else max(c["bikeMin"][i] - BIKE_FIXED_MIN, 0)
            arrive = dt.datetime.combine(day, dt.time.fromisoformat(t), PACIFIC) - dt.timedelta(minutes=5)
            depart = (arrive - dt.timedelta(minutes=moving)).astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            body = {"origin": {"location": {"latLng": {"latitude": o[1], "longitude": o[0]}}},
                    "destination": {"location": {"latLng": {"latitude": float(s["lat"]), "longitude": float(s["lon"])}}},
                    "departureTime": depart}
            body.update({"travelMode": "DRIVE", "routingPreference": "TRAFFIC_AWARE"} if mode == "drive" else {"travelMode": "BICYCLE"})
            req = urllib.request.Request(URL, json.dumps(body).encode(), {
                "Content-Type": "application/json", "X-Goog-Api-Key": key,
                "X-Goog-FieldMask": "routes.duration,routes.staticDuration,routes.distanceMeters"})
            try:
                with urllib.request.urlopen(req, timeout=30) as resp:
                    r = json.load(resp)
            except urllib.error.HTTPError as e:
                sys.exit("google-routes-school-check: HTTP %d after %d requests: %s" % (e.code, asked, e.read()[:300].decode(errors="replace")))
            asked += 1
            rt = (r.get("routes") or [{}])[0]
            minutes = lambda k: round(int(rt[k].rstrip("s")) / 60, 2) if rt.get(k) else None  # noqa: E731
            f.write(json.dumps({
                "row": i, "school": s["name"], "band": band, "bellTime": t, "depart": depart, "mode": mode, "bell": bell,
                "simCarMin": c["carMin"][i], "simBikeMin": c["bikeMin"][i], "simMovingMin": round(moving, 2), "walkMin": c["walkMin"][i],
                "gMin": minutes("duration"), "gStaticMin": minutes("staticDuration"), "gMeters": rt.get("distanceMeters"),
                "simMeters": round(moving / 60 * (CAR_MPH if mode == "drive" else BIKE_MPH) * 1609.344)}) + "\n")
            f.flush()
            time.sleep(0.05)
    print("asked Google for %d trips; %s has %d" % (asked, os.path.relpath(out, paths.ROOT), len(done) + asked))


if __name__ == "__main__":
    main()
