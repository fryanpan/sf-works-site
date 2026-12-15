#!/usr/bin/env python3
"""The counts in Part 1's "What People Want vs. What The City Works On" chart (part-1/surveys.mdx): people in
collisions a day, hurt a day, severely injured a week and killed a month in San Francisco, from police reports for
2022 to 2024 plus the Budget and Legislative Analyst's estimate of cars damaged where nobody was hurt.

    python3 analysis/whitepaper-figures/surveys_focus.py            # read DataSF, write out/whitepaper-figures/surveys-focus.json
    python3 analysis/whitepaper-figures/surveys_focus.py --offline  # rework the figures from the counts the file records
    python3 analysis/whitepaper-figures/surveys_focus.py --json     # print the figures, write nothing

METHOD
  victims   DataSF nwes-mmgh (Traffic Crashes Resulting in Injury: Victims Involved), one row per person hurt or
            killed, counted by victim_degree_of_injury for collision_datetime 2022-01-01 to 2024-12-31 (1,096 days).
            Hurt is every degree (complaint of pain, other visible, severe, fatal), so the tiers nest: severe and
            killed are inside hurt, and hurt is inside collisions.
  cars      The Budget and Legislative Analyst's estimate of vehicles damaged in crashes where nobody was hurt,
            unreported crashes included: 113,428 over 2018 to 2022 (1,826 days), Exhibit 7, p. 12 of "Traffic Crash
            Costs", 23 April 2025 (BLA_URL). Typed from the report: it is a PDF table.
  people in collisions a day = hurt a day + cars damaged a day (a damaged car stands for at least its driver).
  labels    "About N people a <unit>", N rounded to one significant figure (72 -> 70, 10.2 -> 10, 5.2 -> 5).

The chart's shapes and wording are drawn by hand on the page; site/tests/whitepaper-figures-test.mjs checks that the
page's four counts are this script's labels.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse
import datetime as dt
import json
import math

from lib import stable

OUT = pathlib.Path(paths.ROOT) / "out/whitepaper-figures/surveys-focus.json"
FXF = "nwes-mmgh"
START, END = "2022-01-01", "2025-01-01"   # END exclusive
DEGREES = ("Complaint of Pain", "Other Visible Injury", "Severe Injury", "Fatal Injury")
BLA_URL = "https://sfbos.archive.sf.gov/sites/default/files/BLA.Traffic_Crash_Costs.042325.pdf"
BLA = {"pdo_vehicles": 113428, "start": "2018-01-01", "end": "2023-01-01", "where": "Exhibit 7, p. 12", "url": BLA_URL,
       "read": "2026-12-14"}


def days(a, b):
    return (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days


def about(x):
    """x rounded to one significant figure."""
    if x <= 0:
        return 0
    p = 10 ** math.floor(math.log10(x))
    return int(round(x / p) * p)


def read_counts():
    from lib import sfdata
    reads = []
    for deg in DEGREES:
        where = ("victim_degree_of_injury = '%s' AND collision_datetime >= '%sT00:00:00' AND collision_datetime < "
                 "'%sT00:00:00'" % (deg, START, END))
        n, r = sfdata.count(FXF, where=where)
        reads.append({"degree": deg, "rows": n, "where": where, "fetched_on": r.fetched_on.isoformat()})
    return reads


def figures(reads):
    by = {r["degree"]: r["rows"] for r in reads}
    if set(by) != set(DEGREES) or min(by.values()) <= 0:
        sys.exit("CHECK FAILED: expected a positive count for each of %s, got %s" % (DEGREES, by))
    nd = days(START, END)
    hurt = sum(by.values()) / nd
    cars = BLA["pdo_vehicles"] / days(BLA["start"], BLA["end"])
    f = {"days": nd, "hurt_per_day": round(hurt, 2), "cars_damaged_per_day": round(cars, 2),
         "collisions_per_day": round(hurt + cars, 2),
         "severe_per_week": round(by["Severe Injury"] * 7 / nd, 2),
         "killed_per_month": round(by["Fatal Injury"] / (nd / (365.25 / 12)), 2)}
    # A death or severe injury inside a range a reader can sanity-check: SF's police reports run 25 to 45 deaths a year.
    if not 1.5 <= f["killed_per_month"] <= 4.5 or not 5 <= f["hurt_per_day"] <= 20:
        sys.exit("CHECK FAILED: implausible rates %s" % f)
    labels = {"All collisions": "About %d people a day" % about(f["collisions_per_day"]),
              "Injured": "About %d people a day" % about(f["hurt_per_day"]),
              "Severely injured": "About %d people a week" % about(f["severe_per_week"]),
              "Killed": "About %d people a month" % about(f["killed_per_month"])}
    return {"figures": f, "labels": labels,
            "footnote": {"hurt_per_day": round(f["hurt_per_day"]), "cars_damaged_per_day": round(f["cars_damaged_per_day"])}}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--offline", action="store_true", help="rework the figures from the counts OUT records")
    ap.add_argument("--json", action="store_true", help="print the result and write nothing")
    a = ap.parse_args()
    reads = json.loads(OUT.read_text())["reads"] if a.offline else read_counts()
    doc = {"about": "Counts behind Part 1's surveys chart (part-1/surveys.mdx). Written by "
                    "analysis/whitepaper-figures/surveys_focus.py; its docstring has the method.",
           "source": "https://data.sfgov.org/d/%s" % FXF, "period": [START, END], "reads": reads, "bla": BLA}
    doc.update(figures(reads))
    if a.json:
        print(json.dumps(doc, indent=1, sort_keys=True))
        return
    if a.offline:
        old = json.loads(OUT.read_text())
        if {k: old.get(k) for k in doc} != doc:
            sys.exit("CHECK FAILED: %s doesn't match the figures its own counts give; rerun without --offline" % OUT)
        print("ok: %s matches its counts" % OUT.relative_to(paths.ROOT))
        return
    OUT.parent.mkdir(parents=True, exist_ok=True)
    stable.write_json(OUT, doc, indent=1, sort_keys=True)
    print("wrote %s: %s" % (OUT.relative_to(paths.ROOT), doc["labels"]))


if __name__ == "__main__":
    main()
