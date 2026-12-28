// Writes site/data/muni-area-planner/routed-plans.json: the Muni planner's gains beside the same plans routed whole in R5.
//
//   node site/scripts/muni-routed-plans.mjs DIR
//
// DIR holds the scored R5 runs: raw-*.json, rows of {area, kind: "w22", how: "d1", s: [people on the page, people routed]},
// and run.json, {run, rule}, the map build they were routed on. It stops when that isn't the planner's build.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { leverMaps, busK, allocate, scenario, mean } from "../src/muni-area-model.mjs";

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), "../data/muni-area-planner");
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const ABOUT = "People newly free to choose under the citywide plans: the page's figure, from each line's change on its own put together by together() in site/src/muni-area-model.mjs, and the same plan routed whole in R5. routed: 8 runs. In each, every line with more buses runs evenly spaced at its new level and starts at its own random minute. areas: the page's figure and the average run, by home neighborhood. fit: the neighborhoods the half in together() was set on; Treasure Island has no trips here. sped: commuters whose trip the plan speeds up on the page, and the minutes they save on average.";

/** The neighborhoods the half in together() was set on: every other file in alphabetical order, sorted with its ".json",
 * which puts mission-bay ahead of mission. The rest are the check. */
export const fitHalf = (slugs) => slugs.map((s) => `${s}.json`).sort().filter((_, i) => i % 2 === 0).map((f) => f.slice(0, -5));

/** Commuters whose trip a budget's buses speed up on the page, and the minutes they save on average. */
export function spedUp(areas, B, dollars) {
  const buses = allocate(B.trips.w.plans.city, dollars).buses;
  let people = 0, minutes = 0;
  for (const D of areas) {
    const M = leverMaps(D), lines = {};
    for (const l of D.lines) if (buses[l.name]) lines[l.id] = { k: busK(buses[l.name], B.lines[l.name].peak), p: 0 };
    const now = scenario(D, M, { lines: {} }), then = scenario(D, M, { lines });
    D.pairs.forEach((p, k) => { if (p[0] === "w" && then[k] < now[k]) { people += p[1]; minutes += p[1] * (now[k] - then[k]); } });
  }
  return [Math.round(people), +(minutes / people).toFixed(2)];
}

/** routed-plans.json from the scored runs. */
export function build(rows, stamp, index, budget, areas) {
  if (stamp.run !== index.run || JSON.stringify(stamp.rule) !== JSON.stringify(index.rule)) throw new Error(`the runs are of build ${stamp.run}, the planner of ${index.run}: route the plans again`);
  const add = (rs, i) => rs.reduce((a, r) => a + r.s[i], 0), r1 = (x) => +x.toFixed(1), r2 = (x) => +x.toFixed(2);
  const out = { about: ABOUT, rule: stamp.rule, run: stamp.run, fit: fitHalf(index.areas.map((a) => a.slug)), w: [], h: [] };
  for (const t of ["w", "h"]) for (const m of [22, 50, 100, 300]) {
    const R = rows.filter((r) => r.kind === t + m), hows = [...new Set(R.map((r) => r.how))].sort(), by = {};
    for (const a of [...new Set(R.map((r) => r.area))].sort()) { const q = R.filter((r) => r.area === a); by[a] = [r2(q[0].s[0]), r2(mean(q.map((r) => r.s[1])))]; }
    out[t].push({ budget: m * 1e6, page: r1(add(R.filter((r) => r.how === hows[0]), 0)), routed: hows.map((h) => r1(add(R.filter((r) => r.how === h), 1))), ...(t + m === "w22" ? { sped: spedUp(areas, budget, 22e6) } : {}), areas: by });
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = process.argv[2];
  if (!dir) throw new Error("usage: node site/scripts/muni-routed-plans.mjs DIR");
  const rows = fs.readdirSync(dir).filter((f) => /^raw-.*\.json$/.test(f)).sort().flatMap((f) => read(path.join(dir, f)));
  const index = read(path.join(HERE, "index.json"));
  const J = build(rows, read(path.join(dir, "run.json")), index, read(path.join(HERE, "budget.json")), index.areas.map((a) => read(path.join(HERE, `${a.slug}.json`))));
  fs.writeFileSync(path.join(HERE, "routed-plans.json"), JSON.stringify(J, null, 1).replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+)\s+\]/g, "[$1, $2]") + "\n");
}
