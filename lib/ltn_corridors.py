"""The calmed bike corridors through low-traffic cells, for the crash fix tool's package "LTN cells with calmed bike
corridors" (fix-map.py prices it, outcomes.py scores it, so both read the same blocks from here).

    from lib import ltn_corridors
    c = ltn_corridors.corridors(streets["blocks"], streets["roles"], place_blocks, humped)
    c["corridor"], c["humps"], c["hump_ft"]

Bryan, 2026-12-03, on how much an LTN slows cars: "i think LTNs need to be combined with humps and/or Slow Streets or
bike priority streets on some corridors to create a safe bikeway." So the package filters every candidate cell, as
the LTN cell program does, and calms the bike streets that run through the cells, not every block. The corridors are
the blocks inside a cell (fix-reach.json place_blocks ltn_cell) that the Biking and Rolling Plan's North Star map
puts on a Shared street ("Shared" or "Shared L3", the plan's bike priority streets; streets.json plan H or L), or
that are a Slow Street today (place_blocks slow_street, DataSF hkz3-itiu). Stairways and paths are left out.

A corridor block gets speed humps when it has none today (calm-inputs.json humped, from DataSF abhw-ffzx), is off a
Muni line, and has one lane a direction. SFMTA's humps are a residential street device; a bus street takes cushions,
and the hump figure is SF's own counts on humped residential blocks [inference -- mine]. The other corridor blocks
keep the filters' effect only.

The filters' own speed cut (outcomes.py FILTERS) lands only on cell blocks a filter would sit on and that haven't
already had a speed treatment: not humped today, not a Slow Street today (SFMTA's 2023 evaluation speeds on those
blocks already show the Slow Street's effect, which sets FILTERS' high), off a Muni line and one lane a direction.
Nothing here reads crashes, so the rule is the same for the cost and the calm figure.
"""

PLAN_SHARED = ("H", "L")   # streets.json plan codes: "Shared" and "Shared L3"


def corridors(B, roles, place, humped):
    """B: streets.json blocks; roles: streets.json roles; place: fix-reach.json place_blocks; humped: CNNs with humps,
    cushions or tables today. Returns {"cell": [i], "corridor": [i], "humps": [i], "filter_slowed": [i], "hump_ft": feet, "corridor_ft":
    feet}, block indexes in streets.json order."""
    cells, slow, humped = set(place["ltn_cell"]), set(place["slow_street"]), set(humped)
    n = len(B["cnn"])
    cell = [i for i in range(n) if B["cnn"][i] in cells and roles[B["role"][i]] != "walk"]
    corridor = [i for i in cell if B["plan"][i] in PLAN_SHARED or B["cnn"][i] in slow]
    humps = [i for i in corridor if B["cnn"][i] not in humped and not B["muni"][i] and B["dir"][i] < 2]
    slowed = [i for i in cell if B["cnn"][i] not in humped and B["cnn"][i] not in slow and not B["muni"][i] and B["dir"][i] < 2]
    return {"cell": cell, "corridor": corridor, "humps": humps, "filter_slowed": slowed,
            "corridor_ft": sum(B["ft"][i] for i in corridor), "hump_ft": sum(B["ft"][i] for i in humps)}
