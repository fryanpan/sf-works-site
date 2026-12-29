"""gtfs_levers.moved() and spaced() on Muni's own weekday morning schedule: the lines with two starting points (14R, 12, 38, 1,
49, 48, 45), the 8 with its break and the 8AX and 8BX that cover it, and the 36, whose loop passes its stops twice.

    ~/.venvs/sf-works-geo/bin/python lib/tests/test_timetables.py              # the lines above, from fixtures/muni-am-lines.json
    ~/.venvs/sf-works-geo/bin/python lib/tests/test_timetables.py GTFS.zip     # every line, from a full schedule
    ~/.venvs/sf-works-geo/bin/python lib/tests/test_timetables.py GTFS.zip --write   # writes the fixture again

The fixture is 511's schedule for Wednesday 13 January 2027, trips running from 6:30 to 10:30."""
import collections, datetime as dt, importlib.util, json, pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import pandas as pd  # noqa: E402
from lib import gtfs_levers as G  # noqa: E402

FIX = pathlib.Path(__file__).with_name("fixtures") / "muni-am-lines.json"
LINES = ("1", "8", "8AX", "8BX", "12", "14R", "36", "38", "45", "48", "49")
LEVELS, STARTS = (1.0, 1.1, 1.25, 1.5, 2.0, 2.5, 3.0), ((0.0, 0.0), (-0.4, 0.5), (0.3, 0.95))
MAIN = (7.5 * 3600, 9.5 * 3600)   # gaps are compared where our trips ride, away from the cut ends of the schedule


def from_gtfs(path):
    spec = importlib.util.spec_from_file_location("asl", ROOT / "tools/muni/area-scenarios/area-scenario-library.py")
    A = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(A)
    full = G.read_feed(path)
    return G.slim(full, A.service_ids(full, dt.date(2027, 1, 13)), *A.SLIM)


def write(feed):
    """Each line's kinds of trip, as stops and seconds from the first, and when each trip leaves."""
    name = dict(zip(feed["routes"]["route_id"], feed["routes"]["route_short_name"]))
    st = {t: g.sort_values("seq") for t, g in feed["stop_times"].groupby("trip_id")}
    kinds = collections.defaultdict(list)
    for r, t, d in zip(feed["trips"]["route_id"], feed["trips"]["trip_id"], feed["trips"]["direction_id"]):
        if name[r] in LINES:
            x = [int(v) for v in st[t]["dep_s"]]
            kinds[(name[r], str(d), " ".join(st[t]["stop_id"]), " ".join(str(v - x[0]) for v in x))].append(x[0])
    rows = [{"line": k[0], "direction": k[1], "stops": k[2], "after": k[3], "leaves": sorted(v)} for k, v in sorted(kinds.items())]
    used = {s for r in rows for s in r["stops"].split()}
    doc = {"about": "Muni trips running 6:30 to 10:30 on Wednesday 13 January 2027, from 511's schedule: each kind of trip's stops, the seconds after its first stop, and the seconds after midnight it leaves.",
           "stops": {s: n for s, n in sorted(zip(feed["stops"]["stop_id"], feed["stops"]["stop_name"])) if s in used}, "trips": rows}
    FIX.parent.mkdir(exist_ok=True)
    FIX.write_text(json.dumps(doc, indent=0) + "\n")


def from_fixture():
    J, trips, times = json.loads(FIX.read_text()), [], []
    for i, k in enumerate(J["trips"]):
        stops, after = k["stops"].split(), [int(x) for x in k["after"].split()]
        for x in k["leaves"]:
            t = "%s-%d-%d-%d" % (k["line"], i, x, len(trips))
            trips.append({"route_id": k["line"], "service_id": "S", "trip_id": t, "direction_id": k["direction"]})
            times.extend({"trip_id": t, "stop_id": s, "arr_s": x + a, "dep_s": x + a, "seq": j} for j, (s, a) in enumerate(zip(stops, after)))
    names = sorted({t["route_id"] for t in trips})
    return {"trips": pd.DataFrame(trips), "stop_times": pd.DataFrame(times), "stops": pd.DataFrame({"stop_id": list(J["stops"]), "stop_name": list(J["stops"].values())}),
            "routes": pd.DataFrame({"route_id": names, "route_short_name": names, "route_type": "3"})}


class Line:
    def __init__(self, feed, route):
        tr = feed["trips"][feed["trips"]["route_id"] == route]
        st = feed["stop_times"][feed["stop_times"]["trip_id"].isin(set(tr["trip_id"]))].sort_values(["trip_id", "seq"])
        self.way = dict(zip(tr["trip_id"], tr["direction_id"].astype(str)))
        self.at = {t: list(zip(g["stop_id"], g["dep_s"].astype(float))) for t, g in st.groupby("trip_id")}

    def buses(self, trips):
        """{(direction, stop): [when a bus comes]} for [(trip, seconds shifted)]."""
        seen = collections.defaultdict(list)
        for t, off in trips:
            for s, x in self.at[t]:
                seen[(self.way[t], s)].append(x + off)
        return {k: sorted(x) for k, x in seen.items()}


def gaps(x, day=MAIN):
    """[(from, to)] for the gaps between buses that touch the window."""
    return [(a, b) for a, b in zip(x, x[1:]) if b > day[0] and a < day[1]]


def grew(was, now):
    """(minutes, today's minutes) for the gap that grew the most, each held against today's longest one at the same time."""
    old = gaps(was, (0, 1e9))
    pairs = [((b - a) / 60, max(((q - p) / 60 for p, q in old if q > a + 1 and p < b - 1), default=None)) for a, b in gaps(now)]
    return max((p for p in pairs if p[1] is not None), key=lambda p: p[0] - p[1], default=(0, 0))


def wait(x, since, until):
    """The average wait for a bus in minutes, turning up at any time between the two."""
    lo, total = since, 0.0
    for b in x:
        if b > lo:
            e = min(b, until)
            total += (e - lo) * (b - (lo + e) / 2)
            lo = e
        if lo >= until:
            break
    return total / (until - since) / 60


# Where a rewritten timetable may leave some stop a longer single gap than today's, or a longer average wait, and why.
WHY = {
    "two runs": "The line alternates two runs. With under twice the buses the same run sometimes goes twice in a row, so an outer stop skips a turn.",
    "running times": "Trips take longer as the rush builds, and a new trip copies the one before it, so a stop far along can drift. Never by more than 2 minutes, or 2% on the wait.",
    "break": "The 8 toward downtown has a break from about 8:27 to 9:30 that gets no buses, so stops before it see little change.",
}


def look(feed, route, stops_at):
    """([rules broken], {(direction, stop, level): (longest gap, was, average wait as a share of today's)}) for one line."""
    L, bad, seen = Line(feed, route), [], collections.defaultdict(list)
    was = L.buses([(t, 0) for t in L.at])
    for start, carry in STARTS:
        same = G.moved(feed, route, 1.0, start, carry)
        if sorted(t for t, _o in same) != sorted(L.at) or len({o for _t, o in same}) != 1:
            bad.append("no buses added, and today's trips move apart")
        if sorted(G.spaced(feed, route, 1.0, start, carry, stops_at)) != sorted(same):
            bad.append("no buses added, and the new timetable isn't today's")
        shift = same[0][1]
        for k in LEVELS[1:]:
            kept, new = G.moved(feed, route, k, start, carry), G.spaced(feed, route, k, start, carry, stops_at)
            if set(L.at) - {t for t, _o in kept} or len(new) < len(L.at):
                bad.append("a trip is lost at %s times" % k)
            low, now = L.buses([(t, o - shift) for t, o in kept]), L.buses([(t, o - shift) for t, o in new])
            if any(a > b + 0.01 for a, b in (grew(x, low[key]) for key, x in was.items())):
                bad.append("today's trips kept, and a gap grows at %s times" % k)
            for key, x in was.items():
                y = now.get(key, [])
                if not y or y[0] > x[0] + 120 and x[0] > MAIN[0] or y[-1] < x[-1] - 120 and x[-1] < MAIN[1]:
                    bad.append("a first or last bus is lost at %s times" % k)
                elif gaps(x):
                    span = max(MAIN[0], x[0]), min(MAIN[1], x[-1], y[-1])   # from 7:30 to 9:30, or the hours the line runs in it
                    if span[1] - span[0] >= 3600:   # an hour or more, or one bus decides it, as on the 39, which starts at 9:05
                        seen[key + (k,)].append(grew(x, y) + (wait(y, *span) / wait(x, *span),))
    return bad, {key: max(v, key=lambda x: x[0] - x[1])[:2] + (sum(x[2] for x in v) / len(v),) for key, v in seen.items()}


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    feed = from_gtfs(args[0]) if args else from_fixture()
    if "--write" in sys.argv:
        write(feed)
    name, stop = dict(zip(feed["routes"]["route_id"], feed["routes"]["route_short_name"])), dict(zip(feed["stops"]["stop_id"], feed["stops"]["stop_name"]))
    B, report = G.breaks(feed), "--report" in sys.argv or args
    assert {name[r] for r in B} - {"PM"} == {"8"} and [b["direction"] for r in B for b in B[r] if name[r] == "8"] == ["1"], "the 8 toward downtown is the one bus line with a break"
    wrong = []   # every fault is listed, so one line's doesn't hide the next
    for r in sorted(name, key=lambda r: name[r]):
        if (feed["trips"]["route_id"] == r).sum() < 4:
            continue
        bad, seen = look(feed, r, B.get(r, ()))
        wrong += ["%s: %s" % (name[r], x) for x in sorted(set(bad))]
        two = {d: len(G.by_shared_stop(feed, r)[i][2]) + len({q[2] for q in G.by_shared_stop(feed, r)[i][1]}) > 1 for i, d in enumerate(str(k[0][1]) for k in G.by_shared_stop(feed, r))}
        for k in LEVELS[1:]:
            at = {key[:2]: v for key, v in seen.items() if key[2] == k}
            if not at:   # it runs under an hour of the window
                continue
            waits = sorted(v[2] for v in at.values())
            mid, longer = waits[len(waits) // 2], {key: v for key, v in at.items() if v[0] > v[1] + 1}
            slower = {key: v for key, v in at.items() if v[2] > 1.005}
            if report:
                w = max(longer.items(), key=lambda x: x[1][0] - x[1][1], default=None)
                print("%-4s %.2f times: middle stop waits %.2f of today, worst stop %.2f; %d of %d stops with a gap over a minute longer%s; %d with a longer wait" % (
                    name[r], k, mid, waits[-1], len(longer), len(at), " (%s, %.0f minutes, was %.0f)" % (stop[w[0][1]], w[1][0], w[1][1]) if w else "", len(slower)))
            if not abs(mid * k - 1) < 0.2:
                wrong.append("%s at %s times: the middle stop's wait is %.2f of today's" % (name[r], k, mid))
            for key in set(longer) | set(slower):
                why = "break" if name[r] == "8" and key[0] == "1" else "two runs" if two[key[0]] and k < 2 else \
                    "running times" if at[key][0] <= at[key][1] + 2 and at[key][2] <= 1.02 else None
                if not why:
                    wrong.append("%s at %s times, direction %s, %s: gap %.1f, was %.1f, wait %.2f of today's, and no reason why" % (name[r], k, key[0], stop[key[1]], *at[key]))
            if slower and max(v[2] for v in slower.values()) >= 1.06:
                wrong.append("%s at %s times: a stop waits %.2f of today" % (name[r], k, max(v[2] for v in slower.values())))
    assert not wrong, "\n" + "\n".join(wrong)
    print("ok")


if __name__ == "__main__":
    main()
