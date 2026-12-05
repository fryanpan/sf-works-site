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


def main():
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
    print("ok")


if __name__ == "__main__":
    main()
