"""Comfort on a bike left turn: the share of people comfortable making a left at a corner, from FHWA's Bicyclist
Intersection Safety Index left-turn model turned into a share, or two crossings where the rider turns in two stages.
Standard library only.

Bryan's ruling (docs/decisions/street-safety.md in sf-works, 2026-11-30, bike left turns): score left turns made
from the traffic lane with the FHWA Bike ISI left-turn model, turn the score into a share on the same anchor the HCM
signal crossings use, check it against ODOT's mixed-traffic left-turn table, charge no generic cost per turn, leave
right turns and through movements as they are, and where a street has a protected or two-stage left facility follow
ODOT: a two-stage left counts as two crossings. The background is research/notes/street-safety-2026-11/
2026-12-01-bike-turn-comfort-prior-work.mdx in sf-works.

1. THE BIKE ISI LEFT-TURN MODEL. Carter, Hunter, Zegeer, Stewart and Huang, "Pedestrian and Bicyclist Intersection
   Safety Indices: Final Report", FHWA-HRT-06-125 (2006), chapter 6, Table 16 "Final bike ISI models", Left Turn row,
   R2 = 0.80, https://www.fhwa.dot.gov/publications/research/safety/pedbike/06125/chapter6.cfm
   [primary — read 2026-11-30]:

       ISI = 1.100 + 0.025 MAINADT + 0.836 BL + 0.485 SIGNAL + 0.736 (MAINHISPD x BL) + 0.380 (LTCROSS x NOBL)
             + 0.200 PARKING

   Table 17 defines the variables: MAINADT "Main street traffic volume", ADT in thousands; BL "Bike lane presence",
   1 = BL or BLX (a bike lane, or one that crosses over), 0 = none or a wide curb lane, and NOBL its opposite; SIGNAL
   "Traffic signal at intersection"; MAINHISPD "Main street speed limit >=56 km/h" (35 mph; the page prints "<= 35
   mi/h", which the km/h figure beside it contradicts, so we read it as 35 mph or more); LTCROSS
   "Number of traffic lanes for cyclists to cross to make a left turn", assuming the rider starts in a right-side bike
   lane or on the right of the road; PARKING "On-street parking on main street approach". The main street is the
   approach the rider arrives on (Table 9 lists its left-turn lanes, turn radius and parking as the approach's). The
   index is a mean rating on the study's 1 to 6 scale, higher meaning less safe, fitted by linear regression to video
   ratings of perceived safety, and the published coefficients include a parking effect FHWA put in by hand from the
   behavioural model (the paragraph above Table 16). Two coefficients read against intuition, and we keep them as
   published: a bike lane raises the index (the rider must leave it to turn, and LTCROSS then no longer counts), and
   so does a signal.

   SF INPUTS for a left from block j at corner p onto block k:
     MAINADT    block j's two-way peak hour vehicles (signal_comfort.class_vph(): its own figure, else its class's
                median per lane times its lanes), divided by K_DAILY to a daily figure, in thousands.
     BL         the share of block j's directions with a Class II painted lane (comfort.facilities()), each direction
                scored on its own and the shares averaged, as signal_comfort.bike_score() averages the approach's
                facilities. A Class III route or no facility is NOBL.
     MAINHISPD  block j's posted limit is 35 mph or more.
     LTCROSS    block j's drive lanes in one direction (streets.json "dir") less one: on a street with one lane each
                way the rider is already in the lane they turn from [inference — mine]. Left-turn lanes aren't in the
                held data, so a block with one would count one lane short [unretrieved — verify].
     SIGNAL     p is in calm-inputs.json signal_nodes (DataSF ybh5-27n2), the set comfort.py treats as signals.
     PARKING    the parking census (DataSF 9ivs-nf5y, data/extract/walk-inputs) gives block j any curb spaces; with no
                census row, 1, since most SF blocks have curb parking [inference — mine].

2. SCORE TO SHARE [inference — mine]. The Bike ISI, like the HCM score, is a mean rating on six levels, so it goes
   through the conversion the HCM bicycle signal crossing uses (signal_comfort.bike_share_from_score(): the score
   CPBS's PLTS 2 sits at, 2.17, is 66% comfortable, and each point moves Jensen's bicycle crossing spacing, 1.40
   logits). The ISI asks about safety and the HCM about level of service, and the two scales were never fitted to each
   other; we read one point on each as one rating level.

3. TWO-STAGE LEFTS. ODOT's Analysis Procedures Manual v2, Chapter 14, pp. 14-18 to 14-19 (last updated
   07/2025), https://www.oregon.gov/odot/Planning/Documents/APMv2_Ch14.pdf [primary — read 2026-11-30]: "If bicyclists
   typically use a lower stress two-stage left turn maneuver ... then the BLTS is controlled by the appropriate
   intersection crossing criteria ... for each of the crossed roadways instead of the left turn criteria". So a
   two-stage left is two crossings: straight across the street turned onto (arriving on block j, as a straight move
   would cross it), then across the street the rider came along (arriving along the street turned onto), each scored
   by comfort.ComfortNetwork.crossing(), and the left's share is the lower. A crossing with no share (an all-way stop,
   no traffic figure) counts as 1, as the walking corner costs count it. SF's held data has no layer of two-stage
   turn boxes or protected intersections, so a direction riding a Class IV separated lane or a Class I path is taken
   to turn in two stages: a rider behind posts or a curb can't merge across to the left lane mid-block
   [inference — mine]. A painted lane, a route or no facility turns from the traffic lane.

4. THE ODOT CHECK. Exhibit 14-10, "BLTS Left Turn Lane Criteria", p. 14-19: prevailing speed or limit 25 mph or less
   gives BLTS 2, 3 and 4 for no lane, one lane and two or more lanes crossed; 30 mph gives 3, 4 and 4; 35 mph or more
   gives 4; any dual left-turn lane gives 4 (footnote 1), and "no lane crossed" covers shared through-left lanes and
   mixed traffic (footnote 2). odot_left() reads the approach's posted limit and LTCROSS; dual left lanes aren't in the
   held data. Rounded speeds between the table's rows go to the higher row (26 to 30 mph reads as 30). On SF's legal
   lefts from the lane the check is largely mechanical: 93% of approaches are posted 25 mph, so ODOT's level follows
   lanes crossed alone (rank correlation 0.989 on 2026-11-30).

5. U-TURNS aren't scored. Most of them are moves from one carriageway of a divided street onto the other, through
   the median opening.

6. THE STREET TURNED ONTO. A left crosses the near-side traffic of the street it turns onto, which the Bike ISI
   left-turn model doesn't read (its inputs are all the approach's). So with no signal, a left from the traffic lane
   takes the lower of its Bike ISI share and comfort.ComfortNetwork.crossing() for the street turned onto, arriving on
   the approach: the share crossing_shares() gives a straight move across that street (an all-way stop or a street
   with no traffic figure gives none, and the left keeps its ISI share). That crossing is charged only where the street
   turned onto has traffic to cross (crosses_onto()): a two-way street, a divided street (its near carriageway), or a
   one-way whose cars come toward the rider. A one-way flowing with the turn has none. At a signal the signal covers
   that crossing, so the ISI share stands (a correctness call made 2026-11-30).

7. LEFT-SIDE LANES. The bikeway data has no lane side, so a separated lane on the left of a one-way street, as on
   Fell, is scored as a two-stage left like any other separated lane, though a rider there can turn left directly.
"""
import signal_comfort as SIGNAL

# ---- FHWA-HRT-06-125, chapter 6, Table 16, Left Turn row. [primary — read 2026-11-30] ----
ISI_LEFT = {"const": 1.100, "MAINADT": 0.025, "BL": 0.836, "SIGNAL": 0.485, "MAINHISPD*BL": 0.736,
            "LTCROSS*NOBL": 0.380, "PARKING": 0.200}
HISPD_MPH = 35          # Table 17: MAINHISPD, "speed limit >=56 km/h"
K_DAILY = SIGNAL.CPBS_K  # peak hour share of daily traffic, the residential traffic layer's own K (0.0999)
TWO_STAGE = ("flex", "rigid")   # facilities taken to turn in two stages (docstring, 3) [inference — mine]

# ---- ODOT APM v2 Chapter 14, Exhibit 14-10. [primary — read 2026-11-30] ----
ODOT_LEFT = {25: (2, 3, 4), 30: (3, 4, 4), 35: (4, 4, 4)}


def isi_left(main_adt_k, bl, signal, hispd, ltcross, parking):
    """The Bike ISI for a left turn (Table 16). bl may be a fraction (the approach's directions with a lane)."""
    c = ISI_LEFT
    return (c["const"] + c["MAINADT"] * main_adt_k + c["BL"] * bl + c["SIGNAL"] * signal
            + c["MAINHISPD*BL"] * hispd * bl + c["LTCROSS*NOBL"] * ltcross * (1 - bl) + c["PARKING"] * parking)


def left_share(isi):
    """Share comfortable for a Bike ISI left-turn score (docstring, 2) [inference — mine]."""
    return SIGNAL.bike_share_from_score(isi)


def odot_left(mph, ltcross):
    """ODOT Exhibit 14-10's BLTS for a left from the traffic lane: 2 to 4."""
    row = 25 if mph <= 25 else 30 if mph <= 30 else 35
    return ODOT_LEFT[row][min(2, max(0, int(ltcross)))]


def approach_inputs(net, j, p):
    """The Bike ISI inputs for a left from block j at corner p, other than BL: {"main_adt_k", "signal", "hispd",
    "ltcross", "parking", "mph", "parking_src"}."""
    if getattr(net, "_sig", None) is None:
        net._sig = SIGNAL.Inputs(net)
    B = net.B
    adt_k = SIGNAL.class_vph(net, j) / K_DAILY / 1000.0
    tod = getattr(net, "tod_factor", None)   # a time of day's network (comfort.py with_changes(tod=True)): the ISI
    if tod is not None and tod[j] > 0:       # takes daily traffic, which the time of day doesn't change
        adt_k /= tod[j]
    rec = (net.walk_data or {}).get(B["cnn"][j])
    if rec is not None and rec.get("spaces") is not None:
        parking, psrc = (1 if rec["spaces"] > 0 else 0), "census"
    else:
        parking, psrc = 1, "assumed"
    mph = B["mph"][j]
    return {"main_adt_k": adt_k, "signal": 1 if p in net.signal else 0, "hispd": 1 if mph >= HISPD_MPH else 0,
            "ltcross": max(0, int(B["dir"][j]) - 1), "parking": parking, "mph": mph, "parking_src": psrc}


def two_stage(net, j, p, k, legs):
    """(share, [first crossing, second crossing]) of a two-stage left from block j onto block k at corner p (docstring,
    3). legs: the blocks at p. First across the street turned onto (its legs at p) arriving on j, then across the street
    ridden (its legs at p) arriving along the street turned onto: on its leg opposite k where there is one, else k."""
    B = net.B
    nk, nj = B["name"][k], B["name"][j]
    if nk and nj and nk != nj:
        g1 = tuple(x for x in legs if B["name"][x] == nk)
        g2 = tuple(x for x in legs if B["name"][x] == nj)
        j2 = next((x for x in g1 if x != k), k)
    else:
        g1, g2, j2 = (k,), (j,), k
    cross = getattr(net, "crossing_model", net.crossing)   # the FHWA model, never the simplified corner levels
    c1 = cross("bike", j, p, g1)
    c2 = cross("bike", j2, p, g2)
    s = min(1.0 if c1["share"] is None else c1["share"], 1.0 if c2["share"] is None else c2["share"])
    return s, [c1, c2]


def crosses_onto(net, p, k):
    """Whether a left onto block k at corner p crosses traffic on the street turned onto (docstring, 6): a two-way
    street, one carriageway of a divided street (the other carriageway is crossed), or a one-way whose cars come toward
    the rider (riding a contraflow lane out of p). A one-way flowing away from p, with the turn, has none."""
    if k in net.pairs or not net.one_way(k):
        return True
    return (k, p) not in net.outbound   # outbound: cars on k only leave p, so they flow with the rider


def left_turn(net, j, p, k, legs):
    """Everything about a left from block j onto block k at corner p (legs: the blocks at p): {"share", "how"
    ("traffic", "two_stage" or "mixed" where the approach's directions differ), "isi" (over the traffic-lane
    directions, None if none), "bl" (share of directions with a painted lane), "odot", "stages" (the two crossings
    where any direction turns in two stages), "onto" (the crossing of the street turned onto, at a corner with no
    signal, docstring 6), and approach_inputs()}. Each direction of the approach is scored on
    its own facility and the shares averaged (comfort.facilities())."""
    inp = approach_inputs(net, j, p)
    parts = net.facilities(j) or [(1.0, None)]
    onto = None
    if not inp["signal"] and crosses_onto(net, p, k):
        # the street turned onto's near-side traffic, crossed with no signal (docstring, 6)
        nk = net.B["name"][k]
        g = tuple(x for x in legs if net.B["name"][x] == nk) if nk and nk != net.B["name"][j] else (k,)
        onto = getattr(net, "crossing_model", net.crossing)("bike", j, p, g)
    share = isi_w = isi_sum = bl = 0.0
    stages = None
    hows = set()
    for f, fac in parts:
        if fac in TWO_STAGE:
            s, stages = two_stage(net, j, p, k, legs)
            hows.add("two_stage")
        else:
            b = 1 if fac == "lane" else 0
            isi = isi_left(inp["main_adt_k"], b, inp["signal"], inp["hispd"], inp["ltcross"], inp["parking"])
            s = left_share(isi)
            if onto is not None and onto["share"] is not None:
                s = min(s, onto["share"])
            isi_sum += f * isi
            isi_w += f
            bl += f * b
            hows.add("traffic")
        share += f * s
    out = dict(inp, share=share, how=hows.pop() if len(hows) == 1 else "mixed",
               isi=isi_sum / isi_w if isi_w else None, bl=bl, odot=odot_left(inp["mph"], inp["ltcross"]))
    if stages is not None:
        out["stages"] = stages
    if onto is not None:
        out["onto"] = onto
    return out
