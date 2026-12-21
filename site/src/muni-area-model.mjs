// The Muni planner's arithmetic, shared by the page (src/pages/transportation-muni-area-planner.mjs, which sends the
// browser functions by their source), the budget build (scripts/muni-budget-build.mjs) and the tests.
//
// A trip's Muni minutes under a set of line changes are scenario()'s: today's map minutes plus each lever's change as
// R5 routed it (tools/muni/area-scenarios/area-scenario-build.py's docstring). A commuter is free to choose when Muni,
// walking or a comfortable ride is within 1.5 times the drive, counted a tenth for each of the convenience map's ten
// comfort bands in which any of them is (freeShare()); the walk and ride bands are the build's "nb" column, fixed,
// since a Muni change doesn't move them.

/** Each lever's moved pairs as a Map pair -> minutes, built once per area. */
export function leverMaps(D) {
  const M = {};
  for (const [id, rows] of Object.entries(D.levers)) M[id] = new Map(rows.map(([k, m]) => [k, m]));
  return M;
}

/** One lever's change in a pair's minutes from the base R5 run (0 when it doesn't move it); for a pair with no base
 * R5 trip, null (handled as newly reached). */
export function delta(M, id, k, r0) {
  const m = M[id] ? M[id].get(k) : undefined;
  if (m === undefined) return 0;
  if (r0 == null) return null;
  return m == null ? Infinity : m - r0;
}

/** The bands (bit q for band q: any street, then each comfort tier from 10% to 90%) in which a Muni trip is within
 * lim minutes, as the convenience map's tier_share() counts them. m: the trip's any-street Muni minutes; ex: its walk
 * legs' extra minutes per tier (null where a leg has no route at that tier), or 0 when they add nothing. */
export function muniBands(m, ex, lim) {
  if (m == null) return 0;
  if (ex === 0) return m <= lim + 1e-9 ? 1023 : 0;
  let b = m <= lim + 1e-9 ? 1 : 0;
  for (let i = 0; i < ex.length; i++) { const e = ex[i]; if (e != null && m + e <= 60 && m + e <= lim + 1e-9) b |= 1 << (i + 1); }
  return b;
}

/** Bits set in a band mask, over ten. */
export function tenths(b) {
  let n = 0;
  for (let x = b; x; x &= x - 1) n++;
  return n / 10;
}

/** The share of a trip that counts as convenient by Muni alone (Bryan, 2026-12-04: "a route counts by its share
 * comfortable"). */
export function share(m, ex, lim) {
  return tenths(muniBands(m, ex, lim));
}

/** The share of a commute that is free to choose: a tenth for each band in which Muni, walking or a comfortable ride
 * is within lim minutes (nb: the walk and ride bands, from the build). */
export function freeShare(m, ex, lim, nb) {
  return tenths(muniBands(m, ex, lim) | (nb || 0));
}

/** [lever id, weight] pairs that make up a line's setting, interpolated between library levels: frequency in the share
 * of headway removed (1 - 1/k), speed in percent. */
export function lineParts(line, s, levels) {
  const parts = [];
  if (s.k > 1) {
    const [a, b] = levels.freq, x = 1 - 1 / s.k, xa = 1 - 1 / a, xb = 1 - 1 / b;
    if (s.k <= a) parts.push([[`${line}:f${a}`, x / xa]]);
    else { const t = Math.min(1, (x - xa) / (xb - xa)); parts.push([[`${line}:f${a}`, 1 - t], [`${line}:f${b}`, t]]); }
  }
  if (s.p > 0) {
    const [a, b] = levels.speed, sc = s.scope === "line" ? "sl" : "sa";
    if (s.p <= a) parts.push([[`${line}:${sc}${a}`, s.p / a]]);
    else parts.push([[`${line}:${sc}${a}`, 1 - (s.p - a) / (b - a)], [`${line}:${sc}${b}`, (s.p - a) / (b - a)]]);
  }
  if (s.stops) parts.push([[`${line}:st`, 1]]);
  return parts;
}

/** One pair's Muni minutes under lever groups (each a list of [lever id, weight]); null: no Muni trip within the
 * hour. The rule scenario() applies to every pair. */
export function pairMinutes(D, M, groups, k) {
  const p = D.pairs[k], muni = p[3];
  // today's map minutes on any street. A pair with no Muni trip within the hour today, on the map or in R5, takes a
  // lever's own minutes plus the area's gap.
  const anchor = muni, r0 = muni == null ? null : p[4];
  let d = 0, reach = Infinity;
  for (const g of groups) {
    let gd = 0;
    for (const [id, w] of g) {
      const x = delta(M, id, k, r0);
      if (x === null) { // no base R5 trip: the lever's own minutes, at the levels it reaches
        const m = M[id].get(k);
        // reached at the lower of two levels: reached at every setting between them too
        if (m != null && (w > 0.999 || (g.length === 2 && id === g[0][0]))) reach = Math.min(reach, m + D.adj);
      } else gd += x === Infinity ? 0 : w * x;
    }
    d += gd;
  }
  let v = anchor == null ? null : Math.max(0, anchor + d);
  if (reach < Infinity && (v == null || reach < v)) v = reach;
  return v != null && v > 60 ? null : v;
}

/** Each pair's Muni minutes with the scenario's levers (null: no Muni trip within an hour). S: {lines: {id: {k, p,
 * scope, stops}}, newRoute: bool}. */
export function scenario(D, M, S) {
  const groups = [];
  for (const [line, s] of Object.entries(S.lines || {})) for (const g of lineParts(line, s, D.levels)) groups.push(g);
  if (S.newRoute && M["NEW:new"]) groups.push([["NEW:new", 1]]);
  const out = new Array(D.pairs.length);
  for (let k = 0; k < D.pairs.length; k++) out[k] = pairMinutes(D, M, groups, k);
  return out;
}

/** People with a convenient Muni trip by trip type ("w" commute, "h" high school), split by car at home: the build's
 * own count (index.json commute and high). */
export function tally(D, mins) {
  const T = { w: { all: 0, yes: 0, carless: 0, carlessYes: 0 }, h: { all: 0, yes: 0, carless: 0, carlessYes: 0 } };
  D.pairs.forEach(([t, n, car, , , cl, , ex], k) => {
    const f = car > 0 ? share(mins[k], ex, D.cuts[t] * car) : 0;
    const x = T[t];
    x.all += n; x.carless += n * cl;
    x.yes += n * f; x.carlessYes += n * cl * f;
  });
  return T;
}

/** People free to choose, by car at home: {all, yes, carless, carlessYes}, for one trip type (trip "w" commute, the
 * default; "h" high school, whose walk and ride bands the build doesn't carry, so Muni's alone). With byOrigin, the
 * same per home dot. */
export function tallyFree(D, mins, byOrigin, trip = "w") {
  const T = { all: 0, yes: 0, carless: 0, carlessYes: 0 };
  const O = byOrigin ? D.origins.map(() => [0, 0]) : null;
  D.pairs.forEach(([t, n, car, , , cl, o, ex, nb], k) => {
    if (t !== trip) return;
    const f = car > 0 ? freeShare(mins[k], ex, D.cuts[trip] * car, nb) : 0;
    T.all += n; T.carless += n * cl;
    T.yes += n * f; T.carlessYes += n * cl * f;
    if (O) { O[o][0] += n; O[o][1] += n * f; }
  });
  if (O) T.origins = O;
  return T;
}

/** Car trips a weekday replaced by new Muni riders, low, middle and high, from the measured elasticities (the build
 * script's docstring, RIDERS AND CAR TRIPS): new riders anywhere on the changed lines, not only this area's. Lines with
 * no rider figures, stop changes and a new route add none. */
export function carTrips(D, S) {
  const E = D.elasticity, out = [0, 0, 0];
  for (const [id, s] of Object.entries(S.lines || {})) {
    const L = D.lines.find((l) => l.id === id);
    if (!L || L.weekday == null) continue;
    const share = s.scope === "line" ? 1 : L.stops ? Math.min(1, L.stopsIn / L.stops) : 0;
    for (let c = 0; c < 3; c++) {
      let rides = 0;
      if (s.k > 1) rides += L.weekday * (Math.pow(s.k, E.freq[c]) - 1);
      if (s.p > 0) rides += L.weekday * E.ivt[c] * (s.p / 100) * share;
      out[c] += rides * Math.min(1, E.diversion[c] * (L.carWeight ?? 1)); // as the stack ranking: min(1, diversion x weight)
    }
  }
  return out.map((x) => Math.round(x));
}

// ---- the budget ----------------------------------------------------------------------------------------------------

/** A line's frequency multiple with n buses added to its peak count (a bus at the busiest hour, as Upgrade a Bus Line
 * prices it, runs all day in the same proportion). */
export function busK(n, peak) {
  return 1 + n / peak;
}

/** What a budget buys from a precomputed plan (a list of purchases, each [line, buses, cost a year, ...]): the
 * longest run of purchases, in the plan's order, whose cost fits. Returns {spent, n, buses: {line: count}}. */
export function allocate(plan, dollars) {
  let spent = 0, n = 0;
  const buses = {};
  for (const b of Array.isArray(plan) ? plan : plan.buys) {
    if (spent + b[2] > dollars + 1e-6) break;
    spent += b[2]; n++;
    buses[b[0]] = (buses[b[0]] || 0) + b[1];
  }
  return { spent, n, buses };
}

/** The headline's two lines: "1,234 of 12,163" and "+120 from today" (no sign at zero: "Same as today"). */
export function headline(yes, all, yes0) {
  const f = (x) => Math.round(x).toLocaleString("en-US");
  const d = Math.round(yes) - Math.round(yes0);
  return { main: `${f(yes)} of ${f(all)}`, change: d === 0 ? "Same as today" : `${d > 0 ? "+" : "−"}${f(Math.abs(d))} from today` };
}

/** The breakdown by car at home, on the headline's measure: each group's people free to choose out of everyone in it.
 * now: [free, of them with no car, commuters, of them with no car]. The groups add up to the headline. */
export function groups(now) {
  return [{ name: "No car at home", yes: now[1], all: now[3] }, { name: "Has a car", yes: now[0] - now[1], all: now[2] - now[3] }];
}

/** Each figure's label, naming its area: name null is citywide. The money is spent on the area's own residents when
 * one is picked (Bryan, 2026-12-06: "If I'm focusing on a district or neighborhood, I want the most effective changes
 * focused on that neighborhood"). */
export function areaLabels(name, edited) {
  const where = name == null ? "citywide" : `in ${name}`;
  return { area: (name == null ? "Citywide" : name) + (edited ? ", with your line edits" : ""), bars: `By car at home, ${where}`, buys: name == null ? "What it buys, citywide" : `What it buys for ${name}` };
}

/** The plan the money follows: the trip type's plan for the picked area (by "hood" or "district", id its slug or
 * number), or its citywide plan with none picked. B: budget.json. */
export function planFor(B, trip, by, id) {
  const P = B.trips[trip].plans;
  if (id == null) return P.city;
  return (by === "district" ? P.district : P.hood)[id] || [];
}

/** Greedy allocation over every area at once: each step buys the bundle of buses on one line with the most commuters
 * newly free to choose per dollar, the gain recomputed from the current state after every purchase, so returns
 * diminish. A bundle stands for a run of buses whose first ones move nobody across the line on their own: from one
 * line's state its bundles' gains a bus never rise (a later one doing better would have made a bigger first bundle).
 * areas: [{D, M}]; price: {line name: {peak, cost}}; stops when the best bundle frees no one (under 0.05 people).
 * Returns {buys: [{line, buses, cost, gain, carless, areas: [[area index, district, people, carless]]}], buses, max}. */
export function greedyPlan(areas, price, { maxSteps = 100000, log = null, trip = "w", keep = null } = {}) {
  // per line: its id in each area, and the pairs of the trip type its frequency levers move there (keep(A, k): only
  // the pairs it passes count, as an area's own residents' trips)
  const lines = {};
  areas.forEach((A, ai) => {
    for (const L of A.D.lines) {
      if (!price[L.name]) continue;
      const touched = new Set();
      for (const lv of A.D.levels.freq) for (const [k] of A.D.levers[`${L.id}:f${lv}`] || []) if (A.D.pairs[k][0] === trip && (!keep || keep(A, k))) touched.add(k);
      if (!touched.size) continue;
      (lines[L.name] ||= { name: L.name, per: [] }).per.push({ ai, id: L.id, pairs: [...touched].sort((a, b) => a - b) });
    }
  });
  const names = Object.keys(lines).sort();
  // per area and pair: the lines touching it, and the pair's current free share
  for (const A of areas) {
    A.touch = new Map();
    A.free = new Float64Array(A.D.pairs.length);
    const lim = A.D.cuts[trip];
    A.D.pairs.forEach((p, k) => { if (p[0] === trip) A.free[k] = p[2] > 0 ? freeShare(p[3], p[7], lim * p[2], p[8]) : 0; });
  }
  for (const nm of names) for (const { ai, id, pairs } of lines[nm].per) for (const k of pairs) {
    const t = areas[ai].touch; if (!t.has(k)) t.set(k, []); t.get(k).push({ name: nm, id });
  }
  const n = Object.fromEntries(names.map((x) => [x, 0]));
  const maxN = Object.fromEntries(names.map((x) => [x, Math.floor(2 * price[x].peak + 1e-9)]));   // k = 3, the library's top level
  const groupsFor = (A, k, override) => {
    const gs = [];
    for (const { name, id } of A.touch.get(k)) {
      const b = override && override[0] === name ? override[1] : n[name];
      if (b > 0) for (const g of lineParts(id, { k: busK(b, price[name].peak), p: 0 }, A.D.levels)) gs.push(g);
    }
    return gs;
  };
  function evalLine(nm, j) {
    let gain = 0, carless = 0;
    const per = [];
    for (const { ai, pairs } of lines[nm].per) {
      const A = areas[ai], D = A.D;
      const by = new Map();   // district -> [people, carless]
      for (const k of pairs) {
        const p = D.pairs[k];
        if (!(p[2] > 0)) continue;
        let f = A.free[k];
        for (const [at, , fj] of stepsOf(nm, ai, k)) { if (at > j) break; f = fj; }
        if (f !== A.free[k]) {
          const dd = D.odist ? D.odist[p[6]] : "", x = by.get(dd) || [0, 0];
          x[0] += p[1] * (f - A.free[k]); x[1] += p[1] * p[5] * (f - A.free[k]); by.set(dd, x);
          gain += p[1] * (f - A.free[k]); carless += p[1] * p[5] * (f - A.free[k]);
        }
      }
      for (const [dd, [g, c]] of [...by].sort()) per.push([ai, dd, g, c]);
    }
    return { gain, carless, per };
  }
  // whether a pair's minutes can only fall as the line gains buses: its higher routed level moves it at least as much
  // as the lower one, and neither leaves it without a base trip (the newly reached rule)
  const ids = {};
  for (const nm of names) for (const { ai, id } of lines[nm].per) (ids[nm] ||= {})[ai] = id;
  function monotone(A, nm, k) {
    const D = A.D, lv = D.levels.freq, id = ids[nm][areas.indexOf(A)], p = D.pairs[k], r0 = p[3] == null ? null : p[4];
    let prev = 0;
    for (const L of lv) {
      const x = delta(A.M, `${id}:f${L}`, k, r0);
      if (x === null) return false;
      const v = x === Infinity ? 0 : x;
      if (v > prev + 1e-9) return false;
      prev = v;
    }
    return true;
  }
  // where one pair's free share changes as the line gains buses: [[buses added, people gained there, the share from
  // there on]], in order. A pair's minutes only fall as buses are added, so its share steps up at a few bus counts,
  // found by halving the range between counts where it differs (a pair that doesn't move at the line's top costs one look)
  function steps(nm, ai, k) {
    const A = areas[ai], D = A.D, p = D.pairs[k], R = maxN[nm] - n[nm], out = [], f0 = A.free[k];
    const f = (j) => freeShare(pairMinutes(D, A.M, groupsFor(A, k, [nm, n[nm] + j]), k), p[7], D.cuts[trip] * p[2], p[8]);
    if (!monotone(A, nm, k)) {   // R5 timed this pair slower at the higher level: every count, one by one
      let prev = f0;
      for (let j = 1; j <= R; j++) { const fj = f(j); if (fj !== prev) out.push([j, p[1] * (fj - prev), fj]); prev = fj; }
      return out;
    }
    const walk = (lo, flo, hi, fhi) => {
      if (fhi === flo) return;
      if (hi - lo === 1) { out.push([hi, p[1] * (fhi - flo), fhi]); return; }
      const mid = (lo + hi) >> 1, fm = f(mid);
      walk(lo, flo, mid, fm); walk(mid, fm, hi, fhi);
    };
    walk(0, f0, R, f(R));
    return out;
  }
  // A purchase moves only the pairs its line touches, so every other pair's steps are kept from the look before.
  const kept = Object.fromEntries(names.map((x) => [x, areas.map(() => new Map())]));
  function stepsOf(nm, ai, k) {
    const m = kept[nm][ai];
    let s = m.get(k);
    if (!s) m.set(k, (s = steps(nm, ai, k)));
    return s;
  }
  // the gain of every bundle size at once
  function curve(nm) {
    const R = maxN[nm] - n[nm], G = new Float64Array(R + 1);
    for (const { ai, pairs } of lines[nm].per) for (const k of pairs) {
      if (areas[ai].D.pairs[k][2] > 0) for (const [j, people] of stepsOf(nm, ai, k)) G[j] += people;
    }
    for (let j = 1; j <= R; j++) G[j] += G[j - 1];
    return G;
  }
  // the bundle with the most people a dollar over every size the line has left, so from one line's state its bundles'
  // gains a bus never rise
  function best(nm) {
    const G = curve(nm), cost = price[nm].cost;
    let j = 0, r = 0;
    for (let x = 1; x < G.length; x++) { const q = G[x] / (x * cost); if (q > r + 1e-15) { r = q; j = x; } }
    if (!j) return null;
    return { nm, j, r, ...evalLine(nm, j) };
  }
  // lines sharing a pair with another: only they need a fresh look after a purchase
  const nbr = Object.fromEntries(names.map((x) => [x, new Set([x])]));
  for (const A of areas) for (const ls of A.touch.values()) for (const a of ls) for (const b of ls) nbr[a.name].add(b.name);
  const cache = Object.fromEntries(names.map((x) => [x, best(x)]));
  const buys = [];
  for (let step = 0; step < maxSteps; step++) {
    let top = null;
    for (const nm of names) { const c = cache[nm]; if (c && c.gain >= 0.05 && (!top || c.r > top.r + 1e-15 || (Math.abs(c.r - top.r) <= 1e-15 && nm < top.nm))) top = c; }
    if (!top) break;
    n[top.nm] += top.j;
    for (const { ai, pairs } of lines[top.nm].per) {   // the new state of the pairs it moved
      const A = areas[ai], D = A.D, lim = D.cuts[trip];
      for (const k of pairs) {
        const p = D.pairs[k];
        if (p[2] > 0) A.free[k] = freeShare(pairMinutes(D, A.M, groupsFor(A, k), k), p[7], lim * p[2], p[8]);
        for (const { name } of A.touch.get(k)) kept[name][ai].delete(k);
      }
    }
    buys.push({ line: top.nm, buses: top.j, cost: top.j * price[top.nm].cost, gain: top.gain, carless: top.carless, areas: top.per });
    for (const x of nbr[top.nm]) cache[x] = best(x);
    if (log && buys.length % 50 === 0) log(`${buys.length} purchases, $${Math.round(buys.reduce((a, b) => a + b.cost, 0) / 1e6)}M`);
  }
  return { buys, buses: n, max: maxN };
}

/** Every area's gain from each purchase of a plan, in order: for each purchase, [[area index, district, people, no
 * car]] over every pair of the trip type its line moves, wherever the home is. A plan made for one area frees people
 * elsewhere too, and the map shows them. Same arithmetic as greedyPlan(). */
export function replayPlan(areas, price, buys, trip = "w") {
  const S = areas.map((A) => {
    const touch = new Map(), lineP = {};
    for (const L of [...A.D.lines].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      if (!price[L.name]) continue;
      const s = new Set();
      for (const lv of A.D.levels.freq) for (const [k] of A.D.levers[`${L.id}:f${lv}`] || []) if (A.D.pairs[k][0] === trip) s.add(k);
      if (!s.size) continue;
      lineP[L.name] = [...s].sort((a, b) => a - b);
      for (const k of s) { if (!touch.has(k)) touch.set(k, []); touch.get(k).push([L.name, L.id]); }
    }
    const free = new Float64Array(A.D.pairs.length);
    A.D.pairs.forEach((p, k) => { if (p[0] === trip) free[k] = p[2] > 0 ? freeShare(p[3], p[7], A.D.cuts[trip] * p[2], p[8]) : 0; });
    return { touch, lineP, free };
  });
  const n = {}, out = [];
  for (const b of buys) {
    n[b.line] = (n[b.line] || 0) + b.buses;
    const rows = [];
    areas.forEach((A, ai) => {
      const T = S[ai], D = A.D;
      for (const k of T.lineP[b.line] || []) {
        const p = D.pairs[k];
        if (!(p[2] > 0)) continue;
        const gs = [];
        for (const [nm, id] of T.touch.get(k)) if (n[nm] > 0) for (const g of lineParts(id, { k: busK(n[nm], price[nm].peak), p: 0 }, D.levels)) gs.push(g);
        const f = freeShare(pairMinutes(D, A.M, gs, k), p[7], D.cuts[trip] * p[2], p[8]), d = f - T.free[k];
        if (d) { rows.push([ai, D.odist ? D.odist[p[6]] : "", p[1] * d, p[1] * p[5] * d]); T.free[k] = f; }
      }
    });
    out.push(rows);
  }
  return out;
}

// ---- line edits in every view ----------------------------------------------------------------------------------------
// Bryan, 2026-12-06, on the planner: "Line-level editing should work citywide and at neighborhood or district level".
// A reader's line edits are one set, keyed by line name, that carries across views: each edit is that line's whole
// setting, and every line without one keeps what the budget buys it. A view's figure is the budget's, plus what the
// edits change for each neighborhood whose lines they touch, worked from that neighborhood's own trips.

/** The scenario for one neighborhood's trips under a set of line edits. edits: {line name: {b: buses added, k: service
 * multiple for a line with no bus count, p: percent faster, scope: "line" or "area", stops, in: the neighborhood a
 * scope "area" speed or fewer stops was set in}}, or null for the budget alone; buses: the budget's buses by line name;
 * price: {line name: {peak}}; slug: this neighborhood. Faster on the whole line counts for every neighborhood; faster
 * or fewer stops within a neighborhood counts only for the one it was set in, the stretch its levers were routed for. */
export function editScenario(D, edits, buses, price, slug) {
  const S = { lines: {} };
  for (const l of D.lines) {
    const e = edits ? edits[l.name] : null, P = price[l.name];
    const b = e ? e.b || 0 : (buses && buses[l.name]) || 0;
    const k = P ? busK(b, P.peak) : e && e.k > 1 ? e.k : 1;
    const line = !!e && e.scope === "line", here = !!e && e.in === slug;
    const p = e && e.p > 0 && (line || here) ? e.p : 0;
    const stops = !!(e && e.stops && here);
    if (k > 1 || p > 0 || stops) S.lines[l.id] = { k, p, scope: line ? "line" : "area", stops };
  }
  return S;
}

/** One neighborhood's commuters (or students) free to choose under a set of minutes, in all and by each home's
 * district: {all: [free, of them with no car, people, of them with no car], dist: {district: [the same]}}. */
export function tallySplit(D, mins, trip = "w") {
  const all = [0, 0, 0, 0], dist = {};
  D.pairs.forEach(([t, n, car, , , cl, o, ex, nb], k) => {
    if (t !== trip) return;
    const f = car > 0 ? freeShare(mins[k], ex, D.cuts[trip] * car, nb) : 0, d = D.odist[o];
    const x = dist[d] || (dist[d] = [0, 0, 0, 0]);
    for (const y of [all, x]) { y[0] += n * f; y[1] += n * cl * f; y[2] += n; y[3] += n * cl; }
  });
  return { all, dist };
}

/** What a set of line edits changes in one neighborhood's figures against the budget alone: tallySplit()'s shape, as
 * differences, so it adds onto the budget's own rows for the neighborhood and for each of its homes' districts. */
export function editDelta(D, M, edits, buses, price, slug, trip = "w") {
  const a = tallySplit(D, scenario(D, M, editScenario(D, edits, buses, price, slug)), trip);
  const b = tallySplit(D, scenario(D, M, editScenario(D, null, buses, price, slug)), trip);
  const dist = {};
  for (const d of Object.keys(a.dist)) dist[d] = a.dist[d].map((x, i) => x - b.dist[d][i]);
  return { all: a.all.map((x, i) => x - b.all[i]), dist };
}

/** The neighborhoods a set of line edits can change: those whose lines include an edited one, sorted. lineHoods:
 * {line name: [neighborhood slugs]}. */
export function editHoods(edits, lineHoods) {
  const s = new Set();
  for (const name of Object.keys(edits || {})) for (const h of lineHoods[name] || []) s.add(h);
  return [...s].sort();
}

/** The neighborhoods whose residents make up a view: every one citywide (id null), a district's (each with any home
 * in it), or the one picked. hoodDists: {slug: [district ids]}. */
export function viewHoods(by, id, hoodDists) {
  const all = Object.keys(hoodDists).sort();
  if (id == null) return all;
  if (by === "district") return all.filter((h) => hoodDists[h].includes(String(id)));
  return all.includes(id) ? [id] : [];
}

/** Every neighborhood's and district's row at a budget, [free, of them with no car, people, of them with no car]:
 * today's (budget.json's trips[trip].today) plus what the first n purchases of plan P free in each. */
export function budgetRows(today, P, n) {
  const F = { hood: today.hood.map((r) => r.slice()), district: today.district.map((r) => r.slice()) };
  for (let i = 0; i < n; i++) {
    for (const r of P[i][5]) { F.hood[r[0]][0] += r[1]; F.hood[r[0]][1] += r[2]; }
    for (const r of P[i][6]) { F.district[r[0]][0] += r[1]; F.district[r[0]][1] += r[2]; }
  }
  return F;
}

/** The rows with each edited neighborhood's editDelta() added (F changed in place and returned): deltas {slug: delta};
 * hoodSlugs and distIds in the rows' order. */
export function addEdits(F, deltas, hoodSlugs, distIds) {
  for (const [slug, d] of Object.entries(deltas)) {
    const i = hoodSlugs.indexOf(slug);
    if (i >= 0) for (let k = 0; k < 4; k++) F.hood[i][k] += d.all[k];
    for (const [dd, x] of Object.entries(d.dist)) { const j = distIds.indexOf(dd); if (j >= 0) for (let k = 0; k < 4; k++) F.district[j][k] += x[k]; }
  }
  return F;
}

/** A view's headline row: citywide (i < 0) the neighborhoods' sum, else the picked area's row of its kind. */
export function viewRow(F, by, i) {
  if (i < 0) return F.hood.reduce((s, r) => s.map((x, k) => x + r[k]), [0, 0, 0, 0]);
  return F[by === "district" ? "district" : "hood"][i];
}
