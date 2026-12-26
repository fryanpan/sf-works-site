#!/usr/bin/env node
// The Muni planner's budget plans (site/data/muni-area-planner/budget.json): the order in which money a year buys
// buses, one line at a time, so that each purchase frees the most people per dollar to choose Muni, walking or a
// comfortable ride over driving (src/muni-area-model.mjs greedyPlan()). One plan for each trip type (commutes, and high
// school trips) citywide, and one for each neighborhood and each supervisor district that counts only the trips from
// its own homes (Bryan, 2026-12-06: "If I'm focusing on a district or neighborhood, I want the most effective changes
// focused on that neighborhood"). Each purchase also carries what it frees in every area, for the map.
//
//   node site/scripts/muni-budget-build.mjs           # writes budget.json (a few minutes on the Mac)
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
import { leverMaps, tallyFree, scenario, greedyPlan, replayPlan } from "../src/muni-area-model.mjs";

const DIR = path.join(ROOT, "site/data/muni-area-planner");
const OPT = path.join(ROOT, "site/data/muni-optimizer");
const OUT = path.join(DIR, "budget.json");
const STEP = 2_000_000;   // the slider's step: a round number near one bus's yearly cost (median $1.5M)
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const r2 = (x) => Math.round(x * 100) / 100;

export function build(log = () => {}) {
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
        const t = tallyFree(sub, sub.pairs.map((p) => p[3]), false, trip), x = district[di[d]];
        x[0] += t.yes; x[1] += t.carlessYes; x[2] += t.all; x[3] += t.carless;
      });
    });
    // keep: which split the purchases carry, "both" citywide; an area's plan only its own kind's, since the map shows
    // that kind while the area is picked
    const plan = (P, keep = "both") => {
      const R = replayPlan(areas, price, P.buys, trip);
      return P.buys.map((b, i) => {
        used.add(b.line);
        const h = new Map(), d = new Map();
        for (const [ai, dd, g, c] of R[i]) {
          const x = h.get(ai) || [0, 0]; x[0] += g; x[1] += c; h.set(ai, x);
          const y = d.get(di[dd]) || [0, 0]; y[0] += g; y[1] += c; d.set(di[dd], y);
        }
        const rows = (m) => [...m].sort((a, b) => a[0] - b[0]).map(([j, [g, c]]) => [j, r2(g), r2(c)]).filter((r) => r[1] || r[2]);
        return [b.line, b.buses, Math.round(b.cost), r2(b.gain), r2(b.carless), keep === "district" ? [] : rows(h), keep === "hood" ? [] : rows(d)];
      });
    };
    const city = plan(greedyPlan(areas, price, { trip, log }));
    const hoodPlans = {}, districtPlans = {};
    areas.forEach((A) => { hoodPlans[A.slug] = plan(greedyPlan([A], price, { trip }), "hood"); });
    for (const d of dists) {
      const mine = areas.filter((A) => A.D.odist.includes(d));
      districtPlans[d] = plan(greedyPlan(mine, price, { trip, keep: (A, k) => A.D.odist[A.D.pairs[k][6]] === d }), "district");
    }
    log(`${trip}: ${city.length} citywide purchases`);
    const rr = (rows) => rows.map((r) => r.map(r2));
    trips[trip] = { today: { hood: rr(hood), district: rr(district) }, plans: { city, hood: hoodPlans, district: districtPlans } };
  }
  const lines = [...used].sort();
  return {
    about: "trips: w commutes, h high school trips. today: per neighborhood and district, [free to choose, of them with no car, people, of them with no car]. plans: city, and per neighborhood slug and district number for that area's own residents; each purchase [line, buses added, cost a year in dollars, people newly free to choose in the plan's area, of them in households with no car, [[neighborhood index, people, no car]], [[district index, people, no car]]] (an area's plan carries only its own kind's split), in the order money buys them (site/scripts/muni-budget-build.mjs).",
    step: STEP,
    run: index.run,   // the convenience map build the area files' minutes come from
    priceMonth: month.replace(/\.json$/, ""),
    rates: { motor: 316.28, trolley: 283.42, source: "NTD 2025, SFMTA (90015), directly operated, operating expenses over vehicle revenue hours", url: "https://data.transportation.gov/d/npsm-38gk" },
    lines: Object.fromEntries(lines.map((x) => [x, price[x]])),
    unpriced: [...new Set(areas.flatMap((A) => A.D.lines.map((l) => l.name)))].filter((x) => !price[x]).sort(),
    hoods: areas.map((A) => ({ name: A.name, slug: A.slug })),
    districts: dists.map((d) => ({ id: d })),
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
