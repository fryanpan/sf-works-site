#!/usr/bin/env node
// Tests for Faster Muni Trips by Budget (src/pages/transportation-muni-area-planner.mjs, src/muni-area-model.mjs): the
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
import { build, districtPlansOf } from "../scripts/muni-routed-plans.mjs";
import {
  costRange, spedUp, fasterMakeup, countSeries, fasterCount, countKind, countWords, lowOf, topLine, areaShare, labelEms, labelSpot, badgeSpot, LOW, SMALL, STEADY, UNKNOWN, twoFigures, lineNote, leftOver, UNSPENT, whyFewer, otherWords, splitPlans, joinPlan, fleetNote, overBudget, buyLine, costLine, faster, aboutCount, checksOf, delta, scenario, tally, leverMaps, lineParts, carTrips, share, freeShare, pCurve, tallyFree, busK, allocate, groups,
  areaLabels, shareLabel, roughLine, greedyPlan, planFor, replayer, editScenario, tallySplit, editDelta, editHoods, viewHoods, budgetRows, addEdits, viewRow, routedGap, ownCheck, checkRange, checkedAt, markRow, wholeParts, gainView, sliderStops, stopOf, purchases, studentsChecked, together,
} from "../src/muni-area-model.mjs";

const near = (x, y, tol) => Math.abs(x - y) <= tol;

// ---- the page's gains against the same plans routed whole ---------------------------------------------------------
{
  const R = JSON.parse(fs.readFileSync(path.join(ROOT, "site/data/muni-area-planner/routed-plans.json"), "utf8"));
  const B = JSON.parse(fs.readFileSync(path.join(ROOT, "site/data/muni-area-planner/budget.json"), "utf8"));
  for (const t of ["w", "h"]) for (const r of R[t]) {
    const P = B.trips[t].plans.city, gain = P.slice(0, allocate(P, r.budget).n).reduce((s, b) => s + b[3], 0);
    assert.ok(near(gain, r.page, 1), `${t} $${r.budget / 1e6}M: the plan gains ${gain}, routed-plans.json says ${r.page}; route the plans again`);
    assert.equal(r.routed.length, 8, "eight sets of departure times");
  }
  // an alarm for later changes, set after these results were known; not a passing mark
  for (const t of ["w", "h"]) for (const x of routedGap(R, t)) assert.ok(Math.abs(x) <= 10, `${t}: the page is ${x}% off the plans routed whole`);
  assert.throws(() => build([], { run: "another", rule: R.rule }, { run: R.run, rule: R.rule, areas: [] }), /route the plans again/, "runs of another build are refused");
  const slugs = JSON.parse(fs.readFileSync(path.join(ROOT, "site/data/muni-area-planner/index.json"), "utf8")).areas.map((a) => a.slug);
  // "most are within a quarter, and a few are off by half or more"
  for (const r of R.w) { const x = Object.values(r.areas).filter((v) => v[1] > 0).map((v) => Math.abs(v[0] / v[1] - 1)); assert.ok(x.filter((y) => y <= 0.25).length > x.length / 2 && x.filter((y) => y >= 0.5).length < x.length / 4, `$${r.budget / 1e6}M: most neighborhoods within a quarter, a few off by half`); }
  // the trips the $22 million plan speeds up
  const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, `site/data/muni-area-planner/${f}.json`), "utf8"));
  assert.deepEqual(spedUp(slugs.map(read).map((D) => ({ D, M: leverMaps(D) })), allocate(B.trips.w.plans.city, B.sped.budget).buses, B.lines), B.sped.v); assert.ok(B.sped.v[1] < 2, "small shifts");
  for (const t of ["w", "h"]) for (const r of R[t]) {
    assert.ok(Object.keys(r.areas).every((a) => slugs.includes(a)), "every neighborhood routed is on the page");
    for (const [k, want] of [[0, r.page], [1, r.routed.reduce((a, x) => a + x, 0) / 8]]) assert.ok(near(Object.values(r.areas).reduce((a, v) => a + v[k], 0), want, 0.3), "the neighborhoods add up to the city");
  }
  // where many trips use BART, the line runs had BART and Caltrain: the library names their timetables, and nobody else's does
  assert.equal(R.rail.length, 13);
  for (const s of slugs) assert.equal(/"bart\.zip"/.test(JSON.stringify(JSON.parse(fs.readFileSync(path.join(ROOT, `out/muni-area-scenarios/library/${s}.json`), "utf8")).params.inputs_read)), R.rail.includes(s), `${s}: BART in the line runs`);
  const about = (await import("../src/pages/transportation-muni-area-planner-about.mjs")).render();
  assert.ok(!/probably too high/i.test(about + (await import("../src/pages/transportation-muni-area-planner.mjs")).render()), "the interim warning is gone");
  assert.equal((about.match(/id="full-check"[\s\S]*?<\/table>/)[0].match(/<tr>/g) || []).length, 1 + R.w.length + R.h.length, "every plan checked in full is in the table");
  // the section opens with the answer, then what a gain is, then the tables, and only then the method
  const off = (L) => L.map((r) => Math.round(100 * (r.page / (r.routed.reduce((x, y) => x + y, 0) / r.routed.length) - 1))), W0 = off(R.w); assert.ok(Math.min(...W0) < 0 && Math.max(...W0) > 0 && Math.max(...W0) <= 5, `the city's gains against the check: ${W0}`);
  const at = [`Citywide, our gains came out ${-Math.min(...W0)}% lower to ${Math.max(...W0)}% higher than a fuller check for commuters, and 6% lower to 7% higher for students.`, "The gain adds up many small shifts. At $22 million citywide, +319 comes from about 32,200 commuters whose trip gets faster at all, by about 1.4 minutes on average.", 'id="full-check"', 'id="own-check"', 'id="three-check"', "The full check.</strong>", "Near BART.</strong>", "Different starts.</strong>", "Several lines on one trip.</strong>"].map((s) => { assert.ok(about.includes(s), s); return about.indexOf(s); });
  assert.deepEqual(at, at.slice().sort((a, b) => a - b), "in that order");
  // what the check didn't cover, and the one neighborhood mostly counted on the starts that chose its lines
  for (const s of ["Any line edit in Advanced.", "New routes, trains and cable cars.", "One neighborhood's plan under $5 million or over $22 million, except Excelsior's.", "The city's plan under $22 million.</li>", "In Bayview Hunters Point only the 15, 19, 23 and 24 have a second set. Its other 10 lines were chosen and counted on the same four starts", "In 13 neighborhoods where trips lean on BART most", "In the other 28 we use Muni alone, and their commuter gains, added up, still came out within 4% of the full check.", "Trains and cable cars are routed only at two and three times.", "They were also routed without BART, so near BART they may count too many people.", "A district's plan at budgets that aren't in", "It leaves out other kinds of trips, which would add to the gain.", "Advanced edits any bus line we have a price for, citywide or in the neighborhood or district you pick"]) assert.ok(about.includes(s), s);
  assert.ok(!/Changes to different lines add up|gain is a floor|for that neighborhood only|<th>Routed Whole|redoing|may also be too high/.test(about), "the lines it replaces are gone");
  // Bayview's lines on two sets of starts are the ones the page names
  const two = JSON.parse(fs.readFileSync(path.join(ROOT, "out/muni-area-scenarios/library/bayview-hunters-point.json"), "utf8")).lines;
  assert.deepEqual(Object.values(two).filter((l) => l.two_sets).map((l) => l.name).sort(), ["15", "19", "23", "24"]);
  // Bayview, Visitacion Valley and Portola at $10 and $22 million, beside the full check and its range
  const three = about.match(/id="three-check"[\s\S]*?<\/table>/)[0];
  assert.equal((three.match(/<tr>/g) || []).length, 7);
  for (const s of ["bayview-hunters-point", "visitacion-valley", "portola"]) for (const r of R.own.slice(1)) { const v = r.areas[s].map(Math.round), f = (x) => (x > 0 ? "+" : "") + x; assert.ok(three.includes(`<td>+${v[0]}</td><td>+${v[1]}</td><td style="white-space: nowrap">${f(v[2])} to ${f(v[3])}</td>`), `${s} at $${r.budget / 1e6}M`); }
  // students show only when their check counts: 95% of today's school trips within a minute of the map's
  assert.ok(studentsChecked(R) && /Students<\/th>/.test(about)); assert.ok(!studentsChecked({ students: [1000, 949] }) && studentsChecked({ students: [1000, 950] }));
  // the plans made for one neighborhood: still the plans the page shows, all of them, and the table's figures
  for (const r of R.own) {
    const mine = B.hoods.map((h, i) => [h.slug, i, B.trips.w.plans.hood[h.slug] || []]).filter((x) => allocate(x[2], r.budget).n);
    assert.deepEqual(Object.keys(r.areas).sort(), mine.map((x) => x[0]).sort(), "every neighborhood whose plan buys a bus was checked");
    for (const [slug, i, P] of mine) { const g = P.slice(0, allocate(P, r.budget).n).reduce((s, b) => s + b[5].filter((x) => x[0] === i).reduce((t, x) => t + x[1], 0), 0); assert.ok(near(g, r.areas[slug][0], 0.6), `${slug} at $${r.budget / 1e6}M: the plan gains ${g}, the file says ${r.areas[slug][0]}; route the plans again`); }
  }
  const own = ownCheck(R);
  assert.deepEqual(own.map((r) => [r.middle, r.half, r.quarter, r.of]), [[9, 3, 22, 29], [7, 1, 30, 34], [5, 0, 37, 37]]);
  for (const r of own) assert.ok(about.includes(`<td>${r.middle}%</td><td>${r.half} of ${r.of}</td>`));
  // the plans made for one district: all 11 at $50 million and District 10's at $22 million, still the plans the page buys, and
  // the page's own counts beside the check's
  assert.deepEqual(Object.keys(R.district.w).map(Number).sort((a, b) => a - b), B.districts.map((d) => +d.id));
  assert.deepEqual(R.district.w["10"].map((c) => c.budget), [22e6, 50e6]);
  for (const t of ["w", "h"]) for (const [d, L] of Object.entries(R.district[t])) for (const c of L) {
    const i = B.districts.findIndex((x) => x.id === d), P = B.trips[t].plans.district[d], a = allocate(P, c.budget), v = budgetRows(B.trips[t].today, P, a.n).district[i];
    assert.deepEqual(Object.entries(c.buses).sort(), Object.entries(a.buses).sort(), `District ${d}: route its plan again`);
    assert.ok(near(v[4], c.faster[0], 1.5) && near(v[0] - B.trips[t].today.district[i][0], c.page, 0.6) && c.routed.length === 8, `${t} District ${d}: ${v[4]} faster on the page, ${c.faster[0]} in the file`);
    assert.ok(about.includes(`<td>${c.faster[0].toLocaleString("en-US")}</td><td>${c.faster[1].toLocaleString("en-US")}</td>`), `District ${d} is in the table`);
  }
  assert.ok(about.includes("We checked all 11 at $50 million a year for commuters. In 9 of them the count of faster trips came out within 8% of the full check. The two disagree most in District 2, where it counted 4,807 and this page counts 4,103, and in District 5, where it counted 4,148 and this page counts 4,889."));
  { // one count of faster trips everywhere: ours, whatever a check says; the checks only widen its range
    const pgStops = (await import("../src/pages/transportation-muni-area-planner.mjs")).STOPS;
    const all = checksOf(R, B), T = B.trips.w.today, P = B.trips.w.plans;
    const row = (by, id) => (by === "hood" ? B.hoods.findIndex((h) => h.slug === id) : B.districts.findIndex((x) => x.id === id));
    const at = (checks, plan, by, id, m, edited) => fasterCount(countSeries(T, plan, by, id == null ? -1 : row(by, id), checks), allocate(plan, m).n, edited), kind = countKind;
    // a count of people: whoever saves at least a minute counts once, and nobody in part
    assert.deepEqual([-3, 0, 0.5, 0.99, 1 - 1e-9, 1, 1.5, 9].map(faster), [0, 0, 0, 0, 1, 1, 1, 1]);
    // the limits were set before these results were seen: don't tune them to what an area shows
    assert.deepEqual([STEADY, UNKNOWN, LOW], [1.25, 5, 0.05]);
    const X = R.many.excelsior, four = (v) => v.slice(2);
    assert.ok(four(X.w22).length === 16 && four(X.own22).length === 16);
    const E = at(all.hood.excelsior, P.hood.excelsior, "hood", "excelsior", 22e6), Ec = at(all.area.w.hood.excelsior, P.city, "hood", "excelsior", 22e6);
    // a plan routed at 64 starts shows that count, alone; without it, the range the few-start counts give, which holds it
    for (const [c, want] of [[E, X.own22[1]], [Ec, X.w22[1]], [at(all.hood.excelsior, P.hood.excelsior, "hood", "excelsior", 10e6), X.own10[1]]]) assert.ok(c.many && kind(c) === "one" && c.people === want && c.lo === want && c.hi === want, `Excelsior: ${JSON.stringify(c)}, with ${want} over 64 starts`);
    const bare = (L) => L.map(({ many, ...c }) => c), few = at(bare(all.hood.excelsior), P.hood.excelsior, "hood", "excelsior", 22e6), city = at(all.city.w, P.city, "hood", null, 22e6), W = R.manyWhole;
    assert.ok(kind(few) === "range" && few.lo <= X.own22[1] && few.hi >= X.own22[1] && !few.many, `Excelsior's own plan on a few starts: ${few.lo} to ${few.hi}`);
    assert.ok(!at(all.hood.excelsior, P.hood.excelsior, "hood", "excelsior", 21e6).many && !at(all.city.w, P.city, "hood", null, 23e6).many, "only for the very plan that was routed");
    assert.ok(city.many && city.people === W.city.w22[1] && W.starts === 64 && near(W.city.w22[0], R.w[0].faster[0], 1), `the city: ${city.people}`);
    assert.ok(B.hoods.every((h) => { const w = R.many[h.slug].w22, x = at(all.area.w.hood[h.slug], P.city, "hood", h.slug, 22e6); return w ? w.length === 18 && x.people === w[1] : !R.w[0].areas[h.slug] && x.people === 0; }) && near(B.hoods.reduce((a, h) => a + (R.many[h.slug].w22 || [0, 0])[1], 0), W.city.w22[1], 21), "every neighborhood's count under the city's plan, which add up to the city's");
    assert.ok(near(Object.values(W.district).reduce((a, d) => a + d.w22[1], 0), W.city.w22[1], 6) && B.districts.every((d) => at(all.area.w.district[d.id], P.city, "district", d.id, 22e6).people === W.district[d.id].w22[1]), "and every district's");
    // the city's total is the 64-start count at each tested budget. In between it goes from one to the next as our own four-start count does, and past
    // either end it keeps the nearest one's ratio. Students' counts aren't scaled
    const MARK = R.w.map((x) => x.budget / 1e6), ours = (m) => at(bare(all.city.w), P.city, "hood", null, m).people, now = (m) => at(all.city.w, P.city, "hood", null, m).people;
    assert.ok([22, 50, 100, 300].every((m) => MARK.includes(m)) && MARK.every((m) => W.city["w" + m]), `every budget we tested for commuters ran at 64 starts: ${MARK}`);
    for (const m of MARK) { const c = at(all.city.w, P.city, "hood", null, m * 1e6); assert.ok(c.many && kind(c) === "one" && c.people === W.city["w" + m][1] && near(W.city["w" + m][0], R.w.find((x) => x.budget === m * 1e6).faster[0], 1), `$${m}M: ${JSON.stringify(c)}`); }
    for (const m of [10, 26, 35, 45, 55, 65, 90, 150, 250, 600]) { const a = MARK.filter((x) => x <= m).at(-1), b = MARK.find((x) => x >= m), o = (x) => ours(x * 1e6), v = (x) => now(x * 1e6), c = at(all.city.w, P.city, "hood", null, m * 1e6);
      const want = !a || !b ? o(m) * v(a || b) / o(a || b) : v(a) + (v(b) - v(a)) * (o(m) - o(a)) / (o(b) - o(a)); assert.ok(near(c.people, want, 1e-6) && c.scaled && !c.many && !c.between && kind(c) === "one", `the city at $${m}M: ${JSON.stringify(c)}, not ${want}`); }
    assert.ok(!fasterCount(countSeries(B.trips.h.today, B.trips.h.plans.city, "hood", -1, all.city.h), 20, null).scaled, "students' counts aren't scaled");
    { const e = at(all.city.w, P.city, "hood", null, 36e6, [ours(36e6) + 1000, 1]), c = at(all.city.w, P.city, "hood", null, 36e6); assert.ok(near(e.people - c.people, 1000 * now(36e6) / ours(36e6), 1000), `a line edit is scaled with the city's count: ${c.people} to ${e.people}`); }
    // between two tested budgets an area's range is the one's 64-start count to the other's, under the city's plan and, for Excelsior, its own. At a tested
    // one it's that count, and past the last the low end is never over the last one's count
    const spans = (L, plan, id, M, marks) => { for (const m of new Set(pgStops)) { const x = allocate(plan, m * 1e6).n, k = marks.map((y) => [y, allocate(plan, y * 1e6).n]), hit = k.find((y) => y[1] === x), a = k.filter((y) => y[1] < x).at(-1), b = k.find((y) => y[1] > x), c = fasterCount(L, x, null);
      if (!x) continue;
      if (hit) assert.ok(c.many && c.lo === M(hit[0]) && c.hi === c.lo && c.people === c.lo, `${id} at $${m}M, tested: ${JSON.stringify(c)}`);
      else if (a && b) assert.ok(c.between && c.lo === Math.min(M(a[0]), M(b[0])) && c.hi === Math.max(M(a[0]), M(b[0])) && c.people >= c.lo - 1e-9 && c.people <= c.hi + 1e-9, `${id} at $${m}M, between two: ${JSON.stringify(c)}`);
      else if (a) assert.ok(/own plan/.test(id) ? c.past && c.lo <= M(a[0]) + 1e-9 : kind(c) === "one" && c.scaled, `${id} at $${m}M, past the last: ${JSON.stringify(c)}`); } };
    for (const h of B.hoods) spans(countSeries(T, P.city, "hood", row("hood", h.slug), all.area.w.hood[h.slug]), P.city, h.slug, (m) => ((R.many[h.slug] || {})["w" + m] || [0, 0])[1], MARK);
    for (const d of B.districts) spans(countSeries(T, P.city, "district", row("district", d.id), all.area.w.district[d.id]), P.city, "District " + d.id, (m) => W.district[d.id]["w" + m][1], MARK);
    { const M = R.many.excelsior, own = Object.keys(M).filter((x) => /^own/.test(x)).map((x) => +x.slice(3)).filter((m) => m >= 10).sort((a, b) => a - b); assert.ok(own.length >= 2);
      spans(countSeries(T, P.hood.excelsior, "hood", row("hood", "excelsior"), all.hood.excelsior), P.hood.excelsior, "excelsior's own plan", (m) => M["own" + m][1], own); const c = at(all.hood.excelsior, P.hood.excelsior, "hood", "excelsior", 24e6); assert.ok(c.lo <= M.own22[1], `at $24M its low end is ${c.lo}`); }
    // so under the city's plan an area's figure falls only where the 64-start counts themselves do, and the About page names those that show
    { const V = [...B.hoods.map((h, i) => ["hood", h.name, R.many[h.slug] || {}, T.hood[i][2] >= 300]), ...B.districts.map((d) => ["district", "District " + d.id, W.district[d.id], true])], down = [], M = (x, m) => (x["w" + m] || [0, 0])[1];
      for (const [, name, x, seen] of V) for (let k = 1; k < MARK.length; k++) if (seen && twoFigures(M(x, MARK[k])) < twoFigures(M(x, MARK[k - 1])) && M(x, MARK[k - 1]) >= SMALL) down.push(`${name} ${M(x, MARK[k - 1])} ${M(x, MARK[k])}`);
      assert.deepEqual((await import("../src/pages/transportation-muni-area-planner-about.mjs")).FALLS.map((f) => `${f.name} ${f.was} ${f.now}`), down, "the About page names every area whose figure falls");
      // each home counts in one neighborhood and one district, so at a tested budget both add up to the city's
      for (const m of MARK) for (const by of ["hood", "district"]) { const sum = V.filter((x) => x[0] === by).reduce((a, x) => a + M(x[2], m), 0); assert.ok(Math.abs(sum / W.city["w" + m][1] - 1) < 0.005, `$${m}M: ${by}s add up to ${sum}, the city is ${W.city["w" + m][1]}`); } }
    // the city's headline never falls as the budget rises, at any stop of the slider, for either trip
    for (const t of ["w", "h"]) { const S = [...new Set(pgStops)], L = countSeries(B.trips[t].today, B.trips[t].plans.city, "hood", -1, all.city[t]), falls = []; let was = null;
      for (const m of S) { const c = fasterCount(L, allocate(B.trips[t].plans.city, m * 1e6).n, null); const k = kind(c), words = countWords(c, k), shown = k === "unknown" ? [0, 0] : (k === "range" ? [c.lo, c.hi] : [c.people, c.people]).map(twoFigures); if (was && shown.some((x, i) => x < was.shown[k === "one" ? 0 : i])) falls.push(`$${was.m}M to $${m}M: ${was.words} to ${words}`); was = { m, words, shown }; }
      assert.ok(S.length > 100 && !falls.length, `${t}: the headline falls at ${falls.join("; ")}`); }
    // two sets of starts that are the same runs agree without showing anything: every such plan that no check covers is called rough
    let rough = 0;
    for (const h of B.hoods) for (const m of [50e6, 100e6, 300e6]) { if (allocate(P.hood[h.slug], m).n === allocate(P.hood[h.slug], 22e6).n || h.slug === "excelsior") continue;   // it buys no more than the plan we tested
      rough++; const c = at(all.hood[h.slug], P.hood[h.slug], "hood", h.slug, m), tested = !!checkRange(all.hood[h.slug], P.hood[h.slug], m, 0); assert.equal(roughLine(false, tested, kind(c)), "We haven't tested this budget.", `${h.slug} at $${m / 1e6}M`); }
    assert.ok(rough > 110, `${rough} plans no check covers`);
    // nobody is counted twice: no count or end of a range is over the people there, in any area, under either plan, for either trip, at any purchase
    // past the first. Carrying one budget's ratio past the last test once took Presidio Heights to 3,145 of 2,790
    { let views = 0; const over = []; for (const t of ["w", "h"]) { const TT = B.trips[t].today, PP = B.trips[t].plans, V = [["the city", PP.city, "hood", -1, all.city[t]]];
        for (const by of ["hood", "district"]) (by === "hood" ? B.hoods : B.districts).forEach((h, i) => { const id = h.slug || h.id; V.push([`${id}, city plan`, PP.city, by, i, all.area[t][by][id]], [`${id}, own plan`, PP[by][id] || [], by, i, by === "district" ? all.district[t][id] : t === "w" ? all.hood[id] : null]); });
        for (const [name, plan, by, i, ck] of V) { const of = i < 0 ? TT.hood.reduce((a, r) => a + r[2], 0) : TT[by][i][2], L = countSeries(TT, plan, by, i, ck); views++;
          for (let n = 0; n <= plan.length; n++) { const c = fasterCount(L, n, null); assert.equal(c.of, of); if (Math.max(c.people, c.lo, c.hi) > of + 0.5) { over.push(`${t} ${name} at purchase ${n} of ${plan.length}: ${JSON.stringify(c)}`); break; } } } }
      assert.ok(views > 200 && !over.length, over.join("; ")); }
    // the opening budget's sentence comes from the data, and goes where no line has most of the people
    const O = B.opening, pgO = await import("../src/pages/transportation-muni-area-planner.mjs");
    assert.ok(O.budget === pgO.OPEN * 1e6 && pgO.LED === "Most gain from the 23, and many don't ride it today." && O.top[0][1] > O.cut[1][1] / 2, `${pgO.LED} ${JSON.stringify(O)}`);
    assert.deepEqual([topLine({ cut: [[1, 100]], top: [["8", 50]] }, 9), topLine({ cut: [[1, 100]], top: [["8", 51]] }, 900)], ["", "Most gain from the 8."]);
    assert.ok(near(O.cut[1][1], R.w[0].faster[0], 1) && O.cut.every((c, i) => !i || c[1] <= O.cut[i - 1][1]));
    for (const [c, want, words] of [[{ people: 640, lo: 600, hi: 700 }, "one", "About 640"], [{ people: 1100, lo: 1070, hi: 2650 }, "range", "1,100 to 2,700"], [{ people: 300, lo: 200, hi: 1001 }, "unknown", "We don't know"], [{ people: 300, lo: 200, hi: 1000 }, "range", "200 to 1,000"], [{ people: 4, lo: 0, hi: 9 }, "one", "Almost no change"], [{ people: 1000, lo: 1000, hi: 1250 }, "one", "About 1,000"], [{ people: 1000, lo: 1000, hi: 1251 }, "range", "1,000 to 1,300"], [{ people: 12, lo: 12, hi: 22 }, "one", "12"], [{ people: 2, lo: 2, hi: 13 }, "unknown", "We don't know"],
      // a wide range that's all under 5% of the people there says it's very few, so it shows
      [{ people: 60, lo: 0, hi: 120, of: 23000 }, "range", "0 to 120"], [{ people: 60, lo: 0, hi: 120, of: 2400 }, "unknown", "We don't know"], [{ people: 60, lo: 0, hi: 120, of: 2401 }, "range", "0 to 120"]]) { assert.equal(kind(c), want); assert.equal(countWords(c, want), words); }
    assert.deepEqual([areaShare({ people: 1100, lo: 700, hi: 2700 }, "range", 11183), areaShare({ people: 640, lo: 600, hi: 700 }, "one", 11183), areaShare({ people: 0, lo: 0, hi: 0 }, "one", 500)], ["6%*", "6%", ""], "one figure on the map, the low end of a range and marked so");
    assert.deepEqual([[2, 9, 11183], [0, 120, 23000], [0, 450, 10000]].map(([lo, hi, of]) => areaShare({ people: hi, lo, hi }, "range", of)), ["<1%", "<1%", "<5%"]);
    assert.equal(lowOf({ people: 1100, lo: 700, hi: 2700 }, "range"), 700); assert.equal(lowOf({ people: 640, lo: 600, hi: 700 }, "one"), 640);
    // a label goes only where the whole of it is inside its area: the point given, else the nearest place with room, else nowhere
    // a line's number goes on it, apart from its first and clear of what's there; with no clear spot, its first goes beside it
    { const line = [[0, 0], [400, 0]], taken = [[100, 0, 30, 10]], a = badgeSpot([line], 20, 19, taken, [], 110), b = badgeSpot([line], 20, 19, taken, [a], 110), short = [[0, 0], [60, 0]], over = [[30, 0, 58, 4]];
      assert.deepEqual([a, taken.length], [[300, 0], 3]); assert.ok(b[0] !== 100 && Math.abs(b[0] - 300) >= 110 && Math.abs(b[0] - 100) >= 25, `${b}`);
      assert.deepEqual(badgeSpot([short], 20, 19, over.slice(), [], 110), [-10, 0]);
      assert.equal(badgeSpot([short], 20, 19, over, [[500, 0]], 110), null); }
    { const box = [[0, 0], [40, 0], [40, 20], [0, 20], [0, 0]], ell = [[0, 0], [10, 0], [10, 60], [60, 60], [60, 90], [0, 90], [0, 0]];
      assert.deepEqual(labelSpot([box], [20, 10], 30, 12), [20, 10]); assert.equal(labelSpot([box], [20, 10], 41, 12), null); assert.equal(labelSpot([box], [20, 10], 30, 21), null);
      const s = labelSpot([ell], [5, 30], 30, 12); assert.ok(s && s[0] >= 15 && s[0] <= 45 && s[1] >= 66 && s[1] <= 84, `in the wide part of an L: ${s}`);
      assert.ok(labelEms("37%*") > labelEms("37%") && labelEms("Don't know") > 5); }
    // at a checked budget the figure is the page's own count, and the range takes in the check's three counts and our second set's
    for (const t of ["w", "h"]) for (const [by, ck, plan] of [["hood", t === "w" ? all.hood : {}, (id) => B.trips[t].plans.hood[id]], ["district", all.district[t], (id) => B.trips[t].plans.district[id]], ["hood", all.area[t].hood, () => B.trips[t].plans.city], ["district", all.area[t].district, () => B.trips[t].plans.city]])
      for (const [id, L] of Object.entries(ck)) for (const c of L || []) {
        const p = plan(id), n = allocate(p, c.budget).n, x = fasterCount(countSeries(B.trips[t].today, p, by, row(by, id), bare(L)), n, null), ours = budgetRows(B.trips[t].today, p, n)[by][row(by, id)][4];
        if (!n) continue;
        assert.ok(near(c.fast[0], ours, 2 + 0.01 * ours) && x.people >= ours - 1e-9 && x.people <= ours * 1.05 + 20, `${t} ${id} at $${c.budget / 1e6}M: the page shows ${x.people}, counts ${ours}, the file has ${c.fast[0]}`);
        for (const v of [c.fast[1], ...c.sets]) assert.ok(x.lo <= v + 2 && x.hi >= Math.min(v, B.trips[t].today[by][row(by, id)][2]) - 2, `${id} at $${c.budget / 1e6}M: ${x.lo} to ${x.hi} holds the check's ${v}`);
      }
    // a line edit moves the lowest and the highest with the count; nothing bought is a plain nothing
    { const own = X.own22[0], e = at(all.hood.excelsior, P.hood.excelsior, "hood", "excelsior", 22e6, [own + 500, 2 * (own + 500)]); assert.ok(near(e.people, E.people + 500, 60) && near(e.hi - e.lo, E.hi - E.lo, 1) && near(e.minutes / e.people, 2, 1e-9)); }
    assert.deepEqual(at(all.district.w["2"], P.district["2"], "district", "2", 0), { people: 0, minutes: 0, lo: 0, hi: 0, of: T.district[1][2] }, "nothing bought");
    // in every view, for both trips, more money never shows fewer faster trips, and no budget shows more than three times the
    // service on every line would bring (best, counted from the trip files), nor more than there are people
    const best = { w: { hood: {}, district: {}, city: 0 }, h: { hood: {}, district: {}, city: 0 } };
    for (const s of slugs) { const D = read(s), M = leverMaps(D), was = scenario(D, M, { lines: {} }), then = scenario(D, M, { lines: Object.fromEntries(D.lines.map((l) => [l.id, { k: 3, p: 0 }])) });
      D.pairs.forEach((p, k) => { const x = p[1] * faster(was[k] - then[k]), b = best[p[0]], d = D.odist[p[6]]; b.city += x; b.hood[s] = (b.hood[s] || 0) + x; b.district[d] = (b.district[d] || 0) + x; }); }
    for (const t of ["w", "h"]) for (const [by, ids] of [["city", [null]], ["district", B.districts.map((d) => d.id)], ["hood", B.hoods.map((h) => h.slug)]]) ids.forEach((id, i) => {
      const today = B.trips[t].today, L = countSeries(today, planFor(B, t, by === "city" ? "hood" : by, id) || [], by === "city" ? "hood" : by, by === "city" ? -1 : i, ((L) => L && bare(L))(by === "city" ? all.city[t] : by === "district" ? all.district[t][id] : t === "w" ? all.hood[id] : null)).at;   // the few-start counts: one over many starts stands by itself, and can be lower
      const people = by === "city" ? today.hood.reduce((a, r) => a + r[2], 0) : today[by][i][2], top = by === "city" ? best[t].city : best[t][by][id] || 0;
      L.forEach((x, n) => { assert.ok(!n || x.people >= L[n - 1].people && x.hi >= L[n - 1].hi - 1e-9, `${t} ${id || "city"}: purchase ${n} takes the count from ${n && L[n - 1].people} to ${x.people}`); assert.ok(x.people <= Math.min(people, top) * 1.0001 + 1.5, `${t} ${id || "city"}: ${x.people} faster at purchase ${n}, with ${top} at three times the service`); assert.ok(x.lo <= x.people && x.hi >= x.people && x.hi <= people + 1e-6 && x.minutes >= x.people - 1, `${t} ${id || "city"}: ${JSON.stringify(x)}`); });
    });
    // the big number, both sides of the button and every area on the map come out of one function, and no check's count is ever shown
    const js = (await import("../src/pages/transportation-muni-area-planner.mjs")).render().split("(function () {\n  // the neighborhoods' trip files").pop();
    assert.deepEqual([/countSeries\(/g, /fasterCount\(/g, /countOf\(/g].map((x) => (js.match(x) || []).length), [1, 1, 4], "one way to count: countOf(), called for the number, the map and the button");
    assert.ok(!/now\[4\]|r\[4\]|\.fast\[/.test(js), "nothing on the page shows a count from anywhere else");
    const words = about.replace(/<[^>]+>/g, ""), f = (x) => Math.round(x).toLocaleString("en-US");
    for (const s of ["people who could get a Muni trip at least a minute faster with the whole plan running", `gives ${f(X.own22[1])} people a faster trip over all 64, but four starts at a time gave ${f(Math.min(...four(X.own22)))} to ${f(Math.max(...four(X.own22)))}.`, "The planner shows one number, our own count, where the highest is no more than 1.25 times the lowest, or they're within 10 people. It says \"We don't know\" when the highest is over 5 times the lowest, and shows the lowest to the highest in between. It also shows them when even the highest is under 5% of the people there, since that already says it's very few. All of those limits are our choice. On the map, * marks the low end of a range.", "Counts from a few starting minutes lean high.", "For the city's plan at $22 million, one set of four starts counts 29% more people than 64 starts do, and eight count 7% more.", "Budgets in between are scaled.", "The scaling is our estimate.", "An area's count can't be scaled that closely, so between two tested budgets it shows the range from one count to the other.", ...[22, 50, 100, 300].map((m) => `$${m}${f(R.manyWhole.city["w" + m][1])}`), `Counting from 0.9 minutes gives ${Math.round(100 * (B.opening.cut[0][1] / B.opening.cut[1][1] - 1))}% more, and from 1.1 gives ${Math.round(100 * (1 - B.opening.cut[3][1] / B.opening.cut[1][1]))}% fewer.`, "It's a weighted minute.", "The 8BX's $0.35 million is probably low.", "59% of the commuters get their biggest saving from the 23 and 14% from the 67", "An area with fewer than 300 commuters, or 20 students, gets no figure. The 300 is our choice.", "so the areas' counts add up to far more than the city's"]) assert.ok(words.includes(s), s);
    // it opens with a short version in the planner's own figures, before any method, and no total counted on four starts is beside them
    const short = about.slice(about.indexOf(">The Short Version") + 1, about.search(/<h2[^>]*>What It Counts/)).replace(/<[^>]+>/g, " "); assert.ok(short.split(/\s+/).length < 230 && short.includes(`about ${twoFigures(R.manyWhole.city.w22[1]).toLocaleString("en-US")} of San Francisco's 250,000 commuters`) && !/four starts|R5|LODES|block group/.test(short), short);
    for (const m of MARK) assert.ok(!words.includes(f(R.manyWhole.city["w" + m][0])), `$${m}M: the four-start total is on the About page`);
    assert.ok(!/1,877|the planner shows the check's count|half a person|a whole one/.test(about + js), "no counting people in part");
    assert.equal(checksOf({ ...R, wait: "timed" }, B).district.w["2"], null, "a check on another wait rule doesn't count"); }
  { // the slider's top is where every line with a price is at three times today's buses, as the about page says
    const { MAX } = await import("../src/pages/transportation-muni-area-planner.mjs"), P = B.trips.w.plans.city, end = allocate(P, 1e12);
    for (const [l, x] of Object.entries(B.lines)) assert.equal(end.buses[l], Math.floor(2 * x.peak), `the ${l} ends short of three times its ${x.peak} buses`);
    assert.equal(MAX, Math.ceil(end.spent / B.step) * B.step); assert.ok(about.includes(`The money runs out at $${Math.round(end.spent / 1e6).toLocaleString("en-US")} million a year, when every line we priced is at three times today's buses. That's the slider's top.`)); }
  { // the second set's counts are kept only where they've drifted, to keep the page light, and what's read back stays within 8 people
    const { drift } = await import("../scripts/muni-budget-build.mjs"), P = Array.from({ length: 60 }, (_, n) => ["8", 1, 1, 0, 0, [[0, 0.1, 0, 5, 9, 5 + ((n * 7) % 11) - 4], [3, 4, 4 + ((n * 5) % 7) - 3]], []]), full = structuredClone(P), kept = drift(structuredClone(P));
    const total = (Q, n, j) => Q.slice(0, n).flatMap((b) => b[5]).filter((r) => r[0] === j).reduce((a, r) => a + (r.length < 4 ? r[2] ?? r[1] : r[5] ?? r[3]), 0);
    for (let n = 1; n <= 60; n++) for (const j of [0, 3]) assert.ok(Math.abs(total(full, n, j) - total(kept, n, j)) <= 8.5, `purchase ${n}: ${total(full, n, j)} and ${total(kept, n, j)}`);
    assert.ok(JSON.stringify(kept).length < JSON.stringify(full).length); }
  { // the floor: no figure for an area under 300 commuters or 20 students, which falls between McLaren Park and Treasure Island
    const { FEW } = await import("../src/pages/transportation-muni-area-planner.mjs"), low = (t) => B.hoods.filter((h, i) => B.trips[t].today.hood[i][2] < FEW[t]).map((h) => h.slug).sort(), T = B.trips.w.today.hood;
    assert.deepEqual(FEW, { w: 300, h: 20 }); assert.deepEqual(low("w"), ["golden-gate-park", "lincoln-park", "mclaren-park"]); assert.deepEqual(low("h"), ["golden-gate-park", "lincoln-park"]);
    assert.ok(Math.min(...T.map((r) => r[2]).filter((x) => x >= FEW.w)) > 500, "no area sits near the floor");
    const M = read("mclaren-park"); assert.equal(new Set(M.pairs.filter((p) => p[0] === "w").map((p) => p[6])).size, 2, "McLaren Park's commuters are routed from two points"); }
  { const own = districtPlansOf(B, slugs.map((slug) => ({ slug, D: read(slug) }))).own; assert.deepEqual(Object.keys(own["bayview-hunters-point"]), ["w22d10", "w50d10", "h50d10"]); }
  // a gain above every run of the check is named when there is one, and the uncovered list comes before the method
  const above = ["w", "h"].flatMap((t) => R[t].filter((r) => Math.round(r.page) > Math.round(Math.max(...r.routed)))); assert.equal(/sits? just above the highest check/.test(about), above.length > 0);
  assert.ok(about.indexOf('id="not-checked"') > 0 && about.indexOf('id="not-checked"') < about.indexOf("The full check.</strong>") && about.indexOf('id="not-checked"') < about.indexOf('id="own-check"'));

  // ---- the gain, in one form everywhere ----
  const { CHECKS } = await import("../src/pages/transportation-muni-area-planner.mjs");
  const look = (slug, m, edited = false) => {
    const P = slug ? B.trips.w.plans.hood[slug] || [] : B.trips.w.plans.city, i = B.hoods.findIndex((h) => h.slug === slug), a = allocate(P, m * 1e6);
    const gain = P.slice(0, a.n).reduce((s, b) => s + (slug ? b[5].filter((x) => x[0] === i).reduce((t, x) => t + x[1], 0) : b[3]), 0), r = checkRange(slug ? CHECKS.hood[slug] : CHECKS.city.w, P, m * 1e6, gain);
    return { ...gainView(gain, r, a.n > 0 || edited, edited), gain, r, n: a.n };
  };
  // a budget's worth of checking never makes a figure look surer: a range at every budget up to the last one checked,
  // $22 million included, and "not checked" past it and with any line edit
  assert.equal(look("excelsior", 10).big, "+8 to +38"); assert.equal(look("excelsior", 10).kind, "checked");
  assert.match(look("excelsior", 20).big, /^\+\d+ to \+\d+$/); assert.equal(look("excelsior", 20).kind, "between");
  assert.match(look("excelsior", 22).big, /^\+\d+ to \+\d+$/); assert.equal(look("excelsior", 22).kind, "checked");
  assert.equal(look("excelsior", 30).kind, "between"); assert.equal(look("portola", 30).kind, "unchecked");
  assert.match(look("excelsior", 10, true).big, /^about \+\d+$/);
  assert.equal(look(null, 22).big, "+290 to +340"); assert.equal(look(null, 22).range, "+285 to +339"); assert.equal(look(null, 50).kind, "checked"); assert.equal(look(null, 400).kind, "between");
  assert.equal(look("excelsior", 0).big, "No change yet"); assert.equal(look("lincoln-park", 5).big, "No change yet");
  for (const slug of [null, ...slugs]) for (let m = 1; m <= (slug ? 24 : 320); m += slug ? 1 : 7) {
    const v = look(slug, m), P = slug ? B.trips.w.plans.hood[slug] || [] : B.trips.w.plans.city, at = checkedAt(slug ? CHECKS.hood[slug] : CHECKS.city.w, P), n = (x) => allocate(P, x * 1e6).n; if (!v.n) continue;
    // a range needs a real check on both sides, or one of the very same buses; $0 is a true zero and not a check
    const same = at.some((x) => n(x) === v.n), both = at.some((x) => n(x) < v.n) && at.some((x) => n(x) > v.n);
    assert.equal(v.kind, same ? "checked" : both ? "between" : "unchecked", `${slug || "city"} at $${m}M, checked at ${at}`);
    if (v.kind === "unchecked") { assert.match(v.big, Math.abs(Math.round(v.gain)) < 10 ? /^Almost no change$/ : /^about [+−]?[\d,]+$/); continue; }
    assert.ok(v.r.lo <= Math.round(v.gain) && v.r.hi >= Math.round(v.gain), `${slug || "city"} at $${m}M: a range that holds its own gain`);
    // a range below zero is said in words, with its figures kept for the (i), and 0 to 0 is never a bare 0
    const tiny = Math.abs(v.r.lo) < 10 && Math.abs(v.r.hi) < 10; assert.equal(v.tiny, tiny); assert.equal(v.big === "Almost no change", tiny, `${slug} at $${m}M: under 10 people either way`);
    assert.equal(v.big === "Too uncertain to tell", v.r.lo < 0 && !tiny, `${slug} at $${m}M`); assert.equal(v.unsure, v.r.lo < 0 && !tiny); if (v.unsure) assert.ok(v.r.hi > 0, `${slug} at $${m}M: some checks show a gain and some a loss`); if (v.r.lo < 0) assert.match(v.range, /^−\d/);
    assert.notEqual(v.big, "0");
  }
  assert.equal(look(null, 10).big, "about +160"); assert.equal(look("excelsior", 2).kind, "unchecked"); assert.equal(look("excelsior", 7).kind, "between");
  assert.equal(look("lincoln-park", 22).big, "Almost no change"); assert.ok(look("lincoln-park", 22).tiny); assert.deepEqual(checkedAt(CHECKS.hood["lincoln-park"], B.trips.w.plans.hood["lincoln-park"]), [22]);
  assert.deepEqual(checkedAt(CHECKS.hood.excelsior, B.trips.w.plans.hood.excelsior), [5, 10, 22, 50, 100, 300]); assert.deepEqual(checkedAt(CHECKS.city.w, B.trips.w.plans.city), R.w.map((r) => r.budget / 1e6));
  // a budget added later has its number only where that has room, and every one it had before keeps its own
  { const { STOPS, CHECKS } = await import("../src/pages/transportation-muni-area-planner.mjs"), at = (m) => stopOf(STOPS, m) / (STOPS.length - 1); for (const [ck, P, old] of [[CHECKS.city.w, B.trips.w.plans.city, [22, 50, 100, 300]], [CHECKS.hood.excelsior, B.trips.w.plans.hood.excelsior, [5, 10, 22]]]) {
    const M = markRow(ck, P, STOPS), on = M.filter((x) => x[1]).map((x) => x[0]); assert.deepEqual(M.map((x) => x[0]), checkedAt(ck, P)); assert.ok(old.every((m) => on.includes(m)) && M.every(([m, x]) => old.includes(m) || x === on.every((y) => y === m || Math.abs(at(y) - at(m)) >= 0.105)), JSON.stringify(M)); } }
  // a range stretched to take in our own estimate says what the checks ran to
  assert.deepEqual([22, 50, 100, 300].map((m) => look(null, m).ran), ["", "", "", ""]); { const P = B.trips.h.plans.city, a = allocate(P, 300e6), g = P.slice(0, a.n).reduce((s, b) => s + b[3], 0), v = gainView(g, checkRange(CHECKS.city.h, P, 300e6, g), true, false); assert.equal(v.ran, "+241 to +250"); assert.equal(v.range, "+233 to +250"); }
  assert.equal(look("oceanview-merced-ingleside", 10).big, "Too uncertain to tell"); assert.equal(look("oceanview-merced-ingleside", 10).range, "−1 to +50");
  assert.equal(look("portola", 10).big, "+1 to +18"); assert.ok(about.includes('+1 to +18</td>'), "Portola reads the same on both pages");
  for (const [slug, L] of Object.entries(CHECKS.hood)) for (const c of L) if (look(slug, c.budget / 1e6).n) { const v = look(slug, c.budget / 1e6); assert.ok(v.kind === "checked" && v.r.lo <= Math.round(c.v[2]) && v.r.hi >= Math.round(c.v[3]), `${slug} at a checked budget has the check's range`); }
  // the range goes by what the money buys: a budget halfway to the next that still buys the checked buses keeps their range
  for (const slug of slugs) for (let m = 5; m <= 22; m++) { const v = look(slug, m), P = B.trips.w.plans.hood[slug] || [], x = [5, 10, 22].find((y) => v.n && allocate(P, y * 1e6).n === v.n); if (x) assert.equal(v.big, look(slug, x).big, `${slug} at $${m}M buys what $${x}M does`); }
}
// the slider: $0 to $50 million over about half of it, each checked budget and the end on it, and every stop found again
{
  const S = sliderStops(1478, [5, 10, 22, 50, 100, 300]), at50 = S.indexOf(50) / (S.length - 1);
  assert.ok(at50 > 0.45 && at50 < 0.55, `$50 million is ${Math.round(100 * at50)}% along`);
  for (const m of [0.5, 5.5, 11, 49]) assert.ok(S.includes(m)); assert.equal(S[0], 0); assert.equal(S[S.length - 1], 1478); assert.deepEqual(S, S.slice().sort((a, b) => a - b));
  for (const m of [5, 10, 22, 50, 100, 300]) assert.equal(S.filter((x) => x === m).length, 7, `$${m} million holds the slider`);
  for (const m of S) assert.equal(S[stopOf(S, m)], m); assert.equal(stopOf(S, 22), S.indexOf(22) + 3);
}
// the budget's buses and the reader's edits add up once: buses, cost and what has no price
{
  const P = { 8: { peak: 20, cost: 1e6 }, 9: { peak: 10, cost: 2e6 } }, a = { spent: 5e6, n: 2, buses: { 8: 5 } }, e = (x) => ({ b: 0, k: 1, p: 0, scope: "area", stops: false, ...x });
  assert.deepEqual(purchases(a, {}, P), { rows: [{ name: "8", b: 5, k: 1, p: 0, stops: false, edited: false }], buses: 5, cost: 5e6, unpriced: false });
  const more = purchases(a, { 9: e({ b: 2 }), 8: e({ b: 3 }) }, P); assert.equal(more.buses, 5); assert.equal(more.cost, 7e6); assert.equal(more.unpriced, false);
  const fast = purchases(a, { 8: e({ b: 5, p: 20 }) }, P); assert.equal(fast.buses, 5); assert.equal(fast.cost, 5e6); assert.equal(fast.unpriced, true);
  const rail = purchases(a, { N: e({ k: 2 }) }, P); assert.equal(rail.rows[0].k, 2); assert.equal(rail.unpriced, true);
  assert.deepEqual(purchases(a, { 8: e({ b: 0 }) }, P).rows, []); assert.equal(purchases(a, { 8: e({ b: 0 }) }, P).cost, 0);
}
// several lines on one trip: the biggest saving in full and half of the rest; one line, or a trip made longer, as it is
assert.equal(together([-4, 0, -2, -6]), -9); assert.equal(together([-4, 0]), -4); assert.equal(together([]), 0); assert.equal(together([3]), 3);

// ---- a toy area: two commutes from one home, one school trip ------------------------------------------------------
const D = {
  adj: 2, rule: { slope: 1.735, centres: { w: 1.5, h: 2 }, bikeStart: 0.41 }, levels: { freq: [2, 3], speed: [30] },
  pairs: [["w", 10, 20, 32, 30, 0.5, 0, 0, 9], ["w", 4, 10, null, 70, 0, 0, [40, 15], 30], ["h", 6, 10, 24, 22, 0.2, 0, 0, 9], ["w", 3, 10, null, 12, 0, 0, 0, 9]],
  levers: { "9:f2": [0, 26, 2, 19], "9:f3": [0, 24, 2, 18], "9:sa30": [0, 27], "NEW:new": [1, 12] },
  lines: [{ id: "9", name: "9", weekday: 10000, stops: 50, stopsIn: 10, carWeight: 0.8 }],
  elasticity: { freq: [0.3, 0.5, 1], ivt: [0.4, 0.5, 0.6], diversion: [0.1, 0.3, 0.5] },
  origins: [[0, 0]], odist: ["1"],
};
const M = leverMaps(D);
const none = scenario(D, M, { lines: {} });
assert.deepEqual(none, [32, 72, 24, 60]);   // over the hour today: R5's 70 plus the area's gap, 2, and never under 60
const f2 = scenario(D, M, { lines: { 9: { k: 2, p: 0, scope: "area", stops: false } } });
assert.deepEqual(f2, [28, 72, 21, 60]);                     // today's minutes plus R5's change: 32 + (26 - 30), 24 + (19 - 22)
const f15 = scenario(D, M, { lines: { 9: { k: 1.5, p: 0, scope: "area", stops: false } } });
assert.ok(Math.abs(f15[0] - (32 - 4 * (1 / 3) / 0.5)) < 1e-9); // a third of the headway removed: two thirds of f2's change
assert.deepEqual(scenario(D, M, { lines: { 9: { k: 3, p: 0, scope: "area", stops: false } } }), [26, 72, 20, 60]);
const both = scenario(D, M, { lines: { 9: { k: 2, p: 15, scope: "area", stops: false } } });
assert.ok(Math.abs(both[0] - (32 - 4 - 1.5)) < 1e-9);       // levers add; half of sa30's 3 minutes
{ // a trip a change takes past the 90 minutes we route counts as one of 90, whatever it takes today
  const X = leverMaps({ levers: { "9:st": [0, null, 1, null] } });
  assert.equal(delta(X, "9:st", 0, 30), 60); assert.equal(delta(X, "9:st", 1, 90), 0); assert.equal(delta(X, "9:st", 2, 30), 0);
}
assert.equal(scenario(D, M, { lines: {}, newRoute: true })[1], 14);   // over the hour today: the lever's 12 plus the area's gap, 2
{ // more buses save no more than the wait in a trip today; faster riding saves on top of that
  const L = { ...D, pairs: D.pairs.map((p) => [...p.slice(0, 8), 2]) };
  assert.equal(scenario(L, M, { lines: { 9: { k: 3, p: 0, scope: "area" } } })[0], 30);
  assert.equal(scenario(L, M, { lines: { 9: { k: 3, p: 30, scope: "area" } } })[0], 27);
}
assert.deepEqual(lineParts("9", { k: 1, p: 30, scope: "line", stops: true }, D.levels), [[["9:sl30", 1]], [["9:st", 1]]]);
{ // four routed levels: a level gives its own run, one in between the share of the wait removed between its two neighbors
  const L = { freq: [1.25, 1.5, 2, 3], speed: [30] }, at = (k) => lineParts("9", { k, p: 0 }, L)[0];
  for (const k of L.freq) assert.equal(at(k).filter(([id]) => id === `9:f${k}`).reduce((s, [, w]) => s + w, 0), 1, `${k} times is its own run`);
  const [[a, u], [b, v]] = at(1.75);
  assert.ok(a === "9:f1.5" && b === "9:f2" && Math.abs(v - (1 - 1 / 1.75 - 1 / 3) / (1 / 2 - 1 / 3)) < 1e-12 && Math.abs(u + v - 1) < 1e-12);
  assert.ok(at(1.1).length === 1 && at(1.1)[0][0] === "9:f1.25" && Math.abs(at(1.1)[0][1] - (1 - 1 / 1.1) / 0.2) < 1e-12);
  assert.deepEqual(lineParts("T", { k: 1.5, p: 0 }, { ...L, own: { T: [2, 3] } }), lineParts("T", { k: 1.5, p: 0 }, { ...L, freq: [2, 3] }), "a rail line keeps its own two levels");
  assert.deepEqual(at(4), at(3), "past the top level, the top level");
}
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

// a trip over the hour today counts none of its Muni, as on the map, and a change adds only what it's worth over the
// trip's real time today, so the gain grows smoothly through the hour instead of arriving all at once at 60 minutes
{
  const at = (r5, m, k = 2) => {   // a trip of r5 minutes today that twice the buses take to m, both by R5
    const L = { ...D, levers: { "9:f2": [0, m], "9:f3": [0, m] }, pairs: [["w", 1, 10, null, r5, 0, 0, [40, 15], 40]] }, M = leverMaps(L);
    const n = (S) => tallyFree(L, scenario(L, M, S)).yes;
    return n({ lines: { 9: { k, p: 0, scope: "area" } } }) - n({ lines: {} });
  };
  const g = (m) => freeShare(m, [40, 15], 10, 1.5, S15);
  near9(at(70, 56), g(58) - g(72), "72 minutes to 58"); near9(at(60, 56), g(58) - g(62), "62 minutes to 58");
  assert.ok(at(60, 56) < 0.15 * (g(58) - g(null)), "62 to 58 minutes is a small gain, not a whole new trip");
  assert.ok(at(60, 57.9) - at(60, 58.1) < 0.002, "no jump at 60 minutes");
  assert.ok(at(70, 56, 1.5) > 0.5 * at(70, 56), "half the buses do part of it");
  assert.equal(at(70, null), 0); assert.equal(at(70, 75), 0);   // still over the hour, or slower: nothing gained or lost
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
    const [theirs, onMap, tol] = mc[k][m];
    // riders who show up at any minute wait longer than ones who time their bus, so that rule's count is never above the map's
    assert.ok(near(onMap, theirs, tol) && (A.wait === "timed" ? near(mine, theirs, tol) : mine <= theirs + tol) && tol <= 1 + 0.002 * (k === "high" ? H.all : T0.w.all), `${a.area}, ${k}, ${m}: planner ${mine}, map ${theirs}, within ${tol}`);
  }
  // a trip the map has no Muni for within the hour carries its real time today, and no figure leans on a blank
  A.pairs.forEach((p, k) => assert.ok(p[4] != null && (p[3] != null || mins[k] >= 60), `${a.area}: trip ${k} has ${p[3]} and ${p[4]} minutes`));
  const F = tallyFree(A, mins);
  assert.ok(near(F.yes, a.free[0], 0.5) && near(F.all, a.free[1], 0.5), `${a.area} free to choose ${F.yes} vs ${a.free}`);
  assert.equal(A.odist.length, A.origins.length, `${a.area}: a district for every home`);
}

// ---- one wait rule, today and after ----------------------------------------------------------------------------------
// Bryan, 2026-12-29, on "+17 buses on the 15" and 206 people in District 10: "This doesn't make sense?" Today's minutes had riders
// time their bus and wait 2 minutes, while a change saved them half of a long gap, so some trips came out with less than no wait.
{
  const rule = JSON.parse(fs.readFileSync(path.join(ROOT, "tools/muni/area-scenarios/planner-settings.json"), "utf8")).wait;
  const said = rule === "gap" ? "gap " + /^GAP_COST = ([\d.]+)/m.exec(fs.readFileSync(path.join(ROOT, "lib/first_wait.py"), "utf8"))[1] : rule;   // the one constant, never a value of its own here
  assert.ok(["gap", "show-up", "timed"].includes(rule)); assert.equal(index.wait, said); assert.equal(B.wait, said, "the budget was built on the same rule");
  let trips = 0, capped = 0;
  for (const a of index.areas) {
    const A = areas[a.slug], X = leverMaps(A), now = scenario(A, X, { lines: {} });
    assert.equal(A.wait, said, `${a.area}: the same rule`); assert.equal(A.cols[8], "wait");
    // the most buses the planner can add, on every line at once and on each line alone: the wait left is never under zero
    const each = [A.lines, ...A.lines.map((l) => [l])].map((ls) => ({ lines: Object.fromEntries(ls.map((l) => [l.id, { k: 3, p: 0 }])) }));
    each.forEach((S, j) => { const then = scenario(A, X, S); A.pairs.forEach((p, k) => {
      const left = p[8] - (now[k] - then[k]);
      if (!(p[8] >= 0 && left >= -1e-9)) assert.fail(`${a.area}, trip ${k}: ${p[8]} minutes of wait today, ${left} left`);
      if (!j) { trips++; if (left < 1e-9 && p[8] > 0) capped++; }
    }); });
  }
  assert.ok(capped < 0.1 * trips, `the limit is for the odd trip, not most: ${capped} of ${trips}`);
  console.log(`one wait rule (${rule}): no wait under zero in ${trips} trips, ${capped} held at their whole wait with three times the buses everywhere`);
  // District 10 riders whose bus comes less often than every 12 minutes keep the wait the change is measured from
  if (rule !== "timed") { const c = index.checks["Bayview Hunters Point"].map.commute.any; assert.ok(index.areas.find((a) => a.slug === "bayview-hunters-point").free[0] < c[0] - 50, "Bayview's count today counts long gaps, so it's under the map's"); }
}

// ---- the headline: people whose Muni trip would be a minute or more faster, each counted once -----------------------------
// Bryan, 2026-12-06: the planner "should show people with more convenient trip out of total people". Counted here person by person from
// the area files with the whole plan running, against the row the page prints.
{
  const X = Object.fromEntries(Object.entries(areas).map(([s, A]) => [s, leverMaps(A)])), rows = (by) => (by === "district" ? B.districts.map((d) => d.id) : B.hoods.map((h) => h.slug));
  let twice = 0;
  for (const [t, by, id, m] of [["w", "hood", null, 22], ["w", "hood", null, 300], ["h", "hood", null, 50], ["w", "district", "10", 50], ["w", "district", "4", 22], ["h", "district", "10", 50], ["w", "hood", "bayview-hunters-point", 22], ["w", "hood", "excelsior", 10], ["h", "hood", "mission", 22]]) {
    const P = planFor(B, t, by, id), a = allocate(P, m * 1e6), i = id == null ? -1 : rows(by).indexOf(id), got = viewRow(budgetRows(B.trips[t].today, P, a.n), by, i);
    let people = 0, minutes = 0, all = 0, byLine = 0;
    for (const [slug, A] of Object.entries(areas)) {
      if (by === "hood" && id != null && slug !== id) continue;
      const run = (names) => scenario(A, X[slug], { lines: Object.fromEntries(A.lines.filter((l) => names.includes(l.name)).map((l) => [l.id, { k: busK(a.buses[l.name], B.lines[l.name].peak), p: 0 }])) });
      const now = run([]), then = run(Object.keys(a.buses)), alone = m === 50 && t === "w" ? Object.keys(a.buses).map((x) => run([x])) : [];
      A.pairs.forEach((p, k) => {
        if (p[0] !== t || by === "district" && A.odist[p[6]] !== id) return;
        all += p[1]; const f = faster(now[k] - then[k]); people += p[1] * f; minutes += p[1] * f * (now[k] - then[k]);
        for (const x of alone) if (now[k] - x[k] >= 1 - 1e-6) byLine += p[1];
      });
    }
    if (byLine) { assert.notEqual(byLine, people, "adding the lines up would give another count, some people twice"); twice++; }
    assert.ok(near(got[4], people, 0.5 + 0.005 * a.n) && near(got[2], all, 0.5) && people > 0 && people < all, `${t} ${id || "city"} at $${m}M: the page has ${got[4]} of ${got[2]}, person by person ${people} of ${all}`);
    assert.ok(near(got[5] / got[4], minutes / people, 0.02), `${t} ${id || "city"} at $${m}M: ${got[5] / got[4]} minutes on average, person by person ${minutes / people}`);
  }
  assert.ok(twice, "one view compared with its lines added up");
  // the map: with an area's own plan funded, every other area's faster trips are what that plan does for its people, counted
  // person by person, though the file keeps one rounded figure for each; and citywide the areas add up to the headline
  let others = 0;
  for (const [t, by, id, m] of [["w", "hood", "japantown", 50], ["w", "district", "10", 50], ["w", "hood", "bayview-hunters-point", 300], ["h", "hood", "mission", 50], ["h", "district", "10", 50]]) {
    const P = planFor(B, t, by, id), a = allocate(P, m * 1e6), F = budgetRows(B.trips[t].today, P, a.n), want = rows(by).map(() => 0);
    for (const [slug, A] of Object.entries(areas)) {
      const now = scenario(A, X[slug], { lines: {} }), then = scenario(A, X[slug], editScenario(A, null, a.buses, B.lines, slug));
      A.pairs.forEach((p, k) => { if (p[0] === t) want[rows(by).indexOf(by === "district" ? A.odist[p[6]] : slug)] += p[1] * faster(now[k] - then[k]); });
    }
    rows(by).forEach((x, i) => { assert.ok(near(F[by][i][4], want[i], 0.6 + 0.005 * a.n), `${t}, ${id}'s plan at $${m}M: ${x} has ${F[by][i][4]} faster trips, person by person ${want[i]}`); if (x !== id && want[i] >= 1) others++; });
  }
  assert.ok(others > 30, `the plans help people in other areas too, ${others} times`);
  for (const t of ["w", "h"]) for (const m of [0, 22, 50, 300, 1478]) {
    const P = B.trips[t].plans.city, F = budgetRows(B.trips[t].today, P, allocate(P, m * 1e6).n), head = viewRow(F, "hood", -1);
    for (const by of ["hood", "district"]) { const S = F[by].map((x) => x[4] / x[2] * x[2] || 0).reduce((x, y) => x + y, 0); assert.ok(near(S, head[4], 0.5 + 0.005 * P.length), `${t} at $${m}M: the ${by} shares times their people come to ${S}, the headline ${head[4]}`); for (const x of F[by]) assert.ok(x[4] >= -0.05 && x[4] <= x[2] + 0.05, `a share from 0% to 100%: ${x}`); }
  }
  assert.deepEqual([0, 0.4, 7, 99, 104, 432, 999, 1049, 9182, 32250].map(aboutCount), ["Almost no change", "Almost no change", "Almost no change", "99", "About 100", "About 430", "About 1,000", "About 1,000", "About 9,200", "About 32,000"]);
  assert.deepEqual([-36.4, -4.4, 0, -0.2, 21665, 999999].map(twoFigures), [-36, -4, 0, 0, 22000, 1000000]);
  // what stands beside a line's added buses
  assert.equal(lineNote({ weekday: 2700 }, 8), "8 now, 2,700 weekday rides"); assert.equal(lineNote({ weekday: null }, null), ""); assert.equal(lineNote({ weekday: 4300, rush: true }, 12), "rush hours, 12 now, 4,300 weekday rides");
  // an area's label: nothing where nobody gains, "<1%" where a few do
  assert.deepEqual([shareLabel(0, 0), shareLabel(0.0001, 0.4), shareLabel(0.0004, 3), shareLabel(0.0051, 40), shareLabel(0.171, 1900)], ["", "", "<1%", "1%", "17%"]);
  // one line for anything no full check stands behind, whoever it's about
  assert.deepEqual([roughLine(true, true, "one"), roughLine(false, false, "range"), roughLine(false, true, "range"), roughLine(false, true, "one")], ["We haven't tested this mix.", "We haven't tested this budget.", "Depends on when the buses start.", ""]);
  assert.deepEqual([[3690, 4012], [1799, 1801], [3, 8]].map(([lo, hi]) => roughLine(false, true, "one", true, { people: hi, lo, hi })), ["Our tests counted 3,700 to 4,000.", "", ""]);
  assert.deepEqual([roughLine(false, false, "one", true, { people: 9, lo: 1, hi: 900 }), roughLine(false, true, "range", true, { people: 90, lo: 50, hi: 90 })], ["We haven't tested this budget.", "Depends on when the buses start."]);
  // the button for the other plan names the area and always says something about its count
  assert.deepEqual([["Bayview Hunters Point", true, { people: 2210 }, "one", false], ["Bayview Hunters Point", false, { people: 3790 }, "one", false], ["Mission", true, { people: 4 }, "one", false], ["Mission", true, { people: 900, lo: 2, hi: 900 }, "unknown", false], ["McLaren Park", true, { people: 3 }, "one", true]].map((x) => otherWords(...x)),
    ["Bayview Hunters Point, if spread citywide: 2,200", "Bayview Hunters Point, if spent here: 3,800", "Mission, if spread citywide: under 10", "Mission, if spread citywide: don't know", "McLaren Park, if spread citywide: too few people to say"]);
  // why an area's own plan shows fewer faster trips than the city's, and nothing where it doesn't
  const PICKED = "Buses are picked for trips that compete with driving, not for the most faster trips.";
  assert.deepEqual([whyFewer([45, 10.2], [394, 6.4], false), whyFewer([616, 8.1], [760, 14.8], true), whyFewer([183, 4.9], [278, 5.8], false), whyFewer([3800, 80], [2200, 40], false), whyFewer([101, 1], [101.4, 5], false)], [PICKED, "", "This area's own plan did better at the start times we picked it on.", "", ""]);
  // a plan that leaves more than a tenth of the budget says what it spends; one that spends nothing says so in the list
  const two = [["8", 1, 1.8e6], ["23", 3, 3.4e6]];
  assert.deepEqual([1, 1.9, 2, 2.1, 5, 5.2, 6].map((m) => leftOver(null, two, m)), ["", "", "", "This plan spends $1.8 million. The next step costs more than what's left.", "This plan spends $1.8 million. The next step costs more than what's left.", "", "The city can use about $5.2 million. The rest isn't spent."]);
}

const sum = (rows, k) => rows.reduce((s, r) => s + r[k], 0);
// ---- what the count of faster trips is made of: who saves half a minute, one or two, and from which line -----------
{
  const all = B.hoods.map((h) => { const D = JSON.parse(fs.readFileSync(path.join(dir, `${h.slug}.json`), "utf8")); return { D, M: leverMaps(D) }; }), P = B.trips.w.plans, a = allocate(P.city, B.made.budget), M = B.made, one = sum(budgetRows(B.trips.w.today, P.city, a.n).hood, 4);
  assert.deepEqual({ budget: M.budget, ...fasterMakeup(all, a.buses, B.lines) }, M, "the data's own count again");
  assert.deepEqual({ budget: B.opening.budget, ...fasterMakeup(all, allocate(P.city, B.opening.budget).buses, B.lines, [0.9, 1, 1.05, 1.1]) }, B.opening, "and at the opening budget");
  assert.ok(near(sum(M.top, 1), one, M.top.length + 2), "the same people as the headline, each with one biggest line");
  assert.ok(M.cut[0][1] > one && near(M.cut[1][1], one, 2) && one > M.cut[2][1], `the headline's ${one} is the plain count of who saves a minute, ${M.cut[1][1]}`);
  const { render: aboutPage } = await import("../src/pages/transportation-muni-area-planner-about.mjs"), { LINE_FACTS } = await import("../src/pages/transportation-muni-area-planner.mjs");
  const text = aboutPage().replace(/<[^>]+>/g, ""), f = (x) => Math.round(x).toLocaleString("en-US"), top = M.top[0], own = (Q) => budgetRows(B.trips.w.today, Q, allocate(Q, M.budget).n).district[B.districts.findIndex((x) => x.id === "10")][4];
  const rare = M.top.filter(([l]) => LINE_FACTS.find((x) => x.name === l).gap >= 15), rides = LINE_FACTS.find((x) => x.name === top[0]).weekday;
  assert.ok(rare.every(([l]) => LINE_FACTS.find((x) => x.name === l).gap < 21), "every 15 to 20 minutes");
  for (const s of [`We count commuters who save at least a minute. Counting from half a minute would give ${Math.round(100 * (M.cut[0][1] - one) / one)}% more, and from two minutes ${Math.round(100 * (one - M.cut[2][1]) / one)}% fewer.`,
    `the ${top[0]} goes from ${B.lines[top[0]].peak} buses to ${B.lines[top[0]].peak + a.buses[top[0]]}, and ${Math.round(100 * top[1] / one)}% of the commuters get their biggest saving from it. It carries only ${f(rides)} rides a weekday, so ${top[1] > rides ? "most" : "many"} of them don't ride it today.`,
    `District 10's residents are ${Math.round(100 * own(P.city) / one)}% of the people with a faster trip. A plan that spends the same money for them alone reaches ${(own(P.district["10"]) / own(P.city)).toFixed(1)} times as many of them.`,
    "We count one trip to work, leaving between 8 and 9 AM, and no return trip.", "someone who works from home three days a week counts the same as someone who goes in every day", "People who commute into San Francisco aren't counted.",
    "Most commuters don't ride it today, so it isn't how many would switch.", "The plan picks for people newly free to choose a safe alternative, while the first figure and the map count faster trips.", "so every bus is picked for them",
    ...(B.wait === "show-up" ? [`People may check the schedule. We assume they reach the stop at any minute. ${Math.round(100 * sum(rare, 1) / one)}% of the commuters get their biggest saving on a line that comes every 15 to 20 minutes today. Anyone who times those buses would save less than we count.`] : [])]) assert.ok(text.includes(s), s);
  if (B.wait !== "show-up") assert.doesNotMatch(text, /People may check the schedule/);
  if (/^gap /.test(B.wait)) { for (const x of ["The value of a shorter gap is borrowed.", `Each minute between buses counts as ${B.wait.slice(4)} minutes of riding`, "borrowed from European studies"]) assert.ok(text.includes(x), x); assert.doesNotMatch(text, /riders time a bus|at any minute/); }
  // the lines that run at rush hours alone, and no all-day line
  assert.deepEqual(LINE_FACTS.filter((l) => l.rush).map((l) => l.name), ["8AX", "8BX"]);
  // the 12's long and short runs leave their first stops a minute apart, and its buses pass a rider 8 to 10 minutes apart
  const h12 = all.flatMap((A) => A.D.lines).filter((l) => l.name === "12").map((l) => l.headway);
  assert.ok(h12.length && h12.every((h) => h[0] === 10 && h[1] === 8), `the 12 comes every 8 to 10 minutes: ${JSON.stringify(h12[0])}`);
  for (const l of all.flatMap((A) => A.D.lines)) for (const h of Object.values(l.headway || {})) assert.ok(h >= 3, `the ${l.name} every ${h} minutes`);
  // an area's own plan has the whole row for its area, and the other areas' faster trips alone, so the page stays light
  for (const T of [B.trips.w, B.trips.h]) for (const [k, c, ids] of [["hood", 5, B.hoods.map((h) => h.slug)], ["district", 6, B.districts.map((d) => d.id)]]) for (const id of ids) for (const b of T.plans[k][id]) for (const r of b[c]) { assert.ok((ids[r[0]] === id ? [5, 6] : [2, 3]).includes(r.length)); if (r.length < 4) for (const x of r.slice(1)) assert.ok(near(x * 10, Math.round(x * 10), 1e-9) && (T === B.trips.h || Number.isInteger(x)), `a rounded count: ${r}`); }
}

// ---- a budget bigger than a plan can use: said for every area, trip and budget where it's so, and nowhere else -----------
{
  const { STOPS, MAX } = await import("../src/pages/transportation-muni-area-planner.mjs");
  let said = 0, views = 0, part = 0;
  for (const t of ["w", "h"]) for (const [name, P] of [[null, B.trips[t].plans.city], ...B.hoods.map((h) => [h.name, B.trips[t].plans.hood[h.slug]]), ...B.districts.map((d) => [`District ${d.id}`, B.trips[t].plans.district[d.id]])]) for (const m of new Set([...STOPS, MAX / 1e6])) {
    const end = P.reduce((a, b) => a + b[2], 0) / 1e6, got = leftOver(name, P, m), a = allocate(P, m * 1e6); views++;
    const use = +end.toPrecision(2);
    if (m <= end && a.spent > 0 && a.spent < (1 - UNSPENT) * m * 1e6 - 1e-3) { part++; assert.equal(got, `This plan spends $${+(a.spent / 1e6).toFixed(1)} million. The next step costs more than what's left.`); assert.ok(a.spent + P[a.n][2] > m * 1e6, "the next step doesn't fit"); continue; }
    if (m <= end || P.length && use >= m) { assert.equal(got, "", `${t} ${name} at $${m}M can use it, or all but what rounding hides`); if (m > end) assert.ok(m - end <= 0.051 * end, `${t} ${name}: $${m - end}M left and not said`); continue; }
    said++; assert.equal(a.n, P.length, "it buys the whole plan, and the rest has nothing to buy");
    if (!P.length) { assert.equal(got, "None of it is spent."); continue; }
    const x = /^(.*) can use about \$([\d.]+) (m|b)illion\. The rest isn't spent\.$/.exec(got); assert.ok(x, `${t} ${name} at $${m}M: "${got}"`);
    const used = +x[2] * (x[3] === "b" ? 1000 : 1); assert.equal(x[1], name ?? "The city"); assert.ok(near(used, end, 0.051 * end) && used < m && x[2].replace(/^0\.|\./, "").length <= 3 && near(a.spent / 1e6, end, 1e-6), `${t} ${name}: ${used} of ${m}`);
  }
  assert.ok(part > 50 && said > 200 && views > said, `${said} of ${views} views`);
  assert.equal(leftOver("Japantown", B.trips.w.plans.hood.japantown, 1000), `Japantown can use about $${+(B.trips.w.plans.hood.japantown.reduce((a, b) => a + b[2], 0) / 1e6).toPrecision(2)} million. The rest isn't spent.`);
  assert.equal(leftOver(null, B.trips.w.plans.city, MAX / 1e6), "", "nothing is left at the slider's end");
  assert.equal(buyLine(91, 168000), "Buying them could add up to $15M a year"); assert.equal(buyLine(1, 168000), "Buying it could add up to $0.2M a year");
  // past the largest budget we tested, what we haven't checked; the money that counts is what's spent
  const J = B.trips.w.plans.hood.seacliff, C0 = B.trips.w.plans.city, said519 = "Muni ran 519 buses at its busiest hour in 2025. We haven't checked whether it has the buses or operators for this.";
  assert.equal(fleetNote(C0, 300, 299e6, 300, 519), ""); assert.equal(fleetNote(C0, 301, 299e6, 300, 519), said519); assert.equal(fleetNote(J, 1400, 218e6, 300, 519), "", "Seacliff's plan never spends that much");
  assert.equal(fleetNote(J, 22, 310e6, 300, 519), said519, "line edits that cost that much count"); assert.equal(fleetNote(C0, 0, 0, 0, 519), "");
  // line edits past the budget say by how much, and one within it says nothing
  assert.deepEqual([[34e6, 22], [22.04e6, 22], [22.3e6, 22], [21e6, 22], [1.622e9, 22]].map(([c, m]) => overBudget(c, m)), ["$12 million over your budget", "", "$0.3 million over your budget", "", "$1,600 million over your budget"]);
  assert.equal(costLine(49.7e6, 45, 169000), "$49.7M a year to run, up to $57.3M with buying them"); assert.equal(costLine(1e6, 1, 169000), "$1.0M a year to run, up to $1.2M with buying it");
  // the about page opens with what the planner does and leaves out, before any table, and its tab has the tool's name
  const { render: ab } = await import("../src/pages/transportation-muni-area-planner-about.mjs"), html = ab(), order = [">The Short Version", ">What It Counts", "What the Count Leaves Open", ">What It Can't Tell You", 'id="routed-whole"', ...(B.wait === "show-up" ? ['id="full-check"'] : []), ">How the Money Is Spent", 'id="car-trips"'].map((s) => { const i = html.indexOf(s); assert.ok(i > 0, s); return i; });
  assert.deepEqual(order, order.slice().sort((x, y) => x - y)); assert.match(html, /<title>About Faster Muni Trips by Budget/);
  assert.match(html, /would replace about [\d,]+ car trips a weekday, and it could be anywhere from [\d,]+ to [\d,]+\. That can't be set beside/);
}

// ---- the budget plans -----------------------------------------------------------------------------------------------
const CITY = B.trips.w.plans.city;
const total = CITY.reduce((s, b) => s + b[2], 0);
const allPlans = [];
for (const t of ["w", "h"]) {
  const P = B.trips[t].plans;
  allPlans.push([`${t} citywide`, P.city, null]);
  B.hoods.forEach((h, i) => allPlans.push([`${t} ${h.slug}`, P.hood[h.slug], ["hood", i]]));
  B.districts.forEach((d, i) => allPlans.push([`${t} District ${d.id}`, P.district[d.id], ["district", i]]));
}
const freeNone = [];   // but for the last purchases of an area's plan and the students' citywide one, past the last that frees a twentieth of a person, which go on while any helps on the choosing set
for (const [name, plan, own] of allPlans) {
  assert.ok(Array.isArray(plan), `${name}: a plan`);
  const tail = own || name === "h citywide" ? plan.findLastIndex((b) => b[3] >= 0.05) : Infinity;
  for (const [n, b] of plan.entries()) {
    // whole buses, at the line's price
    assert.ok(Number.isInteger(b[1]) && b[1] >= 1, `${name}: a purchase of ${b[1]} buses on the ${b[0]}`);
    assert.ok(near(b[2], b[1] * B.lines[b[0]].cost, 1), `${name}: the ${b[0]}'s ${b[1]} buses cost ${b[2]}`);
    // every purchase was chosen because it frees someone on one set of starts; its gain is counted on the other set, where a small one can come out at nothing, but never at a loss
    assert.ok(b[3] >= 0, `${name}: the ${b[0]}'s ${b[1]} buses lose ${-b[3]} people`); if (!(b[3] > 0) && n < tail) freeNone.push(name);
    // the plan's own gain is what its area's row says (an area plan counts only its own residents)
    const rows = own ? (own[0] === "hood" ? b[5] : b[6]).filter((r) => r[0] === own[1]) : b[5];
    assert.ok(near(sum(rows, 1), b[3], 0.05 + 0.005 * (own ? 1 : b[5].length)), `${name}: the ${b[0]}'s gain ${b[3]} is its area's ${sum(rows, 1)}`);
    if (!own) assert.ok(near(sum(b[6], 1), b[3], 0.05), `${name}: the ${b[0]}'s gain splits by district too`);
  }
}
assert.ok(freeNone.length <= allPlans.reduce((n, [, P]) => n + P.length, 0) / 1000, `${freeNone.length} purchases free no one: ${freeNone}`);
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
{ // the about page's trips still over an hour after the change: counted here trip by trip, from the area files
  const at22 = allocate(CITY, B.overHour.budget);
  let over = 0, all = 0;
  for (const a of index.areas) {
    const A = JSON.parse(fs.readFileSync(path.join(dir, `${a.slug}.json`), "utf8")), X = leverMaps(A), c = A.rule.centres.w;
    const parts = A.lines.filter((l) => at22.buses[l.name]).flatMap((l) => lineParts(l.id, { k: busK(at22.buses[l.name], B.lines[l.name].peak), p: 0 }, A.levels).flat());
    A.pairs.forEach((p, k) => {
      if (p[0] !== "w") return;
      const start = p[3] ?? Math.max(60, p[4] + A.adj), f = (m) => freeShare(m, p[7], p[2], c, A.rule.slope);
      const byLine = {};
      for (const [lever, w] of parts) if (X[lever]?.has(k)) { const l = lever.split(":")[0]; byLine[l] = (byLine[l] ?? 0) + w * ((X[lever].get(k) ?? 90) - p[4]); }
      // the biggest saving in full and half of each other line's
      // and never more than the wait in the trip today
      const m = start + Math.max(-p[8], Object.values(byLine).filter((d) => d).sort((x, y) => x - y).reduce((s, d, i) => s + (i ? d / 2 : d), 0));
      const g = p[1] * (p[3] == null ? Math.max(0, f(Math.max(0, m)) - f(start)) : f(Math.max(0, m)) - f(start));
      all += g;
      if (p[3] == null && m >= 60) over += g;
    });
  }
  assert.ok(near(over, B.overHour.people[0], 0.01) && near(all, B.overHour.people[1], 0.01), `${over} of ${all}, the file ${B.overHour.people}`);
  assert.ok(near(all, CITY.slice(0, at22.n).reduce((s, b) => s + b[3], 0), 0.5), "of everyone the plan counts");
  const about = String((await import("../src/pages/transportation-muni-area-planner-about.mjs")).render());
  assert.ok(about.includes(`That's ${Math.round(over)} of the ${Math.round(all)} commuters at $${B.overHour.budget / 1e6} million.`), "the about page says so");
  console.log(`still over an hour at $${B.overHour.budget / 1e6}M: ${over.toFixed(2)} of ${all.toFixed(2)} commuters`);
}
// $0 is today: nothing bought, every area at its own count, commutes and high school both
const zero = allocate(CITY, 0);
assert.equal(zero.n, 0); assert.equal(zero.spent, 0); assert.deepEqual(zero.buses, {});
const W = B.trips.w.today, Hs = B.trips.h.today;
B.hoods.forEach((h, i) => {
  assert.ok(near(W.hood[i][0], index.areas[i].free[0], 0.5), `${h.name} commutes today`);
  assert.ok(near(Hs.hood[i][0], index.areas[i].freeHigh[0], 0.5) && near(Hs.hood[i][2], index.areas[i].freeHigh[1], 0.5), `${h.name} high school today ${Hs.hood[i]} vs ${index.areas[i].freeHigh}`);
});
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
// and with all the money it never does worse for its own people, in any area: it goes on until no purchase helps them. It once stopped when the next
// one freed under a twentieth of a person, which left Japantown with 773 more at $1.48 billion, against 889 from the city's plan
for (const t of ["w", "h"]) for (const [by, L] of [["hood", B.hoods.map((h) => h.slug)], ["district", B.districts.map((d) => d.id)]]) L.forEach((id, i) => {
  const mine = gainAt(planFor(B, t, by, id), Infinity, by, i), city = gainAt(B.trips[t].plans.city, Infinity, by, i);
  assert.ok(mine >= city - 0.5, `${t} ${by} ${id} with all the money: its own plan frees ${mine}, the citywide plan ${city}`);
});
// and the page's own count of faster trips says so: with all the money the two plans give an area the same service, so both show the same count, for
// commuters over 64 starts and for students on our own. What comes before moves toward it without a fall of its own making
{ const C = checksOf(JSON.parse(fs.readFileSync(path.join(ROOT, "site/data/muni-area-planner/routed-plans.json"), "utf8")), B); let met = 0;
  for (const t of ["w", "h"]) for (const [by, L] of [["hood", B.hoods.map((h) => h.slug)], ["district", B.districts.map((d) => d.id)]]) L.forEach((id, i) => {
    const T = B.trips[t].today, plan = B.trips[t].plans[by][id], own = t === "h" && by === "hood" ? null : by === "hood" ? C.hood[id] : C.district[t][id], end = t === "w" ? C.area.w[by][id].at(-1) : null;
    const S = countSeries(T, plan, by, i, own, end), bare = countSeries(T, plan, by, i, own), city = countSeries(T, B.trips[t].plans.city, by, i, C.area[t][by][id]).at.at(-1).people, a = S.at.at(-1).people, from = Math.max(0, ...(own || []).map((c) => allocate(plan, c.budget).n)); met++;
    assert.ok(Math.abs(a - city) < 0.5 && twoFigures(a) === twoFigures(city), `${t} ${id} with all the money: its own plan shows ${a}, the citywide plan ${city}`);
    S.at.forEach((x, n) => { if (!n) return; const fall = S.at[n - 1].people - x.people, was = bare.at[n - 1].people - bare.at[n].people; assert.ok(fall <= Math.max(0, was) + 1e-6, `${t} ${id} at purchase ${n} falls by ${fall}, and by ${was} without the blend`);
      if (n <= from) assert.equal(x.people, bare.at[n].people, `${id}: nothing changes up to its last test`); else assert.ok(Math.abs(x.people - bare.at[n].people) <= 0.15 * bare.at[n].people + 1e-6, `${id} at purchase ${n}: ${x.people}, ${bare.at[n].people} on our four starts`); });
  }); assert.equal(met, 104); }
// the page gets its plans in two parts, and they make the same plans: every count at 19 budgets, in every area, under both plans and for both trips
{ const { first, later } = splitPlans(B), whole = structuredClone(first), C = checksOf(JSON.parse(fs.readFileSync(path.join(ROOT, "site/data/muni-area-planner/routed-plans.json"), "utf8")), B); let n = 0;
  for (const by of ["hood", "district"]) for (const id of Object.keys(later[by])) joinPlan(whole, by, id, later[by][id]);
  { const { render } = await import("../src/pages/transportation-muni-area-planner-about.mjs"); assert.match(render(), /That is our choice\. It changes Hayes Valley the most\. Its count with all the money is 13% lower, [\d,]+ where our own starts gave [\d,]+, and at \$100 million it's 12% lower\./, "the About page says what the move does"); }
  const counts = (X) => ["w", "h"].flatMap((t) => [["hood", B.hoods.map((h) => h.slug)], ["district", B.districts.map((d) => d.id)]].flatMap(([by, L]) => L.flatMap((id, i) => ["own", "city"].flatMap((which) => {
    const plan = which === "own" ? X.trips[t].plans[by][id] : X.trips[t].plans.city, ck = which === "city" ? C.area[t][by][id] : by === "district" ? C.district[t][id] : t === "w" ? C.hood[id] : null, S = countSeries(X.trips[t].today, plan, by, i, ck, which === "own" && t === "w" ? C.area.w[by][id].at(-1) : null);
    return [5, 10, 15, 22, 30, 40, 50, 60, 75, 100, 150, 200, 300, 400, 500, 650, 800, 1000, 1478].map((m) => { const k = allocate(plan, m * 1e6).n, c = fasterCount(S, k, null); n++; return [c.people, c.lo, c.hi, countWords(c, countKind(c)), viewRow(budgetRows(X.trips[t].today, plan, k), by, i)[0]].join(); });
  }))));
  const want = counts(B); assert.deepEqual(counts(first), want, "the part the page opens with has every area's own counts"); assert.deepEqual(counts(whole), want);
  for (const t of ["w", "h"]) for (const by of ["hood", "district"]) for (const id of Object.keys(later[by])) { const A1 = B.trips[t].plans[by][id], A2 = whole.trips[t].plans[by][id], all = (P) => JSON.stringify(budgetRows(B.trips[t].today, P, P.length)[by].map((r) => r.map((x) => Math.round(x * 1e6) / 1e6))); assert.equal(all(A2), all(A1), `${t} ${id}: the other areas' figures come back too`); }
  assert.equal(n, 3 * 2 * 52 * 2 * 19); }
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
  const want = [0, 0, 0, 0, 0, 0];
  for (const s of viewHoods(by, id, HD)) {
    const T = tallySplit(areas[s], scenario(areas[s], MS[s], editScenario(areas[s], edits, a.buses, PRICE, s)), trip, scenario(areas[s], MS[s], { lines: {} }));
    const row = by === "district" && id != null ? T.dist[id] || want.map(() => 0) : T.all;
    for (let k = 0; k < 6; k++) want[k] += row[k];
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
    for (let k = 0; k < 6; k++) assert.ok(near(got[k], want[k], k === 5 ? tol + 0.05 * n * HOODS.length : tol), `${view}, ${Object.keys(edits)} at $${d / 1e6}M, column ${k}: the page ${got[k]}, from the trips ${want[k]}`);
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

// ---- a plan's cost has a low end, buying only the buses past the ones Muni has, and a high end that buys each one ---
assert.equal(costRange(21.6e6, 14, 168000, 158), "$21.6M to $24.0M"); assert.equal(costRange(0, 0, 168000, 158), "$0.0M");
assert.equal(costRange(1.6203e9, 1014, 31075, 158), "$1.65B to $1.65B", "billions as billions"); assert.equal(costRange(200e6, 158, 168000, 158), "$200.0M to $226.5M"); assert.equal(costRange(200e6, 159, 168000, 158), "$200.2M to $226.7M");
assert.equal(B.vehicle.spare, 158); assert.equal(B.vehicle.peak[2019] - B.vehicle.peak[2025], 158);
{ // $300 million a year runs more buses than that, so its low end buys some
  const a = allocate(CITY, 300e6), n = Object.values(a.buses).reduce((x, y) => x + y, 0), low = +/^\$([\d.]+)M to /.exec(costRange(a.spent, n, B.vehicle.yearly, B.vehicle.spare))[1];
  assert.ok(n > 158 && near(low, (a.spent + (n - 158) * B.vehicle.yearly) / 1e6, 0.06), `$300M: ${n} buses, low end $${low}M`);
  console.log(`$300M a year: ${n} buses, ${costRange(a.spent, n, B.vehicle.yearly, B.vehicle.spare)}`);
}
{ // $147.4 million for 94 buses in 2024, in 2026 dollars, paid off over 12 years at 3.1%: summed year by year
  let owed = 147423260 / 94 * 333.2 / 313.7; for (let y = 0; y < 12; y++) owed = owed * 1.031 - B.vehicle.yearly;
  assert.ok(Math.abs(owed) < 10000, `after 12 years ${owed} is left`);
}
// the area files list each change's trips flat; read back and written again, every one is the same list
{
  assert.deepEqual([...leverMaps({ levers: { x: [3, 41, 7, null, 12, 0] } }).x], [[3, 41], [10, null], [22, 0]]);
  let rows = 0;
  for (const a of index.areas) {
    const A = JSON.parse(fs.readFileSync(path.join(ROOT, `site/data/muni-area-planner/${a.slug}.json`), "utf8")), X = leverMaps(A);
    for (const [id, L] of Object.entries(A.levers)) {
      let last = 0;
      assert.deepEqual([...X[id]].flatMap(([k, m]) => { const g = [k - last, m]; last = k; return g; }), L, `${a.area} ${id}`);
      for (const [k, m] of X[id]) assert.ok(Number.isInteger(k) && k < A.pairs.length && (m === null || (m >= 0 && m <= 90)), `${a.area} ${id}: trip ${k}, ${m} minutes`);
      rows += X[id].size;
    }
  }
  console.log(`${rows} changed trips read back the same`);
}
// every neighborhood's changes are routed on the streets today's trips use
for (const [s, file] of Object.entries(index.streets.levers)) assert.equal(file, index.streets.today, `${s} is routed on another street file than today's trips`);
assert.equal(Object.keys(index.streets.levers).length, index.areas.length);
// the ranking's file counts each lever as the page does
{
  const [head, ...rows] = fs.readFileSync(path.join(ROOT, "out/muni-area-scenarios/lever-effects.csv"), "utf8").trim().split("\n").map((l) => l.split(",")), c = (r, k) => r[head.indexOf(k)];
  for (const slug of ["bayview-hunters-point", "glen-park"]) {
    const A = areas[slug], MA = leverMaps(A), alone = { ...A, pairs: A.pairs.map((p) => [...p.slice(0, 7), 0, p[8]]) }, name = index.areas.find((a) => a.slug === slug).area;
    const zero = tally(alone, scenario(alone, MA, { lines: {} })), mine = rows.filter((r) => c(r, "area") === name && c(r, "lever").endsWith(":f2"));
    assert.ok(mine.length > 5, `${name}: ${mine.length} levers`);
    for (const r of mine) {
      const T = tally(alone, scenario(alone, MA, { lines: { [c(r, "lever").split(":")[0]]: { k: 2, p: 0 } } }));
      assert.ok(near(T.w.yes - zero.w.yes, +c(r, "commuters_gained"), 0.6) && near(T.h.yes - zero.h.yes, +c(r, "students_gained"), 0.6), `${name}, ${c(r, "lever")}: ${T.w.yes - zero.w.yes} commuters, the file ${c(r, "commuters_gained")}`);
    }
  }
}

// ---- the figures' words ---------------------------------------------------------------------------------------------
{
  const base = [149083.5, 32513.4, 251660, 52064.1], now = [149427.2, 32549.6, 251660, 52064.1], G = groups(base, now);
  assert.equal(G[0].yes + G[1].yes, Math.round(base[0]), "the breakdown adds up to the headline's total"); assert.equal(G[0].all + G[1].all, 251660);
  assert.equal(G[0].gain + G[1].gain, Math.round(now[0] - base[0]), "and the gains to its gain"); assert.ok(near(G[0].full, now[1] / now[3], 1e-9), "the bar is as full as the plan makes it");
  for (const [T, a] of [[38.4, 2.6], [39.0, 2.5], [-4.4, -1.6], [0.6, 0.3], [1, 0.5], [344.4, 35.9]]) { const p = wholeParts(T, a); assert.equal(p[0] + p[1], Math.round(T)); assert.ok(Math.abs(p[0] - a) < 1 && Math.abs(p[1] - (T - a)) < 1); }
  // and with the real figures, in every neighborhood, district and the city, at every budget a view might show
  const { BUDGET: Q } = await import("../src/pages/transportation-muni-area-planner.mjs");
  for (const by of ["hood", "district"]) for (const [i, a] of [[-1, null], ...(by === "hood" ? Q.hoods : Q.districts).map((h, k) => [k, h.slug || h.id])]) for (const m of [0, 10, 22, 30, 300]) {
    const P = planFor(Q, "w", by, a), T0 = Q.trips.w.today, b = i < 0 ? viewRow({ hood: T0.hood }, "hood", -1) : T0[by][i], w = viewRow(budgetRows(T0, P, allocate(P, m * 1e6).n), by, i), g = groups(b, w);
    assert.equal(g[0].yes + g[1].yes, Math.round(b[0])); assert.equal(g[0].gain + g[1].gain, Math.round(w[0] - b[0]) + 0, `${a || "city"} at $${m}M`);
  }
}
// the result's heading says whose plan it is: an area's own, or the city's for the same area
assert.deepEqual([[null, false, false], [null, true, false], ["Excelsior", false, false], ["Excelsior", false, true], ["Excelsior", true, true], ["District 5", false, false]].map((x) => areaLabels(...x)),
  ["Citywide", "Citywide, with your edits", "Excelsior, if spent here", "Excelsior, if spread citywide", "Excelsior, with your edits", "District 5, if spent here"]);
{ // the city plan's checks hold for each neighborhood: the page's own gain there is the one the check was set beside
  const { CHECKS } = await import("../src/pages/transportation-muni-area-planner.mjs"), BB = JSON.parse(fs.readFileSync(path.join(ROOT, "site/data/muni-area-planner/budget.json"), "utf8"));
  for (const t of ["w", "h"]) BB.hoods.forEach((h, i) => { const L = CHECKS.area[t].hood[h.slug]; assert.deepEqual(L.map((c) => c.budget), CHECKS.city[t].map((c) => c.budget));
    for (const c of L) { const P = BB.trips[t].plans.city, T0 = BB.trips[t].today, g = budgetRows(T0, P, allocate(P, c.budget).n).hood[i][0] - T0.hood[i][0]; assert.ok(Math.abs(g - c.v[0]) < 0.6, `${t} ${h.slug} at $${c.budget / 1e6}M: ${g} on the page, ${c.v[0]} checked`); } });
}

// ---- the page opens on the map with the slider and the neighborhood picker ---------------------------------------------------------------------
const pg = await import("../src/pages/transportation-muni-area-planner.mjs");
const { document } = parseHTML(pg.render());
assert.ok(document.getElementById("bp-map"), "the map");
const adv = document.getElementById("bp-adv");
assert.ok(adv && adv.tagName === "DETAILS" && !adv.hasAttribute("open"), "Advanced is closed at first");
const outside = [...document.querySelectorAll(".bp input, .bp select")].filter((e) => !adv.contains(e));
// the money slider, and the search field inside the neighborhood picker's closed dropdown
assert.deepEqual(outside.map((e) => e.id).sort(), ["bp-m", "ss-area-find"], "the slider and the neighborhood picker's search field, and no other control outside Advanced");
assert.ok(outside.find((e) => e.id === "ss-area-find").closest(".ss-area-pop"), "the search field sits in the picker's dropdown");
outside.sort((x, y) => (x.id < y.id ? -1 : 1));
assert.equal(outside[0].id, "bp-m"); assert.equal(outside[0].getAttribute("type"), "range"); assert.equal(pg.STOPS[+outside[0].getAttribute("value")], 22, "it opens on $22 million, a checked budget"); assert.equal(pg.OPEN, 22);
assert.ok(pg.STOPS[+outside[0].getAttribute("max")] * 1e6 >= total, "the slider reaches the plan's end");
assert.equal(document.querySelectorAll(".bp select").length, 0, "no neighborhood dropdown");
assert.equal(document.querySelectorAll("[data-by]").length, 2, "the Neighborhood and District switch");
// the Commute / High school switch, Commute first and pressed
const trips = [...document.querySelectorAll("[data-trip]")];
assert.deepEqual(trips.map((b) => b.dataset.trip), ["w", "h"], "the Commute and High school switch");
assert.deepEqual(trips.map((b) => b.textContent), ["Commute", "High school"]);
assert.equal(trips[0].getAttribute("aria-pressed"), "true");
const js = document.querySelector("script:not([src])") ? [...document.querySelectorAll("script")].map((x) => x.textContent).join("\n") : "";
assert.match(js, /trip=/, "the trip is kept in the address");
assert.match(js, /planFor\(B, st\.trip, st\.by, city \? null : st\.area\)/, "the money follows the picked area's plan for the picked trip");

// Standing room today, from the same data as the dashboard's "Who has crowded commutes" map, is on the about page: no budget
// changes it. The planner's own words and the reasons behind them.
{
  const main = document.getElementById("bp-fast");
  { const s = document.getElementById("bp-split"); assert.ok(s.tagName === "DETAILS" && !s.hasAttribute("open") && s.querySelector("summary").textContent === "People with a safe alternative" && ["bp-gain", "bp-bars", "bp-pick"].every((x) => s.contains(document.getElementById(x))) && !document.getElementById("bp-adv").contains(s), "the count of safe alternatives, by car at home, opens under its own heading, apart from the headline and the line edits"); }
  // no line without a price is offered: it would be a bus or a train that costs nothing
  const offered = [...document.querySelectorAll("#ss-line-list .ss-opt")].map((x) => x.dataset.value), price = pg.linePrices();
  assert.ok(offered.length > 40 && offered.every((x) => price[x].cost > 0) && !offered.some((x) => pg.BUDGET.unpriced.includes(x)), `Advanced offers ${offered.length} priced lines`);
  // the pale fill is off the scale, with one entry of its own on the key
  assert.ok(!pg.RAMP.includes(pg.PALE) && String([...document.querySelectorAll(".sk-none")].map((x) => x.textContent)) === "Too few people,No gain,Don't know" && document.getElementById("bp-key-unsure").hasAttribute("hidden") && /repeating-linear-gradient/.test(document.querySelector(".sk-none").innerHTML));
  assert.ok(!document.getElementById("bp-crowd") && !/CROWD/.test(js), "no figure on the planner that no budget changes");
  const { crowdedCommutes, plannerCrowd } = await import("../src/muni-crowded-commutes.mjs"), { render: ab } = await import("../src/pages/transportation-muni-area-planner-about.mjs");
  const F = crowdedCommutes(), C = plannerCrowd(F), n = (x) => twoFigures(x).toLocaleString("en-US");
  assert.deepEqual(C.city, [F.city.riders, F.city.pm[0], F.city.pm[1]], "citywide: transit commuters, crowded, share");
  assert.ok(ab().includes(`About ${n(C.city[1])} of ${n(C.city[0])} San Francisco transit commuters ride one at standing room or fuller, ${C.hours}.`), "the about page has it");
  // the planner's own people reproduce: each neighborhood's commuters are the plan's
  F.hoods.forEach((h) => { const k = pg.BUDGET.hoods.findIndex((x) => x.name === h.name); assert.ok(Math.abs(pg.BUDGET.trips.w.today.hood[k][2] - h.commuters) <= 2, `${h.name}: ${h.commuters} commuters, the plan's ${pg.BUDGET.trips.w.today.hood[k][2]}`); });
  assert.match(document.getElementById("bp-def").textContent, /^: Muni, walking or comfortable biking, quick enough to compete with driving\.$/, "a safe alternative is defined right after the words");
  assert.ok(!/32,200|not checked|No budget checked|Car trips replaced|Best tested/.test(pg.render()), "one citywide example isn't shown for every view, and no unexplained words");
  // "Most commuters don't ride Muni today": transit's riders, Muni's among them, are under half of the commuters in every view
  const T0 = pg.BUDGET.trips.w.today; assert.ok(C.city[0] < 0.5 * T0.hood.reduce((a, r) => a + r[2], 0));
  T0.hood.forEach((r, k) => assert.ok(C.hood[pg.BUDGET.hoods[k].name][0] <= 0.5 * r[2], pg.BUDGET.hoods[k].name)); T0.district.forEach((r, k) => assert.ok(C.district[pg.BUDGET.districts[k].id][0] < 0.5 * r[2]));
  // the money's limits are on the page; the (i) has two short paragraphs, and the rest is on the about page
  assert.equal(document.querySelector(".bp-list .bp-only span").textContent, "Up to triple today's service");
  assert.ok(pg.BORROWED === "The value of a shorter gap between buses comes from European studies. " && js.includes(pg.BORROWED.trim()), "the page says where the value of a shorter gap comes from");
  const tip = document.querySelectorAll("wa-popover[for=bp-count-i] li"), told = ab().replace(/<[^>]+>/g, ""); assert.equal(tip.length, 2);
  for (const x of ["It's the morning trip only.", "The value is borrowed from European studies", pg.BUSY, pg.SELDOM]) { assert.ok(told.includes(x), x); assert.ok(!document.querySelector(".bp").textContent.includes(x), `only on the about page: ${x}`); }
  // why the 38R gets nothing at a small budget, from the area files: it comes every few minutes, and one more bus saves a commuter seconds
  const small = allocate(CITY, pg.OPEN * 1e6).buses, day = LINE38();
  assert.ok(!small["38R"] && day.gap <= 6 && day.seconds > 0 && day.seconds < 15, `the 38R at $${pg.OPEN}M: ${small["38R"] || 0} buses, every ${day.gap} minutes, ${day.seconds.toFixed(1)} seconds a trip`);
  assert.ok(day.perM < CITY.slice(0, allocate(CITY, pg.OPEN * 1e6).n).reduce((x, b) => x + b[3], 0) / (allocate(CITY, pg.OPEN * 1e6).spent / 1e6), "and it helps fewer people for the money than what the budget buys");
  // the map's scale starts at 0% and is one for every view, and each percent sits inside its own area
  assert.deepEqual(pg.BREAKS, pg.TRIPS.h.breaks); assert.ok(pg.BREAKS[0] <= 0.05 && pg.BREAKS.every((x, i) => !i || x > pg.BREAKS[i - 1]) && pg.RAMP.length === pg.BREAKS.length + 1);
  const O = pg.outlines(), within = ([x, y], R) => { let c = false; for (let i = 0, j = R.length - 1; i < R.length; j = i++) if (R[i][1] > y !== R[j][1] > y && x < (R[j][0] - R[i][0]) * (y - R[i][1]) / (R[j][1] - R[i][1]) + R[i][0]) c = !c; return c; };
  for (const [by, L] of Object.entries(O)) L.forEach((a, i) => { assert.ok(a.rings.some((R) => within(a.at, R)), `${by} ${i}: its percent is inside it`); });
  const wa = O.hood[pg.BUDGET.hoods.findIndex((h) => h.name === "Western Addition")]; for (const dx of [-0.0035, 0.0035]) assert.ok(wa.rings.some((R) => within([wa.at[0] + dx, wa.at[1]], R)), "Western Addition's percent has room on both sides");
}
/** One more bus on the 38R alone: its longer gap today, the seconds it saves the commuters it helps, and people a $1 million. */
function LINE38() {
  let people = 0, minutes = 0, gain = 0, gap = 0;
  for (const h of B.hoods) {
    const A = areas[h.slug], X = leverMaps(A), now = scenario(A, X, { lines: {} }), then = scenario(A, X, editScenario(A, null, { "38R": 1 }, B.lines, "")), L = A.lines.find((l) => l.name === "38R");
    if (L) gap = Math.max(gap, ...Object.values(L.headway || {}));
    A.pairs.forEach((p, k) => { const s = now[k] - then[k]; if (p[0] === "w" && Math.abs(s) > 1e-9) { people += p[1]; minutes += p[1] * s; } });
    gain += tallyFree(A, then).yes - tallyFree(A, now).yes;
  }
  return { gap, seconds: 60 * minutes / people, perM: gain / (B.lines["38R"].cost / 1e6) };
}

console.log(`ok, ${index.areas.length} areas, ${CITY.length} citywide purchases`);
