// Writes site/data/muni-area-planner/routed-plans.json: the Muni planner's gains beside the same plans routed whole in R5.
//
//   node site/scripts/muni-routed-plans.mjs RUNS KEYS STAMP.json [DISTRICT_RUNS] [MANY]
//
// RUNS holds area-scenario-plans.py's files (tools/muni/area-scenarios), one a neighborhood, each with today's minutes and every
// plan's: "w22" to "w300" and "h22" to "h300", the citywide plans at that many millions a year, and "own5" to "own22", the
// commuter plan made for that neighborhood alone. KEYS holds each neighborhood's trips in the page's order, "w|home|work" or
// "h|block|school". STAMP.json is {run, rule, students, rail}: the map build they were routed on, [school trips today, of them
// within a minute of the map's], and the neighborhoods whose line runs had BART and Caltrain.
//
// It stops when the runs aren't of the planner's build, or a plan isn't the one the page buys at that budget now. PLANS.json
// for area-scenario-plans.py comes from the same file: node site/scripts/muni-routed-plans.mjs --plans PLANS.json
//
// DISTRICT_RUNS holds the same files for the plans made for one supervisor district, "w50d10" the commuter plan for District 10
// at $50 million, each routed in every neighborhood with homes in the district (--district-plans PLANS.json). Without it the file
// keeps the district checks it has, as long as they're of plans the page still buys.
//
// MANY (one folder, or several with commas, each later one with a citywide plan in every neighborhood) holds the same files routed at many more starts than eight, which show how far a count of faster trips
// swings with them. Without it the file keeps what it has.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { leverMaps, busK, allocate, scenario, pairShare, faster, mean } from "../src/muni-area-model.mjs";
import { ROOT } from "./lib/repo.mjs";

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), "../data/muni-area-planner");
const read = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const CITY = [22, 50, 100, 300], OWN = [5, 10, 22];
// the city's commuter plan at more budgets, routed at many starts only. Their first eight starts stand in as the full check
const MORE = [30, 40, 60, 75, 200, 500, 800, 1478], MORE_OWN = { excelsior: [50, 100, 300] };
// the district plans checked: every district's commuter plan at $50 million, District 10's at $22 million too, and three districts' student plans
const DISTRICT = { w: (d) => (d === "10" ? [22, 50] : [50]), h: (d) => (["4", "10", "11"].includes(d) ? [50] : []) };
const ABOUT = "People newly free to choose under the plans: the page's figure, from each line's change on its own put together by together() in site/src/muni-area-model.mjs, and the same plan routed whole in R5. routed: 8 runs. In each, every line with more buses runs its own timetable more often and starts at its own random minute, with BART and Caltrain running. faster: people with a faster Muni trip by faster() in site/src/muni-area-model.mjs, on the page and in the full check, a trip's saving there being its average over the 8 runs; sets: the check's again on its first four runs alone and its last four. areas and districts: by home neighborhood and district, [the page's gain, the average run's, its lowest run, its highest]; parts, by home neighborhood and by home district, [faster on the page, in the check, sets' two]. many: plans routed at more starts, [faster on the page, in the check over all of them, over each four in turn]; manyWhole: the city's plan at many starts in every neighborhood, for the city and by home district. w and h are the citywide plans; own is the commuter plan made for each neighborhood alone, its own residents, added up over them all. district is the plans made for one supervisor district, its own residents, by trip type, district and budget. buses: what the checked plan buys; the page uses a check only for a plan that buys the same. wait: how the first wait counted. students: today's school trips in the check, and how many of them match the map's minutes within a minute; under 95% the page doesn't use h. rail: the neighborhoods whose line runs had BART and Caltrain.";

/** The plans to route, as area-scenario-plans.py reads them: each line's service, times as often as today. */
export function plansOf(B) {
  const often = (P, m) => Object.fromEntries(Object.entries(allocate(P, m * 1e6).buses).map(([l, n]) => [l, busK(n, B.lines[l].peak)]));
  const city = Object.fromEntries(["w", "h"].flatMap((t) => CITY.map((m) => [t + m, often(B.trips[t].plans.city, m)])));
  // under "own" every plan is routed at the lead case alone, without area-scenario-plans.py's low and high cases
  const own = Object.fromEntries(B.hoods.map((h) => [h.slug, { ...city, ...Object.fromEntries(OWN.map((m) => ["own" + m, often(B.trips.w.plans.hood[h.slug] || [], m)]).filter(([, x]) => Object.keys(x).length)) }]));
  return { city: {}, own, keep: [] };
}

/** plansOf() with the budgets routed at many starts only. */
export function manyPlansOf(B) {
  const P = plansOf(B), more = Object.fromEntries(MORE.map((m) => ["w" + m, Object.fromEntries(Object.entries(allocate(B.trips.w.plans.city, m * 1e6).buses).map(([l, n]) => [l, busK(n, B.lines[l].peak)]))]));
  for (const s of Object.keys(P.own)) Object.assign(P.own[s], more);
  for (const [s, L] of Object.entries(MORE_OWN)) for (const m of L) P.own[s]["own" + m] = Object.fromEntries(Object.entries(allocate(B.trips.w.plans.hood[s], m * 1e6).buses).map(([l, n]) => [l, busK(n, B.lines[l].peak)]));
  return P;
}

/** The plans made for one district, in each neighborhood with homes in it: {area slug: {"w50d10": {line name: times as often}}}. */
export function districtPlansOf(B, areas) {
  const own = {};
  for (const { slug, D } of areas) {
    own[slug] = {};
    for (const t of ["w", "h"]) for (const d of [...new Set(D.pairs.filter((p) => p[0] === t).map((p) => D.odist[p[6]]))].sort((a, b) => a - b)) for (const m of DISTRICT[t](d))
      own[slug][`${t}${m}d${d}`] = Object.fromEntries(Object.entries(allocate(B.trips[t].plans.district[d], m * 1e6).buses).map(([l, n]) => [l, busK(n, B.lines[l].peak)]));
  }
  return { city: {}, own, keep: [] };
}

/** The minutes of riding a minute between buses costs under the files' wait rule ("gap 0.65"), or 0.5 where riders reach the stop at any minute. */
export const gapCost = (wait) => (/^gap /.test(wait) ? +wait.slice(4) : 0.5);
/** R5's change in a trip's minutes with the first gap's part counted at the rule, as lib/first_wait.py felt_after(). first:
 * [the trip's first line today, half its gap]; often: {line: times as often}. */
export function felt(d, first, often, cost) {
  const k = first && often && often[first[0]];
  return d < 0 && k > 1 ? d - (2 * cost - 1) * Math.min(first[1] * (1 - 1 / k), -d) : d;
}

/** One neighborhood's plans on the page and routed: rows {area, name, buses, page, runs, fast: people with a faster trip, [page, routed, then over
 * each four runs in turn], split: {home district: {fast, gain: page then runs}}}, and for a plan made for one district ("w50d10") only that district's homes, whose
 * district is dist. */
export function score(slug, D, R, K, B, G = null) {
  const M = leverMaps(D), at = {}, now = scenario(D, M, { lines: {} }), out = [];
  for (const t of Object.keys(R.keys)) at[t] = new Map(R.keys[t].map((k, i) => [k, i]));
  if (K.length !== D.pairs.length || K.some((k, i) => k[0] !== D.pairs[i][0] || at[k[0]].get(k) === undefined)) throw new Error(`${slug}: the runs are of other trips`);
  // a plan that adds no line serving this neighborhood has no runs, and changes nothing here
  const cost = gapCost(D.wait), still = Object.keys(R.plans).filter((n) => /d\d+$/.test(n) && !R.runs[n]).map((n) => [n, { plan: Array(8).fill([]), today: Array(8).fill([]) }]);
  for (const [name, r] of [...Object.entries(R.runs), ...still]) {
    const own = name.startsWith("own"), t = name[0] === "h" ? "h" : "w", dist = (/d(\d+)$/.exec(name) || [])[1], P = B.trips[t].plans;
    const buses = allocate(own ? B.trips.w.plans.hood[slug] : dist ? P.district[dist] : P.city, +name.replace(/d\d+$/, "").replace(/\D/g, "") * 1e6).buses;
    const L = {};
    for (const l of D.lines) if (buses[l.name]) L[l.id] = { k: busK(buses[l.name], B.lines[l.name].peak), p: 0 };
    const then = scenario(D, M, { lines: L }), runs = r.plan.map(() => 0), fast = Array(2 + runs.length / 4).fill(0), split = {};
    let page = 0;
    D.pairs.forEach((p, k) => {
      if (p[0] !== t || !(p[2] > 0) || (dist && D.odist[p[6]] !== dist)) return;
      const a = pairShare(D, p, now[k]), gain = (d) => (d ? p[1] * (pairShare(D, p, Math.max(0, now[k] + d)) - a) : 0), i = at[t].get(K[k]);
      const raw = r.plan.map((m, s) => (m[i] ?? 90) - (r.today[s][i] ?? 90)), avg = mean(raw), more = felt(avg, G && G[k], R.plans[name], cost) - avg, ds = raw.map((d) => d + more);   // R5 gives whole minutes, so the gap's part goes by the average saving
      const S = split[D.odist[p[6]]] ||= { fast: fast.map(() => 0), gain: [0, ...runs.map(() => 0)] };
      [then[k] - now[k], ...ds].forEach((d, s) => { const g = gain(d); S.gain[s] += g; if (s) runs[s - 1] += g; else page += g; });
      fast.forEach((_, j) => { const n = p[1] * faster(!j ? now[k] - then[k] : -mean(j === 1 ? ds : ds.slice(4 * j - 8, 4 * j - 4))); fast[j] += n; S.fast[j] += n; });
    });
    out.push({ area: slug, name, ...(dist && { dist }), buses, page, runs, fast, split });
  }
  return out;
}

/** Rows' faster trips added up, and as a check's {faster: [page, check], sets: [its first four runs, its last four]}. */
const fastSum = (L) => [0, 1, 2, 3].map((i) => Math.round(L.reduce((a, x) => a + x[i], 0)));
const fasts = (R) => { const f = fastSum(R.map((r) => r.fast)); return { faster: f.slice(0, 2), sets: f.slice(2) }; };
/** routed-plans.json from the scored runs. */
export function build(rows, stamp, index, B) {
  if (stamp.run !== index.run || JSON.stringify(stamp.rule) !== JSON.stringify(index.rule)) throw new Error(`the runs are of build ${stamp.run}, the planner of ${index.run}: route the plans again`);
  const r1 = (x) => +x.toFixed(1), r2 = (x) => +x.toFixed(2), add = (v) => v.reduce((a, b) => a + b, 0);
  const out = { about: ABOUT, rule: stamp.rule, run: stamp.run, wait: index.wait, students: stamp.students, rail: stamp.rail, w: [], h: [], own: [] };
  const had = new Set(rows.map((r) => r.name)), up = (L, t, more) => [...new Set([...L, ...more.filter((m) => had.has(t + m))])].sort((x, y) => x - y).map((m) => [t, m]);
  for (const [t, m] of [...up(CITY, "w", MORE), ...up(CITY, "h", []), ...up(OWN, "own", Object.values(MORE_OWN).flat())]) {
    const R = rows.filter((r) => r.name === t + m).sort((a, b) => (a.area < b.area ? -1 : 1));
    (t === "own" && !OWN.includes(m) ? (out.ownMore ||= []) : out[t]).push({ budget: m * 1e6, ...(!(t === "own" ? OWN : CITY).includes(m) && { more: true }), page: r1(add(R.map((r) => r.page))), routed: R[0].runs.map((_, s) => r1(add(R.map((r) => r.runs[s])))),
      ...fasts(R), buses: t === "own" ? Object.fromEntries(R.map((r) => [r.area, r.buses])) : allocate(B.trips[t].plans.city, m * 1e6).buses,
      areas: Object.fromEntries(R.map((r) => [r.area, [r.page, mean(r.runs), Math.min(...r.runs), Math.max(...r.runs)].map(r2)])),
      parts: { hood: Object.fromEntries(R.map((r) => [r.area, r.fast.map(Math.round)])), ...(t !== "own" && { district: Object.fromEntries(B.districts.map(({ id }) => [id, fastSum(R.flatMap((r) => r.split[id]?.fast ? [r.split[id].fast] : []))]).filter((x) => x[1].some(Boolean))) }) },
      ...(t !== "own" && { districts: Object.fromEntries(B.districts.map(({ id }) => { const L = R.flatMap((r) => r.split[id] ? [r.split[id].gain] : []), g = R[0].runs.concat(0).map((_, s) => add(L.map((x) => x[s]))), runs = g.slice(1); return [id, [g[0], mean(runs), Math.min(...runs), Math.max(...runs)].map(r2)]; })) }) });
  }
  return out;
}

/** routed-plans.json's district checks from the scored runs: {w: {district: [{budget, page, routed: [eight runs], faster: [page,
 * routed], sets, buses}]}, h: the same}. */
export function buildDistricts(rows) {
  const out = { w: {}, h: {} }, add = (v) => v.reduce((a, b) => a + b, 0), r1 = (x) => +x.toFixed(1);
  for (const name of [...new Set(rows.filter((r) => r.dist).map((r) => r.name))].sort((a, b) => parseInt(a.slice(1)) - parseInt(b.slice(1)))) {
    const R = rows.filter((r) => r.name === name);
    (out[name[0]][R[0].dist] ||= []).push({ budget: parseInt(name.slice(1)) * 1e6, page: r1(add(R.map((r) => r.page))), routed: R[0].runs.map((_, s) => r1(add(R.map((r) => r.runs[s])))),
      ...fasts(R), buses: R[0].buses });
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [a, b, c, d, e] = process.argv.slice(2), B = read(path.join(HERE, "budget.json")), OUT = path.join(HERE, "routed-plans.json");
  const files = () => read(path.join(HERE, "index.json")).areas.map(({ slug }) => ({ slug, D: read(path.join(HERE, `${slug}.json`)) }));
  if (a === "--plans" && b) fs.writeFileSync(b, JSON.stringify(plansOf(B)));
  else if (a === "--district-plans" && b) fs.writeFileSync(b, JSON.stringify(districtPlansOf(B, files())));
  else {
    if (!c) throw new Error("usage: node site/scripts/muni-routed-plans.mjs RUNS KEYS STAMP.json, or --plans PLANS.json");
    const index = read(path.join(HERE, "index.json"));
    const gaps = /^gap /.test(index.wait) ? read(path.join(ROOT, "out/muni-area-scenarios/first-gaps.json")) : {};
    const scored = (dir, plans) => files().flatMap(({ slug, D }) => {
      const R = read(path.join(dir, `${slug}.json`)), here = new Set(D.lines.map((l) => l.name));
      const same = (x) => JSON.stringify(Object.entries(x || {}).filter(([l]) => here.has(l)).sort());
      for (const name of new Set([...Object.keys(R.plans), ...Object.keys(plans[slug])])) if (same(R.plans[name]) !== same(plans[slug][name])) throw new Error(`${slug} ${name}: not the page's plan, route it again`);
      return score(slug, D, R, read(path.join(b, `${slug}.json`)), B, gaps[slug]);
    });
    // the budgets routed at many starts only: their first eight are the same starts as the full check's
    const MP = manyPlansOf(B).own, P0 = plansOf(B).own, first = (e || "").split(",").filter(Boolean).flatMap((dir) => fs.readdirSync(dir).filter((x) => x.endsWith(".json")).sort().flatMap((f) => {
      const slug = f.slice(0, -5), R = read(path.join(dir, f)), runs = Object.fromEntries(Object.entries(R.runs).filter(([x]) => MP[slug][x] && !P0[slug][x]).map(([x, r]) => [x, { today: r.today.slice(0, 8), plan: r.plan.slice(0, 8) }]));
      return Object.keys(runs).length ? score(slug, read(path.join(HERE, f)), { ...R, runs }, read(path.join(b, f)), B, gaps[slug]) : [];
    }));
    const doc = build([...scored(a, P0), ...first], read(c), index, B);
    if (d) doc.district = buildDistricts(scored(d, districtPlansOf(B, files()).own));
    else if (fs.existsSync(OUT) && read(OUT).district && read(OUT).run === doc.run && read(OUT).wait === doc.wait) doc.district = read(OUT).district;
    const was = fs.existsSync(OUT) ? read(OUT) : {};
    if (e) {
      doc.many = {}; const city = [], seen = [];   // seen: the neighborhoods the last folder has; one no changed line serves has no runs
      for (const dir of e.split(",")) for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".json")).sort()) {
        const slug = f.slice(0, -5), R = read(path.join(dir, f)), D = read(path.join(HERE, f)), want = MP[slug], here = new Set(D.lines.map((l) => l.name));
        const same = (x) => JSON.stringify(Object.entries(x || {}).filter(([l]) => here.has(l)).sort());
        R.runs = Object.fromEntries(Object.entries(R.runs).filter(([name]) => want[name]));   // other mixes may be in the file too
        for (const name of Object.keys(R.runs)) if (same(R.plans[name]) !== same(want[name])) throw new Error(`${slug} ${name}: not the page's plan, route it again`);
        for (const name of Object.keys(R.plans)) if (want[name]) seen.push(dir + name);
        const got = score(slug, D, R, read(path.join(b, f)), B, gaps[slug]);
        doc.many[slug] = { ...doc.many[slug], ...Object.fromEntries(got.map((r) => [r.name, r.fast.map(Math.round)])) };
        city.push(...got.filter((r) => /^w\d/.test(r.name)).map((r) => ({ dir, ...r })));
      }
      // the city's plan over every neighborhood, for the city and each district: [faster on the page, over all the starts]
      for (const name of [...CITY, ...MORE].sort((x, y) => x - y).map((m) => "w" + m)) for (const dir of e.split(",")) {
        const all = city.filter((r) => r.dir === dir && r.name === name);
        if (seen.filter((x) => x === dir + name).length !== files().length) continue;
        const W = doc.manyWhole ||= { starts: 4 * (all[0].fast.length - 2), city: {}, district: Object.fromEntries(B.districts.map(({ id }) => [id, {}])) };
        W.city[name] = all[0].fast.map((_, i) => Math.round(all.reduce((a, r) => a + r.fast[i], 0)));
        for (const { id } of B.districts) W.district[id][name] = [0, 1].map((i) => Math.round(all.reduce((a, r) => a + (r.split[id] ? r.split[id].fast[i] : 0), 0)));
      }
    } else if (was.many && was.run === doc.run && was.wait === doc.wait) { doc.many = was.many; if (was.manyWhole) doc.manyWhole = was.manyWhole; }
    fs.writeFileSync(OUT, JSON.stringify(doc, null, 1).replace(/\[\s+(-?[\d.]+(?:,\s+-?[\d.]+)+)\s+\]/g, (_, x) => `[${x.replace(/\s+/g, " ")}]`) + "\n");
  }
}
