#!/usr/bin/env python3
"""Puts area-scenario-lines.py's runs into the lever library: each line's minutes at each level of buses, in place of the library's
own frequency runs. Light; runs where the pieces are.

    python area-scenario-lines-merge.py PIECES LIBRARY OUT --set A|B [--in-breaks] [--lines 12,14R] [--starts s0,s1]

A trip's minutes at a level are today's plus the average, over the starts, of the level's minutes less today's at the same start; a
trip over 90 minutes counts as 90. Set A's starts are s0, s2, s4 and s6. --set B takes the other four at the levels and lines that ran on
them, and set A's elsewhere, and marks those lines "two_sets". A line with no runs of its own (rail and the cable cars) keeps the library's
levels, named in its "freq_levels". --in-breaks takes the versions with trips in a line's timetable break, where it has one. --lines
leaves the other lines out of OUT, for a look partway.

Checks (a failure stops it): an area's trips and today's minutes are the library's, every line and level it needs is there, and
no more than area-scenario-library.py's share of results are slower."""
import argparse
import json
import pathlib
import sys

ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT))
from lib.stable import write_json  # noqa: E402

LEVELS, OVER, SLOWER_TOL = (1.25, 1.5, 2, 3), 90, 1.5   # area-scenario-library.py's longest trip and its limit on slower ones


def main():
    import numpy as np
    ap = argparse.ArgumentParser()
    ap.add_argument("pieces", type=pathlib.Path)
    ap.add_argument("library", type=pathlib.Path)
    ap.add_argument("out", type=pathlib.Path)
    ap.add_argument("--set", default="A", choices=["A", "B"])
    ap.add_argument("--starts", default="")
    ap.add_argument("--in-breaks", action="store_true")
    ap.add_argument("--lines", default="")
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)
    S, only, n = a.starts.split(",") if a.starts else ["s0", "s2", "s4", "s6"], set(a.lines.split(",")) - {""}, 0
    for p in sorted(a.library.glob("*.json")):
        about = a.pieces / p.name
        if p.name.endswith(".timing.json") or (only and not about.exists()):
            continue
        L, K = json.loads(p.read_text()), json.loads(about.read_text())
        part = {"w": "work", "h": "high"}
        split = [k.split("|", 1) for k in K["keys"]]
        base = [L["base"][part[t]][k] for t, k in split]
        if [-1 if m is None else m for m in base] != K["today"] or len(split) != sum(len(x) for x in L["base"].values()):
            sys.exit("CHECK FAILED: %s: the runs' trips or today's minutes aren't the library's" % p.stem)
        r0 = np.array([OVER if m is None else m for m in base], dtype=float)
        own = {r for r, x in L["lines"].items() if (a.pieces / (x["name"] + ".line.json")).exists() and (not only or x["name"] in only)}
        V = {v: x for v, x in L["variants"].items() if ":f" not in v or ("+" not in v and v.split(":")[0] not in own)}   # its combinations with more buses go too
        for r, about_line in L["lines"].items():
            name = about_line["name"]
            if r not in own:
                about_line["freq_levels"] = L["params"]["freq_levels"]
                continue
            Z, H = np.load(a.pieces / p.stem / (name + ".npz")), json.loads((a.pieces / (name + ".line.json")).read_text())

            def minutes(version):
                m = Z[H[version]].astype(float)
                return np.where(m < 0, OVER, m)
            about_line["two_sets"] = "s1|1.25" in H and H["s1|1.25"] in Z
            for k in LEVELS:
                T = ["s1", "s3", "s5", "s7"] if a.set == "B" and k < 2 and about_line["two_sets"] else S
                x = "x" if a.in_breaks and "%s|x%g" % (S[0], k) in H else ""
                d = np.mean([minutes("%s|%s%g" % (s, x, k)) - minutes(s + "|1") for s in T], axis=0)
                out = {"high": {}, "work": {}}
                for i in np.flatnonzero(np.abs(d) >= 0.1):
                    out[part[split[i][0]]][split[i][1]] = round(min(OVER, float(r0[i] + d[i])), 1)
                V["%s:f%g" % (r, k)] = out
        if only:
            L["lines"] = {r: x for r, x in L["lines"].items() if x["name"] in only}
        L["variants"] = V
        L["params"]["freq_levels"] = list(LEVELS)
        L["params"]["freq_starts"], L["params"]["freq_set"] = len(S), a.set
        now, slow = {(t, k): r for (t, k), r in zip(split, r0)}, 0
        for v, x in V.items():
            if not v.endswith(":st"):
                slow += sum((OVER if m is None else m) - now[(t, k)] > SLOWER_TOL for t, q in part.items() for k, m in x[q].items())
        L["params"]["slower_pairs"] = int(slow)
        if not only and slow > (0.02 if L["area"] == "Treasure Island" else 0.01) * len(split) * len(V):
            sys.exit("CHECK FAILED: %s: %d results slower under a lever that adds service or speed" % (p.stem, slow))
        write_json(str(a.out / p.name), L, separators=(",", ":"), sort_keys=True)
        n += 1
    print("MERGED %d areas" % n)


if __name__ == "__main__":
    main()
