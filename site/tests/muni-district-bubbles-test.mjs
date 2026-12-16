// Every supervisor district's bubble carries its figure on the district crowding and average wait maps (the transit
// story's "by": "district" steps, src/muni-crowded-trips.mjs), and its hover panel and the community page agree.
// Bryan, 2026-12-14, review item "District 10 bubble is blank on the 1.4 district maps", approving "Show D10's
// figure": District 10's commuters were grey because 25% of them have a routed Muni trip, under the neighborhoods'
// 30% floor, though that is some 900 trips of their own. A district has no routed floor (routedFloor).
//
// The map's own browser code is read for the floor it passes on the district layer, so a revert there fails here.
//
// Run: node tests/muni-district-bubbles-test.mjs

import * as ct from "../src/muni-crowded-trips.mjs";
import { panelData } from "../src/muni-riders.mjs";
import { riders } from "../src/muni-community.mjs";

const failures = [];
const check = (ok, msg) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failures.push(msg); };

const T = ct.tripsData();
// the floor the map's district branch hands greyReason, evaluated against the data the page carries
const branch = ct.CROWDED_TRIPS_SCRIPT.slice(ct.CROWDED_TRIPS_SCRIPT.indexOf("D.dhoods.map(function (h, i)"));
const arg = (branch.match(/greyReason\(r, S\.measure, D\.few, D\.cover, ([^)]+)\)/) || [])[1];
check(!!arg, `the district branch calls greyReason (floor argument: ${arg})`);
const floor = arg ? new Function("D", `return ${arg};`)(T) : NaN;

for (const [g, gi] of [["commute", 2], ["school", 3]]) {
  for (const m of ["crowd", "wait"]) {
    const blank = T.dhoods.filter((h) => ct.greyReason(h[gi], m, T.few, T.cover, floor));
    check(blank.length === 0, `${g} ${m}: every district's bubble prints a figure${blank.length ? `; blank: ${blank.map((h) => `${h[5]} (${ct.greyReason(h[gi], m, T.few, T.cover, floor)}, routed ${h[gi][7]})`).join(", ")}` : ""}`);
  }
}
const d10 = T.dhoods.find((h) => h[5] === "D10");
console.log(`     D10 commute: ${d10[2][2]} standing-room min, ${d10[2][3]} min average wait (${d10[2][0]} riders, ${Math.round(100 * d10[2][7])}% routed)`);

// the hover panel and the community page's district rows carry the same figure
const P = panelData(["district"]).areas["district-10"].commute;
check(P[2] === d10[2][2] && P[3] === d10[2][3], `District 10's hover panel: ${P[2]} standing-room min, ${P[3]} min wait`);
const R = riders("commute").find((r) => r.id === "10");
check(R && R.share != null && R.wait === d10[2][3], `the community page's District 10 row: share ${R && R.share}, wait ${R && R.wait}`);
// neighborhoods keep the floor
check(T.routed === 0.3 && ct.greyReason([500, 0.5, 10, 15, 1, 20, 1, 0.2, 3], "crowd", T.few, T.cover, T.routed) === "routed", "a neighborhood under 30% routed stays grey");

if (failures.length) { console.error(`\n${failures.length} failed`); process.exit(1); }
console.log("\nall passed");
