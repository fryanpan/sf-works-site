"""Main streets the Street Roles map makes local: the blocks of site/data/street-roles/streets.json whose role is
"local" (blocks.role, an index into roles) although the city's street classification calls them a main street
(blocks.cls 2, 3 or 4: major, arterial or collector). Almost all are the map's "par" rule, a main street with a busier
parallel through street within a block. A local-access-only main street keeps every address reachable by car and
takes through trips off the block (diverters, turn rules, through bans at the block ends), the treatment of the
analysis/crash-profiles fix local-access-main-streets.

    blocks(streets, area)    the block indexes, for area None (citywide) or a district name ("District 3")
    districts(streets)       each block's supervisor district: outcomes.py's block_districts()
    parallel(streets, idx, dist)   the through blocks of the parallel streets those blocks' through traffic moves to
    sectors(streets, area)   a circulation plan's sector streets and the through streets around them: every block
                             with a local or bike role (local traffic only) in the area, and its through-role blocks

Standard library only."""
import importlib.util
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STREETS = os.path.join(ROOT, "site", "data", "street-roles", "streets.json")
OUTCOMES = os.path.join(ROOT, "analysis", "crash-profiles", "outcomes.py")   # block_districts()
MAIN_CLASSES = (2, 3, 4)
DEFAULT_AREA = "District 3"   # Financial District, Union Square, Chinatown, North Beach: downtown's core


def load():
    return json.load(open(STREETS, encoding="utf-8"))


def districts(streets):
    """Each block's supervisor district ("District 1" to "District 11"), or None: analysis/crash-profiles/outcomes.py's
    block_districts(), loaded from there so the two scripts place blocks with one rule."""
    mod = sys.modules.get("crash_outcomes")
    if mod is None:
        spec = importlib.util.spec_from_file_location("crash_outcomes", OUTCOMES)
        mod = importlib.util.module_from_spec(spec)
        sys.modules["crash_outcomes"] = mod
        spec.loader.exec_module(mod)
    return mod.block_districts(streets)


def parallel(streets, idx, dist):
    """Indexes of the through-role blocks of the parallel through streets the map names for the blocks in idx
    (streets.json parallel.demoted: street -> [feet, parallel street], or a ruling's beside where rulings.json made the
    block local), in the same districts: where the through drivers a local-access street turns away go."""
    B = streets["blocks"]
    through = streets["roles"].index("through")
    beside = {i: r["beside"] for r in streets.get("rulings", ()) if r["role"] == "local" for i in r["blocks"]}
    want = set()
    for i in idx:
        p = streets["parallel"]["demoted"].get(B["name"][i])
        if i in beside:
            want.add((beside[i], dist[i]))
        elif p:
            want.add((p[1], dist[i]))
    return [j for j in range(len(B["cnn"])) if B["role"][j] == through and (B["name"][j], dist[j]) in want]


def blocks(streets, area=DEFAULT_AREA, dist=None):
    """Indexes of the local-role main-street blocks, in one district (area) or citywide (area None)."""
    B = streets["blocks"]
    local = streets["roles"].index("local")
    if area is not None and dist is None:
        dist = districts(streets)
    return [i for i in range(len(B["cnn"])) if B["role"][i] == local and B["cls"][i] in MAIN_CLASSES
            and (area is None or dist[i] == area)]


SECTOR_ROLES = ("local", "bike")   # the map's local-traffic-only roles; walk blocks carry no cars


def sectors(streets, area=DEFAULT_AREA, dist=None):
    """(sector, through): indexes of the blocks inside a circulation plan's sectors, every block in the area whose
    Street Roles role is local or bike (local traffic only, any street class), and of the area's through-role
    blocks, where the traffic that can no longer cross a sector goes. analysis/crash-profiles/outcomes.py scores the
    circulation-plan-sectors fix on them."""
    B = streets["blocks"]
    roles = streets["roles"]
    want = {roles.index(r) for r in SECTOR_ROLES}
    through = roles.index("through")
    if dist is None:
        dist = districts(streets)
    inside = [i for i in range(len(B["cnn"])) if dist[i] == area]
    return [i for i in inside if B["role"][i] in want], [i for i in inside if B["role"][i] == through]
