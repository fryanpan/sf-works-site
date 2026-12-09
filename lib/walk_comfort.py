"""Walking comfort for the Comfort Map only: each corner's walking grade, A (calmest) to F, on the HCM 2010 pedestrian
Level of Service thresholds. Standard library only.

Bryan, 2026-12-08 (docs/decisions/street-safety.md in sf-works, "Walking comfort: out of routing, kept as a screening
layer" and "Walking comfort stays on the Comfort Map, as a Jensen-style grade"): "Can we bring back the walk comfort
score at intersections. Keep it in the map. ... But don't use it in the convenience framework" / "represent the score
as an index" / "Not as a comfort %" / "Jensen style grade sounds good", then "Don't need blocks. Just corners is
fine. We're only showing corners anyway." So this module is a display layer: only
tools/travel/comfort-map.py reads it. The convenience map and the trip layer (tools/travel/convenience-map.py,
tools/travel/residents-travel.py) count walks by time and must not import it; tools/travel/tests/
test_convenience_no_walk_comfort.py fails if they do.

WHAT FEEDS THE GRADE. Every crossing grade rests on survey ratings of filmed crossings and reads the crossed street's
traffic volume, speed and width and the crossing's infrastructure (its control and crosswalk marking):
  Corners   per street crossed (WalkCorners.crossing()): Jensen 2012's pedestrian crossing model (180 Danes rating 158
            crossings) on the crossed street's traffic and its crosswalk marking (OpenStreetMap, then SFMTA's
            continental crosswalks, tools/travel/crossing-markings.py); at a signal, lib/signal_comfort.py's HCM 2010
            pedestrian score (Petritsch et al. 2005, fitted to US walkers' ratings) on the crossed street's lanes,
            traffic, speed and width, with a seniors' walk-time term; at an all-way stop the better of the two
            (Bryan, 2026-12-04: "Stop signs should be closer to controlled crossings"). A corner's grade is the worst
            crossing a walk is charged there, going the easier way round the corner (corner_grades()).
The score has not been tested against injury locations or places residents flag (Bryan's 2026-12-08 ruling asks for
that check before it is relied on).

GRADES (WALK_GRADE_CUTS). Bryan, 2026-12-08: "Do what we were doing yesterday, but don't bother using a block model",
with corners showing HCM's A to F letter grade in place of a percent. The HCM 2010 pedestrian score grades A to F at
2.00, 2.75, 3.50, 4.25 and 5.00 (signal_comfort.GRADES): HCM 2010 Exhibit 18-4, as Huff and Liggett 2014 print the
correspondence (Table 2, from HCM 2010 Exhibit 17-4) and say intersection scores convert to grades by it
(https://www.lewis.ucla.edu/wp-content/uploads/sites/2/2014/09/HCM-BICYCLE-AND-PEDESTRIAN-LEVEL-OF-SERVICE-THE-ULTIMATE-WHITE-PAPER.pdf,
pp. 6-7 [primary — read 2026-12-08]; Exhibit 18-4 itself is in the sold HCM and unopened [unretrieved — verify]).
HCM 7th edition moved the signalized pedestrian bands to 1.50, 2.50, 3.50, 4.50, 5.50 (TxDOT TSP manual Table 14-3,
https://www.txdot.gov/manuals/des/tsp/chapter-14-multimodal-analysis/14-2-multimodal-analysis/14-2-1-pedestrian/14-2-1-1-hcm-and-related-software.html
[primary — read 2026-12-08 in research/notes/model-validation-2026-12/2026-12-08-walking-signal-alternatives.md]);
we grade on the 2010 edition, the one our score's equation comes from. Yesterday's model put every crossing on one share
scale (signal_comfort.share_from_score() for HCM scores), so each crossing's share is graded on those thresholds read
through that conversion (signal_cuts()): at a signal that is the HCM's own grade, lowered where older walkers can't
finish in the walk time; a crossing Jensen 2012 scores gets the HCM grade of the same share [inference — mine].

The map shows only the grade, never the share underneath it.

RECALIBRATED GRADES (RECAL_GRADE_CUTS). Bryan, 2026-12-09 (docs/decisions/street-safety.md in sf-works, "Walking
grades: keep HCM's, and add a recalibrated map beside it"): "Name this option HCM and then make another map of
recalibrated scores". So the cutoffs above are the set labelled "HCM" (GRADE_SETS["hcm"]), and a second set,
"Recalibrated" (GRADE_SETS["recal"]), sets each grade from walkers' own ratings, as lib/comfort.py sets each bike
facility's level from SF residents' answers. The map shows either set (?wgrade=recal); both are computed every build.
  The rule. Jensen 2012 (the crossings paper, https://trafitec.dk/wp-content/uploads/2023/07/158-Pedestrian-and-
  Bicycle-Level-of-Service-at-Intersections-Roundabouts-and-other-Crossings.pdf [primary — read 2026-12-09]) had 180
  Danes rate 158 filmed crossings on a six-point scale from very dissatisfied to very satisfied (abstract, p. 2; p. 9)
  and turns the model's split of the six levels into a grade by his "LEVEL OF SERVICE CRITERIA" (p. 16): "A
  "democratic" definition is used, meaning that if 50 percent or more are very satisfied then LOS is designated A. LOS
  is designated B if 50 percent or more are very or moderately satisfied and less than 50 percent are very satisfied.
  And so forth, ending up with a LOS F if 50 percent or more are very dissatisfied." So a crossing's grade is the
  level its median walker reaches: A very satisfied, B moderately satisfied, C a little satisfied, D a little
  dissatisfied, E moderately dissatisfied, F very dissatisfied (C to E filled in by his "and so forth"
  [inference — mine]).
  The band edges. His non-signalized crossing model (Figure 2, p. 12; XPED_ALPHA) is a cumulative logit, so the median
  walker reaches level k exactly where the utility U = -alpha_k, and there the share at least a little satisfied, the
  share this module grades, is logistic(alpha_ls - alpha_k). That puts the edges at 94.5% (A/B), 76.6% (B/C), 50.0%
  (C/D, the median walker at "a little satisfied" by construction), 25.5% (D/E) and 7.7% (E/F) (jensen_cuts()),
  which on the HCM scale (score_cuts("recal"), through signal_comfort's conversion) are 0.55, 1.79, 2.68, 3.49 and
  4.54. The edges are exact for a crossing Jensen 2012 scores. A signal's share comes from signal_comfort's conversion,
  whose spread is one Jensen level per HCM point (B = 1.33, the mean gap of these same intercepts) and whose level is
  anchored to CPBS's US walkers (66% comfortable at a PLTS 2 crossing; signal_comfort.py docstring, 2): reading
  Jensen's uneven gaps onto it is ours [inference — mine]. The HCM's lowest possible signal score (its constant plus
  one lane's width term, about 1.28) is above the A edge, so no signal crossing grades A on this set.
  The HCM's own fit, as a check. The HCM 2010 pedestrian models are linear regressions on the A to F grades walkers
  gave, turned into numbers (Huff and Liggett 2014, pp. 7 and 59, https://www.lewis.ucla.edu/wp-content/uploads/sites/
  2/2014/09/HCM-BICYCLE-AND-PEDESTRIAN-LEVEL-OF-SERVICE-THE-ULTIMATE-WHITE-PAPER.pdf [primary — read 2026-12-09]), so
  the score is the grade the average walker would give; the HCM 7th edition's one-point signal bands (1.50 to 5.50,
  TxDOT TSP manual Table 14-3, cited above) round it to the nearest letter [inference — mine; the HCM 2010 grades'
  1 to 6 numbering is not printed in Huff and Liggett]. Those bands and the recalibrated edges agree to 0.04 points at
  3.49 vs 3.50 and 4.54 vs 4.50, but there they are one letter apart (C/D against D/E, D/E against E/F); the
  recalibrated A/B edge (0.55) is a point under the HCM 7th's (1.50), and its B/C (1.79) sits near the HCM 7th's A/B.
  So a signal score between 2.68 and 3.50 is C to the average US walker of Petritsch's sample and D to Jensen's median
  Dane on our conversion. The two sources
  disagree by about one letter; the recalibrated set follows Jensen's, because his is the one that publishes the split
  of ratings a share cutoff needs (the HCM publishes only the mean; signal_comfort.py docstring, 2).

WHERE THE GRADE COMES FROM (Bryan, 2026-12-09: "tool should show where the grade comes from and how each element in
the details affect the grade"). Each graded crossing carries "terms": its score on the HCM scale (score_from_share())
and a list of [input, points, value] whose points add to it, so the panel can say what each input adds or takes off.
At a signal (and an all-way stop graded on the signal score) the points are the HCM equation's own terms (constant,
lanes Fw, turning cars Fv, traffic times speed Fs, the wait for the walk Fdelay; signal_comfort.hcm_terms()), plus the
seniors' walk-time term, which lowers the share and so adds the score difference it makes. A Jensen 2012 crossing's
utility is linear and its share a logistic of it, so read back onto the HCM scale each of his terms is worth its
coefficient divided by the conversion's slope (SIGNAL.SHARE_B): his base condition (a walker on a sidewalk at an
unmarked crossing with no traffic) folded with the conversion's level, the crossed street's traffic, and a marked
crosswalk's gain over an unmarked one, times the chance the leg is marked. Traffic takes what is left of
the score, which is exactly Jensen's traffic term where the marking is all or nothing and the volume counted; where a
leg's marking is a chance or the street's volume is its class's spread (expected_share()), it also carries the small
difference averaging makes [inference — mine].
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
# The share at or above which a crossing takes A, B, C, D and E; under the last is F. The HCM 2010 pedestrian LOS
# score thresholds (HCM 2010 Exhibit 18-4: A <= 2.00, B to 2.75, C to 3.50, D to 4.25, E to 5.00, F above; docstring,
# GRADES) read through signal_comfort.share_from_score() at full precision, so a signal score exactly on a threshold
# takes the better grade (lib/tests/test_comfort_convenience_waits.py).
WALK_GRADE_CUTS = [SIGNAL.share_from_score(top) for top, _g in SIGNAL.GRADES]
# The legend's plain-words gloss of each grade.
GRADE_GLOSS = ["Calmest to cross", "Calm", "Fair", "Stressful for some", "Stressful for most", "Hardest to cross"]


# RECALIBRATED GRADES (docstring): the share at or above which a crossing takes A to E on Jensen 2012's rule, the level
# its median walker reaches, logistic(alpha_ls - alpha_k) on XPED_ALPHA (jensen_cuts(); lib/tests/test_walk_grade_sets.py).
RECAL_GRADE_CUTS = [0.945, 0.766, 0.500, 0.255, 0.077]
# The two grade sets the map can show, by the key its URL uses (?wgrade=recal), and their labels.
GRADE_SETS = {"hcm": WALK_GRADE_CUTS, "recal": RECAL_GRADE_CUTS}
GRADE_SET_LABEL = {"hcm": "HCM", "recal": "Recalibrated"}
_ACTIVE = ["hcm"]   # the set grade() uses when none is named (grade_set())


@contextlib.contextmanager
def grade_set(name, net=None):
    """Grade with GRADE_SETS[name] inside the block. net's street-grade cache (WalkCorners.street_read()) holds grades,
    so each set keeps its own: the active set's cache is put aside on the way in and restored on the way out."""
    GRADE_SETS[name]   # KeyError for an unknown set
    prev = _ACTIVE[0]
    keep = None
    if net is not None:
        keep = getattr(net, "_grade_caches", None)
        if keep is None:
            keep = net._grade_caches = {}
        keep[prev] = net._street_cache
        net._street_cache = keep.get(name)
    _ACTIVE[0] = name
    try:
        yield
    finally:
        _ACTIVE[0] = prev
        if net is not None:
            keep[name] = net._street_cache
            net._street_cache = keep.get(prev)


def grade(share, name=None):
    """Grade index, 0 (A) to 5 (F), of a crossing's share on the named grade set's cuts (default the active set,
    "hcm" unless inside grade_set()); None for None."""
    if share is None:
        return None
    for k, cut in enumerate(GRADE_SETS[name or _ACTIVE[0]]):
        if share >= cut - 1e-12:
            return k
    return len(GRADES) - 1


def jensen_cuts():
    """RECALIBRATED GRADES: the shares at least a little satisfied where Jensen 2012's median walker reaches very,
    moderately and a little satisfied and a little and moderately dissatisfied, on his crossing model's intercepts."""
    return [1.0 / (1.0 + math.exp(-(XPED_ALPHA["ls"] - XPED_ALPHA[k]))) for k in ("vs", "ms", "ls", "ld", "md")]


def score_cuts(name):
    """The named set's cuts on the HCM scale, to two places, as the panel prints a crossing's band: the HCM 2010
    thresholds themselves for "hcm", the recalibrated shares through score_from_share() for "recal"."""
    if name == "hcm":
        return [t for t, _g in SIGNAL.GRADES]
    return [round(score_from_share(c), 2) for c in GRADE_SETS[name]]


def signal_cuts():
    """The HCM 2010 grade thresholds (signal_comfort.GRADES) as shares on signal_comfort's conversion."""
    return [SIGNAL.share_from_score(top) for top, _g in SIGNAL.GRADES]


def score_from_share(share):
    """A crossing's share read back onto the HCM 2010 pedestrian score scale, through signal_comfort's conversion
    (share_from_score()) run backwards: the score whose band is the crossing's grade (WHERE THE GRADE COMES FROM)."""
    s = min(1 - 1e-9, max(1e-9, share))
    return (SIGNAL.SHARE_A - SIGNAL.logit(s)) / SIGNAL.SHARE_B


def score_grade(score, name=None):
    """Grade index, 0 (A) to 5 (F), of a score on the HCM scale, as grade() gives the same crossing's share."""
    return grade(SIGNAL.share_from_score(score), name)


# ---- Jensen 2012, crossings. Figure 2, pedestrian, non-signalized intersections, crossing main road (p. 12). ----
# [primary — read 2026-11-29]. TRA is vehicles per second on the crossed road.
XPED_ALPHA = {"vs": -1.8957, "ms": -0.2380, "ls": 0.9503, "ld": 2.0246, "md": 3.4307}
XPED_WALK = {"separate path": 1.2059, "sidewalk": 0.8540, "roadway": -2.0599}
XPED_TRA = -5.1583
XPED_CF = {"zebra": 0.3957, "roadway": -0.3957}
CROSSWALK_DEFAULT = "roadway"   # a leg with no marking record is scored unmarked (MARKED CROSSWALKS below)
# A street this big reads as stopped at a corner only at an all-way stop (crossing_model()).
BIG_LANES, BIG_VPH = 3, 1000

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
        net._grade_caches = None
        net._streets_at = None
        net._cont_share = None
        if getattr(net, "_sig", None) is None:
            net._sig = SIGNAL.Inputs(net)
        return net

    def with_changes(self, *a, **kw):
        new = super().with_changes(*a, **kw)
        new._street_cache = None   # street grades read this network's traffic
        new._grade_caches = None   # and so do each grade set's (grade_set())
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
        "uncontrolled"."""
        if p in self.signal:
            return "signal"
        app = [k for k in self.at[p] if not self.walk_role[k] and (k, p) not in self.outbound]
        st = [k for k in app if (k, p) in self.stopped]
        if app and len(st) == len(app):
            return "all_way"
        return "side_stop" if st else "uncontrolled"

    def all_way(self, p):
        """Every block bringing cars into corner p faces a stop sign."""
        return all((k, p) in self.stopped or (k, p) in self.outbound for k in self.at[p] if not self.walk_role[k])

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
        crossing_today(): {"control" "signal", "stop" or "none", "share", "hcm_wait_s", ...}. At a signal,
        lib/signal_comfort.py's score; a stopped street (every approach of g here faces a stop sign or leaves the
        corner, unless it is BIG_LANES lanes and BIG_VPH an hour at a corner that isn't an all-way stop) has share None
        here; otherwise Jensen 2012's share. Only stairways, paths or car-free blocks crossed: share None."""
        if p in self.signal:
            if all(self.walk_role[k] for k in g) or self.no_cars(g):
                return {"control": "signal", "share": None, "hcm_wait_s": None}
            return dict(SIGNAL.score(self, j, p, g), control="signal", hcm_wait_s=None)
        lanes, v, src = self.crossed_volume(g)
        v0 = v if self.base is None else self.base.crossed_volume(g)[1]
        if self.no_cars(g):
            return {"control": "none", "share": None, "hcm_wait_s": None}
        if all((k, p) in self.stopped or (k, p) in self.outbound for k in g) and not (
                lanes >= BIG_LANES and v0 is not None and v0 >= BIG_VPH and not self.all_way(p)):
            return {"control": "stop", "share": None, "hcm_wait_s": None, "lanes": lanes}
        if v is None:
            return {"control": "none", "share": None, "hcm_wait_s": None}
        W = CALM.LANE_FT * lanes + CALM.PARK_FT
        wait = CALM.hcm_delay(v, W / CALM.WALK_FPS + CALM.WALK_TS)
        if self.has_markings:
            f, msrc = self.marked(g, p)
        else:
            f, msrc = (1.0 if CROSSWALK_DEFAULT == "zebra" else 0.0), "default"
        s = f * ped_crossing(v, "sidewalk", "zebra", self.level) + (1 - f) * ped_crossing(v, "sidewalk", "roadway", self.level)
        out = {"control": "none", "share": s, "hcm_wait_s": round(wait, 1), "marked": f, "marked_src": msrc}
        if src != "figure":
            out.update(vph=round(v, 1), vol_src=src)
        return out

    def signal_terms(self, sig, share):
        """WHERE THE GRADE COMES FROM, for a crossing graded on signal_comfort.score()'s result sig with final share."""
        sc = score_from_share(share)
        return {"model": "signal", "score": round(sc, 3), "pts": [
            ["base", round(SIGNAL.HCM_CONST, 4), None],
            ["lanes", round(sig["Fw"], 4), sig["lanes"]],
            ["turns", round(sig["Fv"], 4), round(sig["turn_vph"])],
            ["traffic", round(sig["Fs"], 4), [round(sig["vph"]), round(sig["s85"], 1), round(sig["n15"])]],
            ["wait", round(sig["Fdelay"], 4), round(sig["delay_s"])],
            ["older", round(sc - sig["score"], 4), [round(sig["senior_cant"], 3), round(sig["width_ft"])]]]}

    def jensen_terms(self, p, g, share):
        """WHERE THE GRADE COMES FROM, for a crossing of street group g at corner p graded on Jensen 2012's share."""
        sc = score_from_share(share)
        if self.has_markings:
            f = self.marked(g, p)[0]
        else:
            f = 1.0 if CROSSWALK_DEFAULT == "zebra" else 0.0
        b = SIGNAL.SHARE_B
        # the starting point is an unmarked crossing with no traffic; a marked one takes off the zebra-to-roadway gap
        base = (SIGNAL.SHARE_A - XPED_ALPHA[self.level] - XPED_WALK["sidewalk"] - XPED_CF["roadway"]) / b
        mk = -f * (XPED_CF["zebra"] - XPED_CF["roadway"]) / b
        _lanes, v, src = self.crossed_volume(g)
        return {"model": "crossing", "score": round(sc, 3), "pts": [
            ["base", round(base, 4), None],
            ["traffic", round(sc - base - mk, 4), None if v is None else round(v)],
            ["marked", round(mk, 4), round(f, 3)]], "vol_src": src}

    def crossing_today(self, j, p, g):
        """One walking crossing of street group g at corner p, arriving on block j, scored on its own, with its grade:
        a signal keeps its HCM share (model "signal"); a crossing with no control and a stopped side street take Jensen
        2012's share (model "crossing", expected over the class's volumes where the crossed street has no figure); an
        all-way stop takes the better grade of the signal model's share with no wait and no seniors' term and the
        same crossing's Jensen share (Bryan, 2026-12-04). A crossing of only stairways or paths, or a stopped group
        whose legs only leave the corner, keeps grade None."""
        out = self.crossing_model(j, p, g)
        if out["control"] == "signal":
            sh = out.get("share")
            return dict(out, corner_control="signal", model="signal", grade=grade(sh),
                        terms=None if sh is None else self.signal_terms(out, sh))
        if not [k for k in g if not self.walk_role[k]] or self.no_cars(g) or \
                (out["control"] == "none" and out.get("share") is None):
            return dict(out, grade=None)
        if out["control"] == "stop":
            if all((k, p) in self.outbound for k in g if not self.walk_role[k]):
                return dict(out, grade=None)
            ctl = "all_way" if self.corner_control(p) == "all_way" else "side_stop"
        else:
            ctl = "uncontrolled"
        base = dict(out, corner_control=ctl)
        sh = self.expected_share(lambda: self.jensen_share(j, p, g), g)
        if "marked" not in base:
            f, msrc = self.marked(g, p) if self.has_markings else (0.0, "default")
            base.update(marked=f, marked_src=msrc)
        gj = grade(sh)
        if ctl == "all_way":   # as at a signal, never below the same crossing with no control
            sig = SIGNAL.score(self, j, p, g, all_way=True)
            gs = grade(sig["share"])
            win = "signal" if gj is None or gs <= gj else "crossing"
            return dict(base, share=sig["share"] if win == "signal" else sh, signal=sig, model=win,
                        grade=gs if win == "signal" else gj, signal_grade=gs, jensen_grade=gj,
                        terms=self.signal_terms(sig, sig["share"]) if win == "signal" else self.jensen_terms(p, g, sh))
        return dict(base, share=sh, model="crossing", grade=gj, terms=None if sh is None else self.jensen_terms(p, g, sh))

    def crossing(self, j, p, g):
        """One walking crossing of street group g at corner p, arriving on block j: crossing_today()'s figures with
        the street's one grade at the corner (ONE SCORE PER STREET), its own riding along as today_grade."""
        out = self.crossing_today(j, p, g)
        keys = {self._street_key(k) for k in g if not self.walk_role[k]}
        if not keys:
            return out
        v = [self.street_read(p, key) for key in sorted(keys) if key in self.corner_streets(p)]
        v = [x for x in v if x[0] is not None]
        if not v:
            return dict(out, grade=None, today_grade=out.get("grade"), terms=None)
        top = max(v, key=lambda x: x[0])   # the read that sets the street's grade gives its terms
        return dict(out, grade=top[0], today_grade=out.get("grade"), terms=top[1])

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
        """(street_grade(), the terms of the first read with that grade, or None)."""
        if self._street_cache is None:
            self._street_cache = {}
        ck = (p, key)
        if ck not in self._street_cache:
            streets = self.corner_streets(p)
            g = streets.get(key)
            s = (None, None)
            if g:
                others = [k for kk, v in streets.items() if kk != key for k in v]
                if others:
                    j = max(others, key=lambda k: (self.mot(k), -k))
                    reads = [g] + [tuple(a) for a in CALM.street_arms(list(g), self.pairs) if tuple(a) != g]
                    v = [self.crossing_today(j, p, x) for x in reads]
                    v = [(x["grade"], x.get("terms")) for x in v if x.get("grade") is not None]
                    if v:
                        s = max(v, key=lambda x: x[0])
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
    rest of its street's legs where the arm alone has no grade or reads as stopped, and with the leg straight across
    where the street changes name there. A move between two wedges of the corner takes the better of its two ways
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
                if reread:
                    k2 = straight_across(arm, legs_, bear, p)
                    if k2 is not None and B["name"][k2] != name:
                        c2 = net.crossing(j, p, tuple(arm) + (k2,))
                        if c2.get("grade") is not None or gr is None:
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
