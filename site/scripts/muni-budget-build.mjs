#!/usr/bin/env node
// The Muni planner's budget plans (site/data/muni-area-planner/budget.json): the order in which money a year buys
// buses, one line at a time, so that each purchase frees the most people per dollar to choose Muni, walking or a
// comfortable ride over driving (src/muni-area-model.mjs greedyPlan()). One plan for each trip type (commutes, and high
// school trips) citywide, and one for each neighborhood and each supervisor district that counts only the trips from
// its own homes (Bryan, 2026-12-06: "If I'm focusing on a district or neighborhood, I want the most effective changes
// focused on that neighborhood"). Each purchase also carries what it frees in every area, for the map.
//
//   node site/scripts/muni-budget-build.mjs           # writes budget.json (minutes)
//   node site/scripts/muni-budget-build.mjs --check   # exits 1 if budget.json is not what the data gives
//
// Reads the planner's area files (tools/muni/area-scenarios/area-scenario-build.py) and Upgrade a Bus Line's month
// file (site/data/muni-optimizer/<newest>.json) for each line's buses at the busiest hour and the yearly running cost of
// one more: the bus-hours one bus adds at the line's mode rate, NTD 2025's SFMTA operating expenses over vehicle
// revenue hours (motor bus $316.28, trolley bus $283.42; tools/muni/muni-ewt/optimizer_build.py). Rail and the cable
// cars have no such price there, so they're left out. One bus multiplies the line's service by 1 + 1/peak buses, up to
// three times today's, the planner's top routed level. Idempotent: no run date, sorted, rounded.
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./lib/repo.mjs";
import { leverMaps, tallyFree, scenario, greedyPlan, replayer, allocate, overHourGain, spedUp, fasterMakeup } from "../src/muni-area-model.mjs";

// A plan isn't rewarded for lucky start minutes: where a line ran on two sets of start minutes, the buses are chosen from one set's gains
// (out/muni-area-scenarios/choose-levels.json) and the plan's gains are counted from the other set's, in the area files.
const DIR = path.join(ROOT, "site/data/muni-area-planner");
const OPT = path.join(ROOT, "site/data/muni-optimizer");
const OUT = path.join(DIR, "budget.json");
const CHOOSE = path.join(ROOT, "out/muni-area-scenarios/choose-levels.json");
const STEP = 2_000_000;   // the slider's step: a round number near one bus's yearly cost (median $1.5M)
const ABOUT = 22_000_000;   // the budget the about page's example uses
const MADE = 50_000_000;   // the budget the about page takes the count of faster trips apart at
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
// What buying one more bus costs a year, for the high end of a plan's cost; the low end runs buses
// Muni already has, up to SPARE, and buys the rest.
// SFMTA's 2024 order of 94 hybrid buses for $147.4 million (https://sfmta.com/media/40512/download), in 2026 dollars by
// the US consumer price index (313.7 to 333.2), over the 12-year life SFMTA gives them at 3.1% a year after inflation.
export const VEHICLE = { price: 147423260 / 94 * 333.2 / 313.7, years: 12, rate: 0.031, url: "https://sfmta.com/media/40512/download" };
VEHICLE.yearly = Math.round(VEHICLE.price * VEHICLE.rate / (1 - (1 + VEHICLE.rate) ** -VEHICLE.years) / 1000) * 1000;
VEHICLE.price = Math.round(VEHICLE.price / 10000) * 10000;
// Buses Muni ran at its busiest hour in 2019 and no longer does: 677 (484 motor, 193 trolley) against 519 in 2025 (365 and
// 154), vehicles operated in maximum service, directly operated, NTD (https://data.transportation.gov/d/npsm-38gk).
export const PEAK = { 2019: 484 + 193, 2025: 365 + 154 }, SPARE = PEAK[2019] - PEAK[2025];
// The plan buys a line's buses in bundles, since the first few can do little on their own. A bundle can cost more than
// the budget picked, and nothing after it could be bought, so a dear one is bought in pieces of at most this much.
// An area's own plan, and the city's for students (toEnd), goes on past the last purchase that frees MIN_GAIN people until none frees anyone, so it ends with every line that
// helps its people at three times today's buses. Stopping at MIN_GAIN left small areas with less from all the money than the city's plan gives them.
const PIECE = 2 * STEP, MIN_GAIN = 0.05;
export const pieces = (buys, price) => buys.flatMap((b) => {
  const per = Math.max(1, Math.floor(PIECE / price[b.line].cost + 1e-9)), out = [];
  for (let left = b.buses; left > 0; left -= per) out.push({ line: b.line, buses: Math.min(per, left), last: left <= per });
  return out;
});
const r2 = (x) => Math.round(x * 100) / 100, r4 = (x) => Math.round(x * 1e4) / 1e4;

/** The areas as the plans are chosen: the area files with the choosing set's minutes in place of the counting set's. */
export const choosing = (areas, C) => areas.map((A) => { const D = { ...A.D, levers: { ...A.D.levers, ...(C[A.slug] || {}) } }; return { ...A, D, M: leverMaps(D) }; });

/** A plan with each row's second count, on the minutes that chose it, kept only where the two running totals have come apart by DRIFT people or more
 * since the last one kept, so the page stays light and its range is within that of the full figures. Changes the plan in place. */
const DRIFT = 8;
export function drift(P) {
  for (const k of [5, 6]) {
    const off = new Map();   // area: how far its second running total is from what a reader of the kept rows adds up
    for (const b of P) for (const r of b[k]) {
      const light = r.length < 4, at = light ? 1 : 3, full = light ? 3 : 6, more = (off.get(r[0]) || 0) + (r.length === full ? r[full - 1] - r[at] : 0);
      if (r.length === full) r.pop();
      if (Math.abs(more) >= DRIFT) { r.push(Math.round(r[at] + more)); off.set(r[0], more - (r[full - 1] - r[at])); } else off.set(r[0], more);
    }
    for (const b of P) b[k] = b[k].filter((r) => r.slice(1).some(Boolean));
  }
  return P;
}

/** The area files, each line's price, and the areas as the plans are chosen. */
export function inputs() {
  const index = read(path.join(DIR, "index.json"));
  const month = fs.readdirSync(OPT).filter((f) => /^\d{4}-\d{2}\.json$/.test(f)).sort().at(-1);
  const O = read(path.join(OPT, month));
  const price = {};
  for (const [name, L] of Object.entries(O.lines)) {
    const more = (L.fixes || []).find((f) => f.id === "more");
    if (more && L.peak && L.peak.buses > 0 && more.unitRun > 0) price[name] = { peak: L.peak.buses, cost: more.unitRun };
  }
  const areas = index.areas.map((a) => {
    const D = read(path.join(DIR, `${a.slug}.json`));
    return { D, M: leverMaps(D), slug: a.slug, name: a.area };
  });
  return { index, month, price, areas, chosen: choosing(areas, read(CHOOSE)) };
}

export function build(log = () => {}) {
  const { index, month, price, areas, chosen } = inputs();
  const dists = [...new Set(areas.flatMap((A) => A.D.odist))].sort((a, b) => +a - +b);
  const di = Object.fromEntries(dists.map((d, i) => [d, i]));
  log(`${areas.length} areas, ${Object.keys(price).length} priced lines`);
  const used = new Set();
  const trips = {};
  for (const trip of ["w", "h"]) {
    // today, by neighborhood and by district (each home's district, from the build's odist): [free, no car free, all, no car]
    const hood = areas.map(() => [0, 0, 0, 0]), district = dists.map(() => [0, 0, 0, 0]);
    areas.forEach((A, ai) => {
      const mins = scenario(A.D, A.M, { lines: {} });
      const T = tallyFree(A.D, mins, false, trip);
      hood[ai] = [T.yes, T.carlessYes, T.all, T.carless];
      A.D.odist.forEach((d, o) => {
        const sub = { ...A.D, pairs: A.D.pairs.filter((p) => p[6] === o) };
        const t = tallyFree(sub, scenario(sub, {}, { lines: {} }), false, trip), x = district[di[d]];
        x[0] += t.yes; x[1] += t.carlessYes; x[2] += t.all; x[3] += t.carless;
      });
    });
    // keep: which split the purchases carry, "both" citywide; an area's plan only its own kind's, since the map shows
    // that kind while the area is picked
    const replay = replayer(areas, price, trip), twice = replayer(chosen, price, trip);   // twice: the same purchases on the minutes that chose them
    // a purchase chosen on one set of starts can lose people on the set its gain is counted on: its buses wait for the line's
    // next purchase, or aren't bought where there is none
    const plan = (P, keep, own, mine) => {
      for (let buys = pieces(P.buys, price); ;) {
        const out = lay(buys, keep, own, mine), bad = out.find((x) => x[3] < 0);
        if (!bad) return lay(buys, keep, own, mine, true);
        const [from, to] = bad.span, held = buys.slice(from, to + 1).reduce((a, b) => a + b.buses, 0), next = buys.findIndex((b, i) => i > to && b.line === bad[0]);
        buys = buys.map((b, i) => (i === next ? { ...b, buses: b.buses + held } : b)).filter((_, i) => i < from || i > to);
      }
    };
    // both: each row ends with the faster trips counted on the choosing set too, where they differ
    const lay = (buys, keep = "both", own = () => true, mine = null, both = false) => {
      const R = replay(buys), A = both ? twice(buys) : null, out = [];
      let T = null, first = true;   // first: no piece of this bundle is written yet
      const add = (m, k, v) => { const x = m.get(k) || [0, 0, 0, 0, 0]; v.forEach((y, i) => { x[i] += y; }); m.set(k, x); };
      buys.forEach((b, i) => {
        used.add(b.line);
        T ||= { from: i, line: b.line, buses: 0, gain: 0, carless: 0, h: new Map(), d: new Map() };   // h, d: area index -> [free, no car, faster trips, their minutes]
        T.buses += b.buses; T.to = i;
        for (const [ai, dd, ...v] of R[i]) {
          if (own(ai, dd)) { T.gain += v[0]; T.carless += v[1]; }
          add(T.h, ai, v); add(T.d, di[dd], v);
        }
        for (const [ai, dd, , , q] of A ? A[i] : []) { add(T.h, ai, [0, 0, 0, 0, q]); add(T.d, di[dd], [0, 0, 0, 0, q]); }
        // a piece that frees nobody goes with the next one, or with the one before it at the bundle's end
        if (T.gain < MIN_GAIN && !b.last) return;
        if (T.gain < MIN_GAIN && !first) {
          const P0 = out.at(-1);
          P0.to = i; P0.buses += T.buses; P0.gain += T.gain; P0.carless += T.carless;
          for (const k of ["h", "d"]) for (const [j, v] of T[k]) add(P0[k], j, v);
        } else out.push(T);
        T = null; first = b.last;
      });
      // an area's plan keeps the whole row for its own area, and only the change in faster trips for the others, all the map
      // shows of them: rounded so that their sum up to any purchase is within half a person (a tenth of that for students,
      // whose areas are smaller), which keeps the file small
      const one = trip === "h" ? 10 : 1, sofar = { h: new Map(), d: new Map(), hA: new Map(), dA: new Map() };
      const whole = (k, j, q) => { const s = sofar[k].get(j) || [0], was = Math.round(s[0] * one); s[0] += q; sofar[k].set(j, s); return (Math.round(s[0] * one) - was) / one + 0; };
      const rows = (m, k, f) => [...m].sort((a, b) => a[0] - b[0]).map(([j, [g, c, q, m, a]]) => { const r = mine == null || j === mine ? [j, f(g), f(c), r2(q), Math.round(m * 10) / 10] : [j, whole(k, j, q)], x = r.length > 2 ? r2(a) : whole(k + "A", j, a); return both && x !== r[r.length > 2 ? 3 : 1] ? [...r, x] : r; }).filter((r) => r.slice(1).some(Boolean));
      return out.map((x) => { const f = mine != null && Math.abs(x.gain) < MIN_GAIN ? r4 : r2; return Object.defineProperty([x.line, x.buses, Math.round(x.buses * price[x.line].cost), f(x.gain), f(x.carless), keep === "district" ? [] : rows(x.h, "h", f), keep === "hood" ? [] : rows(x.d, "d", f)], "span", { value: [x.from, x.to] }); });
    };
    const city = plan(greedyPlan(chosen, price, { trip, log, toEnd: trip === "h" }));   // the students' stopped early too, short of its areas' own plans; the commuters' already ends with every line that helps
    const hoodPlans = {}, districtPlans = {};
    areas.forEach((A, i) => { hoodPlans[A.slug] = plan(greedyPlan([chosen[i]], price, { trip, toEnd: true }), "hood", (ai) => ai === i, i); });
    for (const d of dists) {
      const mine = chosen.filter((A) => A.D.odist.includes(d));
      districtPlans[d] = plan(greedyPlan(mine, price, { trip, toEnd: true, keep: (A, k) => A.D.odist[A.D.pairs[k][6]] === d }), "district", (ai, dd) => dd === d, di[d]);
    }
    log(`${trip}: ${city.length} citywide purchases`);
    const rr = (rows) => rows.map((r) => r.map(r2));
    for (const P of [city, ...Object.values(hoodPlans), ...Object.values(districtPlans)]) drift(P);
    trips[trip] = { today: { hood: rr(hood), district: rr(district) }, plans: { city, hood: hoodPlans, district: districtPlans } };
  }
  const lines = [...used].sort();
  return {
    about: "trips: w commutes, h high school trips. today: per neighborhood and district, [free to choose, of them with no car, people, of them with no car]. plans: city, and per neighborhood slug and district number for that area's own residents; each purchase [line, buses added, cost a year in dollars, people newly free to choose in the plan's area, of them in households with no car, [[neighborhood index, people, no car, the change in people with a faster Muni trip, by faster() in site/src/muni-area-model.mjs, the change in the minutes those save, and that change in people on the starting minutes the plan was chosen on, kept where the two totals have drifted apart (drift())]], [[district index, the same]]] (an area's plan carries only its own kind's split, and for areas other than its own just [index, the change in people with a faster Muni trip, the same on the choosing minutes, kept likewise]), in the order money buys them (site/scripts/muni-budget-build.mjs).",
    step: STEP,
    run: index.run,   // the convenience map build the area files' minutes come from
    rule: index.rule,   // and its counting rule
    wait: index.wait,   // how a trip's first wait counts, today and after (tools/muni/area-scenarios/planner-settings.json)
    priceMonth: month.replace(/\.json$/, ""),
    rates: { motor: 316.28, trolley: 283.42, source: "NTD 2025, SFMTA (90015), directly operated, operating expenses over vehicle revenue hours", url: "https://data.transportation.gov/d/npsm-38gk" },
    vehicle: { ...VEHICLE, peak: PEAK, spare: SPARE },   // what buying a bus adds to a year; the low end buys only those past spare
    lines: Object.fromEntries(lines.map((x) => [x, price[x]])),
    unpriced: [...new Set(areas.flatMap((A) => A.D.lines.map((l) => l.name)))].filter((x) => !price[x]).sort(),
    hoods: areas.map((A) => ({ name: A.name, slug: A.slug })),
    districts: dists.map((d) => ({ id: d })),
    // at one budget, the commuters newly free to choose on a trip still over an hour, of all of them (the about page's example)
    sped: { budget: ABOUT, v: spedUp(areas, allocate(trips.w.plans.city, ABOUT).buses, price) },   // commuters a citywide budget speeds up at all, their average minutes, and the gain
    made: { budget: MADE, ...fasterMakeup(areas, allocate(trips.w.plans.city, MADE).buses, price) },   // who the count of faster trips is made of (fasterMakeup())
    opening: { budget: ABOUT, ...fasterMakeup(areas, allocate(trips.w.plans.city, ABOUT).buses, price, [0.9, 1, 1.05, 1.1]) },   // the same at the budget the page opens on, close to a minute
    overHour: { budget: ABOUT, people: overHourGain(areas, allocate(trips.w.plans.city, ABOUT).buses, price).map(r2) },
    trips,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const B = build((m) => console.error(m));
  const text = JSON.stringify(B) + "\n";
  if (process.argv.includes("--check")) {
    const old = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : "";
    if (old !== text) { console.error("CHECK FAILED: budget.json is not what the data gives (run site/scripts/muni-budget-build.mjs)"); process.exit(1); }
    console.log("ok");
  } else {
    fs.writeFileSync(OUT, text);
    const C = B.trips.w.plans.city, spent = C.reduce((a, b) => a + b[2], 0), gain = C.reduce((a, b) => a + b[3], 0);
    console.log(`${C.length} citywide purchases, $${(spent / 1e6).toFixed(1)}M a year, ${Math.round(gain)} commuters; ${(text.length / 1e6).toFixed(1)} MB`);
  }
}
