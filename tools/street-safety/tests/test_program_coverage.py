#!/usr/bin/env python3
"""The Injuries page's programs table (Part 1.8) against the tracked output of tools/street-safety/program-coverage.py, with no data read.

    python3 tools/street-safety/tests/test_program_coverage.py

The full rerun, `program-coverage.py --check`, reads DataSF through the Socrata cache and needs numpy; this test reads
only the tracked output, so it runs in CI. It fails when a table figure drifts from PAGE in program-coverage.py, when a
speed camera pool falls out of order, when the speed-related rule changes, or when the drift checker stops seeing a change.
"""
import importlib.util, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
spec = importlib.util.spec_from_file_location("pc", os.path.join(ROOT, "tools", "street-safety", "program-coverage.py"))
PC = importlib.util.module_from_spec(spec)
spec.loader.exec_module(PC)

R = json.load(open(PC.OUT))
t = R["table"]

# The three figures the page leads with, by name.
assert t["daylighting"]["ksiPct"] == 12.6, t["daylighting"]
assert t["speedCameras"]["block"]["speedRelated"]["ksiPct"] == 1.7, t["speedCameras"]["block"]["speedRelated"]
assert t["speedCameras"]["block"]["allCauses"]["ksiPct"] == 8.7, t["speedCameras"]["block"]["allCauses"]
# The narrowest speed camera pool, which the page doesn't print.
assert t["speedCameras"]["block"]["codedCause"]["ksiPct"] == 1.2, t["speedCameras"]["block"]["codedCause"]

bad = [(k, v, PC.get(t, k)) for k, v in PC.PAGE.items() if PC.get(t, k) != v]
assert not bad, "page figures differ from the tracked output: %s" % bad

for mode in ("block", "blockThrough"):
    c = t["speedCameras"][mode]
    order = [c[r]["ksiPerYr"] for r in ("codedCause", "speedRelated", "speedRelatedAnyParty", "allCauses")]
    assert order == sorted(order), (mode, order)
    assert c["codedCauseOnCameraStreet"]["ksiPerYr"] <= c["codedCause"]["ksiPerYr"], mode
    assert c["speedRelatedOnCameraStreet"]["ksiPerYr"] <= c["speedRelated"]["ksiPerYr"], mode

# The speed-related section rule (docstring of program-coverage.py).
for code, want in (("22350", True), ("22350cvc", True), ("21200/22350", False), ("221007", False), ("223500", False), ("22352(a)(1)", True), ("23109(c)", True),
                   ("22411", True), ("22406.1", True), ("22400(a)", False), ("21950(c)", False), ("23103(a)", False), ("2800.2(a)", False),
                   ("21703", False), ("21650.1", False), ("Unknown", False), ("", False)):
    assert PC.speed_code(code) is want, (code, want)

# The drift checker sees a one-figure change and nothing else.
moved = json.loads(json.dumps(R))
moved["table"]["daylighting"]["ksiPct"] += 0.1
d = PC.drift(R, moved)
assert [x[0] for x in d] == ["table/daylighting/ksiPct"], d
assert PC.drift(R, json.loads(json.dumps(R))) == []
grown = json.loads(json.dumps(R))
grown["table"]["daylighting"]["note"] = None
assert [x[0] for x in PC.drift(R, grown)] == ["table/daylighting/note"]

# Every DataSF read behind the output is in the manifest, with a date, a row count and a checksum.
M = json.load(open(PC.MANIFEST))["reads"]
assert {x["dataset"] for x in M} == {"3psu-pn9h", "8gtc-pjc6", "d5uh-bk84", "nwes-mmgh", "ubvf-ztfx"}, M
assert all(re.fullmatch(r"[0-9a-f]{64}", x["sha256"]) and x["rows"] > 0 and x["fetched_on"] for x in M), M
print("test_program_coverage: all %d page figures match the tracked output; checks pass" % len(PC.PAGE))
