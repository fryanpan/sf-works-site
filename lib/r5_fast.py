"""A faster r5py DetailedItineraries with the same answers: builds a walk leg to or from a stop only when an itinerary uses it.

r5py 1.1.7's TripPlanner, before it routes one origin-destination pair, turns the walk to every stop reachable within
an hour (MAX_ACCESS_TIME), and from every stop to the destination, into a Python leg: a StreetPath, each edge's
geometry read as WKT and parsed by shapely, merged, written out as WKT and parsed again. In San Francisco an hour's walk
reaches most of Muni's stops, so each pair builds a few thousand such legs and uses two of them. That Python work holds
the GIL, so each worker process runs at about one core however many threads joblib gives it (2026-12-05, the PM peak's
transit-only step on a 16-core VM: 12 workers at about 110% CPU each, about 5 itineraries a second in all).

The search itself took most of what was left (2026-12-18: 96% of the time, 5 to 20 CPU seconds a pair with BART and
Caltrain beside Muni), since R5's McRaptor follows every trip across the city to find those that reach one place.
r5_java/FastMcRaptor.java is that router without the states that can't reach it in time, with the same final states in
the same order (fast_router(); tools/travel/tests/test_fast_mcraptor.py compares them state by state).

patch() replaces the four cached properties that build those legs. The router still searches the same streets from
the same point with the same request and time limit; McRaptor gets each reached stop's time from R5's own StreetPath
(getDuration(), the number the original rounds out of the Python leg); and a stop's Python leg is built the original
way, from the same router state, the first time an itinerary reads it. So the itineraries, their legs, times and
geometry are the original's, which tools/travel/r5-fast-check.py tests pair by pair against unpatched r5py.

Call patch() in each worker after r5py is imported and before the first DetailedItineraries. Only r5py 1.1.x is
patched; any other version raises, so an upgrade can't change the answers silently.
"""
import copy
import datetime
import functools
import os
import types
import zipfile

PATCHED = False
JNI_CHECK = "-Xcheck:jni"
META = {}   # median_riding_itineraries(adjust=...): (from id, to id) -> the medians and coverage of the last call
WALK_CAP = None   # median_riding_itineraries(walk_cap=...): minutes the walk to and from stops is searched, a test only
from lib.timed_wait import TIMED_WAIT_MIN  # noqa: E402
JAVA_SUPPLIER = True   # McRaptor's per-state list supplier in Java (java_list_supplier()); False: r5py's Python callback
STAY_ON = True   # median_riding_itineraries(): a last ride stays on to its best stop (stay_on()); False: r5py's options as is
PICK_VERSION = "stay-on-1+fastest-by-minute-2"   # what the option set is built by, for the itinerary cache key (convenience-map.py itin_key())
SPLIT_S = 600   # median_trip(): the hour is searched in windows this long, each a fresh McRaptor search
# R5_SINGLE=1 (convenience-map.py --muni-timing matrix): one search over the hour, scored over the minutes it lists
# trips for (scored_minutes()). The trip's minutes then come from R5's travel time matrix and only its waits and
# crowding from this itinerary, at about a fifth of the windowed search's cost (option C, 2026-12-08)
STATS = {"options": 0, "moved": 0}   # riding options seen and last rides moved by stay_on(), in this process
_SUPPLIERS = {}
FAST_ROUTER = not os.environ.get("R5_OWN_ROUTER")   # fast_router(); False: R5's own McRaptor
FAST_JAR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "r5_java", "fast-mcraptor.jar")
FAST_CLASS = "sfworks.FastMcRaptor"
FAST_R5 = "v7.5.1"   # the R5 release FastMcRaptor was written from and checked against
THREADS = int(os.environ.get("R5_THREADS", "2"))   # pairs routed at once in a process (0: r5py's own, half the cores). Most of
# what's left is Python, which runs one thread at a time: 8 threads took 45% more CPU than 2, and longer (2026-12-18)
_ROUTER = None


class State:
    """A McRaptor state copied into Python, field for field, so stay_on() can move a ride's alighting stop."""
    __slots__ = ("back", "time", "boardTime", "pattern", "trip", "stop", "boardStopPosition", "alightStopPosition")

    def __init__(self, s, back):
        self.back = back
        for f in self.__slots__[1:]:
            setattr(self, f, int(getattr(s, f)))

    @classmethod
    def of(cls, back, *values):
        """A state from its numbers, in __slots__'s order (FastMcRaptor.flat())."""
        s = cls.__new__(cls)
        (s.back, s.time, s.boardTime, s.pattern, s.trip, s.stop, s.boardStopPosition, s.alightStopPosition) = (back, *values)
        return s


def ints(java_array):
    """A Java int[] as a list of Python ints, copied in one call."""
    import numpy as np
    return np.asarray(java_array).tolist()


def flat_states(flat):
    """[(departure minute, State)] from FastMcRaptor.flat(): every distinct state is made once, and read in one call."""
    nums, finals = (ints(x) for x in flat)
    made = []
    for i in range(0, len(nums), 8):
        made.append(State.of(made[nums[i]] if nums[i] >= 0 else None, *nums[i + 1:i + 8]))
    return [(finals[i], made[finals[i + 1]]) for i in range(0, len(finals), 2)]


class Pattern:
    """An R5 trip pattern as stay_on() reads it, in Python, each trip's arrivals read once."""

    class _Trips(dict):
        def __init__(self, schedules):
            super().__init__()
            self._s = schedules

        def __missing__(self, trip):
            t = self[trip] = types.SimpleNamespace(arrivals=ints(self._s[trip].arrivals))
            return t

    def __init__(self, p):
        self.hasFrequencies = bool(p.hasFrequencies)
        self.stops = ints(p.stops)
        self.dropoffs = [str(x) for x in p.dropoffs]
        self.tripSchedules = self._Trips(p.tripSchedules)
        self.routeIndex = int(p.routeIndex)


class Patterns(dict):
    """pattern index -> Pattern, each made the first time it's read (r5py's trip_patterns behind it)."""

    def __init__(self, trip_patterns):
        super().__init__()
        self._p = trip_patterns

    def __missing__(self, i):
        p = self[i] = Pattern(self._p[i])
        return p


def _copy_chain(state):
    chain = []
    while state is not None:
        chain.append(state)
        state = state.back
    back = None
    for s in reversed(chain):
        back = State(s, back)
    return back


def stay_on(state, patterns, egress_secs):
    """A final state whose last ride gets off before a later stop on the same vehicle trip that reaches the
    destination sooner, with that ride moved to the best such stop; else the state itself. (state, (old alight
    position, new) or None).

    r5py keeps one final state per departure minute, the last one McRaptor lists, and McRaptor's suboptimal list holds
    paths it would never pick: on 6 December 2026, from a frontage point of block 060750258001001 to Balboa Park at
    8 AM, eight of its twelve riding options took the 29 to Ocean Ave & Cayuga Ave and walked 12.8 minutes, though
    every 29 trip there goes on to Ocean Ave & I-280 On Ramp, two minutes on and a 2.2 minute walk from the station.
    Nobody rides that way, so the option is the same bus to the better stop: the stop on the rest of the trip, where
    dropping off is allowed and the egress search reached, with the earliest arrival plus walk; ties keep the stop R5
    chose. Only the last ride moves: a ride that ends in a transfer is left as R5 built it.
    egress_secs is {mode: {stop: seconds}}, patterns R5's trip patterns (stops, dropoffs, tripSchedules' arrivals)."""
    ride = state.back if state is not None and state.stop == -1 else None
    if ride is None or ride.pattern == -1 or ride.back is None or ride.trip < 0:
        return state, None
    p = patterns[ride.pattern]
    if p.hasFrequencies:
        return state, None
    arr = [int(x) for x in p.tripSchedules[ride.trip].arrivals]
    pos = int(ride.alightStopPosition)
    if arr[pos] != int(ride.time):   # not the trip this state rode: leave it as R5 built it
        return state, None
    stops = [int(x) for x in p.stops]

    def walk(stop):
        secs = [v[stop] for v in egress_secs.values() if stop in v]
        return min(secs) if secs else None
    if walk(stops[pos]) is None:
        return state, None
    best_t, best_k = arr[pos] + walk(stops[pos]), None
    for k in range(pos + 1, len(stops)):
        e = walk(stops[k])
        if e is None or str(p.dropoffs[k]) == "NONE":
            continue
        if arr[k] + e < best_t:
            best_t, best_k = arr[k] + e, k
    if best_k is None:
        return state, None
    new = _copy_chain(state)
    r = new.back
    r.stop, r.time, r.alightStopPosition = stops[best_k], arr[best_k], best_k
    new.time = best_t
    return new, (pos, best_k)


def java_list_supplier(minutes):
    """java.util.function.IntFunction: departure time -> new SuboptimalDominatingList(minutes), built from method handles
    so it runs in Java. r5py passes McRaptor a Python function here, and McRaptor calls it for every stop and round it
    reaches: 2.1 million calls, two-thirds of the time, on 50 high school and commute pairs (2026-12-05 profile), each
    a JNI call back into Python that holds the GIL. The list it makes is the same one."""
    if minutes not in _SUPPLIERS:
        import jpype
        MH = jpype.JClass("java.lang.invoke.MethodHandles")
        MT = jpype.JClass("java.lang.invoke.MethodType")
        Integer, Void = jpype.JClass("java.lang.Integer"), jpype.JClass("java.lang.Void")
        sdl = jpype.JClass("com.conveyal.r5.profile.SuboptimalDominatingList")
        ctor = MH.publicLookup().findConstructor(sdl.class_, MT.methodType(Void.TYPE, Integer.TYPE))
        mh = MH.dropArguments(MH.insertArguments(ctor, 0, jpype.JInt(minutes)), 0, Integer.TYPE)
        _SUPPLIERS[minutes] = jpype.JClass("java.lang.invoke.MethodHandleProxies").asInterfaceInstance(
            jpype.JClass("java.util.function.IntFunction").class_, mh)
    return _SUPPLIERS[minutes]


def fast_router():
    """lib/r5_java/FastMcRaptor.java, R5's McRaptor without the states that can't reach the destination in time, with the
    same final states in the same order; None for R5's own router, with FAST_ROUTER off or an R5 other than FAST_R5.
    A worker calls it once as it starts (convenience-map.py _init()), so a jar that can't be loaded stops the run there
    and no pair is ever routed without it by accident."""
    global _ROUTER, FAST_ROUTER
    if not FAST_ROUTER:
        return None
    if _ROUTER is None:
        check_jar()
        import jpype
        version = str(jpype.JClass("com.conveyal.r5.SoftwareVersion").instance.version)
        if version.split("-")[0] != FAST_R5:
            print("  lib/r5_java was checked against R5 %s, not %s: routing with R5's own router, many times slower"
                  % (FAST_R5, version), flush=True)
            FAST_ROUTER = False
            return None
        try:
            jpype.addClassPath(FAST_JAR)
            _ROUTER = jpype.JClass(FAST_CLASS)
        except Exception as e:  # noqa: BLE001  (a Java error may not survive the trip back from a worker)
            raise RuntimeError("can't load the transit router from %s: %s" % (FAST_JAR, str(e)[:200])) from None
    return _ROUTER


def check_jar():
    """Raises RuntimeError unless FAST_JAR is a readable jar with the router in it (any Python, no JVM)."""
    if not FAST_ROUTER:
        return
    try:
        with zipfile.ZipFile(FAST_JAR) as z:
            z.read(FAST_CLASS.replace(".", "/") + ".class")
    except (OSError, KeyError, zipfile.BadZipFile) as e:
        raise RuntimeError("the transit router's jar %s is missing or damaged (%s): restore it from git, rebuild it with "
                           "lib/r5_java/build.sh, or set R5_OWN_ROUTER=1 for R5's own router" % (FAST_JAR, e)) from None


class Unpaired(ValueError):
    """Some, not all, of a chunk's points are off the street network, so r5py would pair the rest up wrongly."""


def no_jni_check():
    """Before r5py starts its JVM: start it without -Xcheck:jni, a debugging flag that validates every JNI call
    (r5py/util/jvm.py passes it; r5py issue 554 names it as a cost on JPype-heavy paths). It checks calls and changes
    no result. Call before the first `import r5py` in the process; a JVM already running is left as it is."""
    import jpype
    if jpype.isJVMStarted() or getattr(jpype.startJVM, "_r5_fast", False):
        return
    start = jpype.startJVM

    def start_jvm(*args, **kw):
        return start(*[x for x in args if x != JNI_CHECK], **kw)
    start_jvm._r5_fast = True
    jpype.startJVM = start_jvm


def patch():
    """Patch r5py.r5.trip_planner.TripPlanner in this process (idempotent)."""
    global PATCHED
    if PATCHED:
        return
    import r5py
    if not r5py.__version__.startswith("1.1."):
        raise RuntimeError("lib/r5_fast.py was checked against r5py 1.1.x, not %s" % r5py.__version__)
    import jpype
    from r5py.r5 import trip_planner as tp
    import com.conveyal.r5
    import gnu.trove.map
    StreetRouter = com.conveyal.r5.streets.StreetRouter
    StreetPath = com.conveyal.r5.profile.StreetPath

    class LazyLegs(dict):
        """stop -> leg, built on first read from the router's state at the stop, as the original builds every one."""

        def __init__(self, planner, router, mode, leg_cls):
            super().__init__()
            self._p, self._r, self._mode, self._cls = planner, router, mode, leg_cls

        def __missing__(self, stop):
            tl = self._p.transport_network.transit_layer
            state = self._r.getStateAtVertex(tl.get_street_vertex_for_stop(stop))
            leg = self[stop] = self._cls(self._mode, self._p._street_segment_from_router_state(state, self._mode))
            return leg

    def stop_search(self, reverse):
        """{mode: (stop ids, seconds)} and {mode: LazyLegs}, one router per mode, as the original's single router
        reruns per mode (the convenience map asks for WALK only)."""
        request = copy.copy(self.request)
        request._regional_task.reverseSearch = reverse
        rt = self.request._regional_task
        lat, lon = (rt.toLat, rt.toLon) if reverse else (rt.fromLat, rt.fromLon)
        limit = self.MAX_EGRESS_TIME if reverse else self.MAX_ACCESS_TIME
        if WALK_CAP:   # a test of a shorter walk to and from stops (convenience-map.py --walk-cap); r5py has no such limit
            limit = min(limit, datetime.timedelta(minutes=WALK_CAP))
        modes = request.egress_modes if reverse else request.access_modes
        leg_cls = tp.EgressLeg if reverse else tp.AccessLeg
        tl = self.transport_network.transit_layer
        times, legs = {}, {}
        if len(modes) != 1:   # r5py's single router per search, rerun per mode, is only matched for one mode
            raise RuntimeError("lib/r5_fast.py handles one access and one egress mode, not %s" % list(modes))
        for mode in modes:
            router = StreetRouter(self.transport_network.street_layer)
            router.profileRequest = request
            router.setOrigin(lat, lon)
            router.transitStopSearch = True
            router.timeLimitSeconds = round(limit.total_seconds())
            router.streetMode = mode
            router.route()
            stops = list(router.getReachedStops().keys())
            secs = [int(StreetPath(router.getStateAtVertex(tl.get_street_vertex_for_stop(s)), self.transport_network,
                                   False).getDuration()) for s in stops]
            times[mode] = (stops, secs)
            legs[mode] = LazyLegs(self, router, mode, leg_cls)
        return times, legs

    def as_java(times):
        return jpype.JObject(
            {com.conveyal.r5.api.util.LegMode @ mode: gnu.trove.map.hash.TIntIntHashMap(stops, secs)
             for mode, (stops, secs) in times.items()},
            "java.util.Map<com.conveyal.r5.LegMode, gnu.trove.map.TIntIntMap>")

    def access_search(self):
        return stop_search(self, False)

    def egress_search(self):
        return stop_search(self, True)

    props = {
        "_fast_access": access_search,
        "_fast_egress": egress_search,
        "_transit_access_paths": lambda self: self._fast_access[1],
        "_transit_egress_paths": lambda self: self._fast_egress[1],
        "_transit_access_times": lambda self: as_java(self._fast_access[0]),
        "_transit_egress_times": lambda self: as_java(self._fast_egress[0]),
    }
    for name, fn in props.items():
        prop = functools.cached_property(fn)
        prop.__set_name__(tp.TripPlanner, name)
        setattr(tp.TripPlanner, name, prop)
    PATCHED = True


def single_search():
    """True under R5_SINGLE=1: median_trip() searches the hour once (scored_minutes())."""
    return bool(os.environ.get("R5_SINGLE"))


def pick_version():
    """PICK_VERSION, with the single search marked, for the itinerary cache key (convenience-map.py itin_key())."""
    return PICK_VERSION + ("+single-1" if single_search() else "")


def scored_minutes(t_from, t_to, cands, single):
    """The departure minutes fastest_trip() scores (seconds after midnight): every minute of the window, or with one
    search over the hour (single), the minutes up to the last one a listed trip leaves home at, since that search lists
    trips only for its first minutes and a later minute would count as having none."""
    minutes = list(range(int(t_from), int(t_to), 60))
    if single:
        last = max((leave for leave, _t, _i in cands), default=None)
        minutes = [m for m in minutes if last is not None and m <= last]
    return minutes


def search_windows(t_from, t_to, split=None):
    """[(from, to)] seconds after midnight: the departure window cut into pieces split seconds long (SPLIT_S), each
    searched afresh by median_trip(), since one McRaptor search lists trips only for the first minutes of its window."""
    split = split or SPLIT_S
    return [(w, min(w + split, t_to)) for w in range(int(t_from), int(t_to), split)]


def chain_times(state, access_secs, egress_secs):
    """(seconds after midnight a riding trip leaves home, seconds it reaches the door) for a McRaptor final state:
    leaving = reaching the first stop less the walk there, arriving = getting off the last ride plus the walk from it
    (each walk the shortest over the access or egress modes, as r5py's min()). A trip's minutes are the one less the
    other, so nothing is counted twice: r5py's leg sums add a minute to each transfer walk that the next ride's wait
    already holds."""
    leave = arrive = None
    s = state
    while s:
        if s.stop == -1:
            stop = int(s.back.stop)
            arrive = int(s.back.time) + min(v[stop] for v in egress_secs.values() if stop in v)
        elif s.back is None:
            stop = int(s.stop)
            leave = int(s.time) - min(v[stop] for v in access_secs.values() if stop in v)
        s = s.back
    return leave, arrive


def fastest_trip(cands, minutes):  # noqa: C901
    """Bryan, 2026-12-08: "For transit please use the fastest total trip, including walking, using whatever mode
    works." cands [(seconds after midnight the trip leaves home, its door-to-door minutes from then, trip index)],
    minutes every minute of the window (seconds after midnight). Each trip R5 lists leaves home at its own minute and
    its minutes count its wait at the first stop; each minute takes the fastest of the trips leaving at or after it,
    the wait at home until it leaves counted in, so a trip caught by luck counts as a lucky catch only at its own
    minute. The trip scored is the median over the minutes (the upper middle of an even
    count), as R5's travel time matrix takes its median; a minute no riding trip leaves after counts as slower than
    every trip. Adding feeds adds trips, which can only lower a minute's fastest, so the median never gets slower.
    A candidate may carry a fourth element, timed: True for a trip whose rider times their arrival at its first stop
    (lib/timed_wait.py), whose minutes then already hold its planned wait there, so the wait at home before it isn't
    counted (timed_cands()).
    (minutes, trip index), or None when the median minute has no riding trip."""
    cs = sorted(cands)
    vals = []
    for d in sorted(set(minutes)):
        best = (float("inf"), -1)
        for c in cs:
            leave, t, i = c[0], c[1], c[2]
            if leave >= d:
                best = min(best, ((0.0 if len(c) > 3 and c[3] else (leave - d) / 60.0) + t, i))
        vals.append(best)
    if not vals:
        return None
    vals.sort()
    t, i = vals[len(vals) // 2]
    return None if i < 0 else (t, i)


def timed_cands(cands, first, timed_wait_min):
    """Timed arrival (lib/timed_wait.py; Bryan, 2026-12-14: "switch to timed arrival please for buses that are less
    frequent than 12 minutes"): cands as fastest_trip() takes them, each trip i whose first ride first[i] = (timed,
    seconds waited at the first stop) is timed getting that wait replaced by timed_wait_min and the timed flag, so
    fastest_trip() counts no wait at home before it either. A trip keeps its own leaving time for which minutes can
    take it, so a minute's timed figure is never more than timed_wait_min over its schedule figure."""
    out = []
    for leave, t, i in cands:
        tm, w0 = first.get(i, (False, 0))
        out.append((leave, t - w0 / 60.0 + timed_wait_min, i, True) if tm else (leave, t, i))
    return out


def median_riding_itineraries(transport_network, origins, destinations, adjust=None, walk_cap=None, **kw):
    """r5py.DetailedItineraries for pairs (origin i to destination i), keeping only the option convenience-map.py's
    _itins() picks: fastest_trip(), each departure minute's fastest riding trip with its wait at home, and the median
    over the minutes. The rows of that option are the ones DetailedItineraries would return for it, so _itins() reads the
    same minutes and legs; the other options are never turned into legs, and the direct walk (which _itins() skips) is
    not routed. With STAY_ON (the default), each option's last ride first stays on to the stop where the same bus
    reaches the destination soonest (stay_on()), so the options differ from r5py's there; r5-fast-check.py turns it
    off to compare against unpatched r5py.

    With adjust (tools/travel/muni-actual-waits.py's Adjuster), each riding option's minutes also get its rides'
    measured excess waits and crowding, and fastest_trip() runs on schedule + excess wait + crowding at the
    multiplier, each option first timed where its first ride's line-hour is (timed_cands(), adjust.timed_first()).
    META[(from id, to id)] holds fastest_trip()'s minutes on the schedule ("sched"), timed ("timed"),
    plus excess wait ("ewt"), plus crowding at the multiplier ("crowd") and on MTC's bands ("ukdft"), and the kept
    option's coverage counts ("cov"). A pair whose two ends are one point keeps r5py's own pick, with no adjustment
    (cov "same_point").

    walk_cap (minutes, a test only) stops the walk to and from stops there; r5py itself searches MAX_ACCESS_TIME.

    How: TripPlanner.transit_paths, line for line, but each final state's legs as numbers first: its seconds of travel
    and wait per leg, its stops, times and route, which decide both the median and r5py's duplicate check (r5py drops
    a trip equal to one already listed). Two trips with the same numbers are equal unless a ride runs on another
    pattern with another shape, so then the two rides' geometry and distance are compared, as r5py compares them. Only
    the picked trip is then built with r5py's own leg classes, with the shared access and egress legs' last-set clock
    times, as r5py leaves them. Pairs whose two ends are the same point go through r5py
    unchanged. Call patch() first."""
    import collections
    import datetime
    import pandas
    import r5py
    from r5py.r5 import detailed_itineraries as di
    from r5py.r5 import trip_planner as tp
    import com.conveyal.r5
    global _MRI, ADJUST, WALK_CAP
    ADJUST, WALK_CAP = adjust, walk_cap
    if "_MRI" not in globals():
        StreetPath = com.conveyal.r5.profile.StreetPath
        StreetRouter = com.conveyal.r5.streets.StreetRouter

        class MedianRiding(di.DetailedItineraries):
            NUM_THREADS = THREADS or di.DetailedItineraries.NUM_THREADS

            def _prepare_origins_destinations(self):
                """r5py drops a point it can't snap to a street, then pairs what's left by position."""
                ids = [list(x.id) for x in (self.origins, self.destinations)]
                try:
                    super()._prepare_origins_destinations()
                except ValueError as e:
                    if "After snapping, no valid" in str(e) or [len(self.origins), len(self.destinations)] == [len(x) for x in ids]:
                        raise
                if [list(self.origins.id), list(self.destinations.id)] != ids:
                    raise Unpaired("some of the pairs' points are off the street network")

            def _travel_details_per_od_pair(self, from_id, to_id):
                origin = self.origins[self.origins.id == from_id]
                destination = self.destinations[self.destinations.id == to_id]
                request = copy.copy(self.request)
                rt = request._regional_task
                rt.fromLat = origin.geometry.item().y
                rt.fromLon = origin.geometry.item().x
                rt.toLat = destination.geometry.item().y
                rt.toLon = destination.geometry.item().x
                planner = tp.TripPlanner(self.transport_network, request)
                if rt.fromLat == rt.toLat and rt.fromLon == rt.toLon:
                    rows = pick_rows(from_id, to_id, planner.trips, self.COLUMNS)
                    if ADJUST is not None and len(rows):
                        t = sum(x.total_seconds() / 60.0 for c in ("travel_time", "wait_time") for x in rows[c])
                        META[(from_id, to_id)] = {"sched": t, "timed": t, "ewt": t, "crowd": t, "ukdft": t,
                                                  "cov": {"same_point": 1}}
                    return rows
                trip, meta = median_trip(planner)
                if meta is not None:
                    META[(from_id, to_id)] = meta
                if trip is None:
                    return pandas.DataFrame([], columns=self.COLUMNS)
                return pandas.DataFrame([[from_id, to_id, 0] + seg for seg in trip.as_table()], columns=self.COLUMNS)

        def pick_rows(from_id, to_id, trips, columns):
            """The original path: every option, then the median riding one's rows (as _itins() would pick)."""
            opts = []
            for i, t in enumerate(trips):
                if all(str(leg.transport_mode).split(".")[-1] == "WALK" for leg in t.legs):
                    continue
                opts.append((sum(leg.travel_time.total_seconds() / 60.0 for leg in t.legs)
                             + sum(leg.wait_time.total_seconds() / 60.0 for leg in t.legs), i))
            if not opts:
                return pandas.DataFrame([], columns=columns)
            opts.sort()
            t = trips[opts[len(opts) // 2][1]]
            return pandas.DataFrame([[from_id, to_id, 0] + seg for seg in t.as_table()], columns=columns)

        def median_trip(self):
            """TripPlanner.transit_paths' loop on numbers; the median riding trip built as r5py builds it, or None."""
            request = copy.copy(self.request)
            midnight = self.request.departure.replace(hour=0, minute=0, second=0, microsecond=0)
            suboptimal_minutes = max(self.request._regional_task.suboptimalMinutes, 0)
            tl = self.transport_network.transit_layer
            if not net_patterns or net_patterns[0][0] is not self.transport_network:
                net_patterns[:] = [(self.transport_network, Patterns(tl.trip_patterns))]
            patterns = net_patterns[0][1]

            list_supplier_callback = (java_list_supplier(suboptimal_minutes) if JAVA_SUPPLIER else
                                      lambda departure_time: com.conveyal.r5.profile.SuboptimalDominatingList(
                                          suboptimal_minutes))

            # R5's McRaptor keeps its best arrival from one departure minute to the next, so in one search over the
            # hour the later minutes list no trips (the median pair's last listed minute was 8:10 on 2026-12-08, the
            # Fable review). So the hour is searched in SPLIT_S windows, each a fresh search on the same walks to and
            # from the stops, and every state each lists is kept (r5py keeps only the last one per minute)
            rt0 = self.request._regional_task
            t_from, t_to = int(rt0.fromTime), int(rt0.toTime)
            final = []   # (departure minute, seconds after midnight; state)
            single = single_search()
            for w0, w1 in ([(t_from, t_to)] if single else search_windows(t_from, t_to)):
                request = copy.copy(self.request)
                request._regional_task.fromTime = w0
                request._regional_task.toTime = w1
                times = (self._transit_access_times, self._transit_egress_times)
                fast = fast_router()
                if fast is not None and fast.supports(self.transport_network, request, *times, suboptimal_minutes):
                    router = fast(self.transport_network, request, *times, suboptimal_minutes)
                else:
                    router = com.conveyal.r5.profile.McRaptorSuboptimalPathProfileRouter(
                        self.transport_network, request, *times, list_supplier_callback, None, True)
                router.route()
                if fast is not None and isinstance(router, fast):
                    final += flat_states(router.flat())
                    continue
                for departure_time, states in zip(router.finalStatesByDepartureTime.keys(),
                                                  router.finalStatesByDepartureTime.values()):
                    for state in list(states):
                        final.append((int(departure_time), state))
            access_secs = {m: dict(zip(*v)) for m, v in self._fast_access[0].items()}
            egress_secs = {m: dict(zip(*v)) for m, v in self._fast_egress[0].items()}
            transfer_secs = {}
            last_access, last_egress = {}, {}   # stop -> (departure, arrival) as last set on the shared leg
            trips = []    # (key, travel seconds per leg, wait seconds per leg, riding, final state, rides' numbers,
            #               seconds waited at the first stop)
            keys = {}     # key -> the (pattern, board, alight) of each ride, per trip kept with that key
            hop_cache = {}

            def same_rides(p1, p2):
                """r5py compares a ride's geometry and distance, not its pattern: two patterns can share both."""
                for x, y in zip(p1, p2):
                    if x != y and ride_shape(self, x, hop_cache) != ride_shape(self, y, hop_cache):
                        return False
                return True
            cands = []    # (seconds after midnight it leaves home, door-to-door minutes from then, trip index)
            for dmin, state in final:
                if STAY_ON:   # a last ride gets off where the same bus gets there soonest
                    state, moved = stay_on(state, patterns, egress_secs)
                    STATS["options"] += 1
                    STATS["moved"] += moved is not None
                key, travel, wait, riding, rides, nums, w0 = [], [], [], False, [], [], 0
                s = state
                while s:
                    if s.stop == -1:   # egress: the shortest over the egress modes, as r5py's min()
                        stop = int(s.back.stop)
                        secs = min(v[stop] for v in egress_secs.values() if stop in v)
                        dep = midnight + datetime.timedelta(seconds=int(s.back.time)) + tp.ONE_MINUTE
                        last_egress[stop] = (dep, dep + datetime.timedelta(seconds=secs))
                        key.append(("E", stop)); travel.append(secs); wait.append(0)
                    elif s.back is None:   # access
                        stop = int(s.stop)
                        secs = min(v[stop] for v in access_secs.values() if stop in v)
                        arr = midnight + datetime.timedelta(seconds=int(s.time))
                        last_access[stop] = (arr - datetime.timedelta(seconds=secs), arr)
                        key.append(("A", stop)); travel.append(secs); wait.append(0)
                    elif s.pattern == -1:   # transfer
                        a, b = int(s.back.stop), int(s.stop)
                        if (a, b) not in transfer_secs:
                            transfer_secs[(a, b)] = transfer_duration(self, a, b)
                        secs = transfer_secs[(a, b)]
                        bt, t = int(s.back.time), int(s.time)
                        key.append(("T", a, b, bt, t)); travel.append(secs); wait.append(t - bt - secs + 60)
                    else:   # a ride
                        bt, board, t = int(s.back.time), int(s.boardTime), int(s.time)
                        route = patterns[s.pattern].routeIndex
                        key.append(("R", route, int(s.back.stop), int(s.stop), board, t, bt))
                        travel.append(t - board); wait.append(board - bt); riding = True
                        if s.back.back is None:   # the first ride, boarded from the walk to its stop
                            w0 = board - bt
                        rides.append((int(s.pattern), int(s.boardStopPosition), int(s.alightStopPosition)))
                        nums.append((int(s.pattern), board, t))
                    s = s.back
                key, rides = tuple(reversed(key)), tuple(reversed(rides))
                if not riding:   # the walk all the way: the map's walk mode times it, and every figure takes the
                    continue     # best of Muni, walk and bike per trip
                # when it leaves home, and its minutes from then; fastest_trip() adds the wait at home before it
                leave, arrive = chain_times(state, access_secs, egress_secs)
                if leave < dmin:
                    STATS["early"] = STATS.get("early", 0) + 1
                # its minutes are its arrival less its leaving: summing the legs counted r5py's extra minute on
                # each transfer walk, which the next ride's wait already holds (0.85 minutes a transfer, the review)
                door = (arrive - leave) / 60.0
                # r5py: "R5 sometimes reports the same path more than once": one trip, listed once
                same = [i for r, i in keys.get(key, []) if same_rides(rides, r)]
                if same:
                    cands.append((leave, door, same[0]))
                    continue
                keys.setdefault(key, []).append((rides, len(trips)))
                cands.append((leave, door, len(trips)))
                trips.append((key, list(reversed(travel)), list(reversed(wait)), riding, state, nums, w0))
            if not cands:
                return None, None
            minutes = scored_minutes(t_from, t_to, cands, single)
            meta = None
            if ADJUST is None:
                got = fastest_trip(cands, minutes)
                if got is None:
                    return None, None
                pick = got[1]
                meta = {"sched": got[0]}
            else:
                adj, first = {}, {}
                for i in {i for _d, _t, i in cands}:
                    rn = ride_numbers(self, trips[i][5])
                    adj[i] = ADJUST.rides(rn)
                    r0 = rn[-1]   # nums run from the last ride back, so the first ride is the last
                    first[i] = (ADJUST.timed_first(r0[0], r0[1], r0[3]), trips[i][6])
                med = {"sched": fastest_trip(cands, minutes)}
                tc = timed_cands(cands, first, TIMED_WAIT_MIN)
                for name, f in (("timed", lambda i: 0.0), ("ewt", lambda i: adj[i][0]),
                                ("crowd", lambda i: adj[i][0] + adj[i][1]), ("ukdft", lambda i: adj[i][0] + adj[i][2])):
                    med[name] = fastest_trip([(c[0], c[1] + f(c[2])) + tuple(c[2:]) for c in tc], minutes)
                if med["crowd"] is None:
                    return None, None
                pick = med["crowd"][1]
                cov = collections.Counter()
                ADJUST.rides(ride_numbers(self, trips[pick][5]), cov)
                cov["first_timed" if first[pick][0] else "first_random"] += 1
                meta = dict({k: (None if v is None else v[0]) for k, v in med.items()}, cov=dict(cov))
            ds = sorted({d for d, _s in final})
            meta["listed"] = [len(ds), ds[0], ds[-1]] if ds else [0, None, None]   # departure minutes R5 listed
            return build_trip(self, trips[pick][4], midnight, last_access, last_egress), meta

        route_info = {}
        net_patterns = []   # [(the last network routed on, its Patterns)]

        def ride_numbers(self, nums):
            """[(GTFS route, mode, GTFS direction_id or None, boarding seconds, ride minutes)] for an option's rides."""
            tl = self.transport_network.transit_layer
            out = []
            for pattern, board, t in nums:
                if pattern not in route_info:
                    p = tl.trip_patterns[pattern]
                    route = tl.routes[p.routeIndex]
                    d = int(p.directionId)
                    route_info[pattern] = (str(route.route_id), str(
                        com.conveyal.r5.transit.TransitLayer.getTransitModes(route.route_type).toString()),
                        None if d < 0 else d)
                r, m, d = route_info[pattern]
                out.append((r, m, d, board, (t - board) / 60.0))
            return out

        def ride_shape(self, ride, cache):
            """(geometry as WKB, distance) of a ride's hops, as r5py builds them for a TransitLeg."""
            if ride not in cache:
                tl = self.transport_network.transit_layer
                pattern, b, a = ride
                hops = list(tl.trip_patterns[pattern].getHopGeometries(tl))[b:a]
                g = tp.shapely.line_merge(tp.shapely.MultiLineString([tp.shapely.from_wkt(str(h.toText())) for h in hops]))
                cache[ride] = (g.wkb, tp.shapely.ops.transform(self._crs_transformer_function, g).length)
            return cache[ride]

        def transfer_duration(self, a, b):
            """Seconds of r5py's _transit_transfer_path(a, b), without its geometry."""
            request = copy.copy(self.request)
            router = StreetRouter(self.transport_network.street_layer)
            router.profileRequest = request
            router.streetMode = tp.TransportMode.WALK
            get = self.transport_network.transit_layer._transit_layer.getCoordinateForStopFixed
            fa, fb = get(a), get(b)
            router.setOrigin(fa.getY() / tp.COORDINATE_CORRECTION_FACTOR, fa.getX() / tp.COORDINATE_CORRECTION_FACTOR)
            router.setDestination(fb.getY() / tp.COORDINATE_CORRECTION_FACTOR, fb.getX() / tp.COORDINATE_CORRECTION_FACTOR)
            router.route()
            st = router.getState(router.getDestinationSplit())
            return int(StreetPath(st, self.transport_network, False).getDuration())

        def build_trip(self, state, midnight, last_access, last_egress):
            """One final state's Trip, leg for leg as TripPlanner.transit_paths builds it."""
            tl = self.transport_network.transit_layer
            trip = tp.Trip()
            while state:
                if state.stop == -1:
                    stop = int(state.back.stop)
                    leg = min([self._transit_egress_paths[m][stop] for m in self._transit_egress_paths])
                    leg.wait_time = tp.ZERO_SECONDS
                    leg.departure_time, leg.arrival_time = last_egress[stop]
                elif state.back is None:
                    stop = int(state.stop)
                    leg = min([self._transit_access_paths[m][stop] for m in self._transit_access_paths])
                    leg.wait_time = tp.ZERO_SECONDS
                    leg.departure_time, leg.arrival_time = last_access[stop]
                elif state.pattern == -1:
                    leg = self._transit_transfer_path(state.back.stop, state.stop)
                    leg.departure_time = midnight + datetime.timedelta(seconds=state.back.time) + tp.ONE_MINUTE
                    leg.arrival_time = leg.departure_time + leg.travel_time
                    leg.wait_time = (datetime.timedelta(seconds=(state.time - state.back.time)) - leg.travel_time
                                     + tp.ONE_MINUTE)
                else:
                    pattern = tl.trip_patterns[state.pattern]
                    start_stop_id = tl.get_stop_id_from_index(state.back.stop).split(":")[1]
                    end_stop = tl.get_stop_id_from_index(state.stop)
                    route = tl.routes[pattern.routeIndex]
                    hops = list(pattern.getHopGeometries(tl))[state.boardStopPosition:state.alightStopPosition]
                    geometry = tp.shapely.line_merge(tp.shapely.MultiLineString(
                        [tp.shapely.from_wkt(str(g.toText())) for g in hops]))
                    leg = tp.TransitLeg(
                        transport_mode=tp.TransportMode(
                            com.conveyal.r5.transit.TransitLayer.getTransitModes(route.route_type).toString()),
                        departure_time=midnight + datetime.timedelta(seconds=state.boardTime),
                        distance=tp.shapely.ops.transform(self._crs_transformer_function, geometry).length,
                        travel_time=datetime.timedelta(seconds=(state.time - state.boardTime)),
                        wait_time=datetime.timedelta(seconds=(state.boardTime - state.back.time)),
                        feed=str(end_stop.split(":")[0]), agency_id=str(route.agency_id), route_id=str(route.route_id),
                        start_stop_id=str(start_stop_id), end_stop_id=str(end_stop.split(":")[1]), geometry=geometry)
                trip = leg + trip
                state = state.back
            return trip

        _MRI = MedianRiding
    return _MRI(transport_network, origins=origins, destinations=destinations, **kw)
