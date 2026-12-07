"""SFUSD school days and school bell windows for the Muni crowding figures, from data/muni-ewt/sfusd-bells.json.

Bell windows. SFUSD's "School Start and End Times" page (sfusd.edu/schools/enroll/resources/school-start-and-end-times,
last updated 23 October 2026, read 2026-12-07) starts every comprehensive high school at 8:40 AM and every middle
school (and the 6-8 grades of every K-8) at 9:30 AM. High schools end between 3:35 and 3:50 PM and middle schools at
4:00 PM; on Wednesdays high schools end between 1:15 and 2:45 PM and middle schools at 2:15 PM. Elementary schools are
left out, since their students mostly travel with a caregiver, and so are the alternative high schools, the Access
programs and the county schools (their own times, few students). A window opens MARGIN minutes before the first bell
it covers and closes at the last start bell (the ride in), or opens at the first end bell and closes MARGIN minutes
after the last (the ride home):

    morning, every school day      7:55 to 9:30 AM    (8:40 less 45 minutes, to 9:30)
    afternoon, Mon Tue Thu Fri     3:35 to 4:45 PM    (3:35, to 4:00 plus 45 minutes)
    afternoon, Wednesday           1:15 to 3:30 PM    (1:15, to 2:45 plus 45 minutes)

MARGIN is 45 minutes, the repo's bell-hour rule (school-hour-crashes.py's drop-off and pick-up windows and
muni-gtfs.py's bell-hour arrivals both take 45 minutes each side of the bell). [inference — mine] A rider on board in
the window is counted whoever they are: SFMTA's occupancy levels count everyone, so nothing here separates students
from other riders.

School days. Weekdays from the year's first to last day of instruction, less the holidays and recesses on SFUSD's
academic calendar (the Google calendar sfusd.edu/calendars links, read 2026-12-07). A date outside every calendar's
`covers` span raises, so a new school year can't be counted until its calendar is added.
"""
import datetime as dt
import json
import os

FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "data", "muni-ewt", "sfusd-bells.json")
DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def load(path=FILE):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def _date(d):
    """A date from 'YYYYMMDD', 'YYYY-MM-DD' or a date."""
    if isinstance(d, dt.date):
        return d
    d = d.replace("-", "")
    return dt.date(int(d[:4]), int(d[4:6]), int(d[6:8]))


def is_school_day(d, B=None):
    """True when SFUSD holds class on date d. Raises ValueError when no calendar covers d."""
    B = B or load()
    d = _date(d)
    for c in B["calendars"]:
        lo, hi = _date(c["covers"][0]), _date(c["covers"][1])
        if lo <= d <= hi:
            off = {_date(x[0]) for x in c["no_school"]}
            return d.weekday() < 5 and _date(c["first_day"]) <= d <= _date(c["last_day"]) and d not in off
    raise ValueError("no SFUSD calendar in %s covers %s; add that school year's" % (os.path.basename(FILE), d))


def windows(B=None):
    """{period: {weekday 0-4: (start minute, end minute)}}, minutes after midnight, end exclusive."""
    B = B or load()
    m = lambda s: int(s[:2]) * 60 + int(s[3:])
    return {p: {DAYS.index(k): (m(a), m(b)) for k, (a, b) in w["days"].items()} for p, w in B["windows"].items()}


def check(B=None):
    """Errors in the file: windows inside a day and opening before they close, each calendar's school days inside its span."""
    B = B or load()
    bad = []
    for p, w in windows(B).items():
        if sorted(w) != [0, 1, 2, 3, 4]:
            bad.append("%s: windows for weekdays %s, not Monday to Friday" % (p, sorted(w)))
        for k, (a, b) in w.items():
            if not 0 <= a < b <= 24 * 60:
                bad.append("%s %s: window %d to %d" % (p, DAYS[k], a, b))
    for c in B["calendars"]:
        lo, hi = _date(c["covers"][0]), _date(c["covers"][1])
        if not lo <= _date(c["first_day"]) < _date(c["last_day"]) <= hi:
            bad.append("%s: first and last day outside %s to %s" % (c["year"], lo, hi))
        for x, _why in c["no_school"]:
            if not _date(c["first_day"]) <= _date(x) <= _date(c["last_day"]):
                bad.append("%s: no-school day %s outside the year's instruction" % (c["year"], x))
    return bad
