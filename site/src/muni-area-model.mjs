// The Muni planner's arithmetic, shared by the page (src/pages/transportation-muni-area-planner.mjs, which sends the
// browser functions by their source), the budget build (scripts/muni-budget-build.mjs) and the tests.
//
// A trip's Muni minutes under a set of line changes are scenario()'s: today's map minutes plus each lever's change as
// R5 routed it (tools/muni/area-scenarios/area-scenario-build.py's docstring). A trip counts by the convenience map's
// own rule (tools/travel/convenience-map.py mix_share(), freeShare() here): each person's chance of being free to leave
// the car home falls smoothly with the quickest Muni, walk or bike ride they're comfortable on over the drive. The
// walks and rides are the build's "alt" column, fixed, since a Muni change doesn't move them.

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

/** The share of people free to not drive when the best other way takes r times as long as the drive: the convenience
 * map's curve (convenience-map.py p_curve()), a half at the centre. */
export function pCurve(r, centre, slope) {
  return r <= 0 ? 1 : 1 / (1 + Math.pow(r / centre, slope));
}

/** The share of a trip's people free to choose, 0 to 1. m: Muni's minutes, null when it has no trip within the hour;
 * Muni's walks suit everyone, as on the map. alt: the walks and rides, 0 or [level, minutes, level, minutes, ...] from
 * the one the most people are comfortable on to the least, each quicker than the one before (area-scenario-build.py
 * alternatives()). car: the drive's minutes. Each slice of people takes the quickest way among those they're
 * comfortable on, as the map's mix_share(). */
export function freeShare(m, alt, car, centre, slope) {
  if (!(car > 0)) return 0;
  const p = (t) => (t === Infinity ? 0 : pCurve(Math.max(t, 0) / car, centre, slope));
  let best = m == null ? Infinity : m, level = 100, sum = 0;
  if (alt) for (let i = 0; i < alt.length; i += 2) {
    if (alt[i + 1] >= best) continue;
    if (alt[i] < level) { sum += (level - alt[i]) * p(best); level = alt[i]; }
    best = alt[i + 1];
  }
  return (sum + level * p(best)) / 100;
}

/** The share free to choose with Muni alone on offer. */
export function share(m, car, centre, slope) {
  return freeShare(m, 0, car, centre, slope);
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

/** People free to choose with Muni alone on offer, by trip type ("w" commute, "h" high school), split by car at home:
 * the build's own count (index.json commute and high). */
export function tally(D, mins) {
  const T = { w: { all: 0, yes: 0, carless: 0, carlessYes: 0 }, h: { all: 0, yes: 0, carless: 0, carlessYes: 0 } };
  D.pairs.forEach(([t, n, car, , , cl], k) => {
    const f = share(mins[k], car, D.rule.centres[t], D.rule.slope);
    const x = T[t];
    x.all += n; x.carless += n * cl;
    x.yes += n * f; x.carlessYes += n * cl * f;
  });
  return T;
}

/** People free to choose, by car at home: {all, yes, carless, carlessYes}, for one trip type (trip "w" commute, the
 * default; "h" high school). With byOrigin, the same per home dot. */
export function tallyFree(D, mins, byOrigin, trip = "w") {
  const T = { all: 0, yes: 0, carless: 0, carlessYes: 0 };
  const O = byOrigin ? D.origins.map(() => [0, 0]) : null;
  D.pairs.forEach(([t, n, car, , , cl, o, alt], k) => {
    if (t !== trip) return;
    const f = freeShare(mins[k], alt, car, D.rule.centres[trip], D.rule.slope);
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

/** Two ends as "1,150 to 1,234", or one number when they round to the same. */
export function range(a, b) {
  const f = (x) => Math.round(x).toLocaleString("en-US"), lo = Math.min(a, b), hi = Math.max(a, b);
  return f(lo) === f(hi) ? f(hi) : `${f(lo)} to ${f(hi)}`;
}

/** The headline's two lines: "1,150 to 1,234 of 12,163" and "+36 to 120 from today" (no sign at zero: "Same as
 * today"). yes and low are the gain's two ends (tallySplit()), each on top of today's count, yes0. */
export function headline(yes, all, yes0, low = yes) {
  const f = (x) => Math.abs(x).toLocaleString("en-US"), d = [low, yes].map((x) => Math.round(x) - Math.round(yes0)).sort((x, y) => x - y);
  const sign = (x) => (x > 0 ? "+" : x < 0 ? "−" : "") + f(x);
  const change = d[0] === d[1] ? (d[1] ? sign(d[1]) : "") : `${sign(d[0])} to ${d[0] > 0 ? f(d[1]) : sign(d[1])}`;
  return { main: `${range(low, yes)} of ${f(Math.round(all))}`, change: change ? `${change} from today` : "Same as today", least: d[0] };
}

/** The breakdown by car at home, on the headline's measure: each group's people free to choose out of everyone in it,
 * and low, the count at the gain's low end. now: a figures row (budgetRows()). The groups add up to the headline. */
export function groups(now) {
  const [y, c, n, m, ly = y, lc = c] = now;
  return [{ name: "No car at home", yes: c, all: m, low: lc }, { name: "Has a car", yes: y - c, all: n - m, low: ly - lc }];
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

/** The trips a set of priced lines can move, ready to be counted at any number of buses on each line: what greedyPlan()
 * and replayPlan() share. A plan looks at hundreds of millions of trip and bus counts, so each trip keeps its line
 * changes as numbers (at the two routed frequency levels) and the part of its share that no Muni time changes; the
 * minutes are pairMinutes()'s and the share freeShare()'s, which a test holds them to. keep(A, k): only the trips it
 * passes count, as an area's own residents'. */
function engine(areas, price, trip, keep) {
  const names = [...new Set(areas.flatMap((A) => A.D.lines.map((l) => l.name)))].filter((x) => price[x]).sort();
  const at = Object.fromEntries(names.map((x, i) => [x, i]));
  const max = names.map((x) => Math.floor(2 * price[x].peak + 1e-9));   // k = 3, the library's top level
  const n = names.map(() => 0), byLine = names.map(() => []);
  let weights = null;   // per line, the weight on each routed frequency level at each count of buses
  for (const A of areas) {
    const D = A.D, [lo, hi] = D.levels.freq, { slope } = D.rule, centre = D.rule.centres[trip];
    weights ||= names.map((nm, i) => {
      const W = [new Float64Array(max[i] + 1), new Float64Array(max[i] + 1)];
      for (let b = 1; b <= max[i]; b++) for (const [id, w] of lineParts("", { k: busK(b, price[nm].peak), p: 0 }, D.levels)[0]) W[id === `:f${lo}` ? 0 : 1][b] += w;
      return W;
    });
    const mine = new Map();
    for (const l of [...D.lines].sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0))) {
      if (!(l.name in at)) continue;
      const ks = new Set();
      for (const lv of [lo, hi]) for (const [k] of D.levers[`${l.id}:f${lv}`] || []) if (D.pairs[k][0] === trip && D.pairs[k][2] > 0 && (!keep || keep(A, k))) ks.add(k);
      for (const k of ks) { if (!mine.has(k)) mine.set(k, []); mine.get(k).push(l); }
    }
    for (const [k, ls] of [...mine].sort((x, y) => x[0] - y[0])) {
      const [, people, car, muni, r5, cl, o, alt] = D.pairs[k], r0 = muni == null ? null : r5;
      const lvs = [], mins = [], tail = [];
      if (alt) for (let i = 0; i < alt.length; i += 2) { lvs.push(alt[i]); mins.push(alt[i + 1]); }
      for (let i = lvs.length - 1, t = 0; i >= 0; i--) tail[i] = t += (lvs[i] - (lvs[i + 1] || 0)) * pCurve(Math.max(mins[i], 0) / car, centre, slope);
      const num = (x) => (x === Infinity ? 0 : x);
      const T = { A, ai: areas.indexOf(A), k, people, cl, car, muni, centre, slope, lvs, mins, tail, dist: D.odist ? D.odist[o] : "",
        lines: ls.map((l) => at[l.name]), ids: ls.map((l) => l.id), whole: muni == null || r0 == null, dLo: [], dHi: [], f: 0, low: 0 };
      if (!T.whole) for (const l of ls) { T.dLo.push(num(delta(A.M, `${l.id}:f${lo}`, k, r0))); T.dHi.push(num(delta(A.M, `${l.id}:f${hi}`, k, r0))); }
      T.at60 = shareOf(T, 60); [T.f, T.low] = both(T);
      T.lines.forEach((i, q) => byLine[i].push([T, q]));
    }
  }
  /** a trip's Muni minutes with b buses on its line q and every other line as it stands (q -1: every line as it stands) */
  function minsAt(T, q, b) {
    let m;
    if (T.whole) {   // no trip today on the map or in R5: the newly reached rule
      const gs = [];
      T.lines.forEach((i, j) => { const x = j === q ? b : n[i]; if (x > 0) for (const g of lineParts(T.ids[j], { k: busK(x, price[names[i]].peak), p: 0 }, T.A.D.levels)) gs.push(g); });
      m = pairMinutes(T.A.D, T.A.M, gs, T.k);
    } else {
      let d = 0;
      for (let j = 0; j < T.lines.length; j++) { const i = T.lines[j], x = j === q ? b : n[i]; if (x) d += weights[i][0][x] * T.dLo[j] + weights[i][1][x] * T.dHi[j]; }
      m = Math.max(0, T.muni + d);
      if (m > 60) m = null;
    }
    return m;
  }
  /** the share of a trip free to choose at these Muni minutes */
  function shareOf(T, m) {
    let i = 0;
    while (i < T.mins.length && m != null && T.mins[i] >= m) i++;
    const pm = m == null ? 0 : pCurve(m / T.car, T.centre, T.slope);
    return i < T.mins.length ? ((100 - T.lvs[i]) * pm + T.tail[i]) / 100 : pm;
  }
  function shareAt(T, q, b) { return shareOf(T, minsAt(T, q, b)); }
  /** the share now, and at the gain's low end, where a trip with no Muni within the hour counts as one of 60 minutes */
  function both(T) { const m = minsAt(T, -1, 0), f = shareOf(T, m); return [f, m == null ? T.at60 : f]; }
  /** buys j buses on line i: [[area index, district, people, no car, and both at the low end]] over the trips it moves */
  function buy(i, j) {
    n[i] += j;
    const by = new Map();
    for (const [T] of byLine[i]) {
      let f, low;
      if (T.lines.length > 1) [f, low] = both(T);
      else {   // only this line moves the trip, so its share at each count of buses is worked out once for every plan
        const one = T.one ||= new Float64Array(2 * max[i] + 2).fill(-1), b = 2 * n[i];
        if (one[b] < 0) [one[b], one[b + 1]] = both(T);
        f = one[b]; low = one[b + 1];
      }
      const d = f - T.f, e = low - T.low;
      if (!d && !e) continue;
      T.f = f; T.low = low;
      const key = `${T.ai}|${T.dist}`, x = by.get(key) || [T.ai, T.dist, 0, 0, 0, 0];
      x[2] += T.people * d; x[3] += T.people * T.cl * d; x[4] += T.people * e; x[5] += T.people * T.cl * e; by.set(key, x);
    }
    return [...by.values()].sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  }
  const all = [...new Set(byLine.flat().map(([T]) => T))], today = all.map((T) => [T.f, T.low]);
  /** back to no buses bought */
  function reset() { n.fill(0); all.forEach((T, i) => { [T.f, T.low] = today[i]; }); }
  return { names, at, max, n, byLine, shareAt, buy, reset };
}

/** Greedy allocation over every area at once: each step buys the bundle of buses on one line that frees the most people
 * per dollar, the gain worked out again after every purchase. A bundle of several buses stands for a run whose first
 * ones do less for the money than the whole, so from one line's state its bundles' gains a bus never rise. areas:
 * [{D, M}]; price: {line name: {peak, cost}}; stops when the best bundle frees under minGain people. Returns {buys:
 * [{line, buses, cost, gain, carless, areas: [[area index, district, people, no car]]}], buses, max}. */
export function greedyPlan(areas, price, { maxSteps = 100000, log = null, trip = "w", keep = null, minGain = 0.05 } = {}) {
  const E = engine(areas, price, trip, keep), { names, max, n, byLine, shareAt } = E;
  // each line's people free at every count of buses on it, the other lines as they stand; T.at[q] is one trip's part
  const at = names.map((_, i) => {
    const C = new Float64Array(max[i] + 1);
    for (const [T, q] of byLine[i]) {
      const mine = (T.at ||= [])[q] = new Float64Array(max[i] + 1);
      for (let b = 0; b <= max[i]; b++) C[b] += mine[b] = T.people * shareAt(T, q, b);
    }
    return C;
  });
  const best = (i) => {
    const cost = price[names[i]].cost;
    let j = 0, r = 0;
    for (let x = 1; n[i] + x <= max[i]; x++) { const q = (at[i][n[i] + x] - at[i][n[i]]) / (x * cost); if (q > r + 1e-15) { r = q; j = x; } }
    return j ? { j, r, gain: at[i][n[i] + j] - at[i][n[i]] } : null;
  };
  const next = names.map((_, i) => best(i)), buys = [];
  for (let step = 0; step < maxSteps; step++) {
    let top = -1;
    for (let i = 0; i < names.length; i++) if (next[i] && next[i].gain >= minGain && (top < 0 || next[i].r > next[top].r + 1e-15)) top = i;
    if (top < 0) break;
    const { j } = next[top], stale = new Set([top]);
    const rows = E.buy(top, j);
    for (const [T] of byLine[top]) for (let q = 0; q < T.lines.length; q++) {   // its trips, in the other lines that move them
      const i = T.lines[q], C = at[i], mine = T.at[q];
      if (i === top) continue;
      stale.add(i);
      for (let b = n[i]; b <= max[i]; b++) { const x = T.people * shareAt(T, q, b); C[b] += x - mine[b]; mine[b] = x; }
    }
    const sum = (k) => rows.reduce((s, r) => s + r[k], 0);
    buys.push({ line: names[top], buses: j, cost: j * price[names[top]].cost, gain: sum(2), carless: sum(3), areas: rows });
    for (const i of stale) next[i] = best(i);
    if (log && buys.length % 100 === 0) log(`${buys.length} purchases, $${Math.round(buys.reduce((a, b) => a + b.cost, 0) / 1e6)}M`);
  }
  return { buys, buses: Object.fromEntries(names.map((x, i) => [x, n[i]])), max: Object.fromEntries(names.map((x, i) => [x, max[i]])) };
}

/** Replays plans over these areas: a function from a plan's purchases to every area's gain from each, in order: for
 * each purchase, [[area index, district, people, no car, and both at the low end]] over every trip of the type its line moves, wherever the home
 * is. A plan made for one area frees people elsewhere too, and the map shows them. Same arithmetic as greedyPlan(). */
export function replayer(areas, price, trip = "w") {
  const E = engine(areas, price, trip, null);
  return (buys) => { E.reset(); return buys.map((b) => (b.line in E.at ? E.buy(E.at[b.line], b.buses) : [])); };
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
 * district: {all: [free, of them with no car, people, of them with no car, and the first two at the low end], dist:
 * {district: [the same]}}. A gain is a range because a Muni trip over 60 minutes counts as none, today and on the map:
 * bringing one inside the hour counts all of it at the high end, and at the low end only what it gains on a trip of 60
 * minutes. Only the low end's changes mean anything, so it's always added to today's count. */
export function tallySplit(D, mins, trip = "w") {
  const all = [0, 0, 0, 0, 0, 0], dist = {};
  D.pairs.forEach(([t, n, car, , , cl, o, alt], k) => {
    if (t !== trip) return;
    const f = freeShare(mins[k], alt, car, D.rule.centres[trip], D.rule.slope), d = D.odist[o];
    const g = mins[k] == null ? freeShare(60, alt, car, D.rule.centres[trip], D.rule.slope) : f;
    const x = dist[d] || (dist[d] = [0, 0, 0, 0, 0, 0]);
    for (const y of [all, x]) { y[0] += n * f; y[1] += n * cl * f; y[2] += n; y[3] += n * cl; y[4] += n * g; y[5] += n * cl * g; }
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

/** Every neighborhood's and district's row at a budget, [free, of them with no car, people, of them with no car, and the
 * first two at the gain's low end]: today's (budget.json's trips[trip].today) plus what the first n purchases of plan P
 * free in each. A purchase's row carries its low end only where it differs. */
export function budgetRows(today, P, n) {
  const row = (r) => [r[0], r[1], r[2], r[3], r[0], r[1]];
  const F = { hood: today.hood.map(row), district: today.district.map(row) };
  const add = (x, r) => { x[0] += r[1]; x[1] += r[2]; x[4] += r.length > 3 ? r[3] : r[1]; x[5] += r.length > 3 ? r[4] : r[2]; };
  for (let i = 0; i < n; i++) {
    for (const r of P[i][5]) add(F.hood[r[0]], r);
    for (const r of P[i][6]) add(F.district[r[0]], r);
  }
  return F;
}

/** The rows with each edited neighborhood's editDelta() added (F changed in place and returned): deltas {slug: delta};
 * hoodSlugs and distIds in the rows' order. */
export function addEdits(F, deltas, hoodSlugs, distIds) {
  for (const [slug, d] of Object.entries(deltas)) {
    const i = hoodSlugs.indexOf(slug);
    if (i >= 0) for (let k = 0; k < 6; k++) F.hood[i][k] += d.all[k];
    for (const [dd, x] of Object.entries(d.dist)) { const j = distIds.indexOf(dd); if (j >= 0) for (let k = 0; k < 6; k++) F.district[j][k] += x[k]; }
  }
  return F;
}

/** A view's headline row: citywide (i < 0) the neighborhoods' sum, else the picked area's row of its kind. */
export function viewRow(F, by, i) {
  if (i < 0) return F.hood.reduce((s, r) => s.map((x, k) => x + (r[k] ?? r[k - 4])), [0, 0, 0, 0, 0, 0]);
  return F[by === "district" ? "district" : "hood"][i];
}
