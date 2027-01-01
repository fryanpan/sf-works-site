"""Walking comfort for the Comfort Map only: each corner's walking grade, A (calmest) to F, each crossing graded by
its own model's rule. Standard library only.

Bryan, 2026-12-08 (docs/decisions/street-safety.md in sf-works, "Walking comfort: out of routing, kept as a screening
layer" and "Walking comfort stays on the Comfort Map, as a Jensen-style grade"): "Can we bring back the walk comfort
score at intersections. Keep it in the map. ... But don't use it in the convenience framework" / "represent the score
as an index" / "Not as a comfort %" / "Jensen style grade sounds good", then "Don't need blocks. Just corners is
fine. We're only showing corners anyway." So this module is a display layer: only
tools/travel/comfort-map.py reads it. The convenience map and the trip layer (tools/travel/convenience-map.py,
tools/travel/residents-travel.py) count walks by time and must not import it; tools/travel/tests/
test_convenience_no_walk_comfort.py fails if they do.

ONE SCALE FOR EVERY CROSSING. Bryan, 2026-12-09 (docs/decisions/street-safety.md in sf-works, "Walking grades
comparable across control types"): "We want values comparable across control types". So every crossing takes
lib/signal_comfort.py's HCM 2010 pedestrian score (Petritsch et al. 2005, fitted to US walkers' ratings) on the
crossed street's lanes, traffic, speed and turning cars, graded on the HCM 2010 cutoffs: A up to 2.00, B to 2.75, C to
3.50, D to 4.25, E to 5.00, F above (HCM_CUTS; Huff and Liggett 2014, Table 2, from HCM 2010 Exhibit 17-4,
https://www.lewis.ucla.edu/wp-content/uploads/sites/2/2014/09/HCM-BICYCLE-AND-PEDESTRIAN-LEVEL-OF-SERVICE-THE-ULTIMATE-WHITE-PAPER.pdf,
pp. 6-7 [primary — read 2026-12-08]). A score exactly on a cutoff takes the better grade. Only the delay term and the
seniors' step depend on the control:
  Signal       the wait for the walk, and our seniors' walk-time points (65+ walkers too slow to finish in the
               measured or median measured walk time, counted as rating F and weighted by the 65+ share of residents
               within a quarter mile; signal_comfort.py docstring, 3).
  All-way stop no wait (delay 0) and no seniors' term (signal_comfort.py docstring, 6).
  Side stop    ("side_stop": the street crossed is the stopped approach at a two-way stop) the same as an all-way stop:
               its cars stop at the sign, so the walker doesn't wait for a gap in them.
  Beacon       ("beacon": an active flashing beacon or lighted crosswalk, lib/signal_sets.py BEACON_TYPES, across a
               street whose cars don't stop) graded as an uncontrolled crossing, below, its wait grade included. A
               beacon stands at a marked crosswalk, so its legs with no marking record count as marked for the
               drivers' yield rate, 0.80 at a rapid flashing beacon and the marking's rate at any other (DRIVERS
               YIELDING); a leg OSM tags unmarked stays unmarked.
  Otherwise    ("uncontrolled": the street crossed has no signal and its cars face no stop sign, the free street at a
               two-way stop among them) the HCM's own wait for a gap in traffic with drivers yielding
               (signal_comfort.py docstring, 7 and 8), and the older walkers' wait (OLDER WALKERS, below).
DRIVERS YIELDING. Bryan, 2026-12-09 (docs/decisions/street-safety.md in sf-works): "Study rates are fine -- for
crosswalks at stop signs and signals, of course there should be higher rates than that." So the wait for a gap, at an
uncontrolled or beacon crossing only, is HCM 2010 Chapter 19's delay with drivers yielding at US field studies' rates
(signal_comfort.py docstring, 8; not SF counts): 0.45 on a leg with a plain marked crosswalk, 0.55 on a marked leg at
a corner DataSF g9zy-srvv lists as continental where the street crossed is posted 30 mph or less, 0.80 at a
rectangular rapid flashing beacon (rrfb, lib/signal_sets.py RRFB_TYPES), and 0.10 on a leg with no marking; a crossing
with no record on any leg takes 0.25, our assumption (Bryan, 2026-12-10: "Use 25%"; marked_rate(), yield_mix()).
"Marked" is MARKED CROSSWALKS' reading of each leg (OpenStreetMap's crossing
tags, then g9zy-srvv's continental corners); a crossing with no record on any leg is labelled "unknown"
(yield_marked()). A signal (the wait for the walk) and a stopped street (no wait) never take these rates.
LANES. The lanes term counts the lanes at the crosswalk itself, turn lanes and bus lanes included, where
tools/travel/crossing-lanes.py could count them from OpenStreetMap (lanes_at, load_lanes()), else SFMTA's count for the
block. The traffic, the street's width and every wait stay on the blocks' own figures.
STOP SIGNS. A read of a street whose legs mix approaches that face a stop sign with ones that don't is read on the legs
whose cars don't stop (gap_legs()), so the stopped approach's traffic never sets a wait for a gap, however busy
the street (Bryan, 2026-12-09: "for crosswalks at stop signs and signals, of course there should be higher rates").
Legs that only lead away from the corner face no sign: a street of BIG_LANES lanes and BIG_VPH an hour read on those
alone, at a corner that isn't an all-way stop, isn't stopped, so its traffic still sets a wait (busy_outbound()).
NO MARKED CROSSWALK AT A STOP SIGN. Bryan, on the walking grade there (docs/decisions/bike-network.md in sf-works):
"Lower one letter". So crossing a street whose cars stop (corner_control "all_way" or "side_stop") grades one letter
worse where street photos confirm it has no marked crosswalk (no_crosswalk, load_no_crosswalk()), and never worse than
the same crossing would grade with no stop sign, its score and its wait for a gap at SIGNAL.YIELD_UNMARKED. One letter
is our choice: we found no study that measures it at a stop sign, and Montgomery County, Maryland sets a similar drop
by judgment. A crossing with no photo, or whose photos can't settle it, keeps its grade, since having no record of a crosswalk
doesn't show there isn't one. "terms" then carries "no_crosswalk" and the letter before the drop, "score_grade".
THE WAIT GRADE. Bryan, 2026-12-09 (docs/decisions/street-safety.md in sf-works, "Add HCM wait grade"): "Grade each
uncontrolled crossing at the worse of its score and its grade on the HCM's wait scale, once the cutoffs are read from
the HCM." So an uncontrolled or beacon crossing also takes the HCM's pedestrian grade at a two-way stop by average delay per
pedestrian, on the same all-ages gap wait dp the score's delay term uses (OLDER WALKERS): A up to 5 s, B to 10, C to 20, D to 30, E to 45, F
over 45 (WAIT_CUTS), and its grade is the worse of that and its score's band. A wait exactly on a cutoff takes the
better grade. "terms" carries both, "score_grade" and "wait_grade", and the wait it prints is rounded up to a tenth of a
second (shown_wait()), so a printed wait never sits on the better side of a cutoff from its grade.
OLDER WALKERS. Bryan, 2026-12-14, picked the option "Add slower walkers" (docs/decisions/street-safety.md in
sf-works): figure the gap wait at the 65+ speeds too, since a slower walker needs a longer gap, and fill the Older
residents row with it. So at an
uncontrolled or beacon crossing the wait that is graded, and that sets the score's delay term, is the all-ages wait:
the HCM's wait at 3.5 ft/s for the share of residents within a quarter mile under 65, and at Asher et al.'s 65+ mean
speeds (2.95 ft/s for men, 2.62 for women) for the share 65 and over (signal_comfort.py docstring, 9)
[inference — mine]. "terms" carries "wait65" and "wait_all", each rounded up to a tenth as shown_wait() rounds; the
"gap" row keeps the wait at 3.5 ft/s and its points, and the "older" row the points the all-ages wait adds, so the rows
still add to the score.
Jensen 2012's crossing model no longer grades any crossing; the method note keeps it as a check on the ranking.
A corner's grade is the worst crossing a walk is charged there, going the easier way round the corner
(corner_grades()). The grade describes how a crossing feels to walk; it is not an injury predictor (Bryan,
2026-12-09, docs/decisions/street-safety.md in sf-works, "Comfort is not an injury predictor").

WHERE THE GRADE COMES FROM (Bryan, 2026-12-09: "tool should show where the grade comes from and how each element in
the details affect the grade"). Each graded crossing carries "terms": {"model", "score" on that model's own scale,
"pts" [[input, points, value]] adding to the score}: the HCM equation's own terms (constant, lanes Fw, turning cars
Fv, traffic times speed Fs, the delay Fdelay, keyed "wait" at a signal or all-way stop and "gap" where the walker
waits for a gap; signal_comfort.hcm_terms()) and the seniors' points (signal_comfort.py docstring, 3); a lower score
is calmer. The seniors' value is [share of 65+ residents who can't finish, width ft, seconds to cross (None with no
walk phase), 65+ share of residents within a quarter mile, and "citywide" where nobody lives that close and SF's share
stands in].

The map shows only the grade and these scores, never a share.
"""
import collections
import contextlib
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import calm as CALM  # noqa: E402
import comfort  # noqa: E402
import signal_comfort as SIGNAL  # noqa: E402

GRADES = ["A", "B", "C", "D", "E", "F"]
# The legend's plain-words gloss of each grade.
GRADE_GLOSS = ["Calmest to cross", "Calm", "Fair", "Stressful for some", "Stressful for most", "Hardest to cross"]


# ---- Jensen 2012, crossings. Figure 2, pedestrian, non-signalized intersections, crossing main road (p. 12). ----
# [primary — read 2026-11-29]. TRA is vehicles per second on the crossed road.
XPED_ALPHA = {"vs": -1.8957, "ms": -0.2380, "ls": 0.9503, "ld": 2.0246, "md": 3.4307}
XPED_WALK = {"separate path": 1.2059, "sidewalk": 0.8540, "roadway": -2.0599}
XPED_TRA = -5.1583
XPED_CF = {"zebra": 0.3957, "roadway": -0.3957}
CROSSWALK_DEFAULT = "roadway"   # a leg with no marking record is scored unmarked (MARKED CROSSWALKS below)
# busy_outbound(): a street this big whose legs only lead away from a corner isn't stopped there
BIG_LANES, BIG_VPH = 3, 1000

# EACH MODEL'S OWN GRADE (docstring): the HCM 2010 cutoffs, a score at or under each taking A to E (lower is calmer),
# and Jensen's edges on his utility, a score at or over each taking A to E (higher is calmer): -alpha_k for very,
# moderately and a little satisfied and a little and moderately dissatisfied.
HCM_CUTS = [top for top, _g in SIGNAL.GRADES]
JENSEN_CUTS = [-XPED_ALPHA[k] for k in ("vs", "ms", "ls", "ld", "md")]
# THE WAIT GRADE (docstring): the HCM's pedestrian grade at a two-way stop by average delay per pedestrian, a wait in
# seconds at or under each cutoff taking A to E. Main Roads Western Australia, Application and Technical Guidelines for
# Pedestrian Crossing Facilities (D24#590607, August 2025), section 5.9, Table 5-2 "Level of service criteria for
# pedestrian delay", p. 19: "d≤5", "5 < d ≤ 10", "10 < d ≤ 20", "20 < d ≤ 30", "30 < d ≤ 45", "d > 45", "Source: Highway
# Capacity Manual, 2010", for "Give Way or Stop controlled intersections (which also applies to mid-block pedestrian
# crossings)",
# https://mainroads.wa.gov.au/globalassets/technical-commercial/technical-library/road-and-traffic-engineering/traffic-management/pedestrian-and-cycling-facilities/application-and-technical-guidelines-for-pedestrian-crossing-facilities.pdf
# [secondary — verify]. The same bands are Table 20, "Recommended HCM pedestrian Level of Service (LOS) criteria for
# unsignalized crossing delay", in Rouphail et al., FHWA-RD-98-107 (1998), p. 32 ("<5", 5-10, 10-20, "20-30", "30-45",
# ">45"), https://www.fhwa.dot.gov/publications/research/safety/pedbike/98107/98107.pdf [primary — read 2026-12-09].
# HCM 2010 p. 19-36, Step 6: "Exhibit 19-2 lists LOS criteria for pedestrians at TWSC intersections based on pedestrian
# delay" [primary — read 2026-12-09]; the exhibit itself, on the chapter's opening pages, unretrieved — verify.
WAIT_CUTS = [5.0, 10.0, 20.0, 30.0, 45.0]
# The one model's label, cutoffs and direction, as meta.json carries them for the panel (ONE SCALE FOR EVERY CROSSING).
MODELS = {"signal": {"label": "Highway Capacity Manual 2010", "cuts": HCM_CUTS, "calmer": "lower"}}


def hcm_grade(score):
    """Grade index, 0 (A) to 5 (F), of an HCM 2010 pedestrian score; None for None."""
    if score is None:
        return None
    for k, cut in enumerate(HCM_CUTS):
        if score <= cut + 1e-12:
            return k
    return len(GRADES) - 1


def gap_wait_grade(delay_s):
    """Grade index, 0 (A) to 5 (F), of a pedestrian's average wait for a gap, seconds, on the HCM's two-way stop
    cutoffs (WAIT_CUTS); None for None."""
    if delay_s is None:
        return None
    for k, cut in enumerate(WAIT_CUTS):
        if delay_s <= cut + 1e-12:
            return k
    return len(GRADES) - 1


def shown_wait(delay_s):
    """A wait for a gap as the panel carries it: rounded up to a tenth of a second, so it grades as the wait itself
    does (gap_wait_grade(shown_wait(d)) == gap_wait_grade(d))."""
    return math.ceil(delay_s * 10 - 1e-9) / 10.0


def jensen_grade(u):
    """Grade index, 0 (A) to 5 (F), of a utility on Jensen 2012's crossing model: the level its median walker reaches
    (JENSEN'S RULE); None for None."""
    if u is None:
        return None
    for k, cut in enumerate(JENSEN_CUTS):
        if u >= cut - 1e-12:
            return k
    return len(GRADES) - 1


def jensen_utility(share, level="ls"):
    """U on Jensen's crossing model for a share at `level` or better (share = logistic(alpha_level + U))."""
    s = min(1 - 1e-12, max(1e-12, share))
    return math.log(s / (1.0 - s)) - XPED_ALPHA[level]


MARKINGS = os.path.join(os.path.dirname(HERE), "data", "extract", "crossing-markings", "crossing-markings.json")


def ped_crossing(vph, walk="sidewalk", crosswalk="roadway", level="ls"):
    """Share at least a little satisfied crossing a road without a signal or stop, vph vehicles an hour on it."""
    u = XPED_WALK[walk] + XPED_TRA * vph / 3600.0 + XPED_CF[crosswalk]
    return comfort.share(XPED_ALPHA, u, level)


def load_markings(path=MARKINGS):
    """tools/travel/crossing-markings.py's legs, continental corners and no-turn-on-red signals."""
    import json
    with open(path, encoding="utf-8") as f:
        return json.load(f)   # fail loudly: without it every leg would read unmarked


LANES = os.path.join(os.path.dirname(HERE), "data", "extract", "crossing-lanes", "crossing-lanes.json")


def load_lanes(B, path=LANES):
    """{(corner, block): lanes at the crosswalk} from tools/travel/crossing-lanes.py's file, for a network's blocks B.
    Fails loudly where a row's block doesn't end at its corner, which means streets.json changed under the file."""
    import json
    with open(path, encoding="utf-8") as f:
        rows = json.load(f)["rows"]
    ix = {c: i for i, c in enumerate(B["cnn"])}
    off = [r for r in rows if r[1] not in ix or r[0] not in (B["a"][ix[r[1]]], B["b"][ix[r[1]]])]
    if off or not rows:
        raise ValueError("%d of %d rows in %s don't fit streets.json, such as %s: rerun tools/travel/crossing-lanes.py" % (len(off), len(rows), path, off[:3]))
    return {(r[0], ix[r[1]]): r[2] for r in rows}



CROSSWALK_PHOTOS = os.path.join(os.path.dirname(HERE), "data", "field-checks", "crosswalk-photos.json")


def load_no_crosswalk(B, path=CROSSWALK_PHOTOS):
    """{(corner, block)}: the legs of every crossing the photos show has no marked crosswalk, for a network's blocks B
    (NO MARKED CROSSWALK AT A STOP SIGN). Fails loudly where a row doesn't name all of its street's blocks at its
    corner, which means streets.json changed under the file."""
    import json
    with open(path, encoding="utf-8") as f:
        rows = json.load(f)["rows"]
    at = collections.defaultdict(set)
    for i, name in enumerate(B["name"]):
        for p in {B["a"][i], B["b"][i]}:
            at[p, name].add(B["cnn"][i])
    off = [(r["at"], r["street"]) for r in rows
           if r["answer"] not in ("marked", "not marked", "can't tell") or not r["blocks"] or set(r["blocks"]) != at[r["corner"], r["street"]]]
    if off or not rows:
        raise ValueError("%d of %d rows in %s don't fit streets.json, such as %s" % (len(off), len(rows), path, off[:3]))
    ix = {c: i for i, c in enumerate(B["cnn"])}
    return {(r["corner"], ix[c]) for r in rows if r["answer"] == "not marked" for c in r["blocks"]}


class WalkCorners(comfort.ComfortNetwork):
    """A ComfortNetwork that also scores walking crossings. Made from one with attach(); with_changes() keeps the
    class, so a time-of-day network scores its corners too.

    MARKED CROSSWALKS (Bryan, 2026-12-01: "Are SFMTA's striping records available from DataSF? If so, let's use
    them."). Jensen 2012's crossing model scores a "zebra" (+0.3957) or "roadway" (-0.3957) crossing. Each leg's
    marking comes from tools/travel/crossing-markings.py: OpenStreetMap's crossing nodes first; a leg with no OSM node,
    at a corner DataSF g9zy-srvv lists as continental where no tagged leg is marked, reads as marked with the chance
    OSM's tags give at such corners (continental_share()) [inference — mine: the row says one leg is marked, not
    which]; any other leg is unmarked. A crossing of several legs takes the mean of its legs' values. OSM's marked
    crossing is read as Jensen's zebra [inference — mine].

    ONE SCORE PER STREET (Bryan, 2026-12-04, "One per street"): each street at a corner takes one grade, the worst of
    its crossing read on all its legs together and on each arm alone, arriving on the busiest other leg."""

    @classmethod
    def attach(cls, net, markings=True):
        """net, a lib/comfort.py ComfortNetwork, turned into a WalkCorners in place (and returned). markings: True
        reads MARKINGS, a dict uses it, None scores every leg unmarked."""
        net.__class__ = cls
        m = load_markings() if markings is True else (markings or {})
        net.leg_marked = {(k, p): v for k, p, v in m.get("legs", ())}
        net.continental = set(m.get("continental_nodes", ()))
        net.ntor = set(m.get("ntor_signal_nodes", ()))   # read by signal_comfort.score()
        net.marked_corners = {p for (k, p), v in net.leg_marked.items() if v}
        net.has_markings = bool(markings)
        net._street_cache = None
        net._streets_at = None
        net._cont_share = None
        if getattr(net, "_sig", None) is None:
            net._sig = SIGNAL.Inputs(net)
        return net

    def with_changes(self, *a, **kw):
        new = super().with_changes(*a, **kw)
        new._street_cache = None   # street grades read this network's traffic
        cut, off, c = set(kw.get("slow_on", ())), set(kw.get("slow_off", ())), kw.get("slow_cut_mph", 0.0)
        if cut or off:   # a new Slow Street's counted speeds drop at its signals too
            import copy
            sig = copy.copy(self._sig)
            sig.v85 = [v if v is None else max(0.0, v - c) if i in cut else v + c if i in off else v
                       for i, v in enumerate(self._sig.v85)]
            new._sig = sig
        return new

    # ---- the corner ----
    def no_cars(self, g):
        """Every block of group g that isn't a stairway or path is closed to every vehicle: crossing it is crossing a
        path."""
        rest = [k for k in g if not self.walk_role[k]]
        return bool(rest) and all(k in self.car_free and self.car_free[k][0] == 0 for k in rest)

    def corner_control(self, p):
        """"signal", "all_way" (every block bringing cars in faces a stop sign), "side_stop" (some do) or
        "uncontrolled". A crossing's own control (crossing_today()) is finer: at a side-stop corner, crossing a stopped
        street is "side_stop" and crossing the free street "uncontrolled" (or "beacon")."""
        if p in self.signal:
            return "signal"
        app = [k for k in self.at[p] if not self.walk_role[k] and (k, p) not in self.outbound]
        st = [k for k in app if (k, p) in self.stopped]
        if app and len(st) == len(app):
            return "all_way"
        return "side_stop" if st else "uncontrolled"

    def busy_outbound(self, g, p):
        """No leg of street group g faces a stop sign at corner p and it is BIG_LANES lanes and BIG_VPH an hour (on the
        base network's traffic) at a corner that isn't an all-way stop: legs that only lead away, such as a ramp or a
        one-way street, don't count as stopped (docstring, STOP SIGNS)."""
        lanes, v, _src = self.crossed_volume(g)
        v0 = v if self.base is None else self.base.crossed_volume(g)[1]
        return not any((k, p) in self.stopped for k in g) and lanes >= BIG_LANES and v0 is not None and \
            v0 >= BIG_VPH and not self.all_way(p)

    def gap_legs(self, p, g):
        """g without its legs whose cars face a stop sign at p, where g mixes them with legs bringing cars in that
        don't (docstring, STOP SIGNS); g itself otherwise."""
        car = [k for k in g if not self.walk_role[k] and (k, p) not in self.outbound]
        st = [k for k in car if (k, p) in self.stopped]
        if not st or len(st) == len(car):
            return g
        return tuple(k for k in g if k not in st)

    def all_way(self, p):
        """Every block bringing cars into corner p faces a stop sign."""
        return all((k, p) in self.stopped or (k, p) in self.outbound for k in self.at[p] if not self.walk_role[k])

    lanes_at = None      # {(corner, block): lanes at the crosswalk, both halves of a divided street}: load_lanes(), set by comfort-map.py

    no_crosswalk = frozenset()   # {(corner, block)} photos show unmarked: load_no_crosswalk(), set by comfort-map.py

    def lanes_crossed(self, p, legs):
        """The most lanes any arm of the street has at corner p: lanes_at where it has the arm, else the blocks' own."""
        at = self.lanes_at or {}
        return max(next((at[p, k] for k in arm if (p, k) in at), sum(self.B["lanes"][k] for k in arm)) for arm in SIGNAL.street_arms(self, legs))

    def crossed_volume(self, g):
        """(lanes, two-way vehicles an hour or None, source) of a crossed street group: calm.arm_lanes_volume() on
        the traffic figures ("figure"), else on the volume its blocks are scored on (mot(), "class"). Stairways and
        paths carry no cars: a group of only those has no volume."""
        lanes, v = CALM.arm_lanes_volume(self.B, g, self.pairs, self.vol)
        if v is not None:
            return lanes, v, "figure"
        fb = {k: self.mot(k) for k in g if not self.walk_role[k]}
        if not fb:
            return lanes, None, None
        return lanes, CALM.arm_lanes_volume(self.B, g, self.pairs, fb)[1], "class"

    def marked(self, g, p):
        """(share of the legs of g at corner p with a marked crosswalk, source "osm", "continental" or "none")."""
        vals, srcs = [], set()
        for k in g:
            if (k, p) in self.leg_marked:
                vals.append(self.leg_marked[(k, p)]); srcs.add("osm")
            elif p in self.continental and p not in self.marked_corners:
                vals.append(self.continental_share()); srcs.add("continental")
            else:
                vals.append(0.0); srcs.add("none")
        src = "osm" if "osm" in srcs else ("continental" if "continental" in srcs else "none")
        return sum(vals) / float(len(vals)), src

    def yield_marked(self, g, p):
        """(share of the legs of g at corner p taken as marked for the drivers' yield rate, mark): DRIVERS YIELDING
        in the docstring. marked() per leg, except that at a beacon corner a leg with no marking record counts as
        marked, since a beacon stands at a marked crosswalk; a leg OSM tags unmarked stays unmarked. mark: "marked"
        (every leg), "unmarked" (no leg marked, at least one known), "unknown" (no leg has a record:
        signal_comfort.YIELD_NO_RECORD), "continental" (no tagged leg marked, an untagged one at a g9zy-srvv continental corner) or "part"
        (some legs marked)."""
        beacon = p in getattr(self, "beacon", ())
        vals, srcs = [], []
        for k in g:
            if self.has_markings and (k, p) in self.leg_marked:
                v, src = float(self.leg_marked[(k, p)]), "osm"
            elif self.has_markings and p in self.continental and p not in self.marked_corners:
                v, src = self.continental_share(), "continental"
            else:
                v, src = 0.0, "none"
            if beacon and src != "osm":
                v, src = 1.0, "beacon"
            vals.append(v); srcs.append(src)
        f = sum(vals) / float(len(vals)) if vals else 0.0
        if all(x == "none" for x in srcs):
            mark = "unknown"
        elif "continental" in srcs and not any(v > 0 for v, x in zip(vals, srcs) if x == "osm"):
            mark = "continental"
        elif f >= 1 - 1e-9:
            mark = "marked"
        elif f <= 1e-9:
            mark = "unmarked"
        else:
            mark = "part"
        return f, mark

    def marked_rate(self, g, p):
        """(drivers' yield rate on a marked leg of g at corner p, its kind) (DRIVERS YIELDING): "rrfb" at a rapid
        flashing beacon corner, "continental" at a corner DataSF g9zy-srvv lists as having a continental crosswalk
        when the street crossed is posted signal_comfort.CONTINENTAL_MAX_MPH or less, else "plain"."""
        if p in getattr(self, "rrfb", ()):
            return SIGNAL.YIELD_RRFB, "rrfb"
        mph = max([self.B["mph"][k] for k in g if not self.walk_role[k]] or [0])
        if self.has_markings and p in self.continental and mph <= SIGNAL.CONTINENTAL_MAX_MPH:
            return SIGNAL.YIELD_CONTINENTAL, "continental"
        return SIGNAL.YIELD_MARKED, "plain"

    def yield_mix(self, g, p):
        """(the drivers' yield rates over g's legs at corner p as signal_comfort.gap_wait_s() takes them,
        [(share of legs, My)], and the rate on its marked legs): the marked share of yield_marked() at marked_rate(),
        the rest at YIELD_UNMARKED; a crossing with no record on any leg, all at YIELD_NO_RECORD."""
        f, mark = self.yield_marked(g, p)
        my, _kind = self.marked_rate(g, p)
        if mark == "unknown":
            return [(1.0, SIGNAL.YIELD_NO_RECORD)], my
        return [(f, my), (1.0 - f, SIGNAL.YIELD_UNMARKED)], my

    def continental_share(self):
        """The share marked among OSM-tagged uncontrolled legs at the corners g9zy-srvv lists where no other tagged leg
        is marked: the chance an untagged leg at such a corner is the continental one."""
        if self._cont_share is None:
            n_marked = collections.Counter(p for (k, p), m in self.leg_marked.items() if m)
            v = [m for (k, p), m in self.leg_marked.items() if p in self.continental and p not in self.signal
                 and (k, p) not in self.stopped and (k, p) not in self.outbound and n_marked[p] - m == 0]
            self._cont_share = sum(v) / float(len(v)) if v else 1.0
        return self._cont_share

    def jensen_share(self, j, p, g):
        """Jensen 2012's non-signalized walking share for crossing street group g at corner p, its marking mixing his
        zebra and roadway terms; None when the group carries no cars."""
        _lanes, v, _src = self.crossed_volume(g)
        if v is None:
            return None
        if self.has_markings:
            f, _ = self.marked(g, p)
            return f * ped_crossing(v, "sidewalk", "zebra", self.level) + (1 - f) * ped_crossing(v, "sidewalk", "roadway", self.level)
        return ped_crossing(v, "sidewalk", CROSSWALK_DEFAULT, self.level)

    def crossing_model(self, j, p, g):
        """_crossing_model() with "wait_s", the walker's wait at the corner from lib/corner_waits.py
        (signal_comfort.walker_wait_s()), the wait the convenience map charges for the same crossing."""
        return dict(self._crossing_model(j, p, g), wait_s=SIGNAL.walker_wait_s(self, p, g))

    def _crossing_model(self, j, p, g):
        """One walking crossing of street group g at corner p, arriving on block j, before the control rules of
        crossing_today(): {"control" "signal", "stop" or "none", "hcm_wait_s", ...}. At a signal,
        lib/signal_comfort.py's score() figures ("graded_score" None where only paths or car-free blocks are crossed);
        a stopped street (every approach of g here faces a stop sign or leaves the corner) has
        share None here; otherwise "share", Jensen
        2012's share at least a little satisfied. Only stairways, paths or car-free blocks crossed: share None."""
        if p in self.signal:
            if all(self.walk_role[k] for k in g) or self.no_cars(g):
                return {"control": "signal", "graded_score": None, "hcm_wait_s": None}
            return dict(SIGNAL.score(self, j, p, g), control="signal", hcm_wait_s=None)
        lanes, v, src = self.crossed_volume(g)
        if self.no_cars(g):
            return {"control": "none", "share": None, "hcm_wait_s": None}
        # stairways and paths bring no cars, so they never count as an approach without a stop sign (corner_control()
        # and corner_streets() leave them out too)
        if all((k, p) in self.stopped or (k, p) in self.outbound for k in g if not self.walk_role[k]) and \
                not self.busy_outbound(g, p):
            return {"control": "stop", "share": None, "hcm_wait_s": None, "lanes": lanes}
        if v is None:
            return {"control": "none", "share": None, "hcm_wait_s": None}
        W = CALM.LANE_FT * lanes + CALM.PARK_FT
        wait = SIGNAL.gap_wait_s(W, v, lanes, self.yield_mix(g, p)[0])   # DRIVERS YIELDING
        if self.has_markings:
            f, msrc = self.marked(g, p)
        else:
            f, msrc = (1.0 if CROSSWALK_DEFAULT == "zebra" else 0.0), "default"
        s = f * ped_crossing(v, "sidewalk", "zebra", self.level) + (1 - f) * ped_crossing(v, "sidewalk", "roadway", self.level)
        out = {"control": "none", "share": s, "hcm_wait_s": round(wait, 1), "marked": f, "marked_src": msrc}
        if src != "figure":
            out.update(vph=round(v, 1), vol_src=src)
        return out

    def signal_terms(self, sig, score_key="graded_score", gap=False):
        """WHERE THE GRADE COMES FROM, for a crossing graded on signal_comfort.score()'s result sig: the HCM terms and
        the seniors' points, adding to sig[score_key]. gap: the delay is the wait for a gap, keyed "gap"."""
        return {"model": "signal", "score": round(sig[score_key], 3), "pts": [
            ["base", round(SIGNAL.HCM_CONST, 4), None],
            ["lanes", round(sig["Fw"], 4), sig["lanes"]],
            ["turns", round(sig["Fv"], 4), round(sig["turn_vph"])],
            ["traffic", round(sig["Fs"], 4), [round(sig["vph"]), round(sig["s85"], 1), round(sig["n15"])]],
            ["gap" if gap else "wait", round(sig["Fdelay"], 4), shown_wait(sig["delay_s"]) if gap else round(sig["delay_s"])],
            ["older", round(sig[score_key] - sig["score"], 4), [round(sig["senior_cant"], 3), round(sig["width_ft"]),
                                                                None if sig.get("walk_time_s") is None
                                                                else round(sig["walk_time_s"]),
                                                                round(sig.get("senior_share", SIGNAL.SENIOR_SHARE), 3)]
                                                               + (["citywide"] if sig.get("senior_share_src", "citywide")
                                                                  == "citywide" else [])]]}

    def jensen_terms(self, p, g, u):
        """WHERE THE GRADE COMES FROM, for a crossing of street group g at corner p with utility u on Jensen 2012's
        crossing model: his base condition, the marked crosswalk's gain, and traffic taking the rest."""
        if self.has_markings:
            f = self.marked(g, p)[0]
        else:
            f = 1.0 if CROSSWALK_DEFAULT == "zebra" else 0.0
        base = XPED_WALK["sidewalk"] + XPED_CF["roadway"]   # a walker on a sidewalk at an unmarked crossing
        mk = f * (XPED_CF["zebra"] - XPED_CF["roadway"])
        _lanes, v, src = self.crossed_volume(g)
        return {"model": "crossing", "score": round(u, 3), "pts": [
            ["base", round(base, 4), None],
            ["traffic", round(u - base - mk, 4), None if v is None else round(v)],
            ["marked", round(mk, 4), round(f, 3)]], "vol_src": src}

    def crossing_today(self, j, p, g):
        """One walking crossing of street group g at corner p, arriving on block j, scored on its own, with its grade on
        the HCM 2010 score and cutoffs (ONE SCALE FOR EVERY CROSSING, model "signal"): at a signal with the wait for
        the walk and the seniors' points; across a street whose cars stop (an all-way stop, or the stopped approach
        at a side stop) with no wait; at a beacon or any other crossing with the HCM's wait for a gap with drivers
        yielding at the crossing's marking's rate (signal_comfort.score(gap=True, marked=...), DRIVERS YIELDING),
        graded at the worse of the score's band and the wait's (THE WAIT GRADE). A group mixing stopped and free approaches is read on its free legs
        (gap_legs()). A crossing of only stairways or paths, of a street with no volume, or a stopped group whose legs
        only leave the corner, keeps grade None."""
        if p not in self.signal:
            g = self.gap_legs(p, g)
        out = self.crossing_model(j, p, g)
        if out["control"] == "signal":
            sc = out.get("graded_score")
            return dict(out, corner_control="signal", model="signal", grade=hcm_grade(sc),
                        terms=None if sc is None else self.signal_terms(out))
        if not [k for k in g if not self.walk_role[k]] or self.no_cars(g) or \
                (out["control"] == "none" and out.get("share") is None):
            return dict(out, grade=None)
        if out["control"] == "stop":
            if all((k, p) in self.outbound for k in g if not self.walk_role[k]):
                return dict(out, grade=None)
            ctl = "all_way" if self.corner_control(p) == "all_way" else "side_stop"
        else:
            ctl = "beacon" if p in getattr(self, "beacon", ()) else "uncontrolled"
        base = dict(out, corner_control=ctl)
        if "marked" not in base:
            f, msrc = self.marked(g, p) if self.has_markings else (0.0, "default")
            base.update(marked=f, marked_src=msrc)
        # the cars of a stopped street stop (all-way or side stop): no wait, scored as at an all-way stop
        gap = ctl in ("uncontrolled", "beacon")
        ym = None
        if gap:   # DRIVERS YIELDING: the wait for a gap with drivers yielding at the crossing's marking's rate
            f, mark = self.yield_marked(g, p)
            ym, my = self.yield_mix(g, p)
            # the rate its marked legs take; a crossing with none takes the unmarked rate, or with no record
            # on any leg the no-record rate
            mk = f > 0
            base.update(yield_marked=round(f, 3), yield_mark=mark,
                        yield_rate=my if mk else SIGNAL.YIELD_NO_RECORD if mark == "unknown" else SIGNAL.YIELD_UNMARKED,
                        yield_kind=self.marked_rate(g, p)[1] if mk else "none")
        sig = SIGNAL.score(self, j, p, g, all_way=not gap, gap=gap, marked=ym)
        grade, terms = hcm_grade(sig["graded_score"]), self.signal_terms(sig, gap=gap)
        if gap:
            # OLDER WALKERS: the all-ages wait, 65+ residents waiting for their own longer gap (docstring), sets the
            # wait grade and is the wait this cell carries, as the panel prints it
            base["hcm_wait_s"] = shown_wait(sig["wait_all_s"])
            # THE WAIT GRADE: the worse of the score's band and the HCM's grade for the wait for a gap, at a beacon
            # too now that the wait counts its drivers yielding (docstring, Beacon)
            wg = gap_wait_grade(sig["wait_all_s"])
            terms.update(score_grade=grade, wait_grade=wg, wait65=shown_wait(sig["senior_wait_s"]),
                         wait_all=shown_wait(sig["wait_all_s"]))
            grade = max(grade, wg)
        elif all((p, k) in self.no_crosswalk for k in g if not self.walk_role[k]):   # NO MARKED CROSSWALK AT A STOP SIGN
            free = SIGNAL.score(self, j, p, g, gap=True, marked=[(1.0, SIGNAL.YIELD_UNMARKED)])
            cap = max(hcm_grade(free["graded_score"]), gap_wait_grade(free["wait_all_s"]))
            base.update(marked=0.0, marked_src="photos")
            terms.update(score_grade=grade, no_crosswalk=True)
            grade = max(grade, min(grade + 1, cap))
        return dict(base, signal=sig, model="signal", grade=grade, terms=terms)

    def crossing(self, j, p, g):
        """One walking crossing of street group g at corner p, arriving on block j: the street's one grade at the
        corner (ONE SCORE PER STREET), with every figure of the read that sets it (its control, model, terms and
        inputs, so the label, the terms and the grade come from one classification), and this group's own grade
        riding along as today_grade. Where no read of the street is graded, crossing_today()'s figures, grade None."""
        out = self.crossing_today(j, p, g)
        keys = {self._street_key(k) for k in g if not self.walk_role[k]}
        if not keys:
            return out
        v = [self.street_read(p, key) for key in sorted(keys) if key in self.corner_streets(p)]
        v = [x for x in v if x[0] is not None]
        if not v:
            return dict(out, grade=None, today_grade=out.get("grade"), terms=None)
        top = max(v, key=lambda x: x[0])   # the read that sets the street's grade gives everything shown with it
        return dict(top[2], today_grade=out.get("grade"))

    def _street_key(self, k):
        """A car-free path is a street of its own at a corner, apart from the same name open to cars beyond it."""
        key = self.B["name"][k] or "#%d" % k
        return key + " (car-free)" if self.car_free_path(k) else key

    def corner_streets(self, p):
        """{street key: tuple of legs} at corner p, stairways and paths left out."""
        if self._streets_at is None:
            self._streets_at = {}
        if p not in self._streets_at:
            g = collections.defaultdict(list)
            for k in sorted(set(self.at[p])):
                if not self.walk_role[k] and self.B["a"][k] != self.B["b"][k]:
                    g[self._street_key(k)].append(k)
            self._streets_at[p] = {key: tuple(v) for key, v in sorted(g.items())}
        return self._streets_at[p]

    def street_grade(self, p, key):
        """The one grade for crossing street `key` at corner p: the worst of its read on all its legs and on each
        arm alone, arriving on the busiest other leg (None: no read is graded)."""
        return self.street_read(p, key)[0]

    def street_read(self, p, key):
        """(street_grade(), the terms of the first read with that grade, that read's crossing_today() figures), or
        (None, None, None)."""
        if self._street_cache is None:
            self._street_cache = {}
        ck = (p, key)
        if ck not in self._street_cache:
            streets = self.corner_streets(p)
            g = streets.get(key)
            s = (None, None, None)
            if g:
                others = [k for kk, v in streets.items() if kk != key for k in v]
                if others:
                    j = max(others, key=lambda k: (self.mot(k), -k))
                    reads = [g] + [tuple(a) for a in CALM.street_arms(list(g), self.pairs) if tuple(a) != g]
                    v = [self.crossing_today(j, p, x) for x in reads]
                    v = [(x["grade"], x.get("terms"), x) for x in v if x.get("grade") is not None]
                    if v:
                        s = max(v, key=lambda x: x[0])   # the first read with the worst grade
            self._street_cache[ck] = s
        return self._street_cache[ck]


STRAIGHT_DEG = 30   # a leg continues an arm straight across a corner within this many degrees of opposite


def straight_across(arm, legs, bear, p):
    """The leg at corner p that continues the arm straight across the corner, its bearing within STRAIGHT_DEG of
    opposite the arm's, or None."""
    b0 = bear[(arm[0], p)][0]
    best = None
    for k in legs:
        if k in arm:
            continue
        d = abs((bear[(k, p)][0] - b0 + math.pi) % (2 * math.pi) - math.pi)
        off = math.degrees(math.pi - d)
        if off <= STRAIGHT_DEG and (best is None or off < best[0]):
            best = (off, k)
    return best[1] if best else None


def corner_grades(B, net, legs_at, bear, detail=None):
    """{corner: worst grade a walk is charged there} on the sided walking graph's geometry: legs_at {corner: legs
    sorted anticlockwise} (residents-travel.py corner_legs()), bear its leg_bearings(). Each leg is graded by its
    street's crossing (WalkCorners.crossing()) of its arm (a divided street's carriageways together), read with the
    rest of its street's legs where the arm alone has no grade or reads as stopped, and, where it still has none, with
    the leg straight across where the street changes name there. A move between two wedges of the corner takes the better of its two ways
    round, each by its worst leg crossed; an ungraded leg counts as the best. The corner's grade is the worst move's.
    detail, if given, gets {corner: {leg: [grade, control, charged]}}, charged meaning the leg sets some move's grade."""
    out = {}
    for p, legs_ in legs_at.items():
        m = len(legs_)
        leg_grade = {}
        for arm in CALM.street_arms(legs_, net.pairs):
            name = B["name"][arm[0]]
            others = [k for k in legs_ if k not in arm and B["name"][k] != name] or [k for k in legs_ if k not in arm]
            j = max(others, key=lambda k: (net.mot(k), -k)) if others else arm[0]
            gr, ctl = None, "path"
            if others:
                c = net.crossing(j, p, tuple(arm))
                gr, ctl = c.get("grade"), c["control"]
                street = tuple(k for k in legs_ if B["name"][k] == name)
                reread = c["control"] == "stop" or (gr is None and c["control"] == "none")
                if reread and set(street) != set(arm):
                    c = net.crossing(j, p, street)
                    gr, ctl = c.get("grade"), c["control"]
                    reread = c["control"] == "stop" or (gr is None and c["control"] == "none")
                # A stopped street with a grade of its own keeps it. Read with the leg across, a side street that ends at a
                # main street took the main street's grade under its own name (Boutwell at Bay Shore: F for A).
                if reread and gr is None:
                    k2 = straight_across(arm, legs_, bear, p)
                    if k2 is not None and B["name"][k2] != name:
                        c2 = net.crossing(j, p, tuple(arm) + (k2,))
                        gr, ctl = c2.get("grade"), c2["control"]
            for k in arm:
                leg_grade[k] = -1 if gr is None else gr
                if detail is not None:
                    detail.setdefault(p, {})[k] = [gr, ctl, False]
        worst = None
        for x in range(m):
            for y in range(m):
                if x == y:
                    continue
                wa = [legs_[(x + t) % m] for t in range(1, (y - x) % m + 1)]
                wb = [legs_[(x - t) % m] for t in range(0, (x - y) % m)]
                ga = max([leg_grade[k] for k in wa], default=-1)
                gb = max([leg_grade[k] for k in wb], default=-1)
                c = min(ga, gb)
                if c < 0:
                    continue
                worst = c if worst is None else max(worst, c)
                if detail is not None:
                    for k in (wa if ga <= gb else wb):
                        if leg_grade[k] == c:
                            detail[p][k][2] = True
        if worst is not None:
            out[p] = worst
    return out


def walk_why(legs, state):
    """Why a corner has no walking grade, from corner_grades()'s detail {leg: [grade, control, charged]}: a leg with a
    grade that never sets a move's grade can always be walked round ("go_round"); otherwise no leg is graded, for the
    crossing's reason (a stop on every approach, no traffic figure, a signal where only paths are crossed) or because
    only paths meet."""
    if any(v[0] is not None for v in legs.values()):
        return "go_round"
    ctl = {v[1] for v in legs.values()}
    if "stop" in ctl and state == "stop":
        return "all_way"
    for c, w in (("signal", "signal_paths"), ("none", "no_traffic"), ("stop", "stop")):
        if c in ctl:
            return w
    return "paths"
