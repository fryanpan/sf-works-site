#!/usr/bin/env python3
"""Checks walking across a stopped street (lib/comfort.py, FHWA Ped ISI with our conversion) against the CPBS 2024 Pedestrian LTS stop-sign rows: every SF stop crossing CPBS grades PLTS 3 or 4 should score below the citywide median stop crossing. Exits 1 and lists any that don't.

    python3 analysis/crash-profiles/stop-crossing-check.py

CPBS: Swift, Schneider and Nelson, Pedestrian Level of Traffic Stress, July 2024, Tables 8-10, the stop-sign rows
with no crossing treatment (https://rosap.ntl.bts.gov/view/dot/77204) [primary — read 2026-12-01 in
research/notes/street-safety-2026-11/2026-12-02-all-way-stop-walking-model.mdx in sf-works]. The crossed street's
AADT is its two-way peak hour over the residential traffic layer's K (0.0999). Every crossing is read as having no
treatment: curb extensions, refuge islands and accessible curb ramps aren't in the held data, so a treated crossing
would grade lower in CPBS than it does here. What it tests is order, not level: PLTS 3 and 4 need three or more
lanes, and the ISI falls with lanes, so it fails only if speed outweighs a lane somewhere (Fable review, 2026-12-01).
"""
import pathlib, sys  # noqa: E401
ROOT = next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())
sys.path.insert(0, str(ROOT / "lib"))
import calm  # noqa: E402
import comfort  # noqa: E402

K = 0.0999
PLTS = {"1-2": (1, 2, 2), "3": (2, 2, 3), "4+": (3, 3, 4)}   # by AADT band: < 2,500, 2,500-7,500, > 7,500


def plts(lanes, aadt):
    row = PLTS["1-2" if lanes <= 2 else "3" if lanes == 3 else "4+"]
    return row[0 if aadt < 2500 else 1 if aadt <= 7500 else 2]


net = comfort.load(simple=False)   # the per-crossing stop model this check tests
B, rows = net.B, []
for p in sorted(net.at):
    legs = [k for k in net.at[p] if B["a"][k] != B["b"][k]]
    for arm in calm.street_arms(legs, net.pairs):
        others = [k for k in legs if k not in arm]
        if not others:
            continue
        c = net.crossing("walk", others[0], p, tuple(arm))
        if c["control"] == "stop" and c["share"] is not None:
            _, v, _ = net.crossed_volume(tuple(arm))
            rows.append((c["share"], plts(c["lanes"], (v or 0) / K), p, B["name"][arm[0]], c["lanes"], c["s85"]))
shares = sorted(r[0] for r in rows)
med = (shares[(len(shares) - 1) // 2] + shares[len(shares) // 2]) / 2
by = {g: sum(1 for r in rows if r[1] == g) for g in (1, 2, 3, 4)}
bad = [r for r in rows if r[1] >= 3 and r[0] >= med]
print(f"{len(rows)} stop crossings at {len({r[2] for r in rows})} corners; median share {med:.3f}; PLTS {by}")
for g in (1, 2, 3, 4):
    s = sorted(r[0] for r in rows if r[1] == g)
    if s:
        print(f"  PLTS {g}: share {s[0]:.3f} to {s[-1]:.3f}, median {s[len(s) // 2]:.3f}")
for r in bad:
    print(f"  NOT BELOW MEDIAN: node {r[2]} across {r[3]}, PLTS {r[1]}, {r[4]} lanes, {r[5]} mph, share {r[0]:.3f}")
sys.exit(1 if bad else 0)
