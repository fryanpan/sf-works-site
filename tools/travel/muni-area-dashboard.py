#!/usr/bin/env python3
"""The Muni area dashboard: for each census tract, Analysis Neighborhood and supervisor district, the commute and the high school trip by Muni on a weekday morning, with the people who make them, the share whose Muni trip is convenient against driving, the minutes door to door as Muni runs, the delay over the schedule and the share of the bus ride on a full bus; writes out/muni-area-dashboard/ (trips.json.gz, kpis.json) and a review page at <scratch>/embeds/muni-area-dashboard/index.html.

    # on the VM: the pairs still to route, then R5 for them (convenience-map.py), then the trip table
    python tools/travel/muni-area-dashboard.py --plan plan-keys.json --legs muni-legs.json
    python tools/travel/convenience-map.py --muni-legs --legs-keys plan-keys.json --osm sf.osm.pbf --gtfs muni.zip ...
    python tools/travel/muni-area-dashboard.py --trips --legs muni-legs.json muni-legs-plan.json --gtfs muni.zip
    # light: the indicators (lib/area_kpis.py) and the page
    python tools/travel/muni-area-dashboard.py
    python tools/travel/muni-area-dashboard.py --check

Bryan, 2026-12-05, on the Muni dashboard: "do you think you can assess accurately average muni commute trip time by
census tract and crowding experienced (percent of trip standing room only) and delay so we have a sense for how it
feels like from different places? And if I click on a census tract give me details about why the measures look the way
they do". Then, the same day: "The purpose here is to turn transit planning from a corridor based activity to a
community one. So please prototype a area based dashboard that shows key performance indicators for commute and trip
to high school. And then an area based scenario planner that tries to increase the number of people with a convenient
trip vs driving using Muni changes."

The indicators and the Muni they're computed on are lib/area_kpis.py's (its docstring defines each), so a scenario
planner calls the same compute() with changed lines. This script makes the trip table it reads, from the convenience
map's files (tools/travel/convenience-map.py, out/convenience-map/):

WORK  Each LODES 2023 SF-to-SF commute pair between block groups with different network corners (routes.json "work",
  site/data/street-roles/commutes.json), n its commuters. Car: the convenience map's, drive plus the work end's MTC
  terminal time plus the home end's, here the block group's population-weighted mean over its blocks.
HIGH SCHOOL  Each block and each SFUSD high school its zip sends 9-12 students to (high-schools.json), n the zip's
  students there shared by the block's residents, as convenience-map.py does. Car: drive plus the home end's terminal
  (muni-actual-waits.py keys()).
MUNI  Every pair's minutes on the schedule are the convenience map's (transit-only.json, R5's median over departures
  every minute from 8:00 to 8:59 AM, door to door; none past 60 minutes). The itinerary behind them, which names the
  lines for the delay, the standing share and the split (convenience-map.py --muni-legs), exists for the pairs the
  convenience map routed, those where Muni can compete with the car (muni-actual-waits.py --keys: within 1.5x for
  work, 2x for school, on the schedule), and this script routes one in SAMPLE_WORK or SAMPLE_HIGH of the rest by a hash
  of the pair (sample_weights()), weighted up to each tract's people (post-stratification). Each bus ride is matched
  to SFMTA's GTFS stops and direction (muni-actual-waits.py's Gtfs), and its stops written as SFMTA stop codes, the
  key the crowding files use.
AREAS  Tract: the home's 2020 tract. Neighborhood: DataSF's Analysis Neighborhood for the tract (sevw-6tgi, via
  site/data/neighborhood-travel.json). District: the supervisor district holding each home block's centre
  (site/data/supervisor-districts.json), a block group's people split by its blocks' residents.

Checks (a failure exits 1 and keeps the old files): every routed pair has an itinerary (at least MIN_ITIN of those
asked); at least MIN_MATCH of bus rides matched to stops; people per kind equal the convenience map's (commuters
leaving their block group, high school students); each level's people sum to the city's; shares in 0..1; real minus
scheduled equals delay. Idempotent: no run date, rounded, keys sorted.
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
from lib import area_kpis as K  # noqa: E402
import argparse
import collections
import datetime as dt
import gzip
import json
import os
import csv
import io
import subprocess
import zipfile
import zlib

ROOT = pathlib.Path(paths.ROOT)
OUT = ROOT / "out" / "muni-area-dashboard"
TRIPS = OUT / "trips.json.gz"
KPIS = OUT / "kpis.json"
CM = ROOT / "out" / "convenience-map"
NT = ROOT / "site/data/neighborhood-travel.json"
SD = ROOT / "site/data/supervisor-districts.json"
BLOCKS = ROOT / "data/extract/census-blocks/2020.json"
CROWD_DAYS = ROOT / "data/muni-ewt/optimizer/crowding_levels.json"
SAMPLE_WORK = 10
SAMPLE_HIGH = 10
MIN_ITIN = 0.97
MIN_MATCH = 0.95
STEP = 1e5


def read(p):
    with open(p) as f:
        return json.load(f)


def pairs_of(cm):
    """(work pairs [(o, w, n)], high pairs [(block, school, students)]) in the convenience map's order."""
    R, HS, M = read(cm / "routes.json"), read(cm / "high-schools.json"), read(cm / "map.json")
    pop = M["pop"]
    zpop = collections.Counter()
    for b, z in enumerate(HS["block_zip"]):
        zpop[z] += pop[b]
    high = []
    for b in range(len(M["geoid"])):
        z = HS["block_zip"][b]
        for j, n in HS["zips"].get(z or "", []):
            high.append((b, j, n * pop[b] / zpop[z] if zpop[z] else 0.0))
    return [tuple(p) for p in R["work"]["pairs"]], high


def sampled(key, every):
    """Whether a pair is in the 1-in-every sample: by a hash of its key, so the sample doesn't follow the order of a
    home's destinations (an index sample picked the same schools block after block, since a zip's school list repeats)."""
    return zlib.crc32(key.encode()) % every == 0


def sample_weights(work, high, TO, keyed):
    """{key: stratum} for the pairs with a Muni minute that are routed ("w|i", "h|b|j", muni-legs.json's keys): "k"
    routed by the convenience map (keyed: the pairs where Muni is within the cut of the car on the schedule), "s" one
    in SAMPLE_WORK (work) or SAMPLE_HIGH (school) of the rest. Every pair's door-to-door minutes and verdict come from
    transit-only.json without an itinerary; the sample serves only the figures that need one (lib/area_kpis.py), and
    trip_table() weights each tract's routed pairs of a stratum up to the stratum's people there (post-stratification)."""
    out = {}
    for i, _p in enumerate(work):
        k = "w|%d" % i
        if TO["work"][i] is not None:
            out[k] = "k" if k in keyed else ("s" if sampled(k, SAMPLE_WORK) else None)
    for b, j, _n in high:
        k = "h|%d|%d" % (b, j)
        if TO["high"][b][j] is not None:
            out[k] = "k" if k in keyed else ("s" if sampled(k, SAMPLE_HIGH) else None)
    return {k: v for k, v in out.items() if v}


def matrix_min(t):
    """transit-only.json's minute as the convenience map reads it (convenience-map.py tpair()): a whole minute is
    taken at its midpoint."""
    if t is None:
        return None
    return t + 0.5 if float(t).is_integer() else t


def legs_of(files, TO):
    """{"w|i" or "h|b|j": itinerary} from convenience-map.py --muni-legs files, the first file's wins."""
    out = {}
    for f in files:
        L = read(f)
        if L["params"]["gtfs_sha256"] != TO["params"]["gtfs_sha256"] or L["params"]["departure"] != TO["params"]["departure"]:
            sys.exit("CHECK FAILED: %s was routed on another feed or departure than transit-only.json" % f)
        for k, v in L.get("work", {}).items():
            out.setdefault("w|" + k, v)
        for k, v in L.get("high", {}).items():
            out.setdefault("h|" + k, v)
    return out


def areas():
    """tract -> hood, block geoid -> district, and block group -> [[district, share of residents]]."""
    NTD = read(NT)
    hood = {g: NTD["hoods"][h] for g, h in zip(NTD["geoid"], NTD["hood"])}
    import shapely
    import shapely.prepared
    from shapely.geometry import shape
    sd = read(SD)
    polys = [(d["district"], shapely.prepared.prep(shape({"type": "MultiPolygon", "coordinates": d["coords"]})))
             for d in sd["districts"]]
    bd, bgp = {}, collections.defaultdict(collections.Counter)
    for r in read(BLOCKS)["records"]:
        pt = shapely.Point(r["lon"], r["lat"])
        d = next((k for k, p in polys if p.covers(pt)), None)
        bd[r["geoid"]] = d
        if d is not None and r["pop"]:
            bgp[r["geoid"][:12]][d] += r["pop"]
    bgd = {g: [[d, round(n / sum(c.values()), 4)] for d, n in sorted(c.items())] for g, c in bgp.items()}
    return hood, bd, bgd


def trip_table(a):
    """The trips lib/area_kpis.py reads (its docstring), with the coverage counts."""
    MAW = paths.load("muni-actual-waits.py", "muni_actual_waits")
    TO, R, HM, M, HS = (read(a.transit_only), read(CM / "routes.json"), read(CM / "high.json"), read(CM / "map.json"),
                        read(CM / "high-schools.json"))
    C = read(ROOT / "site/data/street-roles/commutes.json")
    if TO["params"]["gtfs_sha256"] != MAW.sha16(a.gtfs):
        sys.exit("CHECK FAILED: --gtfs is not the feed transit-only.json was routed on")
    work, high = pairs_of(CM)
    LG = legs_of(a.legs, TO)
    keyed = {"w|" + k for k in read(a.legs[0]).get("work", {})} | {"h|" + k for k in read(a.legs[0]).get("high", {})}
    W = sample_weights(work, high, TO, keyed)
    G = MAW.Gtfs(a.gtfs, dt.date.fromisoformat(TO["params"]["departure"][:10]))
    with zipfile.ZipFile(a.gtfs) as z:   # the crowding files key stops by SFMTA's stop code, GTFS stop_times by stop_id
        code = {r["stop_id"]: r.get("stop_code") or r["stop_id"]
                for r in csv.DictReader(io.TextIOWrapper(z.open("stops.txt"), "utf-8-sig"))}
    hood, bd, bgd = areas()
    geoid, pop, tor = M["geoid"], M["pop"], HM["t_orig"]
    bg_tor = collections.defaultdict(lambda: [0.0, 0.0])
    for b, g in enumerate(geoid):
        bg_tor[g[:12]][0] += pop[b] * tor[b]
        bg_tor[g[:12]][1] += pop[b]
    schools = [s[0] for s in HS["schools"]]
    cov = collections.Counter()

    def legs(it):
        out = []
        for lg in it["legs"]:
            mode, route, c, clock, mins = lg[0], lg[1], lg[2], lg[3], lg[4]
            wait = lg[5] if len(lg) > 5 else 0.0
            if mode == "WALK":
                out.append(["WALK", "", None, None, round(mins, 2), 0.0, []])
                continue
            if not route:
                cov["blank_route"] += 1
                continue
            hr, board_s = int(clock[:2]), int(clock[:2]) * 3600 + int(clock[3:5]) * 60
            d, stops = None, []
            if mode == "BUS":
                cov["bus_rides"] += 1
                m = ride_stops(G, route, (c[0], c[1]), (c[-2], c[-1]), board_s)
                if m is None:
                    cov["bus_unmatched"] += 1
                else:
                    d, stops = m[0], [code[x] for x in m[1]]
            out.append([mode, route, d, hr, round(mins, 2), round(wait, 2), stops])
        return out

    trips = []

    def add(t, k, minute):
        t["sched"] = matrix_min(minute)
        t["stratum"] = W.get(k) if minute is not None else None
        t["w"], t["legs"] = 0, None
        if t["sched"] is not None and t["stratum"]:
            it = LG.get(k)
            cov[t["kind"] + "_asked"] += 1
            if it is None:
                cov[t["kind"] + "_no_itinerary"] += 1
            else:
                t["legs"] = legs(it)
        trips.append(t)

    for i, (o, w, n) in enumerate(work):
        if C["home"][o] == C["work"][w]:
            cov["work_same_corner"] += n
            continue
        g = C["bg"][o]
        car = R["work"]["car_moving"][i]
        add({"kind": "work", "n": n, "tract": g[:11], "hood": hood.get(g[:11], "?"), "district": bgd.get(g, []),
             "dest": hood.get(C["bg"][w][:11], "?"),
             "car": round(car + R["work"]["t_dest"][i] + bg_tor[g][0] / bg_tor[g][1], 1) if car and bg_tor[g][1] else None},
            "w|%d" % i, TO["work"][i])
    for b, j, n in high:
        g = geoid[b]
        car = HM["minutes"]["car_moving"][b][j]
        add({"kind": "high", "n": round(n, 3), "tract": g[:11], "hood": hood.get(g[:11], "?"),
             "district": [[bd[g], 1.0]] if bd.get(g) is not None else [], "dest": schools[j],
             "car": round(car + tor[b], 1) if car is not None else None},
            "h|%d|%d" % (b, j), TO["high"][b][j])
    # post-stratification: in each kind, tract and stratum, the routed pairs carry the people of every pair with a
    # Muni trip ("k" pairs not routed are only those R5 found no itinerary for; "s" adds the pairs not sampled)
    tot, got = collections.Counter(), collections.Counter()
    for t in trips:
        if t["sched"] is None:
            continue
        st = t["stratum"] or "s"
        tot[(t["kind"], t["tract"], st)] += t["n"]
        if t["legs"] is not None:
            got[(t["kind"], t["tract"], st)] += t["n"]
    for t in trips:
        key = (t["kind"], t["tract"], t["stratum"] or "s")
        if t["legs"] is not None:
            t["w"] = round(t["n"] * tot[key] / got[key], 4)
    for key, v in tot.items():
        if not got[key]:
            cov["unrepresented_" + key[0]] += round(v)
    for t in trips:
        t.pop("stratum")
    bad = []
    for kd in ("work", "high"):
        if cov[kd + "_no_itinerary"] > (1 - MIN_ITIN) * max(cov[kd + "_asked"], 1):
            bad.append("%s: %d of %d pairs asked have no itinerary" % (kd, cov[kd + "_no_itinerary"], cov[kd + "_asked"]))
    if cov["bus_unmatched"] > (1 - MIN_MATCH) * max(cov["bus_rides"], 1):
        bad.append("%d of %d bus rides unmatched to stops" % (cov["bus_unmatched"], cov["bus_rides"]))
    if bad and not a.partial:
        sys.exit("CHECK FAILED: " + "; ".join(bad))
    params = {"partial": bool(a.partial),"departure": TO["params"]["departure"], "gtfs_sha256": TO["params"]["gtfs_sha256"],
              "gtfs_fetched": TO["params"].get("gtfs_fetched"), "lodes": C["lodes"]["file"],
              "sample": {"work": SAMPLE_WORK, "high": SAMPLE_HIGH}, "matrix": "transit-only.json",
              "legs_osm": [read(f)["params"].get("osm_timestamp") for f in a.legs]}
    return {"params": params, "coverage": dict(sorted(cov.items())), "trips": trips}


def ride_stops(G, route, xy0, xy1, board_s):
    """(direction, [GTFS stop ids from the boarding stop to the alighting stop, both included]) for a ride, by muni-actual-waits.py's
    matching (Gtfs.near, nearest boarding stop first, nearest alighting stop any trip reaches), on the trip leaving the
    boarding stop first at or after board_s; None where no stop matches."""
    b, a = G.near(route, *xy0), G.near(route, *xy1)
    if not b or not a:
        return None
    aset = set(a)
    for sb in b:
        cand = []
        for t, i in G.at[route][sb]:
            _r, d, rows = G.trips[t]
            for j in range(i + 1, len(rows)):
                if rows[j][1] in aset:
                    cand.append((rows[i][3], a.index(rows[j][1]), d, [x[1] for x in rows[i:j + 1]]))
                    break
        if not cand:
            continue
        best = min(c[1] for c in cand)
        cand = sorted((c for c in cand if c[1] == best), key=lambda c: c[0])
        later = [c for c in cand if c[0] >= board_s]
        c = later[0] if later else cand[0]
        return c[2], c[3]
    return None


def checks(d, people):
    bad = []
    for kind, A in d["kinds"].items():
        city = A["city"]
        if people and abs(city["people"] - people[kind]) > 1:
            bad.append("%s: %d people against the convenience map's %d" % (kind, city["people"], people[kind]))
        for lv in K.LEVELS:
            s = sum(x["people"] for x in A[lv].values())
            if abs(s - city["people"]) > 0.5 * len(A[lv]) + 1:   # each area's count is rounded
                bad.append("%s %s: areas sum to %d people, the city %d" % (kind, lv, s, city["people"]))
            for ar, x in A[lv].items():
                for k in ("convenient_share", "stand", "stand_cover"):
                    if x.get(k) is not None and not 0 <= x[k] <= 1:
                        bad.append("%s %s %s: %s %s" % (kind, lv, ar, k, x[k]))
                if x["muni_people"] > x["people"] + 1:
                    bad.append("%s %s %s: more people with a Muni trip than people" % (kind, lv, ar))
                if x.get("real") is not None and abs(x["real"] - x["sched"] - x["ewt"] - x["run"]) > 0.25:
                    bad.append("%s %s %s: real != scheduled + extra wait + slower running" % (kind, lv, ar))
    return bad


def outlines():
    """Each level's areas as GeoJSON MultiPolygon coordinates: tracts decoded from neighborhood-travel.json (30 ft
    simplified), neighborhoods their union, districts from supervisor-districts.json."""
    import shapely
    from shapely.geometry import shape, mapping
    NTD = read(NT)
    o = NTD["outline"]
    rings, k, cx, cy = [], 0, 0, 0
    for n in o["n"]:
        r = []
        for _ in range(n):
            cx += o["d"][k]
            cy += o["d"][k + 1]
            k += 2
            r.append([round(cx / STEP, 5), round(cy / STEP, 5)])
        rings.append(r)
    tracts, i = {}, 0
    for g, shp in zip(NTD["geoid"], o["shape"]):
        polys = []
        for nr in shp:
            polys.append(rings[i:i + nr])
            i += nr
        tracts[g] = polys
    hoods = collections.defaultdict(list)
    for g, h in zip(NTD["geoid"], NTD["hood"]):
        hoods[NTD["hoods"][h]].append(shape({"type": "MultiPolygon", "coordinates": tracts[g]}))

    def mp(geom):
        geom = shapely.set_precision(geom.buffer(0), 1e-5)
        m = mapping(geom)
        return [m["coordinates"]] if m["type"] == "Polygon" else list(m["coordinates"])
    return {"tract": tracts,
            "hood": {h: mp(shapely.union_all(v).simplify(0.00005)) for h, v in sorted(hoods.items())},
            "district": {str(d["district"]): d["coords"] for d in read(SD)["districts"]}}


def write_html(kp, tparams):
    map_head = subprocess.run(
        ["node", "--input-type=module", "-e",
         "const m = await import(%s); process.stdout.write(m.MAP_HEAD);" % json.dumps(str(ROOT / "site/src/maplibre.mjs"))],
        check=True, capture_output=True, text=True, env={k: v for k, v in os.environ.items() if k != "GOOGLE_MAPS_KEY"}).stdout
    root_css = subprocess.run(
        ["node", "--input-type=module", "-e",
         "import fs from 'node:fs'; const s = fs.readFileSync(%s, 'utf8'); const m = s.match(/:root\\s*\\{[^}]*\\}/); process.stdout.write(m ? m[0] : '');"
         % json.dumps(str(ROOT / "site/src/layout.mjs"))], check=True, capture_output=True, text=True).stdout
    days = read(CROWD_DAYS)["complete_days"]["weekday"]
    names = {"district": {str(d["district"]): "District %d, %s" % (d["district"], d["supervisor"]) for d in read(SD)["districts"]}}
    NTD = read(NT)
    page = {"kpis": kp["kinds"], "shapes": outlines(), "names": names, "cut": K.CUT,
            "hoodOf": {g: NTD["hoods"][h] for g, h in zip(NTD["geoid"], NTD["hood"])},
            "params": {**tparams, "ewt_months": list(K.last12()), "crowding_days": [days[0], days[-1]],
                       "crowding_weekdays": len(days)}}
    tpl = (ROOT / "tools/travel/muni-area-dashboard.html").read_text()
    html = (tpl.replace("__MAP_HEAD__", map_head).replace("/*__ROOT_CSS__*/", root_css)
            .replace("__DATA__", json.dumps(page, separators=(",", ":"), sort_keys=True).replace("<", "\\u003c")))
    emb = pathlib.Path(os.environ.get("SF_WORKS_SCRATCH") or ROOT / "scratch") / "embeds" / "muni-area-dashboard"
    emb.mkdir(parents=True, exist_ok=True)
    (emb / "index.html").write_text(html)
    print("wrote", emb / "index.html")


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--legs", nargs="+", help="convenience-map.py --muni-legs files: the convenience map's own first, then this script's --plan run")
    ap.add_argument("--gtfs", help="the SFMTA GTFS zip transit-only.json was routed on")
    ap.add_argument("--transit-only", default=str(CM / "transit-only.json"))
    ap.add_argument("--plan", help="write convenience-map.py --legs-keys for the sampled pairs not yet routed, and stop")
    ap.add_argument("--trips", action="store_true", help="write trips.json.gz (VM: reads the GTFS and every itinerary)")
    ap.add_argument("--check", action="store_true", help="the checks on kpis.json only")
    ap.add_argument("--partial", action="store_true", help="--trips: keep going with pairs not yet routed (a test run; marked in params)")
    a = ap.parse_args()
    if a.plan:
        TO = read(a.transit_only)
        work, high = pairs_of(CM)
        L0 = read(a.legs[0])
        keyed = {"w|" + k for k in L0.get("work", {})} | {"h|" + k for k in L0.get("high", {})}
        W = sample_weights(work, high, TO, keyed)
        keys = sorted(k for k in W if k not in keyed)
        pathlib.Path(a.plan).write_text(json.dumps({"keys": keys}))
        print("%d pairs to route (%d work, %d high school); %d already routed" % (
            len(keys), sum(k[0] == "w" for k in keys), sum(k[0] == "h" for k in keys), len(keyed)))
        return
    if a.trips:
        T = trip_table(a)
        OUT.mkdir(parents=True, exist_ok=True)
        with gzip.GzipFile(TRIPS, "wb", mtime=0) as f:
            f.write(json.dumps(T, separators=(",", ":"), sort_keys=True).encode())
        print("wrote", TRIPS, len(T["trips"]), "trips", json.dumps(T["coverage"]))
        return
    if a.check:
        bad = checks(read(KPIS), None)
        sys.exit("CHECK FAILED: " + "; ".join(bad[:5])) if bad else print("checks pass")
        return
    with gzip.open(TRIPS, "rt") as f:
        T = json.load(f)
    kp = K.compute(T["trips"], K.baseline())
    kp["coverage"].update(T["coverage"])
    # the convenience map's own counts: SF-to-SF commuters leaving their block group, less the pairs whose two block
    # groups share a network corner (no trip to make); SFUSD 9-12 students with a school site
    M = read(CM / "map.json")
    people = {"work": M["commuters_sf"] - T["coverage"].get("work_same_corner", 0), "high": M["high_students"]}
    bad = checks(kp, people)
    if bad:
        sys.exit("CHECK FAILED: " + "; ".join(bad[:5]))
    OUT.mkdir(parents=True, exist_ok=True)
    KPIS.write_text(json.dumps({**kp, "params": T["params"]}, indent=1, sort_keys=True) + "\n")
    for kind, A in kp["kinds"].items():
        print(kind, json.dumps({k: A["city"].get(k) for k in ("people", "muni_people", "convenient_share", "real", "sched", "delay", "stand", "stand_cover")}))
    write_html(kp, T["params"])


if __name__ == "__main__":
    main()
