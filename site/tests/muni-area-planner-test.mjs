#!/usr/bin/env node
// Tests for Muni Planner by Budget (src/pages/transportation-muni-area-planner.mjs, src/muni-area-model.mjs): the
// scenario arithmetic on a toy area, every area's real data with no change against the build's own counts, the
// budget plan (site/data/muni-area-planner/budget.json, scripts/muni-budget-build.mjs) and the page's first view.
// Bryan's issues of 2026-12-06 each have a check here: the money buys whole buses and never more than it has, $0 is
// today, a line's gains a bus don't rise, the headline reads "N of TOTAL", the breakdown adds up to it, every figure
// names its area, districts and neighborhoods add up to citywide, and the page opens on the map with one control.
//
//   node site/tests/muni-area-planner-test.mjs
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { ROOT } from "../scripts/lib/repo.mjs";
import {
  scenario, tally, leverMaps, lineParts, carTrips, share, freeShare, muniBands, tallyFree, busK, allocate, headline, groups,
  areaLabels, greedyPlan,
} from "../src/muni-area-model.mjs";

const near = (x, y, tol) => Math.abs(x - y) <= tol;

// ---- a toy area: two commutes from one home, one school trip ------------------------------------------------------
const D = {
  adj: 2, cuts: { w: 1.5, h: 2 }, levels: { freq: [2, 3], speed: [30] },
  pairs: [["w", 10, 20, 32, 30, 0.5, 0, 0, 0], ["w", 4, 10, null, null, 0, 0, 0, 1], ["h", 6, 10, 24, 22, 0.2, 0, 0, null], ["w", 3, 10, null, 12, 0, 0, 0, 0]],
  levers: { "9:f2": [[0, 26], [2, 19]], "9:f3": [[0, 24], [2, 18]], "9:sa30": [[0, 27]], "NEW:new": [[1, 12]] },
  lines: [{ id: "9", name: "9", weekday: 10000, stops: 50, stopsIn: 10, carWeight: 0.8 }],
  elasticity: { freq: [0.3, 0.5, 1], ivt: [0.4, 0.5, 0.6], diversion: [0.1, 0.3, 0.5] },
  origins: [[0, 0]], odist: ["1"],
};
const M = leverMaps(D);
const none = scenario(D, M, { lines: {} });
assert.deepEqual(none, [32, null, 24, null]);              // the last: R5 has a trip, the map has none within the hour
const f2 = scenario(D, M, { lines: { 9: { k: 2, p: 0, scope: "area", stops: false } } });
assert.deepEqual(f2, [28, null, 21, null]);                     // today's minutes plus R5's change: 32 + (26 - 30), 24 + (19 - 22)
const f15 = scenario(D, M, { lines: { 9: { k: 1.5, p: 0, scope: "area", stops: false } } });
assert.ok(Math.abs(f15[0] - (32 - 4 * (1 / 3) / 0.5)) < 1e-9); // a third of the headway removed: two thirds of f2's change
assert.deepEqual(scenario(D, M, { lines: { 9: { k: 3, p: 0, scope: "area", stops: false } } }), [26, null, 20, null]);
const both = scenario(D, M, { lines: { 9: { k: 2, p: 15, scope: "area", stops: false } } });
assert.ok(Math.abs(both[0] - (32 - 4 - 1.5)) < 1e-9);       // levers add; half of sa30's 3 minutes
assert.equal(scenario(D, M, { lines: {}, newRoute: true })[1], 14);   // no trip today: the lever's 12 plus the area's gap, 2
assert.deepEqual(lineParts("9", { k: 1, p: 30, scope: "line", stops: true }, D.levels), [[["9:sl30", 1]], [["9:st", 1]]]);
assert.equal(carTrips(D, { lines: { 9: { k: 2, p: 0, scope: "area" } } })[1], Math.round(10000 * (Math.pow(2, 0.5) - 1) * 0.3 * 0.8));

// a trip counts a tenth per comfort band within the cut, as the convenience map's tier_share()
assert.equal(share(20, 0, 30), 1);
assert.equal(share(20, [0, 0, 0, 0, 0, 5, 12, null, null], 30), 0.7);   // any street + 10..60%; 70% is 32; none at 80, 90
assert.equal(share(null, 0, 30), 0);
assert.equal(share(31, 0, 30), 0);
// free to choose: the bands where Muni, walking or a ride competes, each counted once
assert.equal(freeShare(null, 0, 30, 0b11), 0.2);                          // walking in two bands, no Muni
assert.equal(freeShare(20, [0, 0, 0, 0, 0, 5, 12, null, null], 30, 0b1100000011), 0.9);   // Muni's seven, plus 80 and 90
assert.equal(muniBands(20, 0, 30), 1023);
// the toy's commuters: the first is free only once its Muni trip competes; the second walks in one band
let T = tallyFree(D, none);
assert.equal(T.all, 17); assert.equal(T.yes, 0.4);
T = tallyFree(D, f2);
assert.equal(T.yes, 10.4); assert.equal(T.carlessYes, 5);

// ---- every real area with no change reproduces the build's counts ---------------------------------------------------
const dir = path.join(ROOT, "site/data/muni-area-planner");
const index = JSON.parse(fs.readFileSync(path.join(dir, "index.json"), "utf8"));
const B = JSON.parse(fs.readFileSync(path.join(dir, "budget.json"), "utf8"));
const areas = {};
for (const a of index.areas) {
  const A = JSON.parse(fs.readFileSync(path.join(dir, `${a.slug}.json`), "utf8"));
  areas[a.slug] = A;
  const mins = scenario(A, leverMaps(A), { lines: {} });
  const T0 = tally(A, mins);
  assert.ok(near(T0.w.yes, a.commute[0], 0.5) && near(T0.w.all, a.commute[1], 0.5), `${a.area} commute ${T0.w.yes} vs ${a.commute}`);
  const mc = index.checks[a.area].map;
  assert.ok(near(T0.w.yes, mc.w[0], mc.w[2]), `${a.area} Muni commutes: planner ${T0.w.yes}, map ${mc.w[0]}`);
  const F = tallyFree(A, mins);
  assert.ok(near(F.yes, a.free[0], 0.5) && near(F.all, a.free[1], 0.5), `${a.area} free to choose ${F.yes} vs ${a.free}`);
  const fc = index.checks[a.area].free;
  assert.ok(near(fc[1], fc[0], fc[2]), `${a.area} free to choose: planner ${fc[1]}, convenience map ${fc[0]}`);
  assert.equal(A.odist.length, A.origins.length, `${a.area}: a district for every home`);
}

// ---- the budget plan ------------------------------------------------------------------------------------------------
const sum = (rows, k) => rows.reduce((s, r) => s + r[k], 0);
const total = B.buys.reduce((s, b) => s + b[2], 0);
// whole buses, at the line's price, and the money never overspent
for (const b of B.buys) {
  assert.ok(Number.isInteger(b[1]) && b[1] >= 1, `a purchase of ${b[1]} buses on the ${b[0]}`);
  assert.ok(near(b[2], b[1] * B.lines[b[0]].cost, 1), `the ${b[0]}'s ${b[1]} buses cost ${b[2]}`);
  assert.ok(b[3] > 0, "every purchase frees someone");
}
for (let d = 0; d <= total + B.step; d += B.step / 4) {
  const a = allocate(B, d);
  assert.ok(a.spent <= d + 1e-6, `$${d} spends ${a.spent}`);
  for (const [line, n] of Object.entries(a.buses)) {
    assert.ok(Number.isInteger(n), `${line}: ${n} buses`);
    assert.ok(busK(n, B.lines[line].peak) <= 3 + 1e-9, `${line}: no more than three times today's buses`);
  }
}
// $0 is today: nothing bought, every area at its own count
const zero = allocate(B, 0);
assert.equal(zero.n, 0); assert.equal(zero.spent, 0); assert.deepEqual(zero.buses, {});
B.hoods.forEach((h, i) => assert.ok(near(h.yes, index.areas[i].free[0], 0.5), `${h.name} today`));
assert.equal(headline(sum(B.hoods, "yes"), sum(B.hoods, "all"), sum(B.hoods, "yes")).change, "Same as today");
// districts and neighborhoods add up to citywide, today and with money spent
for (const k of ["all", "yes", "carless", "carlessYes"]) assert.ok(near(sum(B.hoods, k), sum(B.districts, k), 0.5), `${k}: neighborhoods ${sum(B.hoods, k)}, districts ${sum(B.districts, k)}`);
assert.ok(near(sum(B.hoods, "all"), index.areas.reduce((s, a) => s + a.free[1], 0), 0.5), "citywide commuters");
for (const b of B.buys) {
  assert.ok(near(sum(b[5], 1), b[3], 0.05) && near(sum(b[6], 1), b[3], 0.05), `the ${b[0]}'s gain splits by neighborhood and district`);
  assert.ok(near(sum(b[5], 2), b[4], 0.05) && near(sum(b[6], 2), b[4], 0.05), `the ${b[0]}'s no-car gain splits too`);
}
assert.equal(B.districts.length, 11);
// a neighborhood at the budget's purchases, worked from its own trips, is the plan's figure for it (the Advanced view
// starts there), so the plan is the area files' and not stale
const at = (d) => { const a = allocate(B, d), out = B.hoods.map((h) => [h.yes, h.carlessYes]); for (let i = 0; i < a.n; i++) for (const [h, g, c] of B.buys[i][5]) { out[h][0] += g; out[h][1] += c; } return { a, out }; };
for (const d of [10e6, 50e6, 100e6]) {
  const { a, out } = at(d);
  for (const slug of ["mission", "bayview-hunters-point", "outer-richmond"]) {
    const A = areas[slug], i = B.hoods.findIndex((h) => h.slug === slug), S = { lines: {} };
    for (const l of A.lines) if (a.buses[l.name]) S.lines[l.id] = { k: busK(a.buses[l.name], B.lines[l.name].peak), p: 0 };
    const F = tallyFree(A, scenario(A, leverMaps(A), S));
    assert.ok(near(F.yes, out[i][0], 0.1), `${slug} at $${d / 1e6}M: from its trips ${F.yes}, the plan ${out[i][0]}`);
  }
}
// adding buses to one line, alone: its gain a bus never rises (the Mission's lines, each priced alone)
{
  const A = areas.mission, MA = leverMaps(A);
  let tried = 0;
  for (const line of A.lines.filter((l) => B.lines[l.name])) {
    const P = greedyPlan([{ D: A, M: MA }], { [line.name]: B.lines[line.name] });
    if (P.buys.length < 2) continue;
    tried++;
    for (let k = 1; k < P.buys.length; k++) {
      const a = P.buys[k - 1], b = P.buys[k];
      assert.ok(b.gain / b.buses <= a.gain / a.buses + 1e-9, `the ${line.name}: ${a.gain / a.buses} a bus, then ${b.gain / b.buses}`);
    }
  }
  assert.ok(tried >= 3, `${tried} Mission lines buy more than once`);
}

// ---- the figures' words ---------------------------------------------------------------------------------------------
assert.deepEqual(headline(1234, 12163, 1114), { main: "1,234 of 12,163", change: "+120 from today" });
assert.deepEqual(headline(1114, 12163, 1234), { main: "1,114 of 12,163", change: "−120 from today" });
assert.ok(!/^\+0 of/.test(headline(999.2, 12163, 999.2).main) && headline(999.2, 12163, 999.2).main === "999 of 12,163");
{
  const now = [149714.2, 32818.4, 251660, 52064.1], G = groups(now);
  assert.ok(near(G[0].yes + G[1].yes, now[0], 1e-6) && near(G[0].all + G[1].all, now[2], 1e-6), "the breakdown adds up to the headline");
}
for (const name of [null, "Mission", "District 10", "Bayview Hunters Point"]) {
  const L = areaLabels(name, false), where = name == null ? /citywide/i : new RegExp(name);
  for (const k of ["area", "bars", "buys"]) assert.match(L[k], k === "buys" ? /citywide/ : where, `${k} label for ${name}: ${L[k]}`);
  assert.ok((name || "").split(/\s+/).length <= 5, "an area's name in five words or fewer");
}

// ---- the page opens on the map with one control ---------------------------------------------------------------------
const pg = await import("../src/pages/transportation-muni-area-planner.mjs");
const { document } = parseHTML(pg.render());
assert.ok(document.getElementById("bp-map"), "the map");
const adv = document.getElementById("bp-adv");
assert.ok(adv && adv.tagName === "DETAILS" && !adv.hasAttribute("open"), "Advanced is closed at first");
const outside = [...document.querySelectorAll(".bp input, .bp select")].filter((e) => !adv.contains(e));
assert.equal(outside.length, 1, "one control outside Advanced");
assert.equal(outside[0].id, "bp-m"); assert.equal(outside[0].getAttribute("type"), "range"); assert.equal(outside[0].getAttribute("value"), "0");
assert.ok(+outside[0].getAttribute("max") * 1e6 >= total, "the slider reaches the plan's end");
assert.equal(document.querySelectorAll(".bp select").length, 0, "no neighborhood dropdown");
assert.equal(document.querySelectorAll("[data-by]").length, 2, "the Neighborhood and District switch");

console.log(`ok, ${index.areas.length} areas, ${B.buys.length} purchases`);
