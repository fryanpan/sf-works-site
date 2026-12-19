package sfworks;

import com.conveyal.r5.api.util.LegMode;
import com.conveyal.r5.profile.McRaptorSuboptimalPathProfileRouter;
import com.conveyal.r5.profile.McRaptorSuboptimalPathProfileRouter.McRaptorState;
import com.conveyal.r5.profile.ProfileRequest;
import com.conveyal.r5.transit.TransitLayer;
import com.conveyal.r5.transit.TransportNetwork;
import com.conveyal.r5.transit.TripPattern;
import com.conveyal.r5.transit.TripSchedule;
import gnu.trove.list.TIntList;
import gnu.trove.list.array.TIntArrayList;
import gnu.trove.map.TIntIntMap;
import gnu.trove.map.TIntObjectMap;
import gnu.trove.map.hash.TIntObjectHashMap;

import java.lang.reflect.Method;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.BitSet;
import java.util.Collection;
import java.util.Collections;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.WeakHashMap;
import java.util.concurrent.ConcurrentHashMap;

/**
 * R5 v7.5.1's McRaptorSuboptimalPathProfileRouter for one case, with the same final states in the same order: a
 * scheduled network, one access and one egress mode, a destination, SuboptimalDominatingList lists and no fares.
 * supports() says whether a request is that case. Adapted from R5 (Conveyal, MIT License).
 *
 * What it leaves out: a state that can't be part of a trip R5 would list. For each departure minute, quick() finds one
 * good arrival at the destination, and lastTimes() the last moment at each stop from which some run of the timetable
 * still reaches the destination within the margin of that arrival; a state later than that is not made. R5 drops its
 * trips too, since the destination's list keeps only arrivals within the margin of the best, but only after following
 * them across the city. Such a state can't push a kept one out of a stop's list either: it could only beat a later
 * arrival at its stop, which is past the last moment as well. All of this holds only if the search then finds an
 * arrival no later than quick()'s, so route() checks that, and searches the minute again without the bound if not.
 * R5's own pruning (the best arrival over all the departure minutes so far) is kept as it is, since it decides which
 * minutes list trips.
 */
public class FastMcRaptor {
    private static final int BOARD_SLACK = McRaptorSuboptimalPathProfileRouter.BOARD_SLACK;
    private static final int INF = Integer.MAX_VALUE / 4;
    /** each network's timetables by date, modes and walking speed, dropped with the network */
    private static final Map<TransitLayer, Map<String, Net>> NETS = Collections.synchronizedMap(new WeakHashMap<>());

    public final TIntObjectMap<Collection<McRaptorState>> finalStatesByDepartureTime = new TIntObjectHashMap<>();
    /** states made, for tests and timing */
    public long made = 0;
    /** departure minutes searched again without the bound */
    public int again = 0;
    /** tests only: false leaves every state in, as R5 does */
    public boolean bound = true;
    /** tests only: seconds to take off quick()'s arrival, so that it's wrong and the minute has to be searched again */
    public int guessEarly = 0;

    private final TransportNetwork network;
    private final ProfileRequest req;
    private final Map<LegMode, TIntIntMap> accessTimes, egressTimes;
    private final LegMode accessMode, egressMode;
    private final TIntIntMap access, egress;
    private final int margin;            // seconds the stops' and the destination's lists keep past their best
    private final int requestMargin;     // seconds R5's own target pruning allows
    private final Net net;
    private final int[] egressAt;        // seconds from each stop to the destination on foot, -1 for none
    private final int[] lastRide, lastAny;   // last moment at a stop to still make it: by a ride from here; by a ride, egress or transfer
    private int lastArrive, lastAlight;      // what lastTimes() last ran on
    private final Bag[] bags;
    private final List<Integer> used = new ArrayList<>();
    private final BitSet touchedStops, touchedPatterns, nearDestination;
    private int round, bestAtTarget = Integer.MAX_VALUE, bestThisDeparture;
    private boolean bounded;
    private final int latest;

    /** The network's timetable on one date as arrays, shared by every search on it. */
    private static class Net {
        int stops;
        TripPattern[] pattern;        // null where the pattern doesn't run that day or its mode isn't asked for
        boolean[] repeats;            // the pattern calls at a stop twice
        int[][] trips;                // pattern -> the indices of its trips that run that day
        int[][][] latestDep;          // pattern, stop position -> the latest departure of its running trips up to each one
        TripSchedule[][] runs;        // pattern -> those trips
        int[][] patternsForStop;
        int[][] transferTo, transferSecs;       // stop -> the stops R5 walks to from it, and seconds
        int[][] transferFrom, transferFromSecs; // the same walks by the stop they end at
        boolean frequencies;
    }

    private static Net net(TransportNetwork network, ProfileRequest req) {
        return NETS.computeIfAbsent(network.transitLayer, t -> new ConcurrentHashMap<>())
                .computeIfAbsent(req.date + "|" + req.transitModes + "|" + req.walkSpeed, k -> build(network.transitLayer, req));
    }

    private static Net build(TransitLayer tl, ProfileRequest req) {
        Net n = new Net();
        BitSet active = tl.getActiveServicesForDate(req.date);
        int np = tl.tripPatterns.size();
        n.stops = tl.getStopCount();
        n.pattern = new TripPattern[np];
        n.repeats = new boolean[np];
        n.trips = new int[np][];
        n.latestDep = new int[np][][];
        n.runs = new TripSchedule[np][];
        for (int p = 0; p < np; p++) {
            TripPattern pat = tl.tripPatterns.get(p);
            if (!pat.servicesActive.intersects(active)
                    || !req.transitModes.contains(TransitLayer.getTransitModes(tl.routes.get(pat.routeIndex).route_type))) continue;
            if (pat.hasFrequencies) n.frequencies = true;
            n.pattern[p] = pat;
            int len = pat.stops.length;
            n.repeats[p] = Arrays.stream(pat.stops).distinct().count() < len;
            List<Integer> run = new ArrayList<>();
            for (int t = 0; t < pat.tripSchedules.size(); t++) {
                if (active.get(pat.tripSchedules.get(t).serviceCode)) run.add(t);
            }
            n.trips[p] = run.stream().mapToInt(x -> x).toArray();
            n.latestDep[p] = new int[len][run.size()];
            n.runs[p] = run.stream().map(t -> pat.tripSchedules.get(t)).toArray(TripSchedule[]::new);
            for (int i = 0; i < run.size(); i++) {
                for (int k = 0; k < len; k++) {
                    int dep = n.runs[p][i].departures[k];
                    n.latestDep[p][k][i] = i == 0 ? dep : Math.max(dep, n.latestDep[p][k][i - 1]);
                }
            }
        }
        n.patternsForStop = new int[n.stops][];
        n.transferTo = new int[n.stops][];
        n.transferSecs = new int[n.stops][];
        double walk = req.walkSpeed * 1000;
        for (int s = 0; s < n.stops; s++) {
            n.patternsForStop[s] = tl.patternsForStop.get(s).toArray();
            TIntList t = tl.streetTransfers.get(s);
            int m = t == null ? 0 : t.size() / 2;
            n.transferTo[s] = new int[m];
            n.transferSecs[s] = new int[m];
            for (int i = 0; i < m; i++) {
                n.transferTo[s][i] = t.get(2 * i);
                n.transferSecs[s][i] = (int) (t.get(2 * i + 1) / walk);
            }
        }
        TIntArrayList[] from = new TIntArrayList[n.stops], secs = new TIntArrayList[n.stops];
        for (int s = 0; s < n.stops; s++) {
            from[s] = new TIntArrayList();
            secs[s] = new TIntArrayList();
        }
        for (int s = 0; s < n.stops; s++) {
            for (int i = 0; i < n.transferTo[s].length; i++) {
                from[n.transferTo[s][i]].add(s);
                secs[n.transferTo[s][i]].add(n.transferSecs[s][i]);
            }
        }
        n.transferFrom = Arrays.stream(from).map(TIntArrayList::toArray).toArray(int[][]::new);
        n.transferFromSecs = Arrays.stream(secs).map(TIntArrayList::toArray).toArray(int[][]::new);
        return n;
    }

    /** Whether this search is the case the class covers; otherwise use R5's router. */
    public static boolean supports(TransportNetwork network, ProfileRequest req, Map<LegMode, TIntIntMap> accessTimes,
                                   Map<LegMode, TIntIntMap> egressTimes, int suboptimalMinutes) {
        // a negative margin prunes trips R5's search would still need to reach the same states
        return suboptimalMinutes >= 0 && req.suboptimalMinutes >= 0 && accessTimes.size() == 1 && egressTimes.size() == 1 && !req.wheelchair && req.monteCarloDraws != 200
                && !net(network, req).frequencies;
    }

    public FastMcRaptor(TransportNetwork network, ProfileRequest req, Map<LegMode, TIntIntMap> accessTimes,
                        Map<LegMode, TIntIntMap> egressTimes, int suboptimalMinutes) {
        if (!supports(network, req, accessTimes, egressTimes, suboptimalMinutes)) throw new IllegalArgumentException("FastMcRaptor: not a supported request");
        this.network = network;
        this.req = req;
        this.accessTimes = accessTimes;
        this.egressTimes = egressTimes;
        accessMode = accessTimes.keySet().iterator().next();
        egressMode = egressTimes.keySet().iterator().next();
        access = accessTimes.get(accessMode);
        egress = egressTimes.get(egressMode);
        margin = suboptimalMinutes * 60;
        requestMargin = req.suboptimalMinutes * 60;
        latest = req.toTime + req.maxTripDurationMinutes * 60;
        net = net(network, req);
        bags = new Bag[net.stops];
        touchedStops = new BitSet(net.stops);
        touchedPatterns = new BitSet(net.pattern.length);
        nearDestination = new BitSet(net.pattern.length);
        egressAt = new int[net.stops];
        Arrays.fill(egressAt, -1);
        egress.forEachEntry((s, t) -> {
            egressAt[s] = t;
            for (int p : net.patternsForStop[s]) nearDestination.set(p);
            return true;
        });
        lastRide = new int[net.stops];
        lastAny = new int[net.stops];
    }

    /** The first of pattern p's running trips, in its order, that leaves stop position k after the slack; or their count. */
    private int board(int p, int k, int time) {
        int[] dep = net.latestDep[p][k];
        int lo = 0, hi = dep.length;
        while (lo < hi) {
            int mid = (lo + hi) >>> 1;
            if (dep[mid] > time + BOARD_SLACK) hi = mid; else lo = mid + 1;
        }
        return lo;
    }

    /**
     * An arrival at the destination by one earliest-arrival search (plain RAPTOR), under R5's own pruning as it stands
     * at the start of this departure minute; INF when it finds none. Only a starting bound: route() checks it.
     */
    private int quick(int departure, int lastAlight) {
        int[] at = new int[net.stops], before = new int[net.stops];   // earliest time at each stop; as of the last round
        Arrays.fill(at, INF);
        int[] best = {INF};
        BitSet touched = new BitSet(net.stops), patterns = new BitSet(net.pattern.length);
        access.forEachEntry((stop, secs) -> {
            if (departure + secs <= lastAlight) {
                at[stop] = departure + secs;
                touched.set(stop);
            }
            return true;
        });
        int[] rode = new int[net.stops];
        for (int r = 1; r <= req.maxRides && !touched.isEmpty(); r++) {
            patterns.clear();
            for (int s = touched.nextSetBit(0); s >= 0; s = touched.nextSetBit(s + 1)) {
                for (int p : net.patternsForStop[s]) if (net.pattern[p] != null) patterns.set(p);
            }
            touched.clear();
            System.arraycopy(at, 0, before, 0, at.length);
            Arrays.fill(rode, INF);
            BitSet off = new BitSet(net.stops);
            for (int p = patterns.nextSetBit(0); p >= 0; p = patterns.nextSetBit(p + 1)) {
                int[] stops = net.pattern[p].stops;
                int n = net.runs[p].length, on = n;
                for (int k = 0; k < stops.length; k++) {
                    int s = stops[k];
                    if (on < n) {
                        int t = net.runs[p][on].arrivals[k];
                        if (t <= lastAlight && t < best[0]) {
                            if (egressAt[s] >= 0) best[0] = Math.min(best[0], t + egressAt[s]);
                            if (t < at[s]) {
                                at[s] = rode[s] = t;
                                off.set(s);
                            }
                        }
                    }
                    if (before[s] < INF) on = Math.min(on, board(p, k, before[s]));
                }
            }
            touched.or(off);
            for (int s = off.nextSetBit(0); s >= 0; s = off.nextSetBit(s + 1)) {
                for (int i = 0; i < net.transferTo[s].length; i++) {
                    int to = net.transferTo[s][i], t = rode[s] + net.transferSecs[s][i];
                    if (t < at[to] && t <= lastAlight && t < best[0]) {
                        at[to] = t;
                        touched.set(to);
                    }
                }
            }
        }
        return best[0];
    }

    /**
     * lastRide and lastAny for reaching the destination by lastArrive, off the last ride by lastAlight, on any trip that
     * runs at or after from. Raised until none changes: stopping sooner would leave one too early, and drop a trip R5
     * lists. Any running trip that can be caught counts, where R5 boards one of them, so the times are never too early.
     */
    private void lastTimes(int from, int lastArrive, int lastAlight) {
        if (lastArrive == this.lastArrive && lastAlight == this.lastAlight) return;   // an earlier minute's covers this one
        this.lastArrive = lastArrive;
        this.lastAlight = lastAlight;
        Arrays.fill(lastRide, -1);
        BitSet changed = new BitSet(net.stops);
        for (int s = 0; s < net.stops; s++) {
            lastAny[s] = egressAt[s] >= 0 ? Math.min(lastArrive - egressAt[s], lastAlight) : -1;
            if (lastAny[s] >= from) changed.set(s);
        }
        BitSet patterns = new BitSet(net.pattern.length);
        while (!changed.isEmpty()) {
            patterns.clear();
            for (int s = changed.nextSetBit(0); s >= 0; s = changed.nextSetBit(s + 1)) {
                for (int p : net.patternsForStop[s]) if (net.pattern[p] != null) patterns.set(p);
            }
            changed.clear();
            BitSet rides = new BitSet(net.stops);
            for (int p = patterns.nextSetBit(0); p >= 0; p = patterns.nextSetBit(p + 1)) {
                int[] stops = net.pattern[p].stops;
                int end = stops.length - 1;
                for (TripSchedule t : net.runs[p]) {
                    if (t.departures[0] > lastAlight || t.arrivals[end] < from) continue;
                    boolean makes = false;
                    for (int k = end; k >= 0; k--) {
                        int s = stops[k], leave = t.departures[k] - BOARD_SLACK - 1;
                        if (makes && leave > lastRide[s]) {
                            lastRide[s] = leave;
                            rides.set(s);
                            if (leave > lastAny[s]) {
                                lastAny[s] = leave;
                                changed.set(s);
                            }
                        }
                        if (t.arrivals[k] <= lastAny[s]) makes = true;
                    }
                }
            }
            for (int to = rides.nextSetBit(0); to >= 0; to = rides.nextSetBit(to + 1)) {
                for (int i = 0; i < net.transferFrom[to].length; i++) {
                    int s = net.transferFrom[to][i], leave = lastRide[to] - net.transferFromSecs[to][i];
                    if (leave > lastAny[s]) {
                        lastAny[s] = leave;
                        changed.set(s);
                    }
                }
            }
        }
    }

    /** SuboptimalDominatingList for one access mode: insertion order kept, as its linked list keeps it. */
    private static final class Dominating extends java.util.AbstractList<McRaptorState> {
        McRaptorState[] a = new McRaptorState[8];
        int n = 0;

        boolean offer(McRaptorState x, int margin) {
            int w = 0;
            for (int i = 0; i < n; i++) {
                McRaptorState o = a[i];
                if (dominates(o, x, margin)) {
                    if (w < i) {
                        System.arraycopy(a, i, a, w, n - i);
                        n -= i - w;
                    }
                    return false;
                }
                if (!dominates(x, o, margin)) a[w++] = o;
            }
            n = w;
            if (n == a.length) a = Arrays.copyOf(a, 2 * n);
            a[n++] = x;
            return true;
        }

        private static boolean dominates(McRaptorState x, McRaptorState y, int margin) {
            return x.round < y.round && x.time <= y.time || x.time + margin < y.time;
        }

        @Override public McRaptorState get(int i) {
            if (i >= n) throw new IndexOutOfBoundsException();
            return a[i];
        }

        @Override public int size() {
            return n;
        }
    }

    private static final class Bag {
        final Dominating best = new Dominating(), nonTransfer = new Dominating();
        McRaptorState[] last;   // the best states made in the last round, as they stood when this one began

        boolean offer(McRaptorState x, int margin) {
            boolean ret = best.offer(x, margin);
            if (x.pattern != -1 && nonTransfer.offer(x, margin)) ret = true;
            return ret;
        }
    }

    /** The departure minutes R5 samples for this request, from its own router. */
    @SuppressWarnings("unchecked")
    private List<Integer> departures() {
        try {
            McRaptorSuboptimalPathProfileRouter r = new McRaptorSuboptimalPathProfileRouter(network, req, accessTimes,
                    egressTimes, null, null, true);
            Method m = McRaptorSuboptimalPathProfileRouter.class.getDeclaredMethod("generateDepartureTimesToSample", ProfileRequest.class);
            m.setAccessible(true);
            List<Integer> out = new ArrayList<>();
            while (out.size() != req.monteCarloDraws) out = (List<Integer>) m.invoke(r, req);
            return out;
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }

    public void route() {
        for (int departure : departures()) {
            int targetBefore = bestAtTarget;
            // R5 makes no state later than this in this departure minute (add()'s first two tests)
            int lastAlight = req.maxFare < 0 && targetBefore < Integer.MAX_VALUE ? Math.min(latest, targetBefore + requestMargin) : latest;
            int arrival = bound ? quick(departure, lastAlight) : INF;
            if (arrival < INF) arrival -= guessEarly;
            bounded = bound;
            if (bounded) lastTimes(departure, arrival + margin, lastAlight);
            Dominating out = search(departure);
            if (bounded && arrival < INF && bestThisDeparture > arrival) {
                again++;
                bounded = false;
                bestAtTarget = targetBefore;
                out = search(departure);
            }
            finalStatesByDepartureTime.put(departure, out);
        }
    }

    /** One departure minute: every round, then the final states. */
    private Dominating search(int departure) {
        for (int s : used) bags[s] = null;
        used.clear();
        touchedPatterns.clear();
        touchedStops.clear();
        bestThisDeparture = INF;
        round = 0;
        access.forEachEntry((stop, secs) -> {
            if (add(stop, -1, -1, departure + secs, -1, -1, -1, null)) touchedStops.set(stop);
            return true;
        });
        markPatterns();
        round++;
        while (oneRound() && round < req.maxRides + 1);
        Dominating out = new Dominating();
        egress.forEachEntry((stop, secs) -> {
            Bag b = bags[stop];
            if (b == null) return true;
            for (int i = 0; i < b.nonTransfer.n; i++) {
                McRaptorState s = b.nonTransfer.a[i], d = new McRaptorState();
                d.back = s;
                d.pattern = -1;
                d.trip = -1;
                d.stop = -1;
                d.accessMode = s.accessMode;
                d.egressMode = egressMode;
                d.time = s.time + secs;
                out.offer(d, margin);
            }
            return true;
        });
        return out;
    }

    /**
     * The final states as numbers, for Python to read in one call: {states, finals}. A state is 8 ints: the index of the
     * state before it (-1 for none, and always a lower index), time, boardTime, pattern, trip, stop, boardStopPosition,
     * alightStopPosition. A final is 2: its departure minute and its state's index, in finalStatesByDepartureTime's order.
     */
    public int[][] flat() {
        IdentityHashMap<McRaptorState, Integer> ids = new IdentityHashMap<>();
        TIntArrayList states = new TIntArrayList(), finals = new TIntArrayList();
        finalStatesByDepartureTime.forEachEntry((departure, list) -> {
            for (McRaptorState f : list) {
                ArrayDeque<McRaptorState> chain = new ArrayDeque<>();
                for (McRaptorState s = f; s != null && !ids.containsKey(s); s = s.back) chain.push(s);
                for (McRaptorState s : chain) {
                    states.add(s.back == null ? -1 : ids.get(s.back));
                    ids.put(s, ids.size());
                    states.add(new int[]{s.time, s.boardTime, s.pattern, s.trip, s.stop, s.boardStopPosition, s.alightStopPosition});
                }
                finals.add(departure);
                finals.add(ids.get(f));
            }
            return true;
        });
        return new int[][]{states.toArray(), finals.toArray()};
    }

    private boolean oneRound() {
        if (round == req.maxRides) touchedPatterns.and(nearDestination);
        for (int p = touchedPatterns.nextSetBit(0); p >= 0; p = touchedPatterns.nextSetBit(p + 1)) {
            if (net.pattern[p] != null) ride(p);
        }
        transfers();
        markPatterns();
        round++;
        return !touchedPatterns.isEmpty();
    }

    private McRaptorState[] aboard = new McRaptorState[64];
    private int[] aboardTrip = new int[64], aboardAt = new int[64];

    private void ride(int p) {
        TripPattern pat = net.pattern[p];
        int n = 0;
        for (int k = 0; k < pat.stops.length; k++) {
            int stop = pat.stops[k];
            for (int i = 0; i < n; i++) {   // get off
                TripSchedule t = pat.tripSchedules.get(aboardTrip[i]);
                if (add(stop, aboardAt[i], k, t.arrivals[k], t.departures[aboardAt[i]], p, aboardTrip[i], aboard[i])) touchedStops.set(stop);
            }
            Bag b = bags[stop];
            if (b == null || b.last == null) continue;
            for (McRaptorState s : b.last) {   // get on the first trip in the pattern's order that leaves after the slack
                int lo = board(p, k, s.time);
                if (lo == net.trips[p].length) continue;
                int trip = net.trips[p][lo];
                // Where a pattern calls at a stop twice (the 36 at Clarendon Ave & Panorama Dr), R5 boards the same state at
                // both calls and lists its trips twice, both by the second boarding: doOneRound() adds the state to its
                // list again (states.add) while its trip and boarding stop are maps by state, so the second put replaces
                // the first (v7.5.1, lines 407 to 409, read back at 353 to 355). Equal states don't dominate each other,
                // so both stay. The same is done here, or the final states would differ from R5's.
                if (net.repeats[p]) {
                    for (int i = 0; i < n; i++) {
                        if (aboard[i] == s) {
                            aboardTrip[i] = trip;
                            aboardAt[i] = k;
                        }
                    }
                }
                if (n == aboard.length) {
                    aboard = Arrays.copyOf(aboard, 2 * n);
                    aboardTrip = Arrays.copyOf(aboardTrip, 2 * n);
                    aboardAt = Arrays.copyOf(aboardAt, 2 * n);
                }
                aboard[n] = s;
                aboardTrip[n] = trip;
                aboardAt[n++] = k;
            }
        }
    }

    private void transfers() {
        BitSet reached = new BitSet(net.stops);
        for (int stop = touchedStops.nextSetBit(0); stop >= 0; stop = touchedStops.nextSetBit(stop + 1)) {
            int[] to = net.transferTo[stop], secs = net.transferSecs[stop];
            Dominating from = bags[stop].nonTransfer;
            for (int j = 0; j < from.n; j++) {
                McRaptorState s = from.a[j];
                for (int i = 0; i < to.length; i++) {
                    if (add(to[i], -1, -1, s.time + secs[i], -1, -1, -1, s)) reached.set(to[i]);
                }
            }
        }
        touchedStops.or(reached);
    }

    /** The patterns to ride next, and each touched stop's states to board them from. */
    private void markPatterns() {
        touchedPatterns.clear();
        for (int stop : used) bags[stop].last = null;
        for (int stop = touchedStops.nextSetBit(0); stop >= 0; stop = touchedStops.nextSetBit(stop + 1)) {
            for (int p : net.patternsForStop[stop]) touchedPatterns.set(p);
            Dominating best = bags[stop].best;
            int m = 0;
            McRaptorState[] last = new McRaptorState[best.n];
            for (int i = 0; i < best.n; i++) if (best.a[i].round == round) last[m++] = best.a[i];
            bags[stop].last = m == best.n ? last : Arrays.copyOf(last, m);
        }
        touchedStops.clear();
    }

    private boolean add(int stop, int boardAt, int alightAt, int time, int boardTime, int pattern, int trip, McRaptorState back) {
        if (time > latest) return false;
        if (req.maxFare < 0 && time - requestMargin > bestAtTarget) return false;
        if (bounded && time > (pattern == -1 ? lastRide[stop] : lastAny[stop])) return false;
        if (back != null && back.time > time) throw new IllegalStateException("Attempt to decrement time in state!");
        McRaptorState s = new McRaptorState();
        made++;
        s.stop = stop;
        s.boardStopPosition = boardAt;
        s.alightStopPosition = alightAt;
        s.time = time;
        s.boardTime = boardTime;
        s.pattern = pattern;
        s.trip = trip;
        s.back = back;
        s.round = round;
        s.accessMode = accessMode;
        Bag b = bags[stop];
        if (b == null) {
            b = bags[stop] = new Bag();
            used.add(stop);
        }
        if (!b.offer(s, margin)) return false;
        if (pattern != -1 && egressAt[stop] >= 0) {
            int arrive = time + egressAt[stop];
            if (arrive < bestAtTarget) bestAtTarget = arrive;
            if (arrive < bestThisDeparture) bestThisDeparture = arrive;
        }
        return true;
    }
}
