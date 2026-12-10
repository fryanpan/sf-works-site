#!/usr/bin/env python3
"""What SF's transportation network costs a year: the figures in the white paper's Costs section, from inputs.json.

    python3 analysis/economic-costs/economic_costs.py            # prints each figure
    python3 analysis/economic-costs/economic_costs.py --json     # the same as JSON
    python3 analysis/economic-costs/economic_costs.py --sources  # every input, with its source

Standard library only, no network. Every input, its source and the day it was read are in inputs.json.

CRASHES. People hurt in police reports, at USDOT's value for each injury grade. KSI is killed or severely injured. All
other collisions adds the cars damaged where nobody was hurt, from the Budget and Legislative Analyst's report.

DRIVING. Car miles on SF roads at USDOT's values a mile for congestion, climate, air pollution and noise. USDOT's
congestion rate is one more car's, so the total is an upper bound.

HEALTH. Not a cost paid: the deaths avoided if 40% of trips were by car instead of 53%. The trips that switch are car
trips inside SF, every distance at the same rate. Following the short trips rule of Maizlish et al. 2013
(https://pmc.ncbi.nlm.nih.gov/articles/PMC3673232), the shortest are walked and the next longest biked. The transit
step is ours: the rest take transit, and walk to and from it. WHO's HEAT turns the new minutes into a lower risk of
dying. HEAT counts walking at ages 20 to 74 and cycling at 20 to 64. State death counts don't split out 20 to 24, so
ages here start at 25. New crash deaths, cleaner air and lost walking by transit riders aren't counted.
"""
import argparse
import json
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
KM_PER_MILE = 1.609344
LONGEST = 8.0   # miles: no car trip inside SF is longer


def load(path=HERE / "inputs.json"):
    """{name: value}"""
    return {k: v["value"] for k, v in json.loads(path.read_text(encoding="utf-8"))["inputs"].items()}


def crash_costs(i):
    """(KSI collisions, all other collisions), dollars a year."""
    ksi = (i["killed"] * i["death_value"] + i["severe"] * i["severe_value"]) / i["crash_years"]
    minor = (i["visible"] * i["visible_value"] + i["pain"] * i["pain_value"]) / i["crash_years"]
    damage = (i["damaged_vehicles"] * i["damage_value_2019"] / i["damage_years"]
              * i["bla_total_2024"] / i["bla_total_2019"])
    return ksi, minor + damage


def driving_costs(i):
    """{cause: dollars a year}"""
    miles = i["car_miles_a_day"] * 365
    return {k: miles * i[k + "_a_mile"] for k in ("congestion", "climate", "air", "noise")}


def distances(i):
    """[(miles, share of SF's inside car trips at or under it)], read as straight lines between the points."""
    trips = i["short_car_trips"] / i["share_under_3_miles"]
    return [(0, 0), (1, i["car_trips_under_1_mile"] / trips), (2, i["share_under_2_miles"]),
            (3, i["share_under_3_miles"]), (5, i["share_under_5_miles"]), (LONGEST, 1)]


def between(points, low, high):
    """(share of trips from low to high miles, their mean length)"""
    share = miles = 0.0
    for (a, p), (b, q) in zip(points, points[1:]):
        lo, hi = max(a, low), min(b, high)
        if hi > lo:
            s = (q - p) * (hi - lo) / (b - a)
            share += s
            miles += s * (lo + hi) / 2
    return share, miles / share


def health(i):
    """The scenario's new trips a weekday, minutes a trip and deaths avoided a year, by mode."""
    points, walk_to, bike_to = distances(i), i["walk_up_to_miles"], i["bike_up_to_miles"]
    walk, bike, transit = between(points, 0, walk_to), between(points, walk_to, bike_to), between(points, bike_to, LONGEST)
    switched = (i["car_share_today"] - i["car_share_then"]) * i["trips_a_weekday"]
    trips = {"walk": switched * walk[0], "bike": switched * bike[0], "transit": switched * transit[0]}
    minutes = {"walk": walk[1] * KM_PER_MILE / i["walk_km_per_hour"] * 60,
               "bike": bike[1] * KM_PER_MILE / i["bike_km_per_hour"] * 60,
               "transit": i["transit_walk_minutes"]}
    weeks = i["weekdays_a_year"] / 52   # weekdays' worth of travel a week
    adults, older = i["people_25_64"], i["people_25_64"] + i["people_65_74"]
    died, died_older = i["deaths_25_64"], i["deaths_25_64"] + i["deaths_65_74"]

    def walking(mode):
        counted = trips[mode] * minutes[mode] * weeks * older / i["people"]
        return counted / i["walk_reference_minutes"] * (1 - i["walk_risk"]) * died_older / older

    counted = trips["bike"] * minutes["bike"] * i["ebike_effort"] * weeks * adults / i["people"]
    deaths = {"walk": walking("walk"), "transit": walking("transit"),
              "bike": counted / i["bike_reference_minutes"] * (1 - i["bike_risk"]) * died / adults}
    return {"trips": trips, "minutes": minutes, "deaths": deaths}


def results(i):
    ksi, other = crash_costs(i)
    driving, h = driving_costs(i), health(i)
    deaths = sum(h["deaths"].values())
    return {"ksi_collisions": ksi, "other_collisions": other, "driving": sum(driving.values()), "driving_by_cause": driving,
            "total": ksi + other + sum(driving.values()),
            "deaths_avoided": deaths, "health": deaths * i["death_value"], "health_detail": h}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--sources", action="store_true")
    a = ap.parse_args()
    if a.sources:
        for k, v in json.loads((HERE / "inputs.json").read_text(encoding="utf-8"))["inputs"].items():
            print("%s = %s: %s\n    %s, read %s\n    %s" % (k, v["value"], v["what"], v["source"], v["read"], v["url"]))
        return
    r = results(load())
    if a.json:
        print(json.dumps(r, indent=1))
        return
    m = lambda x: "$%s million" % format(round(x / 1e6), ",")  # noqa: E731
    print("A year, in 2024 dollars")
    print("  KSI collisions        ", m(r["ksi_collisions"]))
    print("  All other collisions  ", m(r["other_collisions"]))
    print("  Congestion, climate, air and noise ", m(r["driving"]), {k: m(v) for k, v in r["driving_by_cause"].items()})
    print("  Total                 ", m(r["total"]))
    print("If 40%% of trips were by car: %.0f fewer deaths, %s" % (r["deaths_avoided"], m(r["health"])))
    for k in ("walk", "bike", "transit"):
        h = r["health_detail"]
        print("  %-8s %9s new trips a weekday, %.0f active minutes each, %.0f fewer deaths"
              % (k, format(round(h["trips"][k]), ","), h["minutes"][k], h["deaths"][k]))


if __name__ == "__main__":
    main()
