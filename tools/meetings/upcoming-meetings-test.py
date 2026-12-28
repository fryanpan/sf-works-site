#!/usr/bin/env python3
"""Tests that a blank SFMTA events listing is read again, then keeps the last good meetings instead of writing none.

    python3 tools/meetings/upcoming-meetings-test.py     # exits 1 on the first failure

No network: the fetcher is a stand-in, and the output and pipeline state go to a temp folder.
"""
import importlib.util
import json
import os
import pathlib
import sys
import tempfile

TMP = tempfile.mkdtemp(prefix="upcoming-meetings-test-")
os.environ["PIPELINE_STATE_DIR"] = TMP
os.environ["SF_LEGISTAR_REEXEC"] = "1"  # or the import relaunches the real script in the scraper's environment
HERE = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("upcoming_meetings", HERE / "upcoming-meetings.py")
um = importlib.util.module_from_spec(spec)
spec.loader.exec_module(um)
um.time.sleep = lambda s: None

TODAY = "2026-12-23"
FULL = """<time datetime="2027-01-14">Thursday, January 14, 2027</time>
<a href="/calendar/iscott-meeting-1630" hreflang="en">ISCOTT Meeting 1630 </a>
<time datetime="2027-01-14T17:00:00Z" class="datetime">9:00am</time>"""
# The hearings' own page still names a past hearing when the listings are blank.
PAST = '<a href="/calendar/engineering-public-hearing-meeting-december-4-2026">December 4</a>'


class Pages:
    """Answers each listing from `reads` in turn, one entry per full read."""

    def __init__(self, *reads):
        self.reads, self.n = reads, 0

    def get(self, url, **_):
        if url == um.HEARINGS_PAGE:
            return PAST
        if url in um.SFMTA_LISTINGS:
            self.n += 1
            return self.reads[min((self.n - 1) // len(um.SFMTA_LISTINGS), len(self.reads) - 1)]
        return ""


def slugs(pages):
    return [m["url"].rsplit("/", 1)[-1] for m in um.read_sfmta(pages, TODAY, "2027-03-23")]


assert slugs(Pages(FULL)) == ["iscott-meeting-1630"]
assert slugs(Pages("", FULL)) == ["iscott-meeting-1630"], "a blank listing is read again"
try:
    slugs(Pages(""))
except RuntimeError as exc:
    assert "no upcoming events" in str(exc)
else:
    raise AssertionError("a listing that stays blank must raise, though the hearings page names past hearings")

# End to end: the held meeting still ahead stays, a past one goes, and the run succeeds.
held = [{"id": "sfmta:%s:x" % d, "source": "sfmta", "kind": "sfmta-event", "body": "SFMTA", "date": d, "title": "x",
         "url": "https://www.sfmta.com/calendar/x", "agenda": None, "items": [], "projectPages": [],
         "agendaPosted": False, "time": None} for d in ("2026-12-20", "2027-01-14")]
um.OUT = os.path.join(TMP, "meetings.json")
json.dump({"meetings": held}, open(um.OUT, "w"))
um.Fetcher = lambda *a, **k: Pages("")
um.read_bos = lambda *a: []
um.pdf_meetings = lambda *a: []
sys.argv = ["upcoming-meetings.py", "--update", "--today", TODAY]
um.main()
got = json.load(open(um.OUT))
assert [m["date"] for m in got["meetings"]] == ["2027-01-14"], got["meetings"]
assert got["sources"][0]["status"] == "failed"
print("ok: upcoming meetings")
