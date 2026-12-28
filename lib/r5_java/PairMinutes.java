package sfworks;

import com.conveyal.r5.analyst.FreeFormPointSet;
import com.conveyal.r5.analyst.PointSet;
import com.conveyal.r5.analyst.cluster.RegionalTask;
import com.conveyal.r5.analyst.scenario.PickupWaitTimes;
import com.conveyal.r5.api.util.LegMode;
import com.conveyal.r5.profile.FastRaptorWorker;
import com.conveyal.r5.profile.StreetMode;
import com.conveyal.r5.streets.EgressCostTable;
import com.conveyal.r5.streets.LinkedPointSet;
import com.conveyal.r5.streets.StreetRouter;
import com.conveyal.r5.transit.TransportNetwork;
import gnu.trove.map.TIntIntMap;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.EnumSet;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * The median minutes R5 v7.5.1's TravelTimeComputer gives from each of a set of origins to the destinations wanted from
 * it, for many changes to one network's timetable, transit and walking only. Same answers, less repeated work:
 *  - the walks from an origin to the stops, from the stops to the destinations and straight there are searched once, on
 *    the unchanged network.
 *    A change here only adds, retimes or skips trips at existing stops, so those walks can't differ; check() throws for
 *    a network where they could.
 *  - only the wanted destinations' minutes are worked out, not every origin's to every destination.
 * The timetable search is R5's own FastRaptorWorker. The walk set-up, the propagation from stops to a destination and the
 * median follow TravelTimeComputer, PerTargetPropagater and TravelTimeReducer (Conveyal, MIT License: LICENSE-R5).
 */
public class PairMinutes {

    /** Seconds from each origin to each stop its walk reaches; null for an origin off the street network. */
    public final TIntIntMap[] walks;

    private final TransportNetwork base;
    private final RegionalTask task;
    private final LinkedPointSet links;      // the destinations on the base network's streets
    private final EgressCostTable egress;    // the walk from each stop to them
    private final double[] lats, lons;
    private final int[][] wanted, direct;
    private final int threads;

    public PairMinutes (TransportNetwork base, RegionalTask task, double[] lats, double[] lons, int[][] wanted, int threads) {
        if (!task.accessModes.equals(EnumSet.of(LegMode.WALK)) || !task.directModes.equals(task.accessModes)
                || !task.egressModes.equals(task.accessModes) || task.transitModes.isEmpty() || task.inRoutingFareCalculator != null
                || task.percentiles.length != 1 || task.percentiles[0] != 50 || !(task.destinationPointSets[0] instanceof FreeFormPointSet)) {
            throw new IllegalArgumentException("PairMinutes covers transit and walking, the median and listed destinations only.");
        }
        this.base = base;
        this.task = task;
        PointSet destinations = task.destinationPointSets[0];
        this.lats = lats;
        this.lons = lons;
        this.wanted = wanted;
        this.threads = threads;
        walks = new TIntIntMap[lats.length];
        direct = new int[lats.length][];
        links = base.linkageCache.getLinkage(destinations, base.streetLayer, StreetMode.WALK);
        egress = links.getEgressCostTable();
        if (egress.egressStopDelaysSeconds != null) {
            throw new IllegalArgumentException("PairMinutes doesn't cover pick-up delays.");
        }
        egress.destructivelyTransposeForPropagationAsNeeded();
        each(this::walk);
    }

    /** Minutes for each origin's wanted destinations, in order, origin after origin; Integer.MAX_VALUE for no trip. */
    public int[] minutes (TransportNetwork network) {
        check(network);
        int[][] out = new int[lats.length][];
        each(o -> out[o] = route(o, network));
        return Arrays.stream(out).flatMapToInt(Arrays::stream).toArray();
    }

    /** The walks found on the base network hold for this one: the same streets, and the same stops on them. */
    private void check (TransportNetwork n) {
        if (n.streetLayer.edgeStore.nEdges() != base.streetLayer.edgeStore.nEdges()
                || n.streetLayer.vertexStore.getVertexCount() != base.streetLayer.vertexStore.getVertexCount()
                || n.transitLayer.getStopCount() != base.transitLayer.getStopCount()
                || !n.transitLayer.streetVertexForStop.equals(base.transitLayer.streetVertexForStop)) {
            throw new IllegalArgumentException("The change moves streets or stops, so the walks have to be searched again.");
        }
        if (n.transitLayer.hasFrequencies) {
            throw new IllegalArgumentException("PairMinutes covers exact timetables only, not trips given as a frequency.");
        }
    }

    private RegionalTask task (int o) {
        RegionalTask t = (RegionalTask) task.clone();
        t.fromLat = lats[o];
        t.fromLon = lons[o];
        return t;
    }

    /** TravelTimeComputer's step I for one origin. */
    private void walk (int o) {
        RegionalTask t = task(o);
        direct[o] = new int[wanted[o].length];
        Arrays.fill(direct[o], FastRaptorWorker.UNREACHED);
        if (base.streetLayer.getAccessService(t.fromLat, t.fromLon, StreetMode.WALK) != PickupWaitTimes.NO_WAIT_ALL_STOPS) {
            throw new IllegalArgumentException("PairMinutes doesn't cover pick-up services.");
        }
        StreetRouter sr = new StreetRouter(base.streetLayer);
        sr.profileRequest = t;
        sr.streetMode = StreetMode.WALK;
        if (!sr.setOrigin(t.fromLat, t.fromLon)) {
            return;
        }
        sr.timeLimitSeconds = Math.min(t.maxTripDurationMinutes * 60, t.getMaxTimeSeconds(StreetMode.WALK));
        sr.quantityToMinimize = StreetRouter.State.RoutingVariable.DURATION_SECONDS;
        sr.route();
        walks[o] = sr.getReachedStops();
        int speed = (int) (t.getSpeedForMode(StreetMode.WALK) * 1000);
        int[] all = links.eval(sr::getTravelTimeToVertex, speed, (int) (t.walkSpeed * 1000), sr.getOriginSplit()).travelTimes;
        for (int k = 0; k < wanted[o].length; k++) {
            direct[o][k] = all[wanted[o][k]];
        }
    }

    /** TravelTimeComputer's steps II and III for one origin. */
    private int[] route (int o, TransportNetwork network) {
        int[] out = new int[wanted[o].length];
        if (walks[o] == null || walks[o].isEmpty()) {
            for (int k = 0; k < out.length; k++) {
                out[k] = minutesOf(direct[o][k]);
            }
            return out;
        }
        RegionalTask t = task(o);
        int[][] toStops = new FastRaptorWorker(network.transitLayer, t, walks[o]).route();
        int n = toStops.length, max = t.maxTripDurationMinutes * 60;
        int speed = (int) (t.getSpeedForMode(StreetMode.WALK) * 1000), walkLimit = t.getMaxTimeSeconds(StreetMode.WALK);
        boolean distance = egress.linkageCostUnit == StreetRouter.State.RoutingVariable.DISTANCE_MILLIMETERS;
        if (!distance && egress.linkageCostUnit != StreetRouter.State.RoutingVariable.DURATION_SECONDS) {
            throw new UnsupportedOperationException("Linkage costs have an unknown unit.");
        }
        int[] best = new int[n];
        for (int k = 0; k < out.length; k++) {
            Arrays.fill(best, direct[o][k]);
            TIntIntMap near = egress.getCostTableForPoint(wanted[o][k]);
            if (near != null) {
                near.forEachEntry((stop, cost) -> {
                    int walk = distance ? cost / speed : cost;
                    if (walk < walkLimit) {
                        for (int i = 0; i < n; i++) {
                            int at = toStops[i][stop];
                            if (at < max && at < best[i]) {
                                int there = at + walk;
                                if (there < max && there < best[i]) {
                                    best[i] = there;
                                }
                            }
                        }
                    }
                    return true;
                });
            }
            Arrays.sort(best);
            out[k] = minutesOf(best[(int) (Math.ceil(0.5 * n) - 1)]);
        }
        return out;
    }

    private static int minutesOf (int seconds) {
        return seconds == FastRaptorWorker.UNREACHED ? seconds : seconds / 60;
    }

    private interface Job {
        void run (int origin);
    }

    /** Runs a job for every origin on this instance's threads; the first failure is thrown. */
    private void each (Job job) {
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        AtomicInteger next = new AtomicInteger();
        try {
            List<Future<?>> all = new ArrayList<>();
            for (int i = 0; i < threads; i++) {
                all.add(pool.submit(() -> {
                    for (int o = next.getAndIncrement(); o < lats.length; o = next.getAndIncrement()) {
                        job.run(o);
                    }
                }));
            }
            for (Future<?> f : all) {
                f.get();
            }
        } catch (Exception e) {
            throw new RuntimeException(e.getCause() == null ? e : e.getCause());
        } finally {
            pool.shutdownNow();
        }
    }
}
