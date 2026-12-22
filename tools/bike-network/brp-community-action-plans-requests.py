"""Place the located asks in the 2025 Biking and Rolling Plan Community Action Plans (Mission, Excelsior, Fillmore, SOMA) on DataSF street centerlines, into data/community-plans/brp-community-action-plans-requests.json.

Sources, opened 2026-11-16 (the PDFs are not in this repo; download them from the links):
  - SFMTA, Biking and Rolling Plan, Community Action Plans (pre-design draft, 74 PDF pages),
    https://sfmta.com/media/41478/download. Pages read: PDF p. 1 (introduction), PDF pp. 11-13 (Mission and
    Excelsior, printed pp. 10-12), PDF pp. 47-48 and 54-55 (Fillmore), PDF pp. 68-74 (SOMA). Each read page was
    also rendered (pdftoppm -r 120) to see the orange highlight.
  - SFMTA Board staff report, calendar item 11, assigned calendar date March 4, 2025, "Adopting San Francisco's
    Biking and Rolling Plan", https://sfmta.com/media/41804/download (context only: it names the five partner
    organisations and the January 2025 second draft that carried the Community Action Plans).
  - January 2025 CAC deck, https://sfmta.com/media/41477/download (opened, not used for any row).
Why the rows count as community asks: PDF p. 1, "Five Community Partners developed Community Action Plans for six
historically marginalized communities in SF. Each of these partners engaged their community in identifying how best
to move forward with building SF's biking and rolling network." The same page: "Items highlighted in orange will be
adopted by the SFMTA Board of Directors as part of the Biking and Rolling Plan. All other recommendations are noted
as community priorities, but fall outside of the scope of the Biking and Rolling Plan or are outside of the
jurisdiction on the SFMTA." So every item goes in, and adopted_by_sfmta records whether its line is highlighted on
the rendered page (a sub-bullet is read on its own highlight, not its parent's).
Taken in: Mission (PDF p. 12), Excelsior (PDF pp. 12-13), Fillmore "Important Corridors" (p. 55) and the street
conditions residents named in the Walkability section (p. 48, ask_type "problem named"), SOMA Policy 3 and
Projects 1-4 (pp. 69, 72-73). Each row carries `area`, `ask_type` ("request" or "problem named") and
`adopted_by_sfmta`. "Keep as is" asks (Post and Sutter; Turk St's "we do not recommend exploring changes") go in,
because the layer shows what the community asked for.
Left out: every "Note from the SFMTA" passage (SFMTA's response, not the community's ask); the Bayview Hunters
Point and Tenderloin sections, whose recommendations name no place; policies and programs with no place; the
Excelsior and Alemany parent bullets whose sub-bullets carry the same place (Glen Park area, Alemany Blvd,
Brotherhood Way); the McLaren Park link (no street, in asks_with_no_place).
Placement choices: a street named without limits is drawn over its blocks inside the area the action plan covers,
approx: Fillmore asks from Gough St to Divisadero St (east-west) or Pine St to Haight St (north-south), the Western
Addition CBTP's study area, since the action plan draws no boundary (helper `fillmore`; Ellis St, whose walk breaks,
falls back to its blocks inside Western Addition and Japantown by DataSF's analysis_neighborhood, helper `in_area`);
Mission's 15th St inside the Mission by analysis_neighborhood. Golden Gate Ave ("connecting Fillmore residents to
downtown") runs Divisadero St to Market St. San Jose Ave, Arlington St and Chenery St (the Glen Park connection) and
Alemany Blvd ("the corridor") stay whole, since the ask itself runs beyond the area. SOMA's lists "3rd, 4th, 5th,
6th, 7th, 8th, 9th, and Market, Mission, Howard, Folsom" are read as the grid those streets make: each numbered
street from Market St to Folsom St and each named street from 3rd St to 9th St, approx, with the range in the note.
Policy 3 names Mission, Howard and Folsom with no limits; they are drawn over the same 3rd-to-9th range, approx.
Each of these SOMA asks is one feature (one MultiLineString, or one MultiPoint for Project 2's 28 corners), so a
grid-wide ask counts once.
Two streets break in the centerlines (McCoppin St at Valencia, Lyell St at Bosworth and Still), so those rows are
drawn from the named DataSF blocks by cnn, with the blocks listed in the note (helper `blocks_by_cnn` below; the
lib has no helper for a split street).
Run: python3 tools/bike-network/brp-community-action-plans-requests.py   (needs shapely; fetches DataSF 3psu-pn9h on first use)
"""
import pathlib, sys  # noqa: E401  (the repo root is the nearest folder above that holds lib/paths.py)
sys.path.insert(0, str(next(p for p in pathlib.Path(__file__).resolve().parents if (p / "lib" / "paths.py").is_file())))
from lib import paths  # noqa: E402,F401
import json  # noqa: E402

from lib.plan_place import R, Place, feature, rnd, unplaced, write_plan  # noqa: E402

OUT = R + "data/community-plans/brp-community-action-plans-requests.json"
URL = "https://sfmta.com/media/41478/download"
PLAN = {"id": "brp-cap-2025", "title": "Biking and Rolling Plan Community Action Plans", "year": 2025, "agency": "SFMTA",
        "url": URL,
        "community_source": "'Five Community Partners developed Community Action Plans for six historically marginalized "
                            "communities in SF. Each of these partners engaged their community in identifying how best to "
                            "move forward with building SF's biking and rolling network.' (PDF p. 1)"}

pl = Place()
F, UN, NOPLACE = [], [], []


def add(fid, name, kind, page, placed, area, adopted, ask_type="request", **kw):
    g, note, approx = placed
    extra = dict(area=area, ask_type=ask_type, adopted_by_sfmta=adopted, **kw)
    if g is None:
        UN.append(unplaced(PLAN, fid, name, kind, f"{URL} {page}", page, note, **extra))
        return
    F.append(feature(PLAN, fid, name, kind, f"{URL} {page}", page, g, note, approx, **extra))


def blocks_by_cnn(st, cnns, why):
    """Named DataSF blocks of a street that the centerlines split, so corridor() can't walk them."""
    S = pl.norm(st)
    segs = [r for r in pl.by_st[S] if r["cnn"] in cnns]
    assert len(segs) == len(cnns), (st, cnns)
    return [[rnd(p) for p in pl.coords(r)] for r in segs], f"DataSF blocks {', '.join(cnns)} of {pl.nice(S)}; {why}", True


AREA_NH = {"Fillmore": {"Western Addition", "Japantown", "Hayes Valley"}, "Mission": {"Mission"}}


def in_area(st, area, why="the plan names the street, no limits"):
    """The street's DataSF blocks whose analysis_neighborhood lies in the action plan's area (AREA_NH), approx."""
    S = pl.norm(st)
    segs = [r for r in pl.by_st.get(S, []) if r.get("analysis_neighborhood") in AREA_NH[area]]
    if not segs:
        return None, f"no block of {st} inside {area}", None
    nh = ", ".join(sorted(AREA_NH[area]))
    return ([[rnd(p) for p in pl.coords(r)] for r in segs],
            f"the {len(segs)} DataSF blocks of {pl.nice(S)} inside {nh} (analysis_neighborhood); {why}", True)


EW, NS = ("Gough St", "Divisadero St"), ("Pine St", "Haight St")
FILLMORE_BOX = ("Gough St to Divisadero St and Pine St to Haight St, the Western Addition CBTP's study area "
                "(https://www.sfmta.com/media/1625/download, p. 5), since the action plan draws no boundary")


def fillmore(st, why="the plan names the street, no limits"):
    """A Fillmore ask on a street with no limits, drawn across the Fillmore: east-west streets Gough to Divisadero,
    north-south streets Pine to Haight (FILLMORE_BOX), approx; falls back to in_area where the walk breaks."""
    a, b = NS if st.split()[0] in ("Webster", "Steiner", "Fillmore") else EW
    g, note, _ = pl.corridor(st, a, b)
    if g:
        return g, f"{note}; {why}; drawn {a} to {b}, inside {FILLMORE_BOX}", True
    return in_area(st, "Fillmore", why)


def union(*placed):
    """One MultiLineString from several placements of lines (an ask naming two streets as one route)."""
    lines, notes = [], []
    for g, note, _ in placed:
        assert g is not None, note
        lines += g
        notes.append(note)
    return lines, "; ".join(notes), True


# ---- Mission, PDF p. 12 (printed p. 11). Every bullet is highlighted.
MI = "PDF p. 12 (printed p. 11), Connectivity - Mission"
add("mission-mccoppin", "Restore and maintain connectivity via McCoppin Hub Plaza lane, Valencia St to Market St", "bikeway", MI,
    blocks_by_cnn("McCoppin St", ["8917002", "8918001"],
                  "the centerline breaks at Valencia St (the plaza); these are the two blocks from just west of Valencia to Market"),
    "Mission", True)
add("mission-sanchez", "Improve connectivity to the Wiggle: Sanchez St, 17th St to Duboce Park", "bikeway", MI,
    (lambda g: (g[0], g[1] + "; Duboce Park read as Duboce Ave, the street at the park", True))(pl.corridor("Sanchez St", "17th St", "Duboce Ave")),
    "Mission", True, detail="Improve connectivity to Wiggle route - Sanchez St from 17th St to Duboce Park.")
add("mission-15th", "Bike infrastructure and car separation on 15th St", "bikeway", MI,
    in_area("15th Street", "Mission"), "Mission", True,
    detail="Expand east-west connectivity by bolstering bike infrastructure and car separation on 15th Street.")
for st in ("San Jose Ave", "Arlington St", "Chenery St"):
    add(f"mission-glen-park-{st.split()[0].lower()}", f"North/south connection to the Excelsior via Glen Park: {pl.nice(st)}", "bikeway", MI,
        pl.whole_line(st, "the plan names the street, no limits"), "Mission", True,
        detail="Improve north/southbound connectivity to the Excelsior via Glen Park by enhancing connections on San Jose Ave, Arlington St, and Chenery St.")
g, note, _ = pl.intersection("7th St", "16th St")
add("mission-7th", "Connect 16th St westbound to 17th St via 7th St", "bikeway", MI,
    (g, note + "; 7th St does not meet 17th St in the centerlines, so this is drawn at 7th St and 16th St, the named corner that exists", True),
    "Mission", True, detail="Improve connectivity from 16th St westbound to 17th St via 7th Street.")
add("mission-16th-hub", "Bicis Del Pueblo Mission Hub: bike parking and road infrastructure, Mission St at 16th St", "bikeway", MI,
    pl.intersection("Mission St", "16th St"), "Mission", True,
    detail="Improve active transportation infrastructure, which is severely lacking at our congested and critical transit hub. "
           "This includes bike parking and road infrastructure to support arrival and departure for those who participate in community events and utilize services.")

# ---- Excelsior, PDF pp. 12-13 (printed pp. 11-12).
EX12 = "PDF p. 12 (printed p. 11), Connectivity - Excelsior"
EX13 = "PDF p. 13 (printed p. 12), Connectivity - Excelsior"
LYELL = ["8549000", "3025201"]
LYELL_WHY = "Lyell St north of Cayuga Ave splits at Bosworth and Still; both blocks drawn"
add("excelsior-lyell", "North-south connectivity on Lyell St, Cayuga Ave to Bosworth St", "bikeway", EX12,
    blocks_by_cnn("Lyell St", LYELL, LYELL_WHY), "Excelsior", True)
# Lyell St meets Still St and Bosworth St at a shared node (21785000) and each at one more node of its own; the plan
# names the two spots separately, so each sits at the node only its own street shares with Lyell St.
LYELL_STILL, LYELL_BOSWORTH = "33700000.0", "21788000.0"


def approx_why(placed, why):
    g, note, _ = placed
    return (g, f"{note}; {why}", True) if g is not None else placed


add("excelsior-lyell-still", "Address conflict from merging vehicles, Lyell St at Still St", "bikeway", EX12,
    approx_why(pl.intersection("Lyell St", "Still St", near=pl.NODE[LYELL_STILL]),
               "Lyell, Still and Bosworth share one junction node; drawn at the node Still St alone shares with Lyell St"),
    "Excelsior", True)
add("excelsior-lyell-underpass", "Improve lighting in the Lyell St underpass", "lighting", EX12,
    blocks_by_cnn("Lyell St", LYELL, "the plan says 'the underpass' under the Lyell St bullet without placing it; drawn over the Cayuga-to-Bosworth blocks"),
    "Excelsior", False)
add("excelsior-lyell-bosworth", "Add delineation/protection, Lyell St at Bosworth St", "bikeway", EX13,
    approx_why(pl.intersection("Lyell St", "Bosworth St", near=pl.NODE[LYELL_BOSWORTH]),
               "Lyell, Still and Bosworth share one junction node; drawn at the node Bosworth St alone shares with Lyell St"),
    "Excelsior", True)
add("excelsior-lyell-speeds", "Address vehicle speeds, improve signage, repair poor road conditions on Lyell St", "traffic calming", EX13,
    blocks_by_cnn("Lyell St", LYELL, "the sub-bullet sits under the Lyell St, Cayuga Ave to Bosworth St bullet"), "Excelsior", False)
g, note, _ = pl.intersection("Arlington St", "Wilder St")
add("excelsior-glen-park-lighting", "Better lighting at the Arlington St, Natick St and Wilder St intersection", "lighting", EX13,
    (g, note + "; Arlington, Natick and Wilder share this one node; San Jose Ave, also named, does not meet it in the centerlines", True),
    "Excelsior", False, detail="Better lighting at San Jose Ave, Arlington St, Natick St, Wilder St, Arlington St intersection.")
add("excelsior-bosworth-repair", "Repair road on and around Bosworth St", "street redesign", EX13,
    pl.whole_line("Bosworth St", "the plan says 'on and around Bosworth St'"), "Excelsior", False)
add("excelsior-arlington-bosworth", "Address safety concern for left turn from Arlington St to Bosworth St", "crossing", EX13,
    pl.intersection("Arlington St", "Bosworth St"), "Excelsior", True)
add("excelsior-havelock-marston", "Northbound connection to City College via the Havelock St bridge and Marston Ave", "bikeway", EX13,
    union(pl.whole_line("Havelock St", "the plan names the Havelock St bridge; the centerlines leave a gap at the I-280 crossing"),
          pl.whole_line("Marston Ave", "the plan names the street, no limits")),
    "Excelsior", True, detail="Highlight and optimize northbound connection to City College via Havelock St bridge and Marston Ave")
add("excelsior-alemany-stoneybrook", "Visibility and access to and from the bike lane, Alemany Blvd at Stoneybrook Ave", "bikeway", EX13,
    pl.intersection("Alemany Blvd", "Stoneybrook Ave"), "Excelsior", True,
    detail="Improve visibility and access to and from bike lane at Stoneybrook Ave, addressing conflict with vehicle traffic turning onto Alemany Blvd")
add("excelsior-alemany-putnam", "More intuitive access to the two-way bike lane, Alemany Blvd at Putnam St", "bikeway", EX13,
    pl.intersection("Alemany Blvd", "Putnam St"), "Excelsior", True,
    detail="Improve access to and from the two-way bike lane at Alemany Blvd and Putnam St so it is more intuitive, particularly the westbound direction.")
g, note, _ = pl.intersection("Alemany Blvd", "Justin Dr")
add("excelsior-alemany-justin", "Separation and visibility on westbound Alemany Blvd at the fork to Justin Dr/Congdon St", "bikeway", EX13,
    (g, note + "; the fork is drawn at Alemany and Justin Dr (Alemany meets Congdon at two nodes)", True), "Excelsior", True)
add("excelsior-alemany-corridor", "Overall enhanced protection along the Alemany Blvd corridor", "bikeway", EX13,
    pl.whole_line("Alemany Blvd", "the plan says 'along the corridor', no limits"), "Excelsior", True)
g, note, _ = pl.corridor("Brotherhood Way", "Chumasero Dr", "Lake Merced Blvd")
add("excelsior-brotherhood-west", "Close the bike lane gap on Brotherhood Way west of Junipero Serra Blvd to Lake Merced Blvd", "bikeway", EX13,
    (g, note + "; Brotherhood Way meets Junipero Serra Blvd only through ramps, so the east limit is Chumasero Dr, the first cross street west of the ramps", True),
    "Excelsior", False)
add("excelsior-alemany-brotherhood-sanjose", "Close the bike lane gap from eastbound Alemany Blvd at Brotherhood Way to San Jose Ave", "bikeway", EX13,
    pl.corridor("Alemany Blvd", "Brotherhood Way", "San Jose Ave"), "Excelsior", True)
add("excelsior-balboa-hub", "Bike parking and access, Bicis Del Pueblo Balboa Transit Hub, Geneva Ave at San Jose Ave", "bikeway", EX13,
    pl.intersection("Geneva Ave", "San Jose Ave"), "Excelsior", True)
NOPLACE.append({"id": "brp-cap-2025:excelsior-mclaren", "name": "Explore an east/west connection to connect the Excelsior to Portola and Bayview via McLaren Park",
                "source": f"{URL} {EX13}", "reason": "no street named; a route through the park", "area": "Excelsior", "adopted_by_sfmta": True})

# ---- Fillmore, PDF p. 55 Important Corridors, and p. 48 conditions.
FI = "PDF p. 55, Important Corridors"

add("fillmore-page", "Build on existing bike routes like Page St for better network connections", "bikeway", FI,
    fillmore("Page Street"), "Fillmore", True,
    detail="Build on existing bike routes like Page Street and The Wiggle for better network connections.")
UN.append(unplaced(PLAN, "fillmore-wiggle", "Build on existing bike routes like The Wiggle", "bikeway", f"{URL} {FI}", FI,
                   "The Wiggle is a route name; the plan does not list its streets", area="Fillmore", ask_type="request", adopted_by_sfmta=True))
add("fillmore-golden-gate", "Explore a bike lane on Golden Gate Ave, connecting the Fillmore to downtown", "bikeway", FI,
    approx_why(pl.corridor("Golden Gate Avenue", "Divisadero St", "Market St"), "the plan gives no limits; drawn from Divisadero St, the Fillmore's west edge, to Market St, for 'connecting Fillmore residents to downtown'"), "Fillmore", True,
    detail="Initiate an inclusive planning process to explore a bike lane on Golden Gate Avenue, connecting Fillmore residents to downtown. "
           "This wide street can possibly add a link to the existing protected bike lane in the Tenderloin, creating a continuous route to car-free Market Street.")
add("fillmore-turk", "Turk St: safer pedestrian crossings, but no bike lane and no changes at this time", "crossing", FI,
    fillmore("Turk Street"), "Fillmore", False,
    detail="There is an interest in making Turk Street safer for pedestrians crossing the street, but is too narrow to accommodate bike lanes. "
           "Residents and families depend on using this street to drive into the neighborhood, and we do not recommend exploring changes to this street at this time.")
for st in ("Post St", "Sutter St"):
    add(f"fillmore-keep-{st.split()[0].lower()}", f"Keep {pl.nice(st)} as it is and protect existing parking (Japantown)", "parking", FI,
        fillmore(st, "the plan names the street 'for the Japantown area', no limits"), "Fillmore", True,
        detail="Post and Sutter Streets are vital community and commercial corridors for the Japantown area. Maintaining the current infrastructure is essential, "
               "with a priority on protecting existing parking to support local businesses and residents.")
for st in ("Bush St", "Pine St"):
    add(f"fillmore-alt-{st.split()[0].lower()}", f"Focus on {pl.nice(st)} as an alternative route to Post St and Sutter St", "bikeway", FI,
        fillmore(st), "Fillmore", True,
        detail="Address negative feedback from Japantown merchants and residents regarding street changes on Post St and Sutter St and focus on alternative routes like Bush St and Pine St.")
F48 = "PDF p. 48, Walkability"
FAST = "Fast-moving cars on streets like Geary Boulevard and Webster Street, along with poor lighting in areas such as Eddy Street, remain significant barriers for families and parents."
for st in ("Geary Boulevard", "Webster Street"):
    add(f"fillmore-fast-{st.split()[0].lower()}", f"Fast-moving cars on {pl.nice(st)}", "traffic calming", F48,
        fillmore(st), "Fillmore", False, ask_type="problem named", detail=FAST)
add("fillmore-eddy-lighting", "Poor lighting on Eddy St", "lighting", F48, fillmore("Eddy Street"), "Fillmore", False,
    ask_type="problem named", detail=FAST)
TRIP = ("Participants in our focus group reported uneven bricks and poorly maintained sidewalks that pose tripping hazards, "
        "particularly on Fillmore Street between Geary and Fulton or on streets like Steiner and Ellis.")
add("fillmore-sidewalk-fillmore", "Uneven, poorly maintained sidewalks, Fillmore St, Geary Blvd to Fulton St", "sidewalk or walkway", F48,
    pl.corridor("Fillmore St", "Geary", "Fulton St"), "Fillmore", False, ask_type="problem named", detail=TRIP)
for st in ("Steiner", "Ellis"):
    add(f"fillmore-sidewalk-{st.lower()}", f"Uneven, poorly maintained sidewalks on {pl.nice(st)}", "sidewalk or walkway", F48,
        fillmore(st), "Fillmore", False, ask_type="problem named", detail=TRIP)

# ---- SOMA, PDF pp. 69, 72-73. None of the located items is highlighted.
NUM = ["3rd", "4th", "5th", "6th", "7th", "8th", "9th"]
NAMED = ["Market", "Mission", "Howard", "Folsom"]
GRID = "the plan lists 3rd to 9th and Market, Mission, Howard, Folsom with no limits; read as the grid they make, drawn {}"
P3 = "PDF p. 69, Policy 3"
add("soma-p3-9th-howard", "Explore longer pedestrian crossing times, 9th St at Howard St", "crossing", P3,
    pl.intersection("9th St", "Howard St"), "SOMA", False)
lines = []
for st in ("Mission", "Howard", "Folsom"):
    g, note, _ = pl.corridor(f"{st} St", "3rd St", "9th St")
    lines += g
add("soma-p3-corridors", "Explore longer pedestrian crossing times at high-injury intersections along Mission, Howard and Folsom Sts", "crossing", P3,
    (lines, "DataSF centerline blocks of Mission, Howard and Folsom Sts from 3rd St to 9th St; Policy 3 gives no limits, so this uses "
            "the 3rd St to 9th St range the plan's Project 2 uses for its crossing asks (p. 73)", True),
    "SOMA", False,
    detail="Explore extending pedestrian crossing times for pedestrians at high injury intersections, especially for seniors and people with disabilities, "
           "prioritizing crossings/intersections along Mission, Howard, and Folsom Streets, including the intersection of 9th St and Howard St.")


def grid_corridors(prefix, label, kind, page, detail, priority=None):
    """One feature for an ask the plan makes of the whole 3rd-9th by Market-Folsom grid."""
    lines = []
    for n in NUM:
        lines += pl.corridor(f"{n} St", "Market St", "Folsom St")[0]
    for s in NAMED:
        lines += pl.corridor(f"{s} St", "3rd St", "9th St")[0]
    add(prefix, f"{label}, 3rd to 9th Sts and Market to Folsom Sts", kind, page,
        (lines, "DataSF centerline blocks of 3rd to 9th Sts from Market St to Folsom St, and of Market, Mission, Howard and Folsom Sts "
                "from 3rd St to 9th St; " + GRID.format("as that whole grid"), True),
        "SOMA", False, detail=detail, priority=priority)


grid_corridors("soma-proj1-sidewalks", "Maintenance and repair of damaged and low-quality sidewalks", "sidewalk or walkway",
               "PDF p. 72, Project 1 (High Priority)",
               "Focus on 3rd, 4th, 5th, 6th, 7th, 8th, 9th, and Market, Mission, Howard, Folsom and residential alleyways among those streets.",
               priority="High Priority")
UN.append(unplaced(PLAN, "soma-proj1-alleys", "Maintenance and repair of sidewalks on residential alleyways among 3rd-9th and Market-Folsom",
                   "sidewalk or walkway", f"{URL} PDF p. 72, Project 1 (High Priority)", "PDF p. 72, Project 1 (High Priority)",
                   "the alleys are not named", area="SOMA", ask_type="request", adopted_by_sfmta=False, priority="High Priority"))
P2 = "PDF p. 73, Project 2 (High Priority)"
P2_DETAIL = ("Focus on pedestrian high injury intersections rom 3rd to 9th crossing Mission and Howard (especially 6th St and 8th St); "
             "also major intersectionsincluding 3rd, 4th, 5th, 6th, 7th, 8th, 9th, and Market, Mission, Howard, Folsom.")
pts = [pl.intersection(f"{n} St", f"{s} St")[0] for n in NUM for s in NAMED]
assert all(pts), "a Project 2 corner did not place"
f2 = feature(PLAN, "soma-proj2-intersections", "Pedestrian visibility and safety treatments at the 28 corners of 3rd to 9th Sts with Market, Mission, Howard and Folsom Sts",
             "crossing", f"{URL} {P2}", P2, pts[0], "intersection nodes in DataSF centerlines: each of 3rd to 9th St with Market, Mission, Howard and "
             "Folsom St (the named range 3rd to 9th crossing Mission and Howard, plus the 'also major intersections' list for Market and Folsom)", False,
             area="SOMA", ask_type="request", adopted_by_sfmta=False, detail=P2_DETAIL, priority="High Priority",
             community_note="the plan says 'especially 6th St and 8th St'")
f2["geometry"] = {"type": "MultiPoint", "coordinates": pts}
F.append(f2)
P3J = "PDF p. 73, Project 3"
P3J_DETAIL = ("Implement traffic calming measures to reduce car speeds and bike speeds, and install increased safety signage on Folsom Street between 6th and 7th "
              "(focusing on the areas of Bessie Elementary, Victoria Manalo Draves Park, and Gene Friend Rec Center), Harrison between 4th and 5th (Bessie Middle School), "
              "and Sherman St between Folsom and Harrison (Bessie Elementary).")
for st, a, b in [("Folsom St", "6th St", "7th St"), ("Harrison St", "4th St", "5th St"), ("Sherman St", "Folsom St", "Harrison St")]:
    add(f"soma-proj3-{st.split()[0].lower()}", f"Traffic calming and safety signage, {st}, {a} to {b}", "traffic calming", P3J,
        pl.corridor(st, a, b), "SOMA", False, detail=P3J_DETAIL)
grid_corridors("soma-proj4-signs", "'No riding on sidewalk' signs", "sidewalk or walkway", "PDF p. 73, Project 4",
               "Install \"no riding on sidewalk\" signs for bikes, e-scooters, electric powered devices, etc on major streets "
               "(Market, Mission, Howard, Folsom, 3rd, 4th, 5th, 6th, 7th, 8th, 9th).")

counts = write_plan(OUT, PLAN, __doc__.split("\n\n")[0], F, UN, NOPLACE)
print(json.dumps(counts))
from collections import Counter  # noqa: E402
print(dict(Counter(f["properties"]["kind"] for f in F)))
print(dict(Counter((f["properties"]["area"], f["properties"]["adopted_by_sfmta"]) for f in F)))
for u in UN:
    print("UNPLACED", u["id"], u["reason"])
