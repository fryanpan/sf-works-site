#!/usr/bin/env node
// The Muni planner's budget plan (site/data/muni-area-planner/budget.json): the order in which money a year buys
// buses, one line at a time, so that each purchase frees the most commuters per dollar to choose Muni, walking or a
// comfortable ride over driving, over every neighborhood at once (src/muni-area-model.mjs greedyPlan()).
//
//   node site/scripts/muni-budget-build.mjs           # writes budget.json (about a minute on the Mac)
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
import { leverMaps, tallyFree, scenario, greedyPlan } from "../src/muni-area-model.mjs";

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
  // today, by neighborhood and by district (each home's district, from the build's odist)
  const dists = [...new Set(areas.flatMap((A) => A.D.odist))].sort((a, b) => +a - +b);
  const di = Object.fromEntries(dists.map((d, i) => [d, i]));
  const blank = () => ({ all: 0, carless: 0, yes: 0, carlessYes: 0 });
  const hoods = areas.map((A) => ({ name: A.name, slug: A.slug, ...blank() }));
  const districts = dists.map((d) => ({ id: d, ...blank() }));
  areas.forEach((A, ai) => {
    const mins = scenario(A.D, A.M, { lines: {} });
    const T = tallyFree(A.D, mins);
    for (const k of ["all", "carless", "yes", "carlessYes"]) hoods[ai][k] = r2(T[k]);
    // per district: the same tally over the area's homes in each
    A.D.odist.forEach((d, o) => {
      const sub = { ...A.D, pairs: A.D.pairs.filter((p) => p[6] === o) };
      const t = tallyFree(sub, sub.pairs.map((p) => p[3]));
      const x = districts[di[d]];
      for (const k of ["all", "carless", "yes", "carlessYes"]) x[k] += t[k];
    });
  });
  for (const x of districts) for (const k of ["all", "carless", "yes", "carlessYes"]) x[k] = r2(x[k]);
  log(`${areas.length} areas, ${Object.keys(price).length} priced lines`);
  const plan = greedyPlan(areas, price, { log });
  const used = [...new Set(plan.buys.map((b) => b.line))].sort();
  const buys = plan.buys.map((b) => {
    const h = new Map(), d = new Map();
    for (const [ai, dd, g, c] of b.areas) {
      const x = h.get(ai) || [0, 0]; x[0] += g; x[1] += c; h.set(ai, x);
      const y = d.get(di[dd]) || [0, 0]; y[0] += g; y[1] += c; d.set(di[dd], y);
    }
    const rows = (m) => [...m].sort((a, b) => a[0] - b[0]).map(([i, [g, c]]) => [i, r2(g), r2(c)]);
    return [b.line, b.buses, Math.round(b.cost), r2(b.gain), r2(b.carless), rows(h), rows(d)];
  });
  return {
    about: "Each purchase: [line, buses added, cost a year in dollars, commuters newly free to choose, of them in households with no car, [[neighborhood index, people, no car]], [[district index, people, no car]]], in the order money buys them (site/scripts/muni-budget-build.mjs).",
    step: STEP,
    priceMonth: month.replace(/\.json$/, ""),
    rates: { motor: 316.28, trolley: 283.42, source: "NTD 2025, SFMTA (90015), directly operated, operating expenses over vehicle revenue hours", url: "https://data.transportation.gov/d/npsm-38gk" },
    lines: Object.fromEntries(used.map((x) => [x, price[x]])),
    unpriced: [...new Set(areas.flatMap((A) => A.D.lines.map((l) => l.name)))].filter((x) => !price[x]).sort(),
    hoods, districts, buys,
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
    const spent = B.buys.reduce((a, b) => a + b[2], 0), gain = B.buys.reduce((a, b) => a + b[3], 0);
    console.log(`${B.buys.length} purchases, $${(spent / 1e6).toFixed(1)}M a year, ${Math.round(gain)} commuters`);
  }
}
