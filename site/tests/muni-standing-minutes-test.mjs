#!/usr/bin/env node
// The Muni dashboard's headline crowding figure is the minutes a weekday an SF transit commuter spends on a
// standing-room bus, read from the same crowded-commutes data the Part 1.5 crowding map uses. Bryan, 2026-12-11: "For
// the muni dashboard, can you show instead average time per day on a standing-room only bus". "For all issues I find,
// please make sure we have automated tests" (2026-12-06).
// Run: node tests/muni-standing-minutes-test.mjs
import fs from "node:fs";
import path from "node:path";

const SITE = path.join(import.meta.dirname, "..");
const D = JSON.parse(fs.readFileSync(path.join(SITE, "data", "muni-crowded-commutes.json"), "utf8"));
const perf = await import(path.join(SITE, "src", "pages", "transportation-muni-performance.mjs"));
let failures = 0;
const check = (ok, msg) => { if (!ok) { failures++; console.log("  FAIL " + msg); } else console.log("  ok   " + msg); };

const want = Math.round(D.city.min[0]);
const k = Math.round(D.city.riders / 1000).toLocaleString("en-US") + ",000";
check(perf.crowdMin && perf.crowdMin.min === want, `the figure is the data's citywide standing-room minutes a day (${want})`);
const html = perf.render();
const tile = html.match(/<div class="kpi[^"]*"><span class="k-label">([^<]*)<\/span><b>([^<]*)<\/b><span class="k-scale">([^<]*)<\/span>/g) || [];
const t = tile.find((x) => /standing-room/i.test(x)) || "";
check(/Estimated time on standing-room buses/.test(t), "the tile says Estimated and names standing-room buses");
check(t.includes(`<b>${want} min a day</b>`), `the tile shows ${want} min a day`);
check(t.includes(`${k} SF commuters, weekdays`), `the tile names its denominator (${k} SF commuters, weekdays)`);
check(!/Standing-room buses at /.test(html), "the old 1-in-N buses tile is gone");
if (failures) { console.log(`muni-standing-minutes-test: ${failures} failure(s)`); process.exit(1); }
console.log("muni-standing-minutes-test: all passed");
