"""The Comfort Map's walking grade for a block: the 2010 Highway Capacity Manual's score for walking along a street, as a letter, and our rule on
narrow sidewalks. Pure functions: tools/travel/block-grades.py feeds them, and the map's page applies grade() in its own script.

The score is the 2010 HCM's pedestrian score for a street link, as written out in Huff and Liggett, "The Highway Capacity Manual's Method for
Calculating Bicycle and Pedestrian Levels of Service: the Ultimate White Paper" (UCLA Lewis Center and Institute of Transportation Studies, 2014),
p. 26, after NCHRP Report 616, chapter 8. Lower is calmer. It counts a sidewalk's width up to 10 feet only. One change from the manual: on a quiet
street the outside lane counts as wider until 200 cars an hour, where the manual stops at 160, so the score has no jump there.

OUR RULE, which comes from no study: a block whose sidewalk is UNDER_FT or more under the City plan's minimum can't get an A. It gets a B. Every other
letter stays. Our widths are whole feet and can be off by about 2 feet, so a gap of 1 or 2 feet may not be there, and it changes nothing.
"""
import math

CUTS = (2.0, 2.75, 3.5, 4.25, 5.0)   # the manual's cutoffs, A to F
LETTERS = "ABCDEF"
UNDER_FT = 3                         # ours: feet under the City plan's minimum where a block loses its A


def outside_width(curb_ft, lanes, parked_sides, sides):
    """Feet from the outside lane's inner edge to the parked cars or the curb, any bike lane included. Lanes past the outside one are 11 feet and a
    row of parked cars 8. sides: the directions of traffic between these curbs, 1 or 2. Held between 9 and 26 feet."""
    per_side = max(1.0, lanes / sides)
    return min(26.0, max(9.0, (curb_ft - 8.0 * parked_sides) / sides - 11.0 * (per_side - 1)))


def score(sidewalk_ft, width_ft, cars_hour, lanes, mph, parked=0.0, bike_ft=0.0):
    """The manual's score. cars_hour and lanes: the direction beside the sidewalk. width_ft: outside_width(). parked: the share of the curb with a
    parked car. bike_ft: bike lane beside the sidewalk."""
    lanes = max(1.0, lanes)
    wide = width_ft * max(1.0, 2 - 0.005 * cars_hour)
    beside = 10.0 if parked >= 0.25 else bike_ft
    walk = min(10.0, max(0.0, sidewalk_ft))
    room = wide + 0.5 * beside + 50 * parked + walk * (6.0 - 0.3 * walk)
    return 6.0468 - 1.2276 * math.log(max(1.0, room)) + 0.0091 * cars_hour / (4 * lanes) + 4 * (mph / 100) ** 2


def block_score(sidewalk_ft, curb_ft, lanes, sides, divided, parked, bike_ft, cars_both, mph, least_lane=0.0):
    """score() from a block's own figures. lanes: every lane between these curbs. divided: the City maps the street as two roadways and this is one,
    so cars_both, the whole street's traffic, covers the other roadway too, and cars park along one side of this one. least_lane: the outside lane is at least this wide, for drops()."""
    cars = cars_both / 2 if divided or sides == 2 else cars_both
    rows = (1 if divided else 2) if parked >= 0.1 else 0
    return score(sidewalk_ft, max(least_lane, outside_width(curb_ft, lanes, rows, sides)), cars, max(1, lanes / sides), mph, parked, bike_ft)


# What a calm street has, for main_cause(). Ours: about the middle of the blocks the manual gives an A in the weekday AM peak (42 cars an hour a
# direction, 19 mph, parked cars on 40% of the curb, an 11.4 foot outside lane), and the most sidewalk the score counts.
CALM = {"cars": 50.0, "mph": 20.0, "parked": 0.4, "sidewalk": 10.0, "lane": 11.5}
HEAVY = 300      # ours: cars an hour in each lane, 5 a minute, where traffic is called heavy
CAUSES = {"H": "heavy traffic", "T": "car traffic", "S": "fast traffic", "P": "few parked cars as buffer", "L": "cars close to sidewalk", "W": "narrow sidewalk"}


def drops(sidewalk_ft, curb_ft, lanes, sides, divided, parked, bike_ft, cars_both, mph):
    """{cause: how much calmer the block would score with that one input as on a calm street}, by block_score(). An input already as calm drops
    nothing. Parked cars count only where the curbs leave room for them beside a 9 foot lane. A missing bike lane isn't listed: it's worth a tenth of
    what parked cars are, so it never matters most."""
    b = dict(sidewalk_ft=sidewalk_ft, curb_ft=curb_ft, lanes=lanes, sides=sides, divided=divided, parked=parked, bike_ft=bike_ft, cars_both=cars_both, mph=mph)
    now, ways, rows = block_score(**b), 2 if divided or sides == 2 else 1, 1 if divided else 2
    fits = (curb_ft - 8.0 * rows) / sides - 11.0 * (max(1.0, lanes / sides) - 1) >= 9
    new = {"T": {"cars_both": min(cars_both, CALM["cars"] * ways)}, "S": {"mph": min(mph, CALM["mph"])},
           "P": {"parked": max(parked, CALM["parked"])} if fits else {}, "W": {"sidewalk_ft": max(sidewalk_ft, CALM["sidewalk"])}}
    out = {k: now - block_score(**{**b, **v}) for k, v in new.items()}
    out["L"] = now - block_score(**b, least_lane=CALM["lane"])
    return out


def main_cause(**b):
    """The cause whose input lowers the block most: the largest of drops(), with traffic named heavy from HEAVY."""
    d = drops(**b)
    k = max(d, key=d.get)
    lanes = max(1.0, b["lanes"] / b["sides"]) * (2 if b["divided"] or b["sides"] == 2 else 1)
    return "H" if k == "T" and b["cars_both"] / lanes >= HEAVY else k


def letter(s):
    """0 for A to 5 for F."""
    return sum(s > c for c in CUTS)


def under(width, least):
    """Feet a sidewalk is under the plan's minimum, 0 when it meets it, None where either isn't known."""
    return None if width is None or not least else max(0, least - width)


def grade(hcm, width, least):
    """The letter the map shows, by OUR RULE."""
    if hcm is None:
        return None
    return 1 if hcm == 0 and (under(width, least) or 0) >= UNDER_FT else hcm
