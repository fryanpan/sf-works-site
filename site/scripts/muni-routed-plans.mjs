// Writes site/data/muni-area-planner/routed-plans.json: the Muni planner's gains beside the same plans routed whole in R5.
//
//   node site/scripts/muni-routed-plans.mjs RUNS KEYS STAMP.json
//
// RUNS holds area-scenario-plans.py's files (tools/muni/area-scenarios), one a neighborhood, each with today's minutes and every
// plan's: "w22" to "w300" and "h22" to "h300", the citywide plans at that many millions a year, and "own5" to "own22", the
// commuter plan made for that neighborhood alone. KEYS holds each neighborhood's trips in the page's order, "w|home|work" or
// "h|block|school". STAMP.json is {run, rule, students, rail}: the map build they were routed on, [school trips today, of them
// within a minute of the map's], and the neighborhoods whose line runs had BART and Caltrain.
//
// It stops when the runs aren't of the planner's build, or a plan isn't the one the page buys at that budget now. PLANS.json
// for area-scenario-plans.py comes from the same file: node site/scripts/muni-routed-plans.mjs --plans PLANS.json
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { leverMaps, busK, allocate, scenario, pairShare, faster, mean } from "../src/muni-area-model.mjs";

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), "../data/muni-area-planner");
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const CITY = [22, 50, 100, 300], OWN = [5, 10, 22];
const ABOUT = "People newly free to choose under the plans: the page's figure, from each line's change on its own put together by together() in site/src/muni-area-model.mjs, and the same plan routed whole in R5. routed: 8 runs. In each, every line with more buses runs its own timetable more often and starts at its own random minute, with BART and Caltrain running. faster: people whose Muni trip is a minute or more faster, on the page and in the full check, a trip's saving there being its average over the 8 runs. areas: by home neighborhood, [the page's gain, the average run's, its lowest run, its highest]. w and h are the citywide plans; own is the commuter plan made for each neighborhood alone, its own residents, added up over them all. buses: what the checked plan buys; the page uses a check only for a plan that buys the same. wait: how the first wait counted. students: today's school trips in the check, and how many of them match the map's minutes within a minute; under 95% the page doesn't use h. rail: the neighborhoods whose line runs had BART and Caltrain.";

/** The plans to route, as area-scenario-plans.py reads them: each line's service, times as often as today. */
export function plansOf(B) {
  const often = (P, m) => Object.fromEntries(Object.entries(allocate(P, m * 1e6).buses).map(([l, n]) => [l, busK(n, B.lines[l].peak)]));
  const city = Object.fromEntries(["w", "h"].flatMap((t) => CITY.map((m) => [t + m, often(B.trips[t].plans.city, m)])));
  // under "own" every plan is routed at the lead case alone, without area-scenario-plans.py's low and high cases
  const own = Object.fromEntries(B.hoods.map((h) => [h.slug, { ...city, ...Object.fromEntries(OWN.map((m) => ["own" + m, often(B.trips.w.plans.hood[h.slug] || [], m)]).filter(([, x]) => Object.keys(x).length)) }]));
  return { city: {}, own, keep: [] };
}

/** One neighborhood's plans on the page and routed: rows {area, name, buses, page, runs, fast: [page, routed]}. */
export function score(slug, D, R, K, B) {
  const M = leverMaps(D), at = {}, now = scenario(D, M, { lines: {} }), out = [];
  for (const t of Object.keys(R.keys)) at[t] = new Map(R.keys[t].map((k, i) => [k, i]));
  if (K.length !== D.pairs.length || K.some((k, i) => k[0] !== D.pairs[i][0] || at[k[0]].get(k) === undefined)) throw new Error(`${slug}: the runs are of other trips`);
  for (const [name, r] of Object.entries(R.runs)) {
    const own = name.startsWith("own"), t = name[0] === "h" ? "h" : "w", buses = allocate(own ? B.trips.w.plans.hood[slug] : B.trips[t].plans.city, +name.replace(/\D/g, "") * 1e6).buses;
    const L = {};
    for (const l of D.lines) if (buses[l.name]) L[l.id] = { k: busK(buses[l.name], B.lines[l.name].peak), p: 0 };
    const then = scenario(D, M, { lines: L }), runs = r.plan.map(() => 0), fast = [0, 0];
    let page = 0;
    D.pairs.forEach((p, k) => {
      if (p[0] !== t || !(p[2] > 0)) return;
      const a = pairShare(D, p, now[k]), gain = (d) => (d ? p[1] * (pairShare(D, p, Math.max(0, now[k] + d)) - a) : 0), i = at[t].get(K[k]);
      const ds = r.plan.map((m, s) => (m[i] ?? 90) - (r.today[s][i] ?? 90));
      page += gain(then[k] - now[k]);
      ds.forEach((d, s) => { runs[s] += gain(d); });
      if (faster(now[k] - then[k])) fast[0] += p[1];
      if (faster(-mean(ds))) fast[1] += p[1];
    });
    out.push({ area: slug, name, buses, page, runs, fast });
  }
  return out;
}

/** routed-plans.json from the scored runs. */
export function build(rows, stamp, index, B) {
  if (stamp.run !== index.run || JSON.stringify(stamp.rule) !== JSON.stringify(index.rule)) throw new Error(`the runs are of build ${stamp.run}, the planner of ${index.run}: route the plans again`);
  const r1 = (x) => +x.toFixed(1), r2 = (x) => +x.toFixed(2), add = (v) => v.reduce((a, b) => a + b, 0);
  const out = { about: ABOUT, rule: stamp.rule, run: stamp.run, wait: index.wait, students: stamp.students, rail: stamp.rail, w: [], h: [], own: [] };
  for (const [t, m] of [...["w", "h"].flatMap((x) => CITY.map((y) => [x, y])), ...OWN.map((y) => ["own", y])]) {
    const R = rows.filter((r) => r.name === t + m).sort((a, b) => (a.area < b.area ? -1 : 1));
    out[t].push({ budget: m * 1e6, page: r1(add(R.map((r) => r.page))), routed: R[0].runs.map((_, s) => r1(add(R.map((r) => r.runs[s])))),
      faster: [0, 1].map((i) => Math.round(add(R.map((r) => r.fast[i])))),
      buses: t === "own" ? Object.fromEntries(R.map((r) => [r.area, r.buses])) : allocate(B.trips[t].plans.city, m * 1e6).buses,
      areas: Object.fromEntries(R.map((r) => [r.area, [r.page, mean(r.runs), Math.min(...r.runs), Math.max(...r.runs)].map(r2)])) });
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [a, b, c] = process.argv.slice(2), B = read(path.join(HERE, "budget.json"));
  if (a === "--plans" && b) fs.writeFileSync(b, JSON.stringify(plansOf(B)));
  else {
    if (!c) throw new Error("usage: node site/scripts/muni-routed-plans.mjs RUNS KEYS STAMP.json, or --plans PLANS.json");
    const index = read(path.join(HERE, "index.json")), plans = plansOf(B).own;
    const rows = index.areas.flatMap(({ slug }) => {
      const R = read(path.join(a, `${slug}.json`)), D = read(path.join(HERE, `${slug}.json`)), here = new Set(D.lines.map((l) => l.name));
      const same = (x) => JSON.stringify(Object.entries(x || {}).filter(([l]) => here.has(l)).sort());
      for (const name of new Set([...Object.keys(R.plans), ...Object.keys(plans[slug])])) if (same(R.plans[name]) !== same(plans[slug][name])) throw new Error(`${slug} ${name}: not the page's plan, route it again`);
      return score(slug, D, R, read(path.join(b, `${slug}.json`)), B);
    });
    fs.writeFileSync(path.join(HERE, "routed-plans.json"), JSON.stringify(build(rows, read(c), index, B), null, 1).replace(/\[\s+(-?[\d.]+(?:,\s+-?[\d.]+){1,3})\s+\]/g, (_, x) => `[${x.replace(/\s+/g, " ")}]`) + "\n");
  }
}
