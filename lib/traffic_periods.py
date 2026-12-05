"""Traffic by time of day for the comfort score: per block, a factor on its peak-hour volume and on its speed for each
of seven periods, five on a weekday and two at the weekend, so lib/comfort.py ComfortNetwork.with_changes(factor=...,
speed_factor=...) scores the block at that time. Used by tools/travel/comfort-map.py.

Bryan approved it on 2026-12-02: "Yes, build 1 + 2, and for streets with SFMTA counts, shape them based on nearest
similar enough street that has a Telraam."

PERIODS. SF-CHAMP's five weekday periods are EA 3-6 am, AM 6-9 am, MD 9 am-3:30 pm, PM 3:30-6:30 pm and EV 6:30 pm-3 am
(SFCTA's own TNCs and Congestion app, github.com/sfcta/tncsandcongestion docs/tnccong/code.js, `tpmap` [primary — read
2026-12-02]; SFCTA's Prospector pages say the same for AM and PM). The map shows AM peak, midday and PM peak as CHAMP has
them, and splits EV at 10 pm into evening (6:30-10 pm) and night (10 pm-6 am, with EA): EV's 8.5 hours run from the end
of the evening rush into the small hours, and one average over them hides both. The split takes the share of the
6:30 pm-3 am vehicles that the Telraam counters see before 10 pm. The weekend windows, WEEKEND_WINDOWS, are fixed so the
periods keep their ids; they were read off the counters' weekend day (weekend_windows(): daytime the hours at or above
WEEKEND_DAY of the weekend's busiest hour, night the hours around midnight at or under WEEKEND_NIGHT of it), which each
run recomputes into the result's weekend_derived for comparison.

LEVEL. A block's period volume is its day times its share of the day in the period over the period's hours. Its day is
its peak-hour volume (whatever the score uses: a count, the traffic layer, or the class median) times its own day-to-peak
ratio from the traffic layer (daily / peak, data/extract/residential-traffic/blocks.json; on a block with its own usable
counter, the counter's corrected day over the peak), else 1 / K, the layer's peak-hour share of the day. A period's
average hour is held at or under the peak hour (F_CAP), so the 24 hours can sum a little under the day there. The factor is the period volume over the peak-hour volume, so a later change to the level
(a refit to newer counts) carries into every period unchanged.

WEEKDAY SHARES. A block on SF-CHAMP's network (a same-named link within MATCH_FT of its midpoint, within ANGLE degrees of
parallel, else within DUAL_FT, the nearest; names compared without spaces or apostrophes) takes that link's five period
volumes, both directions added, and both carriageways of a divided road add their links (api.sfcta.org hwynet_weekday
v_1, research/sources/sfcta-champ-hwynet.md: an undated run of mid-2019 or earlier). Links under LINK_FLOOR a day are
skipped, and a link's shares are held within SHARE_BAND of its class's median. Any other block takes the median shares
of the matched blocks of its centerline class. Then each weekday period's share is scaled by the median, over the
tested counters, of the counter's own share over the SF-CHAMP share at its block, and renormalised: SF-CHAMP put about
a fifth more of the day in the evening and night, and an eighth less in the PM peak, than the counters do.

WEEKEND. Per counter, the mean vehicles in each weekend hour over its mean weekday day (Tuesday to Thursday, the days
telraam-sf.py takes a peak from). A block takes the class pattern: the median over the usable counters of its class
group (CLASS_GROUP), else over every usable counter when a group has fewer than MIN_GROUP.

TELRAAM SHAPE. A block with an SFMTA count (traffic layer kind "measured" and its figure SFMTA's) takes its whole shape,
weekday and weekend, from the nearest usable counter of the same class group whose day is within VOL_RATIO of the
block's, up to CAP_FT away. A block whose own counter is usable takes that counter. Everything else keeps the shares
above. Counters (tools/street-safety/telraam-sf.py's cached hourly reports, scratch/runs/telraam/reports): kept by
telraam-sf.py, joined to a block by hin-cut-through.py (the layer's `telraam` column), with at least MIN_WEEKDAYS
Tuesday to Thursday days and MIN_WEEKEND weekend days on which all 24 hours pass Telraam's uptime test (0.5), holidays
left out. Motor vehicles are car + heavy + night / the counter's own dark-to-daylight ratio (dark_ratio(): its 6 pm
count in December and January over June and July, against the same at 2 pm). A counter whose ratio is outside
DARK_RAW_OK can't see at night and is not used. One with too few winter or summer days to test keeps its own daytime
and takes 6 pm to 6 am from the tested counters of its group, scaled to its daytime level.

SPEED. SF-CHAMP's congested speed (cspd_1) moves by period on arterials and barely at all on local streets. The block's
speed (SFMTA's measured mean, else the limit times the counted ratio) is read as a whole-day mean, so each period
multiplies it by that period's congested speed over the link's vehicle-weighted daily mean [inference — mine]. Unmatched
blocks take their class's median factor. Weekend daytime takes midday's factor and weekend night the night's. The
factor is held at G_CAP or under. lib/bike_turns.py's left-turn ADT stays the daily figure (with_changes(tod=True)).
"""
import collections
import datetime as dt
import glob
import json
import math
import os
import statistics
import urllib.request
from zoneinfo import ZoneInfo

CHAMP_API = "https://api.sfcta.org/api/"
CHAMP_TP = ["EA", "AM", "MD", "PM", "EV"]
LA = ZoneInfo("America/Los_Angeles")
FT_LAT = 364000.0
FT_LON = FT_LAT * math.cos(math.radians(37.76))
MATCH_FT, DUAL_FT, ANGLE = 60, 150, 20
MIN_WEEKDAYS, MIN_WEEKEND, MIN_UPTIME = 20, 12, 0.5
NIGHT_K = 1.5                 # telraam-sf.py's dark-to-daylight reading, for a counter that can't be tested
DARK_RAW_OK = (0.75, 3.0)     # a counter's own dark-to-daylight ratio outside this: a camera that can't see at night
DARK_H = set(range(18, 24)) | set(range(0, 6))   # hours an untested counter takes from the tested counters
WEEKEND_DAY, WEEKEND_NIGHT = 0.8, 0.25
WEEKEND_WINDOWS = ((10, 18), (22, 31))   # fixed, so the period ids and labels stay put; checked against the data each run
LINK_FLOOR = 500              # vehicles a day: a quieter CHAMP link's shares are noise
SHARE_BAND = 2.0              # a link's period share held within this factor of its class's median
F_CAP, G_CAP = 1.0, 1.2       # a period's average hour never above the peak hour; speed at most 20% over the daily mean
CLASS_GROUP = {1: "arterial", 2: "arterial", 3: "arterial", 6: "arterial", 4: "collector", 5: "residential", 0: "residential"}
MIN_GROUP = 3
VOL_RATIO = 2.0
CAP_FT = 1.5 * 5280

# id, name, day, [start hour, end hour) on a 24 h clock (end may pass 24), speed source. A period's label is its name and
# its hours, label() below, so the hours a picker shows are the hours the factors are computed over.
WEEKDAY = [("am", "Weekday AM peak", "wk", (6, 9), "AM"),
           ("md", "Weekday midday", "wk", (9, 15.5), "MD"),
           ("pm", "Weekday PM peak", "wk", (15.5, 18.5), "PM"),
           ("ev", "Weekday evening", "wk", (18.5, 22), "EV"),
           ("nt", "Weekday night", "wk", (22, 30), "NT")]
DEFAULT = "am"
# The convenience map's weekday periods and the hour each one's trips depart in (tools/travel/convenience-map.py
# --period): R5 times Muni over every minute of that hour, and the excess wait and crowding it adds are that hour's. AM
# keeps the map's 8:00 to 8:59, its busiest commute hour; midday's hour sits at its middle; PM's 5 pm is its busiest;
# the evening's 8 pm sits at its middle. Night is left out: owl service is too sparse for a Muni trip within the map's
# hour in most places. [inference — mine]
TRIP_HOURS = {"am": 8, "md": 12, "pm": 17, "ev": 20}


def fmt_h(h):
    """An hour on a 24 h clock (may pass 24, may be a half hour) as "6 am", "3:30 pm", "noon" or "midnight"."""
    m = round(h * 60) % (24 * 60)
    hh, mm = divmod(m, 60)
    if m == 0:
        return "midnight"
    if m == 12 * 60:
        return "noon"
    return "%d%s %s" % ((hh - 1) % 12 + 1, ":%02d" % mm if mm else "", "am" if hh < 12 else "pm")


def fmt_hours(lo, hi):
    """[lo, hi) as "6 to 9 am" or "9 am to 3:30 pm": the first time drops its am or pm when the second has the same."""
    a, b = fmt_h(lo), fmt_h(hi)
    if a[-3:] in (" am", " pm") and a[-3:] == b[-3:]:
        a = a[:-3]
    return "%s to %s" % (a, b)


def label(name, hours):
    """A period's label, "Weekday AM peak, 6 to 9 am": the map's text and, split at the comma, its picker's."""
    return "%s, %s" % (name, fmt_hours(*hours))


def trip_label(p):
    """The convenience map's picker words for weekday period p: its name and the hour its trips depart in (TRIP_HOURS),
    "Weekday AM peak (8 to 9 am)"."""
    name = next(w[1] for w in WEEKDAY if w[0] == p)
    return "%s (%s)" % (name, fmt_hours(TRIP_HOURS[p], TRIP_HOURS[p] + 1))


def _xy(lon, lat):
    return (lon * FT_LON, lat * FT_LAT)


def _bearing(P):
    (x0, y0), (x1, y1) = P[0], P[-1]
    return math.degrees(math.atan2(y1 - y0, x1 - x0)) % 180


def _parallel(a, b):
    d = abs(a - b) % 180
    return min(d, 180 - d) <= ANGLE


def _seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = dx * dx + dy * dy
    t = 0 if L == 0 else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


def _median(v):
    return statistics.median(v) if v else None


def hours_in(lo, hi, h):
    """The part of clock hour h (and h + 24) inside [lo, hi)."""
    return sum(max(0.0, min(hi, x + 1) - max(lo, x)) for x in (h, h + 24))


# ---- SF-CHAMP ----
def champ(runs_dir, base_cache=None):
    """{(a, b): {tp: (v, cspd)}} and the hwy_base2020 rows, read once into runs_dir (a fixed model run)."""
    os.makedirs(runs_dir, exist_ok=True)

    def get(name, url):
        f = os.path.join(runs_dir, name)
        if not os.path.exists(f):
            with urllib.request.urlopen(url, timeout=300) as r:
                data = r.read()
            json.loads(data)
            with open(f + ".tmp", "wb") as w:
                w.write(data)
            os.replace(f + ".tmp", f)
        return json.load(open(f))
    L = collections.defaultdict(dict)
    for tp in CHAMP_TP:
        rows = get("hwynet_%s.json" % tp, CHAMP_API + "hwynet_weekday?time_period=eq.%s&select=a,b,ft,v_1,cspd_1&limit=100000" % tp)
        if len(rows) < 60000:
            raise SystemExit("CHECK FAILED: SF-CHAMP %s has %d links (want >= 60,000)" % (tp, len(rows)))
        for r in rows:
            L[(r["a"], r["b"])][tp] = (float(r["v_1"] or 0), float(r["cspd_1"] or 0))
    if base_cache and os.path.exists(base_cache):
        base = json.load(open(base_cache))
    else:
        base = get("hwy_base2020.json", CHAMP_API + "hwy_base2020?select=streetname,ft,a_b,geometry&limit=60000")
    return L, base


def _base_name(name, base_fn):
    """hin-cut-through.py base() with spaces and apostrophes dropped, so BAY SHORE meets BAYSHORE and O FARRELL OFARRELL."""
    return (base_fn(name) if base_fn else (name or "").upper()).replace(" ", "").replace("'", "")


def champ_blocks(B, runs, walk_role, L, base, base_fn):
    """Per block: (shares by tp, speed factor by tp, a_b) from the nearest same-named parallel link, or None."""
    items, cell = [], 500.0
    grid = collections.defaultdict(list)
    for r in base:
        if not r.get("geometry"):
            continue
        a, b = (int(x) for x in r["a_b"].split("_"))
        v = {}
        for tp in CHAMP_TP:
            x, y = L.get((a, b), {}).get(tp, (0, 0)), L.get((b, a), {}).get(tp, (0, 0))
            v[tp] = (x[0] + y[0], (x[0] * x[1] + y[0] * y[1]) / (x[0] + y[0]) if x[0] + y[0] > 0 else max(x[1], y[1]))
        tot = sum(v[tp][0] for tp in CHAMP_TP)
        if tot < LINK_FLOOR:   # a link with little modelled traffic has no shape worth reading
            continue
        g = json.loads(r["geometry"])
        for ln in ([g["coordinates"]] if g["type"] == "LineString" else g["coordinates"]):
            P = [_xy(*p) for p in ln]
            if len(P) < 2:
                continue
            k = len(items)
            items.append((P, _base_name(r["streetname"], base_fn), _bearing(P), r["a_b"], v, tot))
            for p in P:
                grid[(int(p[0] // cell), int(p[1] // cell))].append(k)
    out = []
    for i, run in enumerate(runs):
        if walk_role[i] or len(run) < 2:
            out.append(None)
            continue
        P = [_xy(x / 1e5, y / 1e5) for x, y in run]
        mid, brg, nm = P[len(P) // 2], _bearing(P), _base_name(B["name"][i], base_fn)
        cx, cy = int(mid[0] // cell), int(mid[1] // cell)
        best = None
        for k in {k for dx in (-1, 0, 1) for dy in (-1, 0, 1) for k in grid.get((cx + dx, cy + dy), ())}:
            Q, n, b2, ab, v, tot = items[k]
            if n != nm or not _parallel(brg, b2):
                continue
            d = min(_seg_dist(mid, a, b) for a, b in zip(Q, Q[1:]))
            if d <= DUAL_FT and (best is None or (d > MATCH_FT, d, ab) < (best[0] > MATCH_FT, best[0], best[1])):
                best = (d, ab, v, tot)
        if best is None:
            out.append(None)
            continue
        d, ab, v, tot = best
        sh = {tp: v[tp][0] / tot for tp in CHAMP_TP}
        ref = sum(v[tp][0] * v[tp][1] for tp in CHAMP_TP) / tot
        nt_v = v["EV"][0] + v["EA"][0]
        spd = {tp: v[tp][1] / ref if ref > 0 else 1.0 for tp in CHAMP_TP}
        spd["NT"] = ((v["EV"][0] * v["EV"][1] + v["EA"][0] * v["EA"][1]) / nt_v / ref) if nt_v > 0 and ref > 0 else spd["EV"]
        out.append((sh, spd, ab, {tp: v[tp] for tp in CHAMP_TP}))
    return out


def _from_v(v, ab):
    """(shares, speed factors, a_b, v) from {tp: (vehicles, congested mph)}."""
    tot = sum(v[tp][0] for tp in CHAMP_TP)
    sh = {tp: v[tp][0] / tot for tp in CHAMP_TP}
    ref = sum(v[tp][0] * v[tp][1] for tp in CHAMP_TP) / tot
    nt_v = v["EV"][0] + v["EA"][0]
    spd = {tp: v[tp][1] / ref if ref > 0 else 1.0 for tp in CHAMP_TP}
    spd["NT"] = ((v["EV"][0] * v["EV"][1] + v["EA"][0] * v["EA"][1]) / nt_v / ref) if nt_v > 0 and ref > 0 else spd["EV"]
    return sh, spd, ab, v


# ---- Telraam ----
def holidays(year):
    def nth(month, wd, n):
        d = dt.date(year, month, 1)
        days = [d + dt.timedelta(k) for k in range(31) if (d + dt.timedelta(k)).month == month and (d + dt.timedelta(k)).weekday() == wd]
        return days[n]
    return {dt.date(year, 1, 1), nth(1, 0, 2), nth(2, 0, 2), nth(5, 0, -1), dt.date(year, 6, 19), dt.date(year, 7, 4),
            nth(9, 0, 0), nth(10, 0, 1), dt.date(year, 11, 11), nth(11, 3, 3), nth(11, 3, 3) + dt.timedelta(1),
            dt.date(year, 12, 24), dt.date(year, 12, 25), dt.date(year, 12, 31)}


def counter_hours(reports_dir, sid):
    """{(local date, hour): row} from every cached chunk of one segment (later chunks overwrite overlaps)."""
    hrs = {}
    for fn in sorted(glob.glob(os.path.join(reports_dir, sid, "*.json"))):
        for r in json.load(open(fn)).get("report", []):
            t = dt.datetime.fromisoformat(r["date"].replace("Z", "+00:00")).astimezone(LA)
            hrs[(t.date(), t.hour)] = r
    return hrs


def _f(v):
    return float(v or 0)


def dark_ratio(hrs):
    """Raw weekday 6 pm count, December-January (dark, the `night` count) over June-July (daylight), divided by the same
    ratio at 2 pm (daylight in both) so the season's own change cancels. None with fewer than 5 days in a cell."""
    def m(hour, months):
        v = [_f(r["car"]) + _f(r["heavy"]) + _f(r["night"]) for (d, h), r in hrs.items()
             if h == hour and d.month in months and d.weekday() in (1, 2, 3) and _f(r.get("uptime")) >= MIN_UPTIME]
        return statistics.mean(v) if len(v) >= 5 else None
    a, b, c, d = m(18, (12, 1)), m(18, (6, 7)), m(14, (12, 1)), m(14, (6, 7))
    if None in (a, b, c, d) or not (b and c and d):
        return None
    return (a / b) / (c / d)


def counter_profile(hrs, first, last, nk=NIGHT_K):
    """(weekday hourly mean / weekday day, weekend hourly mean / weekday day, weekday days, weekend days, weekday day)."""
    hol = set().union(*(holidays(y) for y in range(int(first[:4]), int(last[:4]) + 1)))
    days = collections.defaultdict(dict)
    for (d, h), r in hrs.items():
        if first <= d.isoformat() <= last and _f(r.get("uptime")) >= MIN_UPTIME and d not in hol:
            days[d][h] = _f(r["car"]) + _f(r["heavy"]) + _f(r["night"]) / nk
    full = {d: H for d, H in days.items() if len(H) == 24}
    wk = [H for d, H in full.items() if d.weekday() in (1, 2, 3)]
    we = [H for d, H in full.items() if d.weekday() >= 5]
    if not wk or not we:
        return None
    D = statistics.mean(sum(H.values()) for H in wk)
    if D <= 0:
        return None
    return ([statistics.mean(H[h] for H in wk) / D for h in range(24)],
            [statistics.mean(H[h] for H in we) / D for h in range(24)], len(wk), len(we), D, max(full).isoformat())


def telraam_counters(segments, reports_dir, layer_rows, B):
    """Every Telraam segment with its verdict: usable or why not, its block, class group, profiles."""
    ix = {c: i for i, c in enumerate(B["cnn"])}
    blk = collections.defaultdict(list)   # a counter on a divided road carries both carriageways' rows
    for r in layer_rows:
        if r.get("telraam") and r["cnn"] in ix:
            blk[r["telraam"]].append(r)
    out = []
    for s in sorted(segments, key=lambda s: int(s["id"])):
        row = {"id": s["id"], "use": False}
        out.append(row)
        if not s["kept"]:
            row["why"] = "not kept by telraam-sf.py: " + "; ".join(s.get("fail") or [])
            continue
        rows = sorted(blk.get(s["id"], []), key=lambda r: int(r["cnn"]))
        if not rows:
            row["why"] = "not joined to a block by hin-cut-through.py"
            continue
        lr = rows[0]
        i = ix[lr["cnn"]]
        row.update(cnn=lr["cnn"], i=i, rows=[ix[r["cnn"]] for r in rows], peak=lr.get("peak"), street=B["name"][i],
                   cls=B["cls"][i], group=CLASS_GROUP.get(B["cls"][i], "residential"))
        hrs = counter_hours(reports_dir, s["id"])
        dr = dark_ratio(hrs)
        row["dark"] = None if dr is None else round(dr, 2)
        if dr is not None and not DARK_RAW_OK[0] <= dr <= DARK_RAW_OK[1]:
            row["why"] = "its dark-hours count reads %.2f times its daylight count (want %.2f to %.1f)" % ((dr,) + DARK_RAW_OK)
            continue
        row["nk"] = round(dr if dr is not None else NIGHT_K, 3)
        p = counter_profile(hrs, s["first"], s["last"], row["nk"])
        if p is None or p[2] < MIN_WEEKDAYS or p[3] < MIN_WEEKEND:
            row["why"] = "too few full days (%s weekday, %s weekend; want %d and %d)" % (
                p[2] if p else 0, p[3] if p else 0, MIN_WEEKDAYS, MIN_WEEKEND)
            continue
        row.update(wk=p[0], we=p[1], n_wk=p[2], n_we=p[3], daily=round(p[4]), first=s["first"], last=s["last"], last_day=p[5])
        row["use"] = True
        row["tested"] = dr is not None
        if dr is None:
            row["flag"] = "too few winter or summer days to test its dark-hours count: 6 pm to 6 am from the tested counters"
    return out


def weekend_windows(we):
    """(daytime (lo, hi), night (lo, hi)) from the all-counter weekend profile (hourly, index 0 = midnight)."""
    top = max(we)
    pk = we.index(top)
    lo = hi = pk
    while lo - 1 >= 0 and we[lo - 1] >= WEEKEND_DAY * top:
        lo -= 1
    while hi + 1 < 24 and we[hi + 1] >= WEEKEND_DAY * top:
        hi += 1
    low = [h for h in range(24) if we[h] <= WEEKEND_NIGHT * top]
    # the run through midnight: from the first low hour after the daytime to the last low hour before it
    start = min((h for h in low if h > hi), default=24)
    end = max((h for h in low if h < lo), default=-1) + 1
    return (lo, hi + 1), (start, end + 24)


def period_share(prof, lo, hi):
    return sum(prof[h] * hours_in(lo, hi, h) for h in range(24))


def build(B, runs, cnet, layer, segments, reports_dir, champ_dir, base_cache=None, base_fn=None):
    """Everything comfort-map.py needs: periods, per-block factors, counters, coverage."""
    n = len(B["cnn"])
    walk_role = cnet.walk_role
    L, base = champ(champ_dir, base_cache)
    if len(base) >= 60000:
        raise SystemExit("CHECK FAILED: hwy_base2020 read hit its 60,000-row limit")
    cb = champ_blocks(B, runs, walk_role, L, base, base_fn)
    # a divided road: both carriageways take the pair's links together, as the layer's two-way volume does
    for i, j in sorted(cnet.pairs.items()):
        if i < j and (cb[i] or cb[j]):
            if cb[i] and cb[j] and cb[i][2] != cb[j][2]:
                v = {tp: (cb[i][3][tp][0] + cb[j][3][tp][0],
                          (cb[i][3][tp][0] * cb[i][3][tp][1] + cb[j][3][tp][0] * cb[j][3][tp][1])
                          / max(cb[i][3][tp][0] + cb[j][3][tp][0], 1e-9)) for tp in CHAMP_TP}
                cb[i] = cb[j] = _from_v(v, cb[i][2] + "+" + cb[j][2])
            else:
                cb[i] = cb[j] = cb[i] or cb[j]
    rows = layer["blocks"]
    lay = {r["cnn"]: r for r in rows}
    K = float(layer["k"])
    counters = telraam_counters(segments, reports_dir, rows, B)
    usable = [c for c in counters if c["use"]]
    tested = [c for c in usable if c["tested"]]
    if len(tested) < 5:
        raise SystemExit("CHECK FAILED: only %d usable tested Telraam counters (want >= 5)" % len(tested))

    def med_prof(cs, key):
        return [statistics.median(c[key][h] for c in cs) for h in range(24)]
    # an untested counter keeps its own daytime and takes 6 pm to 6 am from the tested counters of its group,
    # scaled to its daytime level, then renormalised to its weekday day
    for c in usable:
        if c["tested"]:
            continue
        ref = [t for t in tested if t["group"] == c["group"]]
        ref = ref if len(ref) >= MIN_GROUP else tested
        gwk, gwe = med_prof(ref, "wk"), med_prof(ref, "we")
        day = [h for h in range(24) if h not in DARK_H]
        a = sum(c["wk"][h] for h in day) / sum(gwk[h] for h in day)
        b = sum(c["we"][h] for h in day) / sum(gwe[h] for h in day)
        wk = [c["wk"][h] if h not in DARK_H else gwk[h] * a for h in range(24)]
        we = [c["we"][h] if h not in DARK_H else gwe[h] * b for h in range(24)]
        t = sum(wk)
        c["wk"], c["we"] = [x / t for x in wk], [x / t for x in we]
        c["daily"] = round(c["daily"] * t)
    all_wk, all_we = med_prof(usable, "wk"), med_prof(usable, "we")
    groups = {}
    for g in sorted(set(CLASS_GROUP.values())):
        cs = [c for c in usable if c["group"] == g]
        groups[g] = {"n": len(cs), "wk": med_prof(cs, "wk") if len(cs) >= MIN_GROUP else all_wk,
                     "we": med_prof(cs, "we") if len(cs) >= MIN_GROUP else all_we, "own": len(cs) >= MIN_GROUP}
    day_w, night_w = WEEKEND_WINDOWS
    derived = weekend_windows(all_we)
    periods = [dict(id=p[0], label=label(p[1], p[3]), day=p[2], hours=list(p[3]), speed=p[4]) for p in WEEKDAY]
    periods.append(dict(id="wd", label=label("Weekend daytime", day_w), day="we",
                        hours=list(day_w), speed="MD"))
    periods.append(dict(id="wn", label=label("Weekend night", night_w), day="we",
                        hours=list(night_w), speed="NT"))

    # class medians of the CHAMP shares and speed factors, for blocks with no link, and the band a link's shares keep
    cls_sh, cls_sp = collections.defaultdict(list), collections.defaultdict(list)
    for i, x in enumerate(cb):
        if x:
            cls_sh[B["cls"][i]].append(x[0])
            cls_sp[B["cls"][i]].append(x[1])
    every = [x for x in cb if x]
    allsh = {tp: _median([x[0][tp] for x in every]) for tp in CHAMP_TP}
    allsp = {tp: _median([x[1][tp] for x in every]) for tp in CHAMP_TP + ["NT"]}

    def norm(d):
        t = sum(d.values())
        return {k: v / t for k, v in d.items()}

    def cls_shares(c):
        v = cls_sh.get(c)
        if not v or len(v) < 20:
            return norm(dict(allsh))
        return norm({tp: _median([x[tp] for x in v]) for tp in CHAMP_TP})

    def cls_speed(c):
        v = cls_sp.get(c)
        return allsp if not v or len(v) < 20 else {tp: _median([x[tp] for x in v]) for tp in CHAMP_TP + ["NT"]}

    def banded(sh, c):
        m = cls_shares(c)
        return norm({tp: min(max(sh[tp], m[tp] / SHARE_BAND), m[tp] * SHARE_BAND) for tp in CHAMP_TP})

    def ev_split(wk):
        """Share of the 6:30 pm-3 am vehicles that come before 10 pm, on a weekday profile."""
        a, b = period_share(wk, 18.5, 22), period_share(wk, 18.5, 27)
        return a / b if b else 0.5

    def champ_weekday(i):
        """The weekday map periods' shares from SF-CHAMP, before the scale to the counters."""
        sh = banded(cb[i][0], B["cls"][i]) if cb[i] else cls_shares(B["cls"][i])
        e = ev_split(groups[CLASS_GROUP.get(B["cls"][i], "residential")]["wk"])
        return {"am": sh["AM"], "md": sh["MD"], "pm": sh["PM"], "ev": sh["EV"] * e, "nt": sh["EV"] * (1 - e) + sh["EA"]}

    # SF-CHAMP's weekday shape against the tested counters' own, at the counters' blocks: one scale per period, so a
    # CHAMP-shaped block and its counter-shaped neighbour agree on average (Fable review, 2026-12-02: CHAMP put about a
    # third more of the day in the evening and night than the counters)
    wkp = [p for p in periods if p["day"] == "wk"]
    scale = {}
    for p in wkp:
        r = [period_share(c["wk"], *p["hours"]) / champ_weekday(c["i"])[p["id"]] for c in tested]
        scale[p["id"]] = statistics.median(r)

    # counted blocks and the counter that shapes each
    counted = [False] * n
    for i, c in enumerate(B["cnn"]):
        r = lay.get(c)
        if r and r["kind"] == "measured" and r.get("count_choice", "sfmta") == "sfmta" and not walk_role[i]:
            counted[i] = True
    mids = [None] * n
    for i, run in enumerate(runs):
        if len(run) >= 1:
            x, y = run[len(run) // 2]
            mids[i] = _xy(x / 1e5, y / 1e5)
    own = {i: k for k, c in enumerate(counters) if c["use"] for i in c["rows"]}

    def ratio(i):
        k = own.get(i)
        r = lay.get(B["cnn"][i])
        if k is not None and r and r.get("peak"):   # the counter's own day, its dark hours corrected, over its peak
            return counters[k]["daily"] / float(r["peak"])
        if r and r.get("daily") and r.get("peak"):
            return float(r["daily"]) / float(r["peak"])
        return 1.0 / K

    f = {p["id"]: [0.0] * n for p in periods}
    g = {p["id"]: [1.0] * n for p in periods}
    src = [0] * n          # 0 walk-only, 1 CHAMP link, 2 CHAMP class median, 3 a Telraam counter
    shaped_by = [-1] * n
    no_match = capped = 0
    for i in range(n):
        if walk_role[i]:
            continue
        r = ratio(i)
        day = r * cnet.mot(i)
        k = own.get(i)
        if k is None and counted[i] and mids[i] is not None:
            best = None
            for kk, c in enumerate(counters):
                if not c["use"] or c["group"] != CLASS_GROUP.get(B["cls"][i], "residential"):
                    continue
                if not day or not (1 / VOL_RATIO <= c["daily"] / day <= VOL_RATIO):
                    continue
                d = math.hypot(mids[i][0] - mids[c["i"]][0], mids[i][1] - mids[c["i"]][1])
                if d <= CAP_FT and (best is None or (d, c["id"]) < best[:2]):
                    best = (d, c["id"], kk)
            if best:
                k = best[2]
            else:
                no_match += 1
        sp = cb[i][1] if cb[i] else cls_speed(B["cls"][i])
        if k is not None:
            c = counters[k]
            src[i], shaped_by[i] = 3, k
            for p in periods:
                prof = c["wk"] if p["day"] == "wk" else c["we"]
                f[p["id"]][i] = r * period_share(prof, *p["hours"]) / (p["hours"][1] - p["hours"][0])
        else:
            src[i] = 1 if cb[i] else 2
            wsh = champ_weekday(i)
            wsh = {pid: v * scale[pid] for pid, v in wsh.items()}
            t = sum(wsh.values())
            wsh = {pid: v / t for pid, v in wsh.items()}
            grp = groups[CLASS_GROUP.get(B["cls"][i], "residential")]
            for p in periods:
                h = p["hours"][1] - p["hours"][0]
                f[p["id"]][i] = r * (wsh[p["id"]] if p["day"] == "wk" else period_share(grp["we"], *p["hours"])) / h
        for p in periods:
            if f[p["id"]][i] > F_CAP:
                f[p["id"]][i] = F_CAP
                capped += 1
            g[p["id"]][i] = min(sp.get(p["speed"], 1.0), G_CAP)
    cov = {"blocks_scored": sum(1 for i in range(n) if not walk_role[i]),
           "champ_link": src.count(1), "champ_class": src.count(2), "telraam": src.count(3),
           "counted": sum(counted), "counted_shaped": sum(1 for i in range(n) if counted[i] and src[i] == 3),
           "counted_no_counter": no_match, "period_values_capped": capped}
    return {"periods": periods, "f": f, "g": g, "src": src, "shaped_by": shaped_by, "counters": counters,
            "groups": {k: {"n": v["n"], "own": v["own"]} for k, v in groups.items()}, "coverage": cov,
            "all_wk": all_wk, "all_we": all_we, "ratio": [ratio(i) for i in range(n)], "champ": cb,
            "champ_scale": {k: round(v, 3) for k, v in scale.items()}, "weekend_derived": [list(x) for x in derived],
            "telraam_last": max(c["last_day"] for c in usable)}
