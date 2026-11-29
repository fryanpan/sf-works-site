#!/usr/bin/env python3
"""Two more outcomes per fix for the crash fix explorer, beside people hurt, KSI and car trips cut: calm routes (the
share of commute route length on stress 1 or 2 streets) and health (premature deaths avoided by the walking and biking
new trips add, WHO HEAT).

    python3 analysis/crash-profiles/outcomes.py    # after fix-reach.py and fix-map.py; writes out/crash-augment/profiles/outcomes.json

CALM ROUTES uses the Street Roles Map's measure and data (tools/street-roles/street-roles.py, site/data/street-roles/):
the share of commuter-feet, on each commute's fixed shortest route, that lie on blocks of stress LOW (2) or less, once for
bike commutes (half a mile to a 30-minute e-bike ride, commutes.json use.bike) and once for walking commutes (up to a
30-minute walk, use.walk). Bike stress today is streets.json's `today` (the Bike Comfort Index, or Mekuria, Furth and
Nixon's Table 4 where it has no score); walk stress is street-roles.py's walk_stress (Table 4 with no credit for a
bike facility). A block counts as calm only if its measured peak hour is under 100 motor vehicles, two-way (Bryan,
2026-11-28, docs/decisions/street-safety.md in sf-works): a block crash-profiles.py's traffic_tests() loads at 1 or
more (a measured peak of 100 or more: SFMTA's 2014 to 2019 AM and PM peak columns or a Telraam counter's April to
September median busiest hour; or, with no measured peak, a counted day of 1,130 or more; read from
tools/street-safety/hin-cut-through.py's corrected traffic layer, never SF-CHAMP, never a doubled one-direction count,
never a count from before a Slow Street opened on it) reads at least stress 3, for bikes unless it has a separated
bikeway today (cp.calm_cut()), for walking always. A block with no traffic count keeps its rating. Routes don't move: a fix changes the stress of blocks commuters already use, so this counts the route
length made calm, not trips that would reroute. A fix is credited only where it changes a block's stress by a rule
with a source, and only on the blocks its cost is priced on (fixes/reach.json):

  quick-build-separated-lane, curb-protected-bike-lane   every arterial, major and collector block (classcode 2-4,
        the arterial_collector_miles they are priced on) is bike stress 1: a separated bikeway is stress 1, as the
        Street Roles Map and School Trips count today's Class IV lanes [inference -- mine]. Walking: no change.
  connected-network-plan   the Biking and Rolling Plan's Separated, Car-free and Shared-use Path blocks (plan S, C, P,
        its 56.5 unbuilt separated miles) are bike stress 1, the map's rule. Walking: no change.
  ltn-cell-program-citywide   the blocks of fix-reach.py's candidate low-traffic cells take Table 4's low-traffic value
        for bikes and walking, min(today, mixed(.., low=True)), the map's rule for a filtered local street, and their
        counted traffic falls to FILTER_TRAFFIC's 0.68 (London's LTNs, Thomas and Aldred 2024's median; 0.54, their
        mean, is the high end in calm_high).
  street-hierarchy-through-network   every residential block off the through network (not a Muni street, not on the
        HIN) goes access-only: its rating stays and its counted traffic falls to 0.68, the LTN figure, since the record
        has no traffic figure of its own [inference -- mine]. Not priced, so it isn't ranked.
  slow-streets-network   cell blocks that are not a Slow Street today, with one lane a direction and posted 25 mph or
        less (the low-stress residential streets the record puts Slow Streets on), become stress 1 for bikes and walking
        (the map's Slow Street rule), and their counted traffic falls to 0.434 (SF's Slow Streets' 0.38 over SF's
        background 0.875, FILTER_TRAFFIC), at the fix's share_scale of 0.1 (the plan's 57.5 miles of the 575 in candidate cells), so a tenth
        of the full change.
  lane-reduction-road-diet   two-lane-a-direction arterial, major and collector blocks (dir 2, the two_lane class it
        is priced on) lose a lane a direction; the change in Table 4's rating from the old lanes to the new is taken
        off today's stress (never below 1). A centre turn lane isn't a through lane in Table 4 [inference -- mine].
  twenty-mph-every-street-state-law   every block posted over 20 mph is read at 20, the table's change taken off.
  lower-speed-limits   High Injury Network blocks not posted 20 and posted over 25 mph drop 5 mph (AB 43's step),
        the table's change taken off [inference -- mine].
Cell blocks are stress 1 or 2 in the Bike Comfort Index (that is how fix-reach.py picks them), so a filter's 2 to 1
doesn't count in this measure, a share at stress 2 or less. What counts is a counted block the cutoff holds at 3 whose
count the filter's own traffic cut brings under the line (a load under 1). Credit can fall only on counted blocks,
so filter_tested gives how many of the cells' blocks have a count. The filter rows overlap (the same cell blocks), so
their points don't add. A fix that changes lanes or speed leaves traffic as it is, so a
block the cutoff holds stays at 3 under it; a separated bikeway lifts the hold for bikes. Bike stress today is
the Bike Comfort Index's score, so a Table 4 drop is taken off a score on another scale [inference -- mine]. Blocks
are the same ones the cost is priced on, but a divided street's two carriageways are both credited while its miles
are priced once (fix-reach.py's miles_once), so the credited miles run above the priced ones (311 against 232
arterial and collector miles). Table 4 reads the posted limit as the traffic speed, as the map does; a limit lowered by signs alone may not move
traffic that far, so the speed-limit rows are the most those fixes give. Up to 25 mph is the table's lowest band, so a
fix lowering 25 mph streets to 20 (the 20 mph zones, the citywide default, vertical calming) changes no rating and gets
0. Every other fix changes no block's traffic, lanes, speed or bikeway, and has no calm-routes figure. The explorer
ranks on the mean of the bike and walk point changes [inference -- mine: the two windows weighted alike].

HEALTH is HEAT's physical activity model (WHO, HEAT v4.2, heat4.heatwalkingcycling.org, read 2026-11-28 [primary]):
all-cause mortality relative risk 0.89 (95% CI 0.83 to 0.96) at 168 minutes of walking a week at 5.3 km/h, ages 20
to 74, and 0.90 (0.87 to 0.94) at 100 minutes of cycling a week at 14 km/h, ages 20 to 64, linear below caps of 30%
and 45%, which a commuter's minutes stay under. HEAT's 2017 methods guide gives walking's reference speed as 4.8 km/h
(as an earlier SF Works session read Table 1, p. 30 [secondary -- verify]); v4.2's 5.3 km/h is used here, which gives
about 9% fewer walking minutes a trip. Steady state: HEAT's five-year build-up is left out, as the costs are a year's.
A fix's new walk and bike trips are its car trips cut times its mode shift mix (fixes/mode-shift.json, through
fix-map.json), each the shifted trip length fixes/traffic-lever.json gives (walk 0.5, 0.75, 1.0 miles; bike 2.0,
2.5, 3.0). Minutes a week over the reference minutes, times (1 - RR), times SF's death rate for the age range and
ADULT_SHARE (the share of the new trips made by people in it), gives deaths avoided a year. Death rates: CDPH deaths by
county of residence, 2024 (data.chhs.ca.gov, Death Profiles by County, read 2026-11-28 [primary]: 124, 231, 300, 615
and 1,024 at 25-34 to 65-74) over the ACS 2024 1-year B01001 population (506,567 aged 25 to 64 and 83,580 aged 65 to
74, as an earlier SF Works session read it [secondary -- verify]). CDPH's bands are 15-24 and 25-34, so HEAT's 20-24
is left out. Valued at USDOT's $13.7M a statistical life, the value fix-map.py uses. Low and high pair the low and
high trips, lengths and adult share with the CI's weaker and stronger relative risk. Transit trips' walking to the
stop isn't counted. HEAT's relative risks come from cohorts that include cyclists' own crash deaths, so a fix's
people hurt and its health value overlap slightly. Only fixes whose mix holds walking or biking have a figure. The death rate is the crude rate across the age range,
as HEAT's default is, though new riders likely skew younger, so it runs high.

Standard library only; a second run writes the same bytes.
"""
import importlib.util
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
PROFILES = os.path.join(ROOT, "out", "crash-augment", "profiles")
OUT = os.path.join(PROFILES, "outcomes.json")
STREETS = os.path.join(ROOT, "site", "data", "street-roles", "streets.json")
COMMUTES = os.path.join(ROOT, "site", "data", "street-roles", "commutes.json")
SUMMARY = os.path.join(ROOT, "out", "street-roles", "summary.json")
LEVER = os.path.join(HERE, "fixes", "traffic-lever.json")
Q = ("low", "mid", "high")

_spec = importlib.util.spec_from_file_location("street_roles", os.path.join(ROOT, "tools", "street-roles", "street-roles.py"))
SR = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(SR)
_spec = importlib.util.spec_from_file_location("crash_profiles", os.path.join(HERE, "crash-profiles.py"))
CP = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(CP)

CALM_PEAK = CP.CALM_PEAK
CUT_STRESS = 3   # a block the calm cutoff holds out of stress 1 and 2 reads 3, the lowest stress that isn't calm
# Each filtering fix's own traffic effect on the streets it filters, as a factor on today's measured peak hour.
FILTER_TRAFFIC = {
    "slow": (round(0.38 / 0.875, 3),
             "SF's Slow Streets: traffic down to 0.38 on eleven Slow Streets from counts before the program to 2023 (the "
             "slow-streets-network record's sf_evidence, SFMTA's 2023 evaluation, Table 6), over SF's own background change "
             "in the same years, SFCTA's mid-block counts down 12.5% from 2019 to 2023 (CMP 2025, Attachment 3-1, "
             "https://www.sfcta.org/reports/congestion-management-program-2025): 0.38 / 0.875. The record grades it low: "
             "SF's own before-and-after with no comparison streets"),
    "ltn": (0.68, "London LTNs: traffic inside down 32% at the median against background trends (Thomas and Aldred 2024, "
                  "Case Stud Transp Policy 15:101124; the mean is -46%, which calm_high carries)"),
    "hierarchy": (0.68, "no figure of its own in the record; it keeps through traffic off side streets with filters, so it "
                        "takes the London LTN median (Thomas and Aldred 2024) [inference -- mine]"),
}
FILTER_HIGH = {"ltn": 0.54, "hierarchy": 0.54}   # Thomas and Aldred's mean, -46%: the high end, reported, not ranked

# HEAT v4.2 (docstring). RR as (weaker, point, stronger): the low, mid and high benefit.
RR = {"walk": (0.96, 0.89, 0.83), "bike": (0.94, 0.90, 0.87)}
REF_MIN_WEEK = {"walk": 168, "bike": 100}
SPEED_MPH = {"walk": 5.3 / 1.609344, "bike": 14 / 1.609344}
DEATHS = {"25-64": 124 + 231 + 300 + 615, "65-74": 1024}
POP = {"25-64": 506567, "65-74": 83580}
MORT = {"bike": DEATHS["25-64"] / POP["25-64"],
        "walk": (DEATHS["25-64"] + DEATHS["65-74"]) / (POP["25-64"] + POP["65-74"])}
ADULT_SHARE = (0.60, 0.70, 0.80)  # new walk and bike trips made by people 25 and over in HEAT's range [assumed]
VSL = 13_700_000
HEAT_SOURCES = [
    {"title": "WHO, Health economic assessment tool (HEAT) for walking and cycling, v4.2", "url": "https://heat4.heatwalkingcycling.org/",
     "tag": "[primary — read 2026-11-28]"},
    {"title": "CDPH, Death Profiles by County, 2014-2024 final deaths by year", "url": "https://data.chhs.ca.gov/dataset/death-profiles-by-county",
     "tag": "[primary — read 2026-11-28]"},
    {"title": "Census Bureau, ACS 2024 1-year, table B01001, San Francisco County", "url": "https://data.census.gov/table/ACSDT1Y2024.B01001?g=050XX00US06075",
     "tag": "[secondary — verify]"},
]
CALM_SOURCES = [
    {"title": "Mekuria, Furth and Nixon, Low-Stress Bicycling and Network Connectivity, MTI Report 11-19, 2012, Table 4",
     "url": "https://transweb.sjsu.edu/research/Low-Stress-Bicycling-and-Network-Connectivity", "tag": "[secondary — verify]"},
    {"title": "Street Roles Map (tools/street-roles/street-roles.py)", "url": "tools/street-roles/street-roles.py", "tag": "[inference — mine]"},
]
CALM_RULES = {
    "quick-build-separated-lane": "every arterial and collector block becomes a separated bikeway, bike stress 1",
    "curb-protected-bike-lane": "every arterial and collector block becomes a separated bikeway, bike stress 1",
    "connected-network-plan": "the plan's separated, car-free and path blocks become bike stress 1",
    "ltn-cell-program-citywide": "filters cut traffic in its cells by about a third, so some counted side streets drop under 100 cars at the peak hour",
    "street-hierarchy-through-network": "side streets off the through network go access-only, so some counted ones drop under 100 cars at the peak hour",
    "slow-streets-network": "a Slow Street cuts traffic by more than half, so counted side streets drop under 100 cars at the peak hour",
    "lane-reduction-road-diet": "two-lane-a-direction main streets go to one lane a direction",
    "twenty-mph-every-street-state-law": "every street over 20 mph is posted 20",
    "lower-speed-limits": "High Injury Network streets over 25 mph drop 5 mph",
    "area-wide-engineered-20mph-zones": "its streets are 25 mph today, the stress table's lowest band",
    "neighbourhood-signed-20mph-zones": "its streets are 25 mph today, the stress table's lowest band",
    "citywide-default-20mph": "its streets are 25 mph today, the stress table's lowest band",
    "vertical-calming-residential": "its streets are 25 mph today, the stress table's lowest band",
}


def low_share(B, use, stress):
    tot = low = 0
    for i, u in enumerate(use):
        if u:
            f = u * B["ft"][i]
            tot += f
            if stress[i] is not None and stress[i] <= SR.LOW:
                low += f
    return low / tot


FILTER_HIGH_FIXES = ("ltn-cell-program-citywide", "street-hierarchy-through-network")


def calm(streets, commutes, place, over, filters=None):
    """(today's calm shares, {fix: points}, {fix: blocks a filter brings under the cutoff}). over is {cnn: measured
    peak} for the blocks the calm cutoff holds at stress 3 (cp.calm_cut(); walking ignores the bikeway exemption, so it
    takes walk_over)."""
    filters = filters or FILTER_TRAFFIC
    B = streets["blocks"]
    n = len(B["cnn"])
    roles = [SR.ROLES[r] for r in B["role"]]
    walk_role = [r == "walk" for r in roles]
    bk_raw = [None if walk_role[i] else B["today"][i] for i in range(n)]
    wk_raw = [SR.walk_stress(roles[i], {"s": B["mph"][i], "l": B["lanes"][i], "d": B["dir"][i], "p": B["plan"][i],
                                        "m": B["muni"][i]}, False) for i in range(n)]
    bike_over, walk_over = over
    peak_b = [bike_over.get(B["cnn"][i]) for i in range(n)]
    peak_w = [walk_over.get(B["cnn"][i]) for i in range(n)]
    cap = lambda v, pk: v if v is None or pk is None else max(v, CUT_STRESS)  # noqa: E731
    bk = [cap(bk_raw[i], peak_b[i]) for i in range(n)]
    wk = [cap(wk_raw[i], peak_w[i]) for i in range(n)]
    use = commutes["use"]
    raw = {"bike": low_share(B, use["bike"], bk_raw), "walk": low_share(B, use["walk"], wk_raw)}
    base = {"bike": low_share(B, use["bike"], bk), "walk": low_share(B, use["walk"], wk)}
    cells, slow = set(place["ltn_cell"]), set(place["slow_street"])
    hin, lim20 = set(place["hin"]), set(place["limit20"])

    def table_drop(i, mph, lanes, per_dir, low=False):
        return max(0, SR.mixed(B["mph"][i], B["lanes"][i], B["dir"][i], low) - SR.mixed(mph, lanes, per_dir, low))

    def apply(fn, scale=1.0, factor=None, separates=False):
        """fn(i) -> (bike, walk) stress from the layer's own rating, or None. A block the cutoff holds stays at
        CUT_STRESS unless the fix's traffic factor brings its traffic count under the calm line, or, for bikes, the fix
        puts in a separated bikeway."""
        b2, w2 = list(bk), list(wk)
        miles, under = 0.0, 0
        for i in range(n):
            if walk_role[i]:
                continue
            r = fn(i)
            if r is None:
                continue
            nb, nw = r
            pb, pw = peak_b[i], peak_w[i]
            calmed = factor is not None and pw is not None and pw * factor < 1
            if calmed:
                under += 1
            if pb is not None and not separates and not (factor is not None and pb * factor < 1):
                nb = max(nb, CUT_STRESS)
            if pw is not None and not calmed:
                nw = max(nw, CUT_STRESS)
            if nb < b2[i] or nw < w2[i]:
                miles += B["ft"][i] / SR.MILE
            b2[i], w2[i] = min(b2[i], nb), min(w2[i], nw)
        pts = {m: round(100 * scale * (low_share(B, use[m], s) - base[m]), 3) for m, s in (("bike", b2), ("walk", w2))}
        pts["mean"] = round((pts["bike"] + pts["walk"]) / 2, 3)
        pts["miles_changed"] = round(miles * scale, 1)
        return pts, under

    main = lambda i: B["cls"][i] in (2, 3, 4)  # noqa: E731
    sep = lambda i: (1, wk_raw[i]) if main(i) else None  # noqa: E731

    def ltn(i):
        if B["cnn"][i] not in cells:
            return None
        v = SR.mixed(B["mph"][i], B["lanes"][i], B["dir"][i], True)
        return min(bk_raw[i], v), min(wk_raw[i], v)

    def hierarchy(i):
        # every residential block off the through network (arterials, Muni streets and the HIN) becomes access-only
        if B["cls"][i] != 5 or B["muni"][i] or B["cnn"][i] in hin:
            return None
        return bk_raw[i], wk_raw[i]

    def diet(i):
        if not (main(i) and B["dir"][i] == 2):
            return None
        lanes = B["lanes"][i] // 2
        return (max(1, bk_raw[i] - table_drop(i, B["mph"][i], lanes, 1)),
                max(1, wk_raw[i] - table_drop(i, B["mph"][i], lanes, 1)))

    def speed(new_mph):
        def f(i):
            m = new_mph(i)
            if m is None or m >= B["mph"][i]:
                return None
            d = table_drop(i, m, B["lanes"][i], B["dir"][i])
            return max(1, bk_raw[i] - d), max(1, wk_raw[i] - d)
        return f

    # fix -> (rule, scale, traffic factor on the blocks it acts on, puts in a separated bikeway)
    rules = {
        "quick-build-separated-lane": (sep, 1.0, None, True),
        "curb-protected-bike-lane": (sep, 1.0, None, True),
        "connected-network-plan": (lambda i: (1, wk_raw[i]) if B["plan"][i] in ("S", "C", "P") else None, 1.0, None, True),
        "ltn-cell-program-citywide": (ltn, 1.0, filters["ltn"][0], False),
        "street-hierarchy-through-network": (hierarchy, 1.0, filters["hierarchy"][0], False),
        "slow-streets-network": (lambda i: (1, 1) if B["cnn"][i] in cells and B["cnn"][i] not in slow
                                 and B["dir"][i] < 2 and B["mph"][i] <= 25 else None, 0.1, filters["slow"][0], False),
        "lane-reduction-road-diet": (diet, 1.0, None, False),
        "twenty-mph-every-street-state-law": (speed(lambda i: 20 if B["mph"][i] > 20 else None), 1.0, None, False),
        "lower-speed-limits": (speed(lambda i: B["mph"][i] - 5 if B["cnn"][i] in hin and B["cnn"][i] not in lim20
                                     and B["mph"][i] > 25 else None), 1.0, None, False),
        "area-wide-engineered-20mph-zones": (speed(lambda i: 20 if B["mph"][i] == 25 and B["cls"][i] == 5 else None), 1.0, None, False),
        "neighbourhood-signed-20mph-zones": (speed(lambda i: 20 if B["mph"][i] == 25 and B["cls"][i] == 5 else None), 1.0, None, False),
        "citywide-default-20mph": (speed(lambda i: 20 if B["mph"][i] == 25 else None), 1.0, None, False),
        "vertical-calming-residential": (speed(lambda i: 20 if B["mph"][i] == 25 and B["cls"][i] == 5 else None), 1.0, None, False),
    }
    out, unders = {}, {}
    for fid in sorted(rules):
        fn, scale, factor, separates = rules[fid]
        pts, under = apply(fn, scale, factor, separates)
        out[fid] = dict(pts, rule=CALM_RULES[fid])
        if factor is not None:
            unders[fid] = round(under * scale, 1)
    return ({k: round(100 * v, 2) for k, v in base.items()}, {k: round(100 * v, 2) for k, v in raw.items()}, out,
            unders)


def health(fix, lever):
    ms = fix.get("mode_shift")
    if not ms or not any((ms.get("mix") or {}).get(m) for m in ("walk", "bike")):
        return None
    deaths, minutes = {}, {}
    for j, q in enumerate(Q):
        d = mins = 0.0
        for m in ("walk", "bike"):
            share = (ms.get("mix") or {}).get(m, 0)
            if not share:
                continue
            trips = ms["car_trips_removed_a_year"][q] * share
            per_week = trips * lever["inputs"]["shifted_trip_miles"][m][q] / SPEED_MPH[m] * 60 / 52 * ADULT_SHARE[j]
            mins += per_week
            d += per_week / REF_MIN_WEEK[m] * (1 - RR[m][j]) * MORT[m]
        deaths[q], minutes[q] = round(d, 3), round(mins)
    return {"deaths_avoided": deaths, "value": {q: round(deaths[q] * VSL) for q in Q},
            "active_minutes_a_week": minutes, "mix": {m: ms["mix"].get(m, 0) for m in ("walk", "bike")}}


def checks(streets, commutes, raw, cal, place, heal):
    """Stop on a failed check; nothing is written."""
    errs = []
    summ = json.load(open(SUMMARY, encoding="utf-8"))
    tls = summ.get("trip_low_share") or {}
    for m in ("bike", "walk"):
        want = (tls.get(m) or {}).get("today")
        if want is None or abs(raw[m] / 100 - want) > 0.0005:   # before the calm cutoff, the Street Roles Map's figure
            errs.append("today's %s share %.4f does not match summary.json's %s" % (m, raw[m] / 100, want))
    n = len(streets["blocks"]["cnn"])
    for m in ("bike", "walk"):
        if len(commutes["use"][m]) != n:
            errs.append("commutes.json use.%s has %d entries for %d blocks" % (m, len(commutes["use"][m]), n))
    cn = set(streets["blocks"]["cnn"])
    for k in ("ltn_cell", "hin"):
        hit = sum(1 for c in place[k] if c in cn) / max(1, len(place[k]))
        if hit < 0.95:
            errs.append("only %.0f%% of fix-reach's %s blocks are in streets.json" % (100 * hit, k))
    for fid, v in cal.items():
        if v["bike"] < 0 or v["walk"] < 0:
            errs.append("%s makes routes less calm" % fid)
    for fid, h in heal.items():
        d = h["deaths_avoided"]
        if not (0 <= d["low"] <= d["mid"] <= d["high"]):
            errs.append("%s: deaths avoided not ordered low <= mid <= high: %s" % (fid, d))
    if errs:
        sys.exit("outcomes.py checks failed:\n  " + "\n  ".join(errs))


def main():
    streets = json.load(open(STREETS, encoding="utf-8"))
    commutes = json.load(open(COMMUTES, encoding="utf-8"))
    place = json.load(open(os.path.join(PROFILES, "fix-reach.json"), encoding="utf-8"))["place_blocks"]
    fm = json.load(open(os.path.join(PROFILES, "fix-map.json"), encoding="utf-8"))
    lever = json.load(open(LEVER, encoding="utf-8"))
    bike_over = CP.calm_cut()
    walk_over = CP.calm_cut(bikes=False)
    base, raw, cal, unders = calm(streets, commutes, place, (bike_over, walk_over))
    hi = dict(FILTER_TRAFFIC, ltn=(FILTER_HIGH["ltn"], ""), hierarchy=(FILTER_HIGH["hierarchy"], ""))
    _, _, cal_hi, unders_hi = calm(streets, commutes, place, (bike_over, walk_over), hi)
    tests = CP.traffic_tests()
    cells = set(place["ltn_cell"])
    tested = sum(1 for c in cells if c in tests)
    heal = {}
    for f in fm["fixes"]:
        h = health(f, lever)
        if h:
            heal[f["id"]] = h
    checks(streets, commutes, raw, cal, place, heal)
    out = {
        "about": __doc__.split("\n")[0],
        "calm_today": base,
        "calm_today_before_cutoff": raw,
        "calm_cutoff": {"peak_hour_vehicles": CALM_PEAK, "day_vehicles": CP.CALM_DAY, "stress": CUT_STRESS,
                        "blocks_held_bike": len(bike_over), "blocks_held_walk": len(walk_over),
                        "source": os.path.relpath(CP.TRAFFIC_LAYER, ROOT)},
        "filter_traffic": {k: {"factor": v[0], "basis": v[1]} for k, v in FILTER_TRAFFIC.items()},
        "filter_blocks_brought_under": unders,
        "filter_tested": {"cell_blocks": len(cells), "with_a_count": tested},
        "calm_high": {fid: dict(cal_hi[fid], blocks_brought_under=unders_hi[fid]) for fid in sorted(FILTER_HIGH_FIXES)},
        "calm": cal,
        "calm_sources": CALM_SOURCES,
        "health": heal,
        "health_inputs": {"rr": RR, "ref_min_week": REF_MIN_WEEK, "speed_mph": {k: round(v, 3) for k, v in SPEED_MPH.items()},
                          "death_rate_per_100k": {k: round(v * 1e5, 1) for k, v in MORT.items()},
                          "adult_share": ADULT_SHARE, "vsl": VSL},
        "health_sources": HEAT_SOURCES,
        "commuters": {m: json.load(open(SUMMARY, encoding="utf-8"))["trip_low_share"][m]["commuters"] for m in ("bike", "walk")},
    }
    text = json.dumps(out, indent=1, sort_keys=True, ensure_ascii=False) + "\n"
    old = open(OUT, encoding="utf-8").read() if os.path.exists(OUT) else None
    if text != old:
        with open(OUT, "w", encoding="utf-8") as f:
            f.write(text)
    print("calm today: bike %.2f%%, walk %.2f%%; %d fixes with calm routes, %d with health; wrote %s%s" % (
        base["bike"], base["walk"], sum(1 for v in cal.values() if v["mean"] > 0), len(heal),
        os.path.relpath(OUT, ROOT), "" if text != old else " (unchanged)"))


if __name__ == "__main__":
    main()
