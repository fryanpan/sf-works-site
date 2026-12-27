#!/usr/bin/env node
// Tests for Muni Planner by Budget (src/pages/transportation-muni-area-planner.mjs, src/muni-area-model.mjs): the
// scenario arithmetic on a toy area, every area's real data with no change against the build's own counts, the
// budget plan (site/data/muni-area-planner/budget.json, scripts/muni-budget-build.mjs) and the page's first view.
// Bryan's issues of 2026-12-06 each have a check here: the money buys whole buses and never more than it has, $0 is
// today, a line's gains a bus don't rise, the headline reads "N of TOTAL", the breakdown adds up to it, every figure
// names its area, districts and neighborhoods add up to citywide, and the page opens on the map with one control.
// And two more the same day: with an area picked, the money is spent on that area's own residents ("If I'm focusing on
// a district or neighborhood, I want the most effective changes focused on that neighborhood"), and the Commute / High
// school switch is back ("where did the commute vs. high school selector go?").
//
//   node site/tests/muni-area-planner-test.mjs
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { parseHTML } from "linkedom";
import { ROOT } from "../scripts/lib/repo.mjs";
import {
  scenario, tally, leverMaps, lineParts, carTrips, share, freeShare, pCurve, tallyFree, busK, allocate, headline, groups,
  areaLabels, greedyPlan, planFor, replayer, editScenario, tallySplit, editDelta, editHoods, viewHoods, budgetRows, addEdits, viewRow,
} from "../src/muni-area-model.mjs";

const near = (x, y, tol) => Math.abs(x - y) <= tol;

// ---- a toy area: two commutes from one home, one school trip ------------------------------------------------------
const D = {
  adj: 2, rule: { slope: 1.735, centres: { w: 1.5, h: 2 }, bikeStart: 0.41 }, levels: { freq: [2, 3], speed: [30] },
  pairs: [["w", 10, 20, 32, 30, 0.5, 0, 0], ["w", 4, 10, null, null, 0, 0, [40, 15]], ["h", 6, 10, 24, 22, 0.2, 0, 0], ["w", 3, 10, null, 12, 0, 0, 0]],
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

// a trip counts by the convenience map's curve: a half at the centre, more as it gets quicker, and all of a trip of 0
const S15 = 1.735, near9 = (x, y, m) => assert.ok(near(x, y, 1e-9), `${m}: ${x}, not ${y}`);
near9(share(30, 20, 1.5, S15), 0.5, "Muni at 1.5 times the drive");
near9(share(20, 20, 1.5, S15), 1 / (1 + Math.pow(1 / 1.5, S15)), "Muni as quick as the drive");
assert.equal(share(0, 20, 1.5, S15), 1); assert.equal(share(null, 20, 1.5, S15), 0); assert.equal(share(20, 0, 1.5, S15), 0);
assert.ok(share(31, 20, 1.5, S15) > 0.48 && share(31, 20, 1.5, S15) < 0.5, "a minute past 1.5 times still counts for nearly half");
// each person takes the quickest way they're comfortable on: a ride 40% are comfortable on is theirs, Muni the rest's
near9(freeShare(30, [40, 15], 20, 1.5, S15), 0.6 * 0.5 + 0.4 * pCurve(0.75, 1.5, S15), "a quick ride 40% would take beside Muni");
near9(freeShare(30, [40, 35], 20, 1.5, S15), 0.5, "a ride slower than Muni adds nothing");
near9(freeShare(null, [100, 60, 40, 15], 20, 1.5, S15), 0.6 * pCurve(3, 1.5, S15) + 0.4 * pCurve(0.75, 1.5, S15), "a long walk and a quick ride, no Muni");
near9(freeShare(20, [100, 60, 40, 15], 20, 1.5, S15), freeShare(20, [40, 15], 20, 1.5, S15), "a walk slower than Muni adds nothing");
// the toy's commuters: the first by Muni alone, the second by a ride 40% would take, the last by nothing
let T = tallyFree(D, none);
assert.equal(T.all, 17); near9(T.yes, 10 * pCurve(1.6, 1.5, S15) + 4 * 0.4 * 0.5, "the toy's commuters");
T = tallyFree(D, f2);
near9(T.yes, 10 * pCurve(1.4, 1.5, S15) + 4 * 0.4 * 0.5, "with the 9 doubled"); near9(T.carlessYes, 5 * pCurve(1.4, 1.5, S15), "of them with no car");
near9(tallyFree(D, none, false, "h").yes, 6 * pCurve(2.4, 2, S15), "students are centred at twice the drive");

// a gain is a range: a trip over an hour today is no trip, so one brought to 59 minutes counts in full at the high end,
// and at the low end only as what it gains on a trip of 60 minutes
{
  const at = (m) => {
    const L = { ...D, origins: [0, 0], odist: ["1", "1"], levers: { "9:f2": [[0, 26], [1, m]] }, pairs: D.pairs.slice(0, 2) }, M = leverMaps(L);
    const x = tallySplit(L, scenario(L, M, { lines: {} })).all, y = tallySplit(L, scenario(L, M, { lines: { 9: { k: 2, p: 0, scope: "area" } } })).all;
    return [y[0] - x[0], y[4] - x[4]];
  };
  const g = (m) => 4 * freeShare(m, [40, 15], 10, 1.5, S15), first = 10 * (pCurve(1.4, 1.5, S15) - pCurve(1.6, 1.5, S15));
  const [hi, lo] = at(57);   // 59 minutes with the area's gap
  near9(hi, first + g(59) - g(null), "the high end"); near9(lo, first + g(59) - g(60), "the low end");
  const [h61, l61] = at(59);   // 61 minutes: still no trip
  near9(h61, first, "61 minutes, high end"); near9(l61, first, "61 minutes, low end");
}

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
  // the convenience map's own count of the same people (tools/muni/area-scenarios/area-scenario-build.py map_counts())
  const mc = index.checks[a.area].map;
  const H = tallyFree(A, mins, false, "h");
  for (const [k, m, mine] of [["commute", "muni", T0.w.yes], ["high", "muni", T0.h.yes], ["commute", "any", tallyFree(A, mins).yes], ["high", "any", H.yes]]) {
    const [theirs, , tol] = mc[k][m];
    assert.ok(near(mine, theirs, tol) && tol <= 1 + 0.002 * (k === "high" ? H.all : T0.w.all), `${a.area}, ${k}, ${m}: planner ${mine}, map ${theirs}, within ${tol}`);
  }
  const F = tallyFree(A, mins);
  assert.ok(near(F.yes, a.free[0], 0.5) && near(F.all, a.free[1], 0.5), `${a.area} free to choose ${F.yes} vs ${a.free}`);
  assert.equal(A.odist.length, A.origins.length, `${a.area}: a district for every home`);
}

// ---- the budget plans -----------------------------------------------------------------------------------------------
const sum = (rows, k) => rows.reduce((s, r) => s + r[k], 0);
const CITY = B.trips.w.plans.city;
const total = CITY.reduce((s, b) => s + b[2], 0);
const allPlans = [];
for (const t of ["w", "h"]) {
  const P = B.trips[t].plans;
  allPlans.push([`${t} citywide`, P.city, null]);
  B.hoods.forEach((h, i) => allPlans.push([`${t} ${h.slug}`, P.hood[h.slug], ["hood", i]]));
  B.districts.forEach((d, i) => allPlans.push([`${t} District ${d.id}`, P.district[d.id], ["district", i]]));
}
for (const [name, plan, own] of allPlans) {
  assert.ok(Array.isArray(plan), `${name}: a plan`);
  for (const b of plan) {
    // whole buses, at the line's price
    assert.ok(Number.isInteger(b[1]) && b[1] >= 1, `${name}: a purchase of ${b[1]} buses on the ${b[0]}`);
    assert.ok(near(b[2], b[1] * B.lines[b[0]].cost, 1), `${name}: the ${b[0]}'s ${b[1]} buses cost ${b[2]}`);
    assert.ok(b[3] > 0, `${name}: every purchase frees someone in the plan's area`);
    assert.ok(b[7] >= -0.01 && b[7] <= b[3] + 0.01, `${name}: the ${b[0]}'s low end ${b[7]} is no loss and no more than its high end ${b[3]}`);
    // the plan's own gain is what its area's row says (an area plan counts only its own residents)
    const rows = own ? (own[0] === "hood" ? b[5] : b[6]).filter((r) => r[0] === own[1]) : b[5];
    assert.ok(near(sum(rows, 1), b[3], 0.05 + 0.005 * (own ? 1 : b[5].length)), `${name}: the ${b[0]}'s gain ${b[3]} is its area's ${sum(rows, 1)}`);
    if (!own) assert.ok(near(sum(b[6], 1), b[3], 0.05), `${name}: the ${b[0]}'s gain splits by district too`);
  }
}
for (let d = 0; d <= total + B.step; d += B.step / 4) {
  const a = allocate(CITY, d);
  assert.ok(a.spent <= d + 1e-6, `$${d} spends ${a.spent}`);
  for (const [line, n] of Object.entries(a.buses)) {
    assert.ok(Number.isInteger(n), `${line}: ${n} buses`);
    assert.ok(busK(n, B.lines[line].peak) <= 3 + 1e-9, `${line}: no more than three times today's buses`);
  }
}
// a big bundle is bought in parts, so no plan sits on its money: at every budget it has spent all but $10 million, or the
// next purchase would free under one person per $1 million (its first buses free nobody, so they wait for the rest)
for (const [name, plan] of allPlans) for (let d = B.step; d <= 60e6; d += B.step) {
  const a = allocate(plan, d), next = plan[a.n];
  if (next && next[3] / next[2] >= 1e-6) assert.ok(d - a.spent < 5 * B.step, `${name} at $${d / 1e6}M: only $${(a.spent / 1e6).toFixed(1)}M spent, waiting for ${next[1]} buses on the ${next[0]}, ${next[3]} people`);
}
// $0 is today: nothing bought, every area at its own count, commutes and high school both
const zero = allocate(CITY, 0);
assert.equal(zero.n, 0); assert.equal(zero.spent, 0); assert.deepEqual(zero.buses, {});
const W = B.trips.w.today, Hs = B.trips.h.today;
B.hoods.forEach((h, i) => {
  assert.ok(near(W.hood[i][0], index.areas[i].free[0], 0.5), `${h.name} commutes today`);
  assert.ok(near(Hs.hood[i][0], index.areas[i].freeHigh[0], 0.5) && near(Hs.hood[i][2], index.areas[i].freeHigh[1], 0.5), `${h.name} high school today ${Hs.hood[i]} vs ${index.areas[i].freeHigh}`);
});
assert.equal(headline(sum(W.hood, 0), sum(W.hood, 2), sum(W.hood, 0)).change, "Same as today");
// districts and neighborhoods add up to citywide
for (const T of [W, Hs]) for (let k = 0; k < 4; k++) assert.ok(near(sum(T.hood, k), sum(T.district, k), 0.5), `column ${k}: neighborhoods ${sum(T.hood, k)}, districts ${sum(T.district, k)}`);
assert.ok(near(sum(W.hood, 2), index.areas.reduce((s, a) => s + a.free[1], 0), 0.5), "citywide commuters");
assert.equal(B.districts.length, 11);

// an area picked: the money follows that area's own plan, and it frees at least as many of the area's residents as
// the citywide plan does at the same money (Bryan, 2026-12-06)
assert.equal(planFor(B, "w", "hood", null), CITY);
assert.equal(planFor(B, "w", "district", "10"), B.trips.w.plans.district["10"]);
assert.equal(planFor(B, "h", "hood", "mission"), B.trips.h.plans.hood.mission);
const gainAt = (plan, d, by, i) => { const a = allocate(plan, d); let g = 0; for (let j = 0; j < a.n; j++) for (const r of plan[j][by === "hood" ? 5 : 6]) if (r[0] === i) g += r[1]; return g; };
for (const t of ["w", "h"]) for (const [by, id] of [["district", "10"], ["district", "4"], ["hood", "bayview-hunters-point"], ["hood", "outer-richmond"]]) {
  const i = by === "hood" ? B.hoods.findIndex((h) => h.slug === id) : B.districts.findIndex((d) => d.id === id);
  for (const d of [10e6, 22e6, 50e6]) {
    const mine = gainAt(planFor(B, t, by, id), d, by, i), city = gainAt(B.trips[t].plans.city, d, by, i);
    assert.ok(mine >= city - 0.5, `${t} ${by} ${id} at $${d / 1e6}M: its own plan frees ${mine}, the citywide plan ${city}`);
  }
}
{ // District 10 at $22 million, the figure Bryan commented on: its own plan does better there than the citywide one
  const i = B.districts.findIndex((d) => d.id === "10");
  const mine = gainAt(planFor(B, "w", "district", "10"), 22e6, "district", i), city = gainAt(CITY, 22e6, "district", i);
  assert.ok(mine > city + 1, `District 10 at $22M: its own plan ${mine}, citywide ${city}`);
}

// a neighborhood at its own plan's purchases, worked from its own trips, is the plan's figure for it (the Advanced
// view starts there), so the plan is the area files' and not stale
for (const t of ["w", "h"]) for (const d of [10e6, 50e6]) {
  for (const slug of ["mission", "bayview-hunters-point", "outer-richmond"]) {
    for (const plan of [B.trips[t].plans.city, B.trips[t].plans.hood[slug]]) {
      const a = allocate(plan, d), A = areas[slug], i = B.hoods.findIndex((h) => h.slug === slug), S = { lines: {} };
      let want = B.trips[t].today.hood[i][0], low = 0;
      for (let j = 0; j < a.n; j++) for (const r of plan[j][5]) if (r[0] === i) { want += r[1]; low += r[3] ?? r[1]; }
      for (const l of A.lines) if (a.buses[l.name]) S.lines[l.id] = { k: busK(a.buses[l.name], B.lines[l.name].peak), p: 0 };
      const F = tallyFree(A, scenario(A, leverMaps(A), S), false, t);
      assert.ok(near(F.yes, want, 0.1 + 0.005 * a.n), `${t} ${slug} at $${d / 1e6}M: from its trips ${F.yes}, the plan ${want}`);
      const cut = (x) => tallySplit(A, scenario(A, leverMaps(A), x), t).all[4], lo = cut(S) - cut({ lines: {} });
      assert.ok(near(lo, low, 0.1 + 0.005 * a.n), `${t} ${slug} at $${d / 1e6}M: the low end from its trips ${lo}, the plan ${low}`);
    }
  }
}
// every budget's gain has both ends, for the city, each neighborhood and each district, and the page prints them
for (const t of ["w", "h"]) for (let d = B.step; d <= total; d += 10 * B.step) {
  const n = allocate(B.trips[t].plans.city, d).n, F = budgetRows(B.trips[t].today, B.trips[t].plans.city, n);
  for (const [k, rows] of Object.entries(F)) rows.forEach((r, i) => assert.ok(r[4] >= B.trips[t].today[k][i][0] - 0.01 * (n + 1) && r[4] <= r[0] + 0.01 * (n + 1), `${t} ${k} ${i} at $${d / 1e6}M: ${r[4]} to ${r[0]}`));
}
{
  const zed = sum(W.hood, 0), row = (m) => viewRow(budgetRows(W, CITY, allocate(CITY, m * 1e6).n), "hood", -1), F = row(22), H = headline(F[0], F[2], zed, F[4]);
  assert.ok(F[0] - F[4] > 100 && /^[\d,]+ to [\d,]+ of 251,660$/.test(H.main) && /^\+[\d,]+ to [\d,]+ from today$/.test(H.change), `$22M: ${H.main}, ${H.change}`);
  console.log(`the citywide plan: ${[12, 22, 50, 100, 300, 1500].map((m) => `$${m}M +${Math.round(row(m)[4] - zed)} to ${Math.round(row(m)[0] - zed)}`).join(", ")}`);
}
// replaying a plan gives back greedyPlan's own gains, so the map's spillover rows are the same arithmetic
{
  const A = { D: areas.glen_park || areas["glen-park"] }; A.M = leverMaps(A.D);
  const price = Object.fromEntries(A.D.lines.filter((l) => B.lines[l.name]).map((l) => [l.name, B.lines[l.name]]));
  const P = greedyPlan([A], price), R = replayer([A], price)(P.buys);
  P.buys.forEach((b, j) => assert.ok(near(R[j].reduce((s, r) => s + r[2], 0), b.gain, 1e-6), `glen-park ${b.line}: replay ${R[j].length} rows`));
  assert.ok(P.buys.length >= 2, "Glen Park buys more than once");
  // the plan's own quick arithmetic is the page's: after every purchase, the people free are what the page counts
  const M0 = A.M, D0 = A.D, S0 = { lines: {} };
  let had = tallyFree(D0, scenario(D0, M0, S0)).yes; const n = {};
  for (const b of P.buys.slice(0, 40)) {
    n[b.line] = (n[b.line] || 0) + b.buses;
    S0.lines[D0.lines.find((l) => l.name === b.line).id] = { k: busK(n[b.line], price[b.line].peak), p: 0 };
    const now = tallyFree(D0, scenario(D0, M0, S0)).yes;
    assert.ok(near(now - had, b.gain, 1e-6), `glen-park ${b.line}: the page counts ${now - had}, the plan ${b.gain}`);
    had = now;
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

// ---- line edits in every view ----------------------------------------------------------------------------------------
// Bryan, 2026-12-06: "Line-level editing should work citywide and at neighborhood or district level". One edit set
// (twice the buses on the 8, a 30% faster 9R) carries across views; each view's headline counts every resident of that
// view the edit reaches, worked out here from the area files' trips one by one and compared with the page's arithmetic
// (the budget's rows plus each edited neighborhood's change).
const pgm = await import("../src/pages/transportation-muni-area-planner.mjs");
const PRICE = pgm.linePrices(), LH = pgm.LINE_HOODS, HD = pgm.HOOD_DISTS;
const HOODS = B.hoods.map((h) => h.slug), DISTS = B.districts.map((d) => d.id);
const MS = Object.fromEntries(Object.entries(areas).map(([s, A]) => [s, leverMaps(A)]));
const VIEWS = [["citywide", "hood", null], ["district", "district", "10"], ["neighborhood", "hood", "bayview-hunters-point"]];
function viewFigure(edits, by, id, dollars, trip = "w") {
  const P = planFor(B, trip, by, id), a = allocate(P, dollars);
  const F = budgetRows(B.trips[trip].today, P, a.n), base = viewRow(budgetRows(B.trips[trip].today, P, a.n), by, id == null ? -1 : (by === "district" ? DISTS : HOODS).indexOf(id));
  const deltas = {};
  for (const s of editHoods(edits, LH)) deltas[s] = editDelta(areas[s], MS[s], edits, a.buses, PRICE, s, trip);
  addEdits(F, deltas, HOODS, DISTS);
  const got = viewRow(F, by, id == null ? -1 : (by === "district" ? DISTS : HOODS).indexOf(id));
  // the same view counted from scratch: every resident's trips with the budget's buses and the edits
  const want = [0, 0, 0, 0], low = [0, 0];   // low: today's count and the low end's change on top of it
  for (const s of viewHoods(by, id, HD)) {
    const T = tallySplit(areas[s], scenario(areas[s], MS[s], editScenario(areas[s], edits, a.buses, PRICE, s)), trip);
    const row = by === "district" && id != null ? T.dist[id] || [0, 0, 0, 0] : T.all;
    for (let k = 0; k < 4; k++) want[k] += row[k];
    const Z = tallySplit(areas[s], scenario(areas[s], MS[s], { lines: {} }), trip), z = by === "district" && id != null ? Z.dist[id] || [0, 0, 0, 0, 0, 0] : Z.all;
    for (const k of [0, 1]) low[k] += z[k] + (row[4 + k] ?? 0) - z[4 + k];
  }
  return { got, want: [...want, ...low], base, n: a.n };
}
assert.ok(LH["8"].includes("bayview-hunters-point") && LH["8"].length > 5, "the 8 serves Bayview and more");
assert.ok(HD["bayview-hunters-point"].includes("10"), "Bayview's homes are in District 10");
const twice8 = { 8: { b: PRICE["8"].peak, k: 1, p: 0, scope: "area", stops: false } };   // twice the buses on the 8
const fast9R = { "9R": { b: 0, k: 1, p: 30, scope: "line", stops: false } };            // a 30% faster 9R
const EIGHT = {};
for (const [view, by, id] of VIEWS) {
  for (const edits of [twice8, fast9R, { ...twice8, ...fast9R }]) for (const d of [0, 22e6]) {
    const { got, want, base, n } = viewFigure(edits, by, id, d);
    const tol = 0.5 + 0.01 * n;
    for (let k = 0; k < 6; k++) assert.ok(near(got[k], want[k], tol), `${view}, ${Object.keys(edits)} at $${d / 1e6}M, column ${k}: the page ${got[k]}, from the trips ${want[k]}`);
    assert.ok(got[0] > base[0] + 1, `${view}, ${Object.keys(edits)} at $${d / 1e6}M: the edit frees people (${base[0]} to ${got[0]})`);
    assert.ok(near(got[2], base[2], 1e-6), `${view}: the edit doesn't change who lives there`);
    if (edits === twice8 && d === 0) EIGHT[view] = [got[0] - base[0], got[0], got[2]];
  }
}
// each view counts only its own residents: citywide frees the most, District 10 fewer, Bayview fewest
assert.ok(EIGHT.citywide[0] > EIGHT.district[0] + 1 && EIGHT.district[0] > EIGHT.neighborhood[0] + 1, `the 8 doubled frees ${JSON.stringify(EIGHT)}`);
console.log(`the 8 doubled, $0 budget: citywide +${Math.round(EIGHT.citywide[0])} (${Math.round(EIGHT.citywide[1])} of ${Math.round(EIGHT.citywide[2])}), District 10 +${Math.round(EIGHT.district[0])} (${Math.round(EIGHT.district[1])} of ${Math.round(EIGHT.district[2])}), Bayview Hunters Point +${Math.round(EIGHT.neighborhood[0])} (${Math.round(EIGHT.neighborhood[1])} of ${Math.round(EIGHT.neighborhood[2])})`);
// with no edits the page's rows are the budget's
{ const { got, base } = viewFigure({}, "hood", null, 22e6); assert.deepEqual(got, base); }
// faster within a neighborhood counts only for the neighborhood it was set in
{
  // the 9R only brushes Bayview: there it saves some riders a minute and costs others one at a transfer
  for (const [line, least] of [["9", 1], ["44", 1], ["9R", -Infinity]]) {
    const inBay = { [line]: { b: 0, k: 1, p: 30, scope: "area", stops: false, in: "bayview-hunters-point" } };
    const c = viewFigure(inBay, "hood", null, 0), h = viewFigure(inBay, "hood", "bayview-hunters-point", 0), more = c.got[0] - c.base[0];
    assert.ok(more !== 0 && more > least && near(more, h.got[0] - h.base[0], 0.01), `a ${line} faster in Bayview moves Bayview's residents alone: ${more}`);
  }
}

// ---- the figures' words ---------------------------------------------------------------------------------------------
assert.deepEqual(headline(1234, 12163, 1114), { main: "1,234 of 12,163", change: "+120 from today", least: 120 });
assert.deepEqual(headline(1114, 12163, 1234), { main: "1,114 of 12,163", change: "−120 from today", least: -120 });
assert.deepEqual(headline(1234, 12163, 1114, 1150), { main: "1,150 to 1,234 of 12,163", change: "+36 to 120 from today", least: 36 });
assert.deepEqual(headline(1113, 12163, 1114, 1112), { main: "1,112 to 1,113 of 12,163", change: "−2 to −1 from today", least: -2 });
assert.equal(headline(1234, 12163, 1114, 1114).change, "0 to +120 from today");
assert.ok(!/^\+0 of/.test(headline(999.2, 12163, 999.2).main) && headline(999.2, 12163, 999.2).main === "999 of 12,163");
{
  const now = [149714.2, 32818.4, 251660, 52064.1], G = groups(now);
  assert.ok(near(G[0].yes + G[1].yes, now[0], 1e-6) && near(G[0].all + G[1].all, now[2], 1e-6), "the breakdown adds up to the headline");
}
for (const name of [null, "Mission", "District 10", "Bayview Hunters Point"]) {
  const L = areaLabels(name, false), where = name == null ? /citywide/i : new RegExp(name);
  for (const k of ["area", "bars", "buys"]) assert.match(L[k], where, `${k} label for ${name}: ${L[k]}`);
  if (name != null) assert.doesNotMatch(L.buys, /citywide/i, `with ${name} picked, the money is spent there: ${L.buys}`);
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
// the Commute / High school switch, Commute first and pressed
const trips = [...document.querySelectorAll("[data-trip]")];
assert.deepEqual(trips.map((b) => b.dataset.trip), ["w", "h"], "the Commute and High school switch");
assert.deepEqual(trips.map((b) => b.textContent), ["Commute", "High school"]);
assert.equal(trips[0].getAttribute("aria-pressed"), "true");
const js = document.querySelector("script:not([src])") ? [...document.querySelectorAll("script")].map((x) => x.textContent).join("\n") : "";
assert.match(js, /trip=/, "the trip is kept in the address");
assert.match(js, /planFor\(B, st\.trip, st\.by, st\.area\)/, "the money follows the picked area's plan for the picked trip");

// Next to "N of M", the people whose rush-hour commute rides a bus at standing room or fuller, count first and the
// percent smaller (Bryan, 2026-12-06), from the same data as the dashboard's "Who has crowded commutes" map.
{
  const main = document.getElementById("bp-main"), cr = document.getElementById("bp-crowd");
  assert.ok(cr, "the crowded-commute figure");
  assert.equal(cr.parentElement, main.parentElement, "it sits with the main figure");
  const { crowdedCommutes, plannerCrowd } = await import("../src/muni-crowded-commutes.mjs");
  const F = crowdedCommutes(), C = plannerCrowd(F);
  const inPage = JSON.parse(/CROWD = (\{.*?\});/.exec(js)[1]);
  assert.deepEqual(inPage, C, "the page carries the map's figures");
  assert.deepEqual(C.city, [F.city.riders, F.city.pm[0], F.city.pm[1]], "citywide: transit commuters, crowded, share");
  for (const h of pg.BUDGET.hoods) assert.ok(C.hood[h.name], `${h.name} has a crowded-commute figure`);
  for (const d of pg.BUDGET.districts) assert.ok(C.district[d.id], `District ${d.id} has a crowded-commute figure`);
  // the planner's own people reproduce: each neighborhood's commuters are the plan's
  F.hoods.forEach((h) => { const k = pg.BUDGET.hoods.findIndex((x) => x.name === h.name); assert.ok(Math.abs(pg.BUDGET.trips.w.today.hood[k][2] - h.commuters) <= 2, `${h.name}: ${h.commuters} commuters, the plan's ${pg.BUDGET.trips.w.today.hood[k][2]}`); });
  // count first, then the percent, smaller
  const tpl = /getElementById\("bp-crowd"\)\.innerHTML = ([^;]*);/.exec(js);
  assert.ok(tpl, "the figure is filled in");
  assert.ok(tpl[1].indexOf("<b>") < tpl[1].indexOf("<small>") && /fmt\(cr\[1\]\)/.test(tpl[1]) && /pct\(cr\[1\], cr\[0\]\)/.test(tpl[1]), "the count in bold, then the percent smaller");
  assert.match(js, /st\.trip !== "w" \? null/, "commutes only");
}

console.log(`ok, ${index.areas.length} areas, ${CITY.length} citywide purchases`);
