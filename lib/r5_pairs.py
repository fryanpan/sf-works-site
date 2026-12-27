"""R5's median minutes for listed origin-destination pairs under many changes to one network's timetable, transit and
walking: the numbers r5py's TravelTimeMatrix gives, without searching each origin's walks again for every change or
working out pairs nobody asked for (lib/r5_java/PairMinutes.java). On a VM; needs r5py's JVM. A caller proves it on its own
network with by_r5py(), the matrix itself (area-scenario-library.py --against-r5py).

    P = Pairs(net, origins, dests, wanted, depart, window_min=60, max_min=90, walk_kmh=4.2, threads=3)
    P.minutes(net2)   # net2: net with r5_levers.apply()'s changes; one int per pair, NONE for no trip

origins and dests are [lon, lat] points, wanted the destination numbers asked for from each origin. Changes may add,
retime or skip trips at existing stops. One that moves a stop or a street raises, since the walks would differ.
"""
import datetime as dt
import os

JAR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "r5_java", "pair-minutes.jar")
CLASS = "sfworks.PairMinutes"
R5 = "v7.5.1"      # the R5 release PairMinutes follows
NONE = -1
MAX_INT32 = 2 ** 31 - 1


def _frame(points, letter):
    import geopandas
    import shapely
    return geopandas.GeoDataFrame({"id": ["%s%d" % (letter, i) for i in range(len(points))]},
                                  geometry=[shapely.Point(*p) for p in points], crs="EPSG:4326")


def _options(depart, window_min, max_min, walk_kmh):
    import r5py
    return dict(departure=depart, departure_time_window=dt.timedelta(minutes=window_min),
                transport_modes=[r5py.TransportMode.TRANSIT, r5py.TransportMode.WALK], speed_walking=walk_kmh,
                max_time=dt.timedelta(minutes=max_min), max_time_walking=dt.timedelta(minutes=max_min), percentiles=[50])


def _class():
    import jpype
    version = str(jpype.JClass("com.conveyal.r5.SoftwareVersion").instance.version)
    if version.split("-")[0] != R5:
        raise RuntimeError("lib/r5_java/PairMinutes.java follows R5 %s, not %s" % (R5, version))
    jpype.addClassPath(JAR)
    return jpype.JClass(CLASS)


class Pairs:
    def __init__(self, net, origins, dests, wanted, depart, window_min, max_min, walk_kmh, threads):
        import jpype
        import numpy
        import shapely
        from r5py.r5.regional_task import RegionalTask
        self.args = (origins, dests, wanted, depart, window_min, max_min, walk_kmh)
        cls = _class()
        O, D = _frame(origins, "o"), _frame(dests, "d")
        O.geometry, D.geometry = net.snap_to_network(O.geometry), net.snap_to_network(D.geometry)   # as TravelTimeMatrix does
        off = shapely.Point()   # it leaves a point it can't snap out of the matrix
        lost = {i for i, g in enumerate(D.geometry) if g == off}
        D = D[[i not in lost for i in range(len(D))]]
        at = {int(x[1:]): k for k, x in enumerate(D["id"])}
        homes = [i for i, g in enumerate(O.geometry) if g != off]
        request = RegionalTask(net, origin=None, destinations=None, **_options(depart, window_min, max_min, walk_kmh))
        request.destinations = D
        start = [0]
        for w in wanted:
            start.append(start[-1] + len(w))
        self.slot = numpy.array([start[i] + k for i in homes for k, d in enumerate(wanted[i]) if d not in lost], dtype=int)
        self.n = start[-1]
        J = jpype.JInt
        self.java = cls(net._transport_network, request._regional_task,
                        jpype.JArray(jpype.JDouble)([O.geometry.iloc[i].y for i in homes]),
                        jpype.JArray(jpype.JDouble)([O.geometry.iloc[i].x for i in homes]),
                        jpype.JArray(jpype.JArray(J))([jpype.JArray(J)([at[d] for d in wanted[i] if d not in lost]) for i in homes]),
                        int(threads))

    def minutes(self, net):
        import numpy
        out = numpy.full(self.n, NONE, dtype=numpy.int32)
        m = numpy.array(self.java.minutes(net._transport_network), dtype=numpy.int64)
        out[self.slot] = numpy.where(m == MAX_INT32, NONE, m)
        return out

    def by_r5py(self, net, max_min=None):
        """The same pairs from r5py's TravelTimeMatrix, every origin to every destination, one origin at a time."""
        import numpy
        import r5py
        origins, dests, wanted, depart, window_min, mine, walk_kmh = self.args
        T = r5py.TravelTimeMatrix(net, origins=_frame(origins, "o"), destinations=_frame(dests, "d"), snap_to_network=True,
                                  **_options(depart, window_min, max_min or mine, walk_kmh))
        M = numpy.full((len(origins), len(dests)), NONE, dtype=numpy.int32)
        tt = T["travel_time"].to_numpy(dtype=float, na_value=numpy.nan)
        ok = numpy.isfinite(tt)
        M[numpy.array([int(x[1:]) for x in T["from_id"]])[ok], numpy.array([int(x[1:]) for x in T["to_id"]])[ok]] = tt[ok]
        return numpy.concatenate([M[i, list(w)] if len(w) else M[i, :0] for i, w in enumerate(wanted)])
