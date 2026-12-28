#!/usr/bin/env python3
"""Tests for the refresh's merge gate in pipeline/site-refresh/refresh.py: it merges only once every PR check has passed;
for lfs_lines_only(), which lets a .gitattributes change ship only when it adds LFS lines for output paths;
for is_output(), which counts a step's declared outputs as the pipeline's own; and for sync_to_main(), which never
leaves or carries a Git LFS pointer in place of a file's content (these use real git and git-lfs in a temp folder);
and for run(), which ships the fresh sources' data past a stale one while the stale one alerts and keeps its copy.

    python3 pipeline/site-refresh/refresh-test.py     # exits 1 on the first failure

No network, no gh: the check reader, the clock and the sleep are stand-ins.
"""
import importlib.util
import os

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("refresh", os.path.join(HERE, "refresh.py"))
R = importlib.util.module_from_spec(spec)
spec.loader.exec_module(R)


def c(name, bucket, state=None):
    return {"name": name, "bucket": bucket, "state": state or bucket.upper()}


def fake(sequence):
    """A check reader that returns each list in turn and then repeats the last, with a clock that moves one poll per
    read."""
    t = {"now": 0.0, "i": 0}

    def read(url):
        out = sequence[min(t["i"], len(sequence) - 1)]
        t["i"] += 1
        return out

    def sleep(s):
        t["now"] += s

    return read, sleep, lambda: t["now"], t


def raises(fn, needle):
    try:
        fn()
    except R.ChecksNotPassed as e:
        assert needle in str(e), "expected %r in %r" % (needle, str(e))
        return
    raise AssertionError("expected ChecksNotPassed(%r)" % needle)


R.say = lambda msg="": None
n = 0

# The verdict on one reading.
assert R.checks_verdict([]) == ("pending", [])
assert R.checks_verdict([c("build", "pass"), c("scan", "skipping")]) == ("pass", [])
assert R.checks_verdict([c("build", "pending"), c("scan", "pass")]) == ("pending", ["build"])
assert R.checks_verdict([c("build", "fail", "FAILURE"), c("scan", "pending")])[0] == "fail"
assert R.checks_verdict([c("build", "cancel", "CANCELLED")]) == ("fail", ["build (CANCELLED)"])
n += 5

# The 2026-11-21 refresh's case: one check fails while another still runs. The gate raises and never reaches the merge.
read, sleep, clock, t = fake([[c("Secret scan", "pending"), c("Site checks", "pending")],
                              [c("Secret scan", "pass"), c("Site checks", "fail", "FAILURE"), c("Bus", "pending")]])
raises(lambda: R.wait_for_checks("pr", read=read, sleep=sleep, clock=clock), "Site checks (FAILURE)")
n += 1

# Checks that start late, run, and pass: the gate waits through every pending reading and returns.
read, sleep, clock, t = fake([[], [], [c("a", "pending"), c("b", "pending")], [c("a", "pass"), c("b", "pending")],
                              [c("a", "pass"), c("b", "pass")]])
got = R.wait_for_checks("pr", read=read, sleep=sleep, clock=clock)
assert [x["name"] for x in got] == ["a", "b"] and t["i"] == 5, t
n += 1

# No checks ever appear: main has no required checks, so an empty list is not a pass.
read, sleep, clock, t = fake([[]])
raises(lambda: R.wait_for_checks("pr", read=read, sleep=sleep, clock=clock), "no checks appeared")
assert clock() >= R.CHECKS_APPEAR
n += 1

# gh could not read the checks (None): treated as nothing yet, so it times out the same way rather than passing.
read, sleep, clock, t = fake([None])
raises(lambda: R.wait_for_checks("pr", read=read, sleep=sleep, clock=clock), "no checks appeared")
n += 1

# A check that never finishes: the gate gives up at the timeout.
read, sleep, clock, t = fake([[c("a", "pass"), c("slow", "pending")]])
raises(lambda: R.wait_for_checks("pr", read=read, sleep=sleep, clock=clock), "still running")
assert R.CHECKS_TIMEOUT <= clock() < R.CHECKS_TIMEOUT + R.CHECKS_POLL + 1
n += 1

# One flaky check (2026-12-18, "pages (--timed-only)"): its jobs rerun once, after the others finish, and the gate
# passes. The first readings after the rerun can still show the old failure.
reruns = []
fail, ok, run = c("pages", "fail", "FAILURE"), c("unit", "pass"), c("unit", "pending")
read, sleep, clock, t = fake([[fail, run], [fail, ok], [fail, ok], [c("pages", "pending"), ok], [c("pages", "pass"), ok]])
got = R.wait_for_checks("pr", read=read, sleep=sleep, clock=clock, rerun=lambda ch: reruns.append(ch) or True)
assert len(reruns) == 1 and reruns[0] == [fail, ok] and t["i"] == 5, (reruns, t)
n += 1

# A real fault fails the rerun too: the gate raises, having rerun only once.
reruns = []
read, sleep, clock, t = fake([[fail, ok], [c("pages", "pending"), ok], [fail, ok]])
raises(lambda: R.wait_for_checks("pr", read=read, sleep=sleep, clock=clock,
                                 rerun=lambda ch: reruns.append(ch) or True), "again on a rerun")
assert len(reruns) == 1, reruns
n += 1

# GitHub refuses the rerun, or the rerun never starts: the gate raises rather than passing.
read, sleep, clock, t = fake([[fail, ok]])
raises(lambda: R.wait_for_checks("pr", read=read, sleep=sleep, clock=clock, rerun=lambda ch: False), "pages (FAILURE)")
read, sleep, clock, t = fake([[fail, ok]])
raises(lambda: R.wait_for_checks("pr", read=read, sleep=sleep, clock=clock, rerun=lambda ch: True), "pages (FAILURE)")
n += 2

# rerun_failed(): one rerun for each workflow run with a failed job, and none for a check with no run behind it.
ran, real_sh = [], R.sh
R.sh = lambda *cmd, **kw: (ran.append(cmd), (0, ""))[1]
link = "https://github.com/o/r/actions/runs/%d/job/%d"
assert R.rerun_failed([dict(fail, link=link % (7, 1)), dict(fail, link=link % (7, 2)), dict(ok, link=link % (8, 3))])
assert ran == [("gh", "run", "rerun", "7", "--failed", "-R", "o/r")], ran
assert not R.rerun_failed([dict(fail, link="https://example.com/status")]) and len(ran) == 1
R.sh = real_sh
n += 2

# restage_on_main(): the refresh's branch is cut from the newest origin/main, not the commit the run started on. The
# 2026-12-05 refresh cut it from a 3.6-hour-old main whose workflow file main had since changed, and GitHub refused
# the push for want of the token's workflow scope. A file main changed meanwhile keeps main's copy.
import hashlib
import subprocess as _sp
import tempfile as _tf


def _git(cwd, *a):
    return _sp.run(("git",) + a, cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


with _tf.TemporaryDirectory() as tmp:
    origin, work, other = (os.path.join(tmp, x) for x in ("origin.git", "work", "other"))
    _git(tmp, "init", "-q", "--bare", "-b", "main", origin)
    for d in (work, other):
        _git(tmp, "clone", "-q", origin, d)
        _git(d, "config", "user.email", "t@example.invalid")
        _git(d, "config", "user.name", "t")
    for f, text in [(".github/workflows/checks.yml", "v1"), ("data/a.csv", "a1"), ("data/b.csv", "b1"),
                    ("data/d.csv", "d1")]:
        os.makedirs(os.path.dirname(os.path.join(other, f)), exist_ok=True)
        open(os.path.join(other, f), "w").write(text)
    _git(other, "add", "-A"); _git(other, "commit", "-q", "-m", "base"); _git(other, "push", "-q", "origin", "main")
    _git(work, "pull", "-q", "origin", "main")
    # main moves while the run works: a new workflow file and a new data/b.csv
    open(os.path.join(other, ".github/workflows/checks.yml"), "w").write("v2")
    open(os.path.join(other, "data/b.csv"), "w").write("b-main")
    _git(other, "commit", "-q", "-am", "main moves"); _git(other, "push", "-q", "origin", "main")
    # the run's changes: two edits, a new file, a removal
    open(os.path.join(work, "data/a.csv"), "w").write("a2")
    open(os.path.join(work, "data/b.csv"), "w").write("b-run")
    open(os.path.join(work, "data/c.csv"), "w").write("c1")
    os.remove(os.path.join(work, "data/d.csv"))
    root, R.ROOT = R.ROOT, work
    try:
        staged = R.restage_on_main(["data/a.csv", "data/b.csv", "data/c.csv", "data/d.csv"], "data-refresh/t")
    finally:
        R.ROOT = root
    assert sorted(staged) == ["data/a.csv", "data/c.csv", "data/d.csv"], staged
    assert _git(work, "rev-parse", "HEAD") == _git(work, "rev-parse", "origin/main")   # cut from the newest main
    assert _git(work, "rev-parse", "--abbrev-ref", "HEAD") == "data-refresh/t"
    _git(work, "commit", "-q", "-m", "refresh")
    assert _git(work, "diff", "--name-only", "origin/main", "HEAD").split() == ["data/a.csv", "data/c.csv",
                                                                                "data/d.csv"]
    assert open(os.path.join(work, ".github/workflows/checks.yml")).read() == "v2"
    assert open(os.path.join(work, "data/b.csv")).read() == "b-main"
    n += 5


# sync_to_main() and Git LFS pointers. On 2026-12-06 the clone held 20 LFS files as bare pointer text (left by a commit
# made by hand on the VM). `git status` read clean, the reset left them alone, the carry-over copied pointer text over
# main, and the run crashed reading site/data/coordination.json as JSON. The sync now fills every pointer in and carries
# a pointer as the content it names, or not at all.
def _lfs_repo(tmp):
    origin, work = os.path.join(tmp, "origin.git"), os.path.join(tmp, "work")
    _git(tmp, "init", "-q", "--bare", "-b", "main", origin)
    _git(tmp, "clone", "-q", origin, work)
    for k, v in (("user.email", "t@example.invalid"), ("user.name", "t")):
        _git(work, "config", k, v)
    _git(work, "lfs", "install", "--local")
    _git(work, "lfs", "track", "site/data/*.json")
    os.makedirs(os.path.join(work, "site/data"))
    open(os.path.join(work, "site/data/coordination.json"), "w").write('{"from": "main"}')
    open(os.path.join(work, "site/data/other.json"), "w").write('{"other": 1}')
    _git(work, "add", "-A"); _git(work, "commit", "-q", "-m", "base")
    _git(work, "push", "-q", "origin", "main")
    return work


def _pointer(work, rel, text):
    return _sp.run(["git", "lfs", "clean", rel], cwd=work, input=text.encode(), capture_output=True,
                   check=True).stdout


def _sync(work, carry_over):
    root, R.ROOT = R.ROOT, work
    try:
        return R.sync_to_main(carry_over)
    finally:
        R.ROOT = root


if _sp.run(["git", "lfs", "version"], capture_output=True).returncode == 0:
    R.declared_outputs()   # read STEPS from this repo before R.ROOT points at a test clone
    with _tf.TemporaryDirectory() as tmp:
        work = _lfs_repo(tmp)
        cj = os.path.join(work, "site/data/coordination.json")
        ptr = _pointer(work, "site/data/coordination.json", '{"from": "main"}')
        assert R.is_lfs_pointer(ptr) and not R.is_lfs_pointer(b'{"from": "main"}')
        # The 2026-12-06 state: main's own pointer as the working copy, and git sees nothing to fix.
        open(cj, "wb").write(ptr)
        _git(work, "add", "-u")   # as on the VM: the index matches the pointer copy, so `checkout -f` skips it
        assert _git(work, "status", "--porcelain") == "", "git should read a pointer copy as clean"
        root, R.ROOT = R.ROOT, work
        try:
            assert R.pointer_files() == ["site/data/coordination.json"], R.pointer_files()
        finally:
            R.ROOT = root
        for carry_over in (False, True):
            open(cj, "wb").write(ptr)
            _git(work, "add", "-u")
            _sync(work, carry_over)
            assert open(cj).read() == '{"from": "main"}', (carry_over, open(cj, "rb").read())
            n += 1

    with _tf.TemporaryDirectory() as tmp:
        work = _lfs_repo(tmp)
        cj = os.path.join(work, "site/data/coordination.json")
        # The last run built new data on a branch that never reached main, and left it in the tree as pointer text.
        _git(work, "checkout", "-q", "-b", "data-refresh/t")
        open(cj, "w").write('{"from": "run"}')
        _git(work, "commit", "-q", "-am", "refresh")
        open(cj, "wb").write(_pointer(work, "site/data/coordination.json", '{"from": "run"}'))
        carried = _sync(work, True)
        assert carried == ["site/data/coordination.json"], carried
        assert open(cj).read() == '{"from": "run"}', open(cj, "rb").read()   # carried as content, not as pointer
        n += 1

    with _tf.TemporaryDirectory() as tmp:
        work = _lfs_repo(tmp)
        cj = os.path.join(work, "site/data/coordination.json")
        # A pointer to content neither the local store nor origin has: main's copy stands rather than the pointer.
        _git(work, "checkout", "-q", "-b", "data-refresh/t")
        open(cj, "wb").write(_pointer(work, "site/data/coordination.json", '{"from": "lost"}'))
        _git(work, "add", "-A"); _git(work, "commit", "-q", "-m", "lost")
        oid = hashlib.sha256(b'{"from": "lost"}').hexdigest()
        os.remove(os.path.join(work, ".git/lfs/objects", oid[:2], oid[2:4], oid))
        carried = _sync(work, True)
        assert carried == [], carried
        assert open(cj).read() == '{"from": "main"}', open(cj, "rb").read()
        n += 1
else:
    print("refresh-test: git-lfs is not installed; the LFS pointer tests did not run")


# run(): a source past its update interval no longer holds back the others. Since 2026-12-06 Legistar's edge has
# refused every scripted request, so its sources kept their last good copy and failed the freshness check, and the
# run stopped before shipping the other sources' new data. Now the stale source raises its alert and keeps its copy,
# and the fresh source's change ships.
def _run_with(fresh_code, write_fresh=True):
    """run() in a temp clone holding data/fresh.json and data/stale.json, with transportation-update standing in as a
    run that rewrites only data/fresh.json and refresh-freshness as a check that exits `fresh_code` naming the stale
    source. Returns (exit code, files shipped or None, the stale list ship() got, alert titles, stale file's text)."""
    with _tf.TemporaryDirectory() as tmp:
        work = os.path.join(tmp, "work")
        os.makedirs(os.path.join(work, "data"))
        _git(work, "init", "-q", "-b", "main")
        for k, v in (("user.email", "t@example.invalid"), ("user.name", "t")):
            _git(work, "config", k, v)
        open(os.path.join(work, "data/fresh.json"), "w").write('{"read": "old"}')
        open(os.path.join(work, "data/stale.json"), "w").write('{"read": "2026-12-06"}')
        _git(work, "add", "-A"); _git(work, "commit", "-q", "-m", "base")

        class Update:   # pipeline/transportation-update.py --scheduled: the fresh source moved, the stale one did not
            def __init__(self, cmd, **kw):
                if write_fresh:
                    open(os.path.join(work, "data/fresh.json"), "w").write('{"read": "today"}')
                self.stdout = iter(["REFRESH FAILED: 1 source(s) did not answer\n", "1 files changed in 1 steps\n"])

            def wait(self):
                return 0

        real_run, real_popen = _sp.run, _sp.Popen
        stale_out = ("freshness FAILED: 1 step(s) or source(s) past their update interval:\n"
                     "  mirror:bos                     interval 1d, last good check 2.9 days ago\n")

        def run_stub(cmd, *a, **kw):
            if any("refresh-freshness.py" in str(x) for x in cmd):
                return _sp.CompletedProcess(cmd, fresh_code, stale_out if fresh_code else "freshness: ok\n", "")
            return real_run(cmd, *a, **kw)

        alerts, shipped = [], []
        saved = {k: getattr(R, k) for k in ("ROOT", "alert", "ship", "heartbeat", "previous_pr_open", "sync_to_main",
                                            "gh_ok")}
        saved_load, saved_record = R.paths.load, R.pipeline_state.record
        R.ROOT = work
        R.alert = lambda title, body, marker="": alerts.append((title, body))
        R.ship = lambda files, summary, refresh_failed, stale="": shipped.append((list(files), stale))
        R.heartbeat = lambda: None
        R.previous_pr_open = lambda: None
        R.sync_to_main = lambda carry_over=True: []
        R.gh_ok = lambda: True
        R.paths.load = lambda *a, **kw: type("TQ", (), {"finished_listed": staticmethod(lambda: [])})
        R.pipeline_state.record = lambda *a, **kw: None
        def popen_stub(cmd, *a, **kw):   # subprocess.run uses Popen too: only the orchestrator is stood in for
            return Update(cmd) if "pipeline/transportation-update.py" in cmd else real_popen(cmd, *a, **kw)

        _sp.run, _sp.Popen = run_stub, popen_stub
        try:
            code = R.run(type("A", (), {"no_ship": False})(), None, False)
        finally:
            _sp.run, _sp.Popen = real_run, real_popen
            for k, v in saved.items():
                setattr(R, k, v)
            R.paths.load, R.pipeline_state.record = saved_load, saved_record
        files, stale = shipped[0] if shipped else (None, None)
        return code, files, stale, alerts, open(os.path.join(work, "data/stale.json")).read()


R.declared_outputs()   # read STEPS from this repo before run() points R.ROOT at a test clone
code, shipped, stale, alerts, stale_text = _run_with(fresh_code=1)
assert shipped == ["data/fresh.json"], ("the fresh source's change must ship past a stale one", shipped, alerts)
assert [t for t, _ in alerts] == ["freshness check failed"] and "mirror:bos" in alerts[0][1], alerts
assert stale_text == '{"read": "2026-12-06"}', stale_text   # the stale source keeps its last good copy
assert "mirror:bos" in stale, stale                         # and the PR says which sources stayed behind
assert code == 1, "a run with a stale source still exits 1"
n += 5
code, shipped, stale, alerts, _ = _run_with(fresh_code=0)
assert shipped == ["data/fresh.json"] and not stale and alerts == [] and code == 0, (code, shipped, stale, alerts)
n += 1
code, shipped, stale, alerts, _ = _run_with(fresh_code=1, write_fresh=False)   # stale, and nothing else moved
assert shipped is None and [t for t, _ in alerts] == ["freshness check failed"] and code == 1, (code, shipped, alerts)
n += 1


# ship() waits before it merges: the merge call comes only after the gate, and a failed gate leaves no merge call.
calls = []
R.sh = lambda *cmd, **kw: (calls.append(cmd), (0, "abc123"))[1]
R.restage_on_main = lambda files, branch: files
R.changed_files = lambda against=None: ["out/x.json"]
R.wait_for_checks = lambda url: (_ for _ in ()).throw(R.ChecksNotPassed("checks failed on %s: x" % url))


class P:
    returncode, stdout, stderr = 0, "https://github.com/o/r/pull/9\n", ""


R.subprocess.run = lambda *a, **kw: P()
R.STATE = os.path.join(os.environ.get("TMPDIR", "/tmp"), "refresh-test-state")
R.PENDING = os.path.join(R.STATE, "pending.json")
try:
    R.ship(["out/x.json"], "summary", "")
    raise AssertionError("ship merged past a failed gate")
except R.ChecksNotPassed:
    pass
assert not any(cmd[:3] == ("gh", "pr", "merge") for cmd in calls), calls
assert os.path.exists(R.PENDING), "the open PR must stay recorded so the next run waits"
n += 1

calls.clear()
R.wait_for_checks = lambda url: []
R.ship(["out/x.json"], "summary", "")
merge = [cmd for cmd in calls if cmd[:3] == ("gh", "pr", "merge")]
assert merge and "--auto" not in merge[0] and merge[0][-2:] == ("--match-head-commit", "abc123"), merge
n += 1
os.path.exists(R.PENDING) and os.remove(R.PENDING)

# lfs_lines_only: a .gitattributes diff ships only when every change adds one output path to Git LFS.
HEAD = "diff --git a/.gitattributes b/.gitattributes\nindex 1..2 100644\n--- a/.gitattributes\n+++ b/.gitattributes\n@@ -27,0 +28 @@\n"
L = " filter=lfs diff=lfs merge=lfs -text"
for diff, want in [
        (HEAD + "+data/muni-ewt/daily/hourly-2026-12.csv" + L, True),
        (HEAD + "+data/muni-ewt/daily/hourly-2026-12.csv" + L + "\n+data/muni-ewt/daily/6h-2026-12.csv" + L, True),
        ("", False),                                                          # nothing changed: nothing to allow
        (HEAD + "-data/muni-ewt/daily/hourly-2026-08.csv" + L, False),        # a removed line
        (HEAD + "+lib/paths.py" + L, False),                                  # not an output path
        (HEAD + "+data/../lib/x.py" + L, False),                              # climbs out of the outputs
        (HEAD + "+data/x.csv filter=lfs", False),                             # not the checker's line
        (HEAD + "+*.csv" + L, False),                                         # a pattern, not one file
        (HEAD + "+data/muni-ewt/daily/*.csv" + L, False),                     # a pattern under the outputs
        (HEAD + "+data/x.csv" + L + "\n+* text=auto", False),               # one good line beside a bad one
        (HEAD + "-- data/x.csv" + L, False),                                  # a removed line that looks like a header
        (HEAD + "+data/x.csv" + L + "\n\\ No newline at end of file", False),  # the file lost its final newline
        (HEAD.replace("\n", "\r\n") + "+data/x.csv" + L + "\r\n", True)]:   # CRLF output
    assert R.lfs_lines_only(diff) is want, (diff, want)
    n += 1

# is_output(): a step's declared output counts as the pipeline's, wherever it lives. The 2026-12-04 refresh stopped
# on analysis/crash-profiles/fixes/deployment.json, which the fix-deployment step declares beside its script.
for path, want in [
        ("out/osm-compare/summary.json", True),                         # under OUTPUTS
        ("analysis/crash-profiles/fixes/deployment.json", True),        # declared by fix-deployment
        ("analysis/crash-profiles/fixes/deployment.py", False),         # the step's script is not its output
        ("lib/paths.py", False),                                        # neither
        ("pipeline/transportation-update.py", False)]:
    assert R.is_output(path) is want, (path, want)
    n += 1
assert R.is_output("x/y.json", declared=("x/*",)) and not R.is_output("x/y.json", declared=())
n += 1

# The convenience map's rerun gets days, not hours: 30 hours would have killed the 2026-12-18 run before it finished.
import re  # noqa: E402
unit = open(os.path.join(HERE, "sf-works-convenience.service")).read()
limit = re.findall(r"^TimeoutStartSec=(\d+)h$", unit, re.M)
assert len(limit) == 1 and int(limit[0]) >= 72, limit
n += 1

# The rerun gives way to the daily refresh: sharing the CPU equally, it made the 2026-12-19 refresh hit its time limit.
def cpu_weight(name):
    found = re.findall(r"^CPUWeight=(\d+)$", open(os.path.join(HERE, name)).read(), re.M)
    return int(found[0]) if found else 100  # systemd's default
assert cpu_weight("sf-works-convenience.service") * 5 <= cpu_weight("sf-works-refresh.service")
n += 1

# A source that stays blocked is reported once a week, not on every run: Legistar's refusal put the same comment on the open
# issue each day from 2026-12-06. A new stale source, an older report or an unreadable report is always reported.
import datetime as dt  # noqa: E402
REPORT = """freshness FAILED: 2 step(s) or source(s) past their update interval:
  legistar:bos-search            interval 1d, last good check 14.6 days ago
    stale: upstream did not answer (403)
  legistar:bos-calendar          interval 1d, last good check 14.6 days ago"""
assert R.stale_names(REPORT) == ["legistar:bos-calendar", "legistar:bos-search"]
mark, now = R.stale_marker(R.stale_names(REPORT)), dt.datetime(2026, 12, 21, tzinfo=dt.timezone.utc)
posted = lambda day, body: {"createdAt": "2026-12-%02dT16:00:00Z" % day, "body": body}  # noqa: E731
issue = lambda *cs: {**posted(1, "first report"), "comments": list(cs)}  # noqa: E731
for iss, m, want in [
        (issue(posted(20, "x " + mark)), mark, True),
        (issue(posted(10, "x " + mark)), mark, False),
        (issue(posted(20, "x " + mark)), R.stale_marker(["legistar:bos-calendar", "legistar:bos-search", "telraam:segments"]), False),
        (issue(posted(20, "another failure")), mark, False),
        ({**posted(20, mark), "comments": []}, mark, True),
        (issue(posted(20, "x")), "", False)]:
    assert R.already_told(m, iss, now) is want, (iss, m, want)
    n += 1

# A merge GitHub refuses once is tried again, always at the checked commit; one it did merge while reporting an error counts;
# one it keeps refusing raises. On 2026-12-28 a single GitHub error left a passed refresh PR open.
def _merge(answers, state="OPEN"):
    merges, slept = [], []

    def run(*cmd, check=True, quiet=False):
        if cmd[2] == "view":
            return 0, state
        assert cmd[-2:] == ("--match-head-commit", "abc123"), cmd
        merges.append(cmd)
        return answers[len(merges) - 1]
    try:
        R.merge_pr("pr", "abc123", run=run, sleep=slept.append, waits=(1, 2))
        return "merged", len(merges), slept
    except RuntimeError as e:
        return str(e), len(merges), slept


BAD = (1, "GraphQL: Something went wrong")
assert _merge([(0, "")]) == ("merged", 1, [])
assert _merge([BAD, (0, "")]) == ("merged", 2, [1])
assert _merge([BAD], state="MERGED") == ("merged", 1, [])
assert _merge([BAD] * 3) == ("gh pr merge exited 1: GraphQL: Something went wrong", 3, [1, 2])
n += 4

print("refresh-test: %d passed" % n)
