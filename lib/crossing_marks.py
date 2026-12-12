"""Whether an OpenStreetMap crossing node is marked, shared by tools/travel/crossing-markings.py (the walking comfort
score, whose docstring gives the reasons) and tools/street-safety/hin_crash_cards.py (the crash diagrams)."""
MARKED_CROSSING = ("marked", "zebra", "uncontrolled")
NOT_MARKINGS = ("no", "surface")


def classify(crossing, markings):
    """1 marked, 0 unmarked, None unknown (tools/travel/crossing-markings.py, MARKED)."""
    mk = set((markings or "").split(";")) - {""}
    cr = set((crossing or "").split(";")) - {""}
    if mk:
        if "no" in mk or (cr == {"unmarked"} and mk & set(NOT_MARKINGS)):
            return 0   # "zebra;no" on an unmarked crossing reads unmarked
        return None if mk <= set(NOT_MARKINGS) else 1
    if cr & set(MARKED_CROSSING):
        return 1
    if cr == {"unmarked"}:
        return 0
    return None
