#!/usr/bin/env python3
"""Write site/data/muni-peak.json: Muni at weekday rush hour, crowding and excess wait on every stop to stop stretch of every line, for two maps.

    python3 tools/muni/muni-ewt/muni_peak_data.py

The data behind the white paper's muni-key embed: peak-hour crowding along each line and peak-hour
excess wait along each line, now. The site publishes this file as a script, /embed/muni/peak.js, that sets
window.SFW_MUNI_PEAK (src/pages/embed-muni.mjs), because an embed in a sandboxed frame can't fetch() it.

Peak hours are SFMTA's weekday peak periods, "AM (6am-9am) and PM (4pm-7pm)" (2025 Title VI Program Update, Vehicle
Load methodology, PDF p. 55, https://www.sfmta.com/media/43785/download). Both inputs are already cut to those hours:

- Crowding: data/muni-ewt/optimizer/crowding_levels_peak_stops.csv (crowding_levels.py --peak-stops, the newest four
  weeks of SFMTA's live occupancy levels in our 511 vehicle-position archive, buses and Muni Metro trains (one reading
  per train, standing for the whole train; the F and cable cars have no working counter), weekdays without the
  holidays Muni runs a Sunday timetable on). A stretch's figure is the share of the peak-hour readings of buses at or heading to
  its end stop that sit at standing room or fuller (standing_room, crushed, full, not_accepting), AM and PM together,
  so a layover at the first stop colours nothing. Stops with under MIN_READS readings are left out.
- Excess wait: data/muni-ewt/stoppeak/<newest month>.csv.gz (ewt_stop_peak.py, 511's stop observations for the newest
  month it has posted, frequent lines). A stop's figure combines its peak hours TfL's way, scheduled wait weighted by
  scheduled departures and actual wait by observed ones, and sits on the stretch from that stop to the next. A stop
  needs MIN_EB scheduled peak departures in the month; a line whose observed departures fall under MIN_TRACKED of its
  scheduled ones is left out (in November 2026 the cable cars, at about 0.72, where buses sit at 0.94 to 1), since
  511 may simply not see the cars it counts as missing.

Geometry is site/data/muni-map.json (SFMTA's GTFS shapes and stop order, the muni-map step): each line and direction
is cut into stop to stop stretches along its shape, a stretch falling back to a straight line where its two stops
don't project onto one part of the shape in order. Lines the map file doesn't carry (express and owl variants, bus
substitutions), and line directions where it can place under MIN_PLACED of the stretches (most Connector lines: the
map file holds frequent lines' stops), are left out and named in the run's output.

The file: "read", the date the newest data in it was read, for the embed's "Data updated" line, by site_data.py's rule:
the newer of the date 511's month was read (read_511.csv) and the day after the newest complete crowding day
(crowding_update.py counts a service day once it has ended and the daily refresh reads it the next morning). Never the
run date, so a rerun on the same inputs writes the same bytes. "ewt" and "crowd" carry the months and days each map
covers and its bins; "lines" and "names" are label tables; "seg" holds one stretch a row, [line, toward, from stop,
excess wait in minutes or null, crowded share or null, coordinates, then the same two figures for each peak alone:
AM excess wait, PM excess wait, AM crowded share, PM crowded share, then the crowded share in SFUSD's two school bell
windows on school days, morning and afternoon, then the AM and the PM average wait in minutes, the timetabled wait plus the excess],
the coordinates as degrees times 1e5, the first
point whole and each later one as its difference from the one before. One stretch a line, sorted, so a diff reads.

School bell hours: data/muni-ewt/optimizer/crowding_bell_stops.csv (crowding_levels.py --bell-stops; the windows and
school days are school_bells.py's, data/muni-ewt/sfusd-bells.json) gives each stretch the same share for the morning
and afternoon bell windows, with one peak's floor (MIN_READS_ONE). "bell" names the school days and windows. "routes"
holds, per line, crowding_route_periods.csv's [crowded trips, trips, days] in each of the four periods (am, pm,
bell_am, bell_pm): a trip is crowded at standing room or fuller on 10% or more of its reads in the period, the line
optimizer's rule. The Muni page's crowded-commutes figure reads it for the lines it names.

Checks before writing (a failure exits 1 and leaves the previous file): at least 30 lines on each map, at least 90% of
the excess-wait file's stops on mapped lines placed, every figure in range. The muni-peak checks in
pipeline/transportation-quality.py check the file it leaves, and pipeline/refresh-freshness.py its read date.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import csv
import datetime as dt
import gzip
import json
import math
import os

ROOT = paths.ROOT
D = os.path.join(ROOT, "data", "muni-ewt")
OUT = os.path.join(ROOT, "site", "data", "muni-peak.json")
CROWDED = ("standing_room", "crushed", "full", "not_accepting")
MIN_READS = 30          # peak readings a stop needs before its stretch is coloured (about 70 is typical)
MIN_EB = 50             # scheduled peak departures a stop needs in the month before its excess wait is drawn
# One peak alone (AM 6 to 9am or PM 4 to 7pm) has about half the readings and departures of the two together, so a
# stretch needs half the floor to be coloured on the AM or the PM map.
PERIODS = {"am": (6, 7, 8), "pm": (16, 17, 18)}
MIN_READS_ONE, MIN_EB_ONE = MIN_READS // 2, MIN_EB // 2
MIN_TRACKED = 0.85      # a line's observed over scheduled peak departures; the cable cars sit near 0.72, buses 0.94 to 1
MIN_PLACED = 0.8        # share of a line direction's stretches the map file can place before the line is drawn
EWT_BINS = [1.0, 2.0]   # minutes: under 1, 1 to 2, 2 and over
WAIT_BINS = [6.0, 8.0]  # minutes of average wait, AM: about a third of the districts' key-line stretches in each step
CROWD_BINS = [0.10, 0.25]  # share at standing room or fuller: under 10%, 10 to 25%, 25% and over
EWT_RANGE, CROWD_RANGE = (-5, 30), (0, 1)
MIN_LINES = 30
BELLS = ("bell_am", "bell_pm")  # SFUSD school bell windows, school days (school_bells.py), seg columns 10 and 11


def xy(lon, lat):  # feet on a local flat projection, plenty at city scale
    return lon * 364000 * math.cos(math.radians(37.76)), lat * 364000


def project(part, p):
    """(distance along part in feet, distance off it in feet) of point p's nearest place on the polyline."""
    best, acc = (None, float("inf")), 0.0
    P = [xy(*c) for c in part]
    px, py = xy(*p)
    for (ax, ay), (bx, by) in zip(P, P[1:]):
        dx, dy = bx - ax, by - ay
        L2 = dx * dx + dy * dy
        t = 0.0 if L2 == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / L2))
        off = math.hypot(ax + t * dx - px, ay + t * dy - py)
        if off < best[1]:
            best = (acc + t * math.sqrt(L2), off)
        acc += math.sqrt(L2)
    return best


def cut(part, m1, m2):
    """The polyline between distances m1 and m2 along part, in travel order (m1 may be past m2), in degrees times 1e5."""
    lo, hi = sorted((m1, m2))
    P = [xy(*c) for c in part]
    out, acc = [], 0.0
    for (a, b), (A, B) in zip(zip(part, part[1:]), zip(P, P[1:])):
        L = math.hypot(B[0] - A[0], B[1] - A[1])
        if L and acc + L >= lo and acc <= hi:
            for m in (max(lo, acc), min(hi, acc + L)):
                t = (m - acc) / L
                pt = [round((a[0] + t * (b[0] - a[0])) * 1e5), round((a[1] + t * (b[1] - a[1])) * 1e5)]
                if not out or out[-1] != pt:
                    out.append(pt)
        acc += L
    return out if m1 <= m2 else out[::-1]


def stretches(line, d, stops):
    """[(from stop, to stop, coordinates in degrees times 1e5)] along line d's shape, stop to stop."""
    order = line["order"].get(d) or []
    parts = line.get("shape") or []
    out = []
    for a, b in zip(order, order[1:]):
        if a not in stops or b not in stops:
            continue
        pa, pb = (stops[a]["lon"], stops[a]["lat"]), (stops[b]["lon"], stops[b]["lat"])
        coords = None
        for part in parts:
            (m1, o1), (m2, o2) = project(part, pa), project(part, pb)
            if o1 < 150 and o2 < 150 and 0 < abs(m2 - m1) < 3 * math.dist(xy(*pa), xy(*pb)) + 300:
                c = cut(part, m1, m2)
                if len(c) >= 2:
                    coords = c
                    break
        out.append((a, b, coords or [[round(v * 1e5) for v in pa], [round(v * 1e5) for v in pb]]))
    return out


def delta(coords):
    """[x0, y0, dx1, dy1, ...]: the first point whole, each later one as its step from the one before."""
    out, px, py = [], 0, 0
    for x, y in coords:
        out += [x - px, y - py]
        px, py = x, y
    return out


def ymd(s):
    return dt.date(int(s[:4]), int(s[4:6]), int(s[6:]))


def build():
    BW = json.load(open(os.path.join(D, "sfusd-bells.json")))
    M = json.load(open(os.path.join(ROOT, "site", "data", "muni-map.json")))
    stops = {s["stop"]: s for s in M["stops"]}
    names = M["names"]

    # excess wait: the newest month with a weekday peak file
    read511 = {r["month"]: r["read"] for r in csv.DictReader(open(os.path.join(D, "read_511.csv")))}
    have = set(os.listdir(os.path.join(D, "stoppeak")))
    ewt_m = max((m for m in read511 if m + ".csv.gz" in have), default=None)
    if not ewt_m:
        sys.exit("muni_peak_data: no weekday peak excess-wait file under data/muni-ewt/stoppeak/ with a read date")
    acc, acc_p = {}, {p: {} for p in PERIODS}
    hour_p = {h: p for p, hs in PERIODS.items() for h in hs}
    with gzip.open(os.path.join(D, "stoppeak", ewt_m + ".csv.gz"), "rt") as fh:
        for r in csv.DictReader(fh):
            k = (r["route"], r["dir"], r["stop"])
            eb, ob = float(r["eb"]), float(r["ob"])
            targets = [acc.setdefault(k, [0.0, 0.0, 0.0, 0.0])]
            if int(r["hr"]) in hour_p:
                targets.append(acc_p[hour_p[int(r["hr"])]].setdefault(k, [0.0, 0.0, 0.0, 0.0]))
            for a in targets:
                a[0] += float(r["swt"]) * eb
                a[1] += eb
                if r["awt"]:
                    a[2] += float(r["awt"]) * ob
                    a[3] += ob
    # a line whose tracked departures fall short of its timetable reads as late when it is only unseen: left out
    seen = {}
    for (ln, d, st), v in acc.items():
        t = seen.setdefault(ln, [0.0, 0.0])
        t[0] += v[1]
        t[1] += v[3]
    untracked = sorted(ln for ln, (eb, ob) in seen.items() if eb and ob / eb < MIN_TRACKED)
    ewt = {k: round(v[2] / v[3] - v[0] / v[1], 2) for k, v in acc.items()
           if v[1] >= MIN_EB and v[3] > 0 and k[0] not in untracked}
    ewt_p = {p: {k: round(v[2] / v[3] - v[0] / v[1], 2) for k, v in a.items()
                 if v[1] >= MIN_EB_ONE and v[3] > 0 and k[0] not in untracked} for p, a in acc_p.items()}

    # each peak's average wait itself, timetabled plus excess, on the stops that carry that peak's excess wait
    wait_p = {p: {k: round(acc_p[p][k][2] / acc_p[p][k][3], 2) for k in ewt_p[p]} for p in PERIODS}

    # crowding: share at standing room or fuller, AM and PM together, at the stop each bus is at or heading to
    cr, cr_p, ndays = {}, {p: {} for p in PERIODS}, 0
    for r in csv.DictReader(open(os.path.join(D, "optimizer", "crowding_levels_peak_stops.csv"))):
        k = (r["line"], r["direction"], r["stop"])
        n, reads = sum(int(r[c]) for c in CROWDED), int(r["reads"])
        for a in (cr.setdefault(k, [0, 0]), cr_p[r["period"]].setdefault(k, [0, 0])):
            a[0] += n
            a[1] += reads
        ndays = max(ndays, int(r["days"]))
    # the same at SFUSD's school bell windows, school days only
    cr_b, bell_days = {p: {} for p in BELLS}, 0
    for r in csv.DictReader(open(os.path.join(D, "optimizer", "crowding_bell_stops.csv"))):
        a = cr_b[r["period"]].setdefault((r["line"], r["direction"], r["stop"]), [0, 0])
        a[0] += sum(int(r[c]) for c in CROWDED)
        a[1] += int(r["reads"])
        bell_days = max(bell_days, int(r["days"]))
    routes = {}
    for r in csv.DictReader(open(os.path.join(D, "optimizer", "crowding_route_periods.csv"))):
        routes.setdefault(r["line"], {})[r["period"]] = [int(r["crowded_trips"]), int(r["trips"]), int(r["days"])]
    CL = json.load(open(os.path.join(D, "optimizer", "crowding_levels.json")))
    complete = CL["complete_days"]
    school = sorted(CL.get("school_days") or [])
    days = sorted(complete["weekday"])
    every = sorted(days + list(complete.get("weekend") or []))

    line_ix, name_ix, segs, skipped, partial = {}, {}, [], set(), set()

    def ix(table, v):
        return table.setdefault(v, len(table))

    lines_e, lines_c = set(), set()
    for ln in sorted(M["lines"]):
        L = M["lines"][ln]
        label = f"{ln} {names.get(ln, '')}".strip()
        for d in sorted(L["order"]):
            seg = stretches(L, d, stops)
            if len(seg) < MIN_PLACED * (len(L["order"][d]) - 1):  # the map file lacks most of its stops (Connector lines)
                partial.add(ln)
                continue
            last = L["order"][d][-1]
            toward = stops[last]["name"] if last in stops else ""
            for a, b, coords in seg:
                e = ewt.get((ln, d, a))
                c = cr.get((ln, d, b))  # readings on the way to b, so a layover at the first stop colours nothing
                share = round(c[0] / c[1], 3) if c and c[1] >= MIN_READS else None
                if e is None and share is None:
                    continue
                if e is not None:
                    lines_e.add(label)
                if share is not None:
                    lines_c.add(label)
                # each peak on its own: [AM excess wait, PM excess wait, AM crowded share, PM crowded share]
                one = [ewt_p[p].get((ln, d, a)) for p in PERIODS]
                for p in PERIODS:
                    c1 = cr_p[p].get((ln, d, b))
                    one.append(round(c1[0] / c1[1], 3) if c1 and c1[1] >= MIN_READS_ONE else None)
                for p in BELLS:
                    c1 = cr_b[p].get((ln, d, b))
                    one.append(round(c1[0] / c1[1], 3) if c1 and c1[1] >= MIN_READS_ONE else None)
                one += [wait_p[p].get((ln, d, a)) for p in PERIODS]
                segs.append([ix(line_ix, label), ix(name_ix, toward), ix(name_ix, stops[a]["name"]), e, share, delta(coords)] + one)
    for (ln, d, s) in list(ewt) + list(cr):
        if ln not in M["lines"]:
            skipped.add(ln)

    errs = []
    if len(lines_e) < MIN_LINES or len(lines_c) < MIN_LINES:
        errs.append(f"lines drawn: {len(lines_e)} with excess wait, {len(lines_c)} with crowding, want {MIN_LINES} each")
    keyed = {(ln, s) for (ln, d, s) in ewt if ln in M["lines"]}
    placed = sum(1 for (ln, s) in keyed if s in stops)
    if keyed and placed / len(keyed) < 0.9:
        errs.append(f"{placed} of {len(keyed)} excess-wait stops placed")
    if any(v is not None and not EWT_RANGE[0] <= v <= EWT_RANGE[1] for s in segs for v in (s[3], s[6], s[7])) or \
            any(v is not None and not 0 <= v <= EWT_RANGE[1] for s in segs for v in s[12:14]) or \
            any(v is not None and not CROWD_RANGE[0] <= v <= CROWD_RANGE[1] for s in segs for v in (s[4], s[8], s[9], s[10], s[11])):
        errs.append("a figure out of range")
    if not days:
        errs.append("no complete weekday of crowding")
    if len(school) < 2 or bell_days != len(school):
        errs.append(f"school bell figures: {bell_days} days in the bell file, {len(school)} school days named")
    nb = sum(1 for s_ in segs if s_[10] is not None)
    if nb < 0.5 * sum(1 for s_ in segs if s_[8] is not None):
        errs.append(f"only {nb} stretches with a morning bell figure")
    if any(not (0 <= v[0] <= v[1]) for r in routes.values() for v in r.values()) or set(BELLS) - {p for r in routes.values() for p in r}:
        errs.append("a line's crowded trips out of range, or no bell period in the route file")
    if errs:
        sys.exit("muni_peak_data: FAIL " + "; ".join(errs))

    read = max(read511[ewt_m], (ymd(every[-1]) + dt.timedelta(days=1)).isoformat())
    xs = [x for s in segs for x in _points(s[5])]
    bounds = [[min(p[0] for p in xs) / 1e5, min(p[1] for p in xs) / 1e5], [max(p[0] for p in xs) / 1e5, max(p[1] for p in xs) / 1e5]]
    head = {
        "read": read,
        "ewt": {"month": ewt_m, "bins": EWT_BINS, "wait_bins": WAIT_BINS, "untracked": untracked},
        "crowd": {"first": ymd(days[0]).isoformat(), "last": ymd(days[-1]).isoformat(), "days": ndays, "bins": CROWD_BINS},
        "bell": {"first": ymd(school[0]).isoformat(), "last": ymd(school[-1]).isoformat(), "days": len(school),
                 "windows": {p: BW["windows"][p]["days"] for p in BELLS}, "source": BW["bells"]["source"],
                 "calendar": BW["calendars"][0]["source_page"]},
        "routes": {k: routes[k] for k in sorted(routes)},
        "bounds": bounds,
        "lines": sorted(line_ix, key=line_ix.get),
        "names": sorted(name_ix, key=name_ix.get),
    }
    report = (f"excess wait {ewt_m} on {len(lines_e)} lines, crowding {days[0]} to {days[-1]} ({ndays} weekdays) on "
              f"{len(lines_c)} lines, {len(segs)} stretches; data read {read}; left out: not on the map file "
              f"{', '.join(sorted(skipped)) or 'none'}; most stops unplaced {', '.join(sorted(partial)) or 'none'}; "
              f"excess wait untracked {', '.join(untracked) or 'none'}")
    return head, segs, report


def _points(flat):
    x = y = 0
    for i in range(0, len(flat), 2):
        x, y = x + flat[i], y + flat[i + 1]
        yield (x, y)


def text(head, segs):
    """The file's text: the head on one line per key, then one stretch a line."""
    sep = (",", ":")
    lines = [json.dumps(k) + ":" + json.dumps(head[k], separators=sep, ensure_ascii=False) for k in head]
    body = ",\n".join(json.dumps(s, separators=sep) for s in segs)
    return "{\n" + ",\n".join(lines) + ',\n"seg":[\n' + body + "\n]}\n"


def main():
    head, segs, report = build()
    out = text(head, segs)
    old = open(OUT, encoding="utf-8").read() if os.path.exists(OUT) else None
    if out != old:
        with open(OUT, "w", encoding="utf-8") as f:
            f.write(out)
    print(f"muni_peak_data: {report} -> {os.path.relpath(OUT, ROOT)} ({len(out.encode()) // 1024} KB"
          f"{', unchanged' if out == old else ''})")


if __name__ == "__main__":
    main()
