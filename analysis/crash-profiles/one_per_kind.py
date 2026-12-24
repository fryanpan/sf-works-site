"""Count a stack of crash fixes with one fix of each kind on each crash. fix-map.py, fix-groups.py and fix-cells.py share it.

fixes/change-groups.json puts every counted fix in one group by what it changes on the street (speed, turning
conflicts, visibility, separation and so on). On each crash the strongest fix of a group counts and the others of that
group don't, and the groups multiply (TRL PPR844): each acts on the people the other groups left. So two fixes that
both slow drivers count once, and a fix that slows drivers and one that ends turning conflicts both count.

THE STRONGEST FIX is picked at the middle estimate: the one that spares the most people hurt on that kind of crash.
A kind of crash is every crash that all the fixes treat alike (their cuts to SIG figures) in one supervisor district
and one analysis neighborhood, the cells fix-cells.json holds, so the pick follows the kind's people and not who was
badly hurt in one crash. Ties go to the fix with the less hopeful low, then by id. The low and high keep the middle's
pick and use its own low and high.

THE LOW END KEEPS EVERY RISE. Where a study's low is more people hurt, the low multiplies that rise in for every fix
in the stack, picked or not, so the cap on benefits never hides harm.

People hurt on a fix's new transit trips are on no crash. They come off a stack's total for every fix in it.

grouped-headline.py works out the same totals on its own from fix-cells.json, and its test compares them. Standard
library only.
"""

import csv
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
GROUPS_FILE = os.path.join(HERE, "fixes", "change-groups.json")
CRASHES = os.path.join(HERE, "..", "..", "out", "crash-augment", "tables", "crashes.csv")
Q = ("low", "mid", "high")
SIG = 4  # significant figures of a cut that tell two kinds of crash apart, and the figures fix-cells.json keeps
NONE = 1 << 30
FLOOR = (0.05, 0.005)  # people hurt, KSI: a stack leaves out a fix that would add no more than this many a year


def cut(x):
    """x to SIG significant figures, as a float whose repr is short."""
    return 0 if x == 0 else float("%.*g" % (SIG, x))


def groups_of(ids):
    """{fix: the group it's in}, for every fix in ids. Stops if one has no group."""
    with open(GROUPS_FILE, encoding="utf-8") as f:
        cg = json.load(f)
    out = {f: v["group"] for f, v in cg["fixes"].items()}
    missing = sorted(set(ids) - set(out))
    unknown = sorted(set(out.values()) - set(cg["groups"]))
    if missing or unknown:
        raise SystemExit("change-groups.json: fixes with no group %s; groups not listed %s" % (missing, unknown))
    return {f: out[f] for f in sorted(ids)}


def places():
    """{crash: (supervisor district, analysis neighborhood)}, as the crash table states them ("" where it doesn't)."""
    with open(CRASHES, newline="", encoding="utf-8") as f:
        return {r["case_id_pkey"]: (r["supervisor_district"], r["analysis_neighborhood"]) for r in csv.DictReader(f)}


class Count(object):
    """K, O: each crash's KSI people and other people hurt. fixes: {fix: {q: (crash indexes, KSI share left, other
    share left)}}, the indexes rising. added: {fix: {q: (people hurt, KSI) a year on its new transit trips}}.
    place: each crash's place. years: the years the crashes cover."""

    def __init__(self, K, O, fixes, added, place, years):
        self.K, self.O, self.added, self.years, self.n = K, O, added, years, len(K)
        self.group = groups_of(fixes)
        self.names = sorted(set(self.group.values()))
        cuts = [[] for _ in range(self.n)]
        for f in sorted(fixes):
            here = {}
            for j, q in enumerate(Q):
                for i, a, b in zip(*fixes[f][q]):
                    here.setdefault(i, [0] * 6)[2 * j:2 * j + 2] = (cut(1 - a), cut(1 - b))
            for i, c in here.items():
                if any(c):
                    cuts[i].append((f, tuple(c)))
        kind, people = {}, {}
        self.kind = []
        for i in range(self.n):
            key = (place[i], tuple(cuts[i]))
            k = kind.setdefault(key, len(kind))
            self.kind.append(k)
            p = people.setdefault(k, [0, 0])
            p[0] += K[i]
            p[1] += O[i]
        rank = {}  # (kind, fix) -> 0 for the strongest of its group there, 1 for the next, and so on
        for (_, cs), k in kind.items():
            by, (kk, oo) = {}, people[k]
            for f, c in cs:
                by.setdefault(self.group[f], []).append((-(kk * c[2] + oo * c[3]), kk * c[0] + oo * c[1], f))
            for fs in by.values():
                for r, x in enumerate(sorted(fs)):
                    rank[(k, x[2])] = r
        self.fixes = {f: {q: tuple(zip(ix, fa, fb, [rank.get((self.kind[i], f), NONE) for i in ix]))
                          for q, (ix, fa, fb) in v.items()} for f, v in fixes.items()}
        self.citywide = True

    def only(self, keep):
        """The same count on the crashes keep(i) holds for: a place's, with no new transit riders in it."""
        new = object.__new__(Count)
        new.__dict__.update(self.__dict__)
        new.fixes = {f: {q: tuple(t for t in rows if keep(t[0])) for q, rows in v.items()} for f, v in self.fixes.items()}
        new.citywide = False
        return new

    def start(self, q):
        return Left(self, q)

    def replay(self, order, q):
        """[(people hurt, KSI) a year each fix adds] in this order, and what's left on each crash."""
        left = self.start(q)
        return [left.add(f) for f in order], left

    def total(self, ids, q="mid"):
        """(people hurt, KSI) a year the fixes avoid together. Their order changes nothing."""
        rows, _ = self.replay(sorted(ids), q)
        return sum(r[0] for r in rows), sum(r[1] for r in rows)

    def order(self, ids, j, price, budget=None, conflicts=None):
        """ids, cheapest first per person avoided (j 0: hurt, 1: KSI) on what the fixes before it left, at the middle.
        A fix that adds no one there goes after the rest, the smallest rise first. With a budget or conflicts, a fix
        that adds no one is left out. With a budget, so is one that doesn't fit in what's left of it. With conflicts
        ({(fix, fix)}, both ways round), so is one that conflicts with a fix already in, or adds under FLOOR."""
        left, todo, out, spent = self.start("mid"), sorted(ids), [], 0.0
        floor = 1e-9 if conflicts is None else FLOOR[j]
        while todo:
            best = None
            for f in todo:
                if budget is not None and spent + price[f] > budget + 1e-6:
                    continue
                gain = left.gain(f)[j]
                key = (0, price[f] / gain, -gain, f) if gain > floor else (1, -round(gain, 9), price[f], f)
                if key[0] and (budget is not None or conflicts is not None):
                    continue
                if best is None or key < best:
                    best = key
            if best is None:
                break
            f = best[3]
            left.add(f)
            out.append(f)
            spent += price[f]
            todo = [x for x in todo if x != f and not (conflicts and (f, x) in conflicts)]
        return out

    def choose(self, ids, j, price, conflicts):
        """The fixes a stack takes from ids, in order: every step adds more than FLOOR, so no fix is in for nothing."""
        return self.order(ids, j, price, None, conflicts)


class Left(object):
    """What a growing stack leaves of each crash's KSI people (k) and other people hurt (o), at one estimate."""

    def __init__(self, count, q):
        n = count.n
        self.c, self.q, self.low = count, q, q == "low"
        self.k, self.o = [1.0] * n, [1.0] * n
        # each group's part: its picked fix's rank and share left, and the rises of its other fixes (low only)
        self.g = {g: ([NONE] * n, [1.0] * n, [1.0] * n, [1.0] * n, [1.0] * n) for g in count.names}

    def _changes(self, f):
        """(crash, its rank, picked KSI and other shares, rises) for every crash whose group's part f changes."""
        best, pk, po, rk, ro = self.g[self.c.group[f]]
        for i, a, b, r in self.c.fixes[f][self.q]:
            if r < best[i]:
                if self.low:
                    yield i, r, a, b, rk[i] * max(1.0, pk[i]), ro[i] * max(1.0, po[i])
                else:
                    yield i, r, a, b, 1.0, 1.0
            elif self.low and (a > 1 or b > 1):
                yield i, best[i], pk[i], po[i], rk[i] * max(1.0, a), ro[i] * max(1.0, b)

    def _others(self, g, i):
        a = b = 1.0
        for name, (_, pk, po, rk, ro) in self.g.items():
            if name != g:
                a *= pk[i] * rk[i]
                b *= po[i] * ro[i]
        return a, b

    def _net(self, f, dk, do):
        h, k = self.c.added[f][self.q] if self.c.citywide else (0.0, 0.0)
        return (dk + do) / self.c.years - h, dk / self.c.years - k

    def gain(self, f):
        """(people hurt, KSI) a year f would avoid on what's left. Changes nothing."""
        K, O, g = self.c.K, self.c.O, self.c.group[f]
        _, pk, po, rk, ro = self.g[g]
        dk = do = 0.0
        for i, _, a, b, x, y in self._changes(f):
            wk, wo = pk[i] * rk[i], po[i] * ro[i]
            if wk and wo:
                ok, oo = self.k[i] / wk, self.o[i] / wo
            else:
                ok, oo = self._others(g, i)
            dk += K[i] * (self.k[i] - ok * a * x)
            do += O[i] * (self.o[i] - oo * b * y)
        return self._net(f, dk, do)

    def add(self, f, crash=None):
        """The same, with f added to the stack. crash, a dict, takes each changed crash's (KSI, other people hurt)
        avoided over the years."""
        K, O, g = self.c.K, self.c.O, self.c.group[f]
        best, pk, po, rk, ro = self.g[g]
        dk = do = 0.0
        for i, r, a, b, x, y in list(self._changes(f)):
            best[i], pk[i], po[i], rk[i], ro[i] = r, a, b, x, y
            ok, oo = self._others(g, i)
            k, o = ok * a * x, oo * b * y
            if crash is not None:
                crash[i] = (K[i] * (self.k[i] - k), O[i] * (self.o[i] - o))
            dk += K[i] * (self.k[i] - k)
            do += O[i] * (self.o[i] - o)
            self.k[i], self.o[i] = k, o
        return self._net(f, dk, do)
