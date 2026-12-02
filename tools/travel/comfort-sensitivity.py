#!/usr/bin/env python3
"""How far the comfort score's residents-comfortable figures move under four of its assumptions: walking and biking to a grocery store, an elementary school, a high school and work, recounted by tools/travel/residents-travel.py's own trip layer with one input changed at a time, in site/data/residents-travel-sensitivity.json.

    ~/.venvs/sf-works-geo/bin/python tools/travel/comfort-sensitivity.py              # every variant (citywide: run on a VM)
    ... comfort-sensitivity.py --only zebra   # one variant, to scratch/runs/comfort-sensitivity/zebra.json
    ... comfort-sensitivity.py --merge        # the variants' files into the output, with the checks
    ~/.venvs/sf-works-geo/bin/python tools/travel/comfort-sensitivity.py --check      # the checks on the file on disk

Every input is another step's output; this step fetches nothing. The trips, routes, detour cap and counting rule are
residents-travel.py's (trip_set(), Net, comfort_access()); only lib/comfort.py's or lib/signal_comfort.py's input
named below changes. The variants:

  central      the score as published (residents-travel.json's figures for these kinds).
  zebra        every uncontrolled crossing scored as a marked crosswalk (Jensen 2012 Figure 2's "zebra" term), where
               the score assumes unmarked (comfort.DEFAULTS crosswalk "roadway"), since the held data has no marking.
               Walking only moves; the bike block shifts are unchanged because crosswalks don't enter them.
  anchor_low   signal_comfort.fit_band()'s "anchor_low": the HCM score that maps to CPBS's baseline share taken at
               the lowest of CPBS's PLTS 2 signal cells, and bike_fit_band()'s "anchor_low" for riding through and for
               the bike left-turn share (lib/bike_turns.py uses the bicycle anchor).
  anchor_high  the same at the highest PLTS 2 cell.
  no_seniors   no older-walker term at signals (signal_comfort.SENIOR_SHARE 0), the share before the cut.
  res_peak     a crossed street with no traffic figure takes the traffic layer's residents-only peak (its housing
               units times the residential trip rate) where it has one, instead of its class's median per lane
               (comfort.ComfortNetwork.crossed_volume()).

Each figure is [residents (commuters for work) with a short trip, expected comfortable]. Checks: comfortable never
exceeds short, short is the same in every variant (only comfort changes), and central matches residents-travel.json
when that file was built from the same code. Idempotent: no run date is written.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import argparse  # noqa: E402
import json  # noqa: E402
import os  # noqa: E402

from lib.stable import write_json  # noqa: E402

ROOT = paths.ROOT
OUT_REL = "site/data/residents-travel-sensitivity.json"
PARTS = os.path.join(ROOT, "scratch", "runs", "comfort-sensitivity")
KINDS = ("grocery", "elementary", "high", "work")
VARIANTS = ("central", "zebra", "anchor_low", "anchor_high", "no_seniors", "res_peak")
DESC = {
    "central": "As published",
    "zebra": "Every uncontrolled crossing a marked crosswalk (default: unmarked)",
    "anchor_low": "Signal score-to-share anchor at the low end (fit_band anchor_low)",
    "anchor_high": "Signal score-to-share anchor at the high end (fit_band anchor_high)",
    "no_seniors": "No older-walker term at signals",
    "res_peak": "Crossed streets with no traffic figure at the residential estimate, not the class median",
}


def run(variant):
    """{mode: {kind: [short, comfortable]}} for one variant."""
    sys.path.insert(0, os.path.join(ROOT, "lib"))
    import comfort
    import signal_comfort as SIGNAL
    RT = paths.load("residents-travel.py", "residents_travel")
    kw = {}
    if variant == "zebra":
        kw = dict(defaults={"crosswalk": "zebra"}, shifts=comfort.BIKE_TYPE_SHIFT)
    elif variant in ("anchor_low", "anchor_high"):
        f = SIGNAL.fit_band()[variant]
        SIGNAL.SHARE_A, SIGNAL.SHARE_B = f["A"], f["B"]
        bf = SIGNAL.bike_fit_band()[variant]
        SIGNAL.BIKE_FIT.update(A=bf["A"], B=bf["B"])
    elif variant == "no_seniors":
        SIGNAL.SENIOR_SHARE = 0.0
    elif variant == "res_peak":
        kw = dict(nofig_vol="res_peak")
    cnet = comfort.load(simple=False, **kw)   # the per-crossing models whose inputs this varies
    S = RT.read(RT.STREETS)
    T = RT.trip_set(S)
    C = RT.read(RT.COMMUTES)
    commute = (C["home"], C["work"], C["pairs"])
    out = {}
    for mode, fpm in (("walk", RT.WALK_FPM), ("bike", RT.RIDE_FPM)):
        places = {k: v[mode] for k, v in T["places"].items() if k in KINDS}
        r = RT.comfort_access(S, cnet, T["homes"][mode][0], T["homes"][mode][1], T["pop"], places, commute, mode,
                              RT.SHORT_MIN * fpm)
        out[mode] = {k: [round(x) for x in r[k]] for k in KINDS}
        print(variant, mode, out[mode], file=sys.stderr)
    return out


def checks(d):
    bad = []
    v = d["variants"]
    if set(v) != set(VARIANTS):
        bad.append("variants %s" % sorted(v))
        return bad
    for name, x in v.items():
        for mode in ("walk", "bike"):
            for k in KINDS:
                short, comf = x[mode][k]
                if not 0 < comf <= short:
                    bad.append("%s %s %s: not 0 < %s <= %s" % (name, mode, k, comf, short))
                if short != v["central"][mode][k][0]:
                    bad.append("%s %s %s: short %s, central's %s" % (name, mode, k, short, v["central"][mode][k][0]))
    rt = os.path.join(ROOT, "site", "data", "residents-travel.json")
    if os.path.exists(rt):
        pub = json.load(open(rt, encoding="utf-8"))["comfort"]
        for mode in ("walk", "bike"):
            for k in KINDS:
                if pub[mode][k] != v["central"][mode][k]:
                    bad.append("central %s %s %s != residents-travel.json %s" % (mode, k, v["central"][mode][k], pub[mode][k]))
    return bad


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--only", choices=VARIANTS, help="run one variant into PARTS (so variants can run in parallel)")
    ap.add_argument("--merge", action="store_true", help="merge PARTS' variants into the output")
    a = ap.parse_args()
    path = os.path.join(ROOT, OUT_REL)
    if a.only:
        os.makedirs(PARTS, exist_ok=True)
        with open(os.path.join(PARTS, a.only + ".json"), "w", encoding="utf-8") as f:
            json.dump(run(a.only), f)
        return
    if a.merge:
        d = {"variants": {n: json.load(open(os.path.join(PARTS, n + ".json"), encoding="utf-8")) for n in VARIANTS}}
    elif a.check:
        d = json.load(open(path, encoding="utf-8"))
    else:
        d = {"variants": {name: run(name) for name in VARIANTS}}
    d["about"] = __doc__.split("\n")[0]
    d["describe"] = DESC
    d["kinds"] = list(KINDS)
    bad = checks(d)
    for b in bad:
        print("CHECK FAILED:", b, file=sys.stderr)
    if bad:
        sys.exit(1)
    if not a.check:
        write_json(path, d, indent=1, sort_keys=True)
        print("wrote", OUT_REL)


if __name__ == "__main__":
    main()
