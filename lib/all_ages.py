"""The convenience map's all-ages-and-abilities profile (--profile all-ages): the comfort tier held at 70%, and the
travel needs of two groups, kids and seniors, each routed and built on its own. Board task t-ZNyWj2bl9SZK.

    python tools/travel/convenience-map.py --profile all-ages --group kids --routes     # and --high, --nth, --paths (VM)
    python tools/travel/convenience-map.py --profile all-ages --group kids             # build its map.json
    ... the same for --group seniors
    python tools/travel/convenience-map.py --all-ages-compare                          # compare.json

Each group writes to out/convenience-map-all-ages/<group>/; out/convenience-map/ is unchanged. The Muni files are
read from the main run (SHARED), so a Muni trip's walk legs keep the default walking speed.

What each group changes, all set in ALL_AGES:
  SPEED   walking and riding speed on the flat.
  HILLS   walking time on a block scales with Tobler's hiking function at the block's grade, relative to the flat, so
          a group keeps its own flat speed. data/street-grades/grades.json holds unsigned grades only, so a block
          takes the mean of its uphill and downhill time.
  STEEP   a block whose steepest 100 ft is over steep_max_pct is not comfortable to walk (score 0).
  CROSS   an uncontrolled crossing of a street with two or more lanes in a direction, or a speed limit over
          cross_max_mph, is not comfortable to walk or ride across (share 0).
  REACH   a walk or ride longer than the group's farthest distance is no trip. Routing writes minutes, not feet, so
          the cap is applied in minutes at the group's flat speed: a hilly route reaches it sooner.

The headline (compare()) is, per trip type, the residents with a comfortable trip competitive with the car under the
default model, for kids, for seniors, and for both at once.
"""
import math
import os
import pathlib
import sys

# Sources: research/notes/street-safety-2026-11/2026-12-04-all-ages-mode-needs.md in sf-works (read 2026-12-04).
COMFORT_PCT = 70          # the tier is fixed at 70% in this profile (Bryan, 2026-12-04)
MILE_FT = 5280
ALL_AGES = {
    "kids": {
        # the note's section 1: school-aged children walk faster than the guideline speeds (TRR 2018), so kids walk at
        # the map's adult speed, WALK_FPM (270 ft a minute)
        "walk_fpm": None,
        # the note's section 6: Dessing et al. 2016, Dutch 8-12-year-olds, median 8.0 km/h door to door; range 4-8
        "ride_mph": 5.0,          # PLACEHOLDER: from a search summary, table not yet opened
        # the note's section 3: uncontrolled multi-lane or over 25 mph is a barrier (Plumert, Kearney and Cremer 2007;
        # the 25 mph cut is the note's inference from the simulator speeds)
        "cross_max_mph": 25,
        "cross_max_lanes_dir": 1,
        # the note's section 5: Watson and Dannenberg, CDC PCD 2008: "One mile ... to walk; 2 miles ... to bike"
        "walk_max_ft": 1.0 * MILE_FT,
        "ride_max_ft": 2.0 * MILE_FT,
        "tobler": True,           # the note's section 4: Tobler scaled to the group's speed
        "steep_max_pct": None,
    },
    "seniors": {
        # the note's section 1: 3.0 ft/s central (2.8 to 3.5): FHWA-HRT-05-100 Lesson 8, MUTCD 2009 4E.06
        "walk_fpm": 3.0 * 60,
        # the note's section 6: NACTO 2017 asks for "slower riding speeds" and gives no number, so seniors ride at
        # the map's RIDE_MPH
        "ride_mph": None,         # PLACEHOLDER: no published figure
        "cross_max_mph": None,
        "cross_max_lanes_dir": None,
        # the note's section 5: Watson et al. 2015 (CDC survey), 57% of adults 65+ call half a mile a reasonable walk
        "walk_max_ft": 0.5 * MILE_FT,
        "ride_max_ft": None,
        "tobler": True,           # the note's section 4
        # the note's section 4: 8.3%, PROWAG R304's curb ramp maximum, standing in for the grade seniors avoid (5 to none)
        "steep_max_pct": 8.33,
    },
}
GROUPS = tuple(ALL_AGES)
# Next, not yet modelled: curb ramps for seniors (DataSF ch9w-7kih, a corner passable only with a ramp scoring 60 or
# more), signal crossing time, benches and lighting (the note's sections 2 and 7).

OUT_NAME = "convenience-map-all-ages"
# read from the main run unchanged: Muni (R5), the place lists, the regional commutes and the assigned schools
SHARED = ["transit.json", "transit-only.json", "regional-work.json", "high-schools.json", "assigned-schools.json",
          "extra-places.json", "work-outside.json", "assigned.json", "muni-adjust.json", "muni-walk.json",
          "muni-legs.json"]


def tobler_kmh(s):
    """Tobler's hiking function: km/h at slope s (rise over run, signed)."""
    return 6.0 * math.exp(-3.5 * abs(s + 0.05))


def hill_factor(grade_pct):
    """Walking time on a block at an unsigned grade over its time on the flat: the mean of the uphill and downhill
    Tobler times, each relative to Tobler's flat speed."""
    s = abs(grade_pct) / 100.0
    flat = tobler_kmh(0.0)
    return 0.5 * (flat / tobler_kmh(s) + flat / tobler_kmh(-s))


class GroupComfort:
    """comfort.load()'s network with one group's STEEP and CROSS rules: such a block or crossing scores 0, so a
    comfortable route can't use it. Every other share is the network's."""

    def __init__(self, cnet, cfg, grades):
        self._cnet = cnet
        self.cfg = cfg
        self.steep = None
        if cfg["steep_max_pct"] is not None:
            self.steep = [c in grades and grades[c][1] > cfg["steep_max_pct"] for c in map(str, cnet.B["cnn"])]
        self.barriers = set()

    def __getattr__(self, name):
        return getattr(self._cnet, name)

    def score(self, i, mode):
        s = self._cnet.score(i, mode)
        return 0.0 if mode == "walk" and s is not None and self.steep is not None and self.steep[i] else s

    def barrier(self, g):
        """A crossed street group too wide or too fast for this group to cross without a control."""
        B, cfg = self._cnet.B, self.cfg
        ks = [k for k in g if not self._cnet.walk_role[k]]
        if not ks or cfg["cross_max_mph"] is None:
            return False
        return any(B["dir"][k] > cfg["cross_max_lanes_dir"] or B["mph"][k] > cfg["cross_max_mph"] for k in ks)

    def crossing(self, mode, j, p, g):
        out = self._cnet.crossing(mode, j, p, g)
        if out.get("control") == "none" and out.get("share") is not None and self.barrier(g):
            self.barriers.add((mode, p, tuple(g)))
            return dict(out, share=0.0, all_ages_barrier=True)
        return out


def load_grades(root):
    import json
    with open(os.path.join(root, "data", "street-grades", "grades.json"), encoding="utf-8") as f:
        return json.load(f)["blocks"]


def nets(RT, S, cnet, cfg, root, bike_wrap=None):
    """{"walk": Net, "bike": Net} for one group: GroupComfort under both, bike_wrap (the map's SignalsPass) over the
    bike one, and the walk Net's edge feet scaled by hill_factor() when the group has HILLS on."""
    import numpy as np
    grades = load_grades(root)
    gc = GroupComfort(cnet, cfg, grades)
    walk = RT.Net(S, gc, "walk")
    bike = RT.Net(S, bike_wrap(gc) if bike_wrap else gc, "bike")
    if cfg["tobler"]:
        cnn = [str(c) for c in S["blocks"]["cnn"]]
        f = np.array([hill_factor(grades[c][0]) if c in grades else 1.0 for c in cnn])
        per = 4 if walk.sides else 2
        blk = (walk.dst - walk.nn) // per
        walk.cost = walk.cost * f[blk]
    print("  all-ages: %d crossings closed, %s steep blocks" % (
        len(gc.barriers), "no" if gc.steep is None else sum(gc.steep)), file=sys.stderr, flush=True)
    return {"walk": walk, "bike": bike}


def caps(cfg, walk_fpm, ride_fpm):
    """{mode: longest minutes} for REACH, from the group's farthest distances at its flat speeds."""
    out = {}
    if cfg["walk_max_ft"]:
        out["walk"] = out["walk_c"] = cfg["walk_max_ft"] / walk_fpm
    if cfg["ride_max_ft"]:
        out["bike"] = out["bike_c"] = cfg["ride_max_ft"] / ride_fpm
    return out


def cap_minutes(d, cap):
    """d (routes.json, high.json or nth.json) with every minute over its mode's cap set to None, in place. A mode is
    a key named in cap; nth.json's "d" (place indexes, not minutes) is left alone."""
    def walk_list(x, c):
        if isinstance(x, list):
            return [walk_list(v, c) for v in x]
        return None if isinstance(x, (int, float)) and x > c else x

    def visit(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if k == "d":
                    continue
                if k in cap and isinstance(v, list):
                    o[k] = walk_list(v, cap[k])
                else:
                    visit(v)
    visit(d)
    return d


def setup(g, group):
    """--profile all-ages --group <group>: set the map module's speeds and tier (g is its globals()), point every
    output path under OUT at out/convenience-map-all-ages/<group>/, and link SHARED from the main run."""
    if group not in ALL_AGES:
        sys.exit("--group must be one of %s" % ", ".join(GROUPS))
    cfg = ALL_AGES[group]
    g["COMFORT_PCT"] = COMFORT_PCT
    if cfg["walk_fpm"]:
        g["WALK_FPM"] = cfg["walk_fpm"]
    if cfg["ride_mph"]:
        g["RIDE_MPH"] = cfg["ride_mph"]
        g["RIDE_FPM"] = cfg["ride_mph"] * 5280 / 60
    old = g["OUT"]
    new = pathlib.Path(g["ROOT"]) / "out" / OUT_NAME / group
    for k, v in list(g.items()):
        if isinstance(v, pathlib.Path) and v.parent == old:
            g[k] = new / v.name
    g["OUT"] = new
    new.mkdir(parents=True, exist_ok=True)
    for f in SHARED:
        if (old / f).exists() and not (new / f).exists():
            os.symlink(os.path.relpath(old / f, new), new / f)
    g["AA"] = dict(cfg, group=group, caps=caps(cfg, g["WALK_FPM"], g["RIDE_FPM"]))
    return g["AA"]


def headline(d, kinds, spread, competitive, school_cut=None, school_kinds=(), expected=False):
    """Per trip type of map.json d: {"of", "yes"} in residents (work: commuters, SF and regional; high school: SFUSD
    students), and per block the "ok" flags compare() joins on."""
    b = len(d["modes"])
    pop = d["pop"]
    out = {}
    for ki, (k, label) in enumerate(kinds):
        if k in spread:
            continue
        cut = school_cut if school_cut and k in school_kinds else competitive   # school trips at 2x, as on the map
        ok = [r[ki] is not None and r[ki][b] is not None and r[ki][b] <= cut + 1e-9 for r in d["rows"]]
        out[k] = {"label": label, "of": sum(p for p, r in zip(pop, d["rows"]) if r[ki]),
                  "yes": sum(p for p, o in zip(pop, ok) if o), "_ok": ok}
        if expected and k in d.get("headline", {}):
            # the default model counts each resident by how comfortable their own route is (the map's headline), not
            # by the 70% route alone; the groups keep the profile's 70% tier
            out[k]["yes"] = round(d["headline"][k])
    wi = [k for k, _l in kinds].index("work")
    ws, seen = {}, set()
    for g, r in zip(d["geoid"], d["rows"]):
        x = r[wi]
        if x is not None and g[:12] not in seen:
            seen.add(g[:12])
            ws[g[:12]] = (x[b + 1], x[b + 2])   # commuters, share
    out["work"] = {"label": "Work", "unit": "commuters", "of": round(sum(n for n, _s in ws.values())),
                   "yes": round(sum(n * s for n, s in ws.values())), "_bg": ws}
    h = d["school"]["high"]
    out["high"] = {"label": "High school", "unit": "SFUSD students", "of": round(sum(n or 0 for n in h["students"])),
                   "yes": round(sum(s * n for s, n in zip(h["share"]["best"], h["students"]) if s is not None and n)),
                   "_sh": h["share"]["best"], "_n": h["students"]}
    return out


def compare(read, root, kinds, spread, competitive, school_cut=None, school_kinds=()):
    """out/convenience-map-all-ages/compare.json: per trip type, the default model's headline and each group's, and
    "both": residents whose block is competitive for kids and for seniors (work and high school: the smaller of the
    two shares, per home block group or block)."""
    base = pathlib.Path(root) / "out"
    D = read(base / "convenience-map" / "map.json")
    G = {grp: read(base / OUT_NAME / grp / "map.json") for grp in GROUPS}
    for grp, x in G.items():
        if x["geoid"] != D["geoid"]:
            sys.exit("CHECK FAILED: %s map.json lists other blocks than the default" % grp)
    # default: everyone, each counted by how comfortable their own route is (the map's headline); default_70: the same
    # model held to the 70% route the groups use, so a group compares like for like
    H = {"default": headline(D, kinds, spread, competitive, school_cut, school_kinds, expected=True),
         "default_70": headline(D, kinds, spread, competitive, school_cut, school_kinds)}
    H.update({grp: headline(x, kinds, spread, competitive, school_cut, school_kinds) for grp, x in G.items()})
    pop = D["pop"]
    out = {"params": {grp: {k: v for k, v in cfg.items()} for grp, cfg in ALL_AGES.items()},
           "comfort_pct": COMFORT_PCT, "competitive": competitive, "kinds": {}}
    for k, h in H["default"].items():
        row = {"label": h["label"], "of": h["of"], "default": h["yes"], "default_70": H["default_70"][k]["yes"]}
        if "unit" in h:
            row["unit"] = h["unit"]
        for grp in GROUPS:
            row[grp] = H[grp][k]["yes"]
        kk, ss = H["kids"][k], H["seniors"][k]
        if k == "work":
            row["both"] = round(sum(n * min(s, ss["_bg"][bg][1]) for bg, (n, s) in kk["_bg"].items()))
        elif k == "high":
            row["both"] = round(sum(n * min(a, b) for a, b, n in zip(kk["_sh"], ss["_sh"], kk["_n"])
                                    if a is not None and b is not None and n))
        else:
            row["both"] = sum(p for p, a, b in zip(pop, kk["_ok"], ss["_ok"]) if a and b)
        out["kinds"][k] = row
    return out
