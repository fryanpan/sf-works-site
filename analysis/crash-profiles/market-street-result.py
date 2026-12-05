#!/usr/bin/env python3
"""SF's own result for taking through traffic off a downtown main street: police-reported injury crashes on car-free Market Street (10th Street to Steuart, private cars banned from 2020-01-29) against the main-street blocks of core downtown less the streets that took Market's diverted cars, 2018-2019 before and 2021-2024 after, as a ratio of ratios with a crash-clustered 95% range.

    python3 analysis/crash-profiles/market-street-result.py    # writes out/crash-augment/profiles/market-street-result.json
    python3 analysis/crash-profiles/tests/test_market_street_result.py

It sizes the local-access-main-streets fix in fixes/reach.json. Counting rule: a crash is on a street when one of its
street_block_cnns is a block of that street, the rule fix-reach.py's local_main class uses, so the effect and the reach
count the same crashes. Market's car-free part is the Market Street blocks east of the median longitude of the
crashes police code at Market and 10th. A Market crash with no longitude can't be placed, so it is left out and
counted in the output (dropped).

The comparison is every crash on a major, arterial or collector block (Street Roles streets.json cls 2, 3 or 4) that
DataSF puts in one of the core downtown analysis neighborhoods (CORE), less every crash on a block of the streets in
DIVERTED: the parallel streets and the forced-turn street that took the private cars Market turned away. A crash on
those streets measures the ban's side effect, not the trend Market would have followed without it, so counting it
would move Market's result by the diversion. The output also carries the wider comparison (every main-street block
police put in supervisor district 3 or 6, the diverted streets included) as a sensitivity row.

The range: a crash count is taken as Poisson, but people hurt come in crashes, one crash hurting one to nineteen people,
so a people-hurt total is compound Poisson, with variance the sum over its crashes of the squared people per crash
(the quasi-Poisson variance, each cell with its own dispersion). The log ratio of ratios adds the four cells' log
variances, sum(h^2)/sum(h)^2, which for a count of crashes (h = 1) is the usual 1/n. A seeded Poisson-weight bootstrap
over crashes (BOOT_REPS draws, each crash drawn Poisson(1) times) is written beside it as a check. The mid is the
centre estimate; low and high are the 95% range's ends.

2020 is left out as the change year and its first pandemic months; 2025 is left out because ride-hail and robotaxis
were let back on Market that year. A sensitivity row (no_2021) also leaves out 2021, the second pandemic year, so the
after years are 2022 to 2024; it is the check that the result isn't coloured by the pandemic. What it does not separate: Market's 2020 change also added loading zones and kept
Muni, taxis and commercial vehicles, and downtown's pandemic emptying hit Market's offices and the comparison's at
about the same time, which the comparison is there to absorb. Year-to-year swings beyond Poisson are not in the range.
One-off analysis on the held crash tables (pipeline/crash-augment); no page reads it on a schedule.

Standard library only. A second run writes the same bytes."""
import csv
import json
import math
import os
import random
import statistics
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
CRASHES = os.path.join(ROOT, "out", "crash-augment", "tables", "crashes.csv")
STREETS = os.path.join(ROOT, "site", "data", "street-roles", "streets.json")
OUT = os.path.join(ROOT, "out", "crash-augment", "profiles", "market-street-result.json")
BEFORE, AFTER = (2018, 2019), (2021, 2022, 2023, 2024)
AFTER_NO_2021 = (2022, 2023, 2024)
MAIN_CLASSES = (2, 3, 4)
# DataSF's analysis neighborhoods (crashes.csv analysis_neighborhood) that hold downtown's offices and shops and
# border the car-free span: the core whose pandemic emptying Market shared.
CORE = ("Chinatown", "Financial District/South Beach", "Nob Hill", "South of Market", "Tenderloin")
# The streets the ban sent Market's private cars onto, left out of the comparison, with why.
DIVERTED = {
    "MISSION ST": "the parallel street one block south: SFMTA expected about 100 cars an hour to shift to it (Update: "
                  "Car-Free Market Street and FAQ, 2020-01-23), and SFCTA measured its morning southbound speeds 4% "
                  "slower after the change (Better Market Street memo, 2020-07-24, p. 2)",
    "HOWARD ST": "the next parallel street south: the same SFCTA memo found car speeds on the other adjacent streets "
                 "1% slower on average without naming them, and this is one of the two nearest [inference]",
    "FOLSOM ST": "the third parallel street south, the other of the two nearest unnamed adjacent streets [inference]",
    "10TH ST": "where eastbound private cars must turn off Market at the car-free span's west end [inference]",
}
COMPARISON_DISTRICTS = ("3", "6")   # the sensitivity row: police's supervisor district
BOOT_REPS, BOOT_SEED = 2000, 20200129
Z = 1.959964


def log_var(hs):
    """The variance of log(sum(hs)) for a compound Poisson total of crashes each hurting h people: sum(h^2)/sum(h)^2."""
    tot = sum(hs)
    return sum(h * h for h in hs) / (tot * tot)


def ratio(a, b, c, d):
    """(sum a / sum b) / (sum c / sum d) over four lists of per-crash values (people hurt, or 1 per crash), with the
    crash-clustered 95% range: low and high are the range's ends and mid is the centre estimate."""
    if min(sum(a), sum(b), sum(c), sum(d)) <= 0:
        return None
    rr = (sum(a) / sum(b)) / (sum(c) / sum(d))
    se = math.sqrt(log_var(a) + log_var(b) + log_var(c) + log_var(d))
    return {"mid": round(rr, 3), "low": round(rr * math.exp(-Z * se), 3), "high": round(rr * math.exp(Z * se), 3)}


def poisson(rng, lam):
    """One Poisson(lam) draw: Knuth's product of uniforms below 10, Hormann's PTRS transformed rejection from 10."""
    if lam < 10:
        k, p, t = 0, rng.random(), math.exp(-lam)
        while p > t:
            k += 1
            p *= rng.random()
        return k
    slam, loglam = math.sqrt(lam), math.log(lam)
    b = 0.931 + 2.53 * slam
    a = -0.059 + 0.02483 * b
    invalpha = 1.1239 + 1.1328 / (b - 3.4)
    vr = 0.9277 - 3.6224 / (b - 2)
    while True:
        u = rng.random() - 0.5
        v = rng.random()
        us = 0.5 - abs(u)
        k = math.floor((2 * a / us + b) * u + lam + 0.43)
        if us >= 0.07 and v <= vr:
            return k
        if k < 0 or (us < 0.013 and v > us):
            continue
        if math.log(v) + math.log(invalpha) - math.log(a / (us * us) + b) <= -lam + k * loglam - math.lgamma(k + 1):
            return k


def bootstrap(a, b, c, d, reps=BOOT_REPS, seed=BOOT_SEED):
    """The same ratio's 2.5th and 97.5th percentiles over reps Poisson-weight bootstrap draws: each crash is drawn
    Poisson(1) times, so a cell's crashes hurting h people are drawn Poisson(their count) times in all."""
    rng = random.Random(seed)
    cells = []
    for hs in (a, b, c, d):
        by = {}
        for h in hs:
            by[h] = by.get(h, 0) + 1
        cells.append(sorted(by.items()))
    out = []
    for _ in range(reps):
        t = [sum(h * poisson(rng, n) for h, n in cell) for cell in cells]
        if min(t) > 0:
            out.append((t[0] / t[1]) / (t[2] / t[3]))
    out.sort()
    return {"low": round(out[int(0.025 * len(out))], 3), "high": round(out[int(0.975 * len(out)) - 1], 3),
            "draws": len(out)}


def measures(cells, boot=True, after_years=AFTER):
    """{crashes, hurt, ksi: per-year totals and the ratio of ratios} from cells {(group, period): [(hurt, ksi), ...]}."""
    out = {}
    for m in ("crashes", "hurt", "ksi"):
        def vals(g, p):
            rows = cells[(g, p)]
            if m == "crashes":
                return [1] * len(rows)
            if m == "hurt":
                return [h for h, _ in rows if h > 0]
            return [1 for _, k in rows if k]
        a, b = vals("market", "after"), vals("market", "before")
        c, d = vals("comparison", "after"), vals("comparison", "before")
        n_after = len(after_years)
        r = {"market_a_year": {"before": round(sum(b) / len(BEFORE), 1), "after": round(sum(a) / n_after, 1)},
             "comparison_a_year": {"before": round(sum(d) / len(BEFORE), 1), "after": round(sum(c) / n_after, 1)},
             # the two spans differ in length, and the lengths cancel in the ratio of ratios, so the totals go in as they are
             "ratio_of_ratios": ratio(a, b, c, d)}
        if boot and r["ratio_of_ratios"]:
            r["bootstrap_check"] = bootstrap(a, b, c, d)
        out[m] = r
    return out


def main():
    csv.field_size_limit(sys.maxsize)
    B = json.load(open(STREETS, encoding="utf-8"))["blocks"]
    names = B["name"]
    market = {B["cnn"][i] for i in range(len(B["cnn"])) if names[i] == "MARKET ST"}
    main_ = {B["cnn"][i] for i in range(len(B["cnn"])) if B["cls"][i] in MAIN_CLASSES}
    diverted = {B["cnn"][i] for i in range(len(B["cnn"])) if names[i] in DIVERTED}
    missing = sorted(set(DIVERTED) - set(names))
    if missing:
        raise SystemExit("market-street-result.py: no streets.json blocks named %s" % ", ".join(missing))
    rows = list(csv.DictReader(open(CRASHES, encoding="utf-8")))
    absent = sorted(set(CORE) - {r["analysis_neighborhood"] for r in rows})
    if absent:
        raise SystemExit("market-street-result.py: no crashes in analysis neighborhoods %s" % ", ".join(absent))
    tenth = []
    for r in rows:
        rd = (r["primary_rd"] + "|" + r["secondary_rd"]).upper()
        if "MARKET" in rd and "10TH" in rd and r["intersection"].startswith("Intersection"):
            try:
                tenth.append(float(r["tb_longitude"]))
            except ValueError:
                pass
    if len(tenth) < 10:
        raise SystemExit("market-street-result.py: only %d crashes at Market and 10th to place the car-free end" % len(tenth))
    lon10 = statistics.median(tenth)
    core = {(g, p): [] for g in ("market", "comparison") for p in ("before", "after")}
    no21 = {(g, p): [] for g in ("market", "comparison") for p in ("before", "after")}
    wide = {(g, p): [] for g in ("market", "comparison") for p in ("before", "after")}
    dropped = {"market_no_longitude": 0, "market_west_of_10th": 0, "comparison_on_diverted_streets": 0}
    for r in rows:
        try:
            y = int(r["accident_year"])
        except ValueError:
            continue
        per = "before" if y in BEFORE else "after" if y in AFTER else None
        if not per:
            continue
        blocks = {b for b in (r.get("street_block_cnns") or "").split(";") if b}
        val = (int(float(r.get("number_injured") or 0)) + int(float(r.get("number_killed") or 0)),
               r.get("collision_severity") in ("Fatal", "Injury (Severe)"))
        if blocks & market:
            try:
                lon = float(r["tb_longitude"])
            except ValueError:
                dropped["market_no_longitude"] += 1
                continue
            if lon <= lon10:
                dropped["market_west_of_10th"] += 1
                continue
            core[("market", per)].append(val)
            wide[("market", per)].append(val)
            if y not in AFTER or y in AFTER_NO_2021:
                no21[("market", per)].append(val)
            continue
        if not blocks & main_:
            continue
        if str(r.get("supervisor_district") or "").split(".")[0] in COMPARISON_DISTRICTS:
            wide[("comparison", per)].append(val)
        if r.get("analysis_neighborhood") in CORE:
            if blocks & diverted:
                dropped["comparison_on_diverted_streets"] += 1
            else:
                core[("comparison", per)].append(val)
                if y not in AFTER or y in AFTER_NO_2021:
                    no21[("comparison", per)].append(val)
    print("left out:", dropped)
    out = {"about": __doc__.split("\n")[0], "before_years": list(BEFORE), "after_years": list(AFTER),
           "market_east_of_longitude": round(lon10, 6), "crashes_at_market_and_10th": len(tenth), "dropped": dropped,
           "range": "crash-clustered (compound Poisson) 95% range; mid is the centre estimate",
           "comparison": {"analysis_neighborhoods": list(CORE), "street_classes": list(MAIN_CLASSES),
                          "excluded_streets": DIVERTED},
           "measures": measures(core)}
    hurt = out["measures"]["hurt"]["ratio_of_ratios"]
    # the fix effect as % change in people hurt: low is the range's weak end, mid the centre, high the strong end
    out["people_hurt_change_pct"] = {"low": round(100 * (hurt["high"] - 1), 1), "mid": round(100 * (hurt["mid"] - 1), 1),
                                     "high": round(100 * (hurt["low"] - 1), 1),
                                     "unit": "% change in people hurt (all injuries), every road user"}
    out["sensitivity"] = {"comparison": "every main-street block police put in supervisor district 3 or 6, the "
                                        "diverted streets included", "measures": measures(wide, boot=False)}
    out["no_2021"] = {"after_years": list(AFTER_NO_2021),
                      "measures": measures(no21, boot=False, after_years=AFTER_NO_2021)}
    for m, v in out["measures"].items():
        print(m, v)
    for m, v in out["no_2021"]["measures"].items():
        print("no 2021", m, v["ratio_of_ratios"])
    print("people hurt, % change:", out["people_hurt_change_pct"])
    for m, v in out["sensitivity"]["measures"].items():
        print("sensitivity", m, v["ratio_of_ratios"])
    new = json.dumps(out, indent=1, sort_keys=True) + "\n"
    if not os.path.exists(OUT) or open(OUT, encoding="utf-8").read() != new:
        open(OUT, "w", encoding="utf-8").write(new)
    print("wrote", os.path.relpath(OUT, ROOT))


if __name__ == "__main__":
    main()
