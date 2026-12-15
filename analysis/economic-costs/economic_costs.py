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

HEALTH. Not a cost paid: the deaths avoided if 40% of trips were by car instead of 53%. The trips that switch come from
all car trips to, from and within SF in proportion: 61.5% start and end inside SF (SFCTA, CMP 2025), and those switch at
every distance at the same rate. Following the short trips rule of Maizlish et al. 2013
(https://pmc.ncbi.nlm.nih.gov/articles/PMC3673232), the shortest are walked and the next longest biked. The transit
step is ours: the rest of the trips inside SF, and every switched trip that crosses the city line, take transit and walk
to and from it. WHO's HEAT turns the new minutes into a lower risk of dying. HEAT counts walking at ages 20 to 74 and
cycling at 20 to 64. State death counts don't split out 20 to 24, so ages here start at 25. The deaths at 25 to 64 leave
out accidental overdoses (OCME, 2024), since drivers who switch a trip are unlikely to come from that group, and so do
the 65 to 74 deaths, by an assumed share of OCME's 65 and up. New crash deaths among the new walkers and riders are
taken off, at SF's deaths a trip today (2022 to 2024 deaths over today's walk and bike trips), so a new trip carries the
same risk as a trip today. The walk to and from a new transit trip carries the walking risk for its minutes. Not
counted: fewer crash deaths from less driving, and safety in numbers, which both make the net larger; cleaner air; and
lost walking by transit riders. Crash deaths count every age, while HEAT's gains stop at 74. HEAT's minutes are spread
over SF's residents and priced at SF's death rates, though some new trips, mostly those crossing the city line, are
made by people who live elsewhere, so the deaths avoided are not all SF residents'. The trip total and car share are
2019 (Travel Decision Survey), the shares inside SF and today's walk and bike shares 2023 (BATS, in CMP 2025), and the
distance mix 2012.

THE HEALTH RANGE. Every input with a low and a high in inputs.json is drawn: HEAT's walking and cycling risks (its 95%
confidence intervals), how far people bike (2 to 5 miles), minutes walked on a transit trip (2.5 to 9.5), e-bike effort
(0.76 to 1), whether walkers aged 65 to 74 count, the share of car trips inside SF (43% to 61.5%), the overdose deaths
taken out at 25 to 64 (370 to 505) and 65 to 74 (0 to 106), and the crash deaths and trip shares that set the new
crash deaths. Each of 20,000 draws, from
a fixed seed, takes every input from a triangular spread between its low and high peaking at its central value, except
the walking ages, which count to 74 in 3 draws in 4 (our assumption, not HEAT's). The range is the 5th to 95th
percentile of the draws. The inputs are drawn independently of one another, so the range is narrower than one where
they move together (health_corners gives that; at its low corner the new crash deaths outweigh the deaths avoided, and
the net goes just below zero). Several inputs peak at the end of their range that gives more deaths
avoided, so the draws' median sits below the central value: print both.
"""
import argparse
import json
import pathlib
import random

HERE = pathlib.Path(__file__).resolve().parent
KM_PER_MILE = 1.609344
LONGEST = 8.0   # miles: no car trip inside SF is longer
# The inputs with a range, in the order each draw takes them. Changing the order changes the draws.
UNCERTAIN = ("walk_risk", "bike_risk", "bike_up_to_miles", "transit_walk_minutes", "ebike_effort", "walk_ages_to_74",
             "inside_sf_share", "overdoses_25_64", "overdoses_65_74", "walkers_killed", "riders_killed", "walk_share_now", "ride_share_now")
DRAWS, SEED = 20_000, 1


def load(path=HERE / "inputs.json"):
    """{name: value}"""
    return {k: v["value"] for k, v in json.loads(path.read_text(encoding="utf-8"))["inputs"].items()}


def ranges(path=HERE / "inputs.json"):
    """{name: the input's entry} for the inputs with a low and a high"""
    return {k: v for k, v in json.loads(path.read_text(encoding="utf-8"))["inputs"].items() if "low" in v}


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
    inside = switched * i["inside_sf_share"]   # the rest cross the city line and take transit
    trips = {"walk": inside * walk[0], "bike": inside * bike[0], "transit": inside * transit[0] + switched - inside}
    minutes = {"walk": walk[1] * KM_PER_MILE / i["walk_km_per_hour"] * 60,
               "bike": bike[1] * KM_PER_MILE / i["bike_km_per_hour"] * 60,
               "transit": i["transit_walk_minutes"]}
    weeks = i["weekdays_a_year"] / 52   # weekdays' worth of travel a week
    adults, died = i["people_25_64"], i["deaths_25_64"] - i["overdoses_25_64"]
    older, died_older = ((adults + i["people_65_74"], died + i["deaths_65_74"] - i["overdoses_65_74"])
                         if i["walk_ages_to_74"] else (adults, died))

    def walking(mode):
        counted = trips[mode] * minutes[mode] * weeks * older / i["people"]
        return counted / i["walk_reference_minutes"] * (1 - i["walk_risk"]) * died_older / older

    counted = trips["bike"] * minutes["bike"] * i["ebike_effort"] * weeks * adults / i["people"]
    deaths = {"walk": walking("walk"), "transit": walking("transit"),
              "bike": counted / i["bike_reference_minutes"] * (1 - i["bike_risk"]) * died / adults}
    crashes = new_crash_deaths(i, trips, minutes)
    return {"trips": trips, "minutes": minutes, "deaths": deaths, "new_crash_deaths": crashes,
            "net": sum(deaths.values()) - sum(crashes.values())}


def new_crash_deaths(i, trips, minutes):
    """{mode: crash deaths a year among the new trips}, at SF's deaths a trip today. Walking risk goes by the minute:
    today's pedestrian deaths are spread over today's walk trips and the walks to and from today's transit trips, and
    the walk to and from a new transit trip carries its share. A walk trip today is taken to last as long as a new one."""
    trips_a_year = i["trips_a_weekday"] * i["weekdays_a_year"] * i["crash_years"]
    transit_walk = minutes["transit"] / minutes["walk"]   # a transit trip's walking, in walk trips
    walk_trip = i["walkers_killed"] / ((i["walk_share_now"] + i["transit_share_now"] * transit_walk) * trips_a_year)
    bike_trip = i["riders_killed"] / (i["ride_share_now"] * trips_a_year)
    days = i["weekdays_a_year"]
    return {"walk": trips["walk"] * days * walk_trip,
            "transit": trips["transit"] * days * walk_trip * transit_walk,
            "bike": trips["bike"] * days * bike_trip}


def health_range(i, spans=None):
    """Deaths avoided and their dollars at the 5th, 50th and 95th percentile of DRAWS draws of the UNCERTAIN inputs."""
    spans = spans or ranges()
    rng = random.Random(SEED)
    out = []
    for _ in range(DRAWS):
        d = dict(i)
        for k in UNCERTAIN:
            v = spans[k]
            if "chance" in v:
                d[k] = v["high"] if rng.random() < v["chance"] else v["low"]
            else:
                d[k] = rng.triangular(v["low"], v["high"], i[k])
        out.append(health(d)["net"])
    out.sort()
    deaths = {"p%d" % p: out[int(p / 100 * DRAWS)] for p in (5, 50, 95)}
    return {"draws": DRAWS, "seed": SEED, "deaths": deaths, "dollars": {k: x * i["death_value"] for k, x in deaths.items()}}


def health_corners(i, spans=None):
    """(deaths avoided with every UNCERTAIN input at the end that gives fewer, at the end that gives more)"""
    spans = spans or ranges()
    deaths = lambda d: health(d)["net"]  # noqa: E731
    ends = {k: sorted((spans[k]["low"], spans[k]["high"]), key=lambda x: deaths(dict(i, **{k: x}))) for k in UNCERTAIN}
    return deaths(dict(i, **{k: e[0] for k, e in ends.items()})), deaths(dict(i, **{k: e[1] for k, e in ends.items()}))


def results(i):
    ksi, other = crash_costs(i)
    driving, h = driving_costs(i), health(i)
    deaths = h["net"]
    return {"ksi_collisions": ksi, "other_collisions": other, "driving": sum(driving.values()), "driving_by_cause": driving,
            "total": ksi + other + sum(driving.values()),
            "deaths_avoided": deaths, "health": deaths * i["death_value"], "health_detail": h,
            "health_range": health_range(i)}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--sources", action="store_true")
    a = ap.parse_args()
    if a.sources:
        for k, v in json.loads((HERE / "inputs.json").read_text(encoding="utf-8"))["inputs"].items():
            print("%s = %s: %s\n    %s, read %s\n    %s" % (k, v["value"], v["what"], v["source"], v["read"], v["url"]))
            if "low" in v:
                print("    range %s to %s: %s" % (v["low"], v["high"], v["range_source"]))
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
    g = r["health_range"]
    print("  Range, 5th to 95th percentile of %s draws: %.0f to %.0f fewer deaths (median %.0f), %s to %s"
          % (format(g["draws"], ","), g["deaths"]["p5"], g["deaths"]["p95"], g["deaths"]["p50"],
             m(g["dollars"]["p5"]), m(g["dollars"]["p95"])))
    h = r["health_detail"]
    for k in ("walk", "bike", "transit"):
        print("  %-8s %9s new trips a weekday, %.0f active minutes each, %.0f fewer deaths, %.1f new crash deaths"
              % (k, format(round(h["trips"][k]), ","), h["minutes"][k], h["deaths"][k], h["new_crash_deaths"][k]))


if __name__ == "__main__":
    main()
