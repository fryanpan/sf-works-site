#!/usr/bin/env python3
"""Tests that Legistar not answering keeps the last good copy instead of stopping the scheduled refresh.

On 2026-12-06 one dropped connection to sfgov.legistar.com ("Remote end closed connection without response", a
requests ConnectionError raised through scrapelib) failed mirror:bos and bos-street-records with exit 1, and the
orchestrator stopped every later step. A publisher that does not answer is the case lib/fetch.upstream_failed() is
for: record the source's marker failed, keep the last good copy, exit 0.

    python3 pipeline/legistar-outage-test.py     # exits 1 on the first failure

No network and no Legistar scraper: the session, the scraper modules and the subprocess are stand-ins, and the
pipeline state goes to a temp folder (PIPELINE_STATE_DIR).
"""
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import types
import urllib.error

TMP = tempfile.mkdtemp(prefix="legistar-outage-test-")
os.environ["PIPELINE_STATE_DIR"] = TMP
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from lib import fetch as fetch_lib  # noqa: E402

n = 0


def stand_in(name, base=Exception):
    """A class that reports itself as requests.exceptions.<name>, as the scraper raises, without needing requests."""
    return type(name, (base,), {"__module__": "requests.exceptions"})


ReqError = stand_in("RequestException", OSError)
ReqConnection = stand_in("ConnectionError", ReqError)
ReqTimeout = stand_in("Timeout", ReqError)
ReqHTTP = stand_in("HTTPError", ReqError)


def http_error(code):
    e = ReqHTTP("HTTP %d" % code)
    e.response = types.SimpleNamespace(status_code=code)
    return e


# is_transient(): the scraper's errors count as Legistar not answering, as the standard library's do.
for exc, want in [
        (ReqConnection("('Connection aborted.', RemoteDisconnected('Remote end closed connection without response'))"),
         True),
        (ReqTimeout("read timed out"), True),
        (http_error(503), True),
        (http_error(429), True),
        # 2026-12-08: Legistar's edge answered every request, from every network, with 403 "Access Denied".
        (http_error(403), True),
        (urllib.error.HTTPError("https://sfgov.legistar.com/Calendar.aspx", 403, "Forbidden", {}, None), True),
        (http_error(404), False),           # a wrong address is our fault, not an outage
        (ReqHTTP("no response"), False),
        (ConnectionResetError(), True),
        (ValueError("parse"), False),
        (FileNotFoundError("x"), False)]:
    assert fetch_lib.is_transient(exc) is want, (exc, want)
    n += 1


def load(rel, name, stubs=None):
    saved = {k: sys.modules.get(k) for k in (stubs or {})}
    sys.modules.update(stubs or {})
    try:
        spec = importlib.util.spec_from_file_location(name, os.path.join(ROOT, rel))
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod
    finally:
        for k, v in saved.items():
            if v is None:
                sys.modules.pop(k, None)
            else:
                sys.modules[k] = v


def state():
    with open(os.path.join(TMP, "sources.json"), encoding="utf-8") as fh:
        return json.load(fh)


def exits(fn):
    try:
        fn()
    except SystemExit as e:
        return e.code
    raise AssertionError("expected the script to exit")


# mirror:bos. The calendar listings are read before any meeting is written, so an outage leaves the mirror untouched.
legistar = types.ModuleType("legistar")
legistar.bills = types.ModuleType("legistar.bills")
bos = load("tools/meetings/fetch-bos-meetings.py", "fetch_bos_meetings",
           {"legistar": legistar, "legistar.bills": legistar.bills, "sf_legistar": types.ModuleType("sf_legistar")})


class Session:
    def __init__(self, fail_on, exc):
        self.fail_on, self.exc, self.asked = fail_on, exc, []

    def meetings(self, body, year):
        self.asked.append(int(year))
        if int(year) == self.fail_on:
            raise self.exc
        return [{"date": "01/06/%s" % year, "body": body, "url": None}]


s = Session(2026, ReqConnection("Remote end closed connection without response"))
assert exits(lambda: bos.list_calendars(s, range(2024, 2027), done={2024: []})) == 0
assert s.asked == [2025, 2026], s.asked          # a held year is not listed again
st = state()[bos.MARKER]
assert st["status"] == "failed" and "did not answer" in st["detail"], st
# No good check on record (the state is new, as after a killed run drops it): the kept copy's last commit stands in,
# so the freshness check ages the mirror from when it last reached main rather than failing it as never checked.
assert st.get("last_good") and st["last_good"] < st["checked"], st
n += 3

# The 2026-12-08 case: the scraper's HTTPError carrying a 403 for the calendar listing keeps the mirror and exits 0.
s = Session(2025, http_error(403))
assert exits(lambda: bos.list_calendars(s, range(2025, 2027), done={})) == 0
st = state()[bos.MARKER]
assert st["status"] == "failed" and "403" in st["detail"], st
n += 1

# Any other error is still a failure that stops the run (exit 2), not a quiet stale copy.
assert exits(lambda: bos.list_calendars(Session(2025, ValueError("bad grid")), range(2025, 2027), done={})) == 2
n += 1

# Every listing answered: each year's meetings, and no exit.
got = bos.list_calendars(Session(None, None), range(2025, 2027), done={})
assert sorted(got) == [2025, 2026] and all(len(v) == 1 for v in got.values()), got
n += 1

# bos-street-records. sf_legistar.py exits TEMPFAIL when Legistar does not answer; the step keeps its last report.
rec = load("tools/meetings/bos-street-records.py", "bos_street_records")
rec.CACHE = os.path.join(TMP, "bos-records")
real_call = rec.subprocess.check_call
try:
    REFUSED = "Legistar did not answer: HTTPError: 403 while retrieving https://sfgov.legistar.com/Legislation.aspx"

    def tempfail(cmd, **kw):
        # sf_legistar.py prints what Legistar answered on stderr before it exits TEMPFAIL.
        if hasattr(kw.get("stderr"), "write"):
            kw["stderr"].write("Traceback ...\n" + REFUSED + "\n")
        raise subprocess.CalledProcessError(rec.TEMPFAIL, cmd)
    rec.subprocess.check_call = tempfail
    assert exits(lambda: rec.fetch("bikeway", "2025", True)) == 0
    st = state()[rec.MARKER]
    assert st["status"] == "failed" and "did not answer" in st["detail"], st
    assert st.get("last_good"), st
    # The marker names what Legistar answered (2026-12-13: seven days of alerts said only "did not answer").
    assert "403 while retrieving" in st["detail"], st
    assert not [f for f in os.listdir(rec.CACHE) if f.endswith(".err")], os.listdir(rec.CACHE)
    n += 5

    def broken(cmd, **kw):
        raise subprocess.CalledProcessError(1, cmd)
    rec.subprocess.check_call = broken
    try:
        rec.fetch("bikeway", "2025", True)
        raise AssertionError("a real failure of the search must still raise")
    except subprocess.CalledProcessError as e:
        assert e.returncode == 1
    n += 1
finally:
    rec.subprocess.check_call = real_call

# upcoming-meetings records a bounded re-read; a failure with no good check on record also ages from the kept copy.
from lib import pipeline_state  # noqa: E402
pipeline_state.refreshed("upcoming:test", ["bos: ConnectionError"], copy="data/upcoming-meetings/meetings.json")
assert state()["upcoming:test"].get("last_good"), state()["upcoming:test"]
pipeline_state.refreshed("upcoming:test2", ["bos: ConnectionError"])
assert "last_good" not in state()["upcoming:test2"]          # no copy named: still "never", as before
# A good check on record wins over the commit time.
pipeline_state.record("upcoming:test3", "checked")
good = state()["upcoming:test3"]["checked"]
pipeline_state.refreshed("upcoming:test3", ["x"], copy="data/upcoming-meetings/meetings.json")
assert state()["upcoming:test3"]["last_good"] == good
assert pipeline_state.committed("no/such/file.json") is None
n += 4

# The freshness alert prints each stale source's recorded cause under its line, so the alert issue names the 403.
import contextlib  # noqa: E402
import io  # noqa: E402
fr = load("pipeline/refresh-freshness.py", "refresh_freshness")
# A marker of its own (the cases above already recorded legistar:bos-calendar, whose carried-over last good check is
# this run's time), checked ten days on, so the result does not hang on the clock.
import datetime as _dt  # noqa: E402
pipeline_state.record("legistar:test-calendar", "failed", last_good="2026-12-06T00:31:41",
                      detail="stale: upstream did not answer (403 while retrieving "
                             "https://sfgov.legistar.com/Calendar.aspx); last good file kept")
later = (_dt.datetime.now() + _dt.timedelta(days=10)).isoformat(timespec="seconds")
argv, sys.argv = sys.argv, ["refresh-freshness.py", "--now", later]
buf = io.StringIO()
try:
    with contextlib.redirect_stdout(buf):
        code = fr.main()
finally:
    sys.argv = argv
out = buf.getvalue()
line = [ln for ln in out.splitlines() if ln.strip().startswith("legistar:test-calendar ")]
assert code == 1 and line, out
after = out.splitlines()[out.splitlines().index(line[0]) + 1]
assert "403 while retrieving https://sfgov.legistar.com/Calendar.aspx" in after, out
n += 2

# With Legistar out over the holidays, SFMTA's few events are the whole upcoming list: four of them pass (the refresh
# of 2026-12-21 stopped on that count), and two still fail as a broken read.
tq = load("pipeline/transportation-quality.py", "transportation_quality")


def upcoming_failures(count):
    root = tempfile.mkdtemp(prefix="upcoming-", dir=TMP)
    day = (_dt.date.today() + _dt.timedelta(days=20)).isoformat()
    doc = {"meetings": [{"id": "sfmta:%s:m%d" % (day, i), "source": "sfmta", "kind": "sfmta-event", "body": "SFMTA",
                         "date": day, "title": "m%d" % i, "url": "https://www.sfmta.com/calendar/m%d" % i,
                         "items": [], "agendaPosted": False} for i in range(count)],
           "sources": [{"id": s, "status": "failed" if s == "bos" else "read", "listing": "https://example.org",
                        "meetings": count if s == "sfmta" else 0} for s in ("sfmta", "bos", "pwc", "sfpuc")]}
    os.makedirs(os.path.join(root, "data/upcoming-meetings"))
    with open(os.path.join(root, "data/upcoming-meetings/meetings.json"), "w") as f:
        json.dump(doc, f)
    return [r for r in tq.check("upcoming-meetings", root=root) if not r.ok]


assert upcoming_failures(4) == [], upcoming_failures(4)
assert upcoming_failures(2), "two SFMTA meetings in 90 days must still fail"
n += 2

print("legistar-outage-test: %d passed" % n)
