#!/usr/bin/env python3
"""Write every fix's crash-by-crash factors in a compact form the fix explorer can stack in the browser, so a reader can build their own stack of fixes and see its people hurt and KSI people avoided counted the same way fix-map.py counts a stack.

    python3 analysis/crash-profiles/fix-cells.py    # writes out/crash-augment/profiles/fix-cells.json

Run after fix-map.py (it reads fix-map.json through fix-groups.py's crash_factors(), which recounts every fix crash by
crash and stops unless each fix's total equals fix-map.json's). Standard library only. A second run on the same inputs
writes the same bytes.

CELLS
  Two crashes that every fix treats alike (the same KSI and other-hurt factor from every fix, at low, mid and high) and
  that sit in the same supervisor district and the same analysis neighborhood are one cell: a stack keeps the same share
  of each one's people, so summing their people hurt and KSI people first loses nothing. A cell holds [people hurt,
  KSI people, district index, neighborhood index], over all the years (the explorer divides by the years). The
  district index is into `districts`, the neighborhood index into `nhoods` (the crash table's analysis_neighborhood,
  DataSF's 41 analysis neighborhoods); -1 is none stated.

FIXES
  Each fix's cut on a cell is six numbers, [KSI, other people hurt] at low, mid and high, where a cut is 1 less the
  factor, kept to SIG significant figures. A fix has few distinct cuts (one per kind of crash its terms reach), so
  fixes[id] = {"v": [the distinct six-number cuts], "w": characters per code (1 or 2), "k": a string of codes, each
  an index into v in base 62 (0-9, a-z, A-Z), "c": the cells the codes are for, as gaps from the cell before (the
  first from -1), "add": [[people hurt, KSI] a year on its new transit trips, on no crash] at low, mid, high}. A fix
  that reaches a quarter or more of the cells has no "c": its codes cover every cell in order, with code 0 standing
  for no cut and v's first entry all zeros. A cell a sparse fix does not list keeps all its people.

STACKING (what the explorer does with it)
  One fix of each kind counts on each cell (one_per_kind.py). For each cell and each group of fixes that change the
  same thing (fix-map.json's counting.change_groups), pick the stack's fix that spares the most people hurt there at
  mid: KSI x its KSI cut + others x its other cut; ties to the smaller such figure at low, then the id. The cell keeps
  the product over the groups of 1 less the pick's cuts, at low, mid and high. At low, every other fix of the stack
  with a cut below zero there multiplies its rise in too. A step's people avoided are what the stack's cells keep
  before its fix less what they keep after, summed and divided by the years, less the fix's `add` when the count is
  citywide. replay() is this rule written out on its own, and the checks hold it to the other two scripts' counts.

CHECKS (the run stops on a failure; nothing is written)
  - every fix-map.json stack replayed from the cells, at mid, matches its marginal people hurt and KSI at every step,
    within TOL;
  - every explorer stack order in fix-groups.json (orders) replayed citywide and in each district matches its step
    figures and its cumulative low and high, within TOL;
  - the cells add to fix-map.json's people hurt and KSI totals.
"""

import csv
import importlib.util
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
PROFILES = os.path.join(ROOT, "out", "crash-augment", "profiles")
OUT = os.path.join(PROFILES, "fix-cells.json")
Q = ("low", "mid", "high")
SIG = 4  # significant figures kept of each cut (1 - factor); a stack's figures then move by well under 1%
TOL = (0.05, 0.005, 0.005)  # a replayed step may differ from the checked figure by the larger of this (people hurt, KSI)
#                              or this share of it; the explorer shows two significant figures


def module(name, file):
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, file))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


B62 = "0123456789abcdefghijklmnopqrstuvwxyz" "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
DENSE = 0.25  # a fix reaching this share of the cells or more is written for every cell


def encode(m, n_cells):
    """One fix's [(cell, six cuts)] as the compact form described under FIXES (without add)."""
    dense = len(m) >= DENSE * n_cells
    zero = (0,) * 6
    vals = sorted({p for _, p in m} - {zero})
    if dense:
        vals.insert(0, zero)
    at = {v: i for i, v in enumerate(vals)}
    w = 1 if len(vals) <= 62 else 2
    if len(vals) > 62 * 62:
        raise SystemExit("fix-cells: a fix has more than 3,844 distinct cuts")
    code = (lambda i: B62[i]) if w == 1 else (lambda i: B62[i // 62] + B62[i % 62])
    out = {"v": [list(v) for v in vals], "w": w}
    if dense:
        got = dict(m)
        out["k"] = "".join(code(at[got.get(ci, zero)]) for ci in range(n_cells))
    else:
        out["k"] = "".join(code(at[p]) for _, p in m)
        prev, gaps = -1, []
        for ci, _ in m:
            gaps.append(ci - prev)
            prev = ci
        out["c"] = gaps
    return out


def decode(f, n_cells):
    """The compact form back to {"c": cells, "l"|"m"|"h": [KSI cut, other cut, ...]}, as the explorer reads it."""
    w, k = f["w"], f["k"]
    idx = [B62.index(k[i]) if w == 1 else B62.index(k[i]) * 62 + B62.index(k[i + 1]) for i in range(0, len(k), w)]
    if "c" in f:
        cells, prev = [], -1
        for g in f["c"]:
            prev += g
            cells.append(prev)
    else:
        cells = list(range(n_cells))
    pairs = [(ci, f["v"][i]) for ci, i in zip(cells, idx) if any(f["v"][i])]
    return {"c": [ci for ci, _ in pairs], "l": [x for _, v in pairs for x in v[0:2]], "m": [x for _, v in pairs for x in v[2:4]],
            "h": [x for _, v in pairs for x in v[4:6]], "add": f["add"]}


def cut(x):
    """x to SIG significant figures, as a float whose repr is short."""
    if x == 0:
        return 0
    return float("%.*g" % (SIG, x))


def off(got, want, i):
    """Whether a replayed figure is further from the checked one than TOL allows (i: 0 people hurt, 1 KSI)."""
    return abs(got - want) > max(TOL[i], TOL[2] * abs(want))


def replay(order, cells, fixes, group, n_years, q, district=None):
    """Each step's [people hurt, KSI] avoided a year at estimate q, on every cell or one district's."""
    here = {}  # cell -> {group: [(the figures a pick is made on, KSI cut, other cut)]}
    left = {}
    rows = []
    for fid in order:
        f = fixes[fid]
        dh = dk = 0.0
        for j, ci in enumerate(f["c"]):
            h, k, d = cells[ci][:3]
            if district is not None and d != district:
                continue
            spared = [k * f[e][2 * j] + (h - k) * f[e][2 * j + 1] for e in ("m", "l")]
            gs = here.setdefault(ci, {})
            gs.setdefault(group[fid], []).append((-spared[0], spared[1], fid, f[q[0]][2 * j], f[q[0]][2 * j + 1]))
            nk = no = 1.0
            for fs in gs.values():
                pick = min(fs)
                for x in fs:
                    if x is pick or (q == "low" and x[3] < 0):
                        nk *= 1 - x[3]
                    if x is pick or (q == "low" and x[4] < 0):
                        no *= 1 - x[4]
            lk, lo = left.get(ci, (1.0, 1.0))
            dk += k * (lk - nk)
            dh += k * (lk - nk) + (h - k) * (lo - no)
            left[ci] = (nk, no)
        dh, dk = dh / n_years, dk / n_years
        if district is None:
            dh -= f["add"][Q.index(q)][0]
            dk -= f["add"][Q.index(q)][1]
        rows.append([dh, dk])
    return rows


def main():
    fg = module("fix_groups", "fix-groups.py")
    cf = fg.crash_factors()
    fm, held, factors, added_of, rec_of, n_years = cf["fm"], cf["held"], cf["factors"], cf["added_of"], cf["rec_of"], cf["n_years"]
    dist_key = next(k for g, _, _, k in fg.cp.GROUPINGS if g == "district")
    districts = sorted({dist_key(r)[0] for r in rec_of.values()} - {"District not stated"}, key=lambda d: int(d.split()[-1]))
    d_index = {d: i for i, d in enumerate(districts)}
    nhood_of = {}
    with open(os.path.join(fg.cp.TABLES, "crashes.csv"), newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            if r["case_id_pkey"] in rec_of:
                nhood_of[r["case_id_pkey"]] = r["analysis_neighborhood"]
    nhoods = sorted({n for n in nhood_of.values() if n})
    n_index = {n: i for i, n in enumerate(nhoods)}
    ids = sorted(factors)
    rf = lambda x: cut(1 - x)  # noqa: E731

    # one signature per crash: every fix's rounded factors there, at each estimate, and its district
    sig = {}
    for c in sorted(held, key=lambda c: (len(c), c)):
        parts = []
        for fid in ids:
            got = [factors[fid][q].get(c) for q in Q]
            if any(g is not None for g in got):
                p = tuple(rf(v) for g in got for v in (g or (1.0, 1.0)))
                if any(p):
                    parts.append((fid,) + p)
        key = (d_index.get(dist_key(rec_of[c])[0], -1), n_index.get(nhood_of.get(c, ""), -1), tuple(parts))
        sig.setdefault(key, []).append(c)
    keys = sorted(sig)
    cells = []
    members = {fid: [] for fid in ids}
    for ci, key in enumerate(keys):
        cs = sig[key]
        cells.append([sum(held[c][0] for c in cs), sum(held[c][1] for c in cs), key[0], key[1]])
        for p in key[2]:
            members[p[0]].append((ci, p[1:]))
    packed = {}
    for fid in ids:
        packed[fid] = dict(encode(members[fid], len(cells)), add=[[round(x, 4) for x in added_of[fid][q]] for q in Q])
    # the checks run on the written form, read back, so what the explorer decodes is what was checked
    fixes = {fid: decode(json.loads(json.dumps(f)), len(cells)) for fid, f in packed.items()}

    # ---- checks
    group = fm["counting"]["change_groups"]
    if sum(c[0] for c in cells) != fm["inputs"]["people_hurt_total"] or sum(c[1] for c in cells) != fm["inputs"]["ksi_total"]:
        raise SystemExit("fix-cells: the cells do not add to fix-map.json's people hurt and KSI totals")
    for sname in fg.STACKS:
        steps = fm["stacks"][sname]["steps"]
        got = replay([s["id"] for s in steps], cells, fixes, group, n_years, "mid")
        for s, (gh, gk) in zip(steps, got):
            if off(gh, s["marginal_hurt_avoided"], 0) or off(gk, s["marginal_ksi_avoided"], 1):
                raise SystemExit("fix-cells: %s step %d (%s) counts %.4f hurt and %.4f KSI from the cells; fix-map.json has %s and %s"
                                 % (sname, s["step"], s["id"], gh, gk, s["marginal_hurt_avoided"], s["marginal_ksi_avoided"]))
    orders = fg.load("fix-groups.json")["orders"]
    checked = 0
    for sname, where in sorted(orders.items()):
        for place, counts in sorted((p, c) for p, c in where.items() if p != "cameras"):
            d = None if place == "SF" else d_index[place]
            for m in ("h", "k"):
                rows = counts[m]
                order = [r[0] for r in rows]
                mid = replay(order, cells, fixes, group, n_years, "mid", d)
                lo = replay(order, cells, fixes, group, n_years, "low", d)
                hi = replay(order, cells, fixes, group, n_years, "high", d)
                ch = [0.0] * 4
                for r, (h, k), (hl, kl), (hh, kh) in zip(rows, mid, lo, hi):
                    ch = [ch[0] + hl, ch[1] + hh, ch[2] + kl, ch[3] + kh]
                    if off(h, r[1], 0) or off(k, r[2], 1) or off(ch[0], r[3], 0) or off(ch[1], r[4], 0) \
                            or off(ch[2], r[5], 1) or off(ch[3], r[6], 1):
                        raise SystemExit("fix-cells: %s %s %s at %s: cells give %.3f / %.4f (cumulative %s), fix-groups.json %s"
                                         % (sname, place, m, r[0], h, k, [round(x, 3) for x in ch], r[1:7]))
                    checked += 1

    out = {"about": __doc__.split("\n")[0], "years": n_years, "districts": districts, "nhoods": nhoods, "cells": cells,
           "fixes": packed, "checks": {"stack_steps_checked": checked, "cells": len(cells), "crashes": len(held)}}
    text = json.dumps(out, sort_keys=True, separators=(",", ":")) + "\n"
    old = open(OUT, encoding="utf-8").read() if os.path.exists(OUT) else None
    if text != old:
        with open(OUT, "w", encoding="utf-8") as f:
            f.write(text)
    print("%d crashes in %d cells, %d fixes, %d explorer steps matched; wrote %s (%d bytes)%s"
          % (len(held), len(cells), len(ids), checked, os.path.relpath(OUT, ROOT), len(text), "" if text != old else " (unchanged)"),
          file=sys.stderr)


if __name__ == "__main__":
    main()
