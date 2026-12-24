#!/usr/bin/env python3
"""Spread every fix's people avoided over the crashes it reaches, then sum them by every grouping of SF's crashes, so any group shows the fixes that reach it and the stacked packages' effect on it.

    python3 analysis/crash-profiles/fix-groups.py    # writes out/crash-augment/profiles/fix-groups.json

Run after crash-profiles.py, fix-reach.py, fix-map.py and outcomes.py. Standard library only. A second run on the same inputs
writes the same bytes. One-off analysis behind the fix explorer; no page reads it on a schedule.

INPUTS
  results.json     crash-profiles.py: the years, size_families and grouping_alternatives (the totals checked here).
  fix-map.json     fix-map.py: each fix's stack_terms, one list per mode x violation family it reaches, each term a
                   share of the family, an effect r (low, mid, high; scope all or KSI only) and the crashes it reaches
                   (a fix-reach.py place expression, or none for the whole family, and the movements, or none for all),
                   and the stacks' steps.
  calm-blocks.json outcomes.py: each fix's calm trip-feet per block, for the stacks' calm routes order.
  crash tables     read through crash-profiles.py's load() and crash_records(), and placed by fix-reach.py's
                   compute(), so every crash's family, movement, place tags and grouping keys are the ones the
                   shares and the groupings were counted with.

COUNTING
  fix-map.py counts every fix crash by crash, and this script recounts it from fix-map.json's stack_terms and its own
  reading of the crashes. A term reaches the crashes R in its place and movements (for a text share, the crashes its
  text names, or its movement, or the whole family, as fix-map.json records). R holds the fraction f of the family's
  people hurt (fk of its KSI people), so on each crash in R the term removes rho = share x r / f of the crash's other
  people hurt (r the effect's all-injury value, effect.hurt; none for a KSI-only effect) and rho = share x r / fk of
  its KSI people (every value of the effect), each at most fix-map.json's counting.rho_max, with no floor. When R holds no KSI
  people, the KSI share is spread over the family's crashes with KSI people in the term's movements (all of them, if
  none). A crash keeps the product over the terms reaching it of (1 - rho) of each pool, at least 0, and
  a fix's people avoided on it are its KSI people avoided plus its other people hurt avoided. The rho recounted here
  must equal fix-map.json's for every term, and the sum over every crash must equal fix-map.json's
  hurt_avoided_per_year and ksi_avoided_per_year (at its rounding), or the run stops; nothing is scaled to make
  them match. A person grouping (victim role and age, role and violation family) splits a crash's KSI people
  avoided equally over its KSI victims and its other people hurt avoided equally over its other hurt victims. Every grouping's groups must add
  to each fix's total, and no crash or group may have more KSI people or other people hurt avoided than it holds
  (harm added has no ceiling), or the run stops.

  Stacks: each stack in STACKS is replayed in fix-map.json's order, crash by crash at mid, with one fix of each kind
  counted on a crash (one_per_kind.py): a step's people avoided on a crash are what the stack leaves there before it
  less what it leaves after, which is nothing where a stronger fix of its kind is already in. Each step's sum must equal
  fix-map.json's marginal at that step, and the same allocation bounds hold for every group at every step.

  Fewer car trips: a fix with fix-map.json's mode_shift also multiplies each crash by its road-user groups' factors
  from modeshift's multipliers at its cut, miles and mix (fmap.fix_lever), on every crash, or only on the part of
  each crash its own terms don't count as in its area (outside_reach), as fix-map.py does. The people hurt on its new transit trips have no crash, so they are
  in no group: the fix's crash sum less them must equal fix-map.json's total, and a step's its marginal.

OUTPUT, out/crash-augment/profiles/fix-groups.json
  groupings[]      id, name, unit and every group: its key, people hurt and KSI people over the years (equal to
                   results.json's), and fixes: for each fix that reaches it, people hurt and KSI people avoided a year
                   [low, mid, high], the people hurt in the group's crashes it reaches, and the fix-map.json row
                   (fixes[].groups index) whose term carries most of it there. stacks: for each stack, people hurt and
                   KSI people avoided a year at each step (mid), the marginal, in step order.
  by_district      on each grouping: the same groups counted inside each supervisor district (the crash's
                   district), with each fix's people avoided there (fixes under 0.01 people hurt and 0.001 KSI a year
                   left out) and each stack's people avoided there at its end; the explorer's district picker reads it.
                   The same totals and allocation checks run on it.
  orders           each of the explorer's three stacks in one order per count (people hurt, KSI, calm routes),
                   citywide and in each district, each step's people avoided and its cumulative low and high, and
                   what the rotating cameras, which rest on one study, add to each count's end citywide; see
                   stack_orders(). Each count picks its own fix from each set of alternatives, so KSI and calm
                   routes may end on a different set than people hurt.
  checks           the per-fix and per-step totals matched, the family totals, and the allocation bounds.
"""

import collections
import importlib.util
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import one_per_kind  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(HERE))
PROFILES = os.path.join(ROOT, "out", "crash-augment", "profiles")
OUT = os.path.join(PROFILES, "fix-groups.json")
STACKS = ["greedy_by_people_hurt", "greedy_by_ksi", "area_wide_only", "corner_and_corridor_only",
          "area_wide_and_corner_corridor", "corner_only", "corridor_only", "area_wide_and_corner", "area_wide_and_corridor"]
Q = ("low", "mid", "high")


def union2(a, b):
    """outcomes.py union_gain() of a block's running value a (None: no fix yet) and a new fix's gain b."""
    if a is None:
        return b
    return max(a, b) if a > 0 or b > 0 else min(a, b)


def module(name, file):
    spec = importlib.util.spec_from_file_location(name, os.path.join(HERE, file))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


cp = module("crash_profiles", "crash-profiles.py")
fr = module("fix_reach", "fix-reach.py")
fmap = module("fix_map", "fix-map.py")


def load(name):
    with open(os.path.join(PROFILES, name), encoding="utf-8") as f:
        return json.load(f)


class Family(object):
    """One mode x violation family's crashes: case ids, people hurt, KSI people, movement and place tags."""

    def __init__(self, name):
        self.name, self.cases, self.h, self.k, self.mv, self.tags = name, [], [], [], [], []

    def add(self, case, h, k, mv, tags):
        self.cases.append(case)
        self.h.append(h)
        self.k.append(k)
        self.mv.append(mv)
        self.tags.append(tags)

    def reached(self, place, movements):
        """Indexes of the crashes a term reaches."""
        out = []
        for i in range(len(self.cases)):
            if movements and self.mv[i] not in movements:
                continue
            if place and not ((place in self.tags[i]) if place in fr.BASE else fr.evaluate(place, self.tags[i])):
                continue
            out.append(i)
        return out


def term_rho(fam, t, rho_max):
    """(R, KSI crashes, rho other {q}, rho KSI {q}) for one stack term, recounted from this script's crashes."""
    idx = fam.reached(t["place"], t["movements"])
    H, K = sum(fam.h), sum(fam.k)
    fh = sum(fam.h[i] for i in idx) / H if H else 0.0
    fk = sum(fam.k[i] for i in idx) / K if K else 0.0
    eff = t["effect"]
    kidx = idx
    if not fk and t["share_ksi"] and any(eff[q] for q in Q):
        kidx = [i for i in range(len(fam.cases)) if fam.k[i] and (not t["movements"] or fam.mv[i] in t["movements"])] \
            or [i for i in range(len(fam.cases)) if fam.k[i]]
        fk = sum(fam.k[i] for i in kidx) / K if K else 0.0
    ro = {q: min(rho_max, t["share_hurt"] * eff["hurt"][q] / fh) if eff["hurt"] and fh else 0.0 for q in Q}
    rk = {q: min(rho_max, t["share_ksi"] * eff[q] / fk) if fk else 0.0 for q in Q}
    if t.get("motor_only"):  # fix-map.py's NON_MOTOR_FIXES rule: same rho, on crashes with a motor vehicle only
        idx = [i for i in idx if "no_motor" not in fam.tags[i]]
        kidx = [i for i in kidx if "no_motor" not in fam.tags[i]]
    return idx, kidx, ro, rk


def within(amount, held, what):
    """Allocation check: an amount avoided is at most what is held. Harm added has no ceiling."""
    if not amount <= held + 1e-6:
        raise SystemExit("fix-groups: %s: %.6f avoided against %s held" % (what, amount, held))


def near(x, rounded, places):
    """x matches fix-map.json's figure rounded to places: within half a unit of the last place, so a sum that lands on
    a rounding tie in floating point (18.3375 to 18.337 or 18.338) still matches."""
    return abs(x - rounded) <= 0.5 * 10 ** -places + 1e-9


CAMERAS = "rotating-mobile-camera-coverage"
ORDER_STACKS = ("area_wide_and_corner_corridor", "area_wide_only", "corner_only", "corridor_only", "area_wide_and_corner",
                "area_wide_and_corridor", "corner_and_corridor_only")  # fix-explorer.py's


def counter(held, factors, added_of, n_years):
    """(each crash's index, one_per_kind.Count over every crash)"""
    cases = sorted(held, key=lambda c: (len(c), c))
    cix = {c: i for i, c in enumerate(cases)}
    where = one_per_kind.places()
    fixes = {}
    for f, v in factors.items():
        fixes[f] = {}
        for q in Q:
            rows = sorted((cix[c], a, b) for c, (a, b) in v[q].items())
            fixes[f][q] = ([r[0] for r in rows], [r[1] for r in rows], [r[2] for r in rows])
    return cix, one_per_kind.Count([held[c][1] for c in cases], [held[c][0] - held[c][1] for c in cases], fixes, added_of,
                                   [where[c] for c in cases], n_years)


def stack_orders(fm, held, factors, added_of, per_fix, rec_of, n_years, count):
    """Each explorer stack's fixes in one order per count, citywide and in each district: {stack: {"SF" or district:
    {"h" | "k" | "c": [[fix, people hurt avoided, KSI avoided (mid, the step's own), cumulative people hurt low, high,
    cumulative KSI low, high, car share after], ...]}}}.

    Each count picks its own fix from each set of alternatives (fix-map.json conflicts): the pool is the stack's
    fixes plus the alternatives it left out, and taking a fix drops its alternatives from the pool. The picks are
    fix-map.py's choose() rule keyed on the count: cheapest first per unit gained on what every fix before it left,
    ties to the bigger gain, then the id. So the people hurt order holds fix-map.json's pick, and KSI and calm routes
    may end on a different set; swap_pass() then puts a stronger alternative in place of a cheaper one wherever that
    raises the count's end total. h: people hurt, and k: KSI people, are then counted with one fix of each kind on a
    crash (one_per_kind.py) and put in order on that count: cheapest first per person avoided on what is left, and the
    fixes that add no one last. Citywide h is fix-map.json's own order, checked. c: calm routes, the mean of the biking
    and walking points a fix adds on calm-blocks.json's block union, so a block a fix before it already made calm adds
    nothing; a stack fix that gains nothing on it, and has no alternative already in the order, goes after the rest, in
    the h order. In a district, h and k count only the district's crashes and price each fix at its citywide cost times
    the district's share of the people hurt in the crashes it reaches (as the explorer prices it), from the citywide
    set for the count; calm routes are citywide only, so c keeps the citywide order there."""
    cb = load("calm-blocks.json")
    fm_by = {f["id"]: f for f in fm["fixes"]}
    cases = sorted(held, key=lambda c: (len(c), c))
    cix = {c: i for i, c in enumerate(cases)}
    n = len(cases)
    H = [float(held[c][0]) for c in cases]
    K = [float(held[c][1]) for c in cases]
    dist_key = next(k for g, _, _, k in cp.GROUPINGS if g == "district")
    dist = [dist_key(rec_of[c])[0] for c in cases]
    districts = sorted(set(dist) - {"District not stated"}, key=lambda d: int(d.split()[-1]))
    ms_fixes = {f["id"]: f["mode_shift"] for f in fm["fixes"] if f.get("mode_shift")}
    lever = json.load(open(fmap.TRAFFIC_FILE, encoding="utf-8"))
    conf = {(a, b) for a, b in fm["conflicts"]} | {(b, a) for a, b in fm["conflicts"]}
    items = {}
    counts = {d: count if d is None else count.only(lambda i, d=d: dist[i] == d) for d in [None, "District not stated"] + districts}

    def finish(order, left, keep):
        """The order so far, then the stack's own fixes (keep, in its h order) that gained nothing and have no
        alternative in the order; an alternative that was never picked is dropped."""
        return order + [f for f in keep if f in left and not any((f, o) in conf for o in order)]

    def take(fid, order, left):
        order.append(fid)
        left[:] = [f for f in left if f != fid and (f, fid) not in conf]

    def sel(fid, q):
        key = (fid, q)
        if key not in items:
            items[key] = [(cix[c], a, b) for c, (a, b) in sorted(factors[fid][q].items())]
        return items[key]

    def share_in(fid, d):
        tot = sum(rec_of[c]["injured"] for c in per_fix[fid])
        return sum(rec_of[c]["injured"] for c in per_fix[fid] if dist[cix[c]] == d) / tot if tot else 0.0

    def step_gain(s, remk, remo):
        dk = do = 0.0
        for i, a, b in s:
            rk, ro = remk[i], remo[i]
            dk += K[i] * (rk - rk * a)
            do += (H[i] - K[i]) * (ro - ro * b)
        return (dk + do) / n_years, dk / n_years

    def prices(ids, d):
        return {fid: fm_by[fid]["annual_cost"]["mid"] * (1.0 if d is None else share_in(fid, d)) for fid in ids}

    def in_order(ids, j, d):
        """A set's order on count j (0 people hurt, 1 KSI), citywide or in a district, one fix of each kind counted."""
        return counts[d].order(ids, j, prices(ids, d))

    def choose(ids, j, keep):
        """The fixes a count takes from the pool, with every fix counting (fix-map.py's choose())."""
        remk, remo = [1.0] * n, [1.0] * n
        left, order = list(ids), []
        price = prices(ids, None)
        while left:
            best = None
            for fid in left:
                g = step_gain(sel(fid, "mid"), remk, remo)[j] - added_of[fid]["mid"][j]
                if g <= 1e-9:
                    continue
                key = (price[fid] / g, -g, fid)
                if best is None or key < best[0]:
                    best = (key, fid)
            if best is None:
                break
            fid = best[1]
            for i, a, b in sel(fid, "mid"):
                remk[i] *= a
                remo[i] *= b
            take(fid, order, left)
        return finish(order, left, keep)

    def greedy_calm(ids, keep):
        best = {"bike": {}, "walk": {}}
        left, order = list(ids), []

        def gain(fid):
            # outcomes.py union_gain(): on each block the biggest gain, or where none, the biggest loss
            f = cb["fixes"].get(fid)
            if not f:
                return 0.0
            return sum(100 * sum(union2(best[m].get(i), dd) - (best[m].get(i) or 0) for i, dd in f[m]) / cb["trip_feet"][m]
                       for m in ("bike", "walk")) / 2
        while left:
            pick = None
            for fid in left:
                g = gain(fid)
                if g <= 1e-9:
                    continue
                key = (fm_by[fid]["annual_cost"]["mid"] / g, -g, fid)
                if pick is None or key < pick[0]:
                    pick = (key, fid)
            if pick is None:
                break
            fid = pick[1]
            for m in ("bike", "walk"):
                for i, dd in cb["fixes"][fid][m]:
                    best[m][i] = union2(best[m].get(i), dd)
            take(fid, order, left)
        return finish(order, left, keep)

    def end_total(ids_, m):
        """A set's end on count m citywide, which no order changes: KSI people avoided (k), one fix of each kind on a
        crash, less new transit riders' KSI, or calm routes points (c), the mean of biking and walking on the block
        union."""
        if m == "c":
            best = {"bike": {}, "walk": {}}
            for fid in ids_:
                for mo in ("bike", "walk"):
                    for i, dd in (cb["fixes"].get(fid) or {}).get(mo, []):
                        if dd > best[mo].get(i, 0):
                            best[mo][i] = dd
            return sum(100 * sum(best[mo].values()) / cb["trip_feet"][mo] for mo in ("bike", "walk")) / 2
        return count.total(ids_)[1]

    def swap_pass(order, pool, m, keep):
        """Bryan's swap pass (approved on the board, 2026-12-03): after the greedy pick, try each alternative in the
        pool in place of the chosen fixes it conflicts with, and keep the swap that raises the count's end total most;
        repeat until none helps. The final set is then ordered by the same greedy rule, so a swapped-in fix sits at
        the step its cost per unit gives it. Returns the order and the swaps made, [(in, [out, ...], gain)]."""
        cur, swaps = set(order), []
        while True:
            base, best = end_total(sorted(cur), m), None
            for y in sorted(set(pool) - cur):
                out = sorted(x for x in cur if (x, y) in conf)
                if not out:
                    continue
                g = end_total(sorted(cur - set(out) | {y}), m) - base
                if g > 1e-6 and (best is None or g > best[2]):
                    best = (y, out, g)
            if best is None:
                break
            cur = cur - set(best[1]) | {best[0]}
            swaps.append(best)
        if not swaps:
            return order, swaps
        ids_ = [f for f in keep if f in cur] + sorted(f for f in cur if f not in keep)
        return (ids_ if m == "k" else greedy_calm(ids_, ids_)), swaps

    def replay(order, d):
        """Each step's people avoided as its fix joins the stack, at low, mid and high, citywide (new transit riders'
        injuries taken off) or on one district's crashes."""
        got = {q: counts[d].replay(order, q)[0] for q in Q}
        cum = {q: [0.0, 0.0] for q in Q}
        rows = []
        for j, fid in enumerate(order):
            for q in Q:
                cum[q][0] += got[q][j][0]
                cum[q][1] += got[q][j][1]
            rows.append([fid, round(got["mid"][j][0], 3), round(got["mid"][j][1], 4), round(cum["low"][0], 3), round(cum["high"][0], 3),
                         round(cum["low"][1], 4), round(cum["high"][1], 4),
                         round(fmap.car_share_after(lever, ms_fixes, order[:j + 1], "mid"), 3)])
        return rows

    out = {}
    for sname in ORDER_STACKS:
        st = fm["stacks"][sname]
        ids = [x["id"] for x in st["steps"]]
        # the alternatives the stack left out: each conflicts with a stack fix, is counted crash by crash and priced
        alts = sorted(y for y in st["not_added"] if y in factors and y in added_of and fm_by[y].get("annual_cost")
                      and not fm_by[y].get("not_stackable") and not fm_by[y].get("merged_into")
                      and any((y, x) in conf for x in ids))
        pool = ids + alts
        city_h = in_order(ids, 0, None)
        if city_h != ids or set(choose(pool, 0, [])) != set(ids):
            raise SystemExit("fix-groups: %s's people hurt order here differs from fix-map.json's: %s against %s"
                             % (sname, city_h[:5], ids[:5]))
        city = {"h": ids, "k": choose(pool, 1, ids), "c": greedy_calm(pool, ids)}
        # people hurt keeps fix-map.json's pick; KSI and calm routes then try a stronger alternative in place of a
        # cheaper one, so neither ends below the greedy pick on its own count
        swaps = {}
        for m in ("k", "c"):
            before = end_total(city[m], m)
            city[m], swaps[m] = swap_pass(city[m], pool, m, ids)
            if end_total(city[m], m) < before - 1e-6:
                raise SystemExit("fix-groups: %s's %s swap pass lowered its end" % (sname, m))
        city["k"] = in_order(city["k"], 1, None)
        for m, v in city.items():
            clash = [(a, b) for a in v for b in v if (a, b) in conf]
            if clash or len(set(v)) != len(v) or not set(v) <= set(pool):
                raise SystemExit("fix-groups: %s's %s order holds alternatives together or a fix twice: %s" % (sname, m, clash[:3]))
        o = {"SF": {m: replay(v, None) for m, v in city.items()}}
        # the people hurt order replayed here lands on fix-map.json's steps at low, mid and high
        cum_h = cum_k = 0.0
        for r, s in zip(o["SF"]["h"], st["steps"]):
            cum_h += r[1]
            cum_k += r[2]
            for got, key, places in ((cum_h, "cumulative_hurt_avoided", 1), (cum_k, "cumulative_ksi_avoided", 2),
                                     (r[3], "cumulative_hurt_avoided_low", 1), (r[4], "cumulative_hurt_avoided_high", 1),
                                     (r[5], "cumulative_ksi_avoided_low", 2), (r[6], "cumulative_ksi_avoided_high", 2)):
                if not near(got, s[key], places):
                    raise SystemExit("fix-groups: %s step %d (%s) replays %s at %.4f; fix-map.json has %s"
                                     % (sname, s["step"], s["id"], key, got, s[key]))
            if abs(r[7] - s["car_share"]) > 1e-3:
                raise SystemExit("fix-groups: %s step %d car share %.3f; fix-map.json has %s" % (sname, s["step"], r[7], s["car_share"]))
        # orders holding the same fixes end on the same totals
        ends = {m: (sum(r[1] for r in rows), sum(r[2] for r in rows)) for m, rows in o["SF"].items()}
        for m in ("k", "c"):
            if set(city[m]) == set(ids) and abs(ends[m][0] - ends["h"][0]) + abs(ends[m][1] - ends["h"][1]) > 0.01:
                raise SystemExit("fix-groups: %s's %s order holds the h fixes and ends off them: %s" % (sname, m, ends))
        for d in districts:
            o[d] = {"h": replay(in_order(ids, 0, d), d), "k": replay(in_order(city["k"], 1, d), d),
                    "c": replay(city["c"], d)}
        # every district's order, with the crashes whose district isn't stated, adds to the citywide order's people
        # avoided on crashes (the citywide figure less new transit riders' injuries, which are on no crash)
        for m in ("h", "k", "c"):
            rest = replay(city[m], "District not stated")
            tot = [sum(r[j] for d in districts for r in o[d][m]) + sum(r[j] for r in rest) for j in (1, 2)]
            want = [ends[m][0] + sum(added_of[f]["mid"][0] for f in city[m]), ends[m][1] + sum(added_of[f]["mid"][1] for f in city[m])]
            if abs(tot[0] - want[0]) > 0.05 or abs(tot[1] - want[1]) > 0.005:
                raise SystemExit("fix-groups: %s's %s order in the districts adds to %s, citywide %s" % (sname, m, tot, want))
        # what the rotating cameras, whose effect is one study's, add to each count's end
        o["cameras"] = {}
        for m, j in (("h", 0), ("k", 1)):
            if CAMERAS in city[m]:
                o["cameras"][m] = round(count.total(city[m])[j] - count.total([f for f in city[m] if f != CAMERAS])[j], 4)
        out[sname] = o
        print("%s orders: k swaps in %s, c swaps in %s; swap pass k %s, c %s" % (
            sname, sorted(set(city["k"]) - set(ids)), sorted(set(city["c"]) - set(ids)),
            [(y, o_, round(g, 3)) for y, o_, g in swaps["k"]], [(y, o_, round(g, 3)) for y, o_, g in swaps["c"]]), file=sys.stderr)
    return out


def crash_factors():
    """Every fix's factors crash by crash, recounted and checked against fix-map.json (the counting above). Returns a
    dict of what main() and fix-cells.py read: res, fm, years, n_years, held, factors, added_of, per_fix, main_row,
    rec_of, recs, hurt_v, fixes and checks."""
    res = load("results.json")
    fm = load("fix-map.json")
    years = res["years"]
    n_years = years[1] - years[0] + 1
    if fm["inputs"]["years"] != years:
        raise SystemExit("fix-map.json is for %s, results.json for %s; rerun fix-reach.py and fix-map.py" % (fm["inputs"]["years"], years))

    fr_out, fr_recs, _classes = fr.compute()
    if fr_out["years"] != years:
        raise SystemExit("fix-reach years differ from results.json")
    tags = {r["case"]: r["tags"] for r in fr_recs}
    users = {r["case"]: r["users"] for r in fr_recs}
    lever = json.load(open(fmap.TRAFFIC_FILE, encoding="utf-8"))
    crashes, parties, victims = cp.load(*years)
    bci, _ = cp.bci_blocks()
    recs, _, _ = cp.crash_records(crashes, parties, victims, bci)
    recs.sort(key=lambda r: (len(r["case"]), r["case"]))
    rec_of = {r["case"]: r for r in recs}
    hurt_v = collections.defaultdict(list)
    for v in victims:
        if v["victim_degree_of_injury"] not in cp.NOT_HURT and v["case_id_pkey"] in rec_of:
            hurt_v[v["case_id_pkey"]].append(v)

    fams = {}
    for r in recs:
        name = "%s | %s" % (r["mode"], r["violation (fine)"])
        fams.setdefault(name, Family(name)).add(r["case"], r["injured"], r["people"], r["movement (fine)"], tags[r["case"]])
    want = {g["group"]: (g["people_hurt"], g["ksi"]) for g in fm["groups"]}
    got = {n: (sum(f.h), sum(f.k)) for n, f in fams.items()}
    if want != got:
        raise SystemExit("fix-groups: family totals differ from fix-map.json: %s" % sorted(k for k in set(want) | set(got) if want.get(k) != got.get(k))[:5])
    if sum(h for h, _ in got.values()) != fm["inputs"]["people_hurt_total"] or sum(k for _, k in got.values()) != fm["inputs"]["ksi_total"]:
        raise SystemExit("fix-groups: the families do not add to everyone hurt")
    rho_max = fm["counting"]["rho_max"]
    held = {}  # case -> (people hurt, KSI people)
    for f in fams.values():
        for i, c in enumerate(f.cases):
            held[c] = (f.h[i], f.k[i])

    # ---- each fix, crash by crash
    fixes = sorted((f for f in fm["fixes"] if f.get("stack_terms") or f.get("mode_shift")), key=lambda f: f["id"])
    per_fix = {}       # fid -> {case: [h low, mid, high, k low, mid, high]}
    main_row = {}      # fid -> {case: (term weight, row)} for the term that carries most on each crash
    factors = {}       # fid -> {q: {case: (KSI factor, other factor)}}
    added_of = {}      # fid -> {q: (people hurt, KSI people) a year on the fix's new transit trips, on no crash}
    checks = {"fixes": len(fixes), "fix_totals_match_fix_map": True, "rho_match_fix_map": True,
              "stack_steps_match_fix_map": True, "allocation_within_people": True}
    for f in fixes:
        fid = f["id"]
        alloc, best = {}, {}
        fac = {q: {} for q in Q}
        inside = {}  # case -> how much of it the fix's own terms count as in its area (for outside_reach)
        for gname, terms in f["stack_terms"].items():
            fam = fams[gname]
            fk_, fo_ = {q: {} for q in Q}, {q: {} for q in Q}
            for t in terms:
                idx, kidx, ro, rk = term_rho(fam, t, rho_max)
                if len(idx) != t["crashes_reached"] or any(abs(ro[q] - t["rho_other"][q]) > 1e-8 or abs(rk[q] - t["rho_ksi"][q]) > 1e-8 for q in Q):
                    raise SystemExit("fix-groups: %s in %s reaches %d crashes with rho %s / %s; fix-map.json has %d, %s / %s"
                                     % (fid, gname, len(idx), ro["mid"], rk["mid"], t["crashes_reached"], t["rho_other"]["mid"], t["rho_ksi"]["mid"]))
                ro, rk = t["rho_other"], t["rho_ksi"]  # the same to 1e-8, so both scripts sort crashes into the same kinds
                H_ = sum(fam.h)
                fh_ = sum(fam.h[i] for i in idx) / H_ if H_ else 0.0
                for i in idx:
                    inside[fam.cases[i]] = max(inside.get(fam.cases[i], 0.0), min(1.0, t["share_hurt"] / fh_) if fh_ else 1.0)
                for q in Q:
                    for i in idx:
                        fo_[q][i] = fo_[q].get(i, 1.0) * (1 - ro[q])
                    for i in kidx:
                        fk_[q][i] = fk_[q].get(i, 1.0) * (1 - rk[q])
                for i in idx:
                    w = fam.h[i] * abs(ro["mid"]) + fam.k[i] * abs(rk["mid"])
                    c = fam.cases[i]
                    if c not in best or w > best[c][0] + 1e-12:
                        best[c] = (w, t["row"])
            for q in Q:
                for i in sorted(set(fk_[q]) | set(fo_[q])):
                    a = max(0.0, fk_[q].get(i, 1.0))
                    b = max(0.0, fo_[q].get(i, 1.0))
                    c = fam.cases[i]
                    fac[q][c] = (a, b)
                    dk = fam.k[i] * (1 - a) / n_years
                    do = (fam.h[i] - fam.k[i]) * (1 - b) / n_years
                    within(dk, fam.k[i] / n_years, "%s on crash %s (KSI)" % (fid, c))
                    within(do, (fam.h[i] - fam.k[i]) / n_years, "%s on crash %s (other hurt)" % (fid, c))
                    v = alloc.setdefault(c, [0.0] * 6)
                    v[Q.index(q)] += dk + do
                    v[3 + Q.index(q)] += dk
        ms = f.get("mode_shift")
        added = {q: (0.0, 0.0) for q in Q}
        if ms:
            # the fix's car-trip cut, as fix-map.py reads it: the lever's grid at 53% x (1 - cut) on every crash, or
            # only outside the crashes its own effect reaches (outside_reach); its new transit riders are on no crash
            alloc = {}
            for q in Q:
                F, added[q] = fmap.fix_lever(lever, ms, q)
                for c in sorted(held):
                    a, b = fac[q].get(c, (1.0, 1.0))
                    w = 1 - (inside.get(c, 0.0) if ms["outside_reach"] else 0.0)
                    if w > 0:
                        tk, to = fmap.crash_traffic_factor(users[c], F, q)
                        a, b = a * tk ** w, b * to ** w
                    fac[q][c] = (a, b)
                    h, k = held[c]
                    dk = k * (1 - a) / n_years
                    do = (h - k) * (1 - b) / n_years
                    within(dk, k / n_years, "%s on crash %s (KSI)" % (fid, c))
                    within(do, (h - k) / n_years, "%s on crash %s (other hurt)" % (fid, c))
                    v = alloc.setdefault(c, [0.0] * 6)
                    v[Q.index(q)] += dk + do
                    v[3 + Q.index(q)] += dk
        added_of[fid] = added
        for q in Q:
            fh, fk = f["hurt_avoided_per_year"][q], f["ksi_avoided_per_year"][q]
            sh = sum(a[Q.index(q)] for a in alloc.values()) - added[q][0]
            sk = sum(a[3 + Q.index(q)] for a in alloc.values()) - added[q][1]
            if not (near(sh, fh, 2) and near(sk, fk, 3)):
                raise SystemExit("fix-groups: %s %s counts %.6f hurt and %.6f KSI crash by crash; fix-map.json has %s and %s"
                                 % (fid, q, sh, sk, fh, fk))
        per_fix[fid], main_row[fid], factors[fid] = alloc, best, fac
    return {"res": res, "fm": fm, "years": years, "n_years": n_years, "held": held, "factors": factors,
            "added_of": added_of, "per_fix": per_fix, "main_row": main_row, "rec_of": rec_of, "recs": recs,
            "hurt_v": hurt_v, "fixes": fixes, "checks": checks}


def main():
    cf = crash_factors()
    res, fm, years, n_years, held, factors = cf["res"], cf["fm"], cf["years"], cf["n_years"], cf["held"], cf["factors"]
    added_of, per_fix, main_row, rec_of, recs = cf["added_of"], cf["per_fix"], cf["main_row"], cf["rec_of"], cf["recs"]
    hurt_v, fixes, checks = cf["hurt_v"], cf["fixes"], cf["checks"]

    # ---- stacks, step by step at mid
    fixes_by_id = {f["id"]: f for f in fixes}
    stack_alloc = {}
    cix, count = counter(held, factors, added_of, n_years)
    case_at = {i: c for c, i in cix.items()}
    if count.group != fm["counting"]["change_groups"]:
        raise SystemExit("fix-groups: fix-map.json grouped the fixes another way; rerun fix-map.py")
    for sname in STACKS:
        st = fm["stacks"][sname]
        left = count.start("mid")
        steps = []
        for s in st["steps"]:
            step, crash = {}, {}
            left.add(s["id"], crash)
            for i, (dk, do) in sorted(crash.items()):
                c = case_at[i]
                h, k = held[c]
                step[c] = [(dk + do) / n_years, dk / n_years]
                within(k * (1 - left.k[i]), k, "%s step %d on crash %s (KSI)" % (sname, s["step"], c))
                within((h - k) * (1 - left.o[i]), h - k, "%s step %d on crash %s (other hurt)" % (sname, s["step"], c))
            sh = sum(v[0] for v in step.values()) - added_of[s["id"]]["mid"][0]
            sk = sum(v[1] for v in step.values()) - added_of[s["id"]]["mid"][1]
            if not (near(sh, s["marginal_hurt_avoided"], 2) and near(sk, s["marginal_ksi_avoided"], 3)):
                raise SystemExit("fix-groups: %s step %d (%s) counts %.4f hurt and %.4f KSI; fix-map.json has %s and %s"
                                 % (sname, s["step"], s["id"], sh, sk, s["marginal_hurt_avoided"], s["marginal_ksi_avoided"]))
            steps.append(step)
        stack_alloc[sname] = steps

    orders = stack_orders(fm, held, factors, added_of, per_fix, rec_of, n_years, count)

    # ---- sum by grouping
    def crash_key(gid, key):
        return lambda r: [(key(r), r["injured"], r["people"], r["case"], 1.0, 1.0)]

    def person_key(key):
        def f(r):
            vs = hurt_v.get(r["case"], [])
            nk = sum(v["victim_degree_of_injury"] in cp.KSI_PERSON for v in vs)
            no = len(vs) - nk
            out = []
            for v in vs:
                is_k = v["victim_degree_of_injury"] in cp.KSI_PERSON
                out.append((key(v, r), 1, int(is_k), r["case"], (1.0 / nk) if is_k else 0.0, 0.0 if is_k else 1.0 / no))
            return out
        return f

    groupings = [("family", "family: mode x violation family (size_families)", "crash",
                  crash_key("family", lambda r: (r["mode"], r["violation (fine)"])))]
    for gid, name, unit, key in cp.GROUPINGS:
        groupings.append((gid, name, unit, person_key(key) if unit == "person" else crash_key(gid, key)))
    alt_bars = {g["id"]: {tuple(b["group"]): (b["people_injured"], b["ksi_people"]) for b in g["top_bars"]}
                for g in res["grouping_alternatives"]["groupings"]}
    fam_want = {(f["mode"], f["violation"]): (f["people_injured"], f["ksi_people"]) for f in res["size_families"]["families"]}

    def tally(gid, unit, groups, parts):
        """Each fix's and each stack's people avoided summed into groups, from the crash-by-crash allocations, with the
        totals and allocation checks."""
        fx = {key: {} for key in groups}
        for fid in sorted(per_fix):
            acc = {}
            for case, a in per_fix[fid].items():
                row = main_row[fid].get(case)
                for key, sk_, so_ in parts.get(case, []):
                    e = acc.setdefault(key, {"v": [0.0] * 6, "reached": 0, "rows": collections.Counter()})
                    for j in range(3):
                        e["v"][j] += a[3 + j] * sk_ + (a[j] - a[3 + j]) * so_
                        e["v"][3 + j] += a[3 + j] * sk_
                    e["reached"] += rec_of[case]["injured"] if unit == "crash" else 1
                    if row is not None:
                        e["rows"][row[1]] += row[0] * max(sk_, so_)
            tot = [sum(e["v"][j] for e in acc.values()) for j in range(6)]
            for j, q in enumerate(Q):
                if abs(tot[j] - sum(a[j] for a in per_fix[fid].values())) > 1e-6 or abs(tot[3 + j] - sum(a[3 + j] for a in per_fix[fid].values())) > 1e-6:
                    raise SystemExit("fix-groups: %s's groups in %s add to %.4f, not its total" % (fid, gid, tot[j]))
            for key, e in acc.items():
                v = e["v"]
                g = groups[key]
                for j in range(3):
                    within(v[3 + j], g["ksi"] / n_years, "%s in %s %s (KSI)" % (fid, gid, key))
                    within(v[j] - v[3 + j], (g["people_hurt"] - g["ksi"]) / n_years, "%s in %s %s (other hurt)" % (fid, gid, key))
                fx[key][fid] = {"hurt": [round(x, 3) for x in v[:3]], "ksi": [round(x, 4) for x in v[3:]],
                                "reached_hurt": round(e["reached"], 3) if unit == "person" else int(round(e["reached"])),
                                "row": min(e["rows"].items(), key=lambda kv: (-kv[1], kv[0]))[0] if e["rows"] else None}
        stk = {key: {} for key in groups}
        for sname, steps in stack_alloc.items():
            for key in groups:
                stk[key][sname] = {"hurt": [0.0] * len(steps), "ksi": [0.0] * len(steps)}
            for j, step in enumerate(steps):
                for case, (h, k) in step.items():
                    for key, sk_, so_ in parts.get(case, []):
                        stk[key][sname]["hurt"][j] += k * sk_ + (h - k) * so_
                        stk[key][sname]["ksi"][j] += k * sk_
            for key in groups:
                d = stk[key][sname]
                ch = ck = 0.0
                for x, y in zip(d["hurt"], d["ksi"]):
                    ch, ck = ch + x, ck + y
                    within(ck, groups[key]["ksi"] / n_years, "%s in %s %s (KSI)" % (sname, gid, key))
                    within(ch - ck, (groups[key]["people_hurt"] - groups[key]["ksi"]) / n_years, "%s in %s %s (other hurt)" % (sname, gid, key))
                d["hurt"] = [round(x, 3) for x in d["hurt"]]
                d["ksi"] = [round(x, 4) for x in d["ksi"]]
        return fx, stk

    def rows_of(groups, fx, stk, ends_only=False):
        out = []
        for key in sorted(groups, key=lambda k: (-groups[k]["people_hurt"], -groups[k]["ksi"], k)):
            st_ = stk[key] if not ends_only else {s: [round(sum(v["hurt"]), 3), round(sum(v["ksi"]), 4)] for s, v in stk[key].items()}
            fs = fx[key] if not ends_only else {f: {k2: v[k2] for k2 in ("hurt", "ksi", "reached_hurt", "row")}
                                               for f, v in fx[key].items() if abs(v["hurt"][1]) >= 0.01 or abs(v["ksi"][1]) >= 0.001}
            out.append({"key": list(key), "people_hurt": groups[key]["people_hurt"], "ksi": groups[key]["ksi"],
                        "fixes": dict(sorted(fs.items())), "stacks": st_})
        return out

    dist_key = next(k for g, _, _, k in cp.GROUPINGS if g == "district")
    dist_of = {r["case"]: dist_key(r)[0] for r in recs}
    out_groupings = []
    for gid, name, unit, split in groupings:
        groups = {}
        dgroups = {}
        parts = {}  # case -> [(key, share of the crash's KSI people, share of its other people hurt)]
        dparts = {}  # the same, with the crash's supervisor district in front of the key
        for r in recs:
            for key, h, k, case, sk_, so_ in split(r):
                for gs_, ps_, kk in ((groups, parts, key), (dgroups, dparts, (dist_of[case],) + tuple(key))):
                    g = gs_.setdefault(kk, {"people_hurt": 0, "ksi": 0})
                    g["people_hurt"] += h
                    g["ksi"] += k
                    ps_.setdefault(case, []).append((kk, sk_, so_))
        check = fam_want if gid == "family" else alt_bars.get(gid, {})
        for key, (h, k) in check.items():
            if (groups.get(key) or {}).get("people_hurt") != h or groups[key]["ksi"] != k:
                raise SystemExit("fix-groups: %s group %s differs from results.json" % (gid, key))
        fx, stk = tally(gid, unit, groups, parts)
        dfx, dstk = tally(gid + " by district", unit, dgroups, dparts)
        by_district = {}
        for row in rows_of(dgroups, dfx, dstk, ends_only=True):
            d, row["key"] = row["key"][0], row["key"][1:]
            by_district.setdefault(d, []).append(row)
        out_groupings.append({"id": gid, "name": name, "unit": unit, "groups": rows_of(groups, fx, stk),
                              "by_district": dict(sorted(by_district.items()))})

    out = {
        "about": __doc__.split("\n")[0],
        "years": years,
        "stacks": {s: [x["id"] for x in fm["stacks"][s]["steps"]] for s in STACKS},
        "orders": orders,
        "groupings": out_groupings,
        "checks": checks,
    }
    text = json.dumps(out, indent=1, sort_keys=True, ensure_ascii=False) + "\n"
    old = open(OUT, encoding="utf-8").read() if os.path.exists(OUT) else None
    if text != old:
        with open(OUT, "w", encoding="utf-8") as f:
            f.write(text)
    print("fixes %d spread over %d groupings; wrote %s%s" % (len(fixes), len(out_groupings), os.path.relpath(OUT, ROOT),
          "" if text != old else " (unchanged)"), file=sys.stderr)


if __name__ == "__main__":
    main()
