#!/usr/bin/env python3
"""Tests for poll.py's one retry of a failed or empty 511 fetch within the same snapshot slot.

    python3 tools/muni/rt-archive/tests/test_poll_retry.py

No network and no third-party packages: urlopen, the clock and the GTFS-realtime decoder are replaced with fakes, and
the archive's spool and state go to a temporary directory (RT_ARCHIVE_ROOT). Each test runs poll.py's main() for one
minute in which only Trip Updates are due, as the systemd timer would.
"""
import datetime as dt
import io
import json
import os
import shutil
import sys
import tempfile
import types
import unittest
import urllib.error
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
TMP = tempfile.mkdtemp(prefix="rt-archive-test-")
os.environ["RT_ARCHIVE_ROOT"] = TMP
sys.path.insert(0, os.path.dirname(HERE))
import rtarchive as R  # noqa: E402
import poll  # noqa: E402

# An even minute that isn't divisible by 3, so only Trip Updates are due, and not minute 7, so no prune.
START = 29_400_002 * 60 + 5.0
assert (START // 60) % 2 == 0 and (START // 60) % 3 != 0 and dt.datetime.utcfromtimestamp(START).minute != 7


class FakeClock:
    def __init__(self, t):
        self.t = t

    def time(self):
        return self.t

    def sleep(self, s):
        self.t += max(0, s)

    def utcnow(self):
        return dt.datetime.fromtimestamp(self.t, dt.timezone.utc)


def fake_decode(raw):
    """b"feed:N" decodes to a FeedMessage-like object with N entities and a header timestamp."""
    if not raw.startswith(b"feed:"):
        raise ValueError("not a feed")
    n = int(raw.split(b":")[1])
    return types.SimpleNamespace(IsInitialized=lambda: True, header=types.SimpleNamespace(timestamp=1),
                                 entity=[object()] * n)


class Response(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class PollRetry(unittest.TestCase):
    def setUp(self):
        shutil.rmtree(TMP, ignore_errors=True)
        os.makedirs(TMP)
        tok = os.path.join(TMP, "token")
        with open(tok, "w") as f:
            f.write("not-a-real-token")
        self.clock = FakeClock(START)
        self.calls = []
        self.patches = [
            mock.patch.object(R, "TOKEN_FILE", tok),
            mock.patch.object(R, "OTHER_REQLOGS", []),
            mock.patch.object(R, "decode", fake_decode),
            mock.patch.object(R, "utcnow", self.clock.utcnow),
            mock.patch.object(poll.time, "time", self.clock.time),
            mock.patch.object(poll.time, "sleep", self.clock.sleep),
            mock.patch.object(poll, "upload_pending", lambda start: (0, 0)),
            mock.patch.object(sys, "argv", ["poll.py"]),
        ]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in reversed(self.patches):
            p.stop()

    def answers(self, *results):
        """urlopen returns or raises each result in turn; every call takes one second."""
        results = list(results)

        def urlopen(url, timeout=None):
            self.calls.append((self.clock.t, timeout))
            self.clock.t += 1
            r = results.pop(0)
            if isinstance(r, BaseException):
                raise r
            return Response(r)
        return mock.patch.object(poll.urllib.request, "urlopen", urlopen)

    def saved(self):
        return sorted(os.path.relpath(os.path.join(d, f), R.SPOOL)
                      for d, _, fs in os.walk(R.SPOOL) for f in fs if f.endswith(".pb.gz"))

    def polls(self):
        return R.read_jsonl("polls", [self.clock.utcnow().date()])

    def test_failed_fetch_is_retried_once_and_the_retry_saved(self):
        with self.answers(urllib.error.URLError("network down"), b"feed:400"):
            poll.main()
        self.assertEqual(len(self.calls), 2)
        files = self.saved()
        self.assertEqual(len(files), 1, files)
        self.assertTrue(files[0].startswith("sf/trip_updates/"))
        # Still in this minute's slot: the retry starts and ends before the unit's 58 s run limit.
        t_retry = R.time_of(files[0]).timestamp()
        self.assertEqual(int(t_retry // 60), int(START // 60))
        self.assertLess(self.calls[1][0] + self.calls[1][1], START - 5 + 58)
        st = [p["status"] for p in self.polls()]
        self.assertEqual(st, ["error-URLError", "ok"])
        self.assertEqual(self.polls()[1].get("attempt"), 2)

    def test_timeout_is_retried(self):
        with self.answers(TimeoutError("timed out"), b"feed:400"):
            poll.main()
        self.assertEqual(len(self.saved()), 1)

    def test_empty_feed_is_retried_and_only_the_usable_one_kept(self):
        with self.answers(b"feed:0", b"feed:400"):
            poll.main()
        self.assertEqual(len(self.calls), 2)
        self.assertEqual(len(self.saved()), 1)
        first, last = self.polls()
        self.assertEqual((first["status"], first["entities"], first["retry"]), ("empty", 0, "yes"))
        self.assertEqual((last["status"], last["entities"]), ("ok", 400))

    def test_empty_twice_keeps_what_511_sent(self):
        with self.answers(b"feed:0", b"feed:2"):
            poll.main()
        self.assertEqual(len(self.saved()), 1)
        self.assertEqual(self.polls()[-1]["entities"], 2)

    def test_both_attempts_fail_saves_nothing(self):
        with self.answers(urllib.error.URLError("x"), urllib.error.URLError("x")):
            poll.main()
        self.assertEqual(len(self.calls), 2)
        self.assertEqual(self.saved(), [])

    def test_a_good_fetch_is_not_retried(self):
        with self.answers(b"feed:400"):
            poll.main()
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(len(self.saved()), 1)

    def test_429_is_not_retried(self):
        with self.answers(urllib.error.HTTPError("u", 429, "slow down", {}, None)):
            poll.main()
        self.assertEqual(len(self.calls), 1)

    def test_at_most_two_retries_an_hour(self):
        os.makedirs(R.STATE, exist_ok=True)
        with open(poll.RETRYLOG, "w") as f:
            f.write("%d\n%d\n" % (START - 600, START - 1200))
        with self.answers(urllib.error.URLError("x")):
            poll.main()
        self.assertEqual(len(self.calls), 1)

    def test_retries_never_cost_a_scheduled_poll(self):
        # 48 scheduled requests and 2 retries in the last hour: the scheduled poll still runs.
        os.makedirs(R.STATE, exist_ok=True)
        with open(poll.REQLOG, "w") as f:
            f.write("".join("%d\n" % (START - 60 * (i + 1)) for i in range(48)))
        with open(poll.RETRYLOG, "w") as f:
            f.write("%d\n%d\n" % (START - 600, START - 1200))
        with self.answers(b"feed:400"):
            poll.main()
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(len(self.saved()), 1)

    def test_no_retry_when_the_token_is_shared_to_its_limit(self):
        # pull_all.py using its 8 alongside our 50 leaves nothing for a retry.
        os.makedirs(R.STATE, exist_ok=True)
        with open(poll.REQLOG, "w") as f:
            f.write("".join("%d\n" % (START - 60 * (i + 1)) for i in range(49)))
        other = os.path.join(TMP, "other.log")
        with open(other, "w") as f:
            f.write("".join("%d\n" % (START - 100 - i) for i in range(8)))
        with mock.patch.object(R, "OTHER_REQLOGS", [other]), self.answers(urllib.error.URLError("x")):
            poll.main()
        self.assertEqual(len(self.calls), 1)

    def test_no_retry_once_the_slot_is_nearly_over(self):
        with self.answers(urllib.error.URLError("x")):
            orig = poll.fetch

            def slow_fetch(*a, **k):  # the first attempt hangs until 45 s into the run
                r = orig(*a, **k)
                self.clock.t = START + 45
                return r
            with mock.patch.object(poll, "fetch", slow_fetch):
                poll.main()
        self.assertEqual(len(self.calls), 1)


if __name__ == "__main__":
    try:
        unittest.main()
    finally:
        shutil.rmtree(TMP, ignore_errors=True)
