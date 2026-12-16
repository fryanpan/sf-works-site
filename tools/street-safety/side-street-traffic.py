#!/usr/bin/env python3
"""Rush-hour traffic on San Francisco's residential streets, with every block residents asked SFMTA to calm (built, accepted and not built, or not yet reviewed) and everyone hurt since 2021: the standalone map at /transportation/side-street-traffic (site/data/side-street-traffic/) and its simpler embed ::scratch{block="side-street-traffic"} for the whitepaper's Part 1.

    python3 tools/street-safety/side-street-traffic.py            # site files, embed, screenshots at 1366 and 390
    python3 tools/street-safety/side-street-traffic.py --no-shot  # site files and embed only
    SF_WORKS_SCRATCH=<path to sf-works>/scratch names the scratch folder the board's embeds are served from.

Bryan, 2026-12-04, on Part 1: "Draw me this map please -- it already mostly exists somewhere ..
Make it nice, make it a standalone tool and embed it here." The map checks one claim: that many residential streets
carry over 2 cars a minute at rush hour, and how many of those have hump requests and injuries. Earlier the same day he asked for "where
residents requested speed humps and where we've built them and not built them".

Bryan, same day, on the full map: "Let's actually show a map of rush-hour traffic on all streets for which we have a
count." And on 2026-12-06: "This map should show through traffic on residential and non-residential streets. Please
color main streets too". So the full map colours every street on one scale: a count (SFMTA's corridor counts, its 2023
Slow Streets evaluation, or a resident's Telraam counter), a modelled figure or our estimate, every block a plain solid
line (Bryan, 2026-12-09: "The styles make the map hard to read. Instead don't use dots and give me a range filter to
choose which counts to include. Actuals, SF-CHaMp model, our estimates"), so a Show filter picks which of the three
are drawn. On a main street the modelled figure is the traffic layer's SF-CHAMP assignment scaled to SFMTA's counts.
Each block's card names and links its exact source (hin-cut-through.py `source`, data.json `src` and `ps`). The embed
colours every street too (Bryan, 2026-12-12, on the Part 1 embed: "don't just show residential streets, we switched a long
time ago to all streets"), with a Street type filter ("Add a filter to choose residential streets and other categories")
and the site's standard range key (src/seq-key.mjs, no slider): a short title over one sequential ramp's swatches.

Nothing here recomputes traffic: it reads the comfort map's published layer.

INPUTS
  streets  site/data/street-roles/streets.json: the comfort map's blocks (cnn, DataSF classcode `cls`, Muni flag
           `muni`, `ft`, lines in 1e-5 degree steps).
  traffic  site/data/comfort-map/periods/am.json and pm.json `vph`, by streets.json block: the comfort map's two-way
           cars in the average hour of the weekday morning peak (6 to 9 am) and evening peak (3:30 to 6:30 pm), from
           tools/travel/comfort-map.py (SF-CHAMP's shares scaled to SFMTA's counts and residents' Telraam counters,
           lib/traffic_periods.py). Rush hour here is the busier of the two.
  source   data/extract/residential-traffic/blocks.json `kind`, from tools/street-safety/hin-cut-through.py: whether a
           block's figure is counted (SFMTA or Telraam), modelled (SF-CHAMP scaled to counts), carried along the street
           from a count, estimated from the parallel main street, or absent. The comfort map gives an absent block its
           class's median, about 170 an hour on a two-lane residential street (docs/decisions/street-safety.md,
           2026-12-02), and an estimated block a guess the upstream script says has almost no skill. Both are drawn
           grey and never counted as over a threshold.
  requests DataSF abhw-ffzx, Mid-Block Traffic Calming Areas, `program` = App-Based rows: resident applications
           (research/sources/datasf-traffic-calming-midblock.md in sf-works). One row is one block in one cycle.
           Applications SFMTA turned down are not in the dataset.
  injuries site/data/comfort-map/context.json `injuries`: everyone hurt from 2021-01-01 to the newest report (DataSF
           nwes-mmgh through the Street Safety map's reads), one point each, with severity.
  through  data/extract/through-traffic/blocks.json from tools/street-safety/through-traffic.py, for the summary only.
  modelled data/extract/residential-traffic/modelled.json from tools/street-safety/block-volume-model.py: a modelled daily
           figure and 80% range for every residential block with no counted, SF-CHAMP or carried figure (Bryan,
           2026-12-05, "Model our own"). Drawn in the same ramp, in the "Our estimates" group, and never counted in
           the totals. Its rush hour is its daily figure times RUSH_SHARE, the median rush-hour share of the daily count
           over counted residential blocks, so it reads on the same scale as a counted block.

RULES
  Residential street: DataSF classcode 5 not tagged a main street (hin-cut-through.py road main), with or without a
  Muni line (Bryan, 2026-12-13). The low traffic cells still keep a bus street open as a through route; that is the
  cells' rule, not this map's street type.
  Figure: counted, modelled or carried (hin-cut-through.py kind measured, modelled, carried). Over 2 cars a minute:
  rush hour over 120 an hour on a block with a figure.
  Request status per block: Built if any row is Complete; else Accepted if a row is Pending design review and approval
  or Pending construction (both passed SFMTA's screening); else Not reviewed if a row is (Pending) data collection and
  evaluation; else Other (Obsolete, no status), left off the map and counted in the summary.
  Injury on a block: mid-block when the person's nearest block is within 60 ft (the High Injury Network's rule,
  hin-injury-kinds.py) and the point is over CORNER_FT from both its ends. Most reports sit on an intersection's node,
  the same distance from every leg, so a report within CORNER_FT of a block's end is a corner injury and counts toward
  every block within 60 ft. Headline counts use mid-block injuries; the "or corner" counts are the upper bound.
  Residential also leaves out the class 5 blocks hin-cut-through.py moved to its main-street layer (road main).
  Main street: DataSF classcode 2 to 4, or class 5 on the main-street layer (SF-CHAMP codes it a major road, or a ramp
  or tunnel; hin-cut-through.py road main). A Muni line on a class 5 block doesn't make it a main street (Bryan,
  2026-12-13: residential streets carry local traffic plus Muni; "Muni typically adds less than 0.2 cars a
  minute...it's not significant").
  Drawing, every street alike: a solid line in the block's class colour, grey with no figure. The Show filter's groups:
  actual counts (kind measured) split by source, SFMTA's traffic counts, its 2023 Slow Streets evaluation and Telraam
  counters (Bryan, 2026-12-13); SF-CHAMP (modelled); our estimates (carried, which hin-cut-through.py estimates from a
  count further along the street, and our block model).
  Counted (the summary's counted blocks): any streets.json block whose traffic-layer kind is measured, whatever its
  class or Muni flag. Its source is the layer's `src`: Telraam when it starts "Telraam", the Slow Streets evaluation
  when it names it, else SFMTA's corridor counts; its year is the layer's `year`.

OUTPUTS
  site/data/side-street-traffic/page.html, data.json, meta.json   the site page's template and data (meta: every count)
  $SF_WORKS_SCRATCH/embeds/side-street-traffic/index.html          the embed, data inline (board frames can't fetch)
  $SF_WORKS_SCRATCH/runs/side-street-traffic/tool.html            the full map standalone, data inline (the board's mockup)
  $SF_WORKS_SCRATCH/runs/side-street-traffic/*.png                 screenshots

Checks (stop on failure): streets.json and both periods the same length, >= 9,000 residential blocks, >= 800
App-Based rows, the FY 2020-2021 cycle at 115 to 130 rows (SFCTA Resolution 26-06's "121 locations"), every request
status known, >= 1,400 counted blocks each with a rush-hour figure over 0, >= 97% of request blocks on a streets.json block, injuries within 1% of context.json's count placed,
every through-traffic share in 0..1. Idempotent: no run date is written, keys sorted, floats rounded.

A listed draft snapshot like the comfort map: rebuilt by hand when the comfort map is, not on a schedule, and its
page says so.
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402
import collections
import datetime as dt
import json
import math
import os
import re
import subprocess
from pathlib import Path

from lib import sfdata  # noqa: E402

ROOT = Path(paths.ROOT)
SCR = Path(os.environ.get("SF_WORKS_SCRATCH") or ROOT / "scratch")
NAME = "side-street-traffic"
SITE = ROOT / "site/data" / NAME
EMBED = SCR / "embeds" / NAME / "index.html"
RUNS = SCR / "runs" / NAME
STREETS = ROOT / "site/data/street-roles/streets.json"
PERIODS = ROOT / "site/data/comfort-map/periods"
CONTEXT = ROOT / "site/data/comfort-map/context.json"
CMETA = ROOT / "site/data/comfort-map/meta.json"
TRAFFIC = ROOT / "data/extract/residential-traffic/blocks.json"
THROUGH = ROOT / "data/extract/through-traffic/blocks.json"
MODELLED = ROOT / "data/extract/residential-traffic/modelled.json"
OURS = 4   # p[2] for a block whose only figure is block-volume-model.py's
THRESHOLD = 120          # cars an hour: Bryan's "over 2 cars a minute"
# Under 1.5 a minute, 1.5 to 3, 3 to 6, 6 to 12, 12 to 21, 21 and up: 1.5 a minute and doublings to 12, hin-cut-through.py's own 90 an hour
# floor and doubling classes. Bryan, 2026-12-12: "make 0-1.5 "good" and everything else above increasingly bad", and
# "1.5 per hour at peak hours is roughly where SFMTA's Slow Street maximum of 1k per day lands us" (a minute, he means:
# 1,000 a day is 79 to 100 an hour at the peak shares here, RUSH_SHARE 0.079 and hin-cut-through.py's K 0.100).
CLASSES = [90, 180, 360, 720, 1260]   # 1260: the median of the 12-or-more blocks, 21 a minute (Bryan, 2026-12-13: "split up the 12+ segment in roughly half"; 24 a minute split them 61/39)
STYPES = ["Residential", "Through-route", "Collector", "Arterial or major street"]   # the Street type filter's rows, D.sc
FIGURE = {"measured": 0, "modelled": 1, "carried": 2}   # kinds with a figure of the block's own
STATUS = {"Complete": "built", "Pending design review and approval": "accepted", "Pending construction": "accepted",
          "Pending data collection and evaluation": "unreviewed", "Data collection and evaluation": "unreviewed",
          "Obsolete": "other", None: "other"}
RANK = ["built", "accepted", "unreviewed", "other"]
NEAR_FT = 60
CORNER_FT = 30   # a report within this of a block's end is at the corner
FT_LAT = 364000.0
FT_LON = FT_LAT * math.cos(math.radians(37.76))
STEP = 1e5


def read(p):
    return json.loads(Path(p).read_text())


def decode(L):
    out, k, cx, cy = [], 0, 0, 0
    d = L["d"]
    for n in L["n"]:
        run = []
        for _ in range(n):
            cx += d[k]; cy += d[k + 1]; k += 2
            run.append((cx, cy))
        out.append(run)
    return out


def enc(runs):
    """sfMap.decode() input from runs already in 1e-5 degree steps."""
    n, d, x, y = [], [], 0, 0
    for r in runs:
        n.append(len(r))
        for a, b in r:
            d += [a - x, b - y]
            x, y = a, b
    return {"n": n, "d": d}


def xy(a, b):
    """1e-5 degree steps to feet from a point in the middle of SF."""
    return ((a / STEP + 122.44) * FT_LON, (b / STEP - 37.76) * FT_LAT)


def seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    L = dx * dx + dy * dy
    t = 0 if L == 0 else max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L))
    return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)


def title(s):
    """DataSF's upper-case names in title case, numbered streets kept (24TH ST -> 24th St)."""
    s = re.sub(r"\b0(\d)", r"\1", str(s or "").replace("\\", "/"))
    return " ".join(w.lower() if w[:1].isdigit() else w.capitalize() for w in s.split())


def injury_codes(C):
    """One letter per person in the comfort map's injuries: "a" + 4 * road user + severity, the code
    site/src/map-layers/injuries.js decode() draws an icon from. The road user comes from the Street Safety map's
    published people (site/data/street-safety/map.json), matched on the point and the severity; a person with no match is
    "Other", drawn as a plain dot."""
    D = read(ROOT / "site/data/street-safety/map.json")
    L, skip = D["light"], set(D["light"].get("np") or [])
    at = collections.defaultdict(list)
    for p in D["people"]:
        if p.get("c") and not p.get("np"):
            at[round(p["c"][0] * 1e5), round(p["c"][1] * 1e5), 0 if p["k"] else 1].append(L["users"].index(p["u"]))
    for i in range(L["n"]):
        if i not in skip:
            at[L["x"][i], L["y"][i], L["sv"][i]].append(L["u"][i])
    for v in at.values():
        v.sort(reverse=True)
    x = y = missed = 0
    out = []
    for k, sv in enumerate(C["level"]):
        x, y = x + C["pts"][2 * k], y + C["pts"][2 * k + 1]
        got = at.get((x, y, sv))
        missed += not got
        out.append(chr(97 + 4 * (got.pop() if got else 5) + sv))
    assert missed <= 0.01 * len(out), f"{missed} of {len(out)} injured people not among the Street Safety map's"
    return "".join(out)


def build():
    S = read(STREETS)
    B = S["blocks"]
    nb = len(B["cnn"])
    am, pm = read(PERIODS / "am.json")["vph"], read(PERIODS / "pm.json")["vph"]
    assert len(am) == len(pm) == nb, "comfort map periods and streets.json differ in length"
    runs = decode(S["lines"])
    T = {b["cnn"]: b for b in read(TRAFFIC)["blocks"]}
    res_all = [i for i in range(nb) if B["cls"][i] == 5]
    kind = [T[B["cnn"][i]]["kind"] if B["cnn"][i] in T else "none" for i in range(nb)]
    # hin-cut-through.py moves a class 5 block it finds to be a main street's (road main) out of the residential layer.
    main_tag = [B["cnn"][i] in T and T[B["cnn"][i]]["road"] == "main" for i in range(nb)]
    res = [i for i in res_all if not main_tag[i]]   # a Muni line no longer makes a main street (2026-12-13)
    assert len(res) >= 9000, f"only {len(res)} residential blocks"
    rush = [max(am[i] or 0, pm[i] or 0) for i in range(nb)]
    cnt_all = [i for i in range(nb) if kind[i] == "measured"]
    assert len(cnt_all) >= 1400, f"only {len(cnt_all)} counted blocks"
    assert all(rush[i] > 0 for i in cnt_all), "a counted block has no rush-hour figure"

    def csrc(i):
        s = T[B["cnn"][i]]["src"]
        return "telraam" if s.startswith("Telraam") else "slow_streets" if "Slow Streets" in s else "sfmta"

    # Requests.
    A = sfdata.fetch("abhw-ffzx", where="program='App-Based'", floor=800)
    unknown = {r.get("current_status") for r in A.rows} - set(STATUS)
    assert not unknown, f"new request statuses {unknown}: map them in STATUS"
    fy21 = sum(1 for r in A.rows if r.get("fiscal_yr") == "FY 2020-2021")
    assert 115 <= fy21 <= 130, f"FY 2020-2021 has {fy21} rows; SFCTA Resolution 26-06 counts 121 locations"
    req_as_of = max(r.get("data_as_of", "")[:10] for r in A.rows)
    rows_by = collections.defaultdict(list)
    for r in A.rows:
        rows_by[str(int(float(r["cnn"])))].append(r)
    req = {c: min((STATUS[r.get("current_status")] for r in rs), key=RANK.index) for c, rs in rows_by.items()}
    ix = {}
    for i, c in enumerate(B["cnn"]):
        ix.setdefault(str(c), i)
    on_net = [c for c in req if c in ix]
    assert len(on_net) >= 0.97 * len(req), f"only {len(on_net)} of {len(req)} request blocks on the comfort map's streets"
    req_i = {ix[c]: s for c, s in req.items() if c in ix}

    # Injuries, each to its nearest block within NEAR_FT.
    C = read(CONTEXT)["injuries"]
    pts, x, y = [], 0, 0
    d = C["pts"]
    for k in range(0, len(d), 2):
        x += d[k]; y += d[k + 1]
        pts.append((x, y))
    assert len(pts) == C["count"], "injury points and count differ"
    cell = 300.0
    grid = collections.defaultdict(list)
    feet = [[xy(a, b) for a, b in r] for r in runs]
    for i, r in enumerate(feet):
        if B["cls"][i] in (1, 6):   # freeways and ramps: nobody is hurt on a side street from up there
            continue
        xs, ys = [p[0] for p in r], [p[1] for p in r]
        for gx in range(int(min(xs) // cell) - 0, int(max(xs) // cell) + 1):
            for gy in range(int(min(ys) // cell), int(max(ys) // cell) + 1):
                grid[(gx, gy)].append(i)
    # Mid-block: the person's nearest block is within NEAR_FT and the point is over CORNER_FT from both its ends.
    # Corner: everyone else within NEAR_FT of any block, who counts toward every block within NEAR_FT (each leg of the
    # corner), since most reports sit on the intersection's node, at the same distance from every leg.
    hurt, hurt_ksi, corner, corner_ksi = (collections.Counter() for _ in range(4))
    placed = mid_n = 0
    for (a, b), lv in zip(pts, C["level"]):
        P = xy(a, b)
        gx, gy = int(P[0] // cell), int(P[1] // cell)
        near = []
        for i in {i for dx in (-1, 0, 1) for dy in (-1, 0, 1) for i in grid.get((gx + dx, gy + dy), ())}:
            r = feet[i]
            dd = min((seg_dist(P, r[j], r[j + 1]) for j in range(len(r) - 1)), default=math.hypot(P[0] - r[0][0], P[1] - r[0][1]))
            if dd <= NEAR_FT:
                near.append((dd, i))
        if not near:
            continue
        placed += 1
        dd, bi = min(near)
        r = feet[bi]
        if min(math.hypot(P[0] - r[0][0], P[1] - r[0][1]), math.hypot(P[0] - r[-1][0], P[1] - r[-1][1])) > CORNER_FT:
            mid_n += 1
            hurt[bi] += 1
            hurt_ksi[bi] += lv <= 1
        else:
            for _, i in near:
                corner[i] += 1
                corner_ksi[i] += lv <= 1
    any_hurt = lambda i: hurt[i] + corner[i]  # noqa: E731

    def counts(blocks):
        fig = [i for i in blocks if kind[i] in FIGURE]
        over = [i for i in fig if rush[i] > THRESHOLD]
        return {
            "blocks": len(blocks), "with_figure": len(fig), "miles_with_figure": round(sum(B["ft"][i] for i in fig) / 5280, 1),
            "over": len(over), "over_miles": round(sum(B["ft"][i] for i in over) / 5280, 1),
            "over_by_source": {k: sum(1 for i in over if kind[i] == k) for k in FIGURE},
            "figure_by_source": {k: sum(1 for i in fig if kind[i] == k) for k in FIGURE},
            "over_with_request": sum(1 for i in over if i in req_i and req_i[i] != "other"),
            "over_request_status": {s: sum(1 for i in over if req_i.get(i) == s) for s in RANK},
            "over_with_injury": sum(1 for i in over if hurt[i]),
            "over_with_ksi": sum(1 for i in over if hurt_ksi[i]),
            "over_people_hurt": sum(hurt[i] for i in over),
            "over_with_injury_or_corner": sum(1 for i in over if any_hurt(i)),
            "over_with_ksi_or_corner": sum(1 for i in over if hurt_ksi[i] or corner_ksi[i]),
            "over_with_request_and_injury": sum(1 for i in over if i in req_i and req_i[i] != "other" and hurt[i]),
            "over_am": sum(1 for i in fig if (am[i] or 0) > THRESHOLD), "over_pm": sum(1 for i in fig if (pm[i] or 0) > THRESHOLD),
            "over_street_blocks": len({(B["name"][i], str(T.get(B["cnn"][i], {}).get("from")), str(T.get(B["cnn"][i], {}).get("to"))) for i in over}),
            "by_source_request_rate": {k: {"over": [sum(1 for i in over if kind[i] == k and i in req_i and req_i[i] != "other"), sum(1 for i in over if kind[i] == k)],
                                           "under": [sum(1 for i in fig if rush[i] <= THRESHOLD and kind[i] == k and i in req_i and req_i[i] != "other"),
                                                     sum(1 for i in fig if rush[i] <= THRESHOLD and kind[i] == k)]} for k in FIGURE},
            "no_figure_with_request": [sum(1 for i in blocks if kind[i] not in FIGURE and i in req_i and req_i[i] != "other"), sum(1 for i in blocks if kind[i] not in FIGURE)],
            "under_with_figure": len(fig) - len(over),
            "under_with_request": sum(1 for i in fig if rush[i] <= THRESHOLD and i in req_i and req_i[i] != "other"),
            "under_with_injury": sum(1 for i in fig if rush[i] <= THRESHOLD and hurt[i]),
            "under_with_injury_or_corner": sum(1 for i in fig if rush[i] <= THRESHOLD and any_hurt(i)),
            "no_figure_over_assumed": sum(1 for i in blocks if kind[i] not in FIGURE and rush[i] > THRESHOLD),
            "requests": {s: sum(1 for i in blocks if req_i.get(i) == s) for s in RANK},
            "requests_on_blocks_with_figure": sum(1 for i in fig if i in req_i and req_i[i] != "other"),
            "people_hurt": sum(hurt[i] for i in blocks),
            "blocks_with_injury": sum(1 for i in blocks if hurt[i]),
        }

    # Through traffic on the same residential blocks, where through-traffic.py has a share (summary only).
    X = read(THROUGH)["blocks"]
    thr = {}
    for nm in ("quarter", "half", "3q", "mile"):
        rt = tt = 0.0
        for i in res:
            b = X.get(str(B["cnn"][i]))
            if not b:
                continue
            s = b["near"][nm]["all"]["share"]
            assert 0 <= s <= 1
            rt += b["cars"] * B["ft"][i]
            tt += b["cars"] * s * B["ft"][i]
        thr[nm] = round(tt / rt, 3) if rt else None
    through = {"blocks_with_share": sum(1 for i in res if str(B["cnn"][i]) in X),
               "share_of_routed_car_miles": thr,
               "over_with_share": sum(1 for i in res if kind[i] in FIGURE and rush[i] > THRESHOLD and str(B["cnn"][i]) in X),
               "about": "Routed car-trip miles on the residential blocks SF-CHAMP's network carries whose trip neither starts nor ends "
                        "within the distance of the block (through-traffic.py), weighted by block length. Most residential blocks "
                        "aren't on the network and have no share."}

    yrs = collections.defaultdict(list)
    for i in cnt_all:
        yrs[csrc(i)].append(T[B["cnn"][i]].get("year"))
    # Our block model's figures for the grey residential blocks: daily, its range, and a rush hour on the counted blocks' scale.
    Mo = read(MODELLED)
    mod = {r["cnn"]: r for r in Mo["blocks"]}
    shares = sorted(rush[i] / T[B["cnn"][i]]["daily"] for i in res if kind[i] == "measured" and T[B["cnn"][i]].get("daily"))
    rush_share = shares[len(shares) // 2]
    assert 0.04 <= rush_share <= 0.15, f"rush-hour share of the daily count {rush_share:.3f}"
    grey = [i for i in res if kind[i] not in FIGURE]
    mod_i = {i: mod[B["cnn"][i]] for i in grey if B["cnn"][i] in mod}
    # Every modelled block is a grey residential block; the grey blocks left are the park, private and car-free roads
    # the traffic layer leaves out.
    assert len(mod_i) == len(mod), f"{len(mod) - len(mod_i)} modelled blocks aren't grey residential blocks here"
    assert len(mod_i) >= 0.9 * len(grey), f"only {len(mod_i)} of {len(grey)} grey blocks modelled"
    mrush = {i: r["daily"] * rush_share for i, r in mod_i.items()}
    # No count of modelled blocks over the line: on held-out counted blocks the model's class matches the count's only
    # about a third of the time, so such a count would be a guess presented as a finding (pipeline review, 2026-12-05).
    modelled = {"blocks": len(mod_i), "grey_not_modelled": len(grey) - len(mod_i),
                "miles": round(sum(B["ft"][i] for i in mod_i) / 5280, 1), "rush_share_of_daily": round(rush_share, 4),
                "cv": Mo["cv"]["residential"], "cv_baseline": Mo["cv"]["residential_class_median_baseline"],
                "cv_random": Mo["cv"]["residential_random_10_fold"], "cv_by_size": Mo["cv"]["residential_by_size"],
                "training_blocks": Mo["training_blocks"], "importance": Mo["importance"],
                "held_out_shown": Mo["conservative"]["held_out_scaled_nested"], "extra_factor": Mo["conservative"]["extra_factor"],
                "about": "Residential blocks with no counted, SF-CHAMP or carried figure, given block-volume-model.py's modelled "
                         "daily figure; drawn in the Our estimates group and left out of every total."}
    # Main streets: every drawn block that isn't residential (DataSF classes 2 to 4, and class 5
    # moved to the main-street layer). Coloured where the traffic layer has a figure of the block's own: a count
    # or an SF-CHAMP figure (Bryan, 2026-12-06: "Please color main streets too").
    main = [i for i in range(nb) if B["cls"][i] in (2, 3, 4) or (B["cls"][i] == 5 and main_tag[i])]
    main_set = set(main)
    mains = {"blocks": len(main), "by_kind": {k: sum(1 for i in main if kind[i] == k) for k in sorted(set(kind[i] for i in main))},
             "counted": sum(1 for i in main if kind[i] == "measured"),
             "modelled": sum(1 for i in main if kind[i] in ("modelled", "carried")),
             "no_figure": sum(1 for i in main if kind[i] not in FIGURE),
             "about": "Main street blocks: DataSF classes 2 to 4, and class 5 on the main-street "
                      "layer. Counted is SFMTA's count; modelled is SF-CHAMP scaled to SFMTA's counts, or estimated from a count "
                      "further along the same street; no figure is drawn grey."}
    # A Muni line no longer makes a class 5 block a main street (2026-12-13), so about 450 main blocks are counted.
    assert mains["counted"] >= 400 and mains["modelled"] >= 3000, f"main streets: {mains}"
    cov = [i for i in cnt_all if rush[i] > THRESHOLD]
    counted = {"blocks": len(cnt_all), "miles": round(sum(B["ft"][i] for i in cnt_all) / 5280, 1),
               "by_source": {k: len(v) for k, v in sorted(yrs.items())},
               "years": {k: [min(v), max(v)] for k, v in sorted(yrs.items())},
               "main_or_bus": sum(1 for i in cnt_all if B["cls"][i] != 5 or main_tag[i]),
               "residential": len(set(cnt_all) & set(res)),
               "over": len(cov), "by_class": [sum(1 for i in cnt_all if sum(rush[i] > e for e in CLASSES) == c) for c in range(len(CLASSES) + 1)],
               "telraam_window": read(ROOT / "data/extract/telraam/segments.json")["window"],
               "about": "Blocks whose figure is a count (traffic-layer kind measured), any street class; the comfort map's "
                        "rush-hour figure, the busier of the AM and PM peaks' average hour."}
    cm = read(CMETA)
    meta = {
        "about": "Rush-hour traffic on residential streets, resident traffic calming requests and injuries; tools/street-safety/side-street-traffic.py.",
        "threshold_per_hour": THRESHOLD,
        "residential": counts(res),
        "counted": counted,
        "main": mains,
        "modelled": modelled,
        "class5_all": counts(res_all),
        "through": through,
        "requests": {"rows": len(A.rows), "blocks": len(req), "on_streets": len(on_net), "fy21_rows": fy21, "as_of": req_as_of,
                     "status_rows": dict(sorted(collections.Counter(r.get("current_status") or "none" for r in A.rows).items())),
                     "status_blocks": {s: sum(1 for v in req.values() if v == s) for s in RANK},
                     "read": A.tag},
        "injuries": {"count": C["count"], "placed_on_a_block": placed, "mid_block": mid_n, "at_corners": placed - mid_n, "from": C["from"], "to": C["to"], "source": C["source"]},
        "traffic": {"comfort_data_updated": cm.get("data_updated"), "periods": [p for p in cm["periods"] if p["id"] in ("am", "pm")]},
        "data_updated": max(req_as_of, cm.get("data_updated") or ""),
    }

    # Map data: residential blocks (through-routes in, drawn as such), class -1 no figure, -2 a through-route, -3 a counted block
    # off class 5. p[7] is the block's class among counted blocks, -1 when uncounted. p[8] is a main street's class on
    # every street's scale (-1 with no figure of its own), or a modelled residential block's [daily, low, high]; no block
    # has both, since the block model covers residential blocks only.
    # Street names go in one sorted table and each block points into it, which keeps data.json small (about 1.2 MB, 270 KB compressed).
    lines, props, pos, nm = [], [], {}, {}

    def nid(v):
        return nm.setdefault(title(v), None)

    shown = sorted(set(res_all) | set(cnt_all) | main_set)
    for i in shown:
        t = T.get(B["cnn"][i], {})
        for v in (B["name"][i], t.get("from"), t.get("to")):
            if v:
                nid(v)
    names = sorted(nm)
    nm = {v: k for k, v in enumerate(names)}
    for i in sorted(shown, key=lambda i: (B["cnn"][i], i)):
        pos[i] = len(props)
        t = T.get(B["cnn"][i], {})
        if B["cls"][i] != 5:
            c = -3
        elif main_tag[i]:
            c = -2
        elif kind[i] in FIGURE:
            c = sum(rush[i] > e for e in CLASSES)
        elif i in mod_i:
            c = sum(mrush[i] > e for e in CLASSES)
        else:
            c = -1
        lines.append(runs[i])
        ours = c >= 0 and i in mod_i
        props.append([c, round(mrush[i] if ours else rush[i]), OURS if ours else FIGURE.get(kind[i], 3), hurt[i], hurt_ksi[i], corner[i],
                      [nm[title(B["name"][i])]] + ([nm[title(t["from"])], nm[title(t["to"])]] if t.get("from") and t.get("to") else []),
                      sum(rush[i] > e for e in CLASSES) if kind[i] == "measured" else -1]
                     + ([[mod_i[i]["daily"], mod_i[i]["lo"], mod_i[i]["hi"]]] if ours else [])
                     + ([sum(rush[i] > e for e in CLASSES) if kind[i] in FIGURE else -1] if i in main_set else []))
    # Each block's source (hin-cut-through.py `source`), one table of records the blocks point into (D.ps, -1 for none):
    # a count is one record however many blocks share it, an estimate from a count further along the street points to
    # that count's record, and every SF-CHAMP block shares one record. Bryan, 2026-12-09: "Can you represent sources in
    # the dataset and link each count to a source? And make the sources make sense in plain English."
    def crec(r):
        if r["type"] == "sfmta":
            return {"t": "sfmta", "st": title(r["street"]), "a": title(r["from"]), "b": title(r["to"]), "d": r["dates"], "u": r["url"]}
        if r["type"] == "slow_streets":
            return {"t": "slow", "st": title(r["street"]), "a": title(r["from"]), "b": title(r["to"]), "u": r["url"], "pg": r["page"]}
        if r["type"] == "telraam":
            return {"t": "telraam", "id": r["segment"], "n": r["days"], "a": r["first"], "b": r["last"], "u": r["url"]}
        return {"t": "champ", "l": r["link"].split("+")[0]}
    key = lambda r: json.dumps(r, sort_keys=True)  # noqa: E731
    bsrc = {}
    for i in pos:
        r = T.get(B["cnn"][i], {}).get("source")
        if r and kind[i] in FIGURE:
            bsrc[i] = r
    base_recs = sorted({key(crec(r["count"] if r["type"] == "from_count" else r)) for r in bsrc.values()})
    bix = {k: n for n, k in enumerate(base_recs)}
    walk_recs = sorted({key({"t": "along", "c": bix[key(crec(r["count"]))], "n": r["blocks"], "ft": r["ft"], "dir": r["direction"]})
                        for r in bsrc.values() if r["type"] == "from_count"})
    srcs = [json.loads(k) for k in base_recs + walk_recs]
    six = {k: n for n, k in enumerate(base_recs + walk_recs)}
    ps = [-1] * len(props)
    for i, k in pos.items():
        r = bsrc.get(i)
        if r and props[k][2] != OURS:
            ps[k] = six[key({"t": "along", "c": bix[key(crec(r["count"]))], "n": r["blocks"], "ft": r["ft"], "dir": r["direction"]})
                        if r["type"] == "from_count" else key(crec(r))]
    assert all(ps[k] >= 0 for k in range(len(props)) if props[k][2] in (0, 1, 2)), "a block with a figure has no source record"
    reqs = []
    for c in sorted(on_net, key=int):
        if req[c] == "other":
            continue
        r = runs[ix[c]]
        m = r[len(r) // 2] if len(r) > 2 else ((r[0][0] + r[-1][0]) // 2, (r[0][1] + r[-1][1]) // 2)
        rs = sorted(rows_by[c], key=lambda r: r.get("fiscal_yr") or "")
        built = max((str(r.get("install_yr") or "") for r in rs if r.get("current_status") == "Complete"), default="")
        r0 = rs[-1]
        reqs.append([m[0], m[1], RANK.index(req[c]), f"{title(r0.get('streetname'))}, {title(r0.get('from_st'))} to {title(r0.get('to_st'))}",
                     built if built not in ("0", "<Null>") else "", pos.get(ix[c], -1)])
    # Blocks whose SFMTA count hin-cut-through.py set aside (set_aside()): their card says which count and why.
    low = []
    for i, k in sorted(pos.items(), key=lambda kv: kv[1]):
        t = T.get(B["cnn"][i], {})
        if t.get("low_batch"):
            low.append([k, t["set_aside_daily"], t["set_aside_month"], t["set_aside_why"]])
    assert len(low) >= 20, f"only {len(low)} blocks with a count set aside drawn"
    # Each block's street type for the Street type filter (Bryan, 2026-12-12, on the Part 1 embed: "Add a filter to
    # choose residential streets and other categories"), one number per block in D.p's order (STYPES): residential is
    # the totals' rule (class 5, not on the main-street layer, Muni line or not); "Through-route", class 5 on the
    # main-street layer; DataSF's collectors (class 4); arterials and major streets (classes 2 and 3).
    def stype(i):
        c = B["cls"][i]
        if c == 5:
            return 1 if main_tag[i] else 0
        return {4: 2, 3: 3, 2: 3}[c]
    order = sorted(pos, key=pos.get)
    assert all(B["cls"][i] in (2, 3, 4, 5) for i in order), "a drawn block is off DataSF classes 2 to 5; give it a street type"
    sc = [stype(i) for i in order]
    assert sum(1 for v in sc if v == 0) == len(res), "the Residential street type isn't the totals' residential blocks"
    # Each block's and each request's district and neighborhood, by the block's middle point.
    def midpt(r):
        k = (len(r) - 1) // 2
        a, b = r[k], r[min(k + 1, len(r) - 1)]
        return ((a[0] + b[0]) / 2e5, (a[1] + b[1]) / 2e5)   # runs hold degrees times 100,000
    rg = regions([midpt(r) for r in lines] + [(q[0] / 1e5, q[1] / 1e5) for q in reqs])
    nb = len(lines)
    rg = {"d": rg["d"][:nb], "h": rg["h"][:nb], "qd": rg["d"][nb:], "qh": rg["h"][nb:], "hoods": rg["hoods"], "dgeo": rg["dgeo"], "hgeo": rg["hgeo"]}
    assert sum(1 for v in rg["d"] if v) >= 0.97 * nb and sum(1 for v in rg["h"] if v >= 0) >= 0.97 * nb, "under 97% of blocks fall in a district and a neighborhood"
    assert len(rg["hoods"]) == 41 and len(rg["dgeo"]) == 11, "the Region selector expects 11 districts and 41 neighborhoods"
    data = {"lines": enc(lines), "p": props, "rg": rg, "ps": ps, "sc": sc, "stypes": STYPES, "thr": THRESHOLD, "nsc": [sc.count(k) for k in range(len(STYPES))], "src": srcs, "req": reqs, "names": names, "low": low,
            "inj": {"pts": C["pts"], "level": C["level"], "who": injury_codes(C)},
            "bounds": [[-122.514, 37.707], [-122.357, 37.822]],
            "fig": {k: meta["residential"][k] for k in ("over", "with_figure", "over_with_request", "over_with_injury",
                                                       "over_people_hurt", "blocks", "over_miles")},
            "nreq": {s: sum(1 for p in reqs if p[2] == RANK.index(s)) for s in RANK[:3]},
            "inj_from": C["from"], "inj_to": C["to"], "updated": meta["data_updated"],
            "mod": {"blocks": modelled["blocks"]},
            "cnt": {"over": counted["over"], "blocks": counted["blocks"], "by_source": counted["by_source"],
                    "years": counted["years"], "tel": counted["telraam_window"]}}
    return meta, data


PAGE = r"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>__TITLE__</title>
<!-- Written by tools/street-safety/side-street-traffic.py in sf-works-site; edit the template there, not this file. -->
__MAP_HEAD__
__INJURY_LAYER__
__SEQ_KEY_CSS__
__WA_HEAD__
<style>
__KIT_CSS__
__ROOT_TOKENS__
* { box-sizing: border-box; }
html, body { margin: 0; }
body { font: 14px/1.4 "Public Sans", system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--ink); background: var(--paper); }
.app { display: grid; grid-template-columns: 284px minmax(0, 1fr); height: 100vh; }
.embed .app { height: 640px; grid-template-columns: 230px minmax(0, 1fr); }
/* In a doc the map is 860px tall (Bryan, 2026-12-07: "make sure that the map goes wider and taller"), with the legend and layers in an accordion on its left (Bryan, 2026-12-09). */
@media (min-width: 761px) {
  .embed .app { height: 860px; grid-template-columns: 250px minmax(0, 1fr); }
  .embed .mapbox { height: 860px; }
}
.acc { border-top: 1px solid var(--rule); }
.acc summary { display: flex; align-items: center; gap: 8px; padding: 9px 0; font: 700 14px/1.2 Archivo, system-ui, sans-serif; cursor: pointer; list-style: none; }
.acc summary::-webkit-details-marker { display: none; }
.acc summary::before { content: ""; width: 7px; height: 7px; border-right: 2px solid var(--muted); border-bottom: 2px solid var(--muted); transform: rotate(-45deg); flex: none; }
.acc[open] summary::before { transform: rotate(45deg); }
.acc > h2:first-of-type, .acc .lay:first-of-type h2 { margin-top: 0; }
.acc > :last-child { margin-bottom: 10px; }
.side { overflow-y: auto; padding: 12px 14px 16px; }
.side { border-right: 1px solid var(--rule); }
.mapbox { position: relative; min-width: 0; min-height: 0; }
#map { height: 100%; }
h1 { font: 700 17px/1.2 Archivo, system-ui, sans-serif; margin: 0 0 4px; }
.updated { font-size: 12px; color: var(--muted); margin: 0 0 10px; }
h2 { font-weight: 700; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); margin: 12px 0 6px; }
.key { list-style: none; margin: 0; padding: 0; font-size: 12.5px; }
.key li { display: flex; align-items: center; gap: 7px; margin: 0 0 4px; }
.key .n { margin-left: auto; color: var(--muted); font-variant-numeric: tabular-nums; }
.sw { width: 22px; height: 5px; border-radius: 2px; flex: none; }
.dot { width: 10px; height: 10px; border-radius: 50%; flex: none; margin: 0 6px; }
.ctx label { display: flex; gap: 7px; align-items: center; font-size: 13px; margin: 0 0 6px; cursor: pointer; }
.ctx input { margin: 0; accent-color: var(--muted); }
.key.sub { margin: 0 0 8px 20px; }   /* under the layer it belongs to */
.seq-key { margin: 0 0 10px; }
/* the good class's name, under its swatch (Bryan, 2026-12-12: 1.5 a minute is SFMTA's Slow Streets ceiling) */
/* a row with an (i) button, and the plain sentence it opens under the row, inside the panel (never over the map) */
.frow { display: flex; align-items: center; gap: 4px; margin: 0 0 6px; }
.frow label { flex: 1 1 auto; margin: 0; }
/* A parent's row is its details' summary, with the browser's own disclosure triangle before the checkbox. */
summary.frow { display: block; list-style: none; position: relative; cursor: pointer; }
summary.frow::-webkit-details-marker { display: none; }
.tn > .frow:not(summary), .tn > .tn { margin-left: 16px; }
.tree .frow { margin-bottom: 4px; }
h2 .ii { vertical-align: 0; }
/* a tree's top row reads as the section's heading, and is its master switch */
/* Every tree row: its label, the (i) right after the label's text, then its count right-aligned in one column; one weight
   for every row (Bryan, 2026-12-13: "right align all counts. Put the (i) right beside the text ... Don't make some
   items bold"). Rows never wrap. The accordion's own summary style must not reach the tree's summaries. */
.acc summary.frow { display: list-item; padding: 0; font: inherit; gap: 0; }
/* the fold triangle hangs in the gutter left of the checkbox, so every row's count lines up in one column */
.acc summary.frow::before { content: "\25B8"; position: absolute; left: -13px; top: 50%; transform: translateY(-50%); width: auto; height: auto; border: 0; color: var(--muted); font-size: 11px; line-height: 1; }
.acc details[open] > summary.frow::before { content: "\25BE"; }
#acc-layers .lay { padding-left: 14px; }
#acc-layers .lay > h2 { margin-left: -14px; }
.rw { display: inline-flex; align-items: center; gap: 4px; width: 100%; vertical-align: middle; white-space: nowrap; }
.ctx .rw label { flex: 0 1 auto; margin: 0; white-space: nowrap; }
.rw .n { margin-left: auto; padding-left: 8px; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.lay .tree { margin-top: 10px; }
.ctx label .n { margin-left: auto; padding-left: 8px; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.maplibregl-popup-content h3 { font: 700 14px/1.25 Archivo, system-ui, sans-serif; margin: 0 0 6px; }
.row { display: flex; justify-content: space-between; gap: 10px; font-size: 12.5px; padding: 2px 0; border-bottom: 1px solid var(--rule); }
.row span:first-child { color: var(--muted); }
.maplibregl-popup-content .srcl { font-size: 12px; color: var(--muted); margin: 3px 0 2px; }
.maplibregl-popup-content .srcl a { color: inherit; }
.hint { font-size: 12.5px; color: var(--muted); }
.aboutlink { font-size: 12px; margin: 10px 0 0; }
/* The title sits on the map, Share beside it (site/src/maplibre.mjs MAP_CSS .map-title, the site's standard for a map
   tool). Share (rule 18) copies the page's URL, which holds the layers and the map view. */
.embed .map-share { display: none; }
.aboutlink a { color: inherit; }
dialog#about { max-width: 640px; width: calc(100% - 24px); max-height: 85vh; border: 1px solid var(--rule); border-radius: 8px; padding: 18px 20px; color: var(--ink); }
dialog#about::backdrop { background: rgba(0,0,0,.3); }
dialog#about p, dialog#about li { font-size: 13.5px; }
dialog#about button { font: inherit; float: right; }
.maplibregl-popup-content { font-size: 12.5px; padding: 6px 9px; line-height: 1.35; }
.maplibregl-popup-content .g { color: var(--muted); }
@media (max-width: 760px) {
  .app, .embed .app { display: flex; flex-direction: column; height: auto; }
  .side { border: 0; padding: 8px 10px 4px; display: contents; }
  .side > .top { order: 0; padding: 8px 10px 0; }
  .mapbox { order: 1; height: 58vh; min-height: 340px; }
  .embed .mapbox { height: min(860px, max(560px, 95vw)); min-height: 0; }
  /* the map's buttons go to its bottom right, clear of the title */
  .mapbox .maplibregl-ctrl-top-right { top: auto; bottom: 22px; }
  .side > .rest { order: 2; padding: 8px 10px; display: flex; flex-direction: column; }
  .rest #acc-layers { order: -1; }
  }
</style>
</head><body class="__MODE__">
<div class="app">
 <div class="side">
  <div class="top">
   <!--crumb-->
   __AREA__
  </div>
  <div class="rest">
   <details class="acc" id="acc-legend" open><summary>Legend</summary>
   <h2 id="kvt">Cars a minute at rush hour__II_KEY__</h2>__II_KEY_POP__
   <div __KEY_ATTRS__ id="kv">__KEY__</div>
   </details>
   <details class="acc" id="acc-layers" open><summary>Layers</summary>
   <div class="lay">
   <div class="ctx tree" id="treq"></div>
   <div class="ctx"><label><input type="checkbox" id="linj">People hurt since 2021</label></div>
   </div>
   <div class="lay">
   <h2>Street type__II_TYPE__</h2>__II_TYPE_POP__
   <div class="ctx" id="ftype"></div>
   </div>
   <div class="lay">
   <div class="ctx tree" id="fsrc"></div>
   </div>
   </details>
   <p class="aboutlink" id="aboutlink"></p>
  </div>
 </div>
 <div class="mapbox">
 <div class="map-title" id="maptitle"><div class="map-title-row"><h1>__TITLE__</h1><button type="button" class="map-share" id="share">Share</button></div><p class="updated">Data updated <span id="upd"></span></p></div>
 <div id="map" class="glmap" role="img" aria-label="Map of San Francisco's streets, residential and main, by cars a minute at rush hour, with blocks where residents asked SFMTA for speed humps"></div>
 </div>
</div>
<dialog id="about"><button type="button" onclick="this.parentNode.close()">Close</button><h2>About the data</h2>__ABOUT__</dialog>
<script>
var II = __II__;   // the section headers' (i) buttons and popovers (site/src/info-icon.mjs)
__AREA_JS__
var D = __DATA__;   // the embed carries its data inline (board frames can't fetch); the site page fetches data.json
function start() {
  var $ = function (s) { return document.querySelector(s); };
  var n0 = function (v) { return Math.round(v).toLocaleString("en-US"); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var embed = document.body.classList.contains("embed");
  // A diverging scale (Bryan, 2026-12-12: "a diverging categorical scale instead that makes 0-1.5 "good" and everything
  // else above increasingly bad"): under 1.5 a minute, SFMTA's Slow Streets level, in one calm teal; the busier classes
  // one ramp from strong amber through rust to deep plum, so lightness carries the order (Bryan, 2026-12-13: "doesn't
  // have enough contrast between residential and background"). Each busy class has a WCAG contrast of 3:1 or more on
  // every basemap grey (water #e0e0e0, park, land, road white), the teal 2:1. No red. Every pair stays apart (CIEDE2000
  // over 11) under protanopia, deuteranopia and tritanopia simulations (Machado 2009).
  var VC = ["#66aa9f", "#a47600", "#9c4510", "#6c2632", "#3a1640", "#08040c"], VL = ["Under 1.5 a minute (Slow Street level)", "1.5 to 3 a minute", "3 to 6 a minute", "6 to 12 a minute", "12 to 21 a minute", "21 or more a minute"];
  var KEYL = __KEYL__;   // the key's number at each class boundary (KEY_JS)
  var GREY = "#cfd3d8";
  // Request status: built against not built is a two-way split, Observable 10's first two colours; not reviewed is the
  // not-built colour as a ring.
  var RC = ["#4269d0", "#efb118", "#efb118"], RL = ["Built", "Accepted, not built", "Not yet reviewed"];
  var date = new Date(D.updated + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  $("#upd").textContent = date;
  // Every street on one scale (Bryan, 2026-12-06: "Please color main streets too"), every block a plain solid line
  // (Bryan, 2026-12-09: "The styles make the map hard to read. Instead don't use dots and give me a range filter to
  // choose which counts to include"). A block's class k is its cars a minute class, -1 for no figure of its own (grey),
  // -2 a through-route (its own class is in p[8]). g is the figure's group for the Show filter (FBOX): an actual count
  // splits by its source (Bryan, 2026-12-13), 0 SFMTA's traffic counts, 1 SFMTA's 2023 Slow Streets evaluation, 2 a
  // resident's Telraam counter; 3 SF-CHAMP; 4 from a count further along the street; 5 our block model; -1 none. t is a counted block's source record type (D.src[D.ps[i]].t). A main street carries its class in p[8] as a number; a residential block's class is
  // p[0], and p[2] is the figure's kind: 0 count, 1 SF-CHAMP, 2 from a count along the street, 3 none, 4 our block model.
  // The embed colours every street the same way (Bryan, 2026-12-12: "we switched a long time ago to all streets"). A
  // block's colour and width come from its class alone, so our estimates draw exactly like a count of the same size
  // (Bryan, 2026-12-12: "Our estimates should have the same line width and coloring"); the card says which it is.
  // BEGIN blockStyle (tests/side-street-traffic-test.mjs reads this function)
  function blockStyle(p, embed, t) {
    var main = typeof p[8] === "number", k = main ? p[8] : p[0];
    var g = k < 0 ? -1 : p[2] === 0 ? (t === "slow" ? 1 : t === "telraam" ? 2 : 0) : [-1, 3, 4, -1, 5][p[2]];
    return { k: k, g: g, main: main ? 1 : 0 };
  }
  // END blockStyle
  var srcType = function (i) { var r = D.src[D.ps[i]]; return r ? r.t : null; };
  var ST = D.p.map(function (p, i) { return blockStyle(p, embed, p[2] === 0 ? srcType(i) : null); });
  var mon = function (d) { return new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }); };
  // The URL holds the layers and the map view (rule 18), so a shared link opens the same map.
  var Q = new URLSearchParams(location.search);
  if (!embed && Q.get("inj") === "1") $("#linj").checked = true;
  // The Region selector (src/area-select.mjs; Bryan, 2026-12-13: "replace it with a 'Region' selector like the other
  // maps that let you pick district and neighborhood or all of SF"). REG is null for all of SF, else { d: district } or
  // { h: neighborhood index }; D.rg gives every block's and request's district and neighborhood. The URL carries it the
  // way the Street Safety map does, ?district=3 or ?hood=Inner_Sunset.
  // BEGIN region (tests/side-street-traffic-test.mjs reads this block)
  var REG = null;
  function regionOf(v) {
    if (!v || v === "all") return null;
    var m = /^district:(\d+)$/.exec(v);
    if (m) return D.rg.dgeo[m[1]] ? { d: +m[1] } : null;
    var h = D.rg.hoods.indexOf(String(v).replace(/_/g, " "));
    return h >= 0 ? { h: h } : null;
  }
  function regionValue(r) { return !r ? "all" : r.d ? "district:" + r.d : D.rg.hoods[r.h].replace(/ /g, "_"); }
  function inReg(i) { return !REG || (REG.d ? D.rg.d[i] === REG.d : D.rg.h[i] === REG.h); }
  function reqInReg(k) { return !REG || (REG.d ? D.rg.qd[k] === REG.d : D.rg.qh[k] === REG.h); }
  function regionShape() { return !REG ? null : REG.d ? D.rg.dgeo[REG.d] : D.rg.hgeo[REG.h]; }
  // END region
  if (!embed) REG = regionOf(Q.get("district") ? "district:" + Q.get("district") : Q.get("hood"));
  // BEGIN tree (tests/side-street-traffic-test.mjs reads this block)
  // One tree of checkboxes for the Traffic Counts and Speed Hump Requests sections (Bryan, 2026-12-13: "Make each of
  // these top level ones a hierarchy too"). A node is {id, label, sw (a swatch, optional), ib (the header's (i) button,
  // optional), off (unticked by default), closed (folded by default), kids}. A parent toggles every leaf under it and
  // shows a mixed state when only some are on, and folds with the browser's own <details> (Bryan, 2026-12-13: "Make all
  // of these hierarchies collapsible"). Each row's count is in span #n-<id>, filled by counts().
  function treeHtml(nodes, d) {
    return nodes.map(function (n) {
      var row = '<span class="rw"><label><input type="checkbox" id="' + n.id + '"' + (n.off ? "" : " checked") + ">" + (n.sw || "") + n.label + "</label>" + (n.ib || "") + '<span class="n" id="n-' + n.id + '"></span></span>';
      return n.kids ? '<details class="tn d' + d + '" id="dt-' + n.id + '"' + (n.closed ? "" : " open") + '><summary class="frow d' + d + (d === 0 ? " head" : "") + '">' + row + "</summary>" + treeHtml(n.kids, d + 1) + "</details>"
        : '<div class="frow d' + d + '">' + row + "</div>";
    }).join("");
  }
  function leaves(n) { return n.kids ? [].concat.apply([], n.kids.map(leaves)) : [n]; }
  function treeSync(nodes) {
    nodes.forEach(function (n) {
      if (!n.kids) return;
      treeSync(n.kids);
      var ls = leaves(n), on = ls.filter(function (l) { return $("#" + l.id).checked; }).length, b = $("#" + n.id);
      b.checked = on === ls.length; b.indeterminate = on > 0 && on < ls.length;
    });
  }
  function treeSet(n, on) { leaves(n).forEach(function (l) { $("#" + l.id).checked = on; }); }
  function treeEach(nodes, f) { nodes.forEach(function (n) { f(n); if (n.kids) treeEach(n.kids, f); }); }
  // A box's change: a parent sets its leaves; then every parent is recomputed and the map's filters follow.
  function treeChange(roots, n) { if (n.kids) treeSet(n, $("#" + n.id).checked); treeSync(roots); }
  // END tree
  // BEGIN showFilter (tests/side-street-traffic-test.mjs reads this block)
  // Traffic Counts: a master box over actual counts (SFMTA's counts, the 2023 Slow Streets evaluation, Telraam
  // counters), SF-CHAMP, and our estimates (a count further along the street, our block model). Actual
  // counts and our estimates start folded, and our block model starts off (Bryan, 2026-12-13: "by default, have Actual
  // counts collapsed, our estimates also collapsed and don't use our block model by default"). An old link's "actual"
  // means all three count sources, "ours" both estimates.
  var FBOX = ["fa", "fs", "fx", "fm", "fc", "fb"], GKEY = ["sfmta", "slow", "telraam", "champ", "along", "model"], GDEF = [0, 1, 2, 3, 4];
  var GLAB = ["SFMTA traffic counts", "Slow Streets 2023", "Telraam counters", "SF-CHAMP model", "From a count along the street", "Our block model"];
  var leaf = function (g) { return { id: FBOX[g], label: GLAB[g], off: GDEF.indexOf(g) < 0 }; };
  var TC = [{ id: "tc", label: "Traffic Counts", ib: II.tc.b, kids: [
    { id: "fact", label: "Actual counts", closed: true, kids: [leaf(0), leaf(1), leaf(2)] },
    leaf(3),
    { id: "fe", label: "Our estimates", closed: true, kids: [leaf(4), leaf(5)] }] }];
  $("#fsrc").innerHTML = treeHtml(TC, 0) + II.tc.p;
  if (!embed && Q.get("show")) { var want = Q.get("show").replace("actual", "sfmta,slow,telraam").replace("ours", "along,model").split(","); FBOX.forEach(function (id, g) { $("#" + id).checked = want.indexOf(GKEY[g]) >= 0; }); }
  treeSync(TC);
  function shownGroups() { return [0, 1, 2, 3, 4, 5].filter(function (g) { return $("#" + FBOX[g]).checked; }); }
  function stFilter() { return ["all", [">=", ["get", "c"], 0], ["in", ["get", "g"], ["literal", shownGroups()]], ["in", ["get", "s"], ["literal", shownTypes()]], ["in", ["get", "c"], ["literal", shownCls()]]]; }
  // The range filter is the site's range key itself (src/seq-key.mjs; Bryan, 2026-12-13: "Not standard design. Please
  // follow standard design and encode it into a shared component that we always use"): its slider sets the lowest class
  // drawn, every class by default; ?min=3 in a shared link is the slider's boundary in cars a minute. KEYO is the key's
  // options, the same object the generator drew it with (KEY_JS).
  // It combines with Street type and Traffic Counts (every one must pass), through the same layer filter, no redraw.
  var KEYO = { id: "kvr", colors: VC, labels: KEYL, titles: VL, level: 0, aria: "Lowest class shown" };
  if (!embed && Q.get("min")) KEYO.level = Math.max(0, KEYL.indexOf(Q.get("min")));
  var onLevel = function () {};
  seqKey.render($("#kv"), KEYO, function () { onLevel(); });
  function shownCls() { return VC.map(function (c, k) { return k; }).filter(function (k) { return k >= KEYO.level; }); }
  // Speed Hump Requests: a master box over its three statuses, each with its dot.
  var RQ = [{ id: "lreq", label: "Speed Hump Requests", ib: II.lreq.b, kids: RL.map(function (l, i) {
    return { id: "rq" + i, label: l, sw: '<i class="dot" style="' + (i < 2 ? "background:" + RC[i] : "background:#fff;border:2px solid " + RC[i] + ";width:8px;height:8px") + '"></i>' };
  }) }];
  $("#treq").innerHTML = treeHtml(RQ, 0) + II.lreq.p;
  if (!embed && Q.get("req")) { var wq = Q.get("req").split(","); RL.forEach(function (l, i) { $("#rq" + i).checked = wq.indexOf(String(i)) >= 0; }); }
  treeSync(RQ);
  function shownReq() { return [0, 1, 2].filter(function (i) { return $("#rq" + i).checked; }); }
  function reqFilter() { return ["in", ["get", "s"], ["literal", shownReq()]]; }
  // END showFilter
  // The Street type filter: one box per type in D.stypes, all on by default; ?type=0,2 in a shared link. It narrows the
  // coloured and the grey blocks alike, through the layers' filters (no redraw).
  // BEGIN typeFilter (tests/side-street-traffic-test.mjs reads this block)
  $("#ftype").innerHTML = D.stypes.map(function (t, k) { return '<label><input type="checkbox" id="ft' + k + '" checked>' + esc(t) + '<span class="n" id="n-ft' + k + '"></span></label>'; }).join("");
  if (!embed && Q.get("type")) { var wantT = Q.get("type").split(","); D.stypes.forEach(function (t, k) { $("#ft" + k).checked = wantT.indexOf(String(k)) >= 0; }); }
  function shownTypes() { return D.stypes.map(function (t, k) { return k; }).filter(function (k) { return $("#ft" + k).checked; }); }
  function greyFilter() { return ["all", ["<", ["get", "c"], 0], [">=", ["get", "c"], -2], ["in", ["get", "s"], ["literal", shownTypes()]]]; }
  // END typeFilter
  // Every count in the panel is for the chosen region. A source's or a street type's count is its coloured blocks
  // there; a request status's, its requests there; the key's count under each class, the blocks the map draws in that
  // class with the other filters as they are (not the class boxes themselves).
  // BEGIN counts (tests/side-street-traffic-test.mjs reads this block)
  function regionCounts() {
    var g = [0, 0, 0, 0, 0, 0], t = D.stypes.map(function () { return 0; }), cls = VC.map(function () { return 0; }), q = [0, 0, 0];
    var sg = shownGroups(), sty = shownTypes();
    ST.forEach(function (x, i) {
      if (!inReg(i)) return;
      t[D.sc[i]]++;
      if (x.k < 0 || x.g < 0) return;
      g[x.g]++;
      if (sg.indexOf(x.g) >= 0 && sty.indexOf(D.sc[i]) >= 0) cls[x.k]++;
    });
    D.req.forEach(function (r, k) { if (reqInReg(k)) q[r[2]]++; });
    return { g: g, t: t, cls: cls, q: q };
  }
  function counts() {
    var c = regionCounts(), set = function (id, v) { var e = $("#n-" + id); if (e) e.textContent = n0(v); };
    FBOX.forEach(function (id, k) { set(id, c.g[k]); });
    set("fact", c.g[0] + c.g[1] + c.g[2]); set("fe", c.g[4] + c.g[5]);
    D.stypes.forEach(function (x, k) { set("ft" + k, c.t[k]); });
    [0, 1, 2].forEach(function (k) { set("rq" + k, c.q[k]); });
    set("lreq", c.q[0] + c.q[1] + c.q[2]);
    return c;
  }
  // END counts
  counts();
  $("#aboutlink").innerHTML = embed ? '<a href="https://sf-works.org/transportation/side-street-traffic/" target="_blank" rel="noopener">Open the full map</a>' : '<a href="#" id="ab">About the data</a>';
  if (!embed) $("#ab").addEventListener("click", function (e) { e.preventDefault(); $("#about").showModal(); });
  var map = sfMap.create($("#map"), { bounds: D.bounds, padding: function () { var t = $("#maptitle"); return { top: (t ? t.offsetTop + t.offsetHeight : 0) + 12, bottom: 12, left: 12, right: 12 }; } });
  if (!map) return;
  var s2 = function (v) { return n0(v); };
  // Each block's source in plain words, naming and linking the exact count or model it comes from (D.src, D.ps; Bryan,
  // 2026-12-09: "link each count to a source? And make the sources make sense in plain English").
  // BEGIN sourceLine (tests/side-street-traffic-test.mjs reads this function)
  var MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  function andList(a) { return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]; }
  function day(d) { return +d.slice(8, 10) + " " + MONTHS[+d.slice(5, 7) - 1] + " " + d.slice(0, 4); }
  function days(ds) {
    if (!ds || !ds.length) return "";
    var ym = ds[0].slice(0, 7);
    if (ds.every(function (d) { return d.slice(0, 7) === ym; })) return andList(ds.map(function (d) { return String(+d.slice(8, 10)); })) + " " + MONTHS[+ym.slice(5, 7) - 1] + " " + ym.slice(0, 4);
    if (ds.length <= 2) return andList(ds.map(day));
    var f = ds[0], l = ds[ds.length - 1];
    return ds.length + " days, " + (f.slice(0, 4) === l.slice(0, 4) ? MONTHS[+f.slice(5, 7) - 1] : month(f)) + " to " + month(l);
  }
  function a(href, text) { return '<a href="' + esc(href) + '" target="_blank" rel="noopener">' + text + "</a>"; }
  function month(d) { return MONTHS[+d.slice(5, 7) - 1] + " " + d.slice(0, 4); }
  function pdf(r) { return r.u + (r.pg ? "#page=" + r.pg : ""); }
  // A link's daily volume in SFCTA's SF-CHAMP API (hin-cut-through.py champ_url()).
  function CHAMP(l) { var ab = l.split("_"); return "https://api.sfcta.org/api/hwynet_weekday?a=eq." + ab[0] + "&b=eq." + ab[1] + "&time_period=eq.DAILY&select=a,b,time_period,v_1"; }
  // One short sentence and its link per source (Bryan, 2026-12-09: "Too much explanatory text"); the method is on About.
  function sourceLine(p, i) {
    // The site page's About is beside it; the embed sits in a doc or the white paper, so it names sf-works.org.
    if (p[2] === 4) return (embed ? a("https://sf-works.org/transportation/side-street-traffic/about/", "Our estimate") : '<a href="about/">Our estimate</a>') + ", from a model of counted blocks.";
    if (p[2] === 3) return "No figure yet.";
    var r = D.src[D.ps[i]];
    if (!r) return "";
    // The figure is the comfort map's rush hour, shaped by time of day from the count, so it reads "Based on" the count.
    if (r.t === "sfmta") return "Based on " + a(r.u, "SFMTA's count") + ", " + days(r.d) + ".";
    if (r.t === "slow") return "Based on " + a(pdf(r), "SFMTA's Slow Streets count") + ", 2023.";
    if (r.t === "telraam") return "Based on a " + a(r.u, "resident's Telraam counter") + ", " + month(r.a) + " to " + month(r.b) + ".";
    if (r.t === "champ") return "Based on the " + a(CHAMP(r.l), "SF-CHAMP") + " travel model, adjusted to SFMTA's counts.";
    if (r.t === "along") {
      var c = D.src[r.c], away = (r.n === 1 ? "the next block " : r.n + " blocks ") + r.dir;
      var what = c.t === "telraam" ? "a " + a(c.u, "Telraam count") + " on" : c.t === "slow" ? "the " + a(pdf(c), "2023 Slow Streets count") + " on" : a(c.u, "SFMTA's " + c.d[0].slice(0, 4) + " count");
      return "From " + what + " " + away + ", less residents' parked cars.";
    }
    return "";
  }
  // END sourceLine
  function blockHtml(p, i) {
    var n = p[6].map(function (k) { return D.names[k]; });
    var to = n.length > 1 && !/^Unnamed/.test(n[1]) && !/^Unnamed/.test(n[2]);
    return "<h3>" + esc(n[0] + (to ? ", " + n[1] + " to " + n[2] : "")) + "</h3>" +
      '<div class="row"><span>Street type</span><span>' + esc(D.stypes[D.sc[i]]) + "</span></div>" +
      (p[2] === 4 ? '<div class="row"><span>Cars a day</span><span>About ' + s2(p[8][0]) + ", range " + s2(p[8][1]) + " to " + s2(p[8][2]) + "</span></div>" +
        '<div class="row"><span>Rush hour</span><span>About ' + (p[1] / 60).toFixed(1) + " cars a minute</span></div>"
      : '<div class="row"><span>Rush hour</span><span>' + (p[2] === 3 ? "No figure" : "About " + (p[1] / 60).toFixed(1) + " cars a minute") + "</span></div>") +
      '<div class="srcl">' + sourceLine(p, i) + "</div>" +
      (LOW[i] ? '<div class="g">We set aside SFMTA\'s count here from ' + mon(LOW[i][1] + "-15") + ", " + n0(LOW[i][0]) + " cars a day. " +
        (LOW[i][2] === "other" ? "It read under half of the block's other counts, so the map uses those." : "That's under 4 a day for each home on the block, too few to be right.") + "</div>" : "") +
      '<div class="row"><span>Hurt here since 2021</span><span>' + (p[3] + p[5]) + "</span></div>";
  }
  var LOW = {};
  (D.low || []).forEach(function (r) { LOW[r[0]] = r.slice(1); });
  // A tap on a block or on its request dot shows the same card: the block's traffic and injuries, then its request.
  var reqOf = {};
  D.req.forEach(function (r, k) { if (r[5] >= 0) reqOf[r[5]] = k; });
  function card(i, k) {
    if (k === undefined && i >= 0) k = reqOf[i];
    return (i >= 0 ? blockHtml(D.p[i], i) : "<h3>" + esc(D.req[k][3]) + "</h3>") + (k !== undefined ? reqHtml(D.req[k]) : "");
  }
  function reqHtml(r) {
    return '<div class="row"><span>Hump request</span><span>' + RL[r[2]] + (r[4] ? " in " + r[4] : "") + "</span></div>";
  }
  map.on("load", function () {
    var b = sfMap.under(map), runs = sfMap.decode(D.lines);
    var w = function (a, c, d) { return ["interpolate", ["linear"], ["zoom"], 11, a, 14, c, 17, d]; };
    // c is a block's class on every street's scale (blockStyle), g its group for the Show filter.
    map.addSource("st", { type: "geojson", data: sfMap.collection(sfMap.features(runs).map(function (f, i) { f.properties = { i: i, c: ST[i].k, g: ST[i].g, s: D.sc[i] }; return f; })) });
    map.addLayer({ id: "st-grey", type: "line", source: "st", filter: greyFilter(), paint: { "line-color": GREY, "line-width": w(0.6, 1.2, 3) } }, b);
    var k = ["get", "c"];
    map.addLayer({ id: "st", type: "line", source: "st", filter: stFilter(), layout: { "line-cap": "round", "line-sort-key": k },
      paint: { "line-color": ["match", k, 0, VC[0], 1, VC[1], 2, VC[2], 3, VC[3], 4, VC[4], VC[5]],
        "line-width": ["interpolate", ["linear"], ["zoom"], 11, ["match", k, 0, 0.8, 1, 1, 4, 2.4, 5, 2.4, 1.8], 14, ["match", k, 0, 1.6, 1, 2, 4, 4, 5, 4, 3.2], 17, ["match", k, 0, 4, 1, 5, 4, 9, 5, 9, 7]] } }, b);
    map.addSource("req", { type: "geojson", data: sfMap.collection(D.req.map(function (r, i) { return { type: "Feature", properties: { i: i, s: r[2] }, geometry: { type: "Point", coordinates: [r[0] / 1e5, r[1] / 1e5] } }; })) });
    map.addLayer({ id: "req", type: "circle", source: "req", paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 2.2, 14, 4, 17, 7],
      "circle-color": ["match", ["get", "s"], 0, RC[0], 1, RC[1], "#ffffff"], "circle-stroke-color": ["match", ["get", "s"], 2, RC[2], "#ffffff"],
      "circle-stroke-width": ["match", ["get", "s"], 2, 1.8, 0.7] } });
    // People hurt, the site's standard injury layer (site/src/map-layers/injuries.js): the heat map under the streets,
    // so it reads at city zoom without hiding the traffic lines (Bryan, 2026-12-04: "make it more prominent, but still
    // underneath"), and zoomed in an icon per person, under the request dots.
    var injLayer = injuryLayer.add(map, injuryLayer.decode(sfMap.points(D.inj.pts), D.inj.who), { id: "inj", heatBefore: "st-grey", before: "req" });
    function writeUrl() {
      if (embed) return;
      var c = map.getCenter(), q = new URLSearchParams();
      if (KEYO.level) q.set("min", KEYL[KEYO.level]);
      if (shownTypes().length < D.stypes.length) q.set("type", shownTypes().join(",") || "none");
      if (shownGroups().join() !== GDEF.join()) q.set("show", shownGroups().map(function (g) { return GKEY[g]; }).join(",") || "none");
      if (REG && REG.d) q.set("district", String(REG.d)); else if (REG) q.set("hood", D.rg.hoods[REG.h].replace(/ /g, "_"));
      if (shownReq().length < 3) q.set("req", shownReq().join(",") || "none");
      if ($("#linj").checked) q.set("inj", "1");
      if (pinned) q.set("pin", pinned[0].toFixed(5) + "," + pinned[1].toFixed(5) + (pinned[2] ? ",r" : ""));
      q.set("v", c.lng.toFixed(4) + "," + c.lat.toFixed(4) + "," + map.getZoom().toFixed(2));
      history.replaceState(null, "", location.pathname + "?" + q.toString());
    }
    // Outside the chosen region the map dims under a white veil, the world with the region cut out, as the Street
    // Safety map does; picking a region zooms to it.
    map.addSource("mask", { type: "geojson", data: sfMap.collection([]) });
    map.addLayer({ id: "mask", type: "fill", source: "mask", paint: { "fill-color": "#ffffff", "fill-opacity": 0.6 } });
    map.addLayer({ id: "mask-edge", type: "line", source: "mask", paint: { "line-color": "#4b5563", "line-width": 1.2 } });
    function regionMask() {
      var g = regionShape();
      map.getSource("mask").setData(sfMap.collection(g ? [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]].concat(g.map(function (poly) { return poly[0]; })) } }] : []));
    }
    function fitRegion(ms) {
      var g = regionShape(), b0 = [180, 90, -180, -90];
      if (!g) { map.fitBounds(D.bounds, { padding: 12, duration: ms }); return; }
      g.forEach(function (poly) { poly[0].forEach(function (c) { b0 = [Math.min(b0[0], c[0]), Math.min(b0[1], c[1]), Math.max(b0[2], c[0]), Math.max(b0[3], c[1])]; }); });
      var t = $("#maptitle"), top = (t ? t.offsetTop + t.offsetHeight : 0) + 12;
      map.fitBounds([[b0[0], b0[1]], [b0[2], b0[3]]], { padding: { top: top, bottom: 16, left: 16, right: 16 }, duration: ms });
    }
    var picker = areaPicker(function (v) { REG = regionOf(v); picker.show(regionValue(REG)); regionMask(); fitRegion(600); layers(); });
    picker.show(regionValue(REG));
    regionMask();
    function layers() {
      map.setFilter("st", stFilter());
      map.setFilter("st-grey", greyFilter());
      counts();
      map.setFilter("req", reqFilter());
      map.setLayoutProperty("req", "visibility", shownReq().length ? "visible" : "none");
      injLayer.show($("#linj").checked);
      writeUrl();
    }
    [TC, RQ].forEach(function (roots) { treeEach(roots, function (n) { $("#" + n.id).addEventListener("change", function () { treeChange(roots, n); layers(); }); }); });
    D.stypes.forEach(function (t, k) { $("#ft" + k).addEventListener("change", layers); });
    onLevel = layers;
    $("#linj").addEventListener("change", layers);
    var v = (Q.get("v") || "").split(",").map(Number);
    if (!embed && v.length === 3 && v.every(isFinite)) map.jumpTo({ center: [v[0], v[1]], zoom: v[2] });
    else if (REG) fitRegion(0);
    layers();
    map.on("moveend", writeUrl);
    $("#share").addEventListener("click", function () {
      writeUrl();
      var url = location.href, btn = $("#share");
      var done = function (t) { btn.textContent = t; setTimeout(function () { btn.textContent = "Share"; }, 1600); };
      if (navigator.share && matchMedia("(max-width: 760px)").matches) { navigator.share({ title: document.title, url: url }).catch(function () {}); return; }
      // A framed page (the board) may refuse the clipboard API, so fall back to a selected textarea, then a prompt.
      var old = function () {
        var ta = document.createElement("textarea");
        ta.value = url; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select();
        var ok = false; try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
        document.body.removeChild(ta);
        if (ok) done("Link copied"); else prompt("Copy this link", url);
      };
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(url).then(function () { done("Link copied"); }, old); else old();
    });
    // A tap opens one card for a block: its traffic and injuries, then its request if it has one.
    // The picked block is in the address as a point (?pin=lng,lat, with ",r" for a request dot), so a link still finds
    // it after the block list is rebuilt.
    var pop = new maplibregl.Popup({ focusAfterOpen: false, closeOnClick: false, maxWidth: "220px", offset: 14 }), pinned = null, swapping = false;
    function mid(r) { var k = Math.floor((r.length - 1) / 2), p = r[k], q = r[k + 1] || p; return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; }
    function dot(k) { return [D.req[k][0] / 1e5, D.req[k][1] / 1e5]; }
    function openCard(bi, k, at) {
      map.setFilter("sel", ["==", ["get", "i"], bi]);
      swapping = true; pop.setLngLat(at).setHTML(card(bi, k)).addTo(map); swapping = false;
      pinned = k !== undefined ? dot(k).concat("r") : mid(runs[bi]);
      writeUrl();
    }
    pop.on("close", function () { if (swapping) return; pinned = null; map.setFilter("sel", ["==", ["get", "i"], -1]); writeUrl(); });
    map.addLayer({ id: "sel", type: "line", source: "st", filter: ["==", ["get", "i"], -1], layout: { "line-cap": "round" }, paint: { "line-color": "#15181c", "line-width": w(3, 5, 9), "line-opacity": 0.9 } }, "req");
    function nearest(pt, layers, r) {
      var f = map.queryRenderedFeatures([[pt.x - r, pt.y - r], [pt.x + r, pt.y + r]], { layers: layers }), best = null, bd = 1e9;
      f.forEach(function (g) {
        var c = g.geometry.type === "Point" ? map.project(g.geometry.coordinates) : null;
        var dd = c ? Math.hypot(c.x - pt.x, c.y - pt.y) : r;
        if (dd < bd) { bd = dd; best = g; }
      });
      return best;
    }
    map.on("click", function (e) {
      var z = map.getZoom(), rr = z <= 11 ? 2.2 : z >= 17 ? 7 : z <= 14 ? 2.2 + (z - 11) * 0.6 : 4 + (z - 14);
      var on = map.getLayoutProperty("req", "visibility") !== "none";
      // Below zoom 12 the dots are specks, so the street under the finger wins; closer in, a dot hit wins.
      var f = on && z >= 12 ? nearest(e.point, ["req"], rr + 1.5) : null;
      if (!f) f = sfMap.near(map, e.point, ["st", "st-grey"])[0];
      if (!f && on) f = nearest(e.point, ["req"], rr + 1.5);
      if (!f) { pop.remove(); return; }
      var bi = f.layer.id === "req" ? D.req[f.properties.i][5] : f.properties.i;
      openCard(bi, f.layer.id === "req" ? f.properties.i : undefined, e.lngLat);
    });
    var pin = (Q.get("pin") || "").split(",");
    if (!embed && pin.length > 1) {
      var want = [+pin[0], +pin[1]], best = -1, bd = 0.0005, pts = pin[2] === "r" ? D.req.map(function (r, k) { return dot(k); }) : runs.map(function (r, i) { return ST[i].k >= -2 ? mid(r) : null; });
      pts.forEach(function (c, i) { if (!c) return; var d = Math.hypot((c[0] - want[0]) * 0.79, c[1] - want[1]); if (d < bd) { bd = d; best = i; } });
      if (best >= 0) { if (pin[2] === "r") openCard(D.req[best][5], best, want); else openCard(best, undefined, want); }
    }
    ["req", "st"].forEach(function (l) { map.on("mouseenter", l, function () { map.getCanvas().style.cursor = "pointer"; }); map.on("mouseleave", l, function () { map.getCanvas().style.cursor = ""; }); });
    map.once("idle", function () { window.__ready = 1; });
  });
}
if (D) start(); else fetch("data.json").then(function (r) { return r.json(); }).then(function (d) { D = d; start(); });
</script>
<script>
// In a doc frame, tell the doc how tall the embed is; without it the board's frame stays at its 320px default.
(function () {
  if (window.parent === window) return;
  var lastH = 0;
  function post() {
    var app = document.querySelector(".app");
    // The page's own height, never documentElement.scrollHeight: that is at least the frame's height, so the frame could only grow.
    var h = Math.ceil((app || document.body).getBoundingClientRect().height) + 4;
    if (Math.abs(h - lastH) < 2) return; lastH = h;
    try { parent.postMessage({ type: "sfworks:height", block: new URLSearchParams(location.search).get("block") || "side-street-traffic", height: h }, "*"); } catch (e) {}
  }
  post(); addEventListener("load", post); addEventListener("resize", post);
  if ("ResizeObserver" in window) new ResizeObserver(post).observe(document.body);
})();
</script>
</body></html>
"""


# The key's markup from the site's shared component, with the page's own ramp (VC in PAGE) and classes (CLASSES).
KEY_JS = r"""
import { seqKeyHtml, seqKeyAttrs, SEQ_KEY_CSS, SEQ_KEY_JS } from "./site/src/seq-key.mjs";
const colors = ["#66aa9f", "#a47600", "#9c4510", "#6c2632", "#3a1640", "#08040c"];
const labels = ["0", "1.5", "3", "6", "12", "21", ""];
const titles = ["Under 1.5 a minute (Slow Street level)", "1.5 to 3 a minute", "3 to 6 a minute", "6 to 12 a minute", "12 to 21 a minute", "21 or more a minute"];
process.stdout.write(JSON.stringify({ titles, css: SEQ_KEY_CSS, attrs: seqKeyAttrs(colors.length), js: SEQ_KEY_JS, labels, html: seqKeyHtml({ id: "kvr", colors, labels, titles, aria: "Lowest class shown" }) }));
"""


# The page's shared components: Web Awesome, the info icon on each section header (site/src/info-icon.mjs; Bryan,
# 2026-12-13: "Please only have an (i) on the headers"), and the Region selector (site/src/area-select.mjs).
KIT_JS = r"""
import { WA_HEAD, INFO_ICON_CSS, infoButton, infoPopover, infoIcon } from "./site/src/info-icon.mjs";
import { areaControl, AREA_CSS, AREA_JS } from "./site/src/area-select.mjs";
const info = JSON.parse(process.argv[1]);
const ii = {};
for (const [k, v] of Object.entries(info)) ii[k] = { b: infoButton("ii-" + k, v.label), p: infoPopover("ii-" + k, v.items), both: infoIcon("ii-" + k, v.label, v.items) };
process.stdout.write(JSON.stringify({ head: WA_HEAD, css: INFO_ICON_CSS + AREA_CSS, js: AREA_JS, area: areaControl({ label: "Region" }), ii }));
"""

_A = lambda u, t: f'<a href="{u}" target="_blank" rel="noopener">{t}</a>'  # noqa: E731
_TC = "https://www.sfmta.com/TrafficCounts"
_SLOW = "https://www.sfmta.com/media/35298/download?inline#page=22"


def info_items(meta):
    """One short line per item in each section, with its source link, for the section header's (i) popover."""
    tel = meta["counted"].get("telraam_window") or ["", ""]
    mon = lambda d: dt.date.fromisoformat(d[:10]).strftime("%b %Y") if d else ""  # noqa: E731
    return {
        "key": {"label": "the scale", "items": [
            "<b>Under 1.5 a minute</b> is SFMTA's Slow Streets level, under 1,000 cars a day (" + _A(_SLOW, "2023 Slow Streets Evaluation Report, p. 22") + ").",
            "<b>Each class above</b> doubles up to 12 a minute; the top split, 21, is the busier blocks' median.",
            "<b>The slider</b> under the key hides the classes below the one it sits on."]},
        "type": {"label": "street types", "items": [
            "<b>Residential</b>: DataSF's " + _A("https://data.sfgov.org/d/3psu-pn9h", "street centerlines") + " class 5, not a main road in SFCTA's SF-CHAMP model. A Muni line doesn't change that.",
            "<b>Through-route</b>: class 5, but a main road in " + _A("https://www.sfcta.org/tools-data/tools/sf-champ", "SF-CHAMP") + ", or a ramp or tunnel.",
            "<b>Collector</b>: DataSF class 4.",
            "<b>Arterial or major street</b>: DataSF class 3 or 2."]},
        "tc": {"label": "traffic counts", "items": [
            "<b>SFMTA traffic counts</b>: tube and video counts on its " + _A(_TC, "Traffic Counts") + " page, " + f"{meta['counted']['years']['sfmta'][0]} to {meta['counted']['years']['sfmta'][1]}.",
            "<b>2023 Slow Streets evaluation</b>: SFMTA's weekday counts on each Slow Street (" + _A("https://www.sfmta.com/project-updates/2023-slow-streets-evaluation-report", "report") + ").",
            "<b>Telraam counters</b>: residents' window counters on " + _A("https://telraam.net", "telraam.net") + f", {mon(tel[0])} to {mon(tel[1])}.",
            "<b>SF-CHAMP model</b>: SFCTA's " + _A("https://www.sfcta.org/tools-data/tools/sf-champ", "travel model") + ", scaled to SFMTA's counts.",
            "<b>From a count along the street</b>: a count further along the same street, less the cars the homes in between could park.",
            "<b>Our block model</b>: off by default; a rough figure for every other residential block, after " + _A("https://arxiv.org/html/2510.18548v1", "Yao and Graham") + ". See About."]},
        "lreq": {"label": "speed hump requests", "items": [
            "Resident applications in " + _A("https://data.sfgov.org/d/abhw-ffzx", "DataSF's mid-block traffic calming list") + ". Requests SFMTA turned down aren't in it.",
            "<b>Built</b>: the humps are in. <b>Accepted</b>: passed SFMTA's screening, waiting for design or construction. <b>Not yet reviewed</b>: SFMTA hasn't measured the street."]},
    }


def _in_ring(x, y, ring):
    inside = False
    j = len(ring) - 1
    for k in range(len(ring)):
        xi, yi = ring[k][0], ring[k][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = k
    return inside


def _in_multi(x, y, polys):
    """A point in a MultiPolygon's coordinates: inside an outer ring and outside its holes."""
    return any(_in_ring(x, y, poly[0]) and not any(_in_ring(x, y, h) for h in poly[1:]) for poly in polys)


def regions(points):
    """The Region selector's areas (site/src/area-select.mjs, Bryan, 2026-12-13: "replace it with a 'Region' selector
    like the other maps"): the Street Safety map's own Supervisor districts (site/data/supervisor-districts.json) and 41
    analysis neighborhoods (site/data/street-safety/map.json hoods). Returns each point's district number (0 for none)
    and neighborhood index (-1 for none), plus the shapes, which the page zooms to and dims outside of."""
    dist = json.loads((ROOT / "site/data/supervisor-districts.json").read_text())["districts"]
    hoods = json.loads((ROOT / "site/data/street-safety/map.json").read_text())["hoods"]
    hoods = sorted(hoods, key=lambda h: h["name"])
    multi = lambda g: g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
    shapes = [(int(d["district"]), d["coords"]) for d in dist]
    hshapes = [multi(h["geom"]) for h in hoods]

    def box(polys):
        xs = [c[0] for p in polys for c in p[0]]
        ys = [c[1] for p in polys for c in p[0]]
        return min(xs), min(ys), max(xs), max(ys)
    dbox = [box(c) for _, c in shapes]
    hbox = [box(c) for c in hshapes]

    def find(x, y, boxes, polys):
        for k, (b, c) in enumerate(zip(boxes, polys)):
            if b[0] <= x <= b[2] and b[1] <= y <= b[3] and _in_multi(x, y, c):
                return k
        return -1
    rd, rh = [], []
    for x, y in points:
        k = find(x, y, dbox, [c for _, c in shapes])
        rd.append(shapes[k][0] if k >= 0 else 0)
        rh.append(find(x, y, hbox, hshapes))
    return {"d": rd, "h": rh, "hoods": [h["name"] for h in hoods],
            "dgeo": {str(n): c for n, c in shapes}, "hgeo": hshapes}


def pct(v):
    return f"{round(100 * v)}%"


def about(meta):
    R = meta["residential"]
    Mo = meta["modelled"]
    q = meta["requests"]
    K = meta["counted"]
    M = meta["main"]
    return f"""<p>The counts cover {R['blocks']:,} residential blocks: DataSF's street class 5 (residential), with or without a Muni line, and not a main road in SFCTA's SF-CHAMP travel model. Main streets and through-routes are left out of the counts, because they stay open as through routes, but the map colors them on the same scale, and the Street type filter picks which kinds of street it draws.</p>
<p><b>The scale</b> starts at SFMTA's Slow Streets level. When the SFMTA Board made Slow Streets permanent, every Slow Street was to keep "average daily vehicle volumes lower than 1,000" (<a href="https://www.sfmta.com/media/35298/download?inline#page=22">2023 Slow Streets Evaluation Report, p. 22</a>). On counted residential blocks the busier rush hour carries about {pct(Mo['rush_share_of_daily'])} of the day's cars, so 1,000 a day is about {round(1000 * Mo['rush_share_of_daily'] / 60, 1)} cars a minute; at the peak-hour share in SFMTA's own counts it's about 1.7. Blocks under 1.5 a minute are teal, and each class above doubles, up to 12.</p>
<p><b>Cars at rush hour</b> are the <a href="/transportation/comfort-map/">comfort map</a>'s figures: two-way cars in the average hour of the busier of the weekday morning peak (6 to 9 am) and evening peak (3:30 to 6:30 pm). A block's figure is an actual count (SFMTA's traffic counts, its 2023 Slow Streets evaluation, or a resident's Telraam counter), SFCTA's SF-CHAMP travel model adjusted to match SFMTA's counts, or our estimate. Where a block has no count but a block further along the same street does, we start from that count and take off the cars the homes in between could park, assuming every one of their cars comes home in that hour. Tap a block to see its source, with a link to the count or model. The Show filter picks which sources the map draws: SFMTA's traffic counts, its 2023 Slow Streets evaluation, Telraam counters, SF-CHAMP or our estimates. {R['with_figure']:,} blocks have one. Of the {R['over']:,} over 2 cars a minute, {R['over_by_source']['measured']:,} are counted and {R['over_by_source']['modelled'] + R['over_by_source']['carried']:,} are SF-CHAMP or estimated from a count further along the street. In the morning peak alone, {R['over_am']:,} blocks are over the line.</p>
<p><b>Our block model</b> covers the {Mo['blocks']:,} residential blocks with no count, no SF-CHAMP figure and no count further along the street. Park, private and car-free roads ({Mo['grey_not_modelled']:,} blocks) stay grey. We gave each one a rough daily figure from our own model, fitted to the counted blocks, and a range that held the count on about 8 in 10 counted blocks when we tested it. We scale the modelled figures down in two steps. First, so that 3 in 4 counted blocks carry at least the model's figure. Then we cut every figure by another quarter, because the quietest counted blocks still read high. On counted blocks the model didn't see, {pct(Mo['held_out_shown']['over_share'])} carry less than the figure shown, and the typical figure is {pct(Mo['held_out_shown']['median_estimate_over_count'])} of the count. They're never in the totals above. The model follows <a href="https://arxiv.org/html/2510.18548v1">Yao and Graham's method</a> for minor roads in England and Wales. It's a quantile random forest over each block's street class, lanes, one-way status and speed limit, where it sits in the street network (how many shortest trips within a mile and three miles pass along it, and how far it is to an arterial), the busiest main street nearby, the nearest counts, people and jobs within a quarter mile and two thirds of a mile (2020 Census, LEHD 2023 jobs), the travel zone's land use (MTC), Muni lines and schools nearby, fitted to {Mo['training_blocks']:,} counted blocks (<a href="https://github.com/fryanpan/sf-works-site/blob/main/tools/street-safety/block-volume-model.py">the code</a>). We tested it by hiding one neighborhood's counts at a time and predicting them from the rest. On counted residential blocks it explains {pct(Mo['cv']['r2_log'])} of the variation in log traffic, where the street class's median alone explains none, and the typical miss is {pct(Mo['cv']['median_error_share'])} ({Mo['cv']['median_error_cars']:,} cars a day). It's weakest at the ends: it puts the quietest blocks too high and the busiest too low. SFMTA counted many streets because residents asked for calming, so counted blocks lean busy and the quietest grey blocks probably read high too. A dashed block's color is a guess; its range on tap says how rough.</p>
<p><b>Main streets and through-routes</b> ({M['blocks']:,} blocks) have an actual count on {M['counted']:,} blocks and the <a href="/transportation/comfort-map/about">comfort map</a>'s SFCTA SF-CHAMP model, adjusted to match SFMTA's counts, on {M['modelled']:,}; the {M['no_figure']:,} with neither are grey.</p>
<p><b>Counted blocks</b>, {K['blocks']:,} of them on every kind of street: {K['by_source']['sfmta']:,} from SFMTA's <a href="https://www.sfmta.com/TrafficCounts">traffic counts</a> ({K['years']['sfmta'][0]} to {K['years']['sfmta'][1]}), {K['by_source']['slow_streets']:,} from its <a href="https://www.sfmta.com/project-updates/2023-slow-streets-evaluation-report">2023 Slow Streets evaluation</a> and {K['by_source']['telraam']:,} from residents' <a href="https://telraam.net">Telraam</a> counters. Main streets carry far more than side streets, so the scale doubles up to 12 cars a minute and splits the busier blocks in half at 21. {K['over']:,} counted blocks are over 2 cars a minute.</p>
<p>{R['over_with_request']:,} of the busy blocks have a speed hump request. Compared like for like (counted against counted, modelled against modelled), quieter blocks have requests about as often. SFMTA counted many streets because residents applied, so the data can't say whether busy streets draw more requests.</p>
<p><b>Speed hump requests</b> are SFMTA's resident applications in <a href="https://data.sfgov.org/d/abhw-ffzx">DataSF's mid-block traffic calming list</a>, as of {q['as_of']}. Built means the devices are in. Accepted means the request passed SFMTA's screening and waits for design or construction. Not yet reviewed means SFMTA hasn't measured the street. Requests SFMTA turned down aren't in the data, so the map can't show them. SFMTA stopped taking new applications in July 2025.</p>
<p><b>People hurt</b> are everyone in a police crash report from {meta['injuries']['from'][:4]} to {meta['injuries']['to']}, from <a href="https://data.sfgov.org/d/nwes-mmgh">DataSF nwes-mmgh</a>. A person counts toward a block mid-block when they were hurt within 60 feet of it, nearer it than any other block, and more than {CORNER_FT} feet from either end. Most reports are placed at an intersection, so a person hurt within {CORNER_FT} feet of a corner counts toward every block meeting there. {R['over_with_injury']:,} busy blocks had someone hurt mid-block since 2021, and {R['over_with_injury_or_corner']:,} counting corners.</p>
<h2>Updates</h2><p>This draft is a snapshot: its data was last updated {meta['data_updated']}. We rebuild it by hand when the comfort map is rebuilt; it isn't on a regular refresh yet.</p>"""


def main():
    meta, data = build()
    env = {k: v for k, v in os.environ.items() if k != "GOOGLE_MAPS_KEY"}   # board frames refuse Google tiles
    page = PAGE.replace("__ABOUT__", about(meta))
    # The legend: the site's range key (src/seq-key.mjs) with no slider, one swatch per class on the ramp, a number at
    # each boundary in cars a minute. Bryan, 2026-12-12: "standard sequential categorical legend".
    assert re.search(r'var VC = (\[[^\]]*\])', PAGE).group(1) in KEY_JS, "the key's colours aren't the map's VC"
    key = json.loads(subprocess.run(["node", "--input-type=module", "-e", KEY_JS], cwd=ROOT, capture_output=True, text=True, check=True).stdout)
    page = (page.replace("__SEQ_KEY_CSS__", key["css"] + "\n" + key["js"]).replace("__KEY_ATTRS__", key["attrs"]).replace("__KEY__", key["html"])
            .replace("var KEYL = __KEYL__;", "var KEYL = " + json.dumps(key["labels"]) + ";"))
    kit = json.loads(subprocess.run(["node", "--input-type=module", "-e", KIT_JS, json.dumps(info_items(meta))], cwd=ROOT, capture_output=True, text=True, check=True).stdout)
    page = (page.replace("__WA_HEAD__", kit["head"]).replace("__KIT_CSS__", kit["css"]).replace("__AREA_JS__", kit["js"]).replace("__AREA__", kit["area"])
            .replace("__II_KEY__", kit["ii"]["key"]["b"]).replace("__II_TYPE__", kit["ii"]["type"]["b"])
            # each popover sits after its header, not inside it, so opening it can't change the header's line box
            .replace("__II_KEY_POP__", kit["ii"]["key"]["p"]).replace("__II_TYPE_POP__", kit["ii"]["type"]["p"])
            .replace("var II = __II__;", "var II = " + json.dumps({k: {"b": v["b"], "p": v["p"]} for k, v in kit["ii"].items() if k in ("tc", "lreq")}).replace("<", "\\u003c") + ";"))
    assert "__" not in re.sub(r"__(DATA|TITLE|MODE|MAP_HEAD|ROOT_TOKENS|INJURY_LAYER)__|__proto__|__ready", "", page.split("<script>")[0]), "a placeholder is left in the page head"
    # The site page and the embed both colour every street, so both titles name them all.
    SITE.mkdir(parents=True, exist_ok=True)
    js = lambda v: json.dumps(v, separators=(",", ":"), sort_keys=True).replace("<", "\\u003c")  # noqa: E731
    (SITE / "page.html").write_text(page.replace("__TITLE__", "Rush-Hour Traffic on San Francisco Streets").replace("__MODE__", "site").replace("var D = __DATA__;", "var D = null;"))
    (SITE / "data.json").write_text(js(data) + "\n")
    (SITE / "meta.json").write_text(json.dumps(meta, indent=1, sort_keys=True) + "\n")
    head = subprocess.run(["node", "--input-type=module", "-e", "import {MAP_HEAD} from './site/src/maplibre.mjs'; process.stdout.write(MAP_HEAD)"],
                          cwd=ROOT, capture_output=True, text=True, check=True, env=env).stdout
    tokens = re.search(r":root\s*\{[^}]*\}", (ROOT / "site/src/layout.mjs").read_text()).group(0)
    injury_layer = subprocess.run(["node", "--input-type=module", "-e", "import {INJURY_LAYER_JS} from './site/src/map-layers/index.mjs'; process.stdout.write(INJURY_LAYER_JS)"],
                                  cwd=ROOT, capture_output=True, text=True, check=True).stdout
    head += "\n" + injury_layer
    html = (page.replace("__INJURY_LAYER__\n", "").replace("__TITLE__", "Estimated Rush-Hour Traffic on San Francisco Streets").replace("__MAP_HEAD__", head).replace("__ROOT_TOKENS__", tokens).replace("__MODE__", "embed")
            .replace("var D = __DATA__;", "var D = " + js(data) + ";"))
    EMBED.parent.mkdir(parents=True, exist_ok=True)
    EMBED.write_text(html)
    # The full map as one standalone file with its data inline, for the board's mockup of the site page.
    RUNS.mkdir(parents=True, exist_ok=True)
    (RUNS / "tool.html").write_text(page.replace("__INJURY_LAYER__\n", "").replace("__TITLE__", "Rush-Hour Traffic on San Francisco Streets").replace("__MAP_HEAD__", head)
                                    .replace("__ROOT_TOKENS__", tokens).replace("__MODE__", "site").replace("var D = __DATA__;", "var D = " + js(data) + ";"))
    R = meta["residential"]
    print(f"wrote {EMBED} ({len(html) // 1024} KB) and {SITE.relative_to(ROOT)}: {R['over']:,} of {R['with_figure']:,} residential blocks with a figure "
          f"over {THRESHOLD} an hour; {R['over_with_request']:,} with a request, {R['over_with_injury']:,} with someone hurt", file=sys.stderr)
    if "--no-shot" in sys.argv:
        return
    RUNS.mkdir(parents=True, exist_ok=True)
    for name, page_, w, h in (("embed-1366.png", "index.html", 1366, 768), ("embed-390.png", "_phone.html", 600, 1200)):
        if page_ == "_phone.html":
            (EMBED.parent / "_phone.html").write_text('<!doctype html><html><body style="margin:0"><iframe src="index.html" '
                                                     'style="width:390px;height:1200px;border:0"></iframe></body></html>')
        shoot(EMBED.parent, page_, RUNS / name, w, h)
        print("wrote", RUNS / name, file=sys.stderr)


def shoot(root, page, out, w, h):
    """A headless Chrome screenshot of a page served over http from root."""
    import shutil
    import socket
    import tempfile
    import time
    js = r"""
import { spawn } from "node:child_process";
import fs from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
const [url, out, w, h, profile] = process.argv.slice(1);
const port = 9500 + Math.floor(Math.random() * 100);
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-first-run", "--hide-scrollbars",
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
try {
  let t;
  for (let i = 0; i < 50 && !t; i++) { await sleep(200); try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === "page"); } catch {} }
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let seq = 0; const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const send = (method, params = {}) => new Promise((r) => { const id = ++seq; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: +w, height: +h, deviceScaleFactor: 1, mobile: false });
  await send("Page.navigate", { url });
  await sleep(9000);
  const s = await send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(out, Buffer.from(s.result.data, "base64"));
  ws.close();
} finally { chrome.kill(); }
"""
    with socket.socket() as so:
        so.bind(("127.0.0.1", 0))
        port = str(so.getsockname()[1])
    srv = subprocess.Popen([sys.executable, "-m", "http.server", port, "--bind", "127.0.0.1", "--directory", str(root)],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    prof = tempfile.mkdtemp(prefix="chrome-shot-sst-")
    try:
        time.sleep(0.8)
        subprocess.run(["node", "--input-type=module", "-e", js, f"http://127.0.0.1:{port}/{page}", str(out), str(w), str(h), prof], check=True)
    finally:
        srv.terminate()
        shutil.rmtree(prof, ignore_errors=True)


if __name__ == "__main__":
    main()
