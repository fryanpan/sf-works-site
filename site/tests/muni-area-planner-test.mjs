#!/usr/bin/env node
// Tests for Muni Changes for a Neighborhood's scenario arithmetic (src/pages/transportation-muni-area-planner.mjs):
// on a toy area, then on every area's real data with no levers set, which must give the build script's own counts
// (site/data/muni-area-planner/index.json).
//
//   node site/tests/muni-area-planner-test.mjs
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { ROOT } from "../scripts/lib/repo.mjs";
import { scenario, tally, leverMaps, lineParts, carTrips, share } from "../src/pages/transportation-muni-area-planner.mjs";

// a toy area: two commutes from one home, one school trip
const D = {
  adj: 2, cuts: { w: 1.5, h: 2 }, levels: { freq: [2, 3], speed: [30] },
  pairs: [["w", 10, 20, 32, 30, 0.5, 0, 0], ["w", 4, 10, null, null, 0, 0, 0], ["h", 6, 10, 24, 22, 0.2, 0, 0], ["w", 3, 10, null, 12, 0, 0, 0]],
  levers: { "9:f2": [[0, 26], [2, 19]], "9:f3": [[0, 24], [2, 18]], "9:sa30": [[0, 27]], "NEW:new": [[1, 12]] },
  lines: [{ id: "9", weekday: 10000, stops: 50, stopsIn: 10, carWeight: 0.8 }],
  elasticity: { freq: [0.3, 0.5, 1], ivt: [0.4, 0.5, 0.6], diversion: [0.1, 0.3, 0.5] },
};
const M = leverMaps(D);
const none = scenario(D, M, { lines: {} });
assert.deepEqual(none, [32, null, 24, null]);              // the last: R5 has a trip, the map has none within the hour
assert.deepEqual(tally(D, none).w.yes, 0);                 // 32 > 1.5 x 20
assert.deepEqual(tally(D, none).h.yes, 0);                 // 24 > 2 x 10
const f2 = scenario(D, M, { lines: { 9: { k: 2, p: 0, scope: "area", stops: false } } });
assert.deepEqual(f2, [28, null, 21, null]);                     // today's minutes plus R5's change: 32 + (26 - 30), 24 + (19 - 22)
assert.equal(tally(D, f2).w.yes, 10);
assert.equal(tally(D, f2).w.carlessYes, 5);
const f15 = scenario(D, M, { lines: { 9: { k: 1.5, p: 0, scope: "area", stops: false } } });
assert.ok(Math.abs(f15[0] - (32 - 4 * (1 / 3) / 0.5)) < 1e-9); // a third of the headway removed: two thirds of f2's change
const f3 = scenario(D, M, { lines: { 9: { k: 3, p: 0, scope: "area", stops: false } } });
assert.deepEqual(f3, [26, null, 20, null]);
const both = scenario(D, M, { lines: { 9: { k: 2, p: 15, scope: "area", stops: false } } });
assert.ok(Math.abs(both[0] - (32 - 4 - 1.5)) < 1e-9);       // levers add; half of sa30's 3 minutes
const nr = scenario(D, M, { lines: {}, newRoute: true });
assert.equal(nr[1], 14);                                  // no trip today: the lever's 12 plus the area's gap, 2
assert.equal(tally(D, nr).w.yes, 4);
assert.deepEqual(lineParts("9", { k: 1, p: 30, scope: "line", stops: true }, D.levels), [[["9:sl30", 1]], [["9:st", 1]]]);
const ct = carTrips(D, { lines: { 9: { k: 2, p: 0, scope: "area" } } });
assert.equal(ct[1], Math.round(10000 * (Math.pow(2, 0.5) - 1) * 0.3 * 0.8));

// a trip counts a tenth per comfort band within the cut, as the convenience map's tier_share()
assert.equal(share(20, 0, 30), 1);
assert.equal(share(20, [0, 0, 0, 0, 0, 5, 12, null, null], 30), 0.7);   // any street + 10..60%; 70% is 32; none at 80, 90
assert.equal(share(null, 0, 30), 0);
assert.equal(share(31, 0, 30), 0);

// every real area with no levers set reproduces the build's count, and the convenience map's own (index checks.map)
const dir = path.join(ROOT, "site/data/muni-area-planner");
const index = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"));
for (const a of index.areas) {
  const A = JSON.parse(fs.readFileSync(path.join(dir, `${a.slug}.json`), "utf8"));
  const T = tally(A, scenario(A, leverMaps(A), { lines: {} }));
  const near = (x, y, tol) => Math.abs(x - y) <= tol;
  assert.ok(near(T.w.yes, a.commute[0], 0.5) && near(T.w.all, a.commute[1], 0.5), `${a.area} commute ${T.w.yes} vs ${a.commute}`);
  assert.ok(near(T.h.yes, a.high[0], 0.5) && near(T.h.all, a.high[1], 0.5), `${a.area} high school ${T.h.yes} vs ${a.high}`);
  const mc = index.checks[a.area].map;
  assert.ok(near(T.w.yes, mc.w[0], mc.w[2]), `${a.area} commutes: planner ${T.w.yes}, map ${mc.w[0]}`);
  assert.ok(near(T.h.yes, mc.h[0], mc.h[2]), `${a.area} school trips: planner ${T.h.yes}, map ${mc.h[0]}`);
  // a lever that adds service never leaves fewer people convenient
  for (const L of A.lines) {
    const T2 = tally(A, scenario(A, leverMaps(A), { lines: { [L.id]: { k: 2, p: 0, scope: "area", stops: false } } }));
    assert.ok(T2.w.yes >= T.w.yes - 0.5 && T2.h.yes >= T.h.yes - 0.5, `${a.area} line ${L.name} at twice the buses`);
  }
}
console.log(`ok, ${index.areas.length} areas`);
