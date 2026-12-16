#!/usr/bin/env node
// Tests the timed-arrival rule in the Muni wait figures. Bryan, 2026-12-14: "Okay, switch to
// timed arrival please for buses that are less frequent than 12 minutes." So a boarding on a line-hour less frequent
// than every 12 minutes carries a 2-minute scheduled wait, not half the gap, and the 511-measured excess wait is added
// unchanged. The rule is lib/timed_wait.py; tools/muni/crowded-commutes.py's ewt_table() feeds it to every commute and
// high school figure. This test runs both in Python and fails if crowded-commutes.py scores a 30-minute line at half
// its headway again.
//
//   node site/tests/muni-timed-wait-test.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";

const ROOT = path.join(import.meta.dirname, "..", "..");
const PY = `
import importlib.util, json, pathlib, sys
root = pathlib.Path(sys.argv[1])
sys.path.insert(0, str(root))
from lib import timed_wait as tw
spec = importlib.util.spec_from_file_location("cc", root / "tools/muni/crowded-commutes.py")
cc = importlib.util.module_from_spec(spec); spec.loader.exec_module(cc)
E = cc.ewt_table()
raw = {}
import csv
for r in csv.DictReader(open(cc.EWT_FILE, encoding="utf-8")):
    if r["per"] == "last12":
        raw[(r["route"], int(r["hr"]))] = r
m = cc.minutes([["BUS", "58", [], "08:10", 12.0]], lambda r, co, p: (None, 0.0), E, cc.PEAKS, 17)
print(json.dumps({
  "h30": tw.wait_for_headways([30.0, 30.0]), "h10": tw.wait_for_headways([10.0] * 6),
  "e58": list(E[("58", 8)]), "raw58": [float(raw[("58", 8)]["ewt"]), float(raw[("58", 8)]["swt"])],
  "e44": list(E[("44", 12)]), "raw44": [float(raw[("44", 12)]["ewt"]), float(raw[("44", 12)]["swt"])],
  "trip58": m[6],
}))
`;
let r;
try {
  r = JSON.parse(execFileSync("python3", ["-c", PY, ROOT], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
} catch (e) {
  assert.fail(`crowded-commutes.py's timed-arrival rule could not be run (lib/timed_wait.py missing?): ${String(e.stderr || e.message).slice(-400)}`);
}

// the rule itself: 30-minute headways wait 2 minutes, 10-minute headways half the gap, 5
assert.equal(r.h30, 2.0, "a 30-minute headway gets a 2-minute scheduled wait");
assert.equal(r.h10, 5.0, "a 10-minute headway keeps half the gap, 5 minutes");

// the 58 at 8 AM runs every 30 minutes (scheduled wait 15 at random arrival): the figures take 2, excess as measured
assert.equal(r.raw58[1], 15.0, "heat_line_hour.csv still has the 58 at 8 AM every 30 minutes");
assert.equal(r.e58[1], 2.0, "crowded-commutes.py gives the 58 at 8 AM a 2-minute scheduled wait, not half its 30-minute gap");
assert.equal(r.e58[0], r.raw58[0], "the 58's excess wait is the measured one");

// the 44 at noon runs every 10 minutes: half the gap, 5 minutes, unchanged
assert.equal(r.raw44[1], 5.0, "heat_line_hour.csv still has the 44 at noon every 10 minutes");
assert.deepEqual(r.e44, r.raw44, "the 44 at noon keeps its 5-minute scheduled wait and its measured excess wait");

// a round trip on the 58, there at 8 AM and back at 5 PM, counts 2 minutes each way
assert.equal(r.trip58, 4.0, "a 58 commute's scheduled wait is 2 minutes each way");
console.log("muni timed wait: ok");
