"""Timed arrival: the scheduled wait for a boarding on a line that runs less often than every 12 minutes is 2 minutes,
not half the headway. One rule for every report that scores a scheduled wait (tools/muni/crowded-commutes.py's wait
figures, tools/travel/muni-actual-waits.py's Adjuster for the convenience map, through lib/r5_fast.py).

Bryan, 2026-12-14, ruling on the crowding review's wait finding: "Okay, switch to timed arrival please for buses that
are less frequent than 12 minutes. Please also do this for the convenience map."

The evidence (sf-works research/notes/muni-reliability-2026-11/2026-11-17-rider-arrival-behavior.md): riders stop
arriving at random above about an 11-minute headway (Fan and Machemehl 2009, Austin buses: "An 11-min vehicle headway
was identified to mark the transition from practically random to less random passenger arrivals"), and riders on
timetabled bus service aim to reach the stop about 2 minutes before the bus (Nygaard and Tørset 2016, Trondheim: "The
average of 2 minutes seems to apply to trips at all headways and for all travel purposes"). Up to 12 minutes, a rider
is taken to arrive at random, and the scheduled wait stays TfL's sum(h^2) / (2 sum(h)) over the hour's headways.

WHICH LINE-HOURS ARE TIMED. A headway over 12 minutes is under 5 scheduled departures an hour, TfL's high-frequency
cutoff, which data/muni-ewt/summary/heat_line_hour.csv already carries per Muni line and hour as lowfreq_share: the
share of the last 12 months' weekday cells whose mean scheduled departures per stop-direction hour were under 5
(tools/muni/muni-ewt/ewt_aggregate.py lowfreq). A line-hour is timed when most of them were (LOW_FREQ_SHARE) and its
random-arrival wait swt is also over half of 12 minutes: the flag alone marks lines that start or end mid-hour
(the 8AX and 8BX at 10 am, swt under 4), and swt alone marks frequent lines with uneven gaps, so each guards the other.
BART and Caltrain (the convenience map's --rail feeds) have no row there; their stations in SF were read from the
feeds on 2026-12-14 for the 8 am, noon, 5 pm and 8 pm hours the map routes: BART's scheduled wait at every SF station
and direction is 2.0 to 4.7 minutes (trains every 4 to 9 minutes on the shared tracks), so BART is never timed;
Caltrain's is 9.9 to 15 (every 20 to 30 minutes), so Caltrain always is (RAIL_TIMED). rail_check() recomputes that from
the feeds and fails when it no longer holds.

The measured excess wait (TfL's EWT, from 511 and SFMTA vehicle positions) is added on top unchanged.
"""
import collections
import csv
import io
import zipfile

TIMED_HEADWAY_MIN = 12.0   # a line less frequent than this is timed (Bryan, 2026-12-14)
TIMED_WAIT_MIN = 2.0       # the wait a timing rider plans for (Nygaard and Tørset 2016)
LOW_FREQ_SHARE = 0.5       # heat_line_hour.csv lowfreq_share above this: most months under 5 departures an hour
# BART and Caltrain by route id prefix (tools/travel/rail-gtfs.py): timed or not, from rail_check()'s read of the feeds
RAIL_TIMED = {"BART:": False, "CT:": True}
RAIL_SWT_MAX = 15.0   # Caltrain's longest random-arrival wait at an SF station in the map's hours (rail_check())
SF_BOX = (37.70, 37.812, -122.52, -122.35)   # lat from, to, lon from, to: the rail stations in the city


def is_timed(headway_min):
    """True when a scheduled headway (minutes) is over TIMED_HEADWAY_MIN, so riders time their arrival."""
    return headway_min is not None and headway_min > TIMED_HEADWAY_MIN


def random_wait(headways):
    """TfL's scheduled wait for riders arriving at random: sum(h^2) / (2 sum(h)) over the headways (minutes)."""
    hs = [h for h in headways if h > 0]
    return sum(h * h for h in hs) / (2.0 * sum(hs)) if hs else None


def scheduled_wait(swt, timed):
    """A boarding's scheduled wait: TIMED_WAIT_MIN on a timed line-hour, else the random-arrival wait swt."""
    if swt is None:
        return None
    return TIMED_WAIT_MIN if timed else swt


def wait_for_headways(headways):
    """The scheduled wait for one stop-hour's headways (minutes): 2 minutes when their mean is over 12, else
    random_wait(). 30-minute headways give 2, 10-minute headways 5."""
    hs = [h for h in headways if h > 0]
    if not hs:
        return None
    return scheduled_wait(random_wait(hs), is_timed(sum(hs) / len(hs)))


def line_hour_table(path):
    """{(GTFS route, hour): (random-arrival scheduled wait swt, timed)} from heat_line_hour.csv's weekday last-12-month
    rows, timed when lowfreq_share is over LOW_FREQ_SHARE and swt over 6 minutes."""
    out = {}
    with open(path, encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["per"] != "last12" or r["swt"] in ("", None):
                continue
            lf = r.get("lowfreq_share")
            swt = float(r["swt"])
            low = lf not in ("", None) and float(lf) > LOW_FREQ_SHARE
            out[(r["route"], int(r["hr"]))] = (swt, low and swt > TIMED_HEADWAY_MIN / 2)
    return out


def rail_timed(route):
    """True or False for a BART or Caltrain route id (by its prefix), None for any other route."""
    for pre, v in RAIL_TIMED.items():
        if str(route).startswith(pre):
            return v
    return None


def _active(z, day):
    rd = lambda n: csv.DictReader(io.TextIOWrapper(z.open(n), "utf-8-sig"))  # noqa: E731
    wd, ymd = day.strftime("%A").lower(), day.strftime("%Y%m%d")
    act = set()
    if "calendar.txt" in z.namelist():
        act = {r["service_id"] for r in rd("calendar.txt") if r[wd] == "1" and r["start_date"] <= ymd <= r["end_date"]}
    if "calendar_dates.txt" in z.namelist():
        for r in rd("calendar_dates.txt"):
            if r["date"] == ymd:
                (act.add if r["exception_type"] == "1" else act.discard)(r["service_id"])
    return act, rd


def rail_headways(zip_path, day, hours):
    """{(station, direction_id, hour): [headways, minutes]} at a rail feed's stations in SF on day, every route
    together (a rider on the shared tracks takes the first train their way), for trains leaving in each hour."""
    z = zipfile.ZipFile(zip_path)
    act, rd = _active(z, day)
    trips = {r["trip_id"]: r.get("direction_id", "") for r in rd("trips.txt") if r["service_id"] in act}
    stops = {r["stop_id"]: r for r in rd("stops.txt")}
    la0, la1, lo0, lo1 = SF_BOX

    def in_sf(s):
        try:
            return la0 < float(s["stop_lat"]) < la1 and lo0 < float(s["stop_lon"]) < lo1
        except (TypeError, ValueError):
            return False
    dep = collections.defaultdict(set)
    for r in rd("stop_times.txt"):
        d = trips.get(r["trip_id"])
        s = stops.get(r["stop_id"])
        if d is None or s is None or not in_sf(s) or not r["departure_time"]:
            continue
        h, m, sec = (int(x) for x in r["departure_time"].split(":"))
        dep[(s.get("parent_station") or r["stop_id"], d)].add(h * 60 + m + sec / 60.0)
    out = {}
    for k, ts in dep.items():
        ts = sorted(ts)
        for hr in hours:
            hs = [b - a for a, b in zip(ts, ts[1:]) if hr * 60 <= a < hr * 60 + 60]
            if hs:
                out[k + (hr,)] = hs
    return out


def rail_check(feeds, day, hours):
    """[problems] where RAIL_TIMED no longer matches the feeds: feeds {route id prefix: GTFS zip path}. A prefix
    marked untimed fails if any SF station-direction-hour's mean headway is over 12 minutes; one marked timed fails if
    any is 12 or under; and any random-arrival wait over RAIL_SWT_MAX fails, since muni-actual-waits.py keys() bounds
    what timing can save by it."""
    bad = []
    for pre, path in sorted(feeds.items()):
        want = RAIL_TIMED.get(pre)
        hw = rail_headways(path, day, hours)
        if not hw:
            bad.append("%s: no trains at SF stations in hours %s on %s" % (pre, list(hours), day))
            continue
        off = sorted(k for k, hs in hw.items() if is_timed(sum(hs) / len(hs)) != want)
        long_ = sorted(k for k, hs in hw.items() if random_wait(hs) > RAIL_SWT_MAX + 1e-9)
        if long_:
            bad.append("%s: a random-arrival wait over RAIL_SWT_MAX (%s) at %s" % (pre, RAIL_SWT_MAX, long_[:3]))
        if off:
            bad.append("%s is %s in RAIL_TIMED, but not at %d SF station-hours (%s)" % (
                pre, "timed" if want else "untimed", len(off), off[:3]))
    return bad
