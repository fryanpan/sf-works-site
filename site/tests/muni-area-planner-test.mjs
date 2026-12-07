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
  scenario, tally, leverMaps, lineParts, carTrips, share, freeShare, muniBands, tallyFree, busK, allocate, headline, groups,
  areaLabels, greedyPlan, planFor, replayPlan, editScenario, tallySplit, editDelta, editHoods, viewHoods, budgetRows, addEdits, viewRow,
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
// $0 is today: nothing bought, every area at its own count, commutes and high school both
const zero = allocate(CITY, 0);
assert.equal(zero.n, 0); assert.equal(zero.spent, 0); assert.deepEqual(zero.buses, {});
const W = B.trips.w.today, Hs = B.trips.h.today;
B.hoods.forEach((h, i) => {
  assert.ok(near(W.hood[i][0], index.areas[i].free[0], 0.5), `${h.name} commutes today`);
  assert.ok(near(Hs.hood[i][0], index.areas[i].high[0], 0.5) && near(Hs.hood[i][2], index.areas[i].high[1], 0.5), `${h.name} high school today ${Hs.hood[i]} vs ${index.areas[i].high}`);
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
      let want = B.trips[t].today.hood[i][0];
      for (let j = 0; j < a.n; j++) for (const r of plan[j][5]) if (r[0] === i) want += r[1];
      for (const l of A.lines) if (a.buses[l.name]) S.lines[l.id] = { k: busK(a.buses[l.name], B.lines[l.name].peak), p: 0 };
      const F = tallyFree(A, scenario(A, leverMaps(A), S), false, t);
      assert.ok(near(F.yes, want, 0.1 + 0.005 * a.n), `${t} ${slug} at $${d / 1e6}M: from its trips ${F.yes}, the plan ${want}`);
    }
  }
}
// replaying a plan gives back greedyPlan's own gains, so the map's spillover rows are the same arithmetic
{
  const A = { D: areas.glen_park || areas["glen-park"] }; A.M = leverMaps(A.D);
  const price = Object.fromEntries(A.D.lines.filter((l) => B.lines[l.name]).map((l) => [l.name, B.lines[l.name]]));
  const P = greedyPlan([A], price), R = replayPlan([A], price, P.buys);
  P.buys.forEach((b, j) => assert.ok(near(R[j].reduce((s, r) => s + r[2], 0), b.gain, 1e-6), `glen-park ${b.line}: replay ${R[j].length} rows`));
  assert.ok(P.buys.length >= 2, "Glen Park buys more than once");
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
  const want = [0, 0, 0, 0];
  for (const s of viewHoods(by, id, HD)) {
    const T = tallySplit(areas[s], scenario(areas[s], MS[s], editScenario(areas[s], edits, a.buses, PRICE, s)), trip);
    const row = by === "district" && id != null ? T.dist[id] || [0, 0, 0, 0] : T.all;
    for (let k = 0; k < 4; k++) want[k] += row[k];
  }
  return { got, want, base, n: a.n };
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
    for (let k = 0; k < 4; k++) assert.ok(near(got[k], want[k], tol), `${view}, ${Object.keys(edits)} at $${d / 1e6}M, column ${k}: the page ${got[k]}, from the trips ${want[k]}`);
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
  const inBay = { "9R": { b: 0, k: 1, p: 30, scope: "area", stops: false, in: "bayview-hunters-point" } };
  const c = viewFigure(inBay, "hood", null, 0), h = viewFigure(inBay, "hood", "bayview-hunters-point", 0);
  assert.ok(c.got[0] - c.base[0] > 1 && near(c.got[0] - c.base[0], h.got[0] - h.base[0], 0.01), "a 9R faster in Bayview frees Bayview's residents alone");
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
