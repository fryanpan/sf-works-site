"""lib/gtfs_levers.py on a three-stop toy feed: frequency adds copies into the gaps, speed scales only the chosen hops,
stop removal drops close stops and saves time, all without touching the input feed.

    ~/.venvs/sf-works-geo/bin/python lib/tests/test_gtfs_levers.py
"""
import pathlib, sys  # noqa: E401
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
import pandas as pd  # noqa: E402
from lib import gtfs_levers as G  # noqa: E402


def toy():
    stops = pd.DataFrame({"stop_id": ["A", "B", "C"], "stop_lat": ["37.7000", "37.7005", "37.7100"],
                          "stop_lon": ["-122.4", "-122.4", "-122.4"]})   # A to B about 180 ft, B to C about 3,300 ft
    trips = pd.DataFrame({"route_id": ["R"] * 3, "service_id": ["S"] * 3, "trip_id": ["t1", "t2", "t3"],
                          "direction_id": ["0"] * 3})
    rows = []
    for t, s0 in (("t1", 8 * 3600), ("t2", 8 * 3600 + 600), ("t3", 8 * 3600 + 1200)):
        for i, (sid, off) in enumerate((("A", 0), ("B", 120), ("C", 420))):
            rows.append({"trip_id": t, "stop_id": sid, "arr_s": s0 + off, "dep_s": s0 + off + (10 if i == 1 else 0), "seq": i + 1})
    st = pd.DataFrame(rows)
    return {"stops": stops, "trips": trips, "stop_times": st,
            "routes": pd.DataFrame({"route_id": ["R"], "route_short_name": ["R"], "route_type": ["3"]})}


def firsts(feed, trips):
    f = feed["stop_times"].groupby("trip_id")["dep_s"].min()
    return sorted(f[t] + off for t, off in trips)


def starts(moved):
    """A new start minute moves today's trips together. The 8 toward downtown leaves at 8:18, 8:25, 9:12, 9:20 and 9:28, so a
    trip moved by a share of the gap beside it would slide up to 23 minutes into that 47 minute gap, a gain with no bus added."""
    f = toy()
    today = [8 * 3600 + 60 * m for m in (18, 25, 72, 80, 88)]
    f["trips"] = pd.DataFrame({"route_id": ["R"] * 5, "service_id": ["S"] * 5, "trip_id": list("abcde"), "direction_id": ["1"] * 5})
    f["stop_times"] = pd.DataFrame([{"trip_id": t, "stop_id": s, "arr_s": x + o, "dep_s": x + o, "seq": i} for t, x in zip("abcde", today) for i, (s, o) in enumerate((("A", 0), ("B", 120)))])
    for start in (-0.5, -0.27, 0.0, 0.18, 0.48):
        for carry in (0.0, 0.6):
            same = firsts(f, moved(f, "R", 1.0, start, carry))
            assert len({b - a for a, b in zip(today, same)}) == 1, "no bus added, so every trip moves by the same time: %s" % [(b - a) / 60 for a, b in zip(today, same)]
            assert abs(same[0] - today[0]) <= 4 * 60, "by half a usual gap at most"
            for mult in (1.25, 1.5, 2.0, 2.5):
                more = moved(f, "R", mult, start, carry)
                assert set(same) <= set(firsts(f, more)), "a plan keeps every trip of today's at the same start"
                assert abs(len(more) - (1 + 4 * mult)) <= 1, (mult, len(more))
    twice = firsts(f, moved(f, "R", 2.0, 0.0))
    assert twice == sorted(today + [(a + b) / 2 for a, b in zip(today, today[1:])]), "the added trips go halfway into real gaps"

    # run more often in today's rhythm: every gap shorter by the same factor
    for start in (0.0, 0.3):
        assert sorted(G.spaced(f, "R", 1.0, start)) == sorted(moved(f, "R", 1.0, start, 0.0)), "no bus added, today's timetable"
    twice = firsts(f, G.spaced(f, "R", 2.0, 0.0))
    assert [round(b - a) / 60 for a, b in zip(twice, twice[1:])] == [3.5, 3.5, 23.5, 23.5, 4, 4, 4, 4]
    assert [(i, round(x)) for i, x in G.denser([0.0, 600.0, 1200.0], 1.5)] == [(0, 0), (0, 400), (1, 800), (2, 1200)]
    assert [i % 2 for i, _x in G.denser([300.0 * i for i in range(13)], 1.25, 0.0, [i % 2 for i in range(13)])] == [0, 1] * 7 + [0, 0], "two kinds by turns stay by turns, up to the last trip, which stays"
    late = G.denser([600.0 * i for i in range(9)], 3.0, 0.0, [0, 0, 0, 1, 1, 1, 1, 1, 1])
    assert max(x for i, x in late if i < 3) < 1800 and min(x for i, x in late if i > 2) == 1800, "a run that stops for the day gets no trips once the next one starts"
    # another line, X, covering the same stops every 8 minutes makes that 47 minute gap a break: no trip goes into it
    assert G.breaks(f) == {}, "nobody covers it yet"
    x = [(8 * 3600 + 60 * m) for m in range(20, 75, 8)]
    f["trips"] = pd.concat([f["trips"], pd.DataFrame({"route_id": "X", "service_id": "S", "trip_id": ["x%d" % i for i in range(len(x))], "direction_id": "1"})], ignore_index=True)
    f["stop_times"] = pd.concat([f["stop_times"], pd.DataFrame([{"trip_id": "x%d" % i, "stop_id": s, "arr_s": t + o, "dep_s": t + o, "seq": j} for i, t in enumerate(x) for j, (s, o) in enumerate((("A", 0), ("B", 120)))])], ignore_index=True)
    B = G.breaks(f)
    assert list(B) == ["R"] and [(b["before"], b["after"], b["minutes"], b["by"]) for b in B["R"]] == [("b", "c", 47, ["X"])], B
    for mult in (1.0, 1.5, 2.0, 3.0):
        for carry in (0.0, 0.7):
            t = firsts(f, G.spaced(f, "R", mult, 0.0, carry, B["R"]))
            assert not [q for q in t if today[1] < q < today[2]], "nothing in the break"
            assert t[0] == today[0] and t[-1] == today[-1] and {today[1], today[2]} <= set(t), "each stretch keeps its first and last trip"



def two_starts():
    """The 14R toward downtown: every other trip starts partway along, at C. Even means even where riders see both, not at each
    trip's own first stop."""
    f = toy()
    leave = [8 * 3600 + 300 * i for i in range(12)]   # at C, every 5 minutes, half of them from A 13 minutes before
    f["trips"] = pd.DataFrame({"route_id": "R", "service_id": "S", "trip_id": ["t%02d" % i for i in range(12)], "direction_id": "1"})
    f["stop_times"] = pd.DataFrame([{"trip_id": "t%02d" % i, "stop_id": s, "arr_s": x + o, "dep_s": x + o, "seq": j} for i, x in enumerate(leave)
                                    for j, (s, o) in enumerate((("A", -780), ("B", -400), ("C", 0), ("D", 200)) if i % 2 else (("C", 0), ("D", 200)))])
    at_c = {t: x for t, x in zip(f["trips"]["trip_id"], leave)}
    assert G.usual_gap(f, "R") == 300
    # the 12's inbound runs leave two first stops a minute apart, and read as a bus a minute: the gap is the one at C
    assert G.headways(f, 7 * 3600, 10 * 3600) == {("R", "1"): 5.0}, G.headways(f, 7 * 3600, 10 * 3600)
    for mult, gap in ((1.0, 300), (2.0, 150), (3.0, 100)):
        for way in (G.spaced(f, "R", mult, 0.0), G.moved(f, "R", mult, 0.0)):
            seen = sorted(at_c[t] + o for t, o in way)
            assert {round(b - a) for a, b in zip(seen, seen[1:])} == {gap}, (mult, [round(b - a) for a, b in zip(seen, seen[1:])])


def main():
    two_starts()
    f = toy()
    n0 = len(f["stop_times"])
    f2 = G.frequency(f, "R", 2)
    assert len(f2["trips"]) == 5, len(f2["trips"])          # two gaps, one copy each
    assert len(G.frequency_copies(f, "R", 3)) == 4
    firsts = sorted(f2["stop_times"].groupby("trip_id")["dep_s"].min())
    assert firsts == [28800, 29100, 29400, 29700, 30000], firsts
    fs = G.speed(f, "R", 50, {"B", "C"})
    t1 = fs["stop_times"][fs["stop_times"]["trip_id"] == "t1"].sort_values("seq")
    assert list(t1["arr_s"]) == [28800, 28920, 28930 + 145], list(t1["arr_s"])   # B to C hop 290 s halved, dwell kept
    fr, drop = G.remove_stops(f, "R", {"B"}, 1000, 20)
    assert drop == {"B"}, drop
    t1 = fr["stop_times"][fr["stop_times"]["trip_id"] == "t1"].sort_values("seq")
    assert list(t1["stop_id"]) == ["A", "C"] and list(t1["arr_s"]) == [28800, 28800 + 420 - 20], list(t1["arr_s"])
    assert len(f["stop_times"]) == n0 and len(f["trips"]) == 3    # the input is untouched
    hw = G.headways(f, 8 * 3600, 9 * 3600)
    assert hw[("R", "0")] == 10.0, hw
    starts(G.moved)
    print("ok")


if __name__ == "__main__":
    main()
