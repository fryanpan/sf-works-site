"""The area scenario planner's levers as Conveyal R5 scenario modifications, applied to a built network in a fraction
of a second instead of rebuilding it from an edited feed (Conway, Byrd and van der Linden 2017, the method behind
Conveyal Analysis's scenarios). Used on a VM by tools/muni/area-scenarios/area-scenario-library.py; needs r5py's JVM.

Each lever spec is the same dict lib/gtfs_levers.py edits a feed with; `feed` is that module's slim feed, which the
network was built from, and `fid` the network's feed id (R5 prefixes route and stop ids with it, "<fid>:<id>"):
  freq   AddTrips with exact departures (firstDepartures, so the trips are scheduled, not frequency-based), one per
         distinct pattern and timing of the trips gtfs_levers.frequency_copies() adds: each copy runs its source trip's
         stops, hop times and dwells, shifted into the gap.
  moved, spaced  RemoveTrips on the route and AddTrips for gtfs_levers.moved() or spaced(): its whole timetable at a new start
         minute, mult times as often, with today's trips kept in place or spaced evenly.
  timetable  RemoveTrips on the route and AddTrips for e["trips"], [(source trip id, seconds shifted)]: any timetable, or none.
  speed  AdjustSpeed on the route, scale 1 / (1 - pct / 100) (R5 divides running time by scale), on the hops between
         consecutive stops both in `stops`, or every hop when stops is None; dwells unchanged.
  stops  RemoveStops on the route, the stops gtfs_levers.stops_to_remove() picks, secondsSavedAtEachStop saved_s.
  new    AddTrips both ways over stop_ids, with exact departures every headway_min minutes from start_s to end_s, hop
         times from the straight-line distance times detour at mph, 20 seconds' dwell at each middle stop.
"""
import collections

DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]


def _j():
    import jpype
    S = jpype.JPackage("com").conveyal.r5.analyst.scenario
    return jpype, S, jpype.JClass("java.util.ArrayList"), jpype.JClass("java.util.HashSet"), \
        jpype.JClass("com.conveyal.r5.analyst.scenario.AddTrips$PatternTimetable")


def _timetable(hops, dwells, firsts):
    jpype, S, AL, HS, PT = _j()
    pt = PT()
    pt.hopTimes = jpype.JArray(jpype.JInt)([int(round(h)) for h in hops])
    pt.dwellTimes = jpype.JArray(jpype.JInt)([int(round(d)) for d in dwells])
    pt.firstDepartures = jpype.JArray(jpype.JInt)(sorted(int(round(f)) for f in firsts))
    for d in DAYS:
        setattr(pt, d, True)
    return pt


def _add_trips(fid, stop_ids, tables, mode, direction, bidirectional=False):
    jpype, S, AL, HS, PT = _j()
    at = S.AddTrips()
    st = AL()
    for s in stop_ids:
        sp = S.StopSpec()
        sp.id = "%s:%s" % (fid, s)
        st.add(sp)
    at.stops = st
    fr = AL()
    for t in tables:
        fr.add(t)
    at.frequencies = fr
    at.mode = int(mode)
    at.directionId = int(direction)
    at.bidirectional = bool(bidirectional)
    return at


def _added(feed, fid, route, copies, rtype):
    """Add-trips modifications for [(source trip id, seconds shifted)] on a route, one per distinct pattern and timing."""
    st = feed["stop_times"]
    by = {t: g.sort_values("seq") for t, g in st[st["trip_id"].isin({t for t, _o in copies})].groupby("trip_id")}
    tr = feed["trips"].set_index("trip_id")
    groups = collections.defaultdict(list)
    for t, off in copies:
        g = by[t]
        arr, dep = list(g["arr_s"]), list(g["dep_s"])
        hops = tuple(int(round(arr[i] - dep[i - 1])) for i in range(1, len(arr)))
        dw = tuple(int(round(dep[i] - arr[i])) for i in range(len(arr)))
        groups[(tuple(g["stop_id"]), hops, dw, str(tr.at[t, "direction_id"] or 0))].append(dep[0] + off)
    return [_add_trips(fid, stops, [_timetable(hops, dw, firsts)], rtype.get(route, 3), d) for (stops, hops, dw, d), firsts in sorted(groups.items())]


def modifications(feed, fid, spec):
    """R5 modifications for one variant's lever specs."""
    from lib import gtfs_levers as G
    jpype, S, AL, HS, PT = _j()
    mods = []
    rtype = dict(zip(feed["routes"]["route_id"], feed["routes"]["route_type"]))
    for e in spec:
        k = e["lever"]
        if k == "speed":
            a = S.AdjustSpeed()
            r = HS(); r.add("%s:%s" % (fid, e["route"])); a.routes = r
            a.scale = 1.0 / (1.0 - e["pct"] / 100.0)
            if e.get("stops") is not None:
                inside = set(e["stops"])
                st = feed["stop_times"]
                tids = set(feed["trips"][feed["trips"]["route_id"] == e["route"]]["trip_id"])
                pairs = set()
                for _t, g in st[st["trip_id"].isin(tids)].sort_values(["trip_id", "seq"]).groupby("trip_id"):
                    s = list(g["stop_id"])
                    pairs.update((x, y) for x, y in zip(s, s[1:]) if x in inside and y in inside)
                if not pairs:
                    continue
                hops = AL()
                for x, y in sorted(pairs):
                    hops.add(jpype.JArray(jpype.JString)(["%s:%s" % (fid, x), "%s:%s" % (fid, y)]))
                a.hops = hops
            mods.append(a)
        elif k == "stops":
            drop = G.stops_to_remove(feed, e["route"], set(e["stops"]), e["spacing_ft"])
            if not drop:
                continue
            m = S.RemoveStops()
            r = HS(); r.add("%s:%s" % (fid, e["route"])); m.routes = r
            s = HS()
            for x in sorted(drop):
                s.add("%s:%s" % (fid, x))
            m.stops = s
            m.secondsSavedAtEachStop = int(e["saved_s"])
            mods.append(m)
        elif k == "freq":
            copies = G.frequency_copies(feed, e["route"], e["mult"])
            if not copies:
                continue
            mods.extend(_added(feed, fid, e["route"], [(t, o) for t, o, _n in copies], rtype))
        elif k in ("moved", "spaced", "timetable"):   # the whole timetable replaced
            m = S.RemoveTrips()
            r = HS(); r.add("%s:%s" % (fid, e["route"])); m.routes = r
            mods.append(m)
            mods.extend(_added(feed, fid, e["route"], e["trips"] if k == "timetable" else G.moved(feed, e["route"], e["mult"], e["start"], e["carry"]) if k == "moved" else
                               G.spaced(feed, e["route"], e["mult"], e["start"], e["carry"], e.get("breaks", ()), e.get("across", False)), rtype))
        elif k == "new":
            S_ = feed["stops"].set_index("stop_id")
            xy = [(float(S_.at[s, "stop_lon"]), float(S_.at[s, "stop_lat"])) for s in e["stop_ids"]]
            mps = e["mph"] * 1609.344 / 3600.0
            hops = [G.haversine_m(*a, *b) * 1.3 / mps for a, b in zip(xy, xy[1:])]
            dw = [0] + [20] * (len(xy) - 2) + [0]
            firsts = list(range(e["start_s"], e["end_s"] + 1, int(e["headway_min"] * 60)))
            mods.append(_add_trips(fid, e["stop_ids"], [_timetable(hops, dw, firsts)], 3, 0, bidirectional=True))
    return mods


def apply(network, feed, fid, spec):
    """A copy of the r5py TransportNetwork with the scenario applied (the base network is left as it was)."""
    import copy
    jpype, S, AL, HS, PT = _j()
    mods = modifications(feed, fid, spec)
    if not mods:
        return network, 0
    sc = S.Scenario()
    ml = AL()
    for m in mods:
        ml.add(m)
    sc.modifications = ml
    try:
        J2 = sc.applyToTransportNetwork(network._transport_network)
    except Exception as ex:
        errs = [str(e) for m in mods for e in list(m.errors)][:5]
        raise RuntimeError("R5 scenario failed: %s" % errs) from ex
    net2 = copy.copy(network)
    net2._transport_network = J2
    return net2, len(mods)
