#!/usr/bin/env python3
"""SF's own result for taking through traffic off a downtown main street: police-reported injury crashes on car-free Market Street (10th Street to Steuart, private cars banned from 2020-01-29) against the other main-street blocks of Districts 3 and 6, 2018-2019 before and 2021-2024 after, as a ratio of ratios with a Poisson 95% range.

    python3 analysis/crash-profiles/market-street-result.py    # writes out/crash-augment/profiles/market-street-result.json

It sizes the local-access-main-streets fix in fixes/reach.json. Counting rule: a crash is on a street when one of its
street_block_cnns is a block of that street, the rule fix-reach.py's local_main class uses, so the effect and the reach
count the same crashes. Market's car-free part is the Market Street blocks east of the median longitude of the
crashes police code at Market and 10th. The comparison is every crash on another major, arterial or collector block
(Street Roles streets.json cls 2, 3 or 4) that police put in supervisor district 3 or 6. 2020 is left out as the change
year and its first pandemic months; 2025 is left out because ride-hail and robotaxis were let back on Market that year.

What it does not separate: Market's 2020 change also added loading zones and kept Muni, taxis and commercial vehicles,
and downtown's pandemic emptying hit Market's offices and the comparison's at about the same time, which the
comparison is there to absorb. One-off analysis on the held crash tables; no page reads it on a schedule.

Standard library only. A second run writes the same bytes."""
import csv
import json
import math
import os
import statistics
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
CRASHES = os.path.join(ROOT, "out", "crash-augment", "tables", "crashes.csv")
STREETS = os.path.join(ROOT, "site", "data", "street-roles", "streets.json")
OUT = os.path.join(ROOT, "out", "crash-augment", "profiles", "market-street-result.json")
BEFORE, AFTER = (2018, 2019), (2021, 2022, 2023, 2024)
COMPARISON_DISTRICTS = ("3", "6")


def ratio(a, b, c, d):
    """(a/b)/(c/d) with its 95% range from the four counts' Poisson log variance."""
    if min(a, b, c, d) <= 0:
        return None
    rr = (a / b) / (c / d)
    se = math.sqrt(1 / a + 1 / b + 1 / c + 1 / d)
    return {"ratio": round(rr, 3), "low": round(rr * math.exp(-1.96 * se), 3), "high": round(rr * math.exp(1.96 * se), 3)}


def main():
    csv.field_size_limit(sys.maxsize)
    B = json.load(open(STREETS, encoding="utf-8"))["blocks"]
    market = {B["cnn"][i] for i in range(len(B["cnn"])) if B["name"][i] == "MARKET ST"}
    main_ = {B["cnn"][i] for i in range(len(B["cnn"])) if B["cls"][i] in (2, 3, 4)}
    rows = list(csv.DictReader(open(CRASHES, encoding="utf-8")))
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
    n = {(g, p, m): 0 for g in ("market", "comparison") for p in ("before", "after") for m in ("crashes", "hurt", "ksi")}
    for r in rows:
        try:
            y = int(r["accident_year"])
        except ValueError:
            continue
        per = "before" if y in BEFORE else "after" if y in AFTER else None
        if not per:
            continue
        blocks = {b for b in (r.get("street_block_cnns") or "").split(";") if b}
        try:
            lon = float(r["tb_longitude"])
        except ValueError:
            lon = None
        if blocks & market:
            if lon is None or lon <= lon10:
                continue
            g = "market"
        elif blocks & main_ and str(r.get("supervisor_district") or "").split(".")[0] in COMPARISON_DISTRICTS:
            g = "comparison"
        else:
            continue
        n[(g, per, "crashes")] += 1
        n[(g, per, "hurt")] += int(float(r.get("number_injured") or 0)) + int(float(r.get("number_killed") or 0))
        n[(g, per, "ksi")] += r.get("collision_severity") in ("Fatal", "Injury (Severe)")
    out = {"about": __doc__.split("\n")[0], "before_years": list(BEFORE), "after_years": list(AFTER),
           "market_east_of_longitude": round(lon10, 6), "crashes_at_market_and_10th": len(tenth), "measures": {}}
    for m in ("crashes", "hurt", "ksi"):
        a, b = n[("market", "after", m)], n[("market", "before", m)]
        c, d = n[("comparison", "after", m)], n[("comparison", "before", m)]
        out["measures"][m] = {
            "market_a_year": {"before": round(b / len(BEFORE), 1), "after": round(a / len(AFTER), 1)},
            "comparison_a_year": {"before": round(d / len(BEFORE), 1), "after": round(c / len(AFTER), 1)},
            # the two spans differ in length, and the lengths cancel in the ratio of ratios, so the counts go in as they are
            "ratio_of_ratios": ratio(a, b, c, d)}
    for m, v in out["measures"].items():
        print(m, v)
    new = json.dumps(out, indent=1, sort_keys=True) + "\n"
    if not os.path.exists(OUT) or open(OUT, encoding="utf-8").read() != new:
        open(OUT, "w", encoding="utf-8").write(new)
    print("wrote", os.path.relpath(OUT, ROOT))


if __name__ == "__main__":
    main()
