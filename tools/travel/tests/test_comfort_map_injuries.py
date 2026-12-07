#!/usr/bin/env python3
"""Tests that the comfort map's injury layer (tools/travel/comfort-map.py merge_injuries()) draws the same deaths as
the Street Safety map, and that the Street Safety map draws each death once (tools/street-safety/hin-people-map.py
news_in_log()).

    python3 tools/travel/tests/test_comfort_map_injuries.py

The comfort map once took its deaths from 2025 on from the police rows alone, so a death in the Vision Zero fatality
log that the police rows lacked, or coded as a severe injury, was missing or drawn as severe, while the Street Safety
map drew it as a death. The Street Safety map in turn drew a news-reported death a second time once the log held it.
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
import json  # noqa: E402
import unittest  # noqa: E402

from lib import paths  # noqa: E402

CM = paths.load("comfort-map.py")
HPM = paths.load("hin-people-map.py")
LIGHT = json.loads((ROOT / "data/extract/street-safety/light-injuries.json").read_text())
SAFETY = json.loads((ROOT / "site/data/street-safety/map.json").read_text())
FIELDS = LIGHT["fields"]


def light_row(**kw):
    row = [None] * len(FIELDS)
    for k, v in kw.items():
        row[FIELDS.index(k)] = v
    return row


class Merge(unittest.TestCase):
    """merge_injuries() on a small made-up set, one case per rule."""

    def setUp(self):
        L = dict(LIGHT, people=[
            light_row(lon=-122.40, lat=37.70, date="2026-03-01", level=0, user=0, case="A"),   # police death, log joined
            light_row(lon=-122.41, lat=37.71, date="2026-03-01", level=2, user=4, case="A"),   # the driver, same crash
            light_row(lon=-122.42, lat=37.72, date="2026-04-01", level=1, user=0, case="B"),   # died later: police say severe
            light_row(lon=None, lat=None, date="2025-05-01", level=0, user=2, case="C"),       # police death with no point
            light_row(lon=-122.43, lat=37.73, date="2026-06-01", level=0, user=1, case="D"),   # police death not in the log
        ])
        M = {"people": [
            {"c": [-122.40, 37.70], "d": "2026-03-01", "k": 1, "u": "Walking", "cs": "A"},
            {"c": [-122.42, 37.72], "d": "2026-04-01", "k": 1, "u": "Walking", "cs": "B"},
            {"c": [-122.44, 37.74], "d": "2025-05-01", "k": 1, "u": "Motorcycle or moped", "cs": "C"},
            {"c": [-122.45, 37.75], "d": "2026-07-01", "k": 1, "u": "Walking", "cs": ""},   # log only, no police row
            {"c": [-122.46, 37.76], "d": "2023-01-01", "k": 0, "u": "Biking", "cs": "E"},   # 2022-2024 severe card
        ]}
        rows, self.n = CM.merge_injuries(L, M, "2021-01-01")
        user = lambda u: 0 if u == "Walking" else 1 if u == "Biking" else 2   # noqa: E731
        self.rows = [(r["lon"], r["lat"], r["lv"], user(r["u"])) for r in rows]

    def test_every_drawn_death_is_a_death(self):
        deaths = sorted((r[0], r[1]) for r in self.rows if r[2] == 0)
        self.assertEqual(deaths, [(-122.45, 37.75), (-122.44, 37.74), (-122.43, 37.73), (-122.42, 37.72), (-122.40, 37.70)])

    def test_each_person_once(self):
        # 5 cards + the driver + the death not in the log; the three light rows the cards stand for leave
        self.assertEqual(len(self.rows), 7)
        self.assertEqual(self.n, {"unplaced_light": 0, "carded": 5, "light_replaced": 3, "no_xy": {}})
        self.assertNotIn((-122.42, 37.72, 1, 0), self.rows)   # not also drawn as severe
        self.assertIn((-122.41, 37.71, 2, 2), self.rows)      # the other person in crash A stays


class SameDeathsAsTheStreetSafetyMap(unittest.TestCase):
    """On the committed data: from 2025 on, the comfort map draws as deaths exactly the deaths the Street Safety map draws."""

    def test_deaths_from_2025(self):
        rows, n = CM.merge_injuries(LIGHT, SAFETY, "2025-01-01")
        e5 = lambda v: round(v * 1e5)   # noqa: E731  (map.json light holds degrees times 1e5)
        people = [p for p in SAFETY["people"] if p.get("c") and p.get("k") and p["d"] >= "2025"]
        drawn = [(e5(p["c"][0]), e5(p["c"][1])) for p in people if not CM.news_twin(p, people)]
        # deaths the Street Safety map leaves in its light dots (police deaths the log doesn't hold) are drawn by both
        lt = SAFETY["light"]
        nopoint = set(lt["np"])
        drawn += [(x, y) for k, (x, y, sv, d) in enumerate(zip(lt["x"], lt["y"], lt["sv"], light_dates(lt)))
                  if sv == 0 and d >= "2025" and k not in nopoint]
        ours = sorted((e5(r["lon"]), e5(r["lat"])) for r in rows if r["lv"] == 0)
        self.assertEqual(ours, sorted(drawn))

    def test_published_layer_counts_every_drawn_death(self):
        """site/data/comfort-map/context.json, as published: its deaths are the Street Safety map's drawn deaths."""
        inj = json.loads((ROOT / "site/data/comfort-map/context.json").read_text())["injuries"]
        lt = SAFETY["light"]
        nopoint = set(lt["np"])
        people = [p for p in SAFETY["people"] if p.get("c") and p.get("k") and p["d"] >= inj["from"]]
        want = sum(1 for p in people if not CM.news_twin(p, people))
        want += sum(1 for k, (sv, d) in enumerate(zip(lt["sv"], light_dates(lt))) if sv == 0 and d >= inj["from"] and k not in nopoint)
        self.assertEqual(inj["by_level"][0], want)

    def test_no_death_twice(self):
        """A news-reported death the fatality log now holds is drawn once, from the log."""
        rows, _n = CM.merge_injuries(LIGHT, SAFETY, "2025-01-01")
        people = [p for p in SAFETY["people"] if p.get("c") and p.get("k") and p["d"] >= "2025"]
        twins = [p for p in people if CM.news_twin(p, people)]
        ours = {(r["lon"], r["lat"]) for r in rows if r["lv"] == 0}
        for p in twins:
            self.assertNotIn(tuple(p["c"]), ours, "news death %s %s drawn as well as the log's" % (p["d"], p.get("loc")))


class NewsInLog(unittest.TestCase):
    def test_a_news_death_the_log_now_holds_leaves(self):
        news = [{"date": "2026-09-28", "mode": "walking", "lat": 37.7787, "lon": -122.4589},
                {"date": "2026-10-25", "mode": "walking", "lat": None, "lon": None}]
        log = [{"unique_id": "L1", "collision_datetime": "2026-09-28T14:00:00", "deceased": "Pedestrian",
                "latitude": "37.779333", "longitude": "-122.458732"},
               {"unique_id": "L2", "collision_datetime": "2026-09-28T14:00:00", "deceased": "Driver",
                "latitude": "37.7787", "longitude": "-122.4589"}]
        kept, held = HPM.news_in_log(news, log)
        self.assertEqual(kept, [news[1]])
        self.assertEqual(list(held), ["L1"])

    def test_a_different_day_or_place_stays(self):
        news = [{"date": "2026-09-28", "mode": "walking", "lat": 37.7787, "lon": -122.4589}]
        far = [{"unique_id": "L1", "collision_datetime": "2026-09-28T14:00:00", "deceased": "Pedestrian",
                "latitude": "37.7887", "longitude": "-122.4589"}]
        late = [{"unique_id": "L1", "collision_datetime": "2026-10-02T14:00:00", "deceased": "Pedestrian",
                 "latitude": "37.7787", "longitude": "-122.4589"}]
        self.assertEqual(HPM.news_in_log(news, far), (news, {}))
        self.assertEqual(HPM.news_in_log(news, late), (news, {}))


def light_dates(lt):
    """map.json light's dates, from its d0 and day offsets"""
    import datetime as dt
    d0 = dt.date.fromisoformat(lt["d0"])
    return [(d0 + dt.timedelta(days=k)).isoformat() for k in lt["dd"]]


if __name__ == "__main__":
    unittest.main()
