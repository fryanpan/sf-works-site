#!/usr/bin/env node
// Tests that each frequent Muni line's page states the weekday gaps its timetable gives, at rush, midday and in the
// evening. A rider on the 24 at about 10 am on a weekday (2026-12-08) saw buses every 12 minutes, while the
// page said "Scheduled for every 9 min between 5am–11pm on weekdays": one gap for the whole day, from the busiest stop.
//
// The expected gaps are recomputed here from the raw timetable counts in site/data/muni-schedule-counts.json
// (tools/muni/muni-ewt/schedule_counts.py, read straight from SFMTA's GTFS), not taken from muni.json, and counted as
// the line page's buses-an-hour chart counts them: a block is one stop, one direction and one clock hour with a
// departure, and a period's buses an hour is the mean departures per block. Rush is the busiest clock hour 6 am to
// 8 pm, midday 10 am to 3 pm and evening 8 to 11 pm, each of those two only when every one of its hours has buses.
// Each gap the page's sentence states must be within 1 minute of 60 over that figure, and each period with buses
// must be stated.
//
//   node site/tests/muni-schedule-gap-test.mjs
//
// Part of `npm run check` in site/.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { ROOT } from "../scripts/lib/repo.mjs";
const { data, scheduleLine } = await import(path.join(ROOT, "site", "src", "muni.mjs"));
const counts = JSON.parse(fs.readFileSync(path.join(ROOT, "site", "data", "muni-schedule-counts.json"), "utf8"));
const H0 = counts.hours[0];
// the counts and muni.json must come from the same SFMTA feed, or every mismatch below is really a stale file
assert.deepEqual(counts.feed, data.about.schedule, "muni-schedule-counts.json and muni.json read different GTFS feeds: rerun schedule_counts.py and site_data.py");
const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
const PERIODS = { rush: range(6, 20), midday: range(10, 15), evening: range(20, 23) };

/** Mean departures per stop-direction-hour block with a bus, over hours hrs; null if any hour has none and every is set. */
function perBlock(rows, hrs, every = true) {
  const v = [];
  for (const h of hrs) {
    const n = rows.map((r) => r[h - H0]).filter((x) => x > 0);
    if (every && !n.length) return null;
    v.push(...n);
  }
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

/** Buses an hour each period, computed from the counts alone. */
function expected(line) {
  const rows = Object.values(counts.lines[line]);
  const hourly = PERIODS.rush.map((h) => perBlock(rows, [h])).filter((x) => x);
  return { rush: hourly.length ? Math.max(...hourly) : null, midday: perBlock(rows, PERIODS.midday), evening: perBlock(rows, PERIODS.evening) };
}

/** The gap in minutes the page's sentence states for each period (null where it states none). */
function stated(text, s) {
  const out = {};
  const m = { rush: /(\d+) (?:min )?at rush/, midday: /(\d+) (?:min )?midday/, evening: /(\d+) (?:min )?in the evening/ };
  for (const [k, re] of Object.entries(m)) out[k] = re.test(text) ? +text.match(re)[1] : null;
  // a sentence giving one gap for a span of hours ("every 9 min between 5am–11pm") states it for each period inside the span
  const one = text.match(/every (\d+) min between/);
  if (one) for (const k of Object.keys(PERIODS)) {
    const hrs = PERIODS[k] === PERIODS.rush ? null : PERIODS[k];
    const inside = (h) => (s.gapHours || []).some(([a, b]) => a <= h && h < b);
    if (hrs ? hrs.every(inside) : PERIODS.rush.some(inside)) out[k] = +one[1];
  }
  return out;
}

const frequent = Object.keys(data.lines).filter((l) => {
  const s = data.lines[l].schedule;
  return s && s.type !== "Connector" && s.type !== "Owl" && s.gapHours?.length && counts.lines[l];
});
assert.ok(frequent.length >= 40, `only ${frequent.length} frequent lines with a schedule and timetable counts`);
assert.ok(frequent.includes("24") && frequent.includes("1"), "the 24 and the 1 should be checked");

const fails = [];
const said = {};
for (const line of frequent) {
  const text = scheduleLine(data.lines[line].schedule, line).join(" ");
  const want = expected(line), got = stated(text, data.lines[line].schedule);
  said[line] = got;
  for (const k of Object.keys(PERIODS)) {
    if (want[k] == null) continue;
    const exact = 60 / want[k];
    if (got[k] == null) fails.push(`the ${line}: no ${k} gap stated, timetable gives ${exact.toFixed(1)} min ("${text}")`);
    else if (Math.abs(got[k] - exact) > 1) fails.push(`the ${line}: states ${got[k]} min at ${k}, timetable gives ${exact.toFixed(1)} min ("${text}")`);
  }
}
// the rider's report: the 24 came every 12 minutes at 10 am, so its page can't say less than 11 midday
if (!(said["24"]?.midday >= 11)) fails.push(`the 24: states ${said["24"]?.midday} min midday, want 11 or more`);
assert.ok(!fails.length, `${fails.length} stated gaps off the timetable:\n  ${fails.join("\n  ")}`);
console.log(`muni-schedule-gap-test: ok (${frequent.length} frequent lines)`);
