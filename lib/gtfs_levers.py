"""Edit a GTFS feed the way Conveyal's scenario editor does, so R5 can route a Muni change: more frequent service on a
line, faster running on chosen stretches, fewer stops, and a new route. Used by the area scenario planner
(tools/muni/area-scenarios/).

The four edits follow Conveyal Analysis's modification list (docs.conveyal.com, "Edit scenario: modifications"), done
on the feed's own tables rather than as R5 patches, since r5py takes a feed and not a patch:

  frequency(feed, route, mult)          Each trip of the route gets mult - 1 copies, spread evenly in the gap to the
                                        next trip of the same route, direction and service (Ipea's gtfstools recipe:
                                        running times stay, only the headway changes). Gaps over MAX_GAP_MIN are
                                        left alone, so a first or last trip doesn't spawn a copy into an empty night.
  speed(feed, route, pct, stops=None)   Each hop between two consecutive stops whose both ends are in `stops` (all of
                                        the route's stops when None) takes pct percent less time; dwell at a stop is
                                        unchanged, and every later stop of the trip moves up by the time saved.
  remove_stops(feed, route, stops, spacing_ft, saved_s)
                                        Along each direction's longest pattern, a stop in `stops` closer than
                                        spacing_ft to the previous kept stop is dropped from the route (the first and
                                        last stops stay); each trip then runs that stop's dwell plus saved_s seconds
                                        sooner per stop it no longer makes. Other routes keep the stop.
  add_route(feed, rid, stop_ids, headway_min, start, end, mph, detour)
                                        A new two-way route over existing stops, every headway_min minutes from start
                                        to end (seconds after midnight), running at mph over the straight-line
                                        distance times detour.

A feed is a dict of pandas DataFrames keyed by file name without .txt. Every edit returns a new feed and leaves its
argument as it was. Times are kept as seconds after midnight (stop_times columns arr_s and dep_s) and written back as
H:MM:SS, which may run past 24:00:00 as GTFS allows.
"""
import io
import math
import zipfile

MAX_GAP_MIN = 60
FT_PER_M = 3.28084


def _sec(s):
    h, m, x = s.split(":")
    return int(h) * 3600 + int(m) * 60 + int(x)


def _hms(s):
    s = int(round(s))
    return "%d:%02d:%02d" % (s // 3600, s % 3600 // 60, s % 60)


def read_feed(path, keep=("agency", "routes", "trips", "stop_times", "stops", "calendar", "calendar_dates", "shapes")):
    import pandas as pd
    z = zipfile.ZipFile(path)
    feed = {}
    for n in z.namelist():
        k = n[:-4]
        if n.endswith(".txt") and k in keep:
            feed[k] = pd.read_csv(z.open(n), dtype=str, keep_default_na=False)
    if "stop_times" not in feed:
        return feed
    st = feed["stop_times"]
    st["arr_s"] = st["arrival_time"].map(lambda v: _sec(v) if v else -1)
    st["dep_s"] = st["departure_time"].map(lambda v: _sec(v) if v else -1)
    st["seq"] = st["stop_sequence"].astype(int)
    return feed


def write_feed(feed, path):
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED, compresslevel=1) as z:
        for k, df in sorted(feed.items()):
            if k == "stop_times":
                df = df.copy()
                df["arrival_time"] = df["arr_s"].map(_hms)
                df["departure_time"] = df["dep_s"].map(_hms)
                df["stop_sequence"] = df["seq"].astype(str)
                df = df.drop(columns=["arr_s", "dep_s", "seq"])
            buf = io.StringIO()
            df.to_csv(buf, index=False)
            # a fixed date in the zip: the same feed is the same bytes, so R5's cache and its record of inputs hold still
            z.writestr(zipfile.ZipInfo(k + ".txt", (1980, 1, 1, 0, 0, 0)), buf.getvalue(), zipfile.ZIP_DEFLATED, 1)


def slim(feed, service_ids, from_s, to_s):
    """Only the trips of these services that run at some time in [from_s, to_s]: a smaller feed routes the same
    answers inside that window and builds faster."""
    st = feed["stop_times"]
    span = st.groupby("trip_id").agg(a=("dep_s", "min"), b=("arr_s", "max"))
    run = set(span.index[(span["a"] <= to_s) & (span["b"] >= from_s)])
    tr = feed["trips"]
    tr = tr[tr["service_id"].isin(service_ids) & tr["trip_id"].isin(run)]
    out = dict(feed)
    out["trips"] = tr.reset_index(drop=True)
    out["stop_times"] = st[st["trip_id"].isin(set(tr["trip_id"]))].reset_index(drop=True)
    if "shapes" in out:
        out["shapes"] = out["shapes"][out["shapes"]["shape_id"].isin(set(tr["shape_id"]))].reset_index(drop=True)
    return out


def _route_trips(feed, route):
    tr = feed["trips"]
    return tr[tr["route_id"] == route]


def frequency_copies(feed, route, mult):
    """The trips frequency() adds, as [(source trip id, seconds shifted, copy number)]."""
    if mult <= 1:
        return []
    tr = _route_trips(feed, route)
    st = feed["stop_times"]
    rst = st[st["trip_id"].isin(set(tr["trip_id"]))]
    first = rst.groupby("trip_id")["dep_s"].min()
    tr = tr.assign(first=tr["trip_id"].map(first)).sort_values(["service_id", "direction_id", "first", "trip_id"])
    out = []
    acc = 0.0
    for (_s, _d), g in tr.groupby(["service_id", "direction_id"]):
        rows = list(g.itertuples(index=False))
        for a, b in zip(rows, rows[1:]):
            gap = b.first - a.first
            if gap <= 0 or gap > MAX_GAP_MIN * 60:
                continue
            acc += mult - 1
            n = int(math.floor(acc + 1e-9))
            acc -= n
            for j in range(1, n + 1):
                out.append((a.trip_id, gap * j / (n + 1), j))
    return out


def frequency(feed, route, mult):
    """mult times as many trips on route (mult >= 1, any real number: a gap gets floor or ceil copies so the average
    over gaps is mult - 1)."""
    import pandas as pd
    if mult <= 1:
        return feed
    tr = _route_trips(feed, route)
    st = feed["stop_times"]
    rst = st[st["trip_id"].isin(set(tr["trip_id"]))]
    first = rst.groupby("trip_id")["dep_s"].min()
    tr = tr.assign(first=tr["trip_id"].map(first)).sort_values(["service_id", "direction_id", "first", "trip_id"])
    new_trips, new_st = [], []
    by_trip = {t: g for t, g in rst.groupby("trip_id")}
    acc = 0.0
    for (_s, _d), g in tr.groupby(["service_id", "direction_id"]):
        rows = list(g.itertuples(index=False))
        for a, b in zip(rows, rows[1:]):
            gap = b.first - a.first
            if gap <= 0 or gap > MAX_GAP_MIN * 60:
                continue
            acc += mult - 1
            n = int(math.floor(acc + 1e-9))
            acc -= n
            for j in range(1, n + 1):
                off = gap * j / (n + 1)
                tid = "%s~f%d" % (a.trip_id, j)
                d = a._asdict()
                d.pop("first")
                d["trip_id"] = tid
                new_trips.append(d)
                s2 = by_trip[a.trip_id].copy()
                s2["trip_id"] = tid
                s2["arr_s"] = s2["arr_s"] + off
                s2["dep_s"] = s2["dep_s"] + off
                new_st.append(s2)
    out = dict(feed)
    if new_trips:
        out["trips"] = pd.concat([feed["trips"], pd.DataFrame(new_trips)[feed["trips"].columns]], ignore_index=True)
        out["stop_times"] = pd.concat([st] + new_st, ignore_index=True)
    return out


def _retime(g, factor_of_hop, saved_at=None):
    """A trip's stop_times g (sorted by seq) with each hop's running time times factor_of_hop(i) and saved_at[i]
    seconds taken off before stop i; dwell kept."""
    arr, dep = list(g["arr_s"]), list(g["dep_s"])
    na, nd = [arr[0]], [dep[0]]
    for i in range(1, len(arr)):
        run = max(0.0, arr[i] - dep[i - 1]) * factor_of_hop(i)
        if saved_at is not None:
            run = max(run * 0.25, run - saved_at[i])   # never faster than a quarter of the scheduled hop
        a = nd[-1] + run
        na.append(a)
        nd.append(a + max(0.0, dep[i] - arr[i]))
    g = g.copy()
    g["arr_s"], g["dep_s"] = na, nd
    return g


def speed(feed, route, pct, stops=None):
    import pandas as pd
    if pct <= 0:
        return feed
    f = 1.0 - pct / 100.0
    tr = _route_trips(feed, route)
    st = feed["stop_times"]
    mask = st["trip_id"].isin(set(tr["trip_id"]))
    parts = []
    for _t, g in st[mask].sort_values(["trip_id", "seq"]).groupby("trip_id"):
        sids = list(g["stop_id"])
        parts.append(_retime(g, lambda i: f if stops is None or (sids[i - 1] in stops and sids[i] in stops) else 1.0))
    out = dict(feed)
    out["stop_times"] = pd.concat([st[~mask]] + parts, ignore_index=True) if parts else st
    return out


def haversine_m(lon1, lat1, lon2, lat2):
    r = 6371008.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def stops_to_remove(feed, route, stops, spacing_ft):
    """The route's stops in `stops` closer than spacing_ft to the previous kept stop along each direction's longest
    pattern (first and last kept)."""
    S = feed["stops"].set_index("stop_id")
    tr = _route_trips(feed, route)
    st = feed["stop_times"]
    rst = st[st["trip_id"].isin(set(tr["trip_id"]))]
    n = rst.groupby("trip_id").size()
    drop = set()
    for _d, g in tr.groupby("direction_id"):
        longest = max(g["trip_id"], key=lambda t: (n.get(t, 0), t))
        seq = list(rst[rst["trip_id"] == longest].sort_values("seq")["stop_id"])
        keep = seq[0]
        for i, s in enumerate(seq[1:], 1):
            last = i == len(seq) - 1
            d = haversine_m(float(S.at[keep, "stop_lon"]), float(S.at[keep, "stop_lat"]),
                            float(S.at[s, "stop_lon"]), float(S.at[s, "stop_lat"])) * FT_PER_M
            if not last and s in stops and d < spacing_ft:
                drop.add(s)
            else:
                keep = s
    return drop


def remove_stops(feed, route, stops, spacing_ft, saved_s):
    import pandas as pd
    drop = stops_to_remove(feed, route, stops, spacing_ft)
    if not drop:
        return feed, drop
    tr = _route_trips(feed, route)
    st = feed["stop_times"]
    mask = st["trip_id"].isin(set(tr["trip_id"]))
    parts = []
    for _t, g in st[mask].sort_values(["trip_id", "seq"]).groupby("trip_id"):
        sids = list(g["stop_id"])
        gone = [s in drop and 0 < i < len(sids) - 1 for i, s in enumerate(sids)]
        saved = [0.0] * len(sids)
        pend = 0.0
        for i in range(len(sids)):
            if gone[i]:
                pend += saved_s
            elif pend:
                saved[i], pend = pend, 0.0
        g = g.copy()
        g.loc[[bool(x) for x in gone], "dep_s"] = g.loc[[bool(x) for x in gone], "arr_s"]   # a skipped stop's dwell goes too, as in R5
        g2 = _retime(g, lambda i: 1.0, saved)
        parts.append(g2[[not x for x in gone]])
    out = dict(feed)
    out["stop_times"] = pd.concat([st[~mask]] + parts, ignore_index=True)
    return out, drop


def add_route(feed, rid, stop_ids, headway_min, start_s, end_s, mph, detour=1.3, service_ids=None, dwell_s=20):
    """A new route both ways over stop_ids (existing stop ids, in order)."""
    import pandas as pd
    S = feed["stops"].set_index("stop_id")
    xy = [(float(S.at[s, "stop_lon"]), float(S.at[s, "stop_lat"])) for s in stop_ids]
    mps = mph * 1609.344 / 3600.0
    hops = [haversine_m(*a, *b) * detour / mps for a, b in zip(xy, xy[1:])]
    svc = list(service_ids or sorted(set(feed["trips"]["service_id"])))
    routes = feed["routes"]
    r = {c: "" for c in routes.columns}
    r.update(route_id=rid, route_short_name=rid, route_long_name=rid, route_type="3")
    if "agency_id" in routes.columns:
        r["agency_id"] = routes["agency_id"].iloc[0]
    trips, sts = [], []
    for d, seq in ((0, list(range(len(stop_ids)))), (1, list(range(len(stop_ids)))[::-1])):
        h = hops if d == 0 else hops[::-1]
        t = start_s
        k = 0
        while t <= end_s:
            for s_ in svc:
                tid = "%s~%d~%d~%s" % (rid, d, k, s_)
                trips.append({**{c: "" for c in feed["trips"].columns}, "route_id": rid, "service_id": s_,
                              "trip_id": tid, "direction_id": str(d)})
                clock = t
                for j, i in enumerate(seq):
                    if j:
                        clock += h[j - 1]
                    sts.append({**{c: "" for c in feed["stop_times"].columns}, "trip_id": tid, "stop_id": stop_ids[i],
                                "arr_s": clock, "dep_s": clock + (dwell_s if 0 < j < len(seq) - 1 else 0), "seq": j + 1})
                    if 0 < j < len(seq) - 1:
                        clock += dwell_s
            t += headway_min * 60
            k += 1
    out = dict(feed)
    out["routes"] = pd.concat([routes, pd.DataFrame([r])], ignore_index=True)
    out["trips"] = pd.concat([feed["trips"], pd.DataFrame(trips)[feed["trips"].columns]], ignore_index=True)
    out["stop_times"] = pd.concat([feed["stop_times"], pd.DataFrame(sts)[feed["stop_times"].columns]], ignore_index=True)
    return out


def headways(feed, from_s, to_s):
    """{(route, direction): median minutes between trips leaving their first stop in [from_s, to_s)}."""
    import statistics
    st = feed["stop_times"]
    first = st.sort_values("seq").groupby("trip_id").first()
    tr = feed["trips"].set_index("trip_id")
    out = {}
    df = first.join(tr[["route_id", "direction_id"]], how="inner")
    for (r, d), g in df.groupby(["route_id", "direction_id"]):
        t = sorted(x for x in g["dep_s"] if from_s <= x < to_s)
        gaps = [b - a for a, b in zip(t, t[1:]) if b > a]
        if gaps:
            out[(r, d)] = statistics.median(gaps) / 60.0
    return out
