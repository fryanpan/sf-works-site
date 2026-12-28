#!/usr/bin/env python3
"""Tests for the convenience map's build (tools/travel/convenience-map.py) and its output, out/convenience-map/map.json.
Each test names the requirement it checks in tools/travel/convenience-map-requirements.md (R1, R2, ...). The page's
logic over the same figures is tested in site/tests/convenience-map-test.mjs.

    python3 tools/travel/tests/test_convenience_map.py
    CM_ROUTES=<scratch>/embeds/convenience-map/routes python3 tools/travel/tests/test_convenience_map.py
        # also recompute each sampled block's work share from its own commutes (the per-block route files the
        # generator writes for the board copy; they are too large for the repository, so CI skips this)
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import collections  # noqa: E402
import json  # noqa: E402
import os  # noqa: E402
import unittest  # noqa: E402
from unittest import mock  # noqa: E402

from lib import paths  # noqa: E402
from test_fast_mcraptor import Jar  # noqa: E402,F401  (the transit router's jar matches its source; here so CI runs it)

CM = paths.load("convenience-map.py")
MAP = json.loads((ROOT / "out/convenience-map/map.json").read_text())
KINDS = [k for k, _l in MAP["kinds"]]
MODES = MAP["modes"]
BEST = len(MODES)


def masks_within(b):
    """the masks that are b with one or more boxes unchecked"""
    return [a for a in range(1, 8) if a != b and a & b == a]



def map_predates_waits():
    """True while the tracked map.json is the build from before the 2026-12-08 wait rule (Bryan held the convenience
    rerun until the signal wait rule, SFMTA's minimum crossing times, lands); the tests on the rebuilt map run as soon
    as it is committed."""
    return "clear_fps" not in (MAP["params"].get("corner_waits") or {})

class Params(unittest.TestCase):
    def test_trip_types(self):   # R1
        need = {"work", "elementary", "middle", "high", "grocery", "major", "library", "park", "park50", "ggp",
                "commercial", "post", "laundry", "hardware", "restaurant", "pizza", "coffee", "pharmacy", "clinic",
                "bart", "caltrain"}
        self.assertLessEqual(need, set(KINDS))

    def test_third_nearest(self):   # R4
        self.assertEqual(MAP["nth"], {"clinic": 3, "coffee": 3, "pizza": 3, "restaurant": 3})   # supermarkets are timed to the nearest

    def test_parking(self):   # R5
        p = MAP["params"]
        self.assertEqual(p["parking"], "zone")
        self.assertEqual(sorted(p["no_parking"]), ["elementary", "high", "middle"])
        self.assertNotIn("major", p["no_parking"])   # a major grocery trip parks (2026-12-03)

    def test_cuts(self):   # R6, R8
        self.assertEqual(MAP["params"]["competitive"], 1.5)
        self.assertEqual(MAP["cut2"]["cut"], 2.0)      # high school trips
        self.assertEqual(MAP["cut1.1"]["cut"], 1.1)    # easy access to a car
        self.assertEqual(MAP["cut2.4"]["cut"], 2.4)    # expensive paid parking

    def test_curve_settings_are_only_slope_and_centres(self):   # R6: Bryan, 2026-12-13, "Smooth 1.5x curve"
        # the curve's settings hold its slope and the four centres and nothing of MTC's fit: no mode constants, no
        # parking cost, no stay_hours; the build writes the same to map.json for the page
        spec = json.loads((ROOT / "tools/travel/convenience-mode-choice.json").read_text())
        # beside them only the About's notes (the fit's provenance, the ACS check, a hard cutoff's figures, the slope reruns), which the
        # curve doesn't read, with no constant, cost or stay length among them
        self.assertEqual(set(spec), {"about", "centres", "slope", "fit", "check", "cutoff_1_5", "slope_rerun"})
        self.assertNotRegex(json.dumps([spec["fit"], spec["check"], spec["cutoff_1_5"], spec["slope_rerun"]]), r"(?i)asc|const|cost|stay|coef")
        self.assertEqual(spec["centres"], {"typical": 1.5, "easy": 1.1, "paid": 2.4, "high": 2.0})
        self.assertEqual(spec["slope"], 1.735)   # scratch/runs/qa-curves/curve_3.py SLOPE
        self.assertEqual(MAP["params"]["p_competitive"], "ratio_curve")
        self.assertEqual(MAP["params"]["mode_choice"], {"slope": 1.735, "centres": spec["centres"], "high_kinds": ["high"]})
        self.assertNotIn("zc", MAP)

    def test_comfort_and_speeds(self):   # R9, R10
        p = MAP["params"]
        self.assertEqual(p["comfort_pct"], 70)
        self.assertEqual(p["walk_fpm"], 230)
        self.assertEqual(p["ride_mph"], 10)
        self.assertEqual(p["limit_min"], 60)

    def test_calibration(self):   # R10: car and bike timed to Google's (QA test A8)
        p = MAP["params"]
        self.assertEqual((p["car_a_min"], p["car_move_mph"], p["bike_start_min"]), (CM.CAR_A_MIN, CM.CAR_MOVE_MPH, CM.BIKE_START_MIN))
        self.assertTrue(p["car_oneway"])
        # a one-mile drive: the fixed part plus the mile at the fitted speed, no parking
        self.assertAlmostEqual(CM.car_moving_min(1609.344), CM.CAR_A_MIN + 60 / CM.CAR_MOVE_MPH)

    def test_bike_start(self):   # R10: every ride gets BIKE_START_MIN, a place index or a 0 never does
        d = {"minutes": {"bike": [[2.0, None, 0.0]], "bike_c": [[59.9]], "walk": [[2.0]]},
             "d": {"bike": [5]}, "tiers": {"bike": [[1.0, 2.0]]}, "es": [{"bike": 3.0, "bike_t70": 4.0}],
             "params": {"bike": 1}}
        CM.bike_start(d)
        s = CM.BIKE_START_MIN
        self.assertEqual(d["minutes"]["bike"], [[round(2.0 + s, 1), None, 0.0]])
        self.assertEqual(d["minutes"]["bike_c"], [[None]])   # past LIMIT_MIN: no trip
        self.assertEqual(d["minutes"]["walk"], [[2.0]])
        self.assertEqual(d["d"]["bike"], [5])
        self.assertEqual(d["params"]["bike"], 1)
        self.assertEqual(d["tiers"]["bike"], [[round(1.0 + s, 1), round(2.0 + s, 1)]])
        self.assertEqual(d["es"][0], {"bike": round(3.0 + s, 1), "bike_t70": round(4.0 + s, 1)})


    def test_muni_waits_and_crowding(self):   # R27
        m = MAP["params"]["muni_waits"]
        self.assertEqual(m["setting"], "ewt-crowd")
        W = paths.load("muni-actual-waits.py")
        self.assertEqual(W.CROWD_MULT, 1.4)   # Bryan, 2026-12-03: "And 1.4 sounds fine."
        self.assertEqual(m["adjust"]["crowd_mult"], W.CROWD_MULT)
        # MTC's UK DfT bands, the comparison setting: seated 1.08 and standing 1.50 from a load of 1.0
        self.assertEqual(W.ukdft_factor(0.9), 1.0)
        self.assertAlmostEqual(W.ukdft_factor(1.0), 1.08)
        self.assertAlmostEqual(W.ukdft_factor(2.0), (1.83 + 2.37) / 2)
        self.assertEqual(m["adjust"]["level_factor"], W.LEVEL_FACTOR)

    def test_adjuster_rides(self):   # R27
        """Excess wait once per boarding, from the nearest hour when the hour has none; crowding on buses only, the
        ride's minutes times the crowded share times (multiplier - 1); none without a direction or enough reads."""
        W = paths.load("muni-actual-waits.py")
        A = W.Adjuster.__new__(W.Adjuster)
        A.mult = 1.4
        A.E = {("38R", 8): 2.0, ("N", 9): 1.0}
        A.CR = {("38R", 0, 8): (0.5, 0.3, 500), ("38R", 1, 8): (0.5, 0.3, 10)}
        cov = collections.Counter()
        ew, cf, cu = A.rides([("38R", "BUS", 0, 8 * 3600 + 60, 10.0), ("N", "TRAM", 1, 8 * 3600, 5.0)], cov)
        self.assertAlmostEqual(ew, 3.0)            # the N takes 9 AM's figure
        self.assertAlmostEqual(cf, 10.0 * 0.5 * 0.4)
        self.assertAlmostEqual(cu, 10.0 * 0.3)
        self.assertEqual((cov["boardings"], cov["ewt_hour_moved"], cov["not_bus"], cov["bus_crowding"]), (2, 1, 1, 1))
        self.assertEqual(A.rides([("38R", "BUS", 1, 8 * 3600, 10.0)])[1:], (0.0, 0.0))   # too few reads
        self.assertEqual(A.rides([("38R", "BUS", None, 8 * 3600, 10.0)])[1:], (0.0, 0.0))   # no direction

    def test_periods(self):   # R28
        self.assertEqual(MAP["params"]["period"], {"id": "am", "label": CM.PERIOD_LABEL["am"], "depart": "08:00"})
        self.assertEqual(MAP["params"]["transit"]["departure"][11:16], "08:00")
        self.assertEqual(list(CM.PERIOD_LABEL), CM.PERIODS)
        for q in CM.PERIODS[1:]:
            f = ROOT / "out/convenience-map-periods" / q / "map.json"
            if not f.exists():   # the period builds are VM files, not tracked; the page's data-<q>.js is (js R28)
                continue
            d = json.loads(f.read_text())
            self.assertEqual(d["geoid"], MAP["geoid"])
            self.assertEqual(d["params"]["transit"]["departure"][11:13], "%02d" % CM.traffic_periods.TRIP_HOURS[q])


class SchoolSet(unittest.TestCase):   # R3
    """Elementary and middle school: walk, bike and car go to the same SFUSD schools (dest_types()), not the walk and
    bike to the nearest of every school destinations.json lists, private and charter included (QA C1, 2026-12-04)."""

    def test_every_trip_set_takes_the_sfusd_schools(self):
        src = (ROOT / "tools/travel/convenience-map.py").read_text()
        calls = src.count("RT.trip_set(")
        self.assertGreater(calls, 0)
        self.assertEqual(src.count("RT.trip_set(S, dest_types(),"), calls)
        self.assertNotIn("T = RT.trip_set(", src)   # every step goes through trip_set(), so all snap the same way

    def test_sfusd_set(self):
        t = CM.dest_types()
        self.assertEqual(len(t["elementary"]["points"]), 72)
        self.assertEqual(len(t["middle"]["points"]), 21)
        self.assertLess(72, len(CM.read(CM.DESTS)["types"]["elementary"]["points"]))

    def test_walk_places_are_sfusd_schools(self):   # needs numpy and scipy (not in CI)
        try:
            import numpy  # noqa: F401
            import scipy  # noqa: F401
        except ImportError:
            self.skipTest("numpy and scipy")
        RT = paths.load("residents-travel.py", "residents_travel")
        S = RT.read(RT.STREETS)
        T = RT.trip_set(S, CM.dest_types(), edge=CM.WALK_EDGE_SNAP)
        pts = CM.dest_types()["elementary"]["points"]
        for m in ("walk", "bike"):
            ends = CM.point_srcs(T, [(x, y) for x, y, _f in pts], m)
            self.assertEqual(set(T["places"]["elementary"][m]), {c for e in ends for c in e})


def flat(x):
    """the same minutes on every band's route, any street and every tier"""
    return [x] * len(CM.BANDS)


def upto(x, r):
    """x minutes on any street and at every tier up to r percent, no route above it"""
    return [x if t <= r else None for t in CM.BANDS]


def pn(kind, car, opt="typical", **t):
    """the map's share of people free to not drive a trip (p_noncar()), with t's alternatives on offer"""
    return CM.p_noncar(kind, t, car, opt)


def curve(r, centre):
    """the ratio curve as the centred-curve test wrote it (scratch/runs/qa-curves/curve_3.py), not the map's code"""
    return 1.0 / (1.0 + (r / centre) ** 1.735)


class Tiers(unittest.TestCase):   # counting by share (Bryan, 2026-12-04)
    def test_typical_is_the_curve_on_the_quickest_option(self):
        # Bryan, 2026-12-13: "Smooth 1.5x curve". A trip counts by the curve at its quickest option's ratio to the
        # drive, half at 1.5x for Typical; nothing else enters (no mode constant, no car ownership)
        for (kind, w, b, t, car) in [("grocery", 12.0, None, 15.0, 10.0), ("work", None, 20.0, 30.0, 25.0),
                                     ("middle", 25.0, 15.0, 35.0, 12.0), ("library", 40.0, 18.0, None, 9.0)]:
            best = min(v for v in (w, b, t) if v is not None)
            self.assertAlmostEqual(CM.p_noncar(kind, {"walk": w, "bike": b, "transit": t}, car), curve(best / car, 1.5), places=12)
        self.assertEqual(pn("grocery", None, transit=5.0), 0.0)
        self.assertEqual(pn("grocery", 10.0), 0.0)
        self.assertAlmostEqual(pn("grocery", 10.0, walk=80.0), curve(8.0, 1.5), places=12)   # no distance cap: the curve fades
        self.assertEqual(pn("grocery", 10.0, walk=0.0), 1.0)

    def test_a_quick_ride_counts_for_its_comfortable_share(self):
        # (a) block 0206011010 to Caltrain: a 19.6-minute ride against a 21.6-minute drive. MTC's bike constant put it at
        # about 1% and the map then multiplied by comfort again; on the curve a ride at 0.91x the drive counts for most
        # of the people comfortable on it, times comfort once
        p = pn("caltrain", 21.6, bike=19.6)
        self.assertAlmostEqual(p, curve(19.6 / 21.6, 1.5), places=12)
        self.assertGreater(p, 0.69)
        for lv in (20, 40, 70):
            self.assertAlmostEqual(CM.mix_share([(lv, "bike", 19.6)], "caltrain", 21.6), lv / 100.0 * p, places=12)

    def test_half_at_each_centre_and_no_jump(self):
        # (b) the curve is 0.5 at each choice's centre, falls as the ratio grows, and has no step: 1.49x and 1.51x
        # the drive count within a point (the 1.5x cutoff counted 100% and 0%)
        for o, c in (("typical", 1.5), ("easy", 1.1), ("paid", 2.4)):
            for car in (6.0, 10.0, 25.0):
                self.assertAlmostEqual(pn("grocery", car, o, transit=c * car), 0.5, places=12)
                a, b = pn("grocery", car, o, transit=(c - 0.01) * car), pn("grocery", car, o, transit=(c + 0.01) * car)
                self.assertGreater(a, b)
                self.assertLess(a - b, 0.01)
            ps = [pn("grocery", 10.0, o, transit=10.0 * r / 20.0) for r in range(1, 81)]
            self.assertTrue(all(x > y for x, y in zip(ps, ps[1:])), o)
        self.assertLess(pn("grocery", 10.0, transit=14.9) - pn("grocery", 10.0, transit=15.1), 0.01)

    def test_high_school_is_centred_at_2x(self):
        # (d) high school is centred at 2x under every driving choice, in place of its cutoff
        for o in ("typical", "easy", "paid"):
            self.assertAlmostEqual(CM.p_noncar("high", {"transit": 24.0}, 12.0, o), 0.5, places=12)
            self.assertAlmostEqual(CM.p_noncar("high", {"transit": 24.2, "walk": 40.0}, 12.0, o), curve(24.2 / 12.0, 2.0), places=12)
            self.assertGreater(CM.p_noncar("high", {"transit": 24.2}, 12.0, o), 0.49)   # the cutoff gave 0
            self.assertLess(CM.p_noncar("high", {"transit": 23.8}, 12.0, o), 0.51)      # and 1 here
        self.assertEqual(CM.mode_choice_params()["high_kinds"], ["high"])
        self.assertEqual(CM.mode_choice_params()["centres"]["high"], 2.0)

    def test_each_driving_choice_is_its_own_curve(self):
        # (c) Easy Car Access < Typical < Expensive Paid Parking at every ratio, for every trip type but high school
        for kind in ("grocery", "work", "restaurant", "library", "elementary", "middle", "caltrain"):
            for r in (0.2, 0.5, 1.0, 1.5, 2.0, 3.0, 6.0):
                t = {"transit": 10.0 * r, "walk": 10.0 * r}
                easy, typ, paid = (CM.p_noncar(kind, t, 10.0, o) for o in ("easy", "typical", "paid"))
                self.assertLess(easy, typ, (kind, r))
                self.assertLess(typ, paid, (kind, r))
        self.assertEqual(len({pn("high", 10.0, o, walk=12.0) for o in ("easy", "typical", "paid")}), 1)
        self.assertEqual({CM.option_of(c) for c in CM.ALT_CUTS + (CM.COMPETITIVE,)}, {"typical", "easy", "paid"})
        self.assertEqual((CM.option_of(1.1), CM.option_of(2.4), CM.option_of(None)), ("easy", "paid", "typical"))

    def test_a_ride_counts_by_its_comfort_share_times_the_curve(self):
        # Bryan, 2026-12-13: "don't use a threshold on the comfort score, find a way to use it's % continuously as a
        # way to find what % of people consider the alternative route okay". A ride whose worst point 40% of people are
        # comfortable at counts 0.4 x the curve, and one at 42% counts 0.42 x, not its band's 40
        n = len(CM.BANDS)
        for lv in (40, 42, 7, 93):
            ride = CM.with_any(12.0, [12.0] * 3 + [None] * (n - 4), cf=[lv] * 4 + [None] * (n - 4))
            for car in (6.0, 10.0, 25.0):
                for o in (None, 1.1, 2.4):
                    want = lv / 100.0 * CM.p_noncar("grocery", {"bike": 12.0}, car, CM.option_of(o))
                    self.assertAlmostEqual(CM.best_share({"bike_c": ride}, car, "grocery", o), want, places=12)
                    self.assertAlmostEqual(CM.tier_share("bike_c", ride, car, "grocery", o), want, places=12)
        self.assertAlmostEqual(CM.mix_share([(40, "bike", 12.0)], "work", 10.0), 0.4 * pn("work", 10.0, bike=12.0), places=12)

    def test_a_ride_adds_its_people_to_muni(self):
        # Fable review, 2026-12-12: taking the largest of level x curve let Muni at 100% always beat a quicker ride at
        # 40%, so unchecking Bike moved nothing. The 40% the ride suits have both; the other 60% have Muni.
        n = len(CM.BANDS)
        muni = CM.everyone([15.0] * n)
        ride = CM.with_any(10.0, [10.0] * 4 + [None] * (n - 5), cf=[40] * 5 + [None] * (n - 5))
        both = CM.best_share({"transit": muni, "bike_c": ride}, 10.0, "grocery")
        self.assertAlmostEqual(both, 0.40 * pn("grocery", 10.0, transit=15.0, bike=10.0) + 0.60 * pn("grocery", 10.0, transit=15.0))
        self.assertGreater(both, CM.best_share({"transit": muni}, 10.0, "grocery"))

    def test_bike_c_is_the_ride_that_earns_the_share(self):   # Bryan, 2026-12-04: no 70% cutoff for comfort
        n = len(CM.BANDS)
        for slow in (30.0, 16.0):
            tl = [10.0] + [12.0] * 4 + [slow] * (n - 5)   # any street, then the 10-40 tiers, then 50-90
            want = 12.0 if 40 * pn("grocery", 10.0, bike=12.0) > 90 * pn("grocery", 10.0, bike=slow) else slow
            self.assertEqual(CM.comfort_pick(tl, 10.0, "grocery", "bike_c"), want)
        self.assertEqual(CM.comfort_pick([20.0] + [None] * (n - 1), 10.0, "grocery", "bike_c"), 20.0)   # none: any street
        rows = [c for r in MAP["rows"] for c in r if c is not None]
        bi, b = MODES.index("bike_c"), MODES.index("bike")
        self.assertLess(sum(c[bi] is None and c[b] is not None for c in rows), len(rows) * 0.01)

    def test_share_is_each_slice_of_people_on_its_routes(self):
        p = lambda t: pn("grocery", 10.0, bike=t)  # noqa: E731
        # a list with no route levels counts each band at its floor: all we know is the route clears it
        self.assertAlmostEqual(CM.tier_share("bike_c", upto(12.0, 50), 10.0, "grocery"), 0.50 * p(12.0))
        self.assertAlmostEqual(CM.tier_share("bike_c", flat(16.0), 10.0, "grocery"), 0.90 * p(16.0))
        tl = [10.0 + 2.5 * q for q in range(len(CM.BANDS))]   # slower at each stricter band
        # each 10% slice of people takes the quickest band they're comfortable on, the band at their own floor
        self.assertAlmostEqual(CM.tier_share("bike_c", tl, 10.0, "grocery"), sum(0.10 * p(tl[q]) for q in range(1, len(CM.BANDS))))
        self.assertAlmostEqual(CM.tier_share("bike_c", upto(12.0, CM.ANY), 10.0, "grocery"), 0.0)
        # with levels, each band counts its own route's
        lv = CM.Bands(upto(12.0, 50), [7, 18, 25, 33, 47, 56] + [None] * 4)
        self.assertAlmostEqual(CM.tier_share("bike_c", lv, 10.0, "grocery"), 0.56 * p(12.0))

    def test_free_on_every_route_is_everyone(self):
        p = pn("grocery", 10.0, transit=12.0)
        self.assertAlmostEqual(CM.tier_share("transit", CM.everyone(flat(12.0)), 10.0, "grocery"), p)
        self.assertAlmostEqual(CM.tier_share("transit", flat(12.0), 10.0, "grocery"), 0.90 * p)   # no levels: the 90% floor
        tt = CM.transit_tiers(12.0, [0.0] * len(CM.TIERS), [100] * len(CM.BANDS))   # Muni whose walks suit everyone
        self.assertAlmostEqual(CM.tier_share("transit", tt, 10.0, "grocery"), p)
        self.assertAlmostEqual(CM.tier_share("transit", CM.transit_tiers(12.0, None), 10.0, "grocery"), p)   # walks unscored

    def test_share_needs_one_minute_per_band(self):
        with self.assertRaises(ValueError):
            CM.tier_share("bike_c", [12.0] * len(CM.TIERS), 10.0, "grocery")

    def test_bands_start_on_any_street(self):
        self.assertEqual(CM.BANDS, [CM.ANY] + CM.TIERS)
        self.assertEqual(len(CM.BANDS) * CM.TIER_W, 1.0)
        self.assertEqual(CM.with_any(9.0, [10.0, 11.0]), [9.0, 10.0, 11.0])

    def test_seventy_tier_is_the_drawn_route(self):
        self.assertEqual(CM.BANDS[CM.I70], CM.COMFORT_PCT)

    def test_best_of_modes_per_band(self):
        self.assertEqual(CM.tier_best([upto(10.0, 20), upto(20.0, 60)])[:6], [10.0, 10.0, 10.0, 20.0, 20.0, 20.0])

    def test_transit_walk_legs(self):
        ex = [0.0] * 5 + [2.0] * 2 + [None] * 2   # a leg with a detour from 60% and no comfortable walk past 70%
        tt = CM.transit_tiers(20.0, ex)
        self.assertEqual(len(tt), len(CM.BANDS))
        self.assertEqual(tt[0], 20.0)   # any street: R5's own minutes
        self.assertEqual(tt[CM.BANDS.index(60)], 22.0)
        self.assertIsNone(tt[-1])
        self.assertEqual(CM.transit_tiers(20.0, None), flat(20.0))   # no legs on file: not scored

    def test_r5_tiers_any_street_first(self):
        tl = CM.r5_tiers(30.0, 25.0)
        self.assertEqual(tl[0], 25.0)
        self.assertEqual(tl[CM.I70], 30.0)
        self.assertIsNone(tl[CM.BANDS.index(80)])

    def test_bike_and_transit_must_beat_transit(self):
        self.assertIsNone(CM.bike_rule(30.0, 30.0))
        self.assertEqual(CM.bike_rule(25.0, 30.0), 25.0)


class Spread(unittest.TestCase):   # R2, R3
    PER = {"car": [10.0, 20.0, 30.0, 40.0], "transit": [12.0, 40.0, None, 70.0], "walk": [None] * 4,
           "walk_c": [14.0, None, None, None], "bike": [None] * 4, "bike_c": [None, 25.0, 60.0, None],
           "bt_c": [None] * 4, "btb_c": [None] * 4}
    WT = [5, 3, 2, 10]

    def pt(self):
        # transit every tier; the walk to 50%; the ride to 80%
        P = self.PER
        return {"transit": [CM.everyone(flat(v)) for v in P["transit"]], "walk_c": [upto(v, 50) for v in P["walk_c"]],
                "bike_c": [CM.Bands(upto(v, 80), [85] * 9 + [None]) for v in P["bike_c"]],
                "bt_c": [flat(None)] * 4, "btb_c": [flat(None)] * 4}

    def test_share_is_flow_weighted(self):
        x = CM.spread(self.PER, self.WT, self.pt(), "work")
        p = lambda car, **t: pn("work", car, **t)  # noqa: E731
        # each slice of people by the routes they're comfortable on: trip 0 Muni at 12 for everyone and the walk for the
        # half it suits; trip 1 the ride for the 85% its route suits, Muni for all; trip 2 the ride; trip 3 Muni
        t = [0.5 * p(10.0, transit=12.0) + 0.5 * p(10.0, transit=12.0, walk=14.0),
             0.15 * p(20.0, transit=40.0) + 0.85 * p(20.0, transit=40.0, bike=25.0), 0.85 * p(30.0, bike=60.0), p(40.0, transit=70.0)]
        self.assertAlmostEqual(x["share"], sum(w * v for w, v in zip(self.WT, t)) / 20)
        self.assertEqual(x["n"], 20)

    def test_subsets(self):
        x = CM.spread(self.PER, self.WT, self.pt(), "work")
        s = CM.subset_shares(x)
        p = lambda car, **t: pn("work", car, **t)  # noqa: E731
        muni = [p(10.0, transit=12.0), p(20.0, transit=40.0), 0.0, p(40.0, transit=70.0)]
        self.assertEqual(s[1 - 1], round(1000 * sum(w * v for w, v in zip(self.WT, muni)) / 20))     # Muni only
        bike = [0.0, 0.85 * p(20.0, bike=25.0), 0.85 * p(30.0, bike=60.0), 0.0]
        self.assertEqual(s[2 - 1], round(1000 * sum(w * v for w, v in zip(self.WT, bike)) / 20))     # Bike only
        self.assertEqual(s[4 - 1], round(1000 * 5 * 0.50 * p(10.0, walk=14.0) / 20))    # Walk only: trip 0 to 50%, no levels: its floor
        self.assertEqual(s[7 - 1], round(1000 * x["share"]))
        for b in range(1, 8):
            for a in masks_within(b):
                self.assertLessEqual(s[a - 1], s[b - 1], (a, b))


class MapData(unittest.TestCase):
    def test_work_share_matches_its_subsets(self):   # R2
        kw = KINDS.index("work")
        for i, row in enumerate(MAP["rows"]):
            x = row[kw]
            if x is None:
                continue
            self.assertLessEqual(abs(MAP["subsets"]["work"][i][6] - 1000 * x[BEST + 2]), 1, MAP["geoid"][i])

    def test_citywide_work_is_commuter_weighted(self):   # R2
        kw, seen, y, w = KINDS.index("work"), set(), 0.0, 0
        for g, row in zip(MAP["geoid"], MAP["rows"]):
            x = row[kw]
            if x is None or g[:12] in seen:
                continue
            seen.add(g[:12])
            w += x[BEST + 1]
            y += x[BEST + 1] * x[BEST + 2]
        self.assertEqual(w, MAP["commuters"])
        self.assertAlmostEqual(y / w, MAP["work_commuter_share"], places=3)

    def test_subsets_never_rise_when_a_mode_is_unchecked(self):   # R12
        for k in ("work", "high"):
            for blk in [MAP] + [MAP[c] for c in ("cut2", "cut1.1", "cut2.4")]:
                for i, s in enumerate(blk["subsets"][k]):
                    if s is None:
                        continue
                    for b in range(1, 8):
                        for a in masks_within(b):
                            self.assertLessEqual(s[a - 1], s[b - 1], (k, MAP["geoid"][i], a, b))

    def test_high_school_counts_students(self):   # R3
        st = MAP["school"]["high"]["students"]
        self.assertAlmostEqual(sum(v or 0 for v in st), MAP["high_students"], delta=1)
        share = MAP["school"]["high"]["share"]
        for i in range(len(st)):
            if share["best"][i] is None:
                continue
            for m in ("transit", "walk_c", "bike_c"):
                self.assertLessEqual(share[m][i], share["best"][i] + 1e-9, (MAP["geoid"][i], m))

    def test_headline_is_residents_times_share(self):
        # each trip type's headline is the sum over blocks of its people times its expected share (every mode checked)
        for k in KINDS:
            if k in ("work", "high"):
                continue
            c = "1.5"   # high school, the one trip at 2x, is a spread trip, skipped above
            y = sum(p * max(v) / 100.0 for p, v in zip(MAP["pop"], MAP["tshare"][c][k]) if v is not None)
            self.assertAlmostEqual(MAP["headline"][k], y, delta=1, msg=k)
        st, sh = MAP["school"]["high"]["students"], MAP["cut2"]["high_share"]["best"]
        self.assertAlmostEqual(MAP["headline"]["high"], sum((a or 0) * (b or 0) for a, b in zip(st, sh)), delta=1)
        self.assertAlmostEqual(MAP["headline"]["work"], MAP["work_commuter_share"] * MAP["commuters"], delta=0.001 * MAP["commuters"])

    def test_shares_are_route_levels(self):
        # a share is its competitive route's level in whole points, not a whole number of 10-point bands
        # (Bryan, 2026-12-04: "a route counts by its share comfortable")
        self.assertEqual(MAP["params"].get("share_rule"), CM.SHARE_RULE)
        off_band = 0
        for c, kinds in MAP["tshare"].items():
            for k, col in kinds.items():
                for v in col:
                    if v is not None:
                        self.assertTrue(all(0 <= x <= 100 for x in v), (c, k, v))
                        off_band += any(x % 10 for x in v)
        self.assertGreater(off_band, 1000)

    def test_build_checks(self):   # R15
        self.assertEqual(CM.checks(MAP), [])


@unittest.skipUnless(os.environ.get("CM_ROUTES"), "CM_ROUTES not set: the per-block route files aren't in the repository")
class Routes(unittest.TestCase):
    """Against the per-block route files: each sampled block's work share recomputed from its own commutes."""
    def test_work_share_from_commutes(self):   # R2
        d = pathlib.Path(os.environ["CM_ROUTES"])
        kw, ti = KINDS.index("work"), {"car": 4, "transit": 5, "walk_c": 7, "bike_c": 9, "bt_c": 11, "btb_c": 12}
        # the route files list a block group's commutes once, timed from its first block (each block's car adds its own
        # zone's parking, so a block in another zone can differ by a few points): compare with that first block
        first = {}
        for i, g in enumerate(MAP["geoid"]):
            first.setdefault(g[:12], i)
        bad, n = [], 0
        for i in sorted(set(first.values()))[::4]:
            x = MAP["rows"][i][kw]
            f = d / ("%d.json" % i)
            if x is None or not f.exists():
                continue
            w = json.loads(f.read_text()).get("work") or {}
            trips = w.get("trips", []) + w.get("out", [])
            if not trips:
                continue
            n += 1
            # the route files round minutes to 0.1, so a commute within 0.2 min of the cut may fall either way
            lo = hi = tot = 0
            for t in trips:
                c = t[ti["car"]]
                v = min([t[j] for m, j in ti.items() if m != "car" and j < len(t) and t[j] is not None], default=None)
                tot += t[2]
                if v is not None and c and v <= 1.5 * c - 0.2:
                    lo += t[2]
                if v is not None and c and v <= 1.5 * c + 0.2:
                    hi += t[2]
            self.assertEqual(tot, x[BEST + 1], MAP["geoid"][i])
            if not lo / tot - 0.002 <= x[BEST + 2] <= hi / tot + 0.002:
                bad.append("%s: %.3f to %.3f from its commutes, %.3f on the map" % (MAP["geoid"][i], lo / tot, hi / tot, x[BEST + 2]))
        self.assertGreater(n, 50)
        self.assertEqual(bad, [], "\n".join(bad[:8]))

    def test_high_school_next_door_is_walkable(self):   # R14, for each school a block's students attend
        d = pathlib.Path(os.environ["CM_ROUTES"])
        bad, n = [], 0
        for i in range(0, len(MAP["geoid"]), 3):
            f = d / ("%d.json" % i)
            h = json.loads(f.read_text()).get("high") if f.exists() else None
            for t in (h or {}).get("trips", []):
                car, walk, walk_c = t[4], t[6], t[7]
                if walk is None or walk > 5:
                    continue
                n += 1
                if walk_c is None or not car or walk_c > 2.0 * car:
                    bad.append("%s to %s: walk %s, comfortable walk %s, drop-off %s" % (MAP["geoid"][i], t[3], walk, walk_c, car))
        self.assertGreater(n, 0)
        self.assertEqual(bad, [], "%d of %d school trips with a walk of 5 min or less:\n%s" % (len(bad), n, "\n".join(bad[:8])))


class RerunCaches(unittest.TestCase):
    """The R5 steps' reuse (tools/travel/convenience-map-rerun.py): a pair routed once, a log kept only for its inputs."""

    def test_same_points(self):
        """The matrix routes each distinct point once (same_points(), matrix_tasks()) and _expand() gives every index
        at a routed point back its rows, in R5's order once sorted. Needs numpy (not in CI)."""
        try:
            import numpy as np
        except ImportError:
            self.skipTest("numpy")
        pts = [(0, 0), (1, 1), (0, 0), (2, 2), (1, 1), (0, 0)]
        first, mem = CM.same_points(pts)
        self.assertEqual(first, [0, 1, 3])
        pos, idx = CM._expand(np.array([3, 0, 1]), mem)
        self.assertEqual(pos.tolist(), [0, 1, 1, 1, 2, 2])
        self.assertEqual(idx.tolist(), [3, 0, 2, 5, 1, 4])
        self.assertEqual(CM.matrix_tasks(pts, 2), [[0, 1], [3]])
        self.assertEqual(CM._expand(np.array([], dtype=np.int64), mem)[1].tolist(), [])

    def test_same_pairs(self):
        jobs = [("n|1|park|0", 1, 2, 3, 4), ("n|1|park50|0", 1, 2, 3, 4), ("w|7", 1, 2, 5, 6)]
        todo, alias = CM.same_pairs(jobs)
        self.assertEqual(todo, [("n|1|park|0", 1, 2, 3, 4), ("w|7", 1, 2, 5, 6)])
        self.assertEqual(alias, {"n|1|park|0": ["n|1|park|0", "n|1|park50|0"], "w|7": ["w|7"]})

    def test_itin_log(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            log = pathlib.Path(d) / "itins.jsonl"
            self.assertEqual(CM.itin_log(log, "k1"), {})
            with open(log, "a") as f:
                f.write(json.dumps({"n|1|park|0": {"min": 12.0}}) + "\n")
            self.assertEqual(CM.itin_log(log, "k1"), {"n|1|park|0": {"min": 12.0}})   # same inputs: kept
            self.assertEqual(CM.itin_log(log, "k2"), {})                              # other inputs: set aside
            self.assertTrue((pathlib.Path(d) / "itins.jsonl.old").exists())
            old = pathlib.Path(d) / "before.jsonl"   # a log without the key line: set aside too
            old.write_text(json.dumps({"w|3": None}) + "\n")
            self.assertEqual(CM.itin_log(old, "k1"), {})
            cut = pathlib.Path(d) / "cut.jsonl"   # a line cut short: its pairs are routed again
            cut.write_text(json.dumps({"_inputs": "k1"}) + "\n" + json.dumps({"w|1": None}) + "\n" + '{"w|2": {"mi')
            self.assertEqual(CM.itin_log(cut, "k1"), {"w|1": None})

    def test_keep_caches(self):
        """--caches: a run's out directories go to the durable copy, and a fresh tree takes back only what it lacks."""
        import importlib.util
        import shutil
        import tempfile
        if not shutil.which("rsync"):
            self.skipTest("rsync")
        spec = importlib.util.spec_from_file_location("rerun", ROOT / "tools/travel/convenience-map-rerun.py")
        R = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(R)
        self.assertEqual(R.cache_dest("otherhost:caches/x"), "otherhost:caches/x")
        self.assertEqual(R.cache_dest("%s:caches/x" % R.socket.gethostname().split(".")[0]),
                         os.path.expanduser("~/caches/x"))
        with tempfile.TemporaryDirectory() as d:
            tree, keep = pathlib.Path(d) / "tree", pathlib.Path(d) / "keep"
            R.ROOT = tree
            (tree / "out/convenience-map-periods/pm").mkdir(parents=True)
            (tree / "out/convenience-map-periods/pm/transit-only-itins.jsonl").write_text("routed\n")
            (tree / "out/convenience-map-periods/pm/transit-only-itins.jsonl.old").write_text("old\n")
            (tree / "out/convenience-map-periods/pm/muni-legs-itins.jsonl").write_text("legs\n")
            self.assertTrue(R.sync_caches(["pm"], str(keep), keep=True))
            kept = keep / "out/convenience-map-periods/pm"
            self.assertEqual(sorted(f.name for f in kept.iterdir()), ["muni-legs-itins.jsonl", "transit-only-itins.jsonl"])
            shutil.rmtree(tree)
            (tree / "out/convenience-map-periods/pm").mkdir(parents=True)
            (tree / "out/convenience-map-periods/pm/transit-only-itins.jsonl").write_text("newer\n")
            self.assertTrue(R.sync_caches(["pm", "md"], str(keep), keep=False))   # md has no copy: skipped
            self.assertEqual((tree / "out/convenience-map-periods/pm/transit-only-itins.jsonl").read_text(), "newer\n")
            self.assertEqual((tree / "out/convenience-map-periods/pm/muni-legs-itins.jsonl").read_text(), "legs\n")


class FastShares(unittest.TestCase):
    """best_share() and subset_shares() integrate over people by distinct levels; on random trips they give what the
    plain definition gives: each 1% slice of people (levels are whole percents) has p_noncar() over the quickest walk,
    bike and Muni among the routes of every mode at or above its level."""

    @staticmethod
    def slow_share(tls, car, kind, cut=None):
        if not car:
            return 0.0
        rs = []
        for m, tl in tls.items():
            cf = getattr(tl, "cf", None) or CM.BANDS
            rs += [(min(cf[q] if cf[q] is not None else CM.BANDS[q], 100), CM.MODE_CAT[m], t) for q, t in enumerate(tl) if t is not None]
        tot = 0.0
        for u in range(100):
            best = {}
            for lv, a, t in rs:
                if lv >= u + 0.5 and (a not in best or t < best[a]):
                    best[a] = t
            tot += CM.p_noncar(kind, best, car, CM.option_of(cut)) if best else 0.0
        return tot / 100.0

    def slow_subsets(self, x, cut):
        pt, wt, car, kind = x["_pt"], x["_wt"], x["_per"]["car"], x["_kind"]
        out = []
        for mask in range(1, 8):
            ms = [m for m in CM.subset_modes(mask) if m in pt]
            yes = sum(wt[j] * self.slow_share({m: pt[m][j] for m in ms}, car[j], kind, cut) for j in range(len(wt)))
            out.append(round(1000 * yes / sum(wt)))
        return out

    def test_same_floats(self):
        import random
        rnd = random.Random(7)
        nb = len(CM.BANDS)
        val = lambda: rnd.choice([None, 0.0, round(rnd.uniform(1, 60), 1)])  # noqa: E731
        for _ in range(1500):   # p_noncar() per slice is slow; 1,500 random trips still cover every case
            kind = rnd.choice(["work", "high", "grocery"])
            n = rnd.randint(1, 6)
            car = [rnd.choice([None, 0.0, round(rnd.uniform(2, 40), 1)]) for _ in range(n)]
            pt = {m: [CM.Bands([val() for _ in range(nb)], [rnd.choice([None, rnd.randint(0, 100)]) for _ in range(nb)])
                      for _ in range(n)]
                  for m in rnd.sample(["transit", "walk_c", "bike_c", "bt_c", "btb_c"], rnd.randint(0, 5))}
            x = {"_pt": pt, "_wt": [rnd.randint(1, 50) for _ in range(n)], "_per": {"car": car}, "_kind": kind}
            for cut in (CM.COMPETITIVE, 1.1, 2.4):
                self.assertEqual(CM.subset_shares(x, cut), self.slow_subsets(x, cut))
                for m in pt:
                    for j in range(n):
                        self.assertAlmostEqual(CM.tier_share(m, pt[m][j], car[j], kind, cut),
                                               self.slow_share({m: pt[m][j]}, car[j], kind, cut), places=12)
            for m in pt:
                self.assertAlmostEqual(CM.tier_share(m, pt[m][0], car[0], kind), self.slow_share({m: pt[m][0]}, car[0], kind),
                                       places=12)


class Scenarios(unittest.TestCase):
    """Street scenarios (--scenario, tools/travel/convenience-map-scenario.py): a fast run links from the period's own
    run only files no comfort share reaches, and the example scenario names real blocks."""

    def test_shared_files_read_no_comfort(self):
        comfort_outputs = {"routes.json", "tiers.json", "high.json", "nth.json", "muni-walk.json", "map.json",
                           "spread.json", "paths.json", "assigned.json"}
        self.assertFalse(set(CM.SCENARIO_SHARED) & comfort_outputs)
        self.assertTrue({"transit-only.json", "muni-legs.json", "muni-adjust.json"} <= set(CM.SCENARIO_SHARED))

    def test_example_scenario(self):
        sc = json.loads((ROOT / "tools/travel/scenarios/24th-st-posts.json").read_text())
        self.assertLessEqual(set(sc), CM.SCENARIO_KEYS)
        streets = json.loads((ROOT / "site/data/street-roles/streets.json").read_text())["blocks"]
        names = dict(zip(streets["cnn"], streets["name"]))
        self.assertTrue(sc["separated"])
        self.assertEqual({names.get(c) for c in sc["separated"]}, {"24TH ST"})

    def test_bad_scenario_exits(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            p = pathlib.Path(d) / "s.json"
            p.write_text(json.dumps({"name": "Bad Name", "separated": []}))
            with self.assertRaises(SystemExit):
                CM.scenario_setup(str(p))
            p.write_text(json.dumps({"name": "ok", "widen": []}))
            with self.assertRaises(SystemExit):
                CM.scenario_setup(str(p))


class Hills(unittest.TestCase):
    """Bryan, 2026-12-06: "Bike routes should consider slope both up and down and that should change speed"."""

    def setUp(self):
        from lib import bike_grade
        self.bg = bike_grade
        self.walk = MAP["params"]["walk_fpm"] * 60 / 5280

    def test_steep_uphill_slower_downhill_faster(self):
        flat = self.bg.speed_mph(0, 10, self.walk)
        self.assertEqual(flat, 10)
        self.assertLess(self.bg.speed_mph(8, 10, self.walk), 0.5 * flat)    # a steep climb is much slower
        self.assertLess(self.bg.speed_mph(3, 10, self.walk), flat)
        self.assertGreater(self.bg.speed_mph(-5, 10, self.walk), flat)     # a descent is faster
        self.assertLess(self.bg.speed_mph(-5, 10, self.walk) - flat, flat - self.bg.speed_mph(5, 10, self.walk))
        # a 20% climb is walked, never slower than walking it
        self.assertGreater(self.bg.speed_mph(20, 10, self.walk), 0.3 * self.walk)
        self.assertEqual(self.bg.speed_mph(-30, 10, self.walk), self.bg.speed_mph(-self.bg.DOWN_CAP_PCT, 10, self.walk))

    def test_block_timed_each_way(self):
        # a 300 ft block climbing 9 m (10%): slower than flat going up, faster coming down
        z = [i * 0.9 for i in range(11)]
        up, down = self.bg.time_factor(z, 300, 10, self.walk), self.bg.time_factor(z[::-1], 300, 10, self.walk)
        self.assertGreater(up, 2.0)
        self.assertLess(down, 1.0)
        self.assertEqual(self.bg.time_factor([5.0] * 11, 300, 10, self.walk), 1.0)

    def test_profiles_cover_steep_streets(self):
        P = self.bg.load_profiles(ROOT)
        streets = json.loads((ROOT / "site/data/street-roles/streets.json").read_text())["blocks"]
        ix = {c: i for i, c in enumerate(streets["cnn"])}
        # Filbert St between Hyde and Leavenworth, one of the city's steepest blocks: much slower up than down
        f = [c for c in P if c in ix and streets["name"][ix[c]] == "FILBERT ST"]
        worst = max(self.bg.block_factors({"cnn": [c], "ft": [streets["ft"][ix[c]]]}, P, 10, self.walk)[0][0] for c in f)
        self.assertGreater(worst, 4.0)

    def test_net_vertices_take_each_direction_factor(self):
        try:
            import numpy  # noqa: F401
        except ImportError:
            self.skipTest("numpy (not in CI)")
        # the bike Net's vertex nn + 2i rides block i a to b and nn + 2i + 1 rides it b to a (residents-travel.py
        # Net): hill_factors() must put each direction's factor on its own vertex, so a climb is never timed as the
        # descent. Filbert St's steepest block is the check.
        S = json.loads((ROOT / "site/data/street-roles/streets.json").read_text())
        B, nn = S["blocks"], S["nodes"]
        hf = CM.hill_factors(S)
        P = self.bg.load_profiles(ROOT)
        walk = CM.WALK_FPM * 60 / 5280
        f = [i for i, (c, n) in enumerate(zip(B["cnn"], B["name"])) if n == "FILBERT ST" and str(c) in P]
        i = max(f, key=lambda i: max(self.bg.block_factors({"cnn": [B["cnn"][i]], "ft": [B["ft"][i]]}, P, CM.RIDE_MPH, walk)[0]))
        ab, ba = self.bg.block_factors({"cnn": [B["cnn"][i]], "ft": [B["ft"][i]]}, P, CM.RIDE_MPH, walk)[0]
        z = P[str(B["cnn"][i])]
        self.assertAlmostEqual(hf[nn + 2 * i], ab)
        self.assertAlmostEqual(hf[nn + 2 * i + 1], ba)
        self.assertEqual(ab > ba, z[-1] > z[0])   # a to b is the slower way exactly when the b end is higher
        self.assertGreater(max(ab, ba), 4.0)
        self.assertLess(min(ab, ba), 1.0)

    def test_map_records_hills(self):
        self.assertIsNotNone(MAP["params"].get("bike_hills"))
        self.assertIn("Parkin", MAP["params"]["bike_hills"]["source"])


class GoldenGatePark(unittest.TestCase):
    '''Bryan, 2026-12-06: "Panhandle is not Golden Gate Park."'''

    def test_no_entry_in_the_panhandle(self):
        pts = MAP.get("ggp_entries") or []
        self.assertGreater(len(pts), 50)
        # within EAST_FT of Stanyan's centerline: the 2026-12-06 build kept two points on Stanyan's pavement at Oak St,
        # about 65 ft east of the centerline, which park_places() now drops; a rebuild of the places can tighten this to 0
        EAST_FT = 70
        east = [p for p in pts if CM.east_of_stanyan(p[0] - EAST_FT / 288200.0, p[1])]
        self.assertEqual(east, [])

    def test_stanyan_line(self):
        self.assertTrue(CM.east_of_stanyan(-122.4450, 37.7720))    # the Panhandle at Masonic
        self.assertFalse(CM.east_of_stanyan(-122.4600, 37.7700))   # the park west of Stanyan


class Signals(unittest.TestCase):
    """The corpus audit, 2026-12-06: Hayes & Larkin and JFK & Kezar read as uncontrolled though signalized."""

    def test_complex_signal_corners(self):
        try:
            import numpy  # noqa: F401
            import scipy  # noqa: F401
        except ImportError:
            self.skipTest("numpy and scipy (not in CI)")
        S = json.loads((ROOT / "site/data/street-roles/streets.json").read_text())
        have = set(json.loads((ROOT / "data/extract/calm-inputs/calm-inputs.json").read_text())["signal_nodes"])
        add = CM.complex_signal_nodes(S, have)
        B = S["blocks"]
        names = collections.defaultdict(set)
        for i in range(len(B["cnn"])):
            for p in (B["a"][i], B["b"][i]):
                names[p].add(B["name"][i])
        got = [names[p] for p in add]
        self.assertTrue(any({"HAYES ST", "LARKIN ST"} <= n for n in got))
        self.assertTrue(any({"JOHN F KENNEDY DR", "KEZAR DR"} <= n for n in got))
        self.assertLess(len(add), 150)


class BikeRealism(unittest.TestCase):
    """Bryan, 2026-12-07, on the convenience map: why does unchecking Bike drop every figure 20 to 30 points when
    bike share is 2 to 5%? Four fixes, each tested here: a trip counts by its route's exact comfortable share, not the
    top of its 10-point band; walks and rides wait at signals and stop signs. Since 2026-12-08 a ride pays no lock-up
    and a stop sign adds a wait only where its cross street is busy."""

    def test_share_is_the_route_comfort_not_its_band_ceiling(self):
        # a route whose least comfortable block or crossing is 42%: tiers 10 to 40 find it, 50 and up find nothing.
        # It counts for 42% (Bryan, 2026-12-04: "a route counts by its share comfortable"), not the 50% of five bands
        n = len(CM.BANDS)
        tl = CM.with_any(12.0, [12.0] * 4 + [None] * (n - 5), cf=[42] * 5 + [None] * (n - 5))
        self.assertAlmostEqual(CM.tier_share("bike_c", tl, 10.0, "grocery"), 0.42 * pn("grocery", 10.0, bike=12.0))
        # far slower than the drive: much less
        self.assertAlmostEqual(CM.tier_share("bike_c", tl, 5.0, "grocery"), 0.42 * pn("grocery", 5.0, bike=12.0))
        # two modes: the 42% the ride suits have both, the next 16% only the walk at 58%
        walk = CM.with_any(14.0, [14.0] * 6 + [None] * (n - 7), cf=[58] * 7 + [None] * (n - 7))
        self.assertAlmostEqual(CM.best_share({"bike_c": tl, "walk_c": walk}, 10.0, "grocery"),
                               0.42 * pn("grocery", 10.0, bike=12.0, walk=14.0) + 0.16 * pn("grocery", 10.0, walk=14.0))

    def test_route_comfort_is_its_worst_edge(self):
        try:
            import numpy  # noqa: F401
        except ImportError:
            self.skipTest("numpy (not in CI)")
        import numpy as np
        # a chain 0 -> 1 -> 2 -> 3 found by a search rooted at 0, its edges at 80%, 42% and 90%
        pred = np.array([-9999, 0, 1, 2])
        rows, cols, lev = np.array([0, 1, 2]), np.array([1, 2, 3]), np.array([80, 42, 90])
        self.assertEqual(CM.path_levels(pred, rows, cols, lev).tolist(), [100, 80, 42, 42])

    def test_no_lock_up_on_a_ride(self):
        # Bryan, 2026-12-08, on the 1.5-minute lock-up: "Drop this -- it's a hidden thing that makes a big difference
        # and isn't necessarily founded". A ride's minutes are its riding time and BIKE_START_MIN, nothing more.
        d = {"minutes": {"bike": [[2.0]], "walk": [[2.0]]}}
        CM.bike_start(d)
        self.assertFalse(hasattr(CM, "BIKE_LOCK_MIN"))
        self.assertEqual(d["minutes"]["bike"], [[round(2.0 + CM.BIKE_START_MIN, 1)]])
        self.assertEqual(d["minutes"]["walk"], [[2.0]])
        if map_predates_waits():
            self.skipTest("out/convenience-map/map.json predates the 2026-12-08 rerun, which is held")
        self.assertNotIn("bike_lock_min", MAP["params"])

    def test_uphill_slower_than_flat_and_downhill(self):
        from lib import bike_grade as bg
        walk = CM.WALK_FPM * 60 / 5280
        z = [i * 0.6 for i in range(11)]   # a 300 ft block climbing 6 m, 6.6%
        up, down = bg.time_factor(z, 300, CM.RIDE_MPH, walk), bg.time_factor(z[::-1], 300, CM.RIDE_MPH, walk)
        self.assertGreater(up, 1.0)
        self.assertLess(down, 1.0)
        self.assertTrue(CM.BIKE_HILLS)

    def _street(self, cross_vph):
        """A straight MAIN St of four blocks, corners 0 to 4: signals at corners 1 and 2 (SIDE St crosses), a stop
        sign facing block 2 at corner 3, where CROSS St (cross_vph an hour) meets it. MAIN St is the busier street at
        both signals."""
        import numpy as np

        class S_:
            nn = 5
            sides = False
            # vertices: corners 0..4, then block i a->b at 5 + 2i (arrives at corner i + 1)
            src = np.array([0, 5, 7, 9])
            dst = np.array([5, 7, 9, 11])
            arrive = np.array([-1] * 5 + [1, 0, 2, 1, 3, 2, 4, 3])

            def block_of(self, v):
                return (v - 5) // 2, None

        B = {"a": [0, 1, 2, 3, 1, 2, 3], "b": [1, 2, 3, 4, 10, 11, 12],
             "name": ["MAIN ST"] * 4 + ["SIDE ST", "SIDE ST", "CROSS ST"],
             # no curb widths on file for these, so lanes x 11 ft + 16 ft: MAIN St 60 ft, SIDE St 38 ft
             "cnn": ["t%d" % i for i in range(7)], "lanes": [4, 4, 4, 4, 2, 2, 2]}

        class C_:
            signal = {1, 2}
            stopped = {(2, 3), (6, 3)}

            def mot(self, i):
                return 800 if i < 4 else cross_vph if i == 6 else 100
        C_.B = B
        return S_(), {"blocks": B}, C_()

    def test_stop_waits_only_where_cross_traffic_is_heavy(self):
        # Bryan, 2026-12-08: waits "at each intersection that has a signal, or a stop sign where there's enough
        # traffic"; enough is 300 vehicles an hour on the cross street (lib/corner_waits.py)
        try:
            import numpy  # noqa: F401
        except ImportError:
            self.skipTest("numpy (not in CI)")
        from lib import corner_waits as CW
        sig_bike = CW.signal_wait_s("bike", True, 60, 38)   # riding MAIN St (60 ft, the major street) on its green
        for vph, stop in ((299, 0.0), (300, CW.STOP_S), (900, CW.STOP_S)):
            d = CM.crossing_delays(*self._street(vph), "bike")
            self.assertAlmostEqual(float(d.sum()), 2 * sig_bike + stop, msg="cross street at %d an hour" % vph)
            self.assertEqual(float(d[0]), 0.0)   # the start at a corner waits for nothing
        self.assertEqual(CW.STOP_MIN_VPH, 300)
        self.assertEqual(CW.stop_wait_s(299.9), 0.0)

    def test_walk_and_ride_share_one_wait_rule(self):
        try:
            import numpy  # noqa: F401
        except ImportError:
            self.skipTest("numpy (not in CI)")
        from lib import corner_waits as CW
        # a walk straight along MAIN St crosses SIDE St at each signal, on MAIN St's green, and CROSS St at the stop
        d = CM.crossing_delays(*self._street(900), "walk")
        self.assertAlmostEqual(float(d.sum()), 2 * CW.signal_wait_s("walk", True, 60, 38) + CW.STOP_S)
        d = CM.crossing_delays(*self._street(100), "walk")
        self.assertAlmostEqual(float(d.sum()), 2 * CW.signal_wait_s("walk", True, 60, 38))
        # and the rider straight along MAIN St waits at each signal by the same rule, with the whole green to start in
        # where the walker has the WALK interval only (fix 3 of the Fable review, 2026-12-08)
        b = CM.crossing_delays(*self._street(100), "bike")
        self.assertAlmostEqual(float(b.sum()), 2 * CW.signal_wait_s("bike", True, 60, 38))
        self.assertTrue(all(float(x) <= float(y) for x, y in zip(b, d)))
        self.assertEqual(CM.corner_waits_params(), CW.params())

    def _corner(self, signal):
        """One four-leg corner 0 on the sided walking graph: MAIN St east (block 0) and west (2), SIDE St north (1) and
        south (3), anticlockwise from east. A walker comes north up SIDE St on its east sidewalk (the SE corner) and
        leaves to the NE corner along MAIN St east (crossing MAIN St), to the SW corner along MAIN St west (crossing
        SIDE St), and to the NE corner up SIDE St north (crossing MAIN St). MAIN St carries 800 an hour, SIDE St 100;
        the corner is a signal, or else SIDE St stops."""
        import numpy as np
        legs = [0, 1, 2, 3]
        B = {"a": [0, 0, 0, 0], "b": [1, 2, 3, 4], "name": ["MAIN ST", "SIDE ST", "MAIN ST", "SIDE ST"],
             # no curb widths on file: MAIN St 4 lanes, 60 ft; SIDE St 2 lanes, 38 ft
             "cnn": ["t0", "t1", "t2", "t3"], "lanes": [4, 2, 4, 2]}
        wedge = {}
        for t, i in enumerate(legs):   # residents-travel.py corner_wedges(): every leg leaves corner 0 a to b
            wedge[(i, 0, 0)], wedge[(i, 0, 1)] = t, (t - 1) % 4
        verts = {5: (3, 0), 6: (0, 0), 7: (2, 0), 8: (1, 1)}

        class S_:
            nn = 5
            sides = True
            corner_legs = {0: legs}
            src = np.array([5, 5, 5])
            dst = np.array([6, 7, 8])
            arrive = np.array([-1] * 5 + [0, 1, 3, 2])

            def block_of(self, v):
                return verts[v]
        S_.wedge = wedge

        class C_:
            def mot(self, i):
                return 800 if B["name"][i] == "MAIN ST" else 100
        C_.signal = {0} if signal else set()
        C_.stopped = set() if signal else {(1, 0), (3, 0)}
        C_.B = B
        return S_(), {"blocks": B}, C_()

    def test_walker_crosses_the_street_between_its_corners(self):
        # Fable review, 2026-12-08: a turn onto the far sidewalk of the street turned onto crosses that street, so it
        # waits on the other street's green, and at a stop it waits for the busy street it crosses
        try:
            import numpy  # noqa: F401
        except ImportError:
            self.skipTest("numpy (not in CI)")
        from lib import corner_waits as CW
        d = CM.crossing_delays(*self._corner(True), "walk")
        cross_main, cross_side = CW.signal_wait_s("walk", False, 60, 38), CW.signal_wait_s("walk", True, 60, 38)
        # crossing MAIN St (60 ft, the major street) goes on SIDE St's green, SFMTA's minimum for 60 ft; crossing SIDE
        # St on MAIN St's, the rest of the cycle
        self.assertEqual([round(float(x), 2) for x in d], [round(cross_main, 2), round(cross_side, 2),
                                                           round(cross_main, 2)])
        d = CM.crossing_delays(*self._corner(False), "walk")
        # SIDE St stops; MAIN St, 800 an hour, has to be crossed in a gap, the quiet SIDE St doesn't
        self.assertEqual([float(x) for x in d], [CW.STOP_S, 0.0, CW.STOP_S])

    def test_walk_outputs_record_the_walk_rule(self):
        # Fable review, 2026-12-08: a muni-walk.json or paths.json from before walks counted by time passed the build
        src = (ROOT / "tools/travel/convenience-map.py").read_text()
        self.assertEqual(CM.walk_rule(), {"walk_by_time": True, "corner_waits": CM.corner_waits_params()})
        self.assertIn('MW["params"].get("walk_rule") != walk_rule()', src)
        self.assertIn('P.get("walk_rule") != walk_rule()', src)
        self.assertIn('"leg_limit_min": LEG_LIMIT_MIN, "walk_rule": walk_rule()', src)
        self.assertIn('"geoid": R["geoid"], "walk_rule": walk_rule()', src)

    def test_walker_and_rider_at_the_same_corner_share_one_rule(self):
        # plan row 2 (Bryan, 2026-12-08): "Both layers give the same wait at the same corner". Going north up SIDE St
        # through the signal, the rider and the walker both cross MAIN St on SIDE St's phase, by one rule
        # (lib/corner_waits.py). Since fix 3 of the Fable review (2026-12-08) the walker may start only in the WALK
        # interval and the rider anywhere in the green, so the walker waits longer.
        try:
            import numpy  # noqa: F401
        except ImportError:
            self.skipTest("numpy (not in CI)")
        from lib import corner_waits as CW
        walk = CM.crossing_delays(*self._corner(True), "walk")
        bike = CM.crossing_delays(*self._corner(True), "bike")
        self.assertEqual(float(walk[2]), CW.signal_wait_s("walk", False, 60, 38))
        self.assertEqual(float(bike[2]), CW.signal_wait_s("bike", False, 60, 38))
        self.assertGreater(float(walk[2]), float(bike[2]))
        # and riding along MAIN St waits less than along SIDE St
        self.assertLess(CW.signal_wait_s("bike", True, 60, 38), float(bike[2]))

    def test_signal_waits_take_sfmtas_minimum_with_no_head_start(self):
        # Bryan, 2026-12-08: "Assume SFMTA's minimal safe settings for crossing times (conservatively short)"; the
        # cycle stays the mean of the three timed signals (data/field-checks/signal-timings-2026-12-08.json)
        from lib import corner_waits as CW
        self.assertAlmostEqual(CW.CYCLE_S, (70 + 54 + 73) / 3, places=1)
        self.assertEqual(CW.HEAD_START_S, 0.0)
        g = CW.crossing_s(60)
        self.assertAlmostEqual(g, 4 + 60 / 3.0)
        # a rider crossing MAIN St may start anywhere in SIDE St's minimum green; a walker only in its WALK interval
        # plus the HCM's 4 s (fix 3 of the Fable review, 2026-12-08)
        self.assertAlmostEqual(CW.signal_wait_s("bike", False, 60, 38), (CW.CYCLE_S - g) ** 2 / (2 * CW.CYCLE_S))
        gw = CW.walk_s(60) + 4.0
        self.assertAlmostEqual(CW.signal_wait_s("walk", False, 60, 38), (CW.CYCLE_S - gw) ** 2 / (2 * CW.CYCLE_S))
        self.assertEqual(CW.wait_s("walk", "none"), 0.0)


class DropIntersectionComfort(unittest.TestCase):
    """Bryan, 2026-12-08 (sf-works docs/decisions/street-safety.md): comfort scores blocks only; intersections add
    wait time only."""

    def test_no_corner_override_classes(self):
        # the bike graph's signal pass and T-priority, and --older's signal rule, overrode corner shares that no
        # longer exist
        for gone in ("SignalsPass", "BIKE_SIGNALS_PASS", "BIKE_T_PRIORITY", "terminating_leg", "older_signal_ok"):
            self.assertFalse(hasattr(CM, gone), gone)
        self.assertFalse(hasattr(CM.OlderWalk, "crossing"))
        self.assertFalse(hasattr(CM.BikeShares, "crossing"))

    def test_map_records_the_wait_rule(self):
        if map_predates_waits():
            self.skipTest("out/convenience-map/map.json predates the 2026-12-08 rerun, which is held")
        cw = MAP["params"]["corner_waits"]
        self.assertEqual(cw["stop_min_vph"], 300)
        self.assertIn("signal-timings-2026-12-08", cw["source"]["cycle"])
        self.assertEqual(cw["head_start_s"], 0.0)


class RoutingErrors(unittest.TestCase):
    """A transit itinerary that failed is never written down as "no trip": the log is read back by every later run on
    the same inputs. R5 and the packages only its machine has are stand-ins."""

    JOBS = [("h|1|1", 1.0, 2.0, 3.0, 4.0), ("h|2|1", 5.0, 6.0, 7.0, 8.0)]

    def setUp(self):
        from lib import r5_fast, r5_inputs
        self.r5_fast = r5_fast
        fakes = {"geopandas": mock.MagicMock(), "shapely": mock.MagicMock(), "r5py": mock.MagicMock()}
        fakes.update({"r5py.r5": mock.MagicMock(), "r5py.r5.detailed_itineraries": mock.MagicMock()})
        fakes["geopandas"].GeoDataFrame = lambda data, **kw: data["id"]   # what the stand-in planner is given
        for p in (mock.patch.dict(sys.modules, fakes), mock.patch.dict(CM.W, {"net": None, "depart": None}, clear=True),
                  mock.patch.dict(os.environ), mock.patch.object(r5_inputs, "network"), mock.patch.object(r5_fast, "no_jni_check"),
                  mock.patch.object(r5_fast, "patch"), mock.patch.object(r5_fast, "_ROUTER", None),
                  mock.patch.object(r5_fast, "FAST_ROUTER", True), mock.patch.object(r5_fast, "THREADS", 2),
                  mock.patch.object(r5_fast, "STAY_ON", True)):
            p.start()
            self.addCleanup(p.stop)
        for k in ("R5_ORIG", "R5_OWN_ROUTER"):
            os.environ.pop(k, None)

    def start_worker(self):
        with mock.patch.object(CM.paths, "load"), mock.patch.object(CM, "same_points", return_value=([0], None)):
            CM._init("osm", "gtfs", [(1.0, 2.0)], None, [(3.0, 4.0)])

    def route(self, planner):
        """(route_itins()'s answer or its exit message, what the log then gives back), with planner for R5."""
        import concurrent.futures
        import tempfile

        class Now:   # a pool that runs each chunk here
            def submit(self, fn, *args):
                f = concurrent.futures.Future()
                try:
                    f.set_result(fn(*args))
                except Exception as e:  # noqa: BLE001
                    f.set_exception(e)
                return f
        with tempfile.TemporaryDirectory() as d, mock.patch.object(self.r5_fast, "median_riding_itineraries", planner):
            log = pathlib.Path(d) / "itins.jsonl"
            try:
                got = CM.route_itins(Now(), self.JOBS, log, "k", 0, step=2)
            except SystemExit as e:
                got = str(e)
            return got, CM.itin_log(log, "k")

    def test_a_worker_without_its_router_does_not_start(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            bad = pathlib.Path(d) / "bad.jar"
            bad.write_bytes(b"not a jar")
            for jar in (str(pathlib.Path(d) / "nowhere.jar"), str(bad)):
                with mock.patch.object(self.r5_fast, "FAST_JAR", jar):
                    with self.assertRaisesRegex(RuntimeError, "jar .* is missing or damaged"):
                        self.start_worker()

    def test_a_jar_java_cannot_load_does_not_start(self):
        jp = mock.MagicMock()
        version = mock.MagicMock()
        version.instance.version = "v7.5.1-r5py"

        def jclass(name):
            if name == self.r5_fast.FAST_CLASS:
                raise TypeError("Class sfworks.FastMcRaptor is not found")
            return version
        jp.JClass = jclass
        with mock.patch.dict(sys.modules, {"jpype": jp}), self.assertRaisesRegex(RuntimeError, "can't load the transit router"):
            self.start_worker()

    def test_another_r5_uses_its_own_router(self):
        jp = mock.MagicMock()
        for version, fast in (("v7.5.1-r5py", True), ("v7.5.10", False), ("v7.6-r5py", False), ("UNKNOWN", False)):
            jp.JClass.return_value.instance.version = version
            with mock.patch.dict(sys.modules, {"jpype": jp}), mock.patch.object(self.r5_fast, "_ROUTER", None), \
                    mock.patch.object(self.r5_fast, "FAST_ROUTER", True), mock.patch("builtins.print") as said:
                self.assertEqual(self.r5_fast.fast_router() is not None, fast, version)
                self.assertEqual(said.called, not fast, version)

    def test_an_unexpected_error_is_not_logged_and_fails_the_step(self):
        for e in (RuntimeError("a Java error"), ValueError("something else"), KeyError("x")):
            got, logged = self.route(mock.Mock(side_effect=e))
            self.assertIn("CHECK FAILED: 1 itinerary chunks failed", got)
            self.assertEqual(logged, {})

    def test_points_off_the_street_network_are_an_empty_answer(self):
        for end in ("origin", "destination"):
            got, logged = self.route(mock.Mock(side_effect=ValueError("After snapping, no valid %s points remain" % end)))
            self.assertEqual(got, {"h|1|1": None, "h|2|1": None})
            self.assertEqual(len(logged), 2)

    def test_one_point_off_the_network_leaves_the_other_pairs_routed(self):
        asked = []

        def planner(net, origins, **kw):
            asked.append(list(origins))
            if len(origins) > 1:
                raise self.r5_fast.Unpaired("one is off")
            if origins[0].startswith("h|1|"):
                raise ValueError("After snapping, no valid origin points remain")
            return []
        got, logged = self.route(planner)
        self.assertEqual([len(x) for x in asked], [2, 1, 1])
        self.assertEqual((got, len(logged)), ({"h|1|1": None, "h|2|1": None}, 2))

    def test_the_timing_check_sets_the_fast_routers_threads(self):
        check = paths.load("r5-fast-check.py")
        with mock.patch.object(check, "_cm", return_value=mock.Mock(W={})), mock.patch.object(self.r5_fast, "fast_router") as load:
            check._init("osm", "gtfs", "2026-12-01T08:00:00", "fast", None, 5)
        self.assertEqual(self.r5_fast.THREADS, 5)
        load.assert_called_once()


class ShardJobsTest(unittest.TestCase):
    """--muni-legs --shard: the shards cover every job once, and keys sharing a pair stay in one shard."""

    def test_shards_partition_jobs(self):
        jobs = [("k%d" % i, -122.4 + i * 1e-4, 37.7, -122.41, 37.75 + (i % 7) * 1e-4) for i in range(500)]
        jobs.append(("dup", *jobs[3][1:]))   # a second key on job 3's pair
        parts = [CM.shard_jobs(jobs, "%d/5" % i) for i in range(5)]
        self.assertEqual(sorted(j[0] for p in parts for j in p), sorted(j[0] for j in jobs))
        self.assertTrue(all(parts))
        both = [p for p in parts if any(j[0] == "dup" for j in p)][0]
        self.assertIn(jobs[3], both)
        self.assertEqual(sorted(CM.shard_jobs(jobs, "1,3/5")), sorted(parts[1] + parts[3]))
        with self.assertRaises(SystemExit):
            CM.shard_jobs(jobs, "5/5")


if __name__ == "__main__":
    unittest.main(verbosity=1)
